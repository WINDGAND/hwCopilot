import type {
  AppConfig,
  ChatRecord,
  DocumentRecord,
  LibraryRecord
} from './types';

export const CH = {
  overlayConfirm: 'overlay:confirm',
  overlayCancel: 'overlay:cancel',
  inputInit: 'input:get-init',
  inputShow: 'input:show',
  inputSend: 'input:send',
  inputCancel: 'input:cancel',
  inputAutoHeight: 'input:auto-height',
  inputResizeStart: 'input:resize-start',
  inputResizeMove: 'input:resize-move',
  inputResizeEnd: 'input:resize-end',
  inputRemeasure: 'input:remeasure',
  panelGetState: 'panel:get-state',
  panelState: 'panel:state',
  panelColor: 'panel:color',
  panelResize: 'panel:resize',
  panelDragStart: 'panel:drag-start',
  panelDragMove: 'panel:drag-move',
  panelDragEnd: 'panel:drag-end',
  panelResizeStart: 'panel:resize-start',
  panelResizeMove: 'panel:resize-move',
  panelResizeEnd: 'panel:resize-end',
  panelFocusInput: 'panel:focus-input',
  panelFollowUp: 'panel:follow-up',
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
  mainCopyText: 'main:copy-text',
  mainMessageUpdated: 'main:message-updated'
} as const;

export interface PanelColor {
  color: 'white' | 'black';
  strongOutline: boolean;
  backdropOpacity: number;
}

export type InputTheme = 'light' | 'dark';

export interface InputInit {
  imageDataUrl: string | null;
  /** Highest window height this display can give the input bar. */
  maxHeight: number;
  /** Tone of the screen behind the bar; the bar itself stays warm paper. */
  theme: InputTheme;
  /** True when the background is busy enough to need a stronger hairline. */
  outline: boolean;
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

export interface MessageUpdated {
  chatId: string;
}
