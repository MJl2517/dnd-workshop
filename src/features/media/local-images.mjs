import { dialog, nativeImage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const ogmaImages = {
  play: 'jorge-jacinto-dark-fantasy-ruins-ii.jpg',
  workshop: 'jorge-jacinto-the-tower-by-jjcanvas.jpg'
};

function imageData(filename) {
  if (!filename || !['.jpg', '.jpeg', '.png'].includes(path.extname(filename).toLowerCase())) return null;
  try {
    const stat = fs.statSync(filename);
    if (!stat.isFile() || stat.size > 12 * 1024 * 1024) return null;
    const bytes = fs.readFileSync(filename);
    const jpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if ((!jpeg && !png) || nativeImage.createFromBuffer(bytes).isEmpty()) return null;
    return `data:image/${jpeg ? 'jpeg' : 'png'};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export function backgroundFiles(database, ogmaDir) {
  function load(slot) {
    const saved = database.readArt(slot);
    const ogmaPath = ogmaDir && path.join(ogmaDir, ogmaImages[slot]);
    // An empty saved path means the user chose the bundled illustration explicitly.
    const filename = saved ?? ogmaPath;
    const url = imageData(filename);
    return {
      url,
      source: url ? (saved === undefined ? 'Архив Огмы' : 'Локальный файл') : 'Встроенная иллюстрация',
      name: url ? path.basename(filename) : '',
      previewAvailable: Boolean(ogmaDir),
      unavailable: Boolean(filename && !url)
    };
  }

  async function change(window, slot, operation) {
    if (!Object.hasOwn(ogmaImages, slot)) throw new Error('Неизвестный фон');
    if (operation === 'pick') {
      const result = await dialog.showOpenDialog(window, {
        title: 'Выберите локальный фон',
        properties: ['openFile'],
        filters: [{ name: 'JPEG и PNG', extensions: ['jpg', 'jpeg', 'png'] }]
      });
      if (!result.canceled) {
        const [filename] = result.filePaths;
        if (!imageData(filename)) throw new Error('Выберите читаемый JPEG или PNG размером до 12 МБ');
        database.saveArt(slot, filename);
      }
    } else if (operation === 'fallback') {
      database.saveArt(slot, '');
    } else if (operation === 'preview') {
      database.clearArt(slot);
    } else {
      throw new Error('Неизвестная операция');
    }
    return load(slot);
  }

  return { load, change };
}
