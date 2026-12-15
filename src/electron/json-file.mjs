import { dialog } from 'electron';
import { open } from 'node:fs/promises';
import { extname } from 'node:path';

const limit = 2 * 1024 * 1024;

export async function chooseJsonFile(window, title) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled) return null;
  const filename = filePaths[0];
  if (extname(filename).toLowerCase() !== '.json') throw new Error('Выберите файл с расширением .json.');
  let file;
  let bytes;
  try {
    file = await open(filename, 'r');
    const info = await file.stat();
    if (!info.isFile()) throw new Error();
    if (info.size <= limit) {
      const buffer = Buffer.alloc(limit + 1);
      let total = 0;
      // Bound the read even if another program grows the file after stat().
      while (total < buffer.length) {
        const { bytesRead } = await file.read(buffer, total, buffer.length - total, total);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total <= limit) bytes = buffer.subarray(0, total);
    }
  } catch {
    throw new Error('Не удалось прочитать выбранный файл.');
  } finally { await file?.close(); }
  if (!bytes) throw new Error('Выберите JSON размером до 2 МБ.');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('JSON должен быть в кодировке UTF-8.'); }
}
