import { dialog, nativeImage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const ogmaImages = {
  play: 'jorge-jacinto-dark-fantasy-ruins-ii.jpg',
  workshop: 'jorge-jacinto-the-tower-by-jjcanvas.jpg'
};

function imageData(filename, width) {
  if (!filename || !['.jpg', '.jpeg', '.png'].includes(path.extname(filename).toLowerCase())) return null;
  try {
    const stat = fs.statSync(filename);
    if (!stat.isFile() || stat.size > 12 * 1024 * 1024) return null;
    const bytes = fs.readFileSync(filename);
    const jpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if ((!jpeg && !png) || nativeImage.createFromBuffer(bytes).isEmpty()) return null;
    if (width) {
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return null;
      const scaled = image.getSize().width > width ? image.resize({width, quality:'good'}) : image;
      return 'data:image/jpeg;base64,' + scaled.toJPEG(width < 400 ? 78 : 92).toString('base64');
    }
    return `data:image/${jpeg ? 'jpeg' : 'png'};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

function collections(root) {
  const groups = [];
  for (const name of ['Щит веры','Корона Безумия','Голод Хадара','Добряника','Луч холода']) {
    const folder = path.join(root,name);
    try {
      if (fs.lstatSync(folder).isSymbolicLink()) continue;
      const files = fs.readdirSync(folder,{withFileTypes:true})
        .filter(file => file.isFile() && /\.(png|jpe?g)$/i.test(file.name))
        .map(file => path.join(folder,file.name)).sort();
      if (files.length) groups.push({name,files});
    } catch { /* Коллекции подключаются локально и могут отсутствовать. */ }
  }
  return groups;
}

export function backgroundFiles(database, ogmaDir, root) {
  const groups = collections(root);
  const themes = groups.map(group=>group.name);
  const entries = groups.flatMap(({files},group)=>files.map((file,index)=>({file,group,index})));
  const thumbs = new Map();
  const cached = new Map();
  function load(slot) {
    const saved = database.readArt(slot);
    const art = slot==='play' ? 'Golden_castle_' : 'Old_wizard_lab';
    const defaultFile = entries.find(row=>path.basename(row.file).includes(art))?.file;
    const filename = saved ?? (ogmaDir ? path.join(ogmaDir,ogmaImages[slot]) : defaultFile);
    const entry = entries.find(row=>row.file===filename);
    const last = cached.get(slot);
    const url = entry && last?.filename===filename ? last.url : imageData(filename,entry && 1920);
    if(entry) cached.set(slot,{filename,url});
    else cached.delete(slot);
    return {
      url, themes, group:entry?.group, index:entry?.index,
      source: !url ? 'Встроенная иллюстрация' : entry ? themes[entry.group] :
        saved === undefined ? 'Архив Огмы' : 'Локальный файл',
      name: entry ? '№ '+(entry.index+1) : filename ? path.basename(filename) : '',
      previewAvailable: Boolean(ogmaDir),
      unavailable: Boolean(filename && !url)
    };
  }

  async function change(window, slot, operation) {
    if (!Object.hasOwn(ogmaImages, slot)) throw new Error('Неизвестный фон');
    // Из окна принимаем только индексы локального каталога, никогда не путь.
    const request = typeof operation==='string' && /^(gallery|apply):(\d+)(?::(\d+))?$/.exec(operation);
    if (request) {
      const group = groups[request[2]];
      if (!group) throw new Error('Нет такой коллекции');
      if (request[1]==='gallery') {
        const images=[];
        for (const file of group.files) {
          if (!thumbs.has(file)) {
            await new Promise(resolve=>setImmediate(resolve));
            thumbs.set(file,imageData(file,320));
          }
          images.push(thumbs.get(file));
        }
        return images;
      }
      const file = group.files[request[3]];
      if (!file || !imageData(file,320)) throw new Error('Фон недоступен. Проверьте исходный файл.');
      database.saveArt(slot,file);
      return load(slot);
    }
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
