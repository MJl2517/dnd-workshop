import { rasterSize, safeDimensions } from '../context-cards/raster.mjs';

const origin = 'https://new.ttg.club';
const route = /^\/s3\/(bestiary|character-sheet)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:webp|png|jpe?g)$/i;
const limit = 512 * 1024;
const types = { 'image/webp': '.webp', 'image/png': '.png', 'image/jpeg': '.jpeg' };

export function ttgImageUrl(value, section = 'bestiary') {
  if (typeof value !== 'string' || value.length > 350) return null;
  const path = value.startsWith(origin + '/') ? value.slice(origin.length) : value;
  return route.exec(path)?.[1] === section ? origin + path : null;
}

export function combatPortraitUrl(raw) {
  if (!raw) return null;
  const bytes = Buffer.from(raw);
  const kind = bytes.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : bytes[0] === 137 ? 'png' : 'jpeg';
  return `data:image/${kind};base64,${bytes.toString('base64')}`;
}

export async function fetchTtgPortrait(url, signal, request = fetch, section = 'bestiary') {
  if (!url || url !== ttgImageUrl(url, section)) return null;
  const response = await request(url, { signal, redirect: 'error', credentials: 'omit',
    headers: { Accept: 'image/webp,image/png,image/jpeg' } });
  const control = response.headers.get('cache-control') ?? '';
  const extension = types[response.headers.get('content-type')?.split(';')[0]];
  if (!response.ok || !response.body || !extension || Number(response.headers.get('content-length')) > limit ||
      !/(?:^|,)\s*public\b/i.test(control) || /\b(?:private|no-store)\b/i.test(control)) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, size);
  return safeDimensions(rasterSize(bytes, extension)) ? bytes : null;
}

export async function readTtgAvatar(value, shared) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('data:')) {
    const max = 1024 * 1024;
    if (value.length > 4 * Math.ceil(max / 3) + 60) return null;
    const source = /^data:(image\/(?:webp|png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!source || source[2].length % 4) return null;
    const bytes = Buffer.from(source[2], 'base64');
    return bytes.length <= max && safeDimensions(rasterSize(bytes, types[source[1]])) ? bytes : null;
  }
  const url = shared && ttgImageUrl(value, 'character-sheet');
  if (!url) return null;
  return fetchTtgPortrait(url, AbortSignal.timeout(4200), fetch, 'character-sheet').catch(() => null);
}
