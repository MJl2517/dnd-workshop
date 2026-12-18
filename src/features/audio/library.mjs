import { rm } from 'node:fs/promises';
import { addTrack, emptyLibrary, updateLibrary, videoUrl, youtubeId, isVideoId } from './model.mjs';
import { collectLocalTrack, mediaHandler, placeLocalTrack, removeLocalTrack } from './local-media.mjs';
import { youtubeView } from './youtube-view.mjs';
import { pickCover } from '../context-cards/local-cover.mjs';

async function getBytes(url, limit, mime) {
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(6000),
    headers: { Accept: mime } });
  if (!response.ok || !response.headers.get('content-type')?.startsWith(mime) ||
      Number(response.headers.get('content-length')) > limit || !response.body) {
    await response.body?.cancel();
    throw new Error('YouTube не вернул запрошенные данные.');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new Error('Ответ YouTube слишком большой.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function metadata(id) {
  if (!isVideoId(id)) throw new Error('Проверьте ссылку YouTube.');
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('url', videoUrl(id));
  url.searchParams.set('format', 'json');
  let info;
  try {
    info = JSON.parse((await getBytes(url, 48_000, 'application/json')).toString('utf8'));
    if (info.provider_name !== 'YouTube' || typeof info.title !== 'string') throw new Error();
  } catch {
    throw new Error('Сведения YouTube недоступны. Укажите название вручную.');
  }
  let thumbnail = null;
  const source = `https://i.ytimg.com/vi/${id}/`;
  if (typeof info.thumbnail_url === 'string' && info.thumbnail_url.startsWith(source) &&
      /^[a-z0-9_-]+\.jpg$/i.test(info.thumbnail_url.slice(source.length))) {
    try {
      const bytes = await getBytes(info.thumbnail_url, 500_000, 'image/jpeg');
      if (bytes[0] === 255 && bytes[1] === 216) thumbnail = bytes;
    } catch {}
  }
  return { title: info.title.trim().slice(0, 130), thumbnail, key: id };
}

// Public metadata is a cache. Locally chosen art is stored independently.
const cutoff = () => Date.now() - 29 * 24 * 60 * 60 * 1000;
const unavailable = () => new Response(null, { status: 404 });
const jpegUrl = bytes => `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;

export function audioLibrary(window, database, root, openExternal) {
  let library = database.readAudio() ?? emptyLibrary();
  let importing = false;
  let preview;
  database.expireYoutubeThumbnails(cutoff());
  const expiry = setInterval(() => database.expireYoutubeThumbnails(cutoff()), 60 * 60 * 1000);
  window.once('closed', () => clearInterval(expiry));
  const thumbnailRequests = new Map();
  const video = youtubeView(window);
  const getLibrary = () => library;
  const covers = Object.fromEntries(database.audioCovers().map(item => [item.id, jpegUrl(item.image)]));

  function snapshot() {
    const thumbnailUrls = Object.fromEntries(database.youtubeThumbnails(cutoff()).map(({ id, fetchedAt }) =>
      [id, `workshop-audio://cover/${id}?v=${fetchedAt}`]));
    return { ...library, covers, thumbnailUrls };
  }

  function persist(next) {
    database.saveAudio(next);
    library = next;
    return snapshot();
  }

  async function importLocal() {
    if (importing) return null;
    importing = true;
    let file;
    let placed;
    try {
      file = await collectLocalTrack(window, root);
      if (!file) return null;
      const next = structuredClone(library);
      const track = addTrack(next, 'local', file.key, { title: file.title, tags: [] }, file.format);
      await placeLocalTrack(root, track, file.temporary);
      placed = track;
      // Rebase the import on the latest library in case a setting changed during the copy.
      if (library.tracks.some(item => item.kind === 'local' && item.key === track.key)) throw new Error('Этот трек уже есть в библиотеке.');
      return persist({ ...library, tracks: [...library.tracks, track] });
    } catch (error) {
      await removeLocalTrack(root, placed).catch(() => {});
      if (file) await rm(file.temporary, { force: true }).catch(() => {});
      throw new Error(error.message === 'Этот трек уже есть в библиотеке.' ? error.message :
        file ? 'Не удалось сохранить копию аудиофайла.' : error.message);
    } finally {
      importing = false;
    }
  }

  async function handle(action = {}) {
    const { type, id, token, volume, start, playing, command, value } = action;
    if (type === 'library') return snapshot();
    if (type === 'import-local') return importLocal();
    if (type === 'metadata') {
      const result = await metadata(youtubeId(action.url));
      preview = result.thumbnail ? { key: result.key, bytes: result.thumbnail, at: Date.now() } : undefined;
      return { ...result, thumbnail: result.thumbnail && jpegUrl(result.thumbnail) };
    }
    if (type === 'layout') return video.layout(action.bounds);
    if (type === 'youtube-status') return video.status();
    if (type === 'youtube-control') {
      if (!Number.isSafeInteger(token) || token < 1 ||
          !['play', 'pause', 'stop', 'volume', 'seek'].includes(command) ||
          (command === 'volume' && (!Number.isInteger(value) || value < 0 || value > 100)) ||
          (command === 'seek' && (!Number.isFinite(value) || value < 0 || value > 86_400))) {
        throw new Error('Недопустимая команда плеера.');
      }
      return video.command(command, value, token);
    }
    const track = library.tracks.find(item => item.id === id);
    if (type === 'youtube-load' || type === 'open-youtube') {
      if (track?.kind !== 'youtube') throw new Error('Выберите трек YouTube.');
      if (type === 'open-youtube') return openExternal(videoUrl(track.key));
      if (!Number.isSafeInteger(token) || token < 1 || !Number.isInteger(volume) || volume < 0 || volume > 100 ||
          !Number.isFinite(start) || start < 0 || start > 86_400 || typeof playing !== 'boolean') {
        throw new Error('Недопустимая команда плеера.');
      }
      return video.load(track.key, { volume, start, playing, token });
    }
    if (type === 'refresh-youtube-cover') {
      if (track?.kind !== 'youtube') throw new Error('Выберите трек YouTube.');
      if (thumbnailRequests.has(id)) return thumbnailRequests.get(id);
      const request = (async () => {
        try {
          const { thumbnail } = await metadata(track.key);
          if (!thumbnail) throw new Error();
          if (!library.tracks.some(item => item.id === id)) return null;
          database.saveYoutubeThumbnail(id, thumbnail, Date.now());
          return snapshot();
        } catch {
          throw new Error('Не удалось обновить миниатюру YouTube. Проверьте сеть и доступность видео.');
        } finally { thumbnailRequests.delete(id); }
      })();
      thumbnailRequests.set(id, request);
      return request;
    }
    if (type === 'pick-audio-cover' || type === 'remove-audio-cover') {
      if (!track) throw new Error('Трек уже отсутствует в библиотеке.');
      if (type === 'pick-audio-cover') {
        const cover = await pickCover(window, undefined, action.artToken);
        if (!cover || !library.tracks.some(item => item.id === id)) return null;
        database.saveAudioCover(id, cover.thumbnail);
        covers[id] = jpegUrl(cover.thumbnail);
      } else {
        database.clearAudioCover(id);
        delete covers[id];
      }
      return snapshot();
    }

    const next = structuredClone(library);
    const removed = updateLibrary(next, action);
    persist(next);
    if (type === 'add-youtube' && preview?.key === next.tracks.at(-1).key && Date.now() - preview.at < 10 * 60 * 1000) {
      database.saveYoutubeThumbnail(next.tracks.at(-1).id, preview.bytes, preview.at);
      preview = undefined;
    }
    if (removed) {
      database.clearAudioCover(removed.id);
      database.clearYoutubeThumbnail(removed.id);
      delete covers[removed.id];
      await removeLocalTrack(root, removed).catch(() => {});
    }
    return snapshot();
  }

  const localMedia = mediaHandler(root, getLibrary);
  function media(request) {
    const url = new URL(request.url);
    if (url.hostname !== 'cover') return localMedia(request);
    if (request.method !== 'GET' || url.username || url.password || url.port || !/^\?v=\d+$/.test(url.search)) return unavailable();
    const id = url.pathname.slice(1);
    if (!library.tracks.some(item => item.id === id && item.kind === 'youtube')) return unavailable();
    const bytes = database.readYoutubeThumbnail(id, cutoff());
    return bytes ? new Response(bytes, { headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
    } }) : unavailable();
  }
  return { handle, media };
}
