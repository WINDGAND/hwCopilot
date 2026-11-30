import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH, type InputInit } from '../../shared/ipc';
import type { Rect } from '../../shared/types';
import type { AppState } from '../appState';

let inputWindow: BrowserWindow | null = null;
let animationToken = 0;

const INPUT_WIDTH = 560;
const INPUT_HEIGHT = 190;
const INPUT_MARGIN = 24;

function currentInit(state: AppState): InputInit {
  return { imageDataUrl: state.pendingImage?.dataUrl ?? null };
}

function inputPosition(): { x: number; y: number } {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return {
    x: display.workArea.x + display.workArea.width - INPUT_WIDTH - INPUT_MARGIN,
    y: display.workArea.y + display.workArea.height - INPUT_HEIGHT - INPUT_MARGIN
  };
}

function targetBounds(): Rect {
  return { ...inputPosition(), width: INPUT_WIDTH, height: INPUT_HEIGHT };
}

function setOpacity(win: BrowserWindow, value: number): void {
  try {
    win.setOpacity(value);
  } catch {
    // Some window managers do not support opacity; animation still moves bounds.
  }
}

function animateBounds(
  win: BrowserWindow,
  from: Rect,
  to: Rect,
  duration: number,
  fade: 'in' | 'out'
): Promise<void> {
  const token = ++animationToken;
  return new Promise((resolve) => {
    const started = Date.now();
    setOpacity(win, fade === 'in' ? 0 : 1);
    const timer = setInterval(() => {
      if (token !== animationToken || win.isDestroyed()) {
        clearInterval(timer);
        resolve();
        return;
      }
      const t = Math.min(1, (Date.now() - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      win.setBounds({
        x: Math.round(from.x + (to.x - from.x) * eased),
        y: Math.round(from.y + (to.y - from.y) * eased),
        width: Math.max(1, Math.round(from.width + (to.width - from.width) * eased)),
        height: Math.max(1, Math.round(from.height + (to.height - from.height) * eased))
      });
      setOpacity(win, fade === 'in' ? eased : 1 - eased);
      if (t >= 1) {
        clearInterval(timer);
        setOpacity(win, fade === 'in' ? 1 : 1);
        resolve();
      }
    }, 16);
    timer.unref?.();
  });
}

function loadInputWindow(state: AppState, bounds: Rect): BrowserWindow {
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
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
      sandbox: true
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  state.windows.input = win;
  inputWindow = win;

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/input.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/input.html'));
  }
  return win;
}

export function registerInputIpc(state: AppState, onCancel: () => void): void {
  ipcMain.handle(CH.inputInit, () => currentInit(state));
  ipcMain.handle(CH.inputCancel, () => onCancel());
}

export function isInputVisible(): boolean {
  return Boolean(inputWindow && !inputWindow.isDestroyed() && inputWindow.isVisible());
}

/**
 * Show the input bar. When `animateFrom` is provided (orb click), the window
 * starts at those bounds and grows into its resting position.
 */
export function showInputWindow(state: AppState, animateFrom?: Rect): void {
  animationToken += 1;
  const target = targetBounds();
  const start = animateFrom ?? target;

  if (!inputWindow || inputWindow.isDestroyed()) {
    const win = loadInputWindow(state, start);
    setOpacity(win, animateFrom ? 0 : 1);
    win.once('ready-to-show', () => {
      win.webContents.send(CH.inputShow, currentInit(state));
      win.show();
      if (animateFrom) {
        void animateBounds(win, start, target, 220, 'in').then(() => win.focus());
      } else {
        win.focus();
      }
    });
    return;
  }

  state.windows.input = inputWindow;
  inputWindow.setBounds(start);
  setOpacity(inputWindow, animateFrom ? 0 : 1);
  inputWindow.webContents.send(CH.inputShow, currentInit(state));
  inputWindow.show();
  if (animateFrom) {
    void animateBounds(inputWindow, start, target, 220, 'in').then(() => inputWindow?.focus());
  } else {
    inputWindow.focus();
  }
}

export function hideInputWindow(state: AppState): void {
  animationToken += 1;
  state.pendingImage = null;
  state.pendingNote = '';
  if (inputWindow && !inputWindow.isDestroyed()) {
    setOpacity(inputWindow, 1);
    inputWindow.hide();
  }
}

/** Shrink the input bar into the orb, then hide it. */
export function collapseInputWindow(state: AppState, target: Rect): void {
  state.pendingImage = null;
  state.pendingNote = '';
  const win = inputWindow;
  if (!win || win.isDestroyed() || !win.isVisible()) {
    win?.hide();
    return;
  }
  const from = win.getBounds();
  void animateBounds(win, from, target, 180, 'out').then(() => {
    if (!win.isDestroyed()) {
      win.hide();
      setOpacity(win, 1);
    }
  });
}
