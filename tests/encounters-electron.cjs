const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const previous = process.env.WORKSHOP_REFERENCE;
const data = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-encounters-'));
const errors = [];
let app;
let page;
const node = selector => page.locator(selector);
const button = name => page.getByRole('button', { name, exact: true });
const catalog = () => node('#bestiary');
const list = () => node('#encounter-dialog');
const templates = () => node('#encounters-prep');
const fighter = name => page.getByRole('article', { name, exact: true });
const prepEncounters = async () => {
  await button('Мастерская').click();
  await node('.prep-rail').getByRole('button', { name: 'Энкаунтеры', exact: true }).click();
  await expect(templates()).toBeVisible();
};
const card = name => catalog().locator('.monster-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
const state = () => page.evaluate(() => window.workshop.load());
const profile = async () => { const { state: data } = await state(); return data.profiles[data.context.campaign]; };
const asset = name => path.join(root, 'src', 'renderer', 'assets', name);
const chooseFile = file => app.evaluate(({ dialog }, source) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] });
}, file);
const expectImage = image => expect.poll(() => image.evaluate(node => node.naturalWidth), { timeout: 9000 }).toBeGreaterThan(0);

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
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function close() {
  const active = app;
  app = undefined;
  await active?.close();
}

async function pick(name) {
  await node('#bestiary [data-monster-search]').fill(name);
  await card(name).getByRole('button', { name: 'В состав', exact: true }).click();
  await expect(node('#bestiary')).toBeHidden();
}

async function openMonster(name) {
  await node('#bestiary [data-monster-search]').fill(name);
  await card(name).getByRole('button', { name: 'Статблок', exact: true }).click();
  await expect(node('#bestiary-title')).toHaveText(name);
}

async function liveTtg() {
  await open();
  const { state: initial } = await state();
  await page.evaluate(async campaignId => {
    await window.workshop.act({ type: 'save-party-member', campaignId, id: null,
      fields: { name: 'Один', level: 2, armorClass: 15, maxHp: 18, ttgLinkId: null } });
  }, initial.context.campaign);
  await app.evaluate(() => {
    const fetch = globalThis.fetch;
    globalThis.workshopTestRequests = [];
    globalThis.fetch = (...args) => { globalThis.workshopTestRequests.push(args[0].pathname); return fetch(...args); };
  });
  await prepEncounters();
  await button('Новый энкаунтер').click();
  const editor = node('#encounter-editor');
  await editor.locator('[name=name]').fill('TTG · Один клик');
  await editor.getByRole('switch', { name: 'Искать также в TTG Club' }).check();
  await editor.getByRole('searchbox', { name: 'Найти монстра' }).fill('Гоблин босс');
  const goblin = editor.locator('[data-quick-remote] [data-quick-id="ttg:goblin-boss-mm"]');
  await expect(goblin).toContainText('ПО 1 · 200 XP', { timeout: 20000 });
  const plus = goblin.getByRole('button', { name: 'Добавить Гоблин босс', exact: true });
  await plus.click();
  await expect(editor.locator('.encounter-group')).toHaveCount(1, { timeout: 14000 });
  await expect(plus).toBeFocused();
  await expect(editor.locator('[data-enc-budget]')).toContainText('200 XP · Высокая');
  await editor.getByRole('searchbox', { name: 'Найти монстра' }).fill('Goblin Warrior');
  const warrior = editor.locator('[data-quick-remote] [data-quick-id="ttg:goblin-warrior-mm"]');
  await expect(warrior).toContainText('ПО 1/4 · 50 XP', { timeout: 20000 });
  const addWarrior = warrior.getByRole('button', { name: 'Добавить Гоблин воин', exact: true });
  await addWarrior.click();
  await expect(editor.locator('[data-enc-budget]')).toContainText('250 XP');
  await addWarrior.click();
  await expect(editor.locator('.encounter-group [name=quantity]').last()).toHaveValue('2');
  await expect(editor.locator('[data-enc-budget]')).toContainText('300 XP');
  assert.deepEqual(await app.evaluate(() => globalThis.workshopTestRequests.filter(url =>
    /\/bestiary\/goblin-(boss|warrior)-mm$/.test(url))), ['/api/v2/bestiary/goblin-boss-mm', '/api/v2/bestiary/goblin-warrior-mm']);
  await button('Сохранить').click();
  await templates().getByRole('button', { name: 'Изменить', exact: true }).click();
  await expect(editor.locator('.encounter-group [name=quantity]').last()).toHaveValue('2');
  await button('На игре').click();
  await button('Бой').click();
  await button('Заготовки и бои').click();
  await list().getByRole('button', { name: 'Начать бой', exact: true }).click();
  await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await expect(node('.combat-cards')).toContainText('Гоблин босс');
  const fight = (await profile()).battle;
  assert.equal(fight.order.length, 3);
  assert.equal(new Set(fight.order.map(fighter => fighter.id)).size, 3);
  assert.equal(fight.order.find(fighter => fighter.name === 'Гоблин босс').hp, 21);
  console.log('Live TTG: boss and Goblin Warrior, ratings and XP before +, one click per add, 200→250→300 XP, one detail GET per creature, saved and launched three actors.', data);
}

async function run() {
  if (process.env.WORKSHOP_LIVE_TTG === '1') return liveTtg();
  await open(previous || root);
  const { state: initial } = await state();
  const first = initial.context.campaign;
  const sibling = initial.campaigns.find(campaign => campaign.id !== first && campaign.settingId === initial.context.setting);
  assert(sibling);
  const image = asset('play.png');
  await chooseFile(image);
  await page.evaluate(async campaignId => {
    const api = window.workshop;
    for (const [name, level] of [['Ада', 3], ['Вега', 5]]) {
      await api.act({ type: 'save-party-member', campaignId, id: null, fields: {
        name, level, armorClass: 16, maxHp: 25, ttgLinkId: null
      } });
    }
    const staged = await api.npcPortrait({ type: 'pick', campaignId, id: null });
    await api.act({ type: 'save-npc', campaignId, id: null, portrait: staged.previewId,
      fields: { name: 'Посланник', scope: 'campaign', notes: 'Содержимое только для мастера.', tags: '' } });
  }, first);
  await button('На игре').click();
  await button('Бой').click();
  await button('Начать бой').click();
  if (!previous) await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await button('Следующий ход').click();
  const legacy = (await profile()).battle;
  await close();

  await open();
  await app.evaluate(({ session }) => {
    session.defaultSession.enableNetworkEmulation({ offline: true });
    globalThis.fetch = async () => { throw Error('Offline test'); };
  });
  await chooseFile(asset('workshop.png'));
  await button('Бестиарий').click();
  await expect(node('main#bestiary')).toBeVisible();
  await expect(node('#bestiary-open')).toHaveAttribute('aria-current', 'page');
  await expect(catalog()).toContainText('330');
  await openMonster('Wolf');
  await expect(catalog().locator('.monster-stat')).toContainText('Pack Tactics');
  await button('Создать копию как хоумбрю').click();
  await node('#entry-form [name=name]').fill('Теневой волк');
  await node('#entry-form [name=reactions]').fill('Ответный рывок');
  await node('#entry-form [name=notes]').fill('Мастерская тайна');
  await chooseFile(path.join(root, 'package.json'));
  await button('Выбрать портрет…').click();
  await expect(node('#entry-form [data-portrait-status]')).toContainText('JPEG или PNG');
  await chooseFile(asset('workshop.png'));
  await button('Выбрать портрет…').click();
  await expectImage(node('#entry-form .portrait-preview img'));
  await node('#entry-form [name=habitats]').fill('Лес, Болото');
  await node('#monster-edit-tags').fill('Лес');
  await node('#monster-edit-tags').press('Enter');
  await button('Сохранить в сеттинге').click();
  await expect(node('#bestiary-title')).toHaveText('Теневой волк');
  await expect(catalog().locator('.monster-stat')).toContainText('Ответный рывок');
  await expectImage(catalog().locator('.monster-stat .combat-portrait'));
  await expect(catalog().locator('.monster-stat')).toContainText('Лес · Болото');
  await button('К списку').click();
  await button('Встроенный SRD').click();
  await openMonster('Wolf');
  await expect(catalog().locator('.monster-stat')).not.toContainText('Ответный рывок');
  await expect(catalog().locator('.monster-stat .combat-portrait')).toHaveCount(0);
  await button('К списку').click();
  await button('Хоумбрю сеттинга').click();
  await catalog().getByRole('checkbox', { name: 'Лес', exact: true }).check();
  await catalog().getByRole('checkbox', { name: 'Болото', exact: true }).check();
  await catalog().getByRole('checkbox', { name: 'Зверь', exact: true }).check();
  await catalog().locator('[data-cr-bound][name=max]').fill('1/4');
  await openMonster('Теневой волк');
  await button('К списку').click();
  await expect(catalog().locator('[data-monster-count]')).toHaveText('Найдено: 1 из 1');
  await expect(catalog().locator('[data-bestiary-active]')).toContainText('ПО до 1/4');
  await catalog().locator('[data-cr-bound][name=min]').fill('1/2');
  await expect(catalog()).toContainText('Проверьте диапазон ПО');
  await catalog().getByRole('button', { name: 'Убрать фильтр ПО от 1/2', exact: true }).click();
  await openMonster('Теневой волк');
  await button('Создать копию как хоумбрю').click();
  await node('#entry-form [name=name]').fill('Скрытый волк');
  await button('Сохранить в сеттинге').click();
  await expect(node('#bestiary-title')).toHaveText('Скрытый волк');
  await button('К списку').click();
  await button('Создать хоумбрю').click();
  await node('#entry-form [name=name]').fill('Неполная карточка');
  await button('Сохранить в сеттинге').click();
  await expect(catalog()).toContainText('Неполная карточка.');
  await expect(button('Создать копию как хоумбрю')).toHaveCount(0);
  await button('К списку').click();
  await button('Сбросить').click();
  await catalog().locator('[data-facet=habitat]').getByRole('checkbox', { name: 'Не указано', exact: true }).check();
  await expect(catalog().locator('[data-monster-count]')).toHaveText('Найдено: 1 из 3');
  await button('TTG Club').click();
  await catalog().getByRole('switch', { name: 'Разрешить запросы к TTG Club' }).check();
  await expect(catalog()).toContainText('TTG Club недоступен');
  await catalog().getByRole('switch', { name: 'Разрешить запросы к TTG Club' }).uncheck();
  await button('Хоумбрю сеттинга').click();
  await node('#bestiary-back').click();

  await button('Продолжить сеанс').click();
  assert.deepEqual((await profile()).battle, legacy);
  await button('Мастерская').click();
  await node('.prep-rail').getByRole('button', { name: 'Группа', exact: true }).click();
  const ada = node('.party-member').filter({ has: page.getByRole('heading', { name: 'Ада', exact: true }) });
  await ada.getByRole('button', { name: 'Редактировать', exact: true }).click();
  await chooseFile(asset('play.png'));
  await button('Выбрать портрет…').click();
  await expectImage(node('#entry-form .portrait-preview img'));
  await button('Сохранить персонажа').click();
  await expectImage(ada.locator('.combat-portrait'));
  const heroPortrait = await ada.locator('.combat-portrait').getAttribute('data-portrait');
  await prepEncounters();
  await expect(list()).toBeHidden();
  await button('Новый энкаунтер').click();
  await node('#encounter-editor [name=name]').fill('Следы в снегу');
  await node('.encounter-settings summary').getByText('Уровни группы, бюджет и заметки').click();
  await node('#encounter-editor [name=notes]').fill('Никому не сообщать засаду.');
  await expect(node('#encounter-editor [name=levels]')).toHaveValue('3, 5');
  await expect(node('[data-enc-budget]')).toContainText('975 XP');
  await button('Добавить героев из группы').click();
  await page.getByRole('checkbox', { name: /^Ада/ }).check();
  await button('Добавить выбранных').click();
  await expect(node('.encounter-group')).toHaveCount(1);
  await expectImage(node('.encounter-group').first().locator('[data-enc-portrait] img'));
  await node('[data-quick-query]').fill('Wolf');
  await node('[data-quick-online]').check();
  await expect(node('[data-quick-status]')).toContainText('TTG Club недоступен');
  await node('[data-quick-online]').uncheck();
  const wolfPlus = node('[data-quick-local]').getByRole('button', { name: 'Добавить Wolf', exact: true });
  await expect(wolfPlus.locator('..')).toContainText('ПО 1/4 · 50 XP');
  await wolfPlus.click();
  await expect(wolfPlus).toBeFocused();
  await wolfPlus.click();
  await expect(node('.encounter-group').nth(1).locator('[name=quantity]')).toHaveValue('2');
  await button('Уменьшить количество: Wolf').click();
  await button('Фильтры бестиария').click();
  await pick('Скрытый волк');
  const groups = node('.encounter-group');
  for (const group of await groups.all()) await group.locator('summary').click();
  await groups.nth(1).getByRole('button', { name: 'Выбрать портрет…', exact: true }).click();
  await expectImage(groups.nth(1).locator('[data-enc-portrait] img'));
  const hiddenPortrait = await groups.nth(2).locator('[data-enc-portrait] img').getAttribute('data-portrait');
  assert.notEqual(hiddenPortrait, heroPortrait);
  await groups.nth(0).locator('[name=initiative]').fill('15');
  await groups.nth(1).locator('[name=initiative]').fill('15');
  await groups.nth(2).locator('[name=initiative]').fill('1');
  await groups.nth(2).locator('[name=hidden]').check();
  await expect(node('#encounter-editor [name=notes]')).toHaveValue('Никому не сообщать засаду.');
  await expect(node('[data-enc-budget]')).toContainText('100 XP');
  await page.screenshot({path: path.join(data, 'encounter.png'), animations: 'disabled'});
  await button('Сохранить').click();
  await expect(templates()).toContainText('Следы в снегу');
  await expect(templates().getByRole('button', { name: 'Начать бой', exact: true })).toHaveCount(0);
  await button('На игре').click();
  await button('Заготовки и бои').click();
  await expect(list().getByRole('button', { name: 'Изменить', exact: true })).toBeVisible();
  await list().getByRole('button', { name: 'Начать бой', exact: true }).click();
  await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await node('#entry-form [name=confirmReplace]').fill('ДА');
  await node('#entry-form').getByRole('button', { name: 'Подтвердить', exact: true }).click();
  await expect(node('.turn-name')).toHaveText('Wolf');
  const started = (await profile()).battle;
  assert.equal((await profile()).savedFights[0].round, legacy.round);
  assert.equal(started.order.find(item => item.name === 'Ада').portraitId, heroPortrait);
  assert.equal(started.order.find(item => item.name === 'Wolf').portraitId, heroPortrait);
  assert.equal(started.order.find(item => item.name === 'Скрытый волк').portraitId, hiddenPortrait);
  let wolf = fighter('Wolf');
  const hidden = fighter('Скрытый волк');
  await wolf.locator('.combat-order-tools summary').click();
  await wolf.getByRole('button', { name: 'Ниже при ничьей', exact: true }).click();
  await expect(node('.turn-name')).toHaveText('Wolf');
  await wolf.getByRole('button', { name: 'Параметры', exact: true }).click();
  await node('#entry-form [name=temp]').fill('4');
  await node('#entry-form [name=armor]').fill('14');
  await node('#entry-form [name=speeds]').fill('35 фт.');
  await button('Сохранить параметры').click();
  await wolf.locator('[data-hp-amount]').fill('-6');
  await wolf.locator('[data-hp-amount]').press('Enter');
  await expect(wolf.locator('.hp-value')).toContainText('9 / 11 ОЗ');
  await expect(wolf).toContainText('КД 14');
  await expect(wolf).toContainText('35 фт.');
  await wolf.getByRole('button', { name: 'Состояние', exact: true }).click();
  await button('Испуганный').click();
  await node('#entry-form [name=rounds]').fill('1');
  await node('#entry-form [name=visible]').check();
  await button('Добавить состояние').click();
  await wolf.getByRole('button', { name: 'Состояние', exact: true }).click();
  await node('#entry-form [name=label]').fill('Тайный приказ');
  await button('Добавить состояние').click();
  const viewerReady = app.waitForEvent('window');
  await button('Показать игрокам').click();
  const viewer = await viewerReady;
  await expect(viewer.locator('main')).toContainText('Испуганный');
  await expect(viewer.locator('main')).toContainText('Хиты 25/25');
  await expect(viewer.locator('.player-order-row img.player-order-token')).toHaveCount(2);
  const privateImage = await page.evaluate(async id => (await window.workshop.combatPortrait({ type: 'read', ids: [id] }))[id], hiddenPortrait);
  assert(privateImage);
  assert(!(await viewer.locator('main').innerHTML()).includes(privateImage));
  assert(!(await viewer.locator('main').innerHTML()).includes(hiddenPortrait));
  await expect(viewer.locator('main')).not.toContainText(/Скрытый волк|Тайный приказ|9 \/ 11|КД 14|Мастерская тайна/);
  assert.equal(await viewer.evaluate(() => typeof window.workshop), 'undefined');
  assert.equal(await viewer.evaluate(() => typeof require), 'undefined');
  await hidden.getByRole('button', { name: 'Раскрыть', exact: true }).click();
  await expect(viewer.locator('main')).toContainText('Скрытый волк');
  await expectImage(viewer.locator('.player-order-row').filter({ hasText: 'Скрытый волк' }).locator('img.player-order-token'));
  await hidden.getByRole('button', { name: 'Скрыть', exact: true }).click();
  await expect(viewer.locator('main')).not.toContainText('Скрытый волк');
  await page.locator('[popovertarget=bar-more]').click();
  await button('Открыть список NPC').click();
  await button('Открыть NPC Посланник').click();
  await node('#npc-dialog [data-npc-display]').click();
  await expect.poll(() => viewer.locator('#shared-npc img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(viewer.locator('#shared-npc figcaption')).toHaveText('Посланник');
  await expect(viewer.locator('main')).toBeHidden();
  assert.equal(app.windows().length, 2);
  await button('Закрыть NPC').click();
  await button('Показать игрокам').click();
  await expect(viewer.locator('main')).toContainText('Испуганный');
  assert.equal(await viewer.locator('body > img').getAttribute('src'), null);
  await button('Скрыть от игроков').click();
  await expect(viewer.locator('#player-hub-neutral')).toBeVisible();

  await node('#timer-toggle').click();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  await button('Следующий ход').focus();
  await page.keyboard.press('Slash');
  await node('#query').fill('Теневой волк');
  await node('#results').getByRole('button', { name: /Теневой волк.*Бестиарий/ }).click();
  await expect(node('#bestiary-title')).toHaveText('Теневой волк');
  await node('#bestiary-back').click();
  await expect(button('Следующий ход')).toBeFocused();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  assert.equal((await profile()).battle.id, started.id);
  for (let n = 0; n < 3 && (await profile()).battle.round === 1; n++) await button('Следующий ход').click();
  await expect(node('.turn-card')).toContainText('Раунд 2');
  const original = (await profile()).battle;
  assert.deepEqual(original.order.find(item => item.name === 'Wolf').effects.map(effect => effect.label), ['Тайный приказ']);
  await prepEncounters();
  await templates().getByRole('button', { name: 'Изменить', exact: true }).click();
  await node('#encounter-editor [name=name]').fill('Следы в снегу · новая версия');
  await node('.encounter-group').nth(1).locator('[name=quantity]').fill('2');
  await button('Сохранить').click();
  await button('Новый энкаунтер').click();
  await node('#encounter-editor [name=name]').fill('Пустой второй шаблон');
  await button('Сохранить').click();
  await expect(templates()).toContainText('Пустой второй шаблон');
  await button('На игре').click();
  assert.deepEqual((await profile()).battle, original);
  await button('Заготовки и бои').click();
  await list().locator('[data-enc-find]').fill('новая версия');
  await expect(list().locator('[data-enc-template]:visible')).toHaveCount(1);
  await button('Сохранить текущий бой').click();
  await expect(list()).toContainText('Раунд 2');
  await list().locator('li').filter({ hasText: /Следы в снегу.*Раунд 2/ }).getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(node('.turn-card')).toContainText('Раунд 2');
  assert.deepEqual((await profile()).battle, original);
  const saved = (await profile()).encounters.find(item => item.name === 'Следы в снегу · новая версия');
  assert.equal(saved.groups[1].quantity, 2);
  assert.equal(saved.groups[1].block.armor, 12);
  await page.setViewportSize({ width: 1000, height: 600 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await close();

  if (previous) {
    await open(previous);
    await button('Продолжить сеанс').click();
    assert.deepEqual((await profile()).battle, original);
    await button('Следующий ход').click();
    await close();
  }
  await open();
  await button('Продолжить сеанс').click();
  assert.equal((await profile()).battle.id, original.id);
  wolf = fighter('Wolf');
  await expectImage(fighter('Ада').locator('img.combat-portrait'));
  const beforePortraitEdit = (await profile()).battle;
  await wolf.getByRole('button', { name: 'Параметры', exact: true }).click();
  await expectImage(node('#entry-form .portrait-preview img'));
  await chooseFile(asset('workshop.png'));
  await button('Заменить портрет…').click();
  await expect(node('#entry-form [name=portraitId]')).toHaveValue(hiddenPortrait);
  await button('Сохранить параметры').click();
  assert.equal((await profile()).battle.order.find(item => item.name === 'Wolf').portraitId, hiddenPortrait);
  await wolf.getByRole('button', { name: 'Параметры', exact: true }).click();
  await button('Снять портрет').click();
  await button('Сохранить параметры').click();
  const changedPortrait = (await profile()).battle;
  assert.equal(changedPortrait.order.find(item => item.name === 'Wolf').portraitId, undefined);
  assert.equal(changedPortrait.order.find(item => item.name === 'Wolf').hp, beforePortraitEdit.order.find(item => item.name === 'Wolf').hp);
  assert.equal(changedPortrait.round, beforePortraitEdit.round);
  const db = new DatabaseSync(path.join(data, 'workshop.sqlite'), { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(*) AS total FROM combat_portraits').get().total, 2); }
  finally { db.close(); }
  await button('Главная').click();
  await node('#campaign-select').selectOption(sibling.id);
  assert.equal(await page.evaluate(async id => (await window.workshop.combatPortrait({ type: 'read', ids: [id] }))[id], heroPortrait), null);
  await button('Бестиарий').click();
  await openMonster('Теневой волк');
  await node('#bestiary-back').click();
  assert.equal((await profile()).encounters, undefined);
  await button('Добавить сеттинг').click();
  await node('#entry-name').fill('Другая земля');
  await button('Создать сеттинг').click();
  await node('#campaign-name').fill('Другая кампания');
  await node('#campaign-form').getByRole('button', { name: 'Создать кампанию' }).click();
  await button('Бестиарий').click();
  await node('#bestiary [data-monster-search]').fill('Теневой волк');
  await expect(catalog()).toContainText('Совпадений нет');
  assert.deepEqual(errors, []);
  console.log('Electron: party and homebrew portrait inheritance, template override, two deduplicated rasters, hidden player payload, live removal, scope and restart. Dedicated bestiary, combined facets, offline search, independent template, active battle and rollback.', data);
}

run().catch(error => { console.error(error, data); process.exitCode = 1; }).finally(close);
