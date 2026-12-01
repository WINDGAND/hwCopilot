import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ApiError,
  completeChat,
  embedTexts,
  extractQuestion,
  streamChat,
  streamChatWithRetry
} from '../../src/main/api/openai';

let server: Server;
let baseUrl = '';
let chatRequests = 0;
let embeddingRaw = '';
let lastChatBody: Record<string, unknown> | null = null;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => resolve(body));
  });
}

function textFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part && part.type === 'text')
      .map((part) => part.text)
      .join('\n');
  }
  return '';
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function sendSse(res: ServerResponse, deltas: string[]): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  let index = 0;
  const timer = setInterval(() => {
    if (index < deltas.length) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: deltas[index] } }] })}\n\n`);
      index += 1;
    } else {
      clearInterval(timer);
      res.end('data: [DONE]\n\n');
    }
  }, 5);
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = req.url ?? '';
    const raw = await readBody(req);
    const body = JSON.parse(raw || '{}');
    if (req.headers.authorization !== 'Bearer test-key') {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }
    if (url === '/v1/embeddings') {
      embeddingRaw = raw;
      sendJson(res, 200, {
        data: body.input.map((_: string, i: number) => ({ embedding: [i + 1, 0, 0, 0] }))
      });
      return;
    }
    if (url === '/v1/chat/completions') {
      chatRequests += 1;
      lastChatBody = body;
      if (body.response_format && body.model === 'json-reject') {
        sendJson(res, 400, { error: 'response_format not supported' });
        return;
      }
      const systemText = textFromContent(body.messages?.[0]?.content);
      const userText = textFromContent(body.messages?.[1]?.content ?? body.messages?.[0]?.content);
      if (body.stream) {
        if (body.model === 'retry-once' && chatRequests === 1) {
          sendJson(res, 500, { error: 'temporary' });
          return;
        }
        if (body.model === 'always-500') {
          sendJson(res, 500, { error: 'temporary' });
          return;
        }
        if (body.model === 'always-400') {
          sendJson(res, 400, { error: 'bad request' });
          return;
        }
        if (body.model === 'sse-error') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end(`data: ${JSON.stringify({ error: { message: 'rate limited' } })}\n\n`);
          return;
        }
        if (body.model === 'cjk-flush') {
          // Split a multibyte character across TCP chunks and omit the trailing
          // newline so the client must flush its decoder at EOF.
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          const frame = `data: ${JSON.stringify({ choices: [{ delta: { content: '答案' } }] })}`;
          const bytes = Buffer.from(frame, 'utf8');
          const splitAt = bytes.indexOf(Buffer.from('答')) + 1;
          res.write(bytes.subarray(0, splitAt));
          setTimeout(() => res.end(bytes.subarray(splitAt)), 5);
          return;
        }
        sendSse(res, ['【答案】', '\nB\n', '【解析】', '\n因为…', '【引用】', '\n无']);
        return;
      }
      if (userText.includes('题目识别器')) {
        sendJson(res, 200, {
          choices: [{ message: { content: '```json\n{"type":"mcq","question_text":"题干"}\n```' } }]
        });
        return;
      }
      sendJson(res, 200, {
        choices: [{ message: { content: '【答案】\nB\n【解析】\n理由\n【引用】\n无' } }]
      });
      return;
    }
    sendJson(res, 404, { error: 'not found' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  baseUrl = `http://127.0.0.1:${address.port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

// NOTE: baseUrl is assigned in beforeAll, after module evaluation. A getter keeps
// `...auth` spreads and `auth.baseUrl` reads current, per the brief's intent.
const auth = {
  get baseUrl() {
    return baseUrl;
  },
  apiKey: 'test-key'
};

describe('streamChat', () => {
  it('yields deltas from sse', async () => {
    const deltas: string[] = [];
    for await (const delta of streamChat({
      ...auth,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }]
    })) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toBe('【答案】\nB\n【解析】\n因为…【引用】\n无');
  });

  it('sends reasoning effort and extra provider parameters', async () => {
    lastChatBody = null;
    for await (const _delta of streamChat({
      ...auth,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      reasoningEffort: 'high',
      extraBody: { enable_thinking: true, thinking: { type: 'enabled' } }
    })) {
      // Drain the stream.
    }
    expect(lastChatBody).toMatchObject({
      reasoning_effort: 'high',
      enable_thinking: true,
      thinking: { type: 'enabled' },
      model: 'm',
      stream: true
    });
  });

  it('leaves reasoning effort out when following the model default', async () => {
    lastChatBody = null;
    for await (const _delta of streamChat({
      ...auth,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      reasoningEffort: 'default'
    })) {
      // Drain the stream.
    }
    expect(lastChatBody).not.toHaveProperty('reasoning_effort');
  });

  it('throws ApiError on unauthorized', async () => {
    const iterator = streamChat({
      baseUrl,
      apiKey: 'wrong',
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }]
    });
    await expect(iterator.next()).rejects.toBeInstanceOf(ApiError);
  });

  it('retries once before any delta', async () => {
    chatRequests = 0;
    const deltas: string[] = [];
    for await (const delta of streamChatWithRetry(
      { ...auth, model: 'retry-once', messages: [{ role: 'user', content: 'hi' }] },
      1
    )) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toContain('【答案】');
    expect(chatRequests).toBe(2);
  });

  it('throws ApiError on an SSE error frame', async () => {
    const iterator = streamChat({
      ...auth,
      model: 'sse-error',
      messages: [{ role: 'user', content: 'hi' }]
    });
    await expect(iterator.next()).rejects.toBeInstanceOf(ApiError);
  });

  it('flushes a split CJK tail without a trailing newline', async () => {
    const deltas: string[] = [];
    for await (const delta of streamChat({
      ...auth,
      model: 'cjk-flush',
      messages: [{ role: 'user', content: 'hi' }]
    })) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toBe('答案');
  });

  it('does not retry 4xx responses', async () => {
    chatRequests = 0;
    const iterator = streamChatWithRetry(
      { ...auth, model: 'always-400', messages: [{ role: 'user', content: 'hi' }] },
      1
    );
    await expect(iterator.next()).rejects.toBeInstanceOf(ApiError);
    expect(chatRequests).toBe(1);
  });

  it('retries 5xx up to the configured limit', async () => {
    chatRequests = 0;
    const iterator = streamChatWithRetry(
      { ...auth, model: 'always-500', messages: [{ role: 'user', content: 'hi' }] },
      1
    );
    await expect(iterator.next()).rejects.toBeInstanceOf(ApiError);
    expect(chatRequests).toBe(2);
  });

  it('falls back when json mode is rejected', async () => {
    const deltas: string[] = [];
    for await (const delta of streamChat({
      ...auth,
      model: 'json-reject',
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true
    })) {
      deltas.push(delta);
    }
    expect(deltas.join('')).toContain('【答案】');
  });
});

describe('completeChat', () => {
  it('returns the full content', async () => {
    const text = await completeChat({ ...auth, model: 'm', messages: [{ role: 'user', content: 'hi' }] });
    expect(text).toContain('【答案】');
  });
});

describe('embedTexts', () => {
  it('returns one vector per input', async () => {
    const vectors = await embedTexts({ ...auth, model: 'emb', input: ['a', 'b'] });
    expect(vectors).toHaveLength(2);
    expect(vectors[1]).toEqual([2, 0, 0, 0]);
  });

  it('never serializes control characters or lone surrogates', async () => {
    await embedTexts({ ...auth, model: 'emb', input: ['ok\u0000\u0007\uD800bad'] });
    expect(embeddingRaw).not.toContain('\\u0000');
    expect(embeddingRaw.toLowerCase()).not.toContain('\\ud800');
    expect(embeddingRaw).toContain('ok');
  });
});

describe('extractQuestion', () => {
  it('parses fenced json into question info', async () => {
    const info = await extractQuestion({ ...auth, model: 'vision', imageDataUrl: 'data:image/png;base64,AAA' });
    expect(info).toEqual({ type: 'mcq', questionText: '题干' });
  });
});
