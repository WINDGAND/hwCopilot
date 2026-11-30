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
}
