import type {
  AppConfig,
  ChatRecord,
  DocumentRecord,
  LibraryRecord,
  MessageRecord
} from './types';

export const CH = {
  overlayInit: 'overlay:get-init',
  overlayConfirm: 'overlay:confirm',
  overlayCancel: 'overlay:cancel',
  inputInit: 'input:get-init',
  inputShow: 'input:show',
  inputSend: 'input:send',
  inputCancel: 'input:cancel',
  orbActivate: 'orb:activate',
  panelGetState: 'panel:get-state',
  panelState: 'panel:state',
  panelColor: 'panel:color',
  panelResize: 'panel:resize',
  panelInteractive: 'panel:interactive',
  panelCopy: 'panel:copy',
  panelClose: 'panel:close',
  panelOpenMain: 'panel:open-main',
  mainBootstrap: 'main:bootstrap',
  mainStateChanged: 'main:state-changed',
  mainProgress: 'main:progress',
  mainCreateLibrary: 'main:create-library',
  mainRenameLibrary: 'main:rename-library',
  mainDeleteLibrary: 'main:delete-library',
  mainImportFiles: 'main:import-files',
  mainRetryDocument: 'main:retry-document',
  mainReindexLibrary: 'main:reindex-library',
  mainSaveConfig: 'main:save-config',
  mainSaveApiKey: 'main:save-api-key',
  mainTestConnection: 'main:test-connection',
  mainProbeEmbedding: 'main:probe-embedding',
  mainCreateChat: 'main:create-chat',
  mainRenameChat: 'main:rename-chat',
  mainDeleteChat: 'main:delete-chat',
  mainSelectChat: 'main:select-chat',
  mainGetMessages: 'main:get-messages',
  mainSearchMessages: 'main:search-messages',
  mainCopyText: 'main:copy-text',
  mainMessageUpdated: 'main:message-updated'
} as const;

export interface PanelColor {
  color: 'white' | 'black';
  strongOutline: boolean;
  backdropOpacity: number;
}

export interface OverlayInit {
  displayId: number;
  dataUrl: string;
  width: number;
  height: number;
  scaleFactor: number;
}

export interface InputInit {
  imageDataUrl: string | null;
}

export interface BootstrapState {
  config: AppConfig;
  hasApiKey: boolean;
  libraries: LibraryRecord[];
  documentsByLibrary: Record<string, DocumentRecord[]>;
  chats: ChatRecord[];
  activeChatId: string | null;
}

export interface ProgressEvent {
  documentId: string;
  stage: string;
  done: number;
  total: number;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  failed: number;
}

export interface ConnectionResult {
  ok: boolean;
  message: string;
}

export interface TestConnectionInput {
  role: 'chat' | 'vision' | 'embedding';
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface ProbeEmbeddingInput {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ProbeEmbeddingResult {
  ok: boolean;
  message: string;
  dimension?: number;
}

export interface SaveConfigResult {
  failedHotkeys: string[];
  reindexed: boolean;
}

export interface SearchResult {
  messages: MessageRecord[];
}

export interface MessageUpdated {
  chatId: string;
}
