import { BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import type { AppState } from '../appState';
import type { PanelState } from '../../shared/types';
import { CH, type PanelColor } from '../../shared/ipc';
import { decideTextColor, type ColorDecision } from '../color/contrast';
import { mapRectToThumbnail, ringRects, statsFromBgra } from '../color/sampling';
import { clampRect, keepInside, resizeRect, type ResizeEdge } from '../../shared/geometry';
import type { Rect } from '../../shared/types';
import { writeClipboard } from '../answer/clipboard';

let panelWindow: BrowserWindow | null = null;
let currentState: PanelState | null = null;
let samplingTimer: NodeJS.Timeout | null = null;
let samplingInFlight = false;
let autoHideTimer: NodeJS.Timeout | null = null;
let lastDecision: ColorDecision | null = null;
let lastColor: PanelColor | null = null;
let dragSession: { cursor: { x: number; y: number }; bounds: Rect } | null = null;

// The renderer captures the pointer on its header/handles, so move events keep
// arriving even when the cursor leaves the card; no OS-cursor polling needed.
function stopDrag(): void {
  dragSession = null;
}

function applyDragTo(cursor: { x: number; y: number }): void {
  const win = panelWindow;
  if (!win || win.isDestroyed() || !dragSession) return;
  const bounds = dragSession.bounds;
  const next = keepInside(
    {
      x: bounds.x + (cursor.x - dragSession.cursor.x),
      y: bounds.y + (cursor.y - dragSession.cursor.y),
      width: bounds.width,
      height: bounds.height
    },
    screen.getDisplayMatching(bounds).workArea
  );
  win.setBounds(next);
}


let resizeSession: { edge: ResizeEdge; cursor: { x: number; y: number }; bounds: Rect } | null = null;

function stopResize(): void {
  resizeSession = null;
}

function applyResizeTo(cursor: { x: number; y: number }): void {
  const win = panelWindow;
  if (!win || win.isDestroyed() || !resizeSession) return;
  const display = screen.getDisplayMatching(resizeSession.bounds);
  const area = display.workArea;
  const next = resizeRect(
    resizeSession.bounds,
    resizeSession.edge,
    cursor.x - resizeSession.cursor.x,
    cursor.y - resizeSession.cursor.y,
    {
      minWidth: PANEL_MIN_WIDTH,
      minHeight: PANEL_MIN_HEIGHT,
      maxWidth: Math.min(PANEL_MAX_WIDTH, area.width - 32),
      maxHeight: Math.floor(area.height * 0.9),
      area
    }
  );
  win.setBounds(next);
}


const PANEL_MIN_WIDTH = 280;
const PANEL_MIN_HEIGHT = 120;
const PANEL_MAX_WIDTH = 900;

// Esc closes the card, but the card never takes keyboard focus. The shortcut
// is therefore only registered while the card is on screen.
function registerEscape(state: AppState): void {
  try {
    globalShortcut.register('Escape', () => hidePanelWindow(state));
  } catch {
    // Another app may own Esc; the card still closes with its × button.
  }
}

function unregisterEscape(): void {
  try {
    globalShortcut.unregister('Escape');
  } catch {
    // Not registered.
  }
}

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
  height: number,
  width = panelWidth(state)
): { x: number; y: number; width: number } {
  const margin = panelMargin(state);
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
  panelWindow.on('blur', () => {
    if (panelWindow && !panelWindow.isDestroyed()) panelWindow.setFocusable(false);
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
  const userSize = state.config?.appearance.panelSize;
  const height = userSize?.height ?? win.getBounds().height;
  const width = userSize?.width ?? panelWidth(state);
  const auto = positionForHeight(state, display, height, width);
  const saved = state.config?.appearance.panelPosition;
  // A dragged card keeps its top-left corner; the default card sits in the
  // bottom-right corner, where the input bar was.
  const bounds = saved
    ? keepInside({ x: saved.x, y: saved.y, width, height }, display.workArea)
    : { x: auto.x, y: auto.y, width, height };
  win.setBounds(bounds);
  const ready = !win.webContents.isLoadingMainFrame();
  const present = async (): Promise<void> => {
    await sampleAndSend(state, win, true);
    win.webContents.send(CH.panelState, currentState);
    win.showInactive();
    registerEscape(state);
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

/** Show the last answer again, or hide it if it is already on screen. */
export function togglePanelWindow(state: AppState): void {
  if (panelWindow && !panelWindow.isDestroyed() && panelWindow.isVisible()) {
    hidePanelWindow(state);
    return;
  }
  if (currentState) void showPanelWindow(state, currentState);
}

export function hidePanelWindow(state: AppState): void {
  stopDrag();
  if (panelWindow && !panelWindow.isDestroyed()) panelWindow.setFocusable(false);
  stopResize();
  unregisterEscape();
  if (samplingTimer) clearInterval(samplingTimer);
  samplingTimer = null;
  clearAutoHide();
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.setIgnoreMouseEvents(true, { forward: true });
    panelWindow.hide();
  }
  void state;
}

export function registerPanelIpc(
  state: AppState,
  persistLayout: (layout: { position: { x: number; y: number }; size?: { width: number; height: number } }) => void,
  onFollowUp: (text: string) => void
): void {
  ipcMain.handle(CH.panelGetState, () => ({ state: currentState, color: lastColor }));

  ipcMain.on(CH.panelResize, (_event, height: number) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    if (!Number.isFinite(height)) return;
    // Once the user has sized the card, the content no longer drives height.
    // Also ignore content reports while a resize drag is in progress: changing
    // the window width re-wraps the text and would otherwise snap it back.
    if (state.config?.appearance.panelSize || resizeSession) return;
    const current = panelWindow.getBounds();
    const display = screen.getDisplayMatching(current);
    const maxHeight = Math.floor(display.workArea.height * 0.6);
    const nextHeight = Math.max(80, Math.min(Math.round(height), maxHeight));
    if (state.config?.appearance.panelPosition) {
      // Dragged card: grow downward from its top edge, staying on screen.
      panelWindow.setBounds(
        keepInside({ x: current.x, y: current.y, width: current.width, height: nextHeight }, display.workArea)
      );
      return;
    }
    const position = positionForHeight(state, display, nextHeight);
    panelWindow.setBounds({ x: position.x, y: position.y, width: position.width, height: nextHeight });
  });

  ipcMain.on(CH.panelDragStart, (_event, payload: { x?: unknown; y?: unknown } | undefined) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    const x = Number(payload?.x);
    const y = Number(payload?.y);
    const cursor = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : screen.getCursorScreenPoint();
    dragSession = { cursor, bounds: panelWindow.getBounds() };
  });

  ipcMain.on(CH.panelDragMove, (_event, payload: { x?: unknown; y?: unknown } | undefined) => {
    if (!dragSession) return;
    const x = Number(payload?.x);
    const y = Number(payload?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    applyDragTo({ x, y });
  });

  ipcMain.on(CH.panelDragEnd, () => {
    if (!dragSession || !panelWindow || panelWindow.isDestroyed()) {
      stopDrag();
      return;
    }
    stopDrag();
    const bounds = panelWindow.getBounds();
    persistLayout({ position: { x: bounds.x, y: bounds.y } });
  });

  ipcMain.on(CH.panelResizeStart, (_event, payload: { edge?: unknown; x?: unknown; y?: unknown } | undefined) => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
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
    const cursor = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : screen.getCursorScreenPoint();
    resizeSession = { edge, cursor, bounds: panelWindow.getBounds() };
  });

  ipcMain.on(CH.panelResizeMove, (_event, payload: { x?: unknown; y?: unknown } | undefined) => {
    if (!resizeSession) return;
    const x = Number(payload?.x);
    const y = Number(payload?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    applyResizeTo({ x, y });
  });

  ipcMain.on(CH.panelResizeEnd, () => {
    if (!resizeSession || !panelWindow || panelWindow.isDestroyed()) {
      stopResize();
      return;
    }
    stopResize();
    const bounds = panelWindow.getBounds();
    persistLayout({
      position: { x: bounds.x, y: bounds.y },
      size: { width: bounds.width, height: bounds.height }
    });
  });

  // The card never takes focus by itself. Only the follow-up box asks for it,
  // and gives it back when the window loses focus.
  ipcMain.on(CH.panelFocusInput, () => {
    if (!panelWindow || panelWindow.isDestroyed()) return;
    panelWindow.setFocusable(true);
    panelWindow.focus();
  });

  ipcMain.on(CH.panelFollowUp, (_event, text: unknown) => {
    const question = typeof text === 'string' ? text.trim() : '';
    if (question) onFollowUp(question);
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
