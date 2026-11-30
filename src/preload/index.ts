import { contextBridge, ipcRenderer } from 'electron';
import type { PreloadApi } from '../shared/api';
import { CH, type InputInit } from '../shared/ipc';
import type { Rect } from '../shared/types';

contextBridge.exposeInMainWorld('api', {
  overlay: {
    getInit: () => ipcRenderer.invoke(CH.overlayInit),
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
    testConnection: (role: string) => ipcRenderer.invoke(CH.mainTestConnection, role),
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
