import { BrowserWindow } from 'electron';
import { fileURLToPath } from 'node:url';

export const documentUrl = new URL('../renderer/index.html', import.meta.url);

export function createWindow() {
  const window = new BrowserWindow({
    width: 1540, height: 980, minWidth: 760, minHeight: 600, show: false,
    title: 'D&D Мастерская', backgroundColor: '#0d0e10',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#101114', symbolColor: '#d1c6b5', height: 35 },
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      webSecurity: true, spellcheck: false, devTools: false
    }
  });

  // The trusted document is the only navigation target, and resources stay local.
  const contents = window.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, callback) => callback({ cancel: true }));
  window.on('blur', () => contents.send('workshop:blur'));
  window.once('ready-to-show', () => window.show());
  return window;
}
