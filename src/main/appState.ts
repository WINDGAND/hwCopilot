import type { BrowserWindow } from 'electron';
import type { AppConfig } from '../shared/types';
import type { Db } from './db/database';
import type { IngestManager } from './rag/ingestManager';

export interface AppState {
  config: AppConfig | null;
  db: Db | null;
  activeChatId: string | null;
  pendingImage: { dataUrl: string; png: Buffer } | null;
  pendingNote: string;
  ingestManager: IngestManager | null;
  windows: {
    main: BrowserWindow | null;
    input: BrowserWindow | null;
    panel: BrowserWindow | null;
    orb: BrowserWindow | null;
  };
}

export function createAppState(): AppState {
  return {
    config: null,
    db: null,
    activeChatId: null,
    pendingImage: null,
    pendingNote: '',
    ingestManager: null,
    windows: { main: null, input: null, panel: null, orb: null }
  };
}
