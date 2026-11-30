export const CH = {
  overlayInit: 'overlay:get-init',
  overlayConfirm: 'overlay:confirm',
  overlayCancel: 'overlay:cancel',
  inputInit: 'input:get-init',
  inputShow: 'input:show',
  inputSend: 'input:send',
  inputCancel: 'input:cancel'
} as const;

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
