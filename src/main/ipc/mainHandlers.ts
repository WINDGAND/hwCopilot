import { clipboard, dialog, ipcMain } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import type { AppConfig, GenerationConfig, ModelConfig } from '../../shared/types';
import { ANSWER_DETAILS, isValidExtraParams, REASONING_EFFORTS } from '../../shared/generation';
import type {
  BootstrapState,
  ConnectionResult,
  ImportResult,
  ProbeEmbeddingInput,
  ProbeEmbeddingResult,
  SaveConfigResult,
  TestConnectionInput
} from '../../shared/ipc';
import { CH } from '../../shared/ipc';
import type { AppState } from '../appState';
import type { SecretStore } from '../secrets';
import { loadConfig, saveConfig } from '../config';
import {
  countDocuments,
  createDocument,
  createLibrary,
  deleteDocument,
  deleteLibrary,
  findDocumentByHash,
  listAllDocuments,
  listDocuments,
  listLibraries,
  renameLibrary,
  resetLibraryIndex,
  updateDocumentStatus
} from '../db/catalog';
import { createChat, deleteChat, listChats, renameChat } from '../db/chats';
import { listMessages } from '../db/messages';
import { recreateVectorTable } from '../db/database';
import { LIMITS } from '../../shared/constants';
import { ApiError, completeChat, embedTexts, extractQuestion } from '../api/openai';

const PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Prefer the provider's own message over "api error 404: {…json…}". */
function connectionError(error: unknown): string {
  if (error instanceof ApiError) {
    try {
      const parsed = JSON.parse(error.body) as { error?: { message?: string } };
      if (parsed.error?.message) return parsed.error.message;
    } catch {
      // Not JSON; fall through to the generic message.
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export interface MainIpcDeps {
  state: AppState;
  secrets: SecretStore;
  configFile: string;
  dataRoot: string;
  applyHotkeys: (config: AppConfig) => { failed: string[] };
  notify: () => void;
}

function requireDb(deps: MainIpcDeps) {
  if (!deps.state.db) throw new Error('database is not available');
  return deps.state.db;
}

function bootstrap(deps: MainIpcDeps): BootstrapState {
  const db = requireDb(deps);
  const libraries = listLibraries(db);
  const documentsByLibrary: Record<string, ReturnType<typeof listDocuments>> = {};
  for (const library of libraries) documentsByLibrary[library.id] = listDocuments(db, library.id);
  return {
    config: deps.state.config ?? loadConfig(deps.configFile),
    hasApiKey: Boolean(deps.secrets.load()),
    libraries,
    documentsByLibrary,
    chats: listChats(db),
    activeChatId: deps.state.activeChatId
  };
}

function validateModels(models: ModelConfig): void {
  if (!models.baseUrl.trim()) throw new Error('baseUrl 不能为空');
  if (!Number.isInteger(models.embeddingDim) || models.embeddingDim < 32 || models.embeddingDim > 8192) {
    throw new Error('embedding 维度必须是 32–8192 的整数');
  }
}

function validateGeneration(generation: GenerationConfig): void {
  if (!ANSWER_DETAILS.includes(generation.answerDetail)) throw new Error('未知的回答详细度');
  if (!REASONING_EFFORTS.includes(generation.reasoningEffort)) throw new Error('未知的思考强度');
  if (!isValidExtraParams(generation.extraParams)) {
    throw new Error('额外请求参数必须是合法的 JSON 对象，例如 {"enable_thinking": true}');
  }
}

export function registerMainIpc(deps: MainIpcDeps): void {
  ipcMain.handle(CH.mainBootstrap, () => bootstrap(deps));

  ipcMain.handle(CH.mainCreateLibrary, (_event, name: string) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) throw new Error('资料库名称不能为空');
    const library = createLibrary(requireDb(deps), trimmed);
    deps.notify();
    return library;
  });

  ipcMain.handle(CH.mainRenameLibrary, (_event, payload: { id: string; name: string }) => {
    const trimmed = String(payload.name ?? '').trim();
    if (!trimmed) throw new Error('资料库名称不能为空');
    renameLibrary(requireDb(deps), payload.id, trimmed);
    deps.notify();
  });

  ipcMain.handle(CH.mainDeleteLibrary, (_event, id: string) => {
    const db = requireDb(deps);
    deleteLibrary(db, id);
    // The DB commit is the source of truth; the copied PDFs are best-effort.
    const root = resolve(deps.dataRoot, 'libraries');
    const directory = resolve(root, String(id ?? ''));
    const rel = relative(root, directory);
    if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
      try {
        rmSync(directory, { recursive: true, force: true });
      } catch {
        // An orphaned directory is harmless; do not fail the deletion.
      }
    }
    deps.notify();
  });

  ipcMain.handle(CH.mainImportFiles, async (_event, libraryId: string): Promise<ImportResult> => {
    const db = requireDb(deps);
    const libraries = listLibraries(db);
    if (!libraries.some((library) => library.id === libraryId)) throw new Error('library not found');

    const librariesRoot = resolve(deps.dataRoot, 'libraries');
    const directory = resolve(librariesRoot, libraryId);
    const rel = relative(librariesRoot, directory);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('invalid library path');

    const picked = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (picked.canceled) return { imported: 0, skipped: 0, failed: 0 };

    let imported = 0;
    let skipped = 0;
    let failed = 0;

    for (const sourcePath of picked.filePaths) {
      try {
        if (!sourcePath.toLowerCase().endsWith('.pdf')) {
          skipped += 1;
          continue;
        }
        if (countDocuments(db, libraryId) >= LIMITS.FILES_PER_LIBRARY) {
          skipped += 1;
          continue;
        }
        const buffer = readFileSync(sourcePath);
        const sha256 = createHash('sha256').update(buffer).digest('hex');
        if (findDocumentByHash(db, libraryId, sha256)) {
          skipped += 1;
          continue;
        }
        mkdirSync(directory, { recursive: true });
        const filePath = join(directory, `${randomUUID()}.pdf`);
        try {
          writeFileSync(filePath, buffer);
        } catch (error) {
          // Do not leave a partial copy behind if the write failed midway.
          try {
            if (existsSync(filePath)) unlinkSync(filePath);
          } catch {
            // Ignore cleanup failures.
          }
          throw error;
        }

        let documentId: string | null = null;
        try {
          const document = createDocument(db, {
            libraryId,
            title: basename(sourcePath),
            filePath,
            sha256,
            pageCount: null
          });
          documentId = document.id;
          updateDocumentStatus(db, document.id, 'processing');
          deps.state.ingestManager?.enqueue(document.id);
          imported += 1;
        } catch (error) {
          // Roll back both the row and the copied file so the import can be retried.
          if (documentId) {
            try {
              deleteDocument(db, documentId);
            } catch {
              // Ignore rollback failures.
            }
          }
          try {
            if (existsSync(filePath)) unlinkSync(filePath);
          } catch {
            // Ignore cleanup failures; the file is still counted as failed.
          }
          throw error;
        }
      } catch {
        failed += 1;
      }
    }

    deps.notify();
    return { imported, skipped, failed };
  });

  ipcMain.handle(CH.mainRetryDocument, (_event, id: string) => {
    const db = requireDb(deps);
    updateDocumentStatus(db, id, 'processing');
    deps.state.ingestManager?.enqueue(id);
    deps.notify();
  });

  ipcMain.handle(CH.mainReindexLibrary, (_event, id: string) => {
    const db = requireDb(deps);
    resetLibraryIndex(db, id);
    for (const document of listAllDocuments(db).filter((doc) => doc.libraryId === id)) {
      updateDocumentStatus(db, document.id, 'processing');
      deps.state.ingestManager?.enqueue(document.id);
    }
    deps.notify();
  });

  ipcMain.handle(CH.mainSaveConfig, (_event, config: AppConfig): SaveConfigResult => {
    validateModels(config.models);
    validateGeneration(config.generation);
    const previousDim = deps.state.config?.models.embeddingDim;
    const dimChanged = Boolean(deps.state.db && previousDim && previousDim !== config.models.embeddingDim);

    // Migrate the vector table before persisting the new config: if the
    // migration throws, the old config must stay in effect. Cancel any active
    // ingest first so an in-flight worker cannot write into the dropped table.
    if (dimChanged && deps.state.db) {
      deps.state.ingestManager?.cancelAll();
      recreateVectorTable(deps.state.db, config.models.embeddingDim);
    }

    saveConfig(deps.configFile, config);
    deps.state.config = config;
    const hotkeys = deps.applyHotkeys(config);

    let reindexed = false;
    if (dimChanged && deps.state.db) {
      for (const document of listAllDocuments(deps.state.db)) {
        updateDocumentStatus(deps.state.db, document.id, 'processing');
        deps.state.ingestManager?.enqueue(document.id);
      }
      reindexed = true;
    }

    deps.notify();
    return { failedHotkeys: hotkeys.failed, reindexed };
  });

  ipcMain.handle(CH.mainSaveApiKey, (_event, key: string) => {
    const trimmed = String(key ?? '').trim();
    if (!trimmed) throw new Error('API Key 不能为空');
    deps.secrets.save(trimmed);
    deps.notify();
  });

  ipcMain.handle(
    CH.mainTestConnection,
    async (_event, input: TestConnectionInput | string): Promise<ConnectionResult> => {
      const config = deps.state.config;
      if (!config) return { ok: false, message: '配置未加载' };
      const role = typeof input === 'string' ? input : input?.role;
      if (role !== 'chat' && role !== 'vision' && role !== 'embedding') {
        return { ok: false, message: '未知的测试类型' };
      }
      const draft = typeof input === 'string' ? null : input;
      const baseUrl = String(draft?.baseUrl || config.models.baseUrl).trim();
      const apiKey = String(draft?.apiKey || '').trim() || deps.secrets.load();
      const fallback =
        role === 'chat'
          ? config.models.chatModel
          : role === 'vision'
            ? config.models.visionModel
            : config.models.embeddingModel;
      const model = String(draft?.model || fallback).trim();
      if (!baseUrl || !model) return { ok: false, message: '请填写 Base URL 与模型' };
      if (!apiKey) return { ok: false, message: '请先填写或保存 API Key' };
      const base = { baseUrl, apiKey };
      try {
        if (role === 'chat') {
          await completeChat({
            ...base,
            model,
            messages: [{ role: 'user', content: '只回复 ok' }]
          });
        } else if (role === 'embedding') {
          await embedTexts({ ...base, model, input: ['ping'] });
        } else {
          await extractQuestion({
            ...base,
            model,
            imageDataUrl: PIXEL_PNG
          });
        }
        return { ok: true, message: '连接成功' };
      } catch (error) {
        return { ok: false, message: connectionError(error) };
      }
    }
  );

  ipcMain.handle(
    CH.mainProbeEmbedding,
    async (_event, input: ProbeEmbeddingInput): Promise<ProbeEmbeddingResult> => {
      const baseUrl = String(input?.baseUrl ?? '').trim();
      const model = String(input?.model ?? '').trim();
      if (!baseUrl || !model) return { ok: false, message: '请填写 Base URL 与 Embedding 模型' };
      try {
        const apiKey = String(input?.apiKey ?? '').trim() || deps.secrets.load();
        if (!apiKey) return { ok: false, message: '请先填写 API Key' };
        const vectors = await embedTexts({ baseUrl, apiKey, model, input: ['连接测试'] });
        const dimension = vectors[0]?.length ?? 0;
        if (!dimension) return { ok: false, message: '接口未返回向量' };
        return { ok: true, message: `连接成功，向量维度 ${dimension}`, dimension };
      } catch (error) {
        return { ok: false, message: connectionError(error) };
      }
    }
  );

  ipcMain.handle(CH.mainCreateChat, (_event, libraryIds: string[]) => {
    const db = requireDb(deps);
    const existing = new Set(listLibraries(db).map((library) => library.id));
    const valid = (libraryIds ?? []).filter((id) => existing.has(id));
    if (valid.length === 0) throw new Error('至少选择一个资料库');
    const chat = createChat(db, valid);
    deps.state.activeChatId = chat.id;
    deps.notify();
    return chat;
  });

  ipcMain.handle(CH.mainRenameChat, (_event, input: { chatId: string; title: string }) => {
    const db = requireDb(deps);
    const chatId = String(input?.chatId ?? '');
    const title = String(input?.title ?? '').trim().slice(0, 80);
    if (!chatId) throw new Error('聊天不存在');
    if (!title) throw new Error('标题不能为空');
    renameChat(db, chatId, title);
    deps.notify();
  });

  ipcMain.handle(CH.mainDeleteChat, (_event, chatId: string) => {
    const db = requireDb(deps);
    const id = String(chatId ?? '');
    if (!id) throw new Error('聊天不存在');
    deleteChat(db, id);
    if (deps.state.activeChatId === id) {
      deps.state.activeChatId = listChats(db)[0]?.id ?? null;
    }
    deps.notify();
  });

  ipcMain.handle(CH.mainSelectChat, (_event, chatId: string) => {
    deps.state.activeChatId = chatId;
    deps.notify();
  });

  ipcMain.handle(CH.mainGetMessages, (_event, chatId: string) => listMessages(requireDb(deps), chatId));

  ipcMain.handle(CH.mainCopyText, (_event, text: string) => {
    clipboard.writeText(String(text ?? ''));
  });
}
