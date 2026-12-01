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
import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, saveConfig } from './config';
import { createSecretStore, type SecretStore } from './secrets';
import { Db } from './db/database';
import { createAppState } from './appState';
import { createTray } from './tray';
import { HotkeyManager } from './hotkeys';
import { registerOverlayIpc, selectRegion } from './windows/overlay';
import { hideInputWindow, isInputVisible, registerInputIpc, showInputWindow } from './windows/input';
import { registerPanelIpc, showPanelWindow, togglePanelWindow, updatePanelState } from './windows/panel';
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
import { listChats } from './db/chats';
import { registerMainIpc } from './ipc/mainHandlers';
import { askQuestion, type OrchestratorDeps } from './answer/orchestrator';
import { streamChatWithRetry, embedTexts, extractQuestion } from './api/openai';
import { writeClipboard } from './answer/clipboard';
import { CH } from '../shared/ipc';
import type { AppConfig, PanelState } from '../shared/types';

// Must run before app ready: without standard/secure privileges Chromium
// lowercases the URL host and turns the `C:` drive into a hostname, which broke
// every screenshot URL (`app-image://c/Users/...`).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app-image',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
]);

if (process.env.SE_USER_DATA_DIR) {
  // The directory may not exist yet; create it before Electron derives any
  // userData-relative paths (cache, logs, etc.) from it.
  mkdirSync(process.env.SE_USER_DATA_DIR, { recursive: true });
  app.setPath('userData', process.env.SE_USER_DATA_DIR);
} else {
  // The product is called hwCopilot, but its data has lived in this folder
  // since the first release. Pinning the path keeps existing config, API key,
  // libraries, history and screenshots working after the rename.
  try {
    app.setPath('userData', join(app.getPath('appData'), 'searchengine'));
  } catch {
    // Fall back to Electron's default if appData is unavailable.
  }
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
  app.setAppUserModelId('com.local.hwcopilot');

  const userDataPath = (...parts: string[]): string => join(app.getPath('userData'), ...parts);

  function createMainWindow(): BrowserWindow {
    const win = new BrowserWindow({
      width: 1120,
      height: 780,
      show: false,
      backgroundColor: '#faf9f5',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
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

  let capturing = false;

  async function showCaptureError(): Promise<void> {
    await showPanelWindow(state, {
      messageId: randomUUID(),
      answer: '',
      analysis: '',
      citations: [],
      phase: 'error',
      copied: false,
      error: '截图失败，请重试'
    });
  }

  async function startCapture(): Promise<void> {
    if (capturing) return;

    // Without an active chat there is nowhere to attach the screenshot; guide
    // the user to the main window instead of silently discarding the capture.
    if (!state.activeChatId) {
      mainWindow?.show();
      await showPanelWindow(state, {
        messageId: 'no-chat-capture',
        answer: '',
        analysis: '',
        citations: [],
        phase: 'error',
        copied: false,
        error: '请先在主窗新建聊天并选择资料库'
      });
      return;
    }

    capturing = true;
    try {
      // A new capture starts from scratch: drop any pending image and get the
      // input bar out of the way of the live desktop.
      hideInputWindow(state);
      const outcome = await selectRegion();
      if (outcome.status === 'ok') {
        state.pendingImage = { dataUrl: outcome.dataUrl, png: outcome.png };
        await showInputWindow(state);
      } else if (outcome.status === 'error') {
        console.error('capture failed', outcome.message);
        await showCaptureError();
      }
    } catch (error) {
      console.error('capture failed', error);
      await showCaptureError();
    } finally {
      capturing = false;
    }
  }

  function toggleInput(): void {
    if (isInputVisible()) hideInputWindow(state);
    else void showInputWindow(state);
  }

  app.whenReady().then(() => {
    protocol.handle('app-image', async (request) => {
      const url = new URL(request.url);
      if (url.hostname !== 'images') return new Response('forbidden', { status: 403 });
      let name: string;
      try {
        name = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      } catch {
        return new Response('bad request', { status: 400 });
      }
      // Only PNG screenshots stored directly under <userData>/images.
      if (!name || name.includes('/') || name.includes('\\') || !name.toLowerCase().endsWith('.png')) {
        return new Response('forbidden', { status: 403 });
      }
      const imagesDir = resolve(app.getPath('userData'), 'images');
      const resolved = resolve(imagesDir, name);
      const rel = relative(imagesDir, resolved);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
        return new Response('forbidden', { status: 403 });
      }
      try {
        // Symlinks inside the images dir must not escape it. Skip the check if
        // the file does not exist yet; net.fetch will report that itself.
        const [realImages, realFile] = await Promise.all([realpath(imagesDir), realpath(resolved)]);
        const realRel = relative(realImages, realFile);
        if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) {
          return new Response('forbidden', { status: 403 });
        }
      } catch {
        // Containment was already verified on the resolved path above.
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
      // Resume the most recent conversation so Alt+Q works immediately after
      // launch, before the user opens the main window.
      state.activeChatId = listChats(state.db)[0]?.id ?? null;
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
      try {
        for (const document of listAllDocuments(state.db)) {
          // A single-instance app cannot have a live ingest from a previous
          // run, so anything "processing" was interrupted and must resume.
          const interrupted = document.status === 'processing';
          // Retry documents that failed on the pdf.js utilityProcess detection
          // bug; they were never actually parsed, so the fix heals them once.
          const knownBug = document.status === 'failed' && document.error === 'document is not defined';
          if (document.status === 'pending' || interrupted || knownBug) {
            // Mark as processing before enqueueing so the UI does not show 待处理 while they run.
            updateDocumentStatus(state.db, document.id, 'processing');
            manager.enqueue(document.id);
          }
        }
      } catch (error) {
        // A failure while re-enqueueing pending documents must not prevent the
        // windows and IPC handlers below from being created.
        console.error('pending ingest enqueue failed', error);
      }
    }

    registerOverlayIpc();
    registerInputIpc(state, () => hideInputWindow(state), (size) => {
      if (!state.config) return;
      if (size.width !== undefined) state.config.appearance.inputWidth = size.width;
      if (size.height !== undefined) state.config.appearance.inputHeight = size.height;
      try {
        saveConfig(configFile, state.config);
        notifyMain();
      } catch {
        // Size persistence is best-effort; the current window keeps its size.
      }
    });
    registerPanelIpc(state, (layout) => {
      if (!state.config) return;
      state.config.appearance.panelPosition = layout.position;
      if (layout.size) state.config.appearance.panelSize = layout.size;
      try {
        saveConfig(configFile, state.config);
      } catch {
        // Position persistence is best-effort.
      }
    }, (text) => void askAndShow(text, null));
    ipcMain.handle('app:ping', () => 'pong');
    // One question-and-answer round, shared by the input bar and card follow-ups.
    async function askAndShow(text: string, image: { dataUrl: string; png: Buffer } | null): Promise<void> {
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
          getGeneration: () => state.config!.generation,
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
            if (event.type === 'thinking') {
              patch({ thinking: true });
            } else if (event.type === 'answerPartial') {
              patch({ answer: event.answer, thinking: false });
            } else if (event.type === 'analysisPartial') {
              patch({ analysis: event.analysis });
            } else if (event.type === 'answer') {
              patch({ answer: event.answer, copied: event.copied });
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
    }

    ipcMain.handle('input:send', async (_event, text: string) => {
      // Capture the image before hiding the input bar clears it.
      const image = state.pendingImage;
      hideInputWindow(state);
      await askAndShow(text, image);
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
        input: toggleInput,
        panel: () => togglePanelWindow(state)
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
      input: toggleInput,
      panel: () => togglePanelWindow(state)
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
  }).catch((error: unknown) => {
    console.error('startup failed', error);
    dialog.showErrorBox('启动失败', error instanceof Error ? error.message : String(error));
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
