import { contextBridge, ipcRenderer } from 'electron';
import { CH } from '../shared/ipc';

contextBridge.exposeInMainWorld('api', {
  overlay: {
    getInit: () => ipcRenderer.invoke(CH.overlayInit),
    confirm: (rect: unknown) => ipcRenderer.invoke(CH.overlayConfirm, rect),
    cancel: () => ipcRenderer.invoke(CH.overlayCancel)
  },
  input: {
    getInit: () => ipcRenderer.invoke(CH.inputInit),
    send: (text: string) => ipcRenderer.invoke(CH.inputSend, text),
    cancel: () => ipcRenderer.invoke(CH.inputCancel),
    onShow: (callback: (init: { imageDataUrl: string | null }) => void) => {
      const listener = (_event: unknown, init: { imageDataUrl: string | null }): void => callback(init);
      ipcRenderer.on(CH.inputShow, listener);
      return () => ipcRenderer.off(CH.inputShow, listener);
    }
  }
});
