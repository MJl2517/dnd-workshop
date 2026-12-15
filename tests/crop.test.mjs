import assert from 'node:assert/strict';
import test from 'node:test';
import { cropRect } from '../src/features/media/crop.mjs';

test('crop preserves the original and keeps extreme pans in the selected image', () => {
  const size = { width: 1440, height: 900 };
  assert.deepEqual(cropRect(size, { format: 'original', zoom: 1, x: .5, y: .5 }), { x: 0, y: 0, ...size });
  assert.deepEqual(cropRect(size, { format: 'portrait', zoom: 2, x: 1, y: 0 }), { x: 1080, y: 0, width: 360, height: 450 });
  assert.deepEqual(cropRect(size, { format: 'square', zoom: 3, x: 0, y: 1 }), { x: 0, y: 600, width: 300, height: 300 });
  assert.throws(() => cropRect(size, { format: 'unknown', zoom: 1, x: 0, y: 0 }), /кадрирования/);
  assert.throws(() => cropRect(size, { format: 'wide', zoom: 4, x: 0, y: 0 }), /кадрирования/);
  assert.throws(() => cropRect(size, { format: 'wide', zoom: 1, x: Number.NaN, y: 0 }), /кадрирования/);
});
