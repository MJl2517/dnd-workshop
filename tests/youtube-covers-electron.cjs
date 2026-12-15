const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const previous = process.env.WORKSHOP_REFERENCE;
const data = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-youtube-covers-'));
const fixture = path.join(root, 'src', 'renderer', 'assets', 'play.png');
const videoId = 'M7lc1UVf-VE';
const url = 'https://www.youtube.com/watch?v=' + videoId;
const live = process.env.WORKSHOP_TEST_LIVE_COVER === '1';
let app;
let page;
const button = name => page.getByRole('button', { name, exact: true });
const node = selector => page.locator(selector);
const audio = command => page.evaluate(action => window.workshop.audio(action), command);
const snapshot = () => audio({ type: 'library' });

async function open(project) {
  app = await _electron.launch({ executablePath: path.join(project, '.runtime', 'electron.exe'),
    args: [project, '--workshop-data=' + data, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setFocusable(false);
    window.setContentSize(1366, 768);
  });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function close() {
  const active = app;
  app = undefined;
  await active?.close();
}

async function fixtures(status) {
  await app.evaluate(({ nativeImage }, { fixture, status, videoId }) => {
    const bytes = nativeImage.createFromPath(fixture).resize({ width: 420 }).toJPEG(75);
    globalThis.fetch = async (target, options) => {
      const request = new URL(target);
      if (options?.credentials !== 'omit' || options?.redirect !== 'error') throw Error('Unexpected request options');
      if (request.origin === 'https://www.youtube.com' && request.pathname === '/oembed' &&
          request.searchParams.get('url') === 'https://www.youtube.com/watch?v=' + videoId) {
        if (status !== 200) return new Response(null, { status });
        return Response.json({ provider_name: 'YouTube', title: 'Remote title',
          thumbnail_url: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg' });
      }
      if (request.href === 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg') {
        return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } });
      }
      throw Error('Unexpected request');
    };
  }, { fixture, status, videoId });
}

async function expectCover(tile, manual) {
  const image = tile.locator('img.audio-thumb');
  await expect(image).toHaveAttribute('src', manual ? /^data:image\/jpeg;base64,/ : /^workshop-audio:\/\/cover\//);
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
}

async function run() {
  await open(previous && !live ? previous : root);
  await audio({ type: 'add-youtube', url, title: 'Название мастера', tags: 'Атмосфера' });
  const { tracks } = await snapshot();
  const [track] = tracks;
  await audio({ type: 'save-playlist', id: null, name: 'Пробный', tracks: [track.id] });
  await close();

  await open(root);
  if (!live) await fixtures(200);
  await button('Аудио').click();
  const tile = () => node('.audio-track').filter({ hasText: 'Название мастера' });
  await expect(tile().locator('.audio-thumb-empty')).toBeVisible();
  await tile().getByRole('button', { name: 'Изменить', exact: true }).click();
  const refresh = () => button('Обновить обложку YouTube');
  await refresh().click();
  await expect(node('#audio-cover-status')).toHaveText('Обложка обновлена.');
  await expectCover(node('#audio-tracks'), false);
  await expect(node('#audio-track-title')).toHaveValue('Название мастера');
  await expect(node('#entry-form')).toContainText('Атмосфера');
  await button('Отмена').click();
  const firstUrl = await tile().locator('img').getAttribute('src');
  await close();

  await open(root);
  await button('Аудио').click();
  await expectCover(tile(), false);
  assert.equal(await tile().locator('img').getAttribute('src'), firstUrl);
  if (live) { console.log('Live YouTube oEmbed and JPEG, actual loaded pixels and preserved thumbnail after restart.', data); return; }
  await fixtures(429);
  await tile().getByRole('button', { name: 'Изменить', exact: true }).click();
  await refresh().click();
  await expect(node('#entry-dialog .inline-error')).toContainText('Не удалось обновить миниатюру');
  assert.equal(await tile().locator('img').getAttribute('src'), firstUrl);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, fixture);
  await button('Своя обложка…').click();
  await expect(node('#audio-meta-preview img')).toHaveAttribute('src', /^data:image\/jpeg/);
  const manual = (await snapshot()).covers[track.id];
  assert(manual);
  await fixtures(200);
  await refresh().click();
  await expect(node('#audio-cover-status')).toContainText('используется своя обложка');
  assert.equal((await snapshot()).covers[track.id], manual);
  const after = await snapshot();
  assert.deepEqual(after.tracks, tracks);
  assert.deepEqual(after.playlists[0].tracks, [track.id]);
  await button('Отмена').click();
  await expectCover(tile(), true);
  await close();

  const db = new DatabaseSync(path.join(data, 'workshop.sqlite'));
  db.prepare('UPDATE audio_youtube_thumbnails SET fetched_at = 1').run();
  db.close();
  await open(root);
  await button('Аудио').click();
  await expectCover(tile(), true);
  const restarted = await snapshot();
  assert.equal(restarted.covers[track.id], manual);
  assert.equal(restarted.thumbnailUrls[track.id], undefined);
  await tile().getByRole('button', { name: 'Изменить', exact: true }).click();
  await button('Убрать обложку').click();
  await button('Отмена').click();
  await expect(tile().locator('.audio-thumb-empty')).toBeVisible();
  console.log('YouTube covers Electron: old placeholder, refresh, persisted pixels, 429 retention, manual priority, unchanged tags/title/playlist, expiry and restart.', data);
}

run().catch(error => { console.error(error, data); process.exitCode = 1; }).finally(close);
