const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const exerciseReference = require('./reference-scenario.cjs');
const exerciseShared = require('./shared-scenario.cjs');
const { exerciseCards, checkQuickRules } = require('./context-cards-scenario.cjs');

const project = path.resolve(__dirname, '..');
const reference = process.env.WORKSHOP_REFERENCE;
const ogmaDir = process.env.WORKSHOP_OGMA_ART;
const parent = fs.realpathSync(process.env.WORKSHOP_TEST_DIR || os.tmpdir());
const dataDir = fs.mkdtempSync(path.join(parent, 'dnd-workshop-e2e-'));
const errors = [];
let app;
let page;
let expect;
let electron;
const ttgPage = 'https://new.ttg.club/tools/character-sheet';
const demoSheet = `${ttgPage}/shared/workshop-smoke-fixture`;
const oldSheetName = 'Лист из 0.2.3';
const ttgFixture = path.join(__dirname, 'fixtures', 'ttg-character.json');

function tools() {
  try {
    ({ _electron: electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test'));
  } catch {
    throw new Error('Для этой проверки укажите путь к установленному @playwright/test в WORKSHOP_PLAYWRIGHT_TEST.');
  }
}

async function open(root, art = []) {
  const exe = [
    path.join(root, '.runtime', 'electron.exe'),
    path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  ].find(filename => fs.existsSync(filename));
  assert(exe, `Electron отсутствует в ${root}`);
  app = await electron.launch({
    executablePath: exe,
    args: [root, `--workshop-data=${dataDir}`, '--force-device-scale-factor=1', '--disable-gpu', ...art],
    timeout: 15000
  });
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setFocusable(false);
    window.blur();
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function close() {
  if (!app) return;
  await app.close();
  app = undefined;
}

const button = name => page.getByRole('button', { name, exact: true });
const node = selector => page.locator(selector);
const read = () => page.evaluate(async () => (await window.workshop.load()).state);
const timing = () => page.evaluate(async () => (await window.workshop.load()).timing);
const hp = text => expect(node('.combat-unit.acting .hp-value strong, .hp-panel .hp-value strong')).toHaveText(text);
async function changeHp(amount) {
  if (await node('#amount').count()) {
    await node('#amount').fill(String(Math.abs(amount)));
    await button(amount < 0 ? 'Урон' : 'Лечение').click();
  } else {
    const field = node('.combat-unit.acting [data-hp-amount]');
    await field.fill(String(amount));
    await field.press('Enter');
  }
}
const iso = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function storedRow() {
  const db = new DatabaseSync(path.join(dataDir, 'workshop.sqlite'), { readOnly: true });
  try {
    return db.prepare('SELECT version, value FROM workshop_state WHERE id = 1').get();
  } finally { db.close(); }
}

function storedTime(campaignId, mode) {
  const db = new DatabaseSync(path.join(dataDir, 'workshop.sqlite'), { readOnly: true });
  try {
    return db.prepare('SELECT milliseconds FROM tracked_time WHERE campaign_id = ? AND mode = ?').get(campaignId, mode)?.milliseconds ?? 0;
  } finally { db.close(); }
}

async function addContext(openName, label, name, detail) {
  await button(openName).click();
  await node('#entry-name').fill(name);
  await node('#entry-detail').fill(detail);
  await button(label).click();
  await expect(node('#entry-dialog')).toBeHidden();
}

async function addCampaign(name) {
  await node('#campaign-name').fill(name);
  await node('#campaign-form').getByRole('button', { name: 'Создать кампанию' }).click();
  await expect(node('#campaign-select option:checked')).toHaveText(name);
}

async function addSession(action, title, offset, minutes) {
  await button(action).click();
  await node('#session-name').fill(title);
  await node('#session-date').fill(iso(offset));
  if (minutes) {
    await page.getByLabel('Подготовка, мин').fill(String(minutes.prep));
    await page.getByLabel('Игра, мин').fill(String(minutes.play));
  }
  await button('Сохранить сессию').click();
  await expect(node('#entry-dialog')).toBeHidden();
}

async function seedScenario() {
  await addContext('Добавить систему', 'Создать систему', 'Тестовая система', '2');
  await expect(node('#campaign-select')).toBeDisabled();
  await addContext('Добавить сеттинг', 'Создать сеттинг', 'Пролив', 'Морской лёд задержал паромы.');
  await expect(node('.context-status')).toContainText('пока нет кампаний');
  await addCampaign('Первая');
  await addCampaign('Вторая');
  await button('Выбрать кампанию: Первая').click();
  await expect(node('#campaign-select option:checked')).toHaveText('Первая');
  await addSession('Запланировать', 'У переправы', 3);
  await addSession('Записать проведённую', 'Зимняя дорога', -14, { prep: 30, play: 60 });
  await expect(node('.tile-1 strong')).toHaveText('1');
  await expect(node('.tile-2 strong')).toHaveText('1');
  await expect(node('.tile-5 strong')).toHaveText('1 ч');

  await page.locator('[popovertarget=bar-more]').click();
  await button('Профиль и настройки').click();
  await node('#profile-sheet-name').fill(oldSheetName);
  await node('#profile-sheet-url').fill(demoSheet);
  await button('Сохранить ссылку').click();
  await expect(node('#profile-feedback')).toHaveText('Ссылка сохранена в этой кампании.');
  await page.keyboard.press('Escape');

  await button('Открыть мастерскую').click();
  await node('#note-text').fill('Дозор у воды.');
  await button('Сохранить заметку').click();
  await expect.poll(async () => {
    const state = await read();
    return state.profiles[state.context.campaign].notes.scenes[0];
  }).toBe('Дозор у воды.');

  await button('Главная').click();
  await button('К инициативе').click();
  await button('Добавить участника').click();
  await node('#fighter-name').fill('Дозорный');
  await page.getByLabel('Максимум ОЗ').fill('25');
  await button('Добавить в бой').click();
  await button('Начать бой').click();
  if (!reference) await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await button('Следующий ход').click();
  await expect(node('.turn-card .eyebrow')).toContainText('Раунд 2');
  await changeHp(-6);
  await hp('19 / 25 ОЗ');
  await button('Главная').click();
}

async function verifyArt(local) {
  const {art}=await page.evaluate(()=>window.workshop.load());
  const expected=[art.play,art.workshop].map(image=>[true,String(local||Boolean(image.themes&&image.url))]);
  await expect.poll(() => node('.portal .art').evaluateAll(imgs =>
    imgs.map(img => [img.naturalWidth > 0, img.dataset.local]))).toEqual(expected);
  if (!local) return;
  await button('Настройки').click();
  await button('Фоны главной').click();
  await expect(node('#art-options')).toContainText('jorge-jacinto-dark-fantasy-ruins-ii.jpg');
  await expect(node('#art-options')).toContainText('jorge-jacinto-the-tower-by-jjcanvas.jpg');
  await node('[data-slot=play][data-op=fallback]').click();
  await expect(node('.portal.warm img')).toHaveAttribute('data-local', 'false');
  await node('[data-slot=play][data-op=preview]').click();
  await expect(node('.portal.warm img')).toHaveAttribute('data-local', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

async function windowSize(width, height) {
  await app.evaluate(({ BrowserWindow }, [width, height]) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setPosition(0, 0);
    window.setContentSize(width, height);
  }, [width, height]);
  // The host window manager can retile the native window after it opens.
  await page.setViewportSize({ width, height });
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height]);
}

const assertRunning = active => expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', String(active));

async function exerciseProfile() {
  await app.evaluate(({ shell }) => {
    globalThis.browserCalls = [];
    shell.openExternal = async url => { globalThis.browserCalls.push(url); };
  });
  const browserCalls = () => app.evaluate(() => globalThis.browserCalls);
  const openProfile = button('Профиль и настройки');
  await page.locator('[popovertarget=bar-more]').click();
  await openProfile.focus();
  await page.keyboard.press('Enter');
  await expect(node('#profile')).toBeVisible();
  await expect(node('#profile-campaign')).toHaveText('Кампания «Первая»');
  await expect(node('.profile-ttg-status')).toHaveText('Листы открываются в браузере. Данные не синхронизируются.');
  await button('Открыть листы TTG Club').click();
  await expect.poll(browserCalls).toEqual([ttgPage]);
  await node('#profile-name').fill('Мастер тестовой кампании');
  await button('Сохранить имя').click();
  await expect(node('#profile-feedback')).toHaveText('Имя сохранено на этом компьютере.');
  await node('#profile-sheet-name').fill('Тестовый лист');
  await node('#profile-sheet-url').fill('https://example.com/tools/character-sheet/shared/no');
  await button('Сохранить ссылку').click();
  await expect(node('#profile-error')).toContainText('полученную через «Поделиться»');
  await expect(node('#profile-sheet-links li')).toHaveCount(2);
  assert.deepEqual(await browserCalls(), [ttgPage]);
  await node('#profile-sheet-url').fill(demoSheet);
  await button('Сохранить ссылку').click();
  await expect(node('#profile-feedback')).toHaveText('Ссылка сохранена в этой кампании.');
  await expect(node('#profile-sheet-links li')).toHaveCount(2);
  await button('Открыть лист: Тестовый лист').click();
  await expect.poll(browserCalls).toEqual([ttgPage, demoSheet]);
  await page.keyboard.press('Escape');
  await expect(node('#profile')).toBeHidden();
  await expect(page.locator('[popovertarget=bar-more]')).toBeFocused();
  await assertRunning(true);
  await hp('19 / 25 ОЗ');
  await expect(node('.turn-card .eyebrow')).toContainText('Раунд 2');
}

const partyCard = name => node('.party-member').filter({ has: page.getByRole('heading', { name, exact: true }) });

async function addPartyMember(name, fields = {}) {
  await button('Добавить персонажа').click();
  await page.getByLabel('Имя персонажа').fill(name);
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
}

async function exerciseParty() {
  await button('Группа').focus();
  await page.keyboard.press('Enter');
  await expect(node('.party-panel')).toContainText('пока нет персонажей');
  await addPartyMember('Эла', {
    Игрок: 'Катя', Класс: 'Следопыт', Уровень: '5', КД: '15', 'Макс. ОЗ': '33',
    'Пассивная Внимательность': '16', Навыки: 'Внимательность, Природа',
    Языки: 'Общий, эльфийский', Инструменты: 'Травника', Заметки: 'Смотрит первой.'
  });
  await node('#party-link').selectOption({ label: oldSheetName });
  const linkId = Number(await node('#party-link').inputValue());
  await button('Сохранить персонажа').click();
  await expect(partyCard('Эла')).toContainText('Катя');
  await expect(partyCard('Эла')).toContainText('Следопыт');
  await expect(partyCard('Эла').locator('.party-numbers dd, .party-lists dd')).toHaveText(['5', '15', '33', '16', 'Внимательность, Природа', 'Общий, эльфийский', 'Травника']);
  await expect(partyCard('Эла')).toContainText('Смотрит первой.');
  await app.evaluate(({ shell }) => {
    globalThis.partyBrowserCalls = [];
    shell.openExternal = async url => { globalThis.partyBrowserCalls.push(url); };
  });
  await partyCard('Эла').getByRole('button', { name: 'Лист TTG' }).click();
  await expect.poll(() => app.evaluate(() => globalThis.partyBrowserCalls)).toEqual([demoSheet]);

  await addPartyMember('Орн', { Уровень: '3', Языки: 'общий, гномий', Навыки: 'внимательность, Атлетика', Инструменты: 'травника' });
  await expect(node('#party-link option')).toHaveCount(1);
  await button('Сохранить персонажа').click();
  await expect(partyCard('Орн')).toBeVisible();
  const duplicate = await page.evaluate(async ttgLinkId => {
    const api = window.workshop;
    const { state } = await api.load();
    try {
      await api.act({ type: 'save-party-member', campaignId: state.context.campaign, id: null, fields: { name: 'Дубль', ttgLinkId } });
      return '';
    } catch (error) {
      return error.message;
    }
  }, linkId);
  assert.match(duplicate, /уже привязан/);

  await addPartyMember('Гость');
  await button('Сохранить персонажа').click();
  await expect(partyCard('Гость').locator('.party-numbers dd')).toHaveText(['—', '—', '—', '—']);
  await expect(node('[data-party-count]')).toHaveText('3');
  await expect(node('[data-party-levels]')).toHaveText('3–5');
  await expect(node('.party-summary > .caption')).toHaveText('Уровень указан у 2 из 3.');
  await expect(node('[data-party-total=skills]')).toHaveText('Атлетика, Внимательность, Природа');
  await expect(node('[data-party-total=languages]')).toHaveText('гномий, Общий, эльфийский');
  await expect(node('[data-party-total=tools]')).toHaveText('Травника');

  await partyCard('Эла').getByRole('button', { name: 'Редактировать' }).click();
  await expect(node('#party-link')).toHaveValue(String(linkId));
  await page.getByLabel('Уровень', { exact: true }).fill('7');
  await button('Сохранить персонажа').click();
  await expect(node('[data-party-levels]')).toHaveText('3–7');
  const remove = partyCard('Орн').getByRole('button', { name: 'Удалить', exact: true });
  await remove.click();
  await expect(node('#entry-title')).toHaveText('Удалить персонажа из группы?');
  await button('Отмена').click();
  await expect(partyCard('Орн')).toBeVisible();
  await remove.click();
  await button('Удалить персонажа').click();
  await expect(partyCard('Орн')).toHaveCount(0);
  await expect(node('[data-party-count]')).toHaveText('2');
  await expect(node('[data-party-levels]')).toHaveText('7');
  await assertRunning(true);
}

async function chooseJson(filename) {
  await app.evaluate(({ dialog }, selected) => {
    dialog.showOpenDialog = async () => ({ canceled: selected === null, filePaths: selected ? [selected] : [] });
  }, filename);
}

async function exerciseTtgImport() {
  const importButton = button('Импорт из JSON');
  const editEla = partyCard('Эла').getByRole('button', { name: 'Обновить из JSON' });
  await chooseJson(null);
  await importButton.click();
  await expect(node('#entry-dialog')).toBeHidden();

  await chooseJson(ttgFixture);
  await importButton.click();
  await expect(node('#entry-title')).toHaveText('Проверка импорта из JSON');
  await expect(node('.party-preview').first()).toContainText('Воин + Плут');
  await expect(partyCard('Корвин')).toHaveCount(0);
  await button('Отмена').click();
  await expect(partyCard('Корвин')).toHaveCount(0);
  await importButton.click();
  await button('Импортировать персонажа').click();
  const corvin = partyCard('Корвин');
  await expect(corvin.locator('.party-numbers dd')).toHaveText(['4', '19', '27', '12']);
  await expect(corvin.locator('.party-passives-extra dd')).toHaveText(['10', '10']);
  await corvin.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(corvin.locator('.party-skill-table tr').filter({ hasText: 'Скрытность' }).locator('td')).toHaveText(['+6', '16']);
  await expect(corvin.locator('.party-ability-table tr').filter({ hasText: 'Сила' }).locator('td')).toHaveText(['8', '-1', '+1']);
  await expect(corvin.locator('.party-ability-table tr').filter({ hasText: 'Интеллект' }).locator('td')).toHaveText(['10', '0', '0']);
  await importButton.click();
  await expect(node('#error')).toContainText('уже есть в группе');
  await expect(corvin).toHaveCount(1);
  const guest = partyCard('Гость');
  await guest.getByRole('button', { name: 'Редактировать' }).click();
  await page.locator('#entry-dialog').getByText('Указать характеристики, навыки и спасброски', { exact: true }).click();
  await page.getByLabel('Анализ: пассивное', { exact: true }).fill('10');
  await button('Сохранить персонажа').click();
  await expect(node('[data-party-passive=investigation]')).toContainText('Гость, Корвин');
  await node('.party-passive-report summary').click();
  await expect(node('.party-passive-table tbody tr').filter({ hasText: 'Гость' }).locator('td.is-best')).toHaveText(['10']);
  await guest.getByRole('button', { name: 'Редактировать' }).click();
  await page.getByLabel('Учитывать в сводке пассивных показателей').uncheck();
  await button('Сохранить персонажа').click();
  await expect(node('[data-party-passive=investigation]')).not.toContainText('Гость');

  const synthetic = path.join(dataDir, 'update-ttg.json');
  fs.writeFileSync(synthetic, JSON.stringify({
    id: '5ea05151-2c2d-4ed1-8d81-b906734764c2', name: 'Эла', avatarUrl: null, level: 8
  }));
  await chooseJson(synthetic);
  await editEla.click();
  await expect(node('#entry-title')).toHaveText('Проверка обновления из JSON');
  await expect(node('.party-preview tr').filter({ hasText: 'Уровень' }).locator('td')).toHaveText(['7', '8']);
  await page.keyboard.press('Escape');
  await expect(partyCard('Эла').locator('.party-numbers dd').first()).toHaveText('7');
  await editEla.click();
  await button('Применить изменения').click();
  await expect(partyCard('Эла').locator('.party-numbers dd')).toHaveText(['8', '15', '33', '16']);
  await expect(partyCard('Эла')).toContainText('Катя');
  await expect(partyCard('Эла')).toContainText('Смотрит первой.');
  await expect(partyCard('Эла').getByRole('button', { name: 'Лист TTG' })).toBeVisible();
  await expect(node('[data-party-count]')).toHaveText('3');

  const wrong = path.join(dataDir, 'wrong-ttg.json');
  fs.writeFileSync(wrong, JSON.stringify({
    id: '9a00551f-c13a-4bfc-a0bc-73576732e2ce', name: 'Эла', avatarUrl: null, level: 10
  }));
  await chooseJson(wrong);
  await editEla.click();
  await expect(node('#error')).toContainText('другому персонажу TTG Club');
  await expect(partyCard('Эла').locator('.party-numbers dd').first()).toHaveText('8');

  for (const [label, body, message] of [
    ['broken', '{"name":', 'прочитать как JSON'],
    ['html', '<html><body>state</body></html>', 'прочитать как JSON'],
    ['wrong-shape', '{"name":"Чужой формат"}', 'не соответствует JSON-экспорту'],
    ['too-large', Buffer.alloc(2 * 1024 * 1024 + 1), 'размером до 2 МБ']
  ]) {
    const invalid = path.join(dataDir, `${label}.json`);
    fs.writeFileSync(invalid, body);
    await chooseJson(invalid);
    await importButton.click();
    await expect(node('#error')).toContainText(message);
    await expect(node('#entry-dialog')).toBeHidden();
  }
  await assertRunning(true);
}

async function exerciseTimer(campaignId) {
  await expect(node('#work-timer')).toBeHidden();
  await button('Открыть мастерскую').click();
  await expect(node('#timer-label')).toHaveText('Таймер подготовки');
  await assertRunning(false);
  await expect(node('#timer-clock')).toHaveText('00:00:00');
  await node('#timer-toggle').focus();
  await page.keyboard.press('Space');
  await assertRunning(true);
  await expect(node('#timer-clock')).not.toHaveText('00:00:00');
  assert.equal(storedTime(campaignId, 'prep'), 0);
  await expect.poll(() => storedTime(campaignId, 'prep'), { timeout: 17_000 }).toBeGreaterThan(0);

  await checkQuickRules(page, expect);
  await exerciseParty();
  await exerciseTtgImport();
  await exerciseShared(app, page, expect, JSON.parse(fs.readFileSync(ttgFixture, 'utf8')));
  const prepBefore = (await timing()).totals[campaignId].prep;
  await button('На игре').click();
  await assertRunning(true);
  await expect(node('#timer-label')).toHaveText('Таймер подготовки');
  await node('#timer-toggle').click();
  await expect(node('#timer-label')).toHaveText('Таймер игры');
  await assertRunning(false);
  await hp('19 / 25 ОЗ');
  await expect(node('.turn-card .eyebrow')).toContainText('Раунд 2');
  assert(storedTime(campaignId, 'prep') >= prepBefore);
  assert.equal(storedTime(campaignId, 'play'), 0);
  await node('#timer-toggle').click();
  await assertRunning(true);
  await button('Сцена').click();
  await assertRunning(true);
  await button('Бой').click();
  await assertRunning(true);
  await checkQuickRules(page, expect);
  await expect(node('.turn-card .eyebrow')).toContainText('Раунд 2');
  await hp('19 / 25 ОЗ');
  await windowSize(1366, 768);
  const layout = await page.evaluate(() => {
    const surface = document.querySelector('#app-surface').getBoundingClientRect();
    const dock = document.querySelector('#work-timer').getBoundingClientRect();
    return surface.bottom <= dock.top && dock.bottom <= innerHeight;
  });
  assert(layout, 'The timer dock uses its own row below the scroll area');
  await button('Следующий ход').focus();
  await page.keyboard.press('Slash');
  await expect(node('#search')).toBeVisible();
  await expect(node('#timer-clock')).not.toHaveText('00:00:00');
  await assertRunning(true);
  await page.keyboard.press('Escape');
  await expect(node('#search')).toBeHidden();

  await exerciseProfile();
  await exerciseReference(app, page, expect);
  await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('suspend'); });
  await assertRunning(false);
  const beforeSleep = storedTime(campaignId, 'play');
  assert(beforeSleep >= 1000);
  await page.waitForTimeout(1250);
  await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume'); });
  await assertRunning(false);
  assert.equal(storedTime(campaignId, 'play'), beforeSleep);

  await node('#timer-toggle').click();
  await assertRunning(true);
  await expect.poll(async () => (await timing()).totals[campaignId].play).toBeGreaterThan(beforeSleep + 1000);
  await node('#timer-toggle').click();
  await assertRunning(false);
  const paused = storedTime(campaignId, 'play');
  await page.waitForTimeout(1200);
  assert.equal(storedTime(campaignId, 'play'), paused);

  await node('#timer-toggle').click();
  await assertRunning(true);
  await button('Главная').click();
  await expect(node('#work-timer')).toBeHidden();
  await expect(node('.timer-paused')).toContainText('Таймеры на паузе');
  assert.equal((await timing()).running, null);
  assert(storedTime(campaignId, 'play') >= paused);
  for (const scope of ['campaign', 'setting', 'system']) {
    await node('#stats-scope').selectOption(scope);
    await expect(node('.tile-1 strong')).toHaveText('1');
    await expect(node('.tile-2 strong')).toHaveText('1');
    await expect(node('.tile-4 strong')).toHaveText(/^30 мин \d+ с$/);
    await expect(node('.tile-5 strong')).toHaveText(/^1 ч \d+ с$/);
  }
}

async function searchAndRelease() {
  await button('Продолжить сеанс').click();
  await hp('19 / 25 ОЗ');
  await button('Следующий ход').focus();
  await page.keyboard.press('Slash');
  await node('#query').fill('морской лед');
  await expect(node('#results .result')).toContainText('Пролив');
  await page.keyboard.press('Escape');
  await expect(node('#search')).toBeHidden();
  await expect(button('Следующий ход')).toBeFocused();
  await hp('19 / 25 ОЗ');

  const hold = button('Удержать для сброса');
  await hold.scrollIntoViewIfNeeded();
  const box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(hold).toHaveClass(/holding/);
  await page.waitForTimeout(140);
  await page.mouse.up();
  await expect(hold).not.toHaveClass(/holding/);
  await page.waitForTimeout(1120);
  await hp('19 / 25 ОЗ');
  await hold.focus();
  await page.keyboard.press('Space');
  await expect(hold).not.toHaveClass(/holding/);
  await page.waitForTimeout(1120);
  await hp('19 / 25 ОЗ');
}

async function run() {
  tools();
  await open(reference || project);
  await windowSize(1366, 768);
  await verifyArt(false);
  await seedScenario();
  await close();
  const previous = storedRow();

  await open(project);
  assert.deepEqual(storedRow(), previous);
  await verifyArt(false);
  await expect(node('#campaign-select option:checked')).toHaveText('Первая');
  await expect(node('.tile-1 strong')).toHaveText('1');
  const firstContext = (await read()).context;
  const first = firstContext.campaign;
  const covers = await exerciseCards({ app, page, expect, dataDir, addContext, addCampaign, firstContext });
  await exerciseTimer(first);
  await searchAndRelease();
  await changeHp(2);
  await hp('21 / 25 ОЗ');
  await button('Главная').click();
  await button('Выбрать кампанию: Вторая').click();
  await expect(node('#campaign-select option:checked')).toHaveText('Вторая');
  await expect(node('.tile-1 strong')).toHaveText('0');
  await expect(node('.tile-4 strong')).toHaveText('—');
  const second = (await read()).context.campaign;
  await button('Открыть мастерскую').click();
  await expect(node('#timer-clock')).toHaveText('00:00:00');
  await button('Группа').click();
  await expect(node('.party-panel')).toContainText('пока нет персонажей');
  await addPartyMember('Проверка изоляции');
  await expect(node('#party-link option')).toHaveCount(1);
  await button('Отмена').click();
  await page.locator('[popovertarget=bar-more]').click();
  await button('Профиль и настройки').click();
  await expect(node('#profile-campaign')).toHaveText('Кампания «Вторая»');
  await expect(node('#profile-empty-links')).toBeVisible();
  assert.match(await page.evaluate(async () => {
    const api = window.workshop;
    const { state } = await api.load();
    try {
      await api.profile({ type: 'open-link', campaignId: state.context.campaign, id: 1 });
    } catch (error) {
      return error.message;
    }
    return '';
  }), /Ссылка не найдена в этой кампании/);
  await button('Настроить фоны главной').click();
  await expect(node('#background-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await node('#timer-toggle').click();
  await expect(node('#timer-clock')).not.toHaveText('00:00:00');
  await close();
  assert(storedTime(second, 'prep') >= 1000);
  assert.equal(storedTime(second, 'play'), 0);
  const firstPlay = storedTime(first, 'play');

  await open(project);
  await expect(node('#campaign-select option:checked')).toHaveText('Вторая');
  await button('Карточка кампании: Вторая').click();
  await expect(node('#context-card')).toContainText('Течение Пролива');
  await expect(node('#context-card')).toContainText('Темп второй');
  await expect(node('#context-card-image')).toHaveAttribute('src', covers.secondCover);
  await button('Закрыть карточку').click();
  await expect(node('.tile-4 strong')).toHaveText(/^\d+ с$/);
  assert.equal((await timing()).running, null);
  await button('Выбрать кампанию: Первая').click();
  await expect(node('#campaign-select option:checked')).toHaveText('Первая');
  assert.equal(storedTime(first, 'play'), firstPlay);
  await button('Карточка сеттинга: Пролив').click();
  await expect(node('#context-card-image')).toHaveAttribute('src', covers.settingCover);
  await button('Закрыть карточку').click();
  await button('Карточка кампании: Первая').click();
  await expect(node('#context-card-image')).toHaveAttribute('src', covers.firstCover);
  await button('Закрыть карточку').click();
  await page.locator('[popovertarget=bar-more]').click();
  await button('Профиль и настройки').click();
  await expect(node('#profile-name')).toHaveValue('Мастер тестовой кампании');
  await expect(button('Открыть лист: Тестовый лист')).toBeVisible();
  await page.keyboard.press('Escape');
  await button('Открыть мастерскую').click();
  await button('Группа').click();
  await expect(node('[data-party-levels]')).toHaveText('4–9');
  await expect(partyCard('Гость')).toBeVisible();
  await expect(partyCard('Эла').getByRole('button', { name: 'Лист TTG' })).toBeVisible();
  await expect(partyCard('Эла')).toContainText('Смотрит первой.');
  await expect(partyCard('Корвин').locator('.party-numbers dd')).toHaveText(['4', '19', '27', '12']);
  await expect(partyCard('Фарра').locator('.party-numbers dd')).toHaveText(['9', '19', '27', '13']);
  await expect(partyCard('Гость')).toContainText('Вне сводки');
  await partyCard('Фарра').locator('summary').click();
  await expect(partyCard('Фарра').locator('.party-skill-table tr').filter({ hasText: 'Скрытность' }).locator('td')).toHaveText(['+8', '18']);
  await expect(partyCard('Фарра')).toContainText('Сохранить эту заметку.');
  await expect(partyCard('Фарра').getByRole('button', { name: 'Обновить из TTG' })).toBeVisible();
  await button('Главная').click();
  await addContext('Добавить систему', 'Создать систему', 'Система без кампаний', '1');
  await page.locator('[popovertarget=bar-more]').click();
  await button('Профиль и настройки').click();
  await expect(node('#profile-campaign')).toContainText('Выберите кампанию');
  await expect(node('#profile-campaign-links')).toBeHidden();
  await page.keyboard.press('Escape');
  await node('#system-select').selectOption(firstContext.system);
  await node('#setting-select').selectOption(firstContext.setting);
  await node('#campaign-select').selectOption(firstContext.campaign);
  await close();
  if (ogmaDir) {
    await open(project, [`--ogma-dir=${ogmaDir}`]);
    await verifyArt(true);
    await button('Продолжить сеанс').click();
    await hp('21 / 25 ОЗ');
    await close();
  }
  await open(reference || project);
  await expect(node('#campaign-select option:checked')).toHaveText('Первая');
  await expect(node('.tile-5 strong')).toContainText('1 ч');
  await button('Продолжить сеанс').click();
  await hp('21 / 25 ОЗ');
  await button('Мастерская').click();
  await button('Группа').click();
  await expect(partyCard('Корвин')).toBeVisible();
  await expect(partyCard('Эла')).toContainText('Смотрит первой.');
  if (reference) {
    await expect(partyCard('Корвин').locator('.party-numbers dd')).toHaveText(['4', '19', '27', '12']);
    await partyCard('Корвин').getByRole('button', { name: 'Редактировать' }).click();
    await page.getByLabel('Заметки', { exact: true }).fill('Сохранено в 0.2.8.');
    await button('Сохранить персонажа').click();
    await expect(partyCard('Корвин')).toContainText('Сохранено в 0.2.8.');
  }
  const rolledBack = await read();
  assert.equal(rolledBack.settings.find(item => item.id === firstContext.setting).specialRules[0].name, 'Течение Пролива');
  assert.equal(rolledBack.campaigns.find(item => item.id === firstContext.campaign).specialRules[0].name, 'Темп первой');
  await close();
  if (reference) {
    await open(project);
    await button('Карточка кампании: Первая').click();
    await expect(node('#context-card')).toContainText('Темп первой');
    await expect(node('#context-card-image')).toHaveAttribute('src', covers.firstCover);
    await button('Закрыть карточку').click();
    await button('Открыть мастерскую').click();
    await button('Группа').click();
    await expect(partyCard('Эла')).toBeVisible();
    await expect(node('[data-party-count]')).toHaveText('4');
    await partyCard('Корвин').locator('summary').click();
    await expect(partyCard('Корвин').locator('.party-skill-table tr').filter({ hasText: 'Скрытность' }).locator('td')).toHaveText(['+6', '16']);
    await expect(partyCard('Корвин').getByText('Сохранено в 0.2.8.')).toBeVisible();
    await close();
  }
  assert.deepEqual(errors, []);
  console.log('Проверены таймеры, запись по интервалу, выход, переключения режимов и кампаний, поиск и события сна.');
  console.log('Статистика выросла, количество сессий прежнее. При перезапуске таймеры на паузе.');
  console.log('Прошли профили и кампании, журнал, поиск, ход и ОЗ, раннее отпускание сброса.');
  if (ogmaDir) console.log('Прошли два фона Огмы и переключение на встроенный фон.');
  console.log('Проверены профиль, сохранение имени и ссылок после перезапуска, изоляция кампаний и цель открытия в браузере.');
  console.log('Проверены карточки группы, сводка, неполные данные, редактирование и подтверждение удаления, старые ссылки без повторной привязки и сохранность после перезапуска.');
  console.log('Проверены импорт JSON и обновление с предпросмотром, отменой, защитой от дублей и чужого листа, сохранением заметок и отклонением повреждённых файлов.');
  console.log('Проверены КД, раскрытие характеристик, спасбросков и навыков, совпадающие пассивные значения и исключение из сводки.');
  console.log('Проверены пять разделов TTG, страницы, фильтры, карточки, поиск из боя, 429 и отсутствие сети на подставных ответах.');
  console.log('Проверены импорт по публичной ссылке и обновление, 404/429, изоляция, запрет дублирования и сохранение при перезапуске.');
  console.log('Проверены карточки, наследование и удаление правил, независимые обложки, быстрые правила в бою и подготовке, сохранность после отката.');
  if (reference) console.log('Запись версии 2 открывается и обновляется в предыдущей и текущей сборках.');
}

run().then(() => {
  if (process.env.WORKSHOP_KEEP_TEST_FILES) console.log(dataDir);
  else if (path.dirname(fs.realpathSync(dataDir)) === parent) fs.rmSync(dataDir, { recursive: true, force: true });
}).catch(async error => {
  console.error(error);
  await close();
  console.error(`Временный профиль: ${dataDir}`);
  process.exitCode = 1;
});
