import { dialog } from 'electron';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const limit = 100 * 1024 * 1024;
const formats = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg' };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const audioError = 'Выберите читаемый MP3, WAV или OGG размером до 100 МБ.';

export function isAudioHeader(format, header) {
  const signature = (a, b) => header.toString('ascii', a, b);
  if (format === 'wav') return signature(0, 4) === 'RIFF' && signature(8, 12) === 'WAVE';
  if (format === 'ogg') return signature(0, 4) === 'OggS';
  if (format === 'mp3') {
    return signature(0, 3) === 'ID3' ||
      (header[0] === 0xff && (header[1] & 0xe0) === 0xe0 && (header[1] & 0x06) !== 0 && (header[2] & 0xf0) !== 0xf0);
  }
  return false;
}

export async function collectLocalTrack(window, root) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Выберите аудиофайл',
    properties: ['openFile'],
    filters: [{ name: 'MP3, WAV и OGG', extensions: Object.keys(formats) }]
  });
  if (canceled) return null;
  const directory = path.join(root, 'audio');
  const temporary = path.join(directory, `import-${crypto.randomUUID()}.tmp`);
  let file;
  try {
    const input = filePaths[0];
    const extension = path.extname(input);
    const format = extension.slice(1).toLowerCase();
    if (!Object.hasOwn(formats, format)) throw new Error();
    file = await open(input, 'r');
    const info = await file.stat();
    if (!info.isFile() || info.size < 12 || info.size > limit) throw new Error();
    const header = Buffer.alloc(12);
    if ((await file.read(header, 0, header.length, 0)).bytesRead !== header.length || !isAudioHeader(format, header)) throw new Error();
    await mkdir(directory, { recursive: true });
    const digest = createHash('sha256');
    let bytes = 0;
    const hashStream = new Transform({
      transform(chunk, _encoding, done) {
        bytes += chunk.length;
        if (bytes > limit) return done(new Error(audioError));
        digest.update(chunk);
        done(null, chunk);
      }
    });
    await pipeline(file.createReadStream({ start: 0, autoClose: false }), hashStream, createWriteStream(temporary, { flags: 'wx' }));
    if (bytes !== info.size) throw new Error();
    return { temporary, format, key: digest.digest('hex'), title: path.basename(input, extension).trim().slice(0, 130) || 'Локальный трек' };
  } catch {
    await rm(temporary, { force: true }).catch(() => {});
    throw new Error(audioError);
  } finally {
    await file?.close().catch(() => {});
  }
}

function trackPath(root, track) {
  if (track?.kind !== 'local' || !uuid.test(track.id) || !Object.hasOwn(formats, track.format)) return null;
  return path.join(root, 'audio', `${track.id}.${track.format}`);
}

export const placeLocalTrack = (root, track, temporary) => rename(temporary, trackPath(root, track));

export function removeLocalTrack(root, track) {
  const file = trackPath(root, track);
  return file ? rm(file, { force: true }) : Promise.resolve();
}

export function byteRange(header, size) {
  if (header === null) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return null;
  const start = first ?? Math.max(0, size - last);
  const end = first === null || last === null ? size - 1 : Math.min(size - 1, last);
  return start <= end ? { start, end, partial: true } : null;
}

export function mediaHandler(root, getLibrary) {
  return async request => {
    const url = new URL(request.url);
    const id = url.pathname.slice(1);
    if (!['GET', 'HEAD'].includes(request.method) || url.hostname !== 'track' || url.port || url.search ||
        url.username || url.password || !uuid.test(id)) return new Response(null, { status: 404 });
    const track = getLibrary().tracks.find(item => item.id === id);
    const filename = trackPath(root, track);
    if (!filename) return new Response(null, { status: 404 });
    const info = await stat(filename).catch(() => null);
    if (!info?.isFile() || info.size === 0) return new Response(null, { status: 404 });
    const range = byteRange(request.headers.get('range'), info.size);
    const headers = { 'Content-Type': formats[track.format], 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
    if (!range) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${info.size}` } });
    const { start, end, partial } = range;
    headers['Content-Length'] = String(end - start + 1);
    if (partial) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(filename, { start, end, signal: request.signal }));
    return new Response(body, { status: partial ? 206 : 200, headers });
  };
}
