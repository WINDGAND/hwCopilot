import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH } from '../../shared/ipc';
import { isUsableSelection } from '../../shared/geometry';
import type { Rect } from '../../shared/types';
import { captureDisplay, cropCapture } from '../capture';

export type SelectionOutcome =
  | { status: 'ok'; dataUrl: string; png: Buffer }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

interface PendingSelection {
  displays: Map<number, Electron.Display>;
  windows: BrowserWindow[];
  resolve: (outcome: SelectionOutcome) => void;
  done: boolean;
  confirming: boolean;
}

// The overlay is transparent, so a short pause after hiding the selection UI
// lets the compositor drop the previous frame before the screen is grabbed.
const OVERLAY_SETTLE_MS = 120;
const PRESENT_FALLBACK_MS = 500;

let pending: PendingSelection | null = null;
let selecting = false;
let registered = false;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function finish(session: PendingSelection, outcome: SelectionOutcome): void {
  if (pending !== session || session.done) return;
  session.done = true;
  pending = null;
  for (const win of session.windows) {
    if (!win.isDestroyed()) win.destroy();
  }
  session.resolve(outcome);
}

function readRect(payload: unknown): Rect | null {
  const value = payload as Partial<Rect> | undefined;
  const rect = {
    x: Number(value?.x),
    y: Number(value?.y),
    width: Number(value?.width),
    height: Number(value?.height)
  };
  return isUsableSelection(rect) ? rect : null;
}

function hideOverlays(session: PendingSelection): void {
  for (const win of session.windows) {
    if (win.isDestroyed()) continue;
    try {
      // Hide the pixels without hiding the window: hiding a focused window can
      // activate another window and change what is on screen right before the
      // grab. The renderer already removed the selection line as well.
      win.setOpacity(0);
    } catch {
      // If opacity is unsupported, the renderer-side hide is the only guard.
    }
  }
}

export function registerOverlayIpc(): void {
  if (registered) return;
  registered = true;

  ipcMain.handle(CH.overlayConfirm, async (event, payload: unknown) => {
    const session = pending;
    const display = session?.displays.get(event.sender.id);
    if (!session || !display || session.done || session.confirming) return;
    const rect = readRect(payload);
    if (!rect) return;

    session.confirming = true;
    hideOverlays(session);
    try {
      await delay(OVERLAY_SETTLE_MS);
      const capture = await captureDisplay(display);
      if (!capture) {
        finish(session, { status: 'error', message: '无法获取屏幕画面' });
        return;
      }
      const cropped = cropCapture(capture, rect);
      finish(session, { status: 'ok', dataUrl: cropped.dataUrl, png: cropped.png });
    } catch (error) {
      finish(session, {
        status: 'error',
        message: error instanceof Error ? error.message : String(error)
      });
    }
  });

  ipcMain.handle(CH.overlayCancel, (event) => {
    const session = pending;
    if (!session || !session.displays.has(event.sender.id)) return;
    if (session.done || session.confirming) return;
    finish(session, { status: 'cancelled' });
  });
}

export async function selectRegion(): Promise<SelectionOutcome> {
  if (selecting || pending) return { status: 'cancelled' };
  selecting = true;
  try {
    const displays = screen.getAllDisplays();
    if (displays.length === 0) {
      return { status: 'error', message: '没有可用的显示器' };
    }

    return await new Promise((resolve) => {
      const windows: BrowserWindow[] = [];
      const map = new Map<number, Electron.Display>();
      const session: PendingSelection = {
        displays: map,
        windows,
        resolve,
        done: false,
        confirming: false
      };
      pending = session;

      const cursor = screen.getCursorScreenPoint();
      const targetIndex = displays.findIndex(
        (display) =>
          cursor.x >= display.bounds.x &&
          cursor.x < display.bounds.x + display.bounds.width &&
          cursor.y >= display.bounds.y &&
          cursor.y < display.bounds.y + display.bounds.height
      );

      try {
        for (const [index, display] of displays.entries()) {
          const win = new BrowserWindow({
            x: display.bounds.x,
            y: display.bounds.y,
            width: display.bounds.width,
            height: display.bounds.height,
            show: false,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            hasShadow: false,
            thickFrame: false,
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            alwaysOnTop: true,
            webPreferences: {
              preload: join(__dirname, '../preload/index.js'),
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true
            }
          });
          win.setAlwaysOnTop(true, 'screen-saver');
          map.set(win.webContents.id, display);
          windows.push(win);

          const isTarget = index === (targetIndex >= 0 ? targetIndex : 0);
          let presented = false;
          const present = (): void => {
            if (presented || win.isDestroyed()) return;
            presented = true;
            clearTimeout(fallback);
            if (isTarget) {
              win.show();
              win.focus();
              win.moveTop();
              setTimeout(() => {
                if (!win.isDestroyed() && !win.isFocused()) {
                  win.focus();
                  win.moveTop();
                }
              }, 120).unref?.();
            } else {
              win.showInactive();
            }
          };
          // Transparent windows occasionally miss ready-to-show; present anyway.
          const fallback = setTimeout(present, PRESENT_FALLBACK_MS);
          fallback.unref?.();

          win.once('ready-to-show', present);
          win.on('closed', () => {
            clearTimeout(fallback);
            if (pending === session && !session.done && !session.confirming) {
              finish(session, { status: 'cancelled' });
            }
          });

          if (process.env.ELECTRON_RENDERER_URL) {
            void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/overlay.html`);
          } else {
            void win.loadFile(join(__dirname, '../renderer/overlay.html'));
          }
        }
      } catch (error) {
        finish(session, {
          status: 'error',
          message: error instanceof Error ? error.message : String(error)
        });
      }
    });
  } finally {
    selecting = false;
  }
}
