import { net as electronNet } from 'electron';
import type { ChatMessage, QuestionInfo, QuestionType, ReasoningEffort } from '../../shared/types';
import { LIMITS } from '../../shared/constants';
import { buildQuestionMessages } from '../answer/prompt';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly body: string) {
    super(`api error ${status}: ${body.slice(0, 200)}`);
    this.name = 'ApiError';
  }
}

export interface ApiOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

export interface ChatOptions extends ApiOptions {
  model: string;
  messages: ChatMessage[];
  jsonMode?: boolean;
  signal?: AbortSignal;
  /** 'default' leaves the provider's own thinking behaviour untouched. */
  reasoningEffort?: ReasoningEffort;
  /** Provider-specific flags merged into the request body (e.g. enable_thinking). */
  extraBody?: Record<string, unknown>;
  /** Called when the model reports reasoning before any visible content. */
  onReasoning?: () => void;
}

function chatBody(options: ChatOptions, stream: boolean): Record<string, unknown> {
  const effort =
    options.reasoningEffort && options.reasoningEffort !== 'default'
      ? { reasoning_effort: options.reasoningEffort }
      : {};
  return {
    // Extra parameters go first so they can extend the body but cannot
    // overwrite the protocol fields this client depends on.
    ...(options.extraBody ?? {}),
    model: options.model,
    messages: sanitizeMessages(options.messages),
    stream,
    ...effort,
    ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {})
  };
}

const DEFAULT_TIMEOUT_MS = LIMITS.REQUEST_TIMEOUT_MS;

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

function requestSignal(options: ApiOptions, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function headers(apiKey: string): Record<string, string> {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
}

/**
 * Turn undici's opaque "fetch failed" into something actionable. A dead
 * endpoint (proxy off, DNS blocked) is the most common failure on this app's
 * target networks and previously surfaced as a bare TypeError.
 */
async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    // Electron's net.fetch uses Chromium's network stack, so it honors the
    // system proxy. Node's global fetch bypasses it, which breaks the API on
    // machines that reach the provider through a local proxy. Tests run under
    // ELECTRON_RUN_AS_NODE where the electron module has no net, so fall back.
    const netFetch = (electronNet as unknown as { fetch?: typeof fetch } | undefined)?.fetch;
    return netFetch ? await netFetch(url, init) : await fetch(url, init);
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'AbortError' || name === 'TimeoutError') throw error;
    const cause = error instanceof Error ? String((error as { cause?: unknown }).cause ?? '') : '';
    throw new ApiError(
      0,
      `网络连接失败，请检查代理/VPN 或 Base URL${cause ? `（${cause}）` : ''}`
    );
  }
}

/**
 * PDF text extraction can leave control characters or lone UTF-16 surrogates.
 * Strict server-side JSON parsers reject the escaped form with a misleading
 * "request body is not valid JSON", so normalize before serializing.
 */
function sanitizeText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
}

function sanitizeContent(content: ChatMessage['content']): ChatMessage['content'] {
  if (typeof content === 'string') return sanitizeText(content);
  return content.map((part) => (part.type === 'text' ? { ...part, text: sanitizeText(part.text) } : part));
}

function sanitizeMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => ({ ...message, content: sanitizeContent(message.content) }));
}

async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line.startsWith('data:')) {
          const data = line.slice(5).trim();
          if (data) yield data;
        }
        index = buffer.indexOf('\n');
      }
    }
    // Flush any code unit left pending by TextDecoder (e.g. a split CJK char).
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const data = tail.slice(5).trim();
      if (data) yield data;
    }
  } finally {
    // Consumers stop early on [DONE]; release the socket either way.
    try {
      await reader.cancel();
    } catch {
      // Already closed/cancelled.
    }
    try {
      reader.releaseLock();
    } catch {
      // Lock already released.
    }
  }
}

export async function* streamChat(options: ChatOptions): AsyncGenerator<string> {
  const response = await request(endpoint(options.baseUrl, '/chat/completions'), {
    method: 'POST',
    headers: headers(options.apiKey),
    signal: requestSignal(options, options.signal),
    body: JSON.stringify(chatBody(options, true))
  });

  if (!response.ok) {
    const body = await response.text();
    if (options.jsonMode && response.status === 400) {
      yield* streamChat({ ...options, jsonMode: false });
      return;
    }
    throw new ApiError(response.status, body);
  }
  if (!response.body) throw new ApiError(0, 'empty response body');

  for await (const data of sseData(response.body)) {
    if (data === '[DONE]') return;
    let parsed: {
      choices?: Array<{ delta?: { content?: string; reasoning_content?: string; reasoning?: string } }>;
      error?: unknown;
    };
    try {
      parsed = JSON.parse(data);
    } catch (error) {
      throw new ApiError(0, `invalid sse frame: ${data}`);
    }
    if (parsed.error !== undefined) {
      throw new ApiError(0, JSON.stringify(parsed.error));
    }
    const delta = parsed.choices?.[0]?.delta;
    if (delta?.reasoning_content || delta?.reasoning) options.onReasoning?.();
    if (delta?.content) yield delta.content;
  }
}

function isRetryable(error: unknown): boolean {
  // Never retry an explicit abort; only retry network failures and 429/5xx.
  if (error instanceof Error && error.name === 'AbortError') return false;
  if (error instanceof ApiError) {
    return error.status === 0 || error.status === 429 || error.status >= 500;
  }
  return true;
}

export async function* streamChatWithRetry(options: ChatOptions, retries = 1): AsyncGenerator<string> {
  for (let attempt = 0; ; attempt += 1) {
    let received = false;
    try {
      for await (const delta of streamChat(options)) {
        received = true;
        yield delta;
      }
      return;
    } catch (error) {
      if (received || attempt >= retries || !isRetryable(error)) throw error;
    }
  }
}

export async function completeChat(options: ChatOptions): Promise<string> {
  const response = await request(endpoint(options.baseUrl, '/chat/completions'), {
    method: 'POST',
    headers: headers(options.apiKey),
    signal: requestSignal(options, options.signal),
    body: JSON.stringify(chatBody(options, false))
  });

  if (!response.ok) {
    const body = await response.text();
    if (options.jsonMode && response.status === 400) {
      return completeChat({ ...options, jsonMode: false });
    }
    throw new ApiError(response.status, body);
  }

  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new ApiError(0, 'missing message content');
  return content;
}

export async function embedTexts(
  options: ApiOptions & { model: string; input: string[]; signal?: AbortSignal }
): Promise<number[][]> {
  const bodyText = JSON.stringify({
    model: options.model,
    input: options.input.map(sanitizeText)
  });
  const response = await request(endpoint(options.baseUrl, '/embeddings'), {
    method: 'POST',
    headers: headers(options.apiKey),
    signal: requestSignal(options, options.signal),
    // Send raw UTF-8 bytes so the server's Content-Length always matches.
    body: new TextEncoder().encode(bodyText)
  });

  if (!response.ok) throw new ApiError(response.status, await response.text());

  const payload = (await response.json()) as { data?: Array<{ embedding: number[] }> };
  if (!payload.data || payload.data.length !== options.input.length) {
    throw new ApiError(0, 'embedding count mismatch');
  }
  return payload.data.map((item) => item.embedding);
}

const ALLOWED_TYPES: QuestionType[] = ['mcq', 'fill', 'short', 'calc', 'proof', 'judge', 'other'];

export async function extractQuestion(
  options: ApiOptions & { model: string; imageDataUrl: string }
): Promise<QuestionInfo> {
  const content = await completeChat({
    ...options,
    messages: buildQuestionMessages(options.imageDataUrl),
    jsonMode: true,
    timeoutMs: LIMITS.QUESTION_TIMEOUT_MS
  });
  const cleaned = content
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  const parsed = JSON.parse(cleaned) as { type?: string; question_text?: string };
  const type = ALLOWED_TYPES.includes(parsed.type as QuestionType)
    ? (parsed.type as QuestionType)
    : 'other';
  return { type, questionText: parsed.question_text ?? '' };
}

const TRANSCRIBE_PROMPT = '请忠实转写图片中的文字，用于资料索引。保留公式与符号，输出纯文本，不要解释、不要总结。';

export async function transcribeImage(
  options: ApiOptions & { model: string; imageDataUrl: string }
): Promise<string> {
  return completeChat({
    ...options,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: TRANSCRIBE_PROMPT },
          { type: 'image_url', image_url: { url: options.imageDataUrl } }
        ]
      }
    ]
  });
}
