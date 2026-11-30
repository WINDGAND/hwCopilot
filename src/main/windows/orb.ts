import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH } from '../../shared/ipc';
import type { Rect } from '../../shared/types';
import type { AppState } from '../appState';

const ORB_SIZE = 64;
const ORB_MARGIN = 24;

let orbWindow: BrowserWindow | null = null;
let persistPosition: ((position: { x: number; y: number }) => void) | null = null;

function clampToDisplay(x: number, y: number): { x: number; y: number } {
  const display = screen.getDisplayNearestPoint({
    x: Math.round(x + ORB_SIZE / 2),
    y: Math.round(y + ORB_SIZE / 2)
  });
  const area = display.workArea;
  return {
    x: Math.min(Math.max(Math.round(x), area.x), area.x + area.width - ORB_SIZE),
    y: Math.min(Math.max(Math.round(y), area.y), area.y + area.height - ORB_SIZE)
  };
}

function initialPosition(state: AppState): { x: number; y: number } {
  const saved = state.config?.appearance.orbPosition;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    return clampToDisplay(saved.x, saved.y);
  }
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - ORB_SIZE - ORB_MARGIN,
    y: area.y + area.height - ORB_SIZE - ORB_MARGIN
  };
}

export function createOrbWindow(
  state: AppState,
  persist: (position: { x: number; y: number }) => void
): void {
  persistPosition = persist;
  const position = initialPosition(state);
  const win = new BrowserWindow({
    x: position.x,
    y: position.y,
    width: ORB_SIZE,
    height: ORB_SIZE,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    focusable: false,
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
  win.once('ready-to-show', () => win.showInactive());

  let moveTimer: NodeJS.Timeout | null = null;
  win.on('moved', () => {
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      moveTimer = null;
      const bounds = win.getBounds();
      persistPosition?.({ x: bounds.x, y: bounds.y });
    }, 350);
    moveTimer.unref?.();
  });
  win.on('closed', () => {
    if (moveTimer) clearTimeout(moveTimer);
    orbWindow = null;
    state.windows.orb = null;
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/orb.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/orb.html'));
  }

  orbWindow = win;
  state.windows.orb = win;
}

export function showOrbWindow(state: AppState): void {
  if (!orbWindow || orbWindow.isDestroyed()) return;
  state.windows.orb = orbWindow;
  orbWindow.showInactive();
}

export function hideOrbWindow(): void {
  if (orbWindow && !orbWindow.isDestroyed()) orbWindow.hide();
}

export function getOrbBounds(): Rect {
  if (!orbWindow || orbWindow.isDestroyed()) {
    return { x: 0, y: 0, width: ORB_SIZE, height: ORB_SIZE };
  }
  const bounds = orbWindow.getBounds();
  return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
}

export function registerOrbIpc(activate: () => void): void {
  ipcMain.on(CH.orbActivate, () => activate());
}
