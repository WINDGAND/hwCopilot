import { BrowserWindow, desktopCapturer, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import type { AppState } from '../appState';
import type { PanelState } from '../../shared/types';
import { CH, type PanelColor } from '../../shared/ipc';
import { decideTextColor, type ColorDecision } from '../color/contrast';
import { mapRectToThumbnail, ringRects, statsFromBgra } from '../color/sampling';
import { clampRect } from '../../shared/geometry';
import { writeClipboard } from '../answer/clipboard';

let panelWindow: BrowserWindow | null = null;
let currentState: PanelState | null = null;
let samplingTimer: NodeJS.Timeout | null = null;
let samplingInFlight = false;
let autoHideTimer: NodeJS.Timeout | null = null;
let lastDecision: ColorDecision | null = null;
let lastColor: PanelColor | null = null;
let pinnedPosition: { x: number; y: number } | null = null;

function panelWidth(state: AppState): number {
  return state.config?.appearance.panelMaxWidth ?? 420;
}

function panelMargin(state: AppState): number {
  return state.config?.appearance.panelMargin ?? 24;
}

function displayForCursor(): Electron.Display {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function positionForHeight(
  state: AppState,
  display: Electron.Display,
  height: number
): { x: number; y: number; width: number } {
  const margin = panelMargin(state);
  const width = panelWidth(state);
  const x = display.workArea.x + display.workArea.width - width - margin;
  const y = display.workArea.y + display.workArea.height - height - margin;
  return { x, y, width };
}

function ensurePanelWindow(state: AppState): BrowserWindow {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.setIgnoreMouseEvents(true, { forward: true });
    return panelWindow;
  }

  const height = 220;
  const position = positionForHeight(state, displayForCursor(), height);
  panelWindow = new BrowserWindow({
    x: position.x,
    y: position.y,
    width: position.width,
    height,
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
  panelWindow.setAlwaysOnTop(true, 'screen-saver');
  panelWindow.setIgnoreMouseEvents(true, { forward: true });
  // Remember where the user dragged the panel for the rest of the session.
  panelWindow.on('moved', () => {
    const bounds = panelWindow?.getBounds();
    if (bounds) pinnedPosition = { x: bounds.x, y: bounds.y };
  });
  state.windows.panel = panelWindow;

  if (process.env.ELECTRON_RENDERER_URL) {
    void panelWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/panel.html`);
  } else {
    void panelWindow.loadFile(join(__dirname, '../renderer/panel.html'));
  }

  return panelWindow;
}

async function captureDisplayThumb(display: Electron.Display): Promise<Electron.NativeImage | null> {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      // A quarter-size thumbnail is plenty for luminance sampling and cuts
      // the per-tick capture and pixel work by roughly 4x.
      thumbnailSize: {
        width: Math.max(1, Math.ceil(display.size.width / 4)),
        height: Math.max(1, Math.ceil(display.size.height / 4))
      }
    });
    if (sources.length === 0) return null;
    const source =
      sources.find((candidate) => candidate.display_id === String(display.id)) ?? sources[0];
    return source?.thumbnail ?? null;
  } catch {
    return null;
  }
}

async function sampleAndSend(state: AppState, win: BrowserWindow, initial: boolean): Promise<void> {
  const appearance = state.config?.appearance;
  if (!appearance) return;

  if (appearance.textColorMode !== 'auto') {
    const payload: PanelColor = {
      color: appearance.textColorMode,
      strongOutline: false,
      backdropOpacity: appearance.backdropOpacity
    };
    lastColor = payload;
    win.webContents.send(CH.panelColor, payload);
    return;
  }

  const display = screen.getDisplayMatching(win.getBounds());
  const thumb = await captureDisplayThumb(display);
  if (!thumb) return;
  const size = thumb.getSize();
  const rects = initial ? [win.getBounds()] : ringRects(win.getBounds(), 16);

  let sum = 0;
  let stdMax = 0;
  let count = 0;
  for (const rect of rects) {
    const mapped = clampRect(mapRectToThumbnail(rect, display.bounds, size.width, size.height), size.width, size.height);
    if (mapped.width < 1 || mapped.height < 1) continue;
    const stats = statsFromBgra(thumb.crop(mapped).getBitmap());
    sum += stats.luminance;
    stdMax = Math.max(stdMax, stats.stdDev);
    count += 1;
  }
  if (count === 0) return;

  const decision = decideTextColor(sum / count, stdMax, lastDecision);
  lastDecision = decision;
  const payload: PanelColor = {
    color: decision.color,
    strongOutline: decision.strongOutline,
    backdropOpacity: appearance.backdropOpacity
  };
  lastColor = payload;
  win.webContents.send(CH.panelColor, payload);
}

function clearAutoHide(): void {
  if (autoHideTimer) {
    clearTimeout(autoHideTimer);
    autoHideTimer = null;
  }
}

function scheduleAutoHide(state: AppState): void {
  clearAutoHide();
  const ms = state.config?.appearance.panelAutoHideMs;
  if (ms && ms > 0) {
    autoHideTimer = setTimeout(() => hidePanelWindow(state), ms);
    autoHideTimer.unref?.();
  }
}

function startSampling(state: AppState, win: BrowserWindow): void {
  if (samplingTimer) clearInterval(samplingTimer);
  samplingTimer = setInterval(() => {
    if (samplingInFlight) return;
    if (!win.isDestroyed() && win.isVisible()) {
      samplingInFlight = true;
      void sampleAndSend(state, win, false).finally(() => {
        samplingInFlight = false;
      });
    }
  }, 2000);
}

export async function showPanelWindow(state: AppState, initial: PanelState): Promise<void> {
  currentState = initial;
  lastDecision = null;
  lastColor = null;
  clearAutoHide();
  const win = ensurePanelWindow(state);
  // A reused panel must be hidden before sampling, otherwise the "background"
  // sample includes the old panel sitting in the same corner.
  if (win.isVisible()) win.hide();
  const display = displayForCursor();
  const auto = positionForHeight(state, display, win.getBounds().height);
  const onScreen =
    pinnedPosition &&
    pinnedPosition.x >= display.workArea.x &&
    pinnedPosition.x + auto.width <= display.workArea.x + display.workArea.width &&
    pinnedPosition.y >= display.workArea.y &&
    pinnedPosition.y <= display.workArea.y + display.workArea.height - 40;
  win.setBounds({
    x: onScreen && pinnedPosition ? pinnedPosition.x : auto.x,
    y: onScreen && pinnedPosition ? pinnedPosition.y : auto.y,
    width: auto.width,
    height: win.getBounds().height
  });
  const ready = !win.webContents.isLoadingMainFrame();
  const present = async (): Promise<void> => {
    await sampleAndSend(state, win, true);
    win.webContents.send(CH.panelState, currentState);
    win.showInactive();
    startSampling(state, win);
    scheduleAutoHide(state);
  };
  if (ready) await present();
  else win.once('ready-to-show', () => void present());
}

export function updatePanelState(state: AppState, next: PanelState): void {
  currentState = next;
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send(CH.panelState, next);
  }
}

export function hidePanelWindow(state: AppState): void {
  if (samplingTimer) clearInterval(samplingTimer);
  samplingTimer = null;
  clearAutoHide();
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.setIgnoreMouseEvents(true, { forward: true });
    panelWindow.hide();
  }
  void state;
}

export function registerPanelIpc(state: AppState): void {
  ipcMain.handle(CH.panelGetState, () => ({ state: currentState, color: lastColor }));

  ipcMain.on(CH.panelResize, (_event, height: number) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    if (!Number.isFinite(height)) return;
    const display = screen.getDisplayMatching(panelWindow.getBounds());
    const maxHeight = Math.floor(display.workArea.height * 0.6);
    const nextHeight = Math.max(80, Math.min(Math.round(height), maxHeight));
    const position = positionForHeight(state, display, nextHeight);
    panelWindow.setBounds({ x: position.x, y: position.y, width: position.width, height: nextHeight });
  });

  ipcMain.on(CH.panelInteractive, (_event, interactive: boolean) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    if (interactive) panelWindow.setIgnoreMouseEvents(false);
    else panelWindow.setIgnoreMouseEvents(true, { forward: true });
  });

  ipcMain.on(CH.panelCopy, () => {
    if (!currentState?.answer) return;
    let copied = false;
    try {
      writeClipboard(currentState.answer);
      copied = true;
    } catch {
      // Report the failure to the renderer instead of claiming success.
    }
    currentState = { ...currentState, copied };
    panelWindow?.webContents.send(CH.panelState, currentState);
  });

  ipcMain.on(CH.panelClose, () => hidePanelWindow(state));
  ipcMain.on(CH.panelOpenMain, () => {
    // Drop the topmost panel before raising the main window, otherwise the
    // always-on-top panel stays above it.
    hidePanelWindow(state);
    state.windows.main?.show();
  });
}
