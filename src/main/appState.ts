import type { BrowserWindow } from 'electron';
import type { Db } from './db/database';
import type { IngestManager } from './rag/ingestManager';

export interface AppState {
  db: Db | null;
  activeChatId: string | null;
  pendingImage: { dataUrl: string; png: Buffer } | null;
  ingestManager: IngestManager | null;
  windows: {
    main: BrowserWindow | null;
    input: BrowserWindow | null;
    panel: BrowserWindow | null;
  };
}

export function createAppState(): AppState {
  return {
    db: null,
    activeChatId: null,
    pendingImage: null,
    ingestManager: null,
    windows: { main: null, input: null, panel: null }
  };
}
