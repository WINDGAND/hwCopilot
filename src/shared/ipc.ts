export const CH = {
  overlayInit: 'overlay:get-init',
  overlayConfirm: 'overlay:confirm',
  overlayCancel: 'overlay:cancel',
  inputInit: 'input:get-init',
  inputShow: 'input:show',
  inputSend: 'input:send',
  inputCancel: 'input:cancel',
  panelGetState: 'panel:get-state',
  panelState: 'panel:state',
  panelColor: 'panel:color',
  panelResize: 'panel:resize',
  panelInteractive: 'panel:interactive',
  panelCopy: 'panel:copy',
  panelClose: 'panel:close',
  panelOpenMain: 'panel:open-main'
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
