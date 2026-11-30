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
}
