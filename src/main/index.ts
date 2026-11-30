import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  net,
  protocol,
  safeStorage,
  Tray
} from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, saveConfig } from './config';
import { createSecretStore, type SecretStore } from './secrets';
import { Db } from './db/database';
import { createAppState } from './appState';
import { createTray } from './tray';
import { HotkeyManager } from './hotkeys';
import { registerOverlayIpc, selectRegion } from './windows/overlay';
import { hideInputWindow, registerInputIpc, showInputWindow } from './windows/input';
import { hidePanelWindow, registerPanelIpc, showPanelWindow, updatePanelState } from './windows/panel';
import { IngestManager } from './rag/ingestManager';
import { spawnIngestWorker } from './rag/utilitySpawn';
import { persistIngestResult } from './rag/persist';
import {
  getDocument,
  listAllDocuments,
  resetProcessingToPending,
  updateDocumentStatus
} from './db/catalog';
import { listMessages } from './db/messages';
import { registerMainIpc } from './ipc/mainHandlers';
import { askQuestion, type OrchestratorDeps } from './answer/orchestrator';
import { streamChatWithRetry, embedTexts, extractQuestion } from './api/openai';
import { writeClipboard } from './answer/clipboard';
import { CH } from '../shared/ipc';
import type { AppConfig, PanelState } from '../shared/types';

if (process.env.SE_USER_DATA_DIR) {
  app.setPath('userData', process.env.SE_USER_DATA_DIR);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app-image', privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

const state = createAppState();
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let secrets: SecretStore | null = null;
let quitting = false;

function sendToMain(channel: string, ...args: unknown[]): void {
  const win = state.windows.main;
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  try {
    win.webContents.send(channel, ...args);
  } catch {
    // Never let a window send failure throw inside ingest manager callbacks.
  }
}

function notifyMain(): void {
  sendToMain(CH.mainStateChanged);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.local.searchengine');

  const userDataPath = (...parts: string[]): string => join(app.getPath('userData'), ...parts);

  function createMainWindow(): BrowserWindow {
    const win = new BrowserWindow({
      width: 1100,
      height: 760,
      show: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    win.once('ready-to-show', () => win.show());
    win.on('close', (event) => {
      if (!quitting) {
        event.preventDefault();
        win.hide();
      }
    });
    if (process.env.ELECTRON_RENDERER_URL) {
      void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/index.html`);
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'));
    }
    return win;
  }

  async function startCapture(): Promise<void> {
    let result: { dataUrl: string; png: Buffer } | null;
    try {
      result = await selectRegion();
    } catch (error) {
      console.error('capture failed', error);
      return;
    }
    if (!result) return;
    state.pendingImage = { dataUrl: result.dataUrl, png: result.png };
    showInputWindow(state);
  }

  app.whenReady().then(() => {
    protocol.handle('app-image', (request) => {
      const url = new URL(request.url);
      let filePath: string;
      try {
        filePath = decodeURIComponent(url.pathname.slice(1));
      } catch {
        return new Response('bad request', { status: 400 });
      }
      const userData = app.getPath('userData');
      const resolved = resolve(filePath);
      const rel = relative(userData, resolved);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
        return new Response('forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(resolved).toString());
    });

    const configFile = userDataPath('config.json');
    const config = loadConfig(configFile);
    saveConfig(configFile, config);
    state.config = config;
    secrets = createSecretStore(userDataPath('secrets.bin'), safeStorage);

    try {
      state.db = new Db(userDataPath('data.db'), config.models.embeddingDim);
    } catch (error) {
      dialog.showErrorBox('数据库初始化失败', error instanceof Error ? error.message : String(error));
    }

    if (state.db) {
      resetProcessingToPending(state.db);
      const manager = new IngestManager({
        workerPath: join(__dirname, 'ingestWorker.js'),
        spawn: spawnIngestWorker,
        getDocument: (id) => (state.db ? getDocument(state.db, id) : null),
        getModels: () =>
          state.config?.models ?? {
            baseUrl: '',
            chatModel: '',
            visionModel: '',
            embeddingModel: '',
            embeddingDim: 1024
          },
        getApiKey: () => secrets?.load() ?? '',
        onProgress: (documentId, stage, done, total) => {
          sendToMain(CH.mainProgress, { documentId, stage, done, total });
        },
        onResult: (documentId, result) => {
          try {
            if (state.db) persistIngestResult(state.db, documentId, result);
          } catch (error) {
            try {
              if (state.db) updateDocumentStatus(state.db, documentId, 'failed', String(error));
            } catch {
              // Never throw from manager callbacks: a throw would stall the ingest queue.
            }
          }
          notifyMain();
        },
        onError: (documentId, message) => {
          try {
            if (state.db) updateDocumentStatus(state.db, documentId, 'failed', message);
          } catch {
            // Never throw from manager callbacks: a throw would stall the ingest queue.
          }
          notifyMain();
        }
      });
      state.ingestManager = manager;
      for (const document of listAllDocuments(state.db)) {
        if (document.status === 'pending') {
          // Mark as processing before enqueueing so the UI does not show 待处理 while they run.
          updateDocumentStatus(state.db, document.id, 'processing');
          manager.enqueue(document.id);
        }
      }
    }

    registerOverlayIpc();
    registerInputIpc(state);
    registerPanelIpc(state);
    ipcMain.handle('app:ping', () => 'pong');
    ipcMain.handle('input:send', async (_event, text: string) => {
      // Capture the image before hiding the input window: hideInputWindow clears it.
      const image = state.pendingImage;
      hideInputWindow(state);

      if (!state.activeChatId) {
        state.windows.main?.show();
        await showPanelWindow(state, {
          messageId: 'no-chat',
          answer: '',
          analysis: '',
          citations: [],
          phase: 'error',
          copied: false,
          error: '请先在主窗新建聊天并选择资料库'
        });
        return;
      }

      const activeChatId = state.activeChatId;
      let imagePath: string | null = null;
      if (image) {
        const directory = join(app.getPath('userData'), 'images');
        mkdirSync(directory, { recursive: true });
        imagePath = join(directory, `${randomUUID()}.png`);
        try {
          writeFileSync(imagePath, image.png);
        } catch {
          imagePath = null;
        }
      }

      const cleanupImage = (): void => {
        if (!imagePath) return;
        try {
          // Keep the file if the orchestrator already stored a message referencing it.
          const persisted = state.db
            ? listMessages(state.db, activeChatId).some((message) => message.imagePath === imagePath)
            : false;
          if (!persisted) unlinkSync(imagePath);
        } catch {
          // Ignore cleanup failures; an orphaned image is harmless.
        }
      };

      const messageId = randomUUID();
      let panel: PanelState = {
        messageId,
        answer: '',
        analysis: '',
        citations: [],
        phase: 'streaming',
        copied: false
      };
      const patch = (next: Partial<PanelState>): void => {
        panel = { ...panel, ...next };
        updatePanelState(state, panel);
      };

      await showPanelWindow(state, panel);

      const buildDeps = (): OrchestratorDeps => {
        if (!state.db || !state.config || !secrets) throw new Error('应用尚未初始化完成');
        return {
          db: state.db,
          getModels: () => state.config!.models,
          getApiKey: () => secrets!.load() ?? '',
          streamChat: (options) => streamChatWithRetry(options, 1),
          embedTexts,
          extractQuestion,
          writeClipboard
        };
      };

      try {
        await askQuestion(
          buildDeps(),
          {
            chatId: activeChatId,
            messageId,
            note: text,
            imageDataUrl: image?.dataUrl,
            imagePath
          },
          (event) => {
            if (event.type === 'answer') {
              patch({ answer: event.answer, copied: true });
            } else if (event.type === 'analysis') {
              patch({ analysis: event.analysis });
            } else if (event.type === 'citations') {
              patch({ citations: event.citations });
            } else if (event.type === 'error') {
              patch({ phase: 'error', error: event.message });
            } else if (event.type === 'done') {
              patch({
                answer: event.result.answer ?? panel.answer,
                analysis: event.result.analysis,
                citations: event.result.citations,
                phase: event.result.status === 'ok' ? 'ok' : event.result.status,
                retrievalFailed: event.result.retrievalFailed
              });
            }
          }
        );
      } catch (error) {
        patch({ phase: 'error', error: error instanceof Error ? error.message : String(error) });
        cleanupImage();
      } finally {
        sendToMain(CH.mainMessageUpdated, { chatId: activeChatId });
        sendToMain(CH.mainStateChanged);
      }
    });

    mainWindow = createMainWindow();
    state.windows.main = mainWindow;

    const hotkeys = new HotkeyManager({
      register: (accelerator, callback) => {
        try {
          return globalShortcut.register(accelerator, callback);
        } catch {
          return false;
        }
      },
      unregisterAll: () => globalShortcut.unregisterAll()
    });
    const applyHotkeys = (next: AppConfig): { failed: string[] } =>
      hotkeys.apply(next.hotkeys, {
        capture: () => void startCapture(),
        input: () => showInputWindow(state)
      });

    registerMainIpc({
      state,
      secrets: secrets as SecretStore,
      configFile,
      dataRoot: app.getPath('userData'),
      applyHotkeys,
      notify: notifyMain
    });

    hotkeys.apply(config.hotkeys, {
      capture: () => void startCapture(),
      input: () => showInputWindow(state)
    });

    try {
      const trayIcon = app.isPackaged
        ? join(process.resourcesPath, 'tray.png')
        : join(app.getAppPath(), 'resources', 'tray.png');
      tray = createTray(trayIcon, {
        onNewChat: () => mainWindow?.show(),
        onOpenMain: () => mainWindow?.show(),
        onSettings: () => mainWindow?.show(),
        onQuit: () => {
          quitting = true;
          app.quit();
        }
      });
    } catch (error) {
      console.error('tray icon failed', error);
    }

    app.on('second-instance', () => mainWindow?.show());
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    state.db?.close();
  });

  app.on('window-all-closed', () => undefined);
}
