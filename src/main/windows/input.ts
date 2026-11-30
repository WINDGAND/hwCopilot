import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH, type InputInit } from '../../shared/ipc';
import type { AppState } from '../appState';

let inputWindow: BrowserWindow | null = null;

function currentInit(state: AppState): InputInit {
  return { imageDataUrl: state.pendingImage?.dataUrl ?? null };
}

export function registerInputIpc(state: AppState): void {
  ipcMain.handle(CH.inputInit, () => currentInit(state));
  ipcMain.handle(CH.inputCancel, () => hideInputWindow(state));
}

export function showInputWindow(state: AppState): void {
  if (!inputWindow || inputWindow.isDestroyed()) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = 560;
    const height = 190;
    const x = display.workArea.x + display.workArea.width - width - 24;
    const y = display.workArea.y + display.workArea.height - height - 24;

    inputWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    inputWindow.setAlwaysOnTop(true, 'screen-saver');
    state.windows.input = inputWindow;

    inputWindow.once('ready-to-show', () => {
      inputWindow?.webContents.send(CH.inputShow, currentInit(state));
      inputWindow?.show();
      inputWindow?.focus();
    });

    if (process.env.ELECTRON_RENDERER_URL) {
      void inputWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/input.html`);
    } else {
      void inputWindow.loadFile(join(__dirname, '../renderer/input.html'));
    }
    return;
  }

  state.windows.input = inputWindow;
  inputWindow.webContents.send(CH.inputShow, currentInit(state));
  inputWindow.show();
  inputWindow.focus();
}

export function hideInputWindow(state: AppState): void {
  state.pendingImage = null;
  state.pendingNote = '';
  if (inputWindow && !inputWindow.isDestroyed()) inputWindow.hide();
}
