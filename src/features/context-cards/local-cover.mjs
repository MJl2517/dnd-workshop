import { dialog, nativeImage } from 'electron';
import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import { rasterSize, safeDimensions } from './raster.mjs';
import { resolveCard } from './context.mjs';
import { cropRect } from '../media/crop.mjs';

const limit = 12 * 1024 * 1024;
const coverError = 'Выберите читаемый JPEG или PNG до 12 МБ, не больше 8192 пикселей по стороне и 20 Мп.';
export const imageDataUrl = bytes => bytes ? `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}` : null;

async function readRaster(filename) {
  const file = await open(filename, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit || stat.size < 8) return null;
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    return length === stat.size ? buffer.subarray(0, length) : null;
  } finally {
    await file.close();
  }
}

function jpegAt(image, maxSide, quality) {
  const { width, height } = image.getSize();
  const resize = width >= height ? { width: maxSide } : { height: maxSide };
  return (Math.max(width, height) > maxSide ? image.resize({ ...resize, quality: 'best' }) : image).toJPEG(quality);
}

export function coverPreview(bytes) {
  return { url: imageDataUrl(bytes.image), size: nativeImage.createFromBuffer(bytes.image).getSize() };
}

export function cropCover(bytes, placement) {
  if (placement == null) return bytes;
  const source = nativeImage.createFromBuffer(bytes.image);
  const size = source.getSize();
  const frame = cropRect(size, placement);
  if (frame.width === size.width && frame.height === size.height) return bytes;
  const image = source.crop(frame);
  if (image.isEmpty()) throw new Error('Не удалось кадрировать изображение.');
  return { image: image.toJPEG(88), thumbnail: jpegAt(image, 480, 80) };
}

// Only the main process can supply bytes. A discarded draft cannot replace a later file choice.
const drafts = new WeakMap();
export function stageArtwork(window, bytes) {
  const token = crypto.randomUUID();
  drafts.set(window, { token, bytes });
  return { token, url: imageDataUrl(bytes.image) };
}
export function clearArtwork(window) { drafts.delete(window); }

export async function pickCover(window, title = 'Выберите обложку карточки', artToken) {
  if (artToken !== undefined) {
    const draft = drafts.get(window);
    if (!draft || draft.token !== artToken) throw new Error('Черновик больше недоступен.');
    drafts.delete(window);
    return draft.bytes;
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title,
    properties: ['openFile'],
    filters: [{ name: 'JPEG и PNG', extensions: ['jpg', 'jpeg', 'png'] }]
  });
  if (canceled) return null;
  try {
    const filename = filePaths[0];
    const extension = extname(filename).toLowerCase();
    if (!['.jpg', '.jpeg', '.png'].includes(extension)) throw new Error();
    const bytes = await readRaster(filename);
    if (!bytes || !safeDimensions(rasterSize(bytes, extension))) throw new Error();
    const image = nativeImage.createFromBuffer(bytes);
    if (image.isEmpty() || !safeDimensions(image.getSize())) throw new Error();
    const result = { image: jpegAt(image, 1440, 88), thumbnail: jpegAt(image, 480, 80) };
    if (!result.image.length || !result.thumbnail.length) throw new Error();
    return result;
  } catch {
    throw new Error(coverError);
  }
}

export function createCoverHandler(window, database, getState) {
  let pending;
  return async ({ type, level, id, previewId, thumbnail, artToken } = {}) => {
    if (type === 'discard') {
      if (pending?.previewId === previewId) pending = undefined;
      return;
    }
    if (!resolveCard(getState(), level, id)) throw new Error('Карточка больше не доступна.');
    if (type === 'read') return imageDataUrl(database.readCover(level, id, thumbnail === true));
    if (type === 'pick') {
      const token = { level, id, previewId: crypto.randomUUID() };
      pending = token;
      const image = await pickCover(window, undefined, artToken);
      if (pending !== token) return null;
      if (!image) {
        pending = undefined;
        return null;
      }
      pending.bytes = image;
      return { previewId: token.previewId, url: imageDataUrl(image.image) };
    }
    if (type === 'save') {
      if (!pending?.bytes || pending.previewId !== previewId || pending.level !== level || pending.id !== id) {
        throw new Error('Обложка не прошла предпросмотр для этой карточки.');
      }
      database.saveCover(level, id, pending.bytes);
      pending = undefined;
      return;
    }
    if (type === 'remove') {
      database.clearCover(level, id);
      if (pending?.level === level && pending.id === id) pending = undefined;
      return;
    }
    throw new Error('Неизвестное действие с обложкой.');
  };
}
