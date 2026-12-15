const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const previous = process.env.WORKSHOP_REFERENCE;
const data = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-faerun-'));
const errors = [];
let app;
let page;
const node = selector => page.locator(selector);
const button = name => page.getByRole('button', { name, exact: true });
const catalog = () => node('.rep-catalog-list');
const item = name => catalog().getByRole('checkbox', { name: new RegExp(name, 'i') });
const result = () => node('#reputation-prep [role=status]').first();
const state = async () => (await page.evaluate(() => window.workshop.load())).state;
const act = action => page.evaluate(action => window.workshop.act(action), action);

async function open(project = root) {
  app = await _electron.launch({ executablePath: path.join(project, '.runtime', 'electron.exe'),
    args: [project, '--workshop-data=' + data, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(9000);
  page.on('pageerror', error => errors.push(error.message));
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

async function openCatalog() {
  await button('Открыть мастерскую').click();
  await node('.prep-rail').getByRole('button', { name: 'Репутация', exact: true }).click();
  await button('Подгрузить фракции').click();
  await expect(button('Фаэрун / Забытые Королевства')).toHaveAttribute('aria-pressed', 'true');
}

async function profileState(id) { return (await state()).profiles[id].reputation ?? []; }

async function run() {
  await open(previous || root);
  const initial = await state();
  const home = initial.context.campaign;
  const sibling = initial.campaigns.find(campaign => campaign.id !== home && campaign.settingId === initial.context.setting);
  assert(sibling);
  const send = (type, options = {}) => act({ type, campaignId: home, ...options });
  for (const name of ['орден латной рукавицы', 'Жентарим']) {
    await send('save-faction', { id: null, fields: { name, description: 'Карточка мастера ' + name } });
  }
  const zhentarim = (await profileState(home)).find(faction => faction.name === 'Жентарим');
  await send('archive-faction', { id: zhentarim.id, revision: zhentarim.revision });
  await send('save-npc', { id: null, fields: { name: 'Связной', scope: 'campaign', tags: '' } });
  const npcId = (await state()).profiles[home].npcs[0].id;
  const existing = structuredClone(await profileState(home));
  await close();

  await open();
  await app.evaluate(({ session, dialog }) => {
    session.defaultSession.enableNetworkEmulation({ offline: true });
    globalThis.fetch = async () => { throw Error('A built-in catalog must not use the network'); };
    dialog.showOpenDialog = async () => { throw Error('A built-in catalog must not open the file picker'); };
  });
  await openCatalog();
  const context = (await state()).campaigns.find(campaign => campaign.id === home);
  await expect(node('#entry-context')).toContainText(context.name);
  await expect(catalog().getByRole('checkbox')).toHaveCount(5);
  await expect(item('Орден латной рукавицы')).toBeDisabled();
  await expect(item('Жентарим')).toBeDisabled();
  await expect(catalog()).toContainText('В архиве');
  await expect(button('Добавить выбранные')).toBeDisabled();
  await item('Арфисты').focus();
  await page.keyboard.press('Space');
  await button('Добавить выбранные (1)').click();
  await expect(result()).toContainText('Добавлено: 1');
  const harpers = (await profileState(home)).find(item => item.presetKey === 'faerun:harpers');
  assert(harpers);
  assert.deepEqual(harpers.ranks.map(rank => rank.threshold), [1, 3, 10, 25, 50]);
  assert.deepEqual((await profileState(home)).slice(0, 2), existing);
  await node('.rep-card').filter({ hasText: 'Арфисты' }).getByRole('button', { name: 'Открыть фракцию' }).click();
  await button('Редактировать').click();
  await node('#entry-form [name=name]').fill('Ночные певцы');
  await node('#entry-form [name=dm_notes]').fill('Заметка мастера');
  await button('Сохранить фракцию').click();
  await expect(node('#reputation-title')).toHaveText('Ночные певцы');
  await button('Изменить состав').click();
  await page.getByRole('checkbox', { name: 'Связной', exact: true }).check();
  await button('Сохранить связи').click();
  await expect(button('Связной')).toBeVisible();
  await node('#reputation-dialog').getByRole('button', { name: 'Другое', exact: true }).click();
  await node('#rep-delta').fill('3');
  await node('#rep-reason').fill('Пробный ход истории');
  await button('Записать изменение').click();
  await expect(node('.rep-events')).toContainText('Пробный ход истории');
  const modified = (await profileState(home)).find(item => item.id === harpers.id);
  assert.deepEqual(modified.memberIds, [npcId]);
  assert.equal(modified.score, 3);
  await node('#reputation-dialog [data-close]').click();
  await button('Подгрузить фракции').click();
  await expect(item('Арфисты')).toBeDisabled();
  await expect(catalog()).toContainText('Уже есть в кампании · Ночные певцы');
  await item('Изумрудный анклав').check();
  await item('Альянс лордов').check();
  await button('Добавить выбранные (2)').click();
  await expect(result()).toContainText('Добавлено: 2');
  assert.deepEqual((await profileState(home)).find(item => item.id === modified.id), modified);
  await assert.rejects(send('add-faction-presets', { catalogKey: 'unknown', ids: ['harpers'] }), /встроенный каталог/);
  await assert.rejects(act({ type: 'add-faction-presets', campaignId: sibling.id, catalogKey: 'faerun', ids: ['harpers'] }), /текущую кампанию/);
  const replay = await send('add-faction-presets', { catalogKey: 'faerun', ids: ['harpers', 'order-of-the-gauntlet', 'zhentarim'] });
  assert.deepEqual(replay.outcome, { installed: 0, skipped: 3 });
  assert.deepEqual((await profileState(home)).slice(0, 2), existing);

  const fixture = path.join(data, 'catalog.json');
  fs.writeFileSync(fixture, JSON.stringify({
    schema: 'ogma.reputation.presets.v1', title: 'Фракции Забытых Королевств',
    factions: [
      { id: 'harpers', name: 'Арфисты', ranks: [{ title: 'Наблюдатель', threshold: 1 }] },
      { id: 'cartographers', name: 'Картографы', ranks: [{ title: 'Ученик', threshold: 1 }] }
    ]
  }));
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, fixture);
  await button('Подгрузить фракции').click();
  await button('Открыть JSON-каталог Огмы…').click();
  await expect(item('Арфисты')).toBeDisabled();
  await item('Картографы').check();
  await page.getByRole('switch', { name: 'Запомнить каталог для сеттинга' }).check();
  await button('Добавить выбранные (1)').click();
  await expect(result()).toContainText('Добавлено: 1');
  await button('Главная').click();
  await node('#campaign-select').selectOption(sibling.id);
  await openCatalog();
  await expect(item('Арфисты')).toBeEnabled();
  await expect(item('Жентарим')).toBeEnabled();
  await button('Локальный JSON').click();
  await expect(item('Картографы')).toBeEnabled();
  await button('Фаэрун / Забытые Королевства').click();
  await item('Арфисты').check();
  await button('Добавить выбранные (1)').click();
  await expect(result()).toContainText('Добавлено: 1');
  assert.equal((await profileState(sibling.id))[0].score, 0);

  await button('Главная').click();
  await button('Добавить сеттинг').click();
  await node('#entry-name').fill('Отдельный мир');
  await button('Создать сеттинг').click();
  await node('#campaign-name').fill('Чужая кампания');
  await node('#campaign-form').getByRole('button', { name: 'Создать кампанию' }).click();
  await expect(node('#campaign-select option:checked')).toHaveText('Чужая кампания');
  await openCatalog();
  await expect(item('Арфисты')).toBeEnabled();
  await expect(button('Локальный JSON')).toHaveCount(0);
  await button('Отмена').click();
  await button('Главная').click();
  await node('#setting-select').selectOption(initial.context.setting);
  await node('#campaign-select').selectOption(home);
  await close();

  if (previous) {
    await open(previous);
    await act({ type: 'visit', page: 'journal', campaignId: home });
    assert.deepEqual((await profileState(home)).find(item => item.id === modified.id), modified);
    await close();
  }
  await open();
  await openCatalog();
  await expect(item('Арфисты')).toBeDisabled();
  await expect(item('Изумрудный анклав')).toBeDisabled();
  await expect(item('Альянс лордов')).toBeDisabled();
  await page.screenshot({ path: path.join(data, 'faerun-catalog.png'), animations: 'disabled' });
  await button('Локальный JSON').click();
  await expect(item('Картографы')).toBeDisabled();
  assert.deepEqual(errors, []);
  console.log('Faerûn Electron: offline, five visible presets, partial and repeated import, conflicts, archive, edited fields/renown/NPC links, local JSON, separate campaigns/settings, restart and rollback.', data);
}

run().catch(error => { console.error(error, data); process.exitCode = 1; }).finally(close);
