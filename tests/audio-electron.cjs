const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const data = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-audio-'));
const local = ['Первая запись', 'Вторая запись', 'Третья запись'];
let app;
let page;

function wave(frequency) {
  const rate = 8000;
  const length = rate * 5 * 2;
  const buffer = Buffer.alloc(44 + length);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + length, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(length, 40);
  for (let i = 0; i < length / 2; i++) buffer.writeInt16LE(Math.round(180 * Math.sin(i * 2 * Math.PI * frequency / rate)), 44 + i * 2);
  return buffer;
}

async function open(project) {
  app = await _electron.launch({
    executablePath: path.join(project, '.runtime', 'electron.exe'),
    args: [project, `--workshop-data=${data}`, '--force-device-scale-factor=1']
  });
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setContentSize(1366, 768);
    window.webContents.audioMuted = true;
    window.setFocusable(false);
    window.blur();
  });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function close() {
  if (!app) return;
  const closing = app;
  app = undefined;
  await closing.close();
}

const button = name => page.getByRole('button', { name, exact: true });
const node = selector => page.locator(selector);
const audio = action => page.evaluate(action => window.workshop.audio(action), action);
const track = title => node('.audio-track').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const clock = () => node('#audio-local').evaluate(element => ({
  seconds: element.currentTime, duration: element.duration, paused: element.paused, volume: element.volume, src: element.currentSrc
}));
const active = title => expect(node('#audio-current')).toHaveText(title);
const pick = file => app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
}, file);

async function range(id, value) {
  await node(id).evaluate((element, value) => {
    element.value = String(value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function setRepeat(mode) {
  const control = node('#audio-repeat');
  for (let count = 0; count < 3; count++) {
    if ((await audio({ type: 'library' })).repeat === mode) return;
    await control.click();
  }
  assert.equal((await audio({ type: 'library' })).repeat, mode);
}

async function fakeYouTube() {
  const upstream = `
    window.YT = {Player: class {
      constructor(_slot, settings) {
        this.settings = settings;
        this.volume = 100;
        this.position = 0;
        setTimeout(() => settings.events.onReady({target:this}), 30);
      }
      getCurrentTime() { return this.position + (this.started ? (Date.now() - this.started) / 1000 : 0); }
      getDuration() { return 240; }
      getVolume() { return this.volume; }
      setVolume(value) { this.volume = value; }
      playVideo() { this.started ||= Date.now(); this.settings.events.onStateChange({target:this,data:1}); }
      pauseVideo() { this.position = this.getCurrentTime(); this.started = null; this.settings.events.onStateChange({target:this,data:2}); }
      seekTo(value) { this.position = value; if (this.started) this.started = Date.now(); }
      destroy() { this.started = null; }
    }};
    window.onYouTubeIframeAPIReady();
  `;
  await app.evaluate(({ session }, upstream) => {
    const from = session.fromPartition.bind(session);
    session.fromPartition = (name, ...args) => {
      const selected = from(name, ...args);
      if (name.startsWith('youtube-audio-')) {
        selected.protocol.handle('https', request => request.url === 'https://www.youtube.com/iframe_api'
          ? new Response(upstream, { headers: { 'Content-Type': 'text/javascript' } })
          : new Response(null, { status: 404 }));
      }
      return selected;
    };
  }, upstream);
}

async function importFile(filename, name) {
  await pick(filename);
  await button('Импортировать аудиофайл…').click();
  await expect(track(name)).toBeVisible();
}

async function exerciseLargeCatalog() {
  const filename = path.join(data, 'workshop.sqlite');
  const db = new DatabaseSync(filename);
  const current = JSON.parse(db.prepare('SELECT value FROM audio_library WHERE id=1').get().value);
  const last = 'Архив Север Mistral';
  const extra = Array.from({ length: 1088 }, (_, index) => ({
    id: crypto.randomUUID(), kind: 'youtube', key: `T${String(index).padStart(10, '0')}`,
    title: index === 1087 ? last : `Фон ${String(index).padStart(4, '0')}`,
    tags: ['Фон', index === 1087 ? 'Сумеречный Зал' : `Эпизод ${index}`]
  }));
  current.tracks.push(...extra);
  const names = ['Врата цитадели','Дом у озера','Бал в замке','Лесные тропы','Тени порта','Глубины','На привале','Таверна','Туман','Руины','Море','Летопись','Засада'];
  current.playlists.push(...names.map((name,i)=>({id:crypto.randomUUID(),name,
    tracks:current.tracks.slice(i,i+(i===12?65:3+i)).map(t=>t.id)})));
  console.log('Demo:',data);
  db.prepare('UPDATE audio_library SET value=? WHERE id=1').run(JSON.stringify(current));
  db.close();
  await open(root);
  await button('Аудио').click();
  await expect(node('.audio-track')).toHaveCount(24);
  await page.screenshot({path:path.join(data,'music.png'),animations:'disabled'});
  await node('[data-source="local"]').click();
  await expect(node('.audio-track')).toHaveCount(3);
  await node('.sound-tags button').first().click();
  await expect(node('.audio-track')).toHaveCount(2);
  await node('#audio-reset').click();
  await node('#audio-sort').click();
  await expect(node('#audio-sort')).toHaveAttribute('aria-pressed','true');
  await node('#audio-filter').fill('NO_MATCH_731');
  await expect(node('#audio-tracks')).toContainText('Совпадений нет');
  await node('#audio-reset').click();
  await node('#lists-tab').click();
  await expect(node('.audio-playlist')).toHaveCount(12);
  await node('#audio-filter').fill('ночь');
  await expect(node('.audio-playlist')).toHaveCount(3);
  await node('#audio-filter').clear();
  await page.screenshot({path:path.join(data,'lists.png'),animations:'disabled'});
  await node('#audio-bottom-pager [data-page="1"]').first().click();
  await expect(node('.audio-playlist')).toHaveCount(2);
  assert(await page.evaluate(()=>document.scrollingElement.scrollTop===0));
  await button('Открыть плейлист Засада').click();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1.25));
  await page.waitForTimeout(200);
  assert(await page.evaluate(()=>document.querySelector('#audio-library').scrollWidth<=document.querySelector('#audio-library').clientWidth+1));
  assert(await page.evaluate(()=>document.querySelector('#audio-detail').getBoundingClientRect().right<=innerWidth));
  const shot=await app.evaluate(async ({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  fs.writeFileSync(path.join(data,'detail.png'),Buffer.from(shot,'base64'));
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
  await expect(node('.audio-track')).toHaveCount(24);
  await node('#audio-catalog-pager [data-page="2"]').click();
  await expect(node('.audio-track')).toHaveCount(17);
  await node('#audio-detail [data-list=back]').click();
  await expect(node('.audio-playlist')).toHaveCount(2);
  await node('#music-tab').click();
  await node('#audio-catalog-pager').getByRole('button', { name: 'Дальше' }).click();
  await expect(node('#audio-catalog-pager span')).toContainText('2 /');
  await node('#audio-filter').fill('АРХИВ mistral');
  await expect(node('.audio-track')).toHaveCount(1);
  await expect(track(last)).toBeVisible();
  await button('Создать плейлист').click();
  await node('#audio-playlist-name').fill('Поиск по каталогу');
  await page.getByText('Добавить треки', { exact: true }).click();
  const search = node('#audio-picker-search');
  const options = node('#audio-picker-results').getByRole('checkbox');
  await expect(options).toHaveCount(24);
  await node('#audio-picker-pager').getByRole('button', { name: 'Дальше' }).click();
  await expect(node('#audio-picker-pager span')).toContainText('2 /');
  await search.fill('ФОН 0000');
  const first = page.getByRole('checkbox', { name: 'Фон 0000', exact: true });
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toBeChecked();
  await search.fill('sequoia nonexistent');
  await expect(node('#audio-picker-results')).toContainText('Совпадений нет');
  await search.fill('АРХИВ mistral');
  await expect(options).toHaveCount(1);
  const distant = page.getByRole('checkbox', { name: last, exact: true });
  await distant.check();
  await search.clear();
  const filterTag = node('#audio-picker-tags');
  await filterTag.fill('сУМерЕч');
  await filterTag.press('ArrowDown');
  await filterTag.press('Enter');
  await expect(node('#audio-picker-tags-picker').getByRole('button', { name: 'Убрать тег Сумеречный Зал' })).toBeVisible();
  await expect(options).toHaveCount(1);
  await expect(distant).toBeChecked();
  await button('Добавить выбранные (2)').click();
  await expect(distant).toBeChecked();
  await expect(distant).toBeDisabled();
  await expect(node('#audio-picker-results')).toContainText('В плейлисте');
  await expect(node('#audio-playlist-order li > span')).toHaveText(['Фон 0000', last]);
  await button(`Переместить выше: ${last}`).click();
  await button('Сохранить плейлист').click();
  await close();
  await open(root);
  await button('Аудио').click();
  await node('#lists-tab').click();
  await node('#audio-filter').fill('поиск по каталогу');
  await button('Открыть плейлист Поиск по каталогу').click();
  await expect(node('.audio-track h3')).toHaveText([last, 'Фон 0000']);
  const saved = await audio({ type: 'library' });
  assert.equal(saved.tracks.length, current.tracks.length);
  console.log(`Audio Electron: seeded ${saved.tracks.length} SQLite tracks, rendered 24 per page, found and filtered track #${saved.tracks.length}, saved selection and order after restart.`);
}

async function run() {
  const previous = process.env.WORKSHOP_REFERENCE;
  if (previous) { await open(previous); await close(); }
  await open(root);
  await button('Аудио').click();
  for (const [index, title] of local.entries()) {
    const filename = path.join(data, title + '.wav');
    fs.writeFileSync(filename, wave(240 + index * 80));
    await importFile(filename, title);
    if (index === 0) {
      await button('Импортировать аудиофайл…').click();
      await expect(node('#audio-library-status')).toContainText('уже есть в библиотеке');
    }
    fs.renameSync(filename, filename + '.moved');
  }
  await track(local[0]).getByRole('button', { name: 'Изменить' }).click();
  const titleField = node('#audio-track-title');
  const draftTitle = 'Длинное название трека в редакторе для проверки выравнивания и сохранения формы при выборе обложки';
  await titleField.fill(draftTitle);
  const editorLayout = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const fields = box('.track-editor-fields');
    const title = box('#audio-track-title');
    const label = box('label[for="audio-track-title"]');
    const group = box('#audio-track-tags-picker');
    return {
      columns: box('.track-editor-art').right < fields.left,
      stacked: label.bottom <= title.top && title.bottom < group.top && Math.abs(title.left - label.left) < 1,
      footer: box('[data-audio-edit=remove]').top === box('#entry-form button[type=submit]').top,
      glyph: document.querySelector('[data-audio-edit=remove] svg').getBBox().width > 0
    };
  });
  assert.deepEqual(editorLayout, { columns: true, stacked: true, footer: true, glyph: true });
  const tag = node('#audio-track-tags');
  await tag.fill('ночь');
  await page.getByRole('option', { name: 'Создать тег «ночь»' }).click();
  await tag.fill('лагерь');
  await tag.press('Enter');
  await pick(path.join(root, 'src', 'renderer', 'assets', 'play.png'));
  await button('Своя обложка…').click();
  await expect(track(local[0]).locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await expect(node('#audio-meta-preview img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await expect(titleField).toHaveValue(draftTitle);
  await expect(button('Убрать тег ночь')).toBeVisible();
  await button('Убрать обложку').click();
  await expect(node('#audio-meta-preview img')).toHaveCount(0);
  await expect(titleField).toHaveValue(draftTitle);
  await button('Своя обложка…').click();
  await expect(node('#audio-meta-preview img')).toBeVisible();
  if (process.env.WORKSHOP_KEEP_TEST_FILES) {
    await node('#entry-dialog').screenshot({ path: path.join(data, 'track-edit.png') });
    console.log(`Track editor visual check: ${path.join(data, 'track-edit.png')}`);
  }
  await titleField.fill(local[0]);
  await button('Сохранить трек').click();
  await node('#audio-filter').fill('ночь');
  await expect(node('.audio-track')).toHaveCount(1);
  await node('#audio-filter').clear();
  await track(local[1]).getByRole('button', { name: 'Изменить' }).click();
  await tag.fill('НОЧ');
  await tag.press('ArrowDown');
  await expect(tag).toHaveAttribute('aria-activedescendant', 'audio-track-tags-option-0');
  await tag.press('Enter');
  await tag.fill('  Ночь  ');
  await expect(node('#audio-track-tags-picker .tag-picker-status')).toContainText('Тег уже выбран');
  await tag.press('Enter');
  await tag.fill('ла');
  await page.getByRole('option', { name: 'лагерь', exact: true }).click();
  await button('Убрать тег лагерь').click();
  await button('Сохранить трек').click();
  const tagged = (await audio({ type: 'library' })).tracks.find(item => item.title === local[1]);
  assert.deepEqual(tagged.tags, ['ночь']);
  await track(local[1]).getByRole('button', { name: 'Изменить' }).click();
  await button('Удалить трек…').click();
  await expect(node('#entry-title')).toHaveText('Удалить трек?');
  await button('Отмена').click();
  await expect(track(local[1])).toBeVisible();

  await button('Добавить YouTube').click();
  await node('#audio-youtube-url').fill('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  await node('#audio-track-title').fill('Пример YouTube');
  await button('Добавить трек').click();
  await expect(track('Пример YouTube')).toBeVisible();
  await button('Добавить YouTube').click();
  await node('#audio-youtube-url').fill('https://youtu.be/M7lc1UVf-VE');
  await button('Добавить трек').click();
  await expect(node('#entry-dialog .inline-error')).toContainText('уже есть в библиотеке');
  await button('Отмена').click();

  await button('Создать плейлист').click();
  await node('#audio-playlist-name').fill('Ночная очередь');
  await page.getByText('Добавить треки', { exact: true }).click();
  for (const title of local) await node('#audio-picker-results').getByRole('checkbox', { name: title, exact: true }).check();
  await button('Добавить выбранные (3)').click();
  await button('Переместить выше: Вторая запись').click();
  await button('Сохранить плейлист').click();
  await expect(node('.audio-track h3')).toHaveText(['Вторая запись', 'Первая запись', 'Третья запись']);
  await button('С начала').click();
  await active(local[1]);
  await expect.poll(async () => (await clock()).seconds).toBeGreaterThan(0.1);
  await button('Пауза').click();
  await expect.poll(async () => (await clock()).paused).toBe(true);
  await page.getByText('Управление плеером', { exact: true }).click();
  await range('#audio-position', 2);
  await expect.poll(async () => (await clock()).seconds).toBeCloseTo(2, 1);
  await range('#audio-volume', 32);
  await expect.poll(async () => (await clock()).volume).toBeCloseTo(0.32, 2);
  await button('Играть').click();
  await setRepeat('track');
  await range('#audio-position', 4.7);
  const repeated = (await clock()).src;
  await expect.poll(async () => (await clock()).seconds).toBeLessThan(3);
  assert.equal((await clock()).src, repeated);
  await active(local[1]);
  await setRepeat('off');
  await range('#audio-position', 4.7);
  await active(local[0]);
  await expect.poll(async () => (await clock()).seconds).toBeGreaterThan(0.1);
  await range('#audio-position', 4.7);
  await active(local[2]);
  await setRepeat('list');
  await button('Следующий трек').click();
  await active(local[1]);
  await button('Предыдущий трек').click();
  await active(local[2]);
  await button('Начать с трека Первая запись').click();
  await active(local[0]);
  await button('Мастерская').click();
  await expect(node('#timer-toggle')).toBeVisible();
  await node('#timer-toggle').click();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  await button('Аудио').click();
  await button('Мастерская').click();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  await active(local[0]);
  await expect.poll(async () => (await clock()).seconds).toBeGreaterThan(0.1);
  await button('На игре').click();
  await button('Бой').click();
  if (await button('Начать бой').isVisible()) { await button('Начать бой').click(); await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click(); }
  const before = await node('.turn-card .eyebrow').textContent();
  const layout = await page.evaluate(() => {
    const a = document.querySelector('#app-surface').getBoundingClientRect();
    const b = document.querySelector('#audio-dock').getBoundingClientRect();
    return a.right === innerWidth && b.right <= innerWidth && b.width <= 252 && b.top >= 43;
  });
  assert(layout);
  await button('Аудио').click();
  await button('На игре').click();
  await button('Бой').click();
  await expect(node('.turn-card .eyebrow')).toHaveText(before);

  await button('Аудио').click();
  if (process.env.WORKSHOP_AUDIO_PROBES) {
    for (const ext of ['mp3', 'ogg']) {
      const sample = path.join(data, `Проверка ${ext}.${ext}`);
      fs.copyFileSync(path.join(process.env.WORKSHOP_AUDIO_PROBES, `sample.${ext}`), sample);
      await importFile(sample, `Проверка ${ext}`);
      const row = track(`Проверка ${ext}`);
      await row.getByRole('button', { name: 'Воспроизвести' }).click();
      await expect.poll(async () => (await clock()).seconds).toBeGreaterThan(0.1);
      console.log(`Actual Electron decode: ${ext}`);
    }
  }
  await node('#music-tab').click();
  await fakeYouTube();
  await range('#audio-volume', 0);
  await track('Пример YouTube').getByRole('button', { name: 'Воспроизвести' }).click();
  await expect.poll(async () => (await audio({ type: 'youtube-status' }))?.position ?? 0).toBeGreaterThan(0.2);
  const beforeBestiary = await audio({ type: 'youtube-status' });
  await button('Бестиарий').click();
  await expect(node('#bestiary')).toBeVisible();
  await expect.poll(async () => {
    const status = await audio({ type: 'youtube-status' });
    return status?.token === beforeBestiary.token && status.position > beforeBestiary.position + 0.3;
  }).toBe(true);
  for (const selector of ['[data-monster-create]','[data-monster-codex]']) {
    const start=await audio({type:'youtube-status'});
    await node(selector).click();
    await expect.poll(async()=>{
      const s=await audio({type:'youtube-status'});
      return s.token===start.token && s.state==='playing' && s.position>start.position+.45;
    }).toBe(true);
    assert.ok(await page.evaluate(()=>{
      const a=document.querySelector('#youtube-slot').getBoundingClientRect();
      const b=document.querySelector('dialog[open]').getBoundingClientRect();
      return a.right<=b.left||a.left>=b.right;
    }));
    await page.keyboard.press('Escape');
  }
  console.log('Video position advanced through static and dynamic dialogs.');
  await node('#bestiary-back').click();
  await button('Скрыть плеер').click();
  await expect(node('#audio-dock')).toBeHidden();
  await expect.poll(async () => (await audio({ type: 'youtube-status' }))?.state).toBe('paused');
  const frozen = (await audio({ type: 'youtube-status' })).position;
  await page.waitForTimeout(500);
  assert.equal((await audio({ type: 'youtube-status' })).position, frozen);
  await button('Показать плеер').click();
  await expect(node('#audio-play')).toHaveText('Играть');
  await button('Играть').click();
  await expect.poll(async () => (await audio({ type: 'youtube-status' }))?.state).toBe('playing');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
  await expect.poll(async () => (await audio({ type: 'youtube-status' }))?.state).toBe('paused');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
  await expect(node('#audio-play')).toHaveText('Играть');
  await range('#audio-volume', 32);
  await close();

  if (previous) {
    await open(previous);
    await button('На игре').click();
    await button('Бой').click();
  await expect(node('.turn-card .eyebrow')).toHaveText(before);
    await close();
  }
  await open(root);
  await button('Аудио').click();
  await expect(node('#audio-dock')).toBeHidden();
  await expect(track(local[0]).locator('img')).toBeVisible();
  await expect(track(local[0])).toContainText('ночь');
  await node('#lists-tab').click();
  await button('Открыть плейлист Ночная очередь').click();
  await expect(node('.audio-track h3')).toHaveText(['Вторая запись', 'Первая запись', 'Третья запись']);
  const saved = await audio({ type: 'library' });
  assert.equal(saved.volume, 32);
  assert.equal(saved.repeat, 'list');
  await button('С начала').click();
  await expect.poll(async () => (await clock()).seconds).toBeGreaterThan(0.1);
  await close();
  await exerciseLargeCatalog();
  console.log('Audio Electron: local files, tags, own cover, duplicate rejection, order, pause, seek, volume, repeat, battle, restart, rollback.');
  console.log('Audio Electron: isolated YouTube view with a simulated IFrame API, pause on hide and minimize.');
}

run().catch(error => {
  console.error(error);
  console.error(`Temporary profile: ${data}`);
  process.exitCode = 1;
}).finally(close);
