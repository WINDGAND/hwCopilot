import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { CH, type OverlayInit } from '../../shared/ipc';
import type { Rect } from '../../shared/types';
import { captureAllDisplays, cropCapture, type DisplayCapture } from '../capture';

interface PendingSelection {
  captures: Map<number, DisplayCapture>;
  windows: BrowserWindow[];
  resolve: (result: { dataUrl: string; png: Buffer } | null) => void;
  done: boolean;
}

let pending: PendingSelection | null = null;
let selecting = false;
let registered = false;

function finish(result: { dataUrl: string; png: Buffer } | null): void {
  if (!pending || pending.done) return;
  pending.done = true;
  const { windows, resolve } = pending;
  pending = null;
  for (const win of windows) {
    if (!win.isDestroyed()) win.destroy();
  }
  resolve(result);
}

export function registerOverlayIpc(): void {
  if (registered) return;
  registered = true;

  ipcMain.handle(CH.overlayInit, (event): OverlayInit | null => {
    const capture = pending?.captures.get(event.sender.id);
    if (!capture) return null;
    return {
      displayId: capture.displayId,
      dataUrl: capture.dataUrl,
      width: capture.bounds.width,
      height: capture.bounds.height,
      scaleFactor: capture.scaleFactor
    };
  });

  ipcMain.handle(CH.overlayConfirm, (event, rect: Rect) => {
    const capture = pending?.captures.get(event.sender.id);
    if (!pending || !capture) return;
    if (rect.width < 5 || rect.height < 5) return;
    const cropped = cropCapture(capture, rect);
    finish({ dataUrl: cropped.dataUrl, png: cropped.png });
  });

  ipcMain.handle(CH.overlayCancel, () => finish(null));
}

export async function selectRegion(): Promise<{ dataUrl: string; png: Buffer } | null> {
  if (selecting || pending) return null;
  selecting = true;
  try {
    const captures = await captureAllDisplays();
    if (captures.length === 0) return null;

    return await new Promise((resolve) => {
      const windows: BrowserWindow[] = [];
      const map = new Map<number, DisplayCapture>();
      const current: PendingSelection = { captures: map, windows, resolve, done: false };
      pending = current;

      for (const capture of captures) {
        const win = new BrowserWindow({
          x: capture.bounds.x,
          y: capture.bounds.y,
          width: capture.bounds.width,
          height: capture.bounds.height,
          show: false,
          frame: false,
          resizable: false,
          movable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          alwaysOnTop: true,
          backgroundColor: '#000000',
          webPreferences: {
            preload: join(__dirname, '../preload/index.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
          }
        });
        win.setAlwaysOnTop(true, 'screen-saver');
        map.set(win.webContents.id, capture);
        windows.push(win);

        win.once('ready-to-show', () => win.show());
        win.on('closed', () => {
          if (pending === current && !current.done) finish(null);
        });

        if (process.env.ELECTRON_RENDERER_URL) {
          void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/overlay.html`);
        } else {
          void win.loadFile(join(__dirname, '../renderer/overlay.html'));
        }
      }

      const cursor = screen.getCursorScreenPoint();
      const focusIndex = captures.findIndex(
        (capture) =>
          cursor.x >= capture.bounds.x &&
          cursor.x < capture.bounds.x + capture.bounds.width &&
          cursor.y >= capture.bounds.y &&
          cursor.y < capture.bounds.y + capture.bounds.height
      );
      const target = windows[focusIndex >= 0 ? focusIndex : 0];
      target?.once('ready-to-show', () => target.focus());
    });
  } finally {
    selecting = false;
  }
}
