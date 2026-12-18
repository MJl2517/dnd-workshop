const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const data = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-npcs-'));
const previous = process.env.WORKSHOP_REFERENCE;
const errors = [];
let app;
let page;
const node = selector => page.locator(selector);
const button = name => page.getByRole('button', { name, exact: true });
const bytes = () => page.evaluate(() => window.workshop.load());
const tile = name => button(`Открыть NPC ${name}`);
const imageTile = name => button(`Открыть изображение ${name}`);

async function assertFitted(selector, action) {
  const metrics = await node(selector).evaluate((dialog, action) => {
    const footer = dialog.querySelector(action).getBoundingClientRect();
    const header = dialog.querySelector('.dialog-header').getBoundingClientRect();
    const bounds = dialog.getBoundingClientRect();
    return { excess: dialog.scrollHeight - dialog.clientHeight, fits: header.top >= 0 &&
      footer.bottom <= Math.min(innerHeight, bounds.bottom) && footer.top > header.bottom };
  }, action);
  assert.deepEqual(metrics, { excess: 0, fits: true });
}

async function playerState() {
  return app.evaluate(async ({ BrowserWindow }) => {
    const display = BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков');
    if (!display) return null;
    return { id: display.id, ...await display.webContents.executeJavaScript(`({
      images: document.querySelectorAll('img[src]').length, hasImage: document.querySelector('img[src]')?.naturalWidth > 0,
      source: document.querySelector('img[src]')?.getAttribute('src'), name: document.querySelector('#shared-npc figcaption').textContent,
      noBridge: typeof window.workshop === 'undefined' && typeof require === 'undefined'
    })`) };
  });
}

async function open(project = root) {
  app = await _electron.launch({ executablePath: path.join(project, '.runtime', 'electron.exe'),
    args: [project, `--workshop-data=${data}`, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false);
  });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
}

async function close() {
  if (!app) return;
  const active = app;
  app = undefined;
  await active.close();
}

async function addNpc(name, { setting = false, reuse = false, photo = false } = {}) {
  await button('Добавить NPC').click();
  await node('#npc-name').fill(name);
  if (setting) await node('#entry-form input[value=setting]').check();
  await page.getByLabel('Роль', { exact: true }).fill(setting ? 'Капитан' : 'Проводник');
  await page.getByLabel('Фракции', { exact: true }).fill('Смотрители');
  await page.getByLabel('Заметки мастера', { exact: true }).fill('За дверью спрятан ключ.');
  const tags = node('#npc-form-tags');
  await tags.fill(reuse ? 'стРАЖ' : 'Стража');
  if (reuse) await tags.press('ArrowDown');
  await tags.press('Enter');
  if (photo) {
    const fixture = path.join(data, 'npc-portrait.png');
    fs.copyFileSync(path.join(root, 'src', 'renderer', 'assets', 'play.png'), fixture);
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, fixture);
    await button('Выбрать портрет…').click();
    const preview = page.getByAltText('Предпросмотр портрета');
    await expect(preview).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
    await expect(node('[data-crop-format]')).toHaveValue('portrait');
    await node('[data-crop-zoom]').focus();
    await page.keyboard.press('ArrowRight');
    const rendered = await preview.evaluate(image => image.style.left);
    await node('.crop-frame').press('ArrowRight');
    assert.notEqual(await preview.evaluate(image => image.style.left), rendered);
    const layout = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const left = rect('.image-editor-side');
      const right = rect('.image-editor-fields');
      const dialog = rect('#entry-dialog');
      return { paired: left.right < right.left, fits: document.querySelector('#entry-dialog').scrollHeight <= dialog.height + 2,
        submit: rect('#entry-form button[type=submit]').bottom <= dialog.bottom };
    });
    assert.deepEqual(layout, { paired: true, fits: true, submit: true });
    fs.renameSync(fixture, fixture + '.moved');
  }
  await button('Сохранить NPC').click();
  await expect(tile(name)).toBeVisible();
}

async function addImage(name, category, shared) {
  const fixture = path.join(data, shared ? 'shared-art.png' : 'private-art.png');
  fs.copyFileSync(path.join(root, 'src', 'renderer', 'assets', shared ? 'play.png' : 'workshop.png'), fixture);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, fixture);
  await button('Импортировать изображение').click();
  await node('#stock-name').fill(name);
  const categoryField = node('#stock-category');
  if (category === 'map') {
    const themed = await categoryField.evaluate(select => ({
      appearance: getComputedStyle(select).appearance,
      picker: getComputedStyle(select, '::picker(select)').backgroundColor
    }));
    assert.deepEqual(themed, { appearance: 'base-select', picker: 'rgb(27, 36, 34)' });
    await categoryField.press('Space');
    await expect(categoryField).toHaveCSS('appearance', 'base-select');
    await expect(node('#stock-category:open')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(categoryField).toHaveValue('scene');
    await categoryField.selectOption(category);
  } else await categoryField.selectOption(category);
  if (shared) await node('#entry-form input[value=setting]').check();
  const field = node('#stock-edit-tags');
  await field.fill(shared ? 'Север' : 'сЕВ');
  await field.press('Enter');
  await button('Выбрать JPEG или PNG…').click();
  await expect(page.getByAltText('Предпросмотр изображения')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  if (shared) {
    await node('[data-crop-format]').selectOption('square');
    await node('[data-crop-zoom]').press('ArrowRight');
    const frame = await node('.crop-frame').boundingBox();
    const image = page.getByAltText('Предпросмотр изображения');
    const before = await image.evaluate(element => element.style.left);
    await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.width / 2 + 25, frame.y + frame.height / 2, { steps: 4 });
    await page.mouse.up();
    assert.notEqual(await image.evaluate(element => element.style.left), before);
    const source = await image.getAttribute('src');
    await app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }); });
    await button('Выбрать JPEG или PNG…').click();
    await expect(image).toHaveAttribute('src', source);
  }
  fs.renameSync(fixture, fixture + '.moved');
  await button('Импортировать').click();
  await expect(imageTile(name)).toBeVisible();
}

async function exerciseStock(campaignId) {
  await node('.prep-rail').getByRole('button', { name: 'Сцены', exact: true }).click();
  await node('[data-gallery] summary').click();
  await expect(node('#stock-prep')).toContainText('Галерея пуста');
  await addImage('Северные ворота', 'map', true);
  await addImage('Записка проводника', 'handout', false);
  const items = await page.evaluate(campaignId => window.workshop.stock({ type: 'list', campaignId }), campaignId);
  const privateImage = items.find(item => item.name === 'Записка проводника');
  assert.deepEqual(privateImage.tags, ['Север']);
  await node('[data-stock-category]').selectOption('map');
  await node('#stock-filter-tags').fill('СЕВ');
  await node('#stock-filter-tags').press('Enter');
  await expect(node('.stock-grid button')).toHaveCount(1);
  await imageTile('Северные ворота').click();
  await expect(node('#stock-dialog img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await expect.poll(() => node('#stock-dialog img').evaluate(image => image.naturalWidth > 100 && image.naturalWidth === image.naturalHeight)).toBe(true);
  await assertFitted('#stock-dialog', '[data-stock-action="edit"]');
  await page.setViewportSize({ width: 1000, height: 480 });
  await assertFitted('#stock-dialog', '[data-stock-action="edit"]');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1.25));
  await assertFitted('#stock-dialog', '[data-stock-action="edit"]');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
  await page.setViewportSize({ width: 1366, height: 768 });
  await node('#stock-dialog').getByRole('button', { name: 'Изменить', exact: true }).click();
  await node('#stock-name').fill('Карта северных ворот');
  await button('Сохранить').click();
  await expect(node('#stock-title')).toHaveText('Карта северных ворот');
  const track = (await bytes()).timing.running;
  const projection = node('#stock-dialog [data-stock-action="toggle-display"]');
  await expect(projection).toHaveCount(1);
  await button('Показать игрокам').click();
  await expect(projection).toHaveText('Скрыть от игроков');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
  await expect.poll(() => app.evaluate(async ({ BrowserWindow }) => {
    const display = BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков');
    return display?.webContents.executeJavaScript(`({
      images: document.querySelectorAll('img[src]').length, hasImage: document.querySelector('#shared-art').naturalWidth > 0,
      clock: Boolean(document.querySelector('#public-local-time').textContent),
      noBridge: typeof window.workshop === 'undefined' && typeof require === 'undefined',
      visible: !document.hidden
    })`);
  })).toEqual({ images: 1, hasImage: true, clock: true, noBridge: true, visible: true });
  assert.deepEqual((await bytes()).timing.running, track);
  await button('Скрыть от игроков').click();
  await expect(projection).toHaveText('Показать игрокам');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2);
  await button('Показать игрокам').click();
  await expect(projection).toHaveText('Скрыть от игроков');
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков').close());
  await expect(projection).toHaveText('Показать игрокам');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await button('Показать игрокам').click();
  await expect(projection).toHaveText('Скрыть от игроков');
  const displayId = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков').id);
  await button('Закрыть изображение').click();
  await node('[data-stock-category]').selectOption('');
  await imageTile('Записка проводника').click();
  await expect(projection).toHaveText('Показать игрокам');
  await button('Показать игрокам').click();
  await expect(projection).toHaveText('Скрыть от игроков');
  assert.equal(await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков').id), displayId);
  const stockArt = await playerState();
  await button('Закрыть изображение').click();
  await page.locator('[popovertarget=bar-more]').click();
  await button('Открыть список NPC').click();
  await tile('Марен Смотритель').click();
  await button('Показать игрокам').click();
  await expect(node('#npc-dialog [data-npc-display]')).toHaveText('Скрыть от игроков');
  const portrait = await playerState();
  assert.equal(portrait.id, stockArt.id);
  assert.notEqual(portrait.source, stockArt.source);
  assert.equal(portrait.images, 1);
  assert.equal(portrait.name,'Марен Смотритель');
  assert.equal(portrait.noBridge,true);
  assert.match(portrait.source, /^data:image\/jpeg;base64,/);
  await button('Скрыть от игроков').click();
  await button('Закрыть NPC').click();
  return privateImage.id;
}

async function run() {
  if (previous) { await open(previous); await close(); }
  await open();
  const initial = (await bytes()).state;
  const home = initial.context.campaign;
  const sibling = initial.campaigns.find(campaign => campaign.id !== home && campaign.settingId === initial.context.setting);
  assert(sibling);

  await button('Открыть мастерскую').click();
  await node('.prep-rail').getByRole('button', { name: 'NPC', exact: true }).click();
  await expect(node('#npc-prep')).toContainText('Здесь пока нет NPC');
  await addNpc('Марен Смотритель', { setting: true, photo: true });
  await addNpc('Яна Проводник', { reuse: true });
  const state = (await bytes()).state;
  const maren = state.settings.find(item => item.id === state.context.setting).npcs[0];
  const yana = state.profiles[home].npcs[0];
  assert.deepEqual(yana.tags, ['Стража']);
  await expect(tile('Марен Смотритель').locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await node('#npc-prep [data-npc-query]').fill('КАПИТАН');
  await expect(tile('Марен Смотритель')).toBeVisible();
  await expect(tile('Яна Проводник')).toHaveCount(0);
  await node('#npc-prep [data-npc-query]').clear();
  await node('#npc-prep [data-npc-scope="setting"]').click();
  await expect(tile('Яна Проводник')).toHaveCount(0);
  await node('#npc-prep [data-npc-scope="all"]').click();
  await node('#npc-prep-without').fill('страж');
  await node('#npc-prep-without').press('Enter');
  await expect(node('#npc-prep')).toContainText('NPC не найдены');
  await button('Убрать тег Стража').click();

  await tile('Марен Смотритель').click();
  await expect(node('#npc-dialog img')).toBeVisible();
  await expect.poll(() => node('#npc-dialog img').evaluate(image => image.naturalHeight > 100 && Math.abs(image.naturalWidth / image.naturalHeight - .8) < .01)).toBe(true);
  await expect(node('#npc-dialog')).toContainText('За дверью спрятан ключ.');
  await assertFitted('#npc-dialog', '[data-npc-edit]');
  await button('☆ В избранное').click();
  await expect(button('★ В избранном')).toHaveAttribute('aria-pressed', 'true');
  await button('Закрыть NPC').click();
  await node('#npc-prep [data-npc-scope="favorite"]').click();
  await expect(tile('Яна Проводник')).toHaveCount(0);
  const privateMedia = await exerciseStock(home);

  await button('На игре').click();
  await button('Бой').click();
  await button('Начать бой').click();
  await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await button('Следующий ход').click();
  await node('#timer-toggle').click();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  const battle = (await bytes()).state.profiles[home].battle;
  await page.locator('[popovertarget=bar-more]').click();
  await button('Открыть список NPC').click();
  await node('#npc-dialog [data-npc-query]').fill('марен');
  await tile('Марен Смотритель').click();
  await button('Редактировать NPC').click();
  await page.getByLabel('Описание', { exact: true }).fill('Следит за северным проходом.');
  await node('#entry-form [name=notes]').fill('За дверью спрятан ключ.\n'.repeat(100));
  await button('Сохранить NPC').click();
  await expect(node('#npc-dialog')).toContainText('Следит за северным проходом.');
  await page.setViewportSize({ width: 1000, height: 460 });
  await assertFitted('#npc-dialog', '[data-npc-edit]');
  assert(await node('.npc-detail').evaluate(detail => {
    detail.scrollTop = detail.scrollHeight;
    return detail.scrollHeight > detail.clientHeight && detail.scrollTop > 0;
  }));
  await node('[data-npc-display]').focus();
  await page.keyboard.press('Tab');
  await expect(node('[data-npc-favorite]')).toBeFocused();
  await page.setViewportSize({ width: 1366, height: 768 });
  await button('К списку NPC').click();
  await expect(node('#npc-dialog [data-npc-query]')).toHaveValue('марен');
  await button('Закрыть NPC').click();
  await button('Следующий ход').focus();
  await page.keyboard.press('Slash');
  await node('#query').fill('Марен Смотритель');
  await node('#results').getByRole('button', { name: /Марен Смотритель/ }).click();
  await node('#npc-dialog [data-npc-display]').click();
  await expect(node('#npc-dialog [data-npc-display]')).toHaveText('Скрыть от игроков');
  await expect.poll(async () => (await playerState())?.hasImage).toBe(true);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков').close());
  await expect(node('#npc-dialog [data-npc-display]')).toHaveText('Показать игрокам');
  await button('Закрыть NPC').click();
  await page.keyboard.press('Slash');
  await node('#query').fill('Яна Проводник');
  await node('#results').getByRole('button', { name: /Яна Проводник/ }).click();
  await expect(node('#npc-title')).toHaveText('Яна Проводник');
  const waitingForName=app.waitForEvent('window');
  await node('#npc-dialog [data-npc-display]').click();
  const namedPlayer=await waitingForName;
  await expect(namedPlayer.locator('#shared-npc figcaption')).toHaveText('Яна Проводник');
  await expect(namedPlayer.locator('#shared-npc img')).toBeHidden();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(window=>window.getTitle()==='Экран игроков').close());
  await button('Закрыть NPC').click();
  await expect(button('Следующий ход')).toBeFocused();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual((await bytes()).state.profiles[home].battle, battle);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);

  await button('Главная').click();
  await node('#campaign-select').selectOption(sibling.id);
  await page.locator('[popovertarget=bar-more]').click();
  await button('Открыть список NPC').click();
  await expect(tile('Марен Смотритель')).toBeVisible();
  await expect(tile('Яна Проводник')).toHaveCount(0);
  await button('Закрыть NPC').click();
  const forbidden = await page.evaluate(async ({ campaignId, id }) => {
    try { await window.workshop.npcPortrait({ type: 'toggle-display', campaignId, id }); return ''; }
    catch (error) { return error.message; }
  }, { campaignId: sibling.id, id: yana.id });
  assert.match(forbidden, /недоступен/);
  const siblingStock = await page.evaluate(async ({ campaignId, id }) => {
    const entries = await window.workshop.stock({ type: 'list', campaignId });
    try { await window.workshop.stock({ type: 'read', campaignId, id }); return null; }
    catch { return entries.map(item => item.name); }
  }, { campaignId: sibling.id, id: privateMedia });
  assert.deepEqual(siblingStock, ['Карта северных ворот']);
  await button('Добавить сеттинг').click();
  await node('#entry-name').fill('Чужой сеттинг');
  await button('Создать сеттинг').click();
  await node('#campaign-name').fill('Чужая кампания');
  await node('#campaign-form').getByRole('button', { name: 'Создать кампанию' }).click();
  await expect(node('#campaign-select option:checked')).toHaveText('Чужая кампания');
  await page.locator('[popovertarget=bar-more]').click();
  await button('Открыть список NPC').click();
  await expect(tile('Марен Смотритель')).toHaveCount(0);
  await expect(node('#npc-dialog')).toContainText('Здесь пока нет NPC');
  await button('Закрыть NPC').click();
  assert.deepEqual(await page.evaluate(async () => {
    const { state } = await window.workshop.load();
    return window.workshop.stock({ type: 'list', campaignId: state.context.campaign });
  }), []);
  await node('#setting-select').selectOption(initial.context.setting);
  await node('#campaign-select').selectOption(home);
  await close();

  if (previous) {
    await open(previous);
    await button('Продолжить сеанс').click();
    await expect(button('Следующий ход')).toBeVisible();
    assert.deepEqual((await bytes()).state.profiles[home].battle, battle);
    await button('Аудио').click();
    await expect(button('Создать плейлист')).toBeVisible();
    await close();
  }
  await open();
  await button('Открыть мастерскую').click();
  await node('.prep-rail').getByRole('button', { name: 'Сцены', exact: true }).click();
  await node('[data-gallery] summary').click();
  await imageTile('Карта северных ворот').click();
  await expect(node('#stock-dialog img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await button('Закрыть изображение').click();
  await imageTile('Записка проводника').click();
  await button('Удалить изображение…').click();
  await button('Удалить изображение').click();
  await expect(imageTile('Записка проводника')).toHaveCount(0);
  await page.locator('[popovertarget=bar-more]').click();
  await button('Открыть список NPC').click();
  await tile('Марен Смотритель').click();
  await expect(node('#npc-dialog')).toContainText('Следит за северным проходом.');
  await expect(node('#npc-dialog img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await button('Редактировать NPC').click();
  await button('Удалить NPC…').click();
  await expect(node('#entry-dialog')).toContainText('всех кампаний этого сеттинга');
  await button('Отмена').click();
  await expect(node('#npc-title')).toHaveText('Марен Смотритель');
  await button('Редактировать NPC').click();
  await button('Удалить NPC…').click();
  await button('Удалить NPC').click();
  await expect(tile('Марен Смотритель')).toHaveCount(0);
  await expect(tile('Яна Проводник')).toBeVisible();
  assert.equal((await bytes()).state.settings.find(item => item.id === initial.context.setting).npcs.some(item => item.id === maren.id), false);
  assert.deepEqual(errors, []);
  console.log(`NPC Electron: creation, edit, portrait preview and copied bytes, shared/private scope, tags, favorites, quick list, / from combat, timer and round, restart and rollback. ${data}`);
  console.log('Stock and NPC Electron: fitted art at 1366×768, short window and zoom, long NPC notes, keyboard footer, safe stock and NPC presentation in one window, name fallback and showing from combat search.');
}

run().catch(error => {
  console.error(error);
  console.error(`Temporary profile: ${data}`);
  process.exitCode = 1;
}).finally(close);
