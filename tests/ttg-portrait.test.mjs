import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combatPortraitUrl, fetchTtgPortrait, readTtgAvatar, ttgImageUrl } from '../src/features/media/ttg-portrait.mjs';

test('TTG portraits accept only cacheable bounded rasters from the official bestiary path', async () => {
  const valid = 'https://new.ttg.club/s3/bestiary/magistrus/small.webp';
  for (const path of ['https://other.invalid/s3/bestiary/x.webp', '/s3/bestiary/../x.webp',
    '/s3/bestiary/a%2fx.webp', '/s3/bestiary/x.webp?q=1', '/s3/spells/x.webp', '/s3/bestiary/x.svg']) {
    assert.equal(ttgImageUrl(path), null);
  }
  assert.equal(ttgImageUrl('/s3/bestiary/magistrus/small.webp'), valid);
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF', 0); bytes.write('WEBPVP8X', 8);
  const request = (headers) => (url, options) => {
    assert.equal(url, valid);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    return new Response(bytes, { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=60', ...headers } });
  };
  const raster = await fetchTtgPortrait(valid, undefined, request());
  assert.equal(combatPortraitUrl(raster).slice(0, 23), 'data:image/webp;base64,');
  assert.equal(await fetchTtgPortrait(valid, undefined, request({ 'cache-control': 'public, no-store' })), null);
  assert.equal(await fetchTtgPortrait(valid, undefined, request({ 'content-length': '600000' })), null);
  bytes.writeUIntLE(16_383, 24, 3);
  assert.equal(await fetchTtgPortrait(valid, undefined, request()), null);
});

test('Embedded TTG exports accept only bounded rasters and shared-sheet paths stay scoped', async () => {
  const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1]);
  const url = 'data:image/png;base64,' + png.toString('base64');
  assert.deepEqual(await readTtgAvatar(url, false), png);
  assert.equal(await readTtgAvatar(url.replace('image/png','image/svg+xml'), false), null);
  assert.equal(await readTtgAvatar('https://new.ttg.club/s3/character-sheet/demo.png', false), null);
  assert.equal(ttgImageUrl('/s3/character-sheet/demo.png'), null);
  assert.equal(ttgImageUrl('/s3/character-sheet/demo.png', 'character-sheet'), 'https://new.ttg.club/s3/character-sheet/demo.png');
  assert.equal(ttgImageUrl('/s3/bestiary/demo.png', 'character-sheet'), null);
});
