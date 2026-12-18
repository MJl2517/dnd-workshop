import { app, Menu, dialog, powerMonitor, protocol } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../storage/database.mjs';
import { backgroundFiles } from '../features/media/local-images.mjs';
import { createWindow, documentUrl } from './window.mjs';
import { registerHandlers } from './ipc.mjs';
import { checkpointInterval, createTimer } from '../features/timer/model.mjs';

const argument = key => process.argv.find(item => item.startsWith(`--${key}=`))?.slice(key.length + 3);
const ogmaDir = argument('ogma-dir');
const dataOverride = argument('workshop-data');

protocol.registerSchemesAsPrivileged([{
  scheme: 'workshop-audio', privileges: { standard: true, secure: true, stream: true }
}]);
app.setName('DnD Workshop');
if (dataOverride) app.setPath('userData', path.resolve(dataOverride));

let window;
let database;
let checkpoint;
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(() => {
    database = openDatabase(app.getPath('userData'));
    Menu.setApplicationMenu(null);
    window = createWindow();
    const timer = createTimer({
      entries: database.readTime(), persist: database.saveTime,
      clock: () => ({ monotonic: Number(process.hrtime.bigint() / 1_000_000n), wall: Date.now() })
    });
    const notify = snapshot => {
      if (!window.isDestroyed()) window.webContents.send('workshop:timer-changed', snapshot);
    };
    checkpoint = setInterval(() => {
      if (timer.needsCheckpoint()) notify(timer.checkpoint());
    }, checkpointInterval);
    powerMonitor.on('suspend', () => notify(timer.pause()));
    // If suspend was missed, the interval before resume cannot be separated from sleep.
    powerMonitor.on('resume', () => notify(timer.pause(false)));
    window.on('close', event => {
      const snapshot = timer.pause();
      if (!snapshot.saveFailed) return;
      event.preventDefault();
      notify(snapshot);
      dialog.showErrorBox('D&D Мастерская', 'Не удалось сохранить время. Повторите закрытие, чтобы сохранить замер.');
    });
    registerHandlers(window, database, backgroundFiles(database, ogmaDir, path.join(app.getPath('documents'), 'New project', 'oghma_themes')), timer, app.getPath('userData'));
    return window.loadFile(fileURLToPath(documentUrl));
  }).catch(error => {
    dialog.showErrorBox('D&D Мастерская', `Не удалось открыть приложение.\n${error.message}`);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    clearInterval(checkpoint);
    database?.close();
  });
}
