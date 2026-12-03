import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH, type InputInit, type InputTheme } from '../../shared/ipc';
import type { Rect } from '../../shared/types';
import { clamp, growRectToHeight, resizeRect, type Point, type ResizeEdge } from '../../shared/geometry';
import { DEFAULT_CONFIG, LIMITS } from '../../shared/constants';
import type { AppState } from '../appState';
import {
  DEFAULT_BACKGROUND_THEME,
  sampleBackgroundTheme,
  type BackgroundTheme
} from '../color/background';

let inputWindow: BrowserWindow | null = null;
let resizeSession: { edge: ResizeEdge; cursor: Point; bounds: Rect } | null = null;
let resizeTimer: NodeJS.Timeout | null = null;
let resizeMovedAt = 0;
let currentTheme: InputTheme = DEFAULT_BACKGROUND_THEME.theme;
let currentOutline = DEFAULT_BACKGROUND_THEME.outline;
let showing = false;
let showToken = 0;

const INPUT_MARGIN = 24;

function stopResizeTimer(): void {
  if (resizeTimer) {
    clearInterval(resizeTimer);
    resizeTimer = null;
  }
}

function applyResizeTo(cursor: Point): void {
  const win = inputWindow;
  if (!win || win.isDestroyed() || !resizeSession) return;
  const display = screen.getDisplayMatching(resizeSession.bounds);
  const area = display.workArea;
  const maxWidth = Math.min(LIMITS.INPUT_MAX_WIDTH, Math.max(LIMITS.INPUT_MIN_WIDTH, area.width - 32));
  const maxHeight = Math.min(LIMITS.INPUT_MAX_HEIGHT, maxInputHeight(display));
  const next = resizeRect(
    resizeSession.bounds,
    resizeSession.edge,
    cursor.x - resizeSession.cursor.x,
    cursor.y - resizeSession.cursor.y,
    {
      minWidth: Math.min(LIMITS.INPUT_MIN_WIDTH, maxWidth),
      minHeight: Math.min(LIMITS.INPUT_MIN_HEIGHT, maxHeight),
      maxWidth,
      maxHeight,
      area
    }
  );
  win.setBounds(next);
}

function applyResizeFromCursor(): void {
  // Once the pointer leaves the window, the renderer stops sending moves;
  // after a short pause, continue from the OS cursor position instead.
  if (Date.now() - resizeMovedAt <= 60) return;
  applyResizeTo(screen.getCursorScreenPoint());
}

function inputWidth(state: AppState): number {
  const configured = state.config?.appearance.inputWidth ?? DEFAULT_CONFIG.appearance.inputWidth;
  return clamp(Math.round(configured), LIMITS.INPUT_MIN_WIDTH, LIMITS.INPUT_MAX_WIDTH);
}

function inputHeight(state: AppState): number {
  const configured = state.config?.appearance.inputHeight ?? DEFAULT_CONFIG.appearance.inputHeight;
  return clamp(Math.round(configured), LIMITS.INPUT_MIN_HEIGHT, LIMITS.INPUT_MAX_HEIGHT);
}

function maxInputHeight(display: Electron.Display): number {
  return Math.min(LIMITS.INPUT_MAX_HEIGHT, Math.floor(display.workArea.height * 0.45));
}

function displayForInput(): Electron.Display {
  const win = inputWindow && !inputWindow.isDestroyed() ? inputWindow : null;
  return win
    ? screen.getDisplayMatching(win.getBounds())
    : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function currentInit(state: AppState): InputInit {
  return {
    imageDataUrl: state.pendingImage?.dataUrl ?? null,
    maxHeight: maxInputHeight(displayForInput()),
    theme: currentTheme,
    outline: currentOutline
  };
}

function inputPosition(state: AppState): { x: number; y: number } {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return {
    x: display.workArea.x + display.workArea.width - inputWidth(state) - INPUT_MARGIN,
    y: display.workArea.y + display.workArea.height - inputHeight(state) - INPUT_MARGIN
  };
}

function targetBounds(state: AppState): Rect {
  return { ...inputPosition(state), width: inputWidth(state), height: inputHeight(state) };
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

function senderWindow(event: Electron.IpcMainEvent): BrowserWindow | null {
  const win = inputWindow;
  return win && !win.isDestroyed() && event.sender === win.webContents ? win : null;
}

function applyAutoHeight(win: BrowserWindow, state: AppState, desired: number): void {
  const bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const minHeight = Math.max(LIMITS.INPUT_MIN_HEIGHT, inputHeight(state));
  const next = growRectToHeight(bounds, desired, minHeight, maxInputHeight(display), display.workArea);
  if (next.height !== bounds.height || next.y !== bounds.y) win.setBounds(next);
}

export function registerInputIpc(
  state: AppState,
  onCancel: () => void,
  persistSize?: (size: { width?: number; height?: number }) => void
): void {
  ipcMain.handle(CH.inputInit, () => currentInit(state));
  ipcMain.handle(CH.inputCancel, () => onCancel());

  ipcMain.on(CH.inputAutoHeight, (event, desired: unknown) => {
    const win = senderWindow(event);
    if (!win || !win.isVisible() || resizeSession) return;
    const height = Number(desired);
    if (!Number.isFinite(height)) return;
    applyAutoHeight(win, state, height);
  });

  ipcMain.on(
    CH.inputResizeStart,
    (event, payload: { edge?: unknown; x?: unknown; y?: unknown } | undefined) => {
      const win = senderWindow(event);
      if (!win) return;
      const edge = payload?.edge;
      if (
        edge !== 'left' &&
        edge !== 'right' &&
        edge !== 'top' &&
        edge !== 'top-right' &&
        edge !== 'bottom' &&
        edge !== 'bottom-right'
      ) {
        return;
      }
      const x = Number(payload?.x);
      const y = Number(payload?.y);
      const cursor =
        Number.isFinite(x) && Number.isFinite(y) ? { x, y } : screen.getCursorScreenPoint();
      resizeSession = { edge, cursor, bounds: win.getBounds() };
      resizeMovedAt = Date.now();
      stopResizeTimer();
      resizeTimer = setInterval(applyResizeFromCursor, 16);
      resizeTimer.unref?.();
    }
  );

  ipcMain.on(CH.inputResizeMove, (event, payload: { x?: unknown; y?: unknown } | undefined) => {
    if (!senderWindow(event) || !resizeSession) return;
    const x = Number(payload?.x);
    const y = Number(payload?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    resizeMovedAt = Date.now();
    applyResizeTo({ x, y });
  });

  ipcMain.on(CH.inputResizeEnd, (event) => {
    const win = senderWindow(event);
    if (!win || !resizeSession) return;
    const session = resizeSession;
    stopResizeTimer();
    resizeSession = null;
    const bounds = win.getBounds();
    const size: { width?: number; height?: number } = {};
    if (
      session.edge === 'left' ||
      session.edge === 'right' ||
      session.edge === 'top-right' ||
      session.edge === 'bottom-right'
    ) {
      size.width = bounds.width;
    }
    if (
      session.edge === 'top' ||
      session.edge === 'top-right' ||
      session.edge === 'bottom' ||
      session.edge === 'bottom-right'
    ) {
      size.height = bounds.height;
    }
    persistSize?.(size);
    win.webContents.send(CH.inputRemeasure);
  });
}

export function isInputVisible(): boolean {
  return Boolean(inputWindow && !inputWindow.isDestroyed() && inputWindow.isVisible());
}

function waitForReady(win: BrowserWindow): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(fallback);
      resolve();
    };
    win.once('ready-to-show', settle);
    // A hidden transparent window can occasionally miss ready-to-show.
    const fallback = setTimeout(settle, 500);
    fallback.unref?.();
  });
}

function sampleTheme(display: Electron.Display, rect: Rect): Promise<BackgroundTheme> {
  return Promise.race([
    sampleBackgroundTheme(display, rect),
    new Promise<BackgroundTheme>((resolve) => {
      // Never let a slow screen grab hold the bar back.
      const timer = setTimeout(() => resolve(DEFAULT_BACKGROUND_THEME), 250);
      timer.unref?.();
    })
  ]);
}

function presentInputWindow(win: BrowserWindow, state: AppState, token: number): Promise<void> {
  return new Promise((resolve) => {
    win.webContents.send(CH.inputShow, currentInit(state));
    // Let the renderer paint the sampled theme before the window appears.
    setTimeout(() => {
      if (token === showToken && !win.isDestroyed()) {
        win.show();
        win.focus();
        win.webContents.send(CH.inputRemeasure);
      }
      resolve();
    }, 32);
  });
}

/** Show the input bar at its resting position (bottom-right of the cursor display). */
export async function showInputWindow(state: AppState): Promise<void> {
  if (showing) return;
  showing = true;
  const token = ++showToken;
  try {
    stopResizeTimer();
    resizeSession = null;
    const target = targetBounds(state);
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const sampled = await sampleTheme(display, target);
    // A new capture (or a cancel) may have started while the sample was
    // running; do not pop the bar over it.
    if (token !== showToken) return;
    currentTheme = sampled.theme;
    currentOutline = sampled.outline;

    if (!inputWindow || inputWindow.isDestroyed()) {
      const win = loadInputWindow(state, target);
      await waitForReady(win);
      await presentInputWindow(win, state, token);
      return;
    }

    state.windows.input = inputWindow;
    inputWindow.setBounds(target);
    await presentInputWindow(inputWindow, state, token);
  } finally {
    showing = false;
  }
}

/** Hide the input bar and discard the pending screenshot/note. */
export function hideInputWindow(state: AppState): void {
  showToken += 1;
  stopResizeTimer();
  resizeSession = null;
  state.pendingImage = null;
  if (inputWindow && !inputWindow.isDestroyed()) {
    inputWindow.hide();
  }
}
