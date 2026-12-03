import type {
  AnswerResult,
  ChatMessage,
  Citation,
  GenerationConfig,
  MessageRecord,
  MessageStatus,
  ModelConfig,
  QuestionInfo,
  RetrievedChunk
} from '../../shared/types';
import { parseExtraParams } from '../../shared/generation';
import type { Db } from '../db/database';
import { getChat, getChatLibraries, touchChat } from '../db/chats';
import { insertMessage, listMessages } from '../db/messages';
import { retrieveChunks } from '../rag/retrieval';
import { LIMITS } from '../../shared/constants';
import type { ChatOptions } from '../api/openai';
import { AnswerStreamParser, type ParserEvent } from './parser';
import { sourcesFromChunks, validateCitations } from './citations';
import { buildAnswerMessages } from './prompt';

export interface OrchestratorDeps {
  db: Db;
  getModels: () => ModelConfig;
  getGeneration?: () => GenerationConfig;
  getApiKey: () => string;
  streamChat: (options: ChatOptions) => AsyncGenerator<string>;
  embedTexts: (options: {
    baseUrl: string;
    apiKey: string;
    model: string;
    input: string[];
  }) => Promise<number[][]>;
  extractQuestion: (options: {
    baseUrl: string;
    apiKey: string;
    model: string;
    imageDataUrl: string;
  }) => Promise<QuestionInfo>;
  writeClipboard: (text: string) => void;
}

export interface AskQuestionInput {
  chatId: string;
  messageId: string;
  note: string;
  imageDataUrl?: string;
  imagePath?: string | null;
}

/** Recent turns as chat messages: user questions and the answers they got. */
function historyMessages(all: MessageRecord[]): ChatMessage[] {
  const turns: ChatMessage[] = [];
  for (const message of all) {
    if (message.status === 'error') continue;
    if (message.role === 'user') {
      const text = message.text?.trim();
      if (text) turns.push({ role: 'user', content: text });
    } else {
      const answer = message.answer?.trim();
      if (answer) turns.push({ role: 'assistant', content: answer });
    }
  }
  return turns.slice(-LIMITS.HISTORY_MESSAGES);
}

export type OrchestratorEvent =
  | { type: 'thinking' }
  | { type: 'answerPartial'; answer: string }
  | { type: 'answer'; answer: string; copied: boolean }
  | { type: 'analysisPartial'; analysis: string }
  | { type: 'analysis'; analysis: string }
  | { type: 'citations'; citations: Citation[] }
  | { type: 'error'; message: string; partialAnswer: string | null }
  | { type: 'done'; result: AnswerResult };

export async function askQuestion(
  deps: OrchestratorDeps,
  input: AskQuestionInput,
  onEvent: (event: OrchestratorEvent) => void = () => undefined
): Promise<AnswerResult> {
  const chat = getChat(deps.db, input.chatId);
  if (!chat) throw new Error('chat not found');
  const libraries = getChatLibraries(deps.db, input.chatId);
  if (libraries.length === 0) throw new Error('no libraries mounted');

  const models = deps.getModels();
  const generation = deps.getGeneration?.();
  const apiKey = deps.getApiKey();
  const hasImage = Boolean(input.imageDataUrl);

  let question: QuestionInfo | null = null;
  if (hasImage && models.visionModel) {
    try {
      question = await deps.extractQuestion({
        baseUrl: models.baseUrl,
        apiKey,
        model: models.visionModel,
        imageDataUrl: input.imageDataUrl as string
      });
    } catch {
      question = null;
    }
  }

  const questionText = question?.questionText?.trim() || input.note.trim();
  // Read the history before this question is stored, so it is not repeated.
  const history = historyMessages(listMessages(deps.db, input.chatId));
  insertMessage(deps.db, {
    chatId: input.chatId,
    role: 'user',
    // Keep the recognised question, not just the typed note, so that a
    // follow-up can refer back to it.
    text: input.note || questionText || null,
    imagePath: input.imagePath ?? null,
    questionType: question?.type ?? null,
    status: 'ok'
  });

  let chunks: RetrievedChunk[] = [];
  let retrievalFailed = false;
  const query = [questionText, input.note].filter((value) => value.length > 0).join('\n').trim();

  if (query) {
    try {
      chunks = await retrieveChunks({
        db: deps.db,
        libraryIds: libraries.map((library) => library.id),
        query,
        embed: async (text) => {
          const vectors = await deps.embedTexts({
            baseUrl: models.baseUrl,
            apiKey,
            model: models.embeddingModel,
            input: [text]
          });
          return vectors[0] ?? [];
        }
      });
    } catch {
      retrievalFailed = true;
    }
  }

  const promptChunks = chunks.slice(0, LIMITS.PROMPT_CHUNKS);
  const messages = buildAnswerMessages({
    questionText,
    note: input.note,
    imageDataUrl: input.imageDataUrl,
    chunks: promptChunks,
    detail: generation?.answerDetail,
    history
  });
  const answerModel = hasImage && models.visionModel ? models.visionModel : models.chatModel;

  const parser = new AnswerStreamParser();
  let thinkingReported = false;
  const state = { answer: null as string | null, analysis: '', citationsText: '', error: null as string | null };

  const handle = (events: ParserEvent[]): void => {
    for (const event of events) {
      if (event.type === 'answerPartial') {
        onEvent({ type: 'answerPartial', answer: event.answer });
      } else if (event.type === 'analysisPartial') {
        onEvent({ type: 'analysisPartial', analysis: event.analysis });
      } else if (event.type === 'answerReady') {
        state.answer = event.answer;
        let copied = false;
        try {
          deps.writeClipboard(event.answer);
          copied = true;
        } catch {
          // Clipboard failures are non-fatal; the panel keeps a copy button.
        }
        onEvent({ type: 'answer', answer: event.answer, copied });
      } else if (event.type === 'analysisReady') {
        state.analysis = event.analysis;
        onEvent({ type: 'analysis', analysis: event.analysis });
      } else if (event.type === 'citationsReady') {
        state.citationsText = event.citationsText;
      }
    }
  };

  try {
    for await (const delta of deps.streamChat({
      baseUrl: models.baseUrl,
      apiKey,
      model: answerModel,
      messages,
      reasoningEffort: generation?.reasoningEffort ?? 'default',
      extraBody: parseExtraParams(generation?.extraParams),
      // Thinking + a full step-by-step solution can easily exceed the 60 s
      // default that was meant for short test requests.
      timeoutMs: LIMITS.ANSWER_TIMEOUT_MS,
      onReasoning: () => {
        if (thinkingReported) return;
        thinkingReported = true;
        onEvent({ type: 'thinking' });
      }
    })) {
      handle(parser.feed(delta));
    }
    handle(parser.finish());
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    handle(parser.finish());
  }

  const sources = sourcesFromChunks(promptChunks);
  const citations = sources.length > 0 ? validateCitations(state.citationsText, sources) : [];
  const status: MessageStatus = state.error ? 'error' : state.answer ? 'ok' : 'incomplete';

  insertMessage(deps.db, {
    id: input.messageId,
    chatId: input.chatId,
    role: 'assistant',
    answer: state.answer,
    analysis: state.analysis,
    citations,
    model: answerModel,
    status
  });
  touchChat(deps.db, input.chatId);

  if (state.error) {
    onEvent({ type: 'error', message: state.error, partialAnswer: state.answer });
  } else {
    onEvent({ type: 'citations', citations });
  }

  const result: AnswerResult = {
    answer: state.answer,
    analysis: state.analysis,
    citations,
    status,
    raw: parser.text,
    retrievalFailed
  };
  onEvent({ type: 'done', result });
  return result;
}
