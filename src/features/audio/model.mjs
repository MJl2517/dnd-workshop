import { nonemptyText } from '../../state/validation.mjs';
import { knownTags, readTags } from '../../state/tags.mjs';

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const youtubeHosts = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com']);
export const isVideoId = id => typeof id === 'string' && videoIdPattern.test(id);
export const videoUrl = id => `https://www.youtube.com/watch?v=${id}`;
export const emptyLibrary = () => ({ tracks: [], playlists: [], volume: 70, repeat: 'off' });
export const repeatModes = ['off', 'track', 'list'];
export const maxPlaylistTracks = 500;

export function youtubeId(value) {
  const input = typeof value === 'string' ? value.trim() : '';
  let url;
  try { if (input.length <= 2048) url = new URL(input); } catch {}
  let id;
  if (url?.protocol === 'https:' && !url.username && !url.password && !url.port) {
    if (url.hostname === 'youtu.be') id = url.pathname.match(/^\/([^/]+)\/?$/)?.[1];
    if (youtubeHosts.has(url.hostname)) {
      if (url.pathname === '/watch' && url.searchParams.getAll('v').length === 1) id = url.searchParams.get('v');
      else id = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/)?.[1];
    }
  }
  if (!isVideoId(id)) throw new Error('Вставьте HTTPS-ссылку на отдельное видео YouTube.');
  return id;
}

function trackDetails(action, catalog, fallback = '') {
  const title = nonemptyText(action.title ?? '', 130) || fallback;
  if (!title) throw new Error('Укажите название трека.');
  return { title, tags: readTags(action.tags, catalog) };
}

export function addTrack(library, kind, key, details, format) {
  if (library.tracks.some(track => track.kind === kind && track.key === key)) {
    throw new Error('Этот трек уже есть в библиотеке.');
  }
  const track = { id: crypto.randomUUID(), kind, key, ...details };
  if (kind === 'local') track.format = format;
  library.tracks.push(track);
  return track;
}

export function updateLibrary(library, action) {
  const { type, id } = action;
  if (type === 'add-youtube') {
    const key = youtubeId(action.url);
    addTrack(library, 'youtube', key, trackDetails(action, knownTags(library.tracks), `YouTube · ${key}`));
    return;
  }
  if (type === 'edit-track' || type === 'remove-track') {
    const index = library.tracks.findIndex(track => track.id === id);
    if (index < 0) throw new Error('Трек уже отсутствует в библиотеке.');
    if (type === 'edit-track') Object.assign(library.tracks[index], trackDetails(action, knownTags(library.tracks)));
    else {
      const [removed] = library.tracks.splice(index, 1);
      for (const playlist of library.playlists) playlist.tracks = playlist.tracks.filter(trackId => trackId !== id);
      return removed;
    }
    return;
  }
  if (type === 'save-playlist' || type === 'remove-playlist') {
    const index = library.playlists.findIndex(playlist => playlist.id === id);
    if (id !== null && index < 0) throw new Error('Плейлист уже отсутствует.');
    if (type === 'remove-playlist') {
      if (index < 0) throw new Error('Выберите плейлист.');
      library.playlists.splice(index, 1);
      return;
    }
    const name = nonemptyText(action.name, 90, true);
    const tracks = action.tracks;
    if (library.playlists.some(playlist => playlist.id !== id && playlist.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('Плейлист с таким названием уже есть.');
    }
    const known = new Set(library.tracks.map(track => track.id));
    if (!Array.isArray(tracks) || tracks.length > maxPlaylistTracks || new Set(tracks).size !== tracks.length || !tracks.every(track => known.has(track))) {
      throw new Error('Проверьте состав плейлиста.');
    }
    const playlist = { id: id ?? crypto.randomUUID(), name, tracks };
    if (index < 0) library.playlists.push(playlist);
    else library.playlists[index] = playlist;
    return;
  }
  if (type === 'volume' && Number.isInteger(action.volume) && action.volume >= 0 && action.volume <= 100) {
    library.volume = action.volume;
    return;
  }
  if (type === 'repeat' && repeatModes.includes(action.repeat)) {
    library.repeat = action.repeat;
    return;
  }
  throw new Error('Недопустимое действие аудиотеки.');
}

export function stepQueue(index, length, direction, repeat, ended = false) {
  if (index < 0 || index >= length) return null;
  if (ended && repeat === 'track') return index;
  const target = index + direction;
  if (target >= 0 && target < length) return target;
  if (repeat === 'list') return (target + length) % length;
  return null;
}
