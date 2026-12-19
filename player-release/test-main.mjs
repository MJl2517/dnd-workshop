import {app} from 'electron';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';

if (!process.argv.some(arg => arg.startsWith('--workshop-data='))) {
  const dir = join(app.getPath('appData'), 'DnD Workshop Test');
  mkdirSync(dir, {recursive:true});
  process.argv.push('--workshop-data=' + dir);
}
await import('./src/electron/main.mjs');
