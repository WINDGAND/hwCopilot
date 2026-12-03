import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/main/db/database';
import { createDocument, createLibrary, insertChunks, insertVectors } from '../../src/main/db/catalog';
import { createChat } from '../../src/main/db/chats';
import { listMessages } from '../../src/main/db/messages';
import { askQuestion, type OrchestratorDeps } from '../../src/main/answer/orchestrator';
import type { ChatOptions } from '../../src/main/api/openai';
import type { ModelConfig } from '../../src/shared/types';
import { LIMITS } from '../../src/shared/constants';

let dir: string;
let db: Db;

const models: ModelConfig = {
  baseUrl: 'http://x/v1',
  chatModel: 'chat-model',
  visionModel: 'vision-model',
  embeddingModel: 'emb-model',
  embeddingDim: 4
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'se-orch-'));
  db = new Db(join(dir, 'o.db'), 4);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function setup(libraryNames: string[] = ['库']) {
  const libraries = libraryNames.map((name) => createLibrary(db, name));
  for (const library of libraries) {
    const doc = createDocument(db, {
      libraryId: library.id,
      title: '上册.pdf',
      filePath: 'C:/tmp/上册.pdf',
      sha256: `hash-${library.id}`,
      pageCount: 10
    });
    const ids = insertChunks(db, doc.id, [
      { pageFrom: 1, pageTo: 1, seq: 0, text: '重要极限 lim(x→0) sinx/x = 1' }
    ]);
    insertVectors(db, ids, [[1, 0, 0, 0]]);
  }
  const chat = createChat(db, libraries.map((library) => library.id));
  return { chat, libraries };
}

function deps(overrides: Partial<OrchestratorDeps> = {}): OrchestratorDeps {
  return {
    db,
    getModels: () => models,
    getApiKey: () => 'key',
    streamChat: async function* () {
      yield '【答案】\nB\n【解析】\n理由\n【引用】\n- 库/上册.pdf 第 1 页';
    },
    embedTexts: async () => [[1, 0, 0, 0]],
    extractQuestion: async () => ({ type: 'mcq', questionText: '题干' }),
    writeClipboard: () => undefined,
    ...overrides
  };
}

const input = (chatId: string, note = '') => ({
  chatId,
  messageId: 'assistant-1',
  note,
  imageDataUrl: 'data:image/png;base64,AAA',
  imagePath: 'C:/tmp/shot.png'
});

describe('askQuestion', () => {
  it('writes the answer to clipboard, validates citations and persists messages', async () => {
    const { chat } = setup();
    const copied: string[] = [];
    const events: string[] = [];
    const answerEvents: Array<{ answer: string; copied: boolean }> = [];
    const result = await askQuestion(
      deps({ writeClipboard: (text) => copied.push(text) }),
      input(chat.id, '用重要极限'),
      (event) => {
        // Partial (streaming) events are checked separately below.
        if (!event.type.endsWith('Partial')) events.push(event.type);
        if (event.type === 'answer') answerEvents.push({ answer: event.answer, copied: event.copied });
      }
    );

    expect(copied).toEqual(['B']);
    expect(answerEvents).toEqual([{ answer: 'B', copied: true }]);
    expect(result.status).toBe('ok');
    expect(result.answer).toBe('B');
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0].valid).toBe(true);
    expect(events).toEqual(['answer', 'analysis', 'citations', 'done']);

    const messages = listMessages(db, chat.id);
    expect(messages).toHaveLength(2);
    expect(messages.find((message) => message.role === 'assistant')).toMatchObject({
      role: 'assistant',
      answer: 'B',
      status: 'ok'
    });
  });

  it('reports copied=false when the clipboard write throws', async () => {
    const { chat } = setup();
    const answerEvents: Array<{ answer: string; copied: boolean }> = [];
    const result = await askQuestion(
      deps({
        writeClipboard: () => {
          throw new Error('clipboard locked');
        }
      }),
      input(chat.id),
      (event) => {
        if (event.type === 'answer') answerEvents.push({ answer: event.answer, copied: event.copied });
      }
    );
    expect(answerEvents).toEqual([{ answer: 'B', copied: false }]);
    expect(result.status).toBe('ok');
    expect(result.answer).toBe('B');
  });

  it('never copies when the analysis marker is missing', async () => {
    const { chat } = setup();
    const copied: string[] = [];
    const result = await askQuestion(
      deps({
        streamChat: async function* () {
          yield '【答案】\nB';
        },
        writeClipboard: (text) => copied.push(text)
      }),
      input(chat.id)
    );
    expect(copied).toEqual([]);
    expect(result.status).toBe('incomplete');
    expect(result.answer).toBeNull();
  });

  it('persists an error status when the stream throws before any answer', async () => {
    const { chat } = setup();
    const copied: string[] = [];
    const events: string[] = [];
    const result = await askQuestion(
      deps({
        streamChat: async function* (): AsyncGenerator<string> {
          throw new Error('boom');
        },
        writeClipboard: (text) => copied.push(text)
      }),
      input(chat.id),
      (event) => events.push(event.type)
    );
    expect(copied).toEqual([]);
    expect(result.status).toBe('error');
    expect(events).toContain('error');
    const messages = listMessages(db, chat.id);
    expect(messages.find((message) => message.role === 'assistant')?.status).toBe('error');
  });

  it('falls back to the note when question recognition fails', async () => {
    const { chat } = setup();
    let received: ChatOptions | null = null;
    let copied: string | null = null;
    await askQuestion(
      deps({
        extractQuestion: async () => {
          throw new Error('vision down');
        },
        streamChat: async function* (options) {
          received = options;
          yield '【答案】\nC\n【解析】\n理由\n【引用】\n无';
        },
        writeClipboard: (text) => (copied = text)
      }),
      input(chat.id, '只写最终答案')
    );
    expect(copied).toBe('C');
    const messages = (received as ChatOptions | null)?.messages ?? [];
    const userMessage = messages.find((message) => message.role === 'user');
    const userText =
      typeof userMessage?.content === 'string'
        ? userMessage.content
        : (userMessage?.content ?? [])
            .filter((part) => part.type === 'text')
            .map((part) => part.text)
            .join('');
    expect(userText).toContain('题目：\n只写最终答案');
    expect(userText).not.toContain('（见截图）');
    expect(JSON.stringify(messages)).not.toContain('（见截图）');
  });

  it('applies the answer detail and thinking settings to the request', async () => {
    const { chat } = setup();
    let received: ChatOptions | null = null;
    await askQuestion(
      deps({
        getGeneration: () => ({
          answerDetail: 'detailed',
          reasoningEffort: 'high',
          extraParams: '{"enable_thinking": true}'
        }),
        streamChat: async function* (options) {
          received = options;
          yield '【答案】\nB\n【解析】\n理由\n【引用】\n无';
        }
      }),
      input(chat.id)
    );
    const options = received as ChatOptions | null;
    expect(options?.reasoningEffort).toBe('high');
    expect(options?.extraBody).toEqual({ enable_thinking: true });
    expect(options?.timeoutMs).toBe(LIMITS.ANSWER_TIMEOUT_MS);
    expect(options?.messages[0].content).toContain('本次作答详细度：详尽');
  });

  it('rejects chats without mounted libraries', async () => {
    const chat = createChat(db, []);
    await expect(askQuestion(deps(), input(chat.id))).rejects.toThrow('no libraries mounted');
  });

  it('degrades when retrieval fails', async () => {
    const { chat } = setup();
    const events: string[] = [];
    const result = await askQuestion(
      deps({
        embedTexts: async () => {
          throw new Error('embedding down');
        }
      }),
      input(chat.id),
      (event) => events.push(event.type)
    );
    expect(result.status).toBe('ok');
    expect(result.retrievalFailed).toBe(true);
    expect(result.citations).toEqual([]);
    expect(events).toContain('done');
  });
});
