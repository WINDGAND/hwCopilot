import type { InputInit, OverlayInit } from './ipc';
import type { Rect } from './types';

export interface PreloadApi {
  overlay: {
    getInit(): Promise<OverlayInit | null>;
    confirm(rect: Rect): Promise<void>;
    cancel(): Promise<void>;
  };
  input: {
    getInit(): Promise<InputInit>;
    send(text: string): Promise<void>;
    cancel(): Promise<void>;
    onShow(callback: (init: InputInit) => void): () => void;
  };
  orb: {
    activate(): void;
  };
  panel: {
    getState(): Promise<{ state: unknown; color: unknown }>;
    onState(callback: (state: unknown) => void): () => void;
    onColor(callback: (color: unknown) => void): () => void;
    resize(height: number): void;
    setInteractive(value: boolean): void;
    copy(): void;
    close(): void;
    openMain(): void;
  };
  main: {
    bootstrap(): Promise<import('./ipc').BootstrapState>;
    createLibrary(name: string): Promise<import('./types').LibraryRecord>;
    renameLibrary(id: string, name: string): Promise<void>;
    deleteLibrary(id: string): Promise<void>;
    importFiles(libraryId: string): Promise<import('./ipc').ImportResult>;
    retryDocument(id: string): Promise<void>;
    reindexLibrary(id: string): Promise<void>;
    saveConfig(config: import('./types').AppConfig): Promise<import('./ipc').SaveConfigResult>;
    saveApiKey(key: string): Promise<void>;
    testConnection(input: import('./ipc').TestConnectionInput): Promise<import('./ipc').ConnectionResult>;
    probeEmbedding(input: import('./ipc').ProbeEmbeddingInput): Promise<import('./ipc').ProbeEmbeddingResult>;
    createChat(libraryIds: string[]): Promise<import('./types').ChatRecord>;
    renameChat(chatId: string, title: string): Promise<void>;
    deleteChat(chatId: string): Promise<void>;
    selectChat(chatId: string): Promise<void>;
    getMessages(chatId: string): Promise<import('./types').MessageRecord[]>;
    searchMessages(query: string): Promise<import('./types').MessageRecord[]>;
    copyText(text: string): Promise<void>;
    onMessageUpdated(callback: (payload: import('./ipc').MessageUpdated) => void): () => void;
    onStateChanged(callback: () => void): () => void;
    onProgress(callback: (event: import('./ipc').ProgressEvent) => void): () => void;
  };
}
