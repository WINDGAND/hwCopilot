import { app, BrowserWindow, dialog, globalShortcut, ipcMain, safeStorage, Tray } from 'electron';
import { join } from 'node:path';
import { loadConfig, saveConfig } from './config';
import { createSecretStore, type SecretStore } from './secrets';
import { Db } from './db/database';
import { createAppState } from './appState';
import { createTray } from './tray';
import { HotkeyManager } from './hotkeys';
import { registerOverlayIpc, selectRegion } from './windows/overlay';
import { hideInputWindow, registerInputIpc, showInputWindow } from './windows/input';
import { hidePanelWindow, registerPanelIpc, showPanelWindow } from './windows/panel';
import { IngestManager } from './rag/ingestManager';
import { spawnIngestWorker } from './rag/utilitySpawn';
import { persistIngestResult } from './rag/persist';
import {
  getDocument,
  listAllDocuments,
  resetProcessingToPending,
  updateDocumentStatus
} from './db/catalog';
import { registerMainIpc } from './ipc/mainHandlers';
import { CH } from '../shared/ipc';
import type { AppConfig } from '../shared/types';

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
    ipcMain.handle('input:send', (_event, text: string) => {
      const hasImage = Boolean(state.pendingImage);
      hideInputWindow(state);
      void showPanelWindow(state, {
        messageId: 'preview',
        answer: 'B',
        analysis: `预览：已收到${hasImage ? '截图' : '文字'}${text ? `，补充要求「${text}」` : ''}。接入问答后这里显示真实答案。`,
        citations: [],
        phase: 'ok',
        copied: false
      });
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
      tray = createTray(join(app.getAppPath(), 'resources', 'tray.png'), {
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
