import { contextBridge, ipcRenderer } from 'electron';
import type { PreloadApi } from '../shared/api';
import { CH, type InputInit, type ProbeEmbeddingInput, type TestConnectionInput } from '../shared/ipc';
import type { Rect } from '../shared/types';
import type { ResizeEdge } from '../shared/geometry';

contextBridge.exposeInMainWorld('api', {
  overlay: {
    confirm: (rect: Rect) => ipcRenderer.invoke(CH.overlayConfirm, rect),
    cancel: () => ipcRenderer.invoke(CH.overlayCancel)
  },
  input: {
    getInit: () => ipcRenderer.invoke(CH.inputInit),
    send: (text: string) => ipcRenderer.invoke(CH.inputSend, text),
    cancel: () => ipcRenderer.invoke(CH.inputCancel),
    onShow: (callback: (init: InputInit) => void) => {
      const listener = (_event: unknown, init: InputInit): void => callback(init);
      ipcRenderer.on(CH.inputShow, listener);
      return () => ipcRenderer.off(CH.inputShow, listener);
    },
    autoHeight: (height: number) => ipcRenderer.send(CH.inputAutoHeight, height),
    resizeStart: (edge: ResizeEdge, x: number, y: number) =>
      ipcRenderer.send(CH.inputResizeStart, { edge, x, y }),
    resizeMove: (x: number, y: number) => ipcRenderer.send(CH.inputResizeMove, { x, y }),
    resizeEnd: () => ipcRenderer.send(CH.inputResizeEnd),
    onRemeasure: (callback: () => void) => {
      const listener = (): void => callback();
      ipcRenderer.on(CH.inputRemeasure, listener);
      return () => ipcRenderer.off(CH.inputRemeasure, listener);
    }
  },
  panel: {
    getState: () => ipcRenderer.invoke(CH.panelGetState),
    onState: (callback: (state: unknown) => void) => {
      const listener = (_event: unknown, state: unknown): void => callback(state);
      ipcRenderer.on(CH.panelState, listener);
      return () => ipcRenderer.off(CH.panelState, listener);
    },
    onColor: (callback: (color: unknown) => void) => {
      const listener = (_event: unknown, color: unknown): void => callback(color);
      ipcRenderer.on(CH.panelColor, listener);
      return () => ipcRenderer.off(CH.panelColor, listener);
    },
    resize: (height: number) => ipcRenderer.send(CH.panelResize, height),
    dragStart: (x: number, y: number) => ipcRenderer.send(CH.panelDragStart, { x, y }),
    dragMove: (x: number, y: number) => ipcRenderer.send(CH.panelDragMove, { x, y }),
    dragEnd: () => ipcRenderer.send(CH.panelDragEnd),
    resizeStart: (edge: ResizeEdge, x: number, y: number) =>
      ipcRenderer.send(CH.panelResizeStart, { edge, x, y }),
    resizeMove: (x: number, y: number) => ipcRenderer.send(CH.panelResizeMove, { x, y }),
    resizeEnd: () => ipcRenderer.send(CH.panelResizeEnd),
    focusInput: () => ipcRenderer.send(CH.panelFocusInput),
    followUp: (text: string) => ipcRenderer.send(CH.panelFollowUp, text),
    setInteractive: (value: boolean) => ipcRenderer.send(CH.panelInteractive, value),
    copy: () => ipcRenderer.send(CH.panelCopy),
    close: () => ipcRenderer.send(CH.panelClose),
    openMain: () => ipcRenderer.send(CH.panelOpenMain)
  },
  main: {
    bootstrap: () => ipcRenderer.invoke(CH.mainBootstrap),
    createLibrary: (name: string) => ipcRenderer.invoke(CH.mainCreateLibrary, name),
    renameLibrary: (id: string, name: string) => ipcRenderer.invoke(CH.mainRenameLibrary, { id, name }),
    deleteLibrary: (id: string) => ipcRenderer.invoke(CH.mainDeleteLibrary, id),
    importFiles: (libraryId: string) => ipcRenderer.invoke(CH.mainImportFiles, libraryId),
    retryDocument: (id: string) => ipcRenderer.invoke(CH.mainRetryDocument, id),
    reindexLibrary: (id: string) => ipcRenderer.invoke(CH.mainReindexLibrary, id),
    saveConfig: (config: unknown) => ipcRenderer.invoke(CH.mainSaveConfig, config),
    saveApiKey: (key: string) => ipcRenderer.invoke(CH.mainSaveApiKey, key),
    testConnection: (input: TestConnectionInput) => ipcRenderer.invoke(CH.mainTestConnection, input),
    probeEmbedding: (input: ProbeEmbeddingInput) => ipcRenderer.invoke(CH.mainProbeEmbedding, input),
    createChat: (libraryIds: string[]) => ipcRenderer.invoke(CH.mainCreateChat, libraryIds),
    renameChat: (chatId: string, title: string) => ipcRenderer.invoke(CH.mainRenameChat, { chatId, title }),
    deleteChat: (chatId: string) => ipcRenderer.invoke(CH.mainDeleteChat, chatId),
    selectChat: (chatId: string) => ipcRenderer.invoke(CH.mainSelectChat, chatId),
    getMessages: (chatId: string) => ipcRenderer.invoke(CH.mainGetMessages, chatId),
    copyText: (text: string) => ipcRenderer.invoke(CH.mainCopyText, text),
    onMessageUpdated: (callback: (payload: { chatId: string }) => void) => {
      const listener = (_event: unknown, payload: { chatId: string }): void => callback(payload);
      ipcRenderer.on(CH.mainMessageUpdated, listener);
      return () => ipcRenderer.off(CH.mainMessageUpdated, listener);
    },
    onStateChanged: (callback: () => void) => {
      const listener = (): void => callback();
      ipcRenderer.on(CH.mainStateChanged, listener);
      return () => ipcRenderer.off(CH.mainStateChanged, listener);
    },
    onProgress: (callback: (event: { documentId: string; stage: string; done: number; total: number }) => void) => {
      const listener = (_event: unknown, payload: { documentId: string; stage: string; done: number; total: number }): void =>
        callback(payload);
      ipcRenderer.on(CH.mainProgress, listener);
      return () => ipcRenderer.off(CH.mainProgress, listener);
    }
  }
} satisfies PreloadApi);
