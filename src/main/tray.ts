import { Menu, Tray, nativeImage } from 'electron';

export interface TrayActions {
  onNewChat: () => void;
  onOpenMain: () => void;
  onSettings: () => void;
  onQuit: () => void;
}

export function createTray(iconPath: string, actions: TrayActions): Tray {
  const tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.setToolTip('SearchEngine');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '新建聊天', click: actions.onNewChat },
      { label: '打开主窗口', click: actions.onOpenMain },
      { label: '设置', click: actions.onSettings },
      { type: 'separator' },
      { label: '退出', click: actions.onQuit }
    ])
  );
  tray.on('click', actions.onOpenMain);
  return tray;
}
