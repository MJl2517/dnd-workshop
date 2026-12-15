import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyLibrary, stepQueue, updateLibrary, youtubeId } from '../src/features/audio/model.mjs';
import { catalogPage } from '../src/features/audio/catalog.mjs';

const id = 'M7lc1UVf-VE';
test('YouTube links normalize supported URLs without accepting arbitrary hosts or playlists', () => {
  for (const url of [`https://www.youtube.com/watch?v=${id}&t=20`, `https://youtu.be/${id}`, `https://youtube.com/shorts/${id}`]) {
    assert.equal(youtubeId(url), id);
  }
  for (const url of [`https://youtu.be.example/${id}`, `https://example.com@youtu.be/${id}`, 'https://www.youtube.com/playlist?list=x', `http://youtu.be/${id}`, `https://www.youtube.com/watch?v=${id}&v=aaaaaaaaaaa`]) {
    assert.throws(() => youtubeId(url), /отдельное видео/);
  }
});

test('library rejects duplicates and keeps playlist order while deleting a missing track reference', () => {
  const library = emptyLibrary();
  const add = key => updateLibrary(library, { type: 'add-youtube', url: `https://youtu.be/${key}`, title: 'Трек', tags: 'ночь, Ночь, сцена' });
  add(id);
  assert.throws(() => add(id), /уже есть/);
  add('123456789ab');
  add('123456789bc');
  const [a, b, c] = library.tracks.map(item => item.id);
  assert.equal(library.tracks[0].tags.length, 2);
  updateLibrary(library, { type: 'save-playlist', id: null, name: 'Фон', tracks: [c, a, b] });
  assert.throws(() => updateLibrary(library, { type: 'save-playlist', id: null, name: 'Повтор', tracks: [a, a] }));
  updateLibrary(library, { type: 'remove-track', id: a });
  assert.deepEqual(library.playlists[0].tracks, [c, b]);
});

test('queue follows its order, repeats only on end for one track, and wraps a repeated list', () => {
  assert.equal(stepQueue(0, 3, 1, 'off', true), 1);
  assert.equal(stepQueue(2, 3, 1, 'off', true), null);
  assert.equal(stepQueue(1, 3, 1, 'track', true), 1);
  assert.equal(stepQueue(1, 3, 1, 'track', false), 2);
  assert.equal(stepQueue(2, 3, 1, 'list', true), 0);
  assert.equal(stepQueue(0, 3, -1, 'list'), 2);
});

test('tags retain their first spelling and catalog filters search mixed scripts and exact tag chips', () => {
  const library = emptyLibrary();
  updateLibrary(library, { type: 'add-youtube', url: `https://youtu.be/${id}`, title: 'Архив Mistral', tags: 'Синий  зал' });
  updateLibrary(library, { type: 'add-youtube', url: 'https://youtu.be/123456789ab', title: 'Другой', tags: ' синий зал,СИНИЙ   ЗАЛ' });
  assert.deepEqual(library.tracks.map(track => track.tags), [['Синий зал'], ['Синий зал']]);
  assert.equal(catalogPage(library.tracks, 'АРХИВ MISTRAL', ['синий зал'], 99).tracks[0].title, 'Архив Mistral');
  assert.equal(catalogPage(library.tracks, '', ['синий'], 0).count, 0);
});
