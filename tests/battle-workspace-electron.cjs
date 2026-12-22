const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const base = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-battle-'));
const errors = [];
let app;
let page;
const button = name => page.getByRole('button', { name, exact: true });
const node = selector => page.locator(selector);
const card = name => page.getByRole('article', { name, exact: true });
const state = () => page.evaluate(async () => {
  const { state } = await window.workshop.load();
  return state.profiles[state.context.campaign];
});

async function open() {
  app = await _electron.launch({ executablePath: path.join(root, '.runtime', 'electron.exe'),
    args: [root, '--workshop-data=' + base, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(7500);
  page.on('pageerror', error => errors.push(error.message));
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1366, 768);
    BrowserWindow.getAllWindows()[0].setFocusable(false);
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function run() {
  await open();
  await page.evaluate(async () => {
    const api = window.workshop;
    const { state } = await api.load();
    const campaignId = state.context.campaign;
    function group(name, side, hp, initiative, extra = {}) {
      return { side, quantity: 1, initiative, block: { name, armor: 14, hp, cr: '1/4', xp: 50, hitDice: '2d6+3' }, ...extra };
    }
    await api.act({ type: 'save-encounter', campaignId, id: null, fields: {
      name: 'Проверка референса', difficulty: 1, levels: [3], groups: [
        group('Тестовый герой', 'player', 28, 13, { alert: true }),
        group('Учебный противник', 'enemy', 10, 9),
        group('Охрана', 'enemy', 12, 8, { grouped: true, quantity: 2, hpMode: 'fixed', hpFixed: 20 }),
        group('Учебный союзник', 'ally', 18, 7)
      ], lair: { name: 'Логово', initiative: 6, notes: 'ГМ: тайный счётчик', visible: false }
    } });
  });
  await button('На игре').click();
  await button('Бой').click();
  await button('Заготовки и бои').click();
  await page.locator('#encounter-dialog').getByRole('button', { name: 'Начать бой', exact: true }).click();
  const preview = node('#entry-form');
  await preview.getByRole('spinbutton', { name: 'Инициатива: Тестовый герой' }).fill('13');
  await preview.getByRole('spinbutton', { name: 'Инициатива: Учебный противник' }).fill('9');
  await preview.getByRole('button', { name: 'Начать бой', exact: true }).click();
  await expect(node('.turn-name')).toHaveText('Тестовый герой');
  let hero = card('Тестовый герой');
  let enemy = card('Учебный противник');
  let guard = card('Охрана 1');
  let ally = card('Учебный союзник');
  await expect(card('Логово')).toContainText('ГМ: тайный счётчик');
  await expect(guard.locator('.hp-value')).toContainText('20 / 20');
  await button('Настроить таймер хода').click();
  await node('#entry-form [name=enabled]').check();
  await node('#entry-form [name=seconds]').fill('60');
  await node('#entry-form [name=skipNpc]').check();
  await node('#entry-form').getByRole('button', { name: 'Сохранить', exact: true }).click();
  await button('Приостановить таймер хода').click();
  const pause = (await state()).battle.clock.paused;
  assert(pause > 55000 && pause <= 60000);

  await hero.getByRole('button', { name: 'Лечение 5: Тестовый герой' }).click({ modifiers: ['Shift'] });
  await expect(hero.locator('.hp-value')).toContainText('+5 врем.');
  await hero.getByRole('button', { name: 'Урон 10: Тестовый герой' }).click();
  await expect(hero.locator('.hp-value')).toContainText('23 / 28');
  await expect(hero.locator('.hp-value')).not.toContainText('врем.');
  await hero.locator('[data-hp-amount]').fill('+4');
  await hero.locator('[data-hp-amount]').press('Enter');
  await expect(hero.locator('.hp-value')).toContainText('27 / 28');

  await enemy.getByRole('button', { name: 'Таймер эффекта', exact: true }).click();
  await button('Испуганный').click();
  await node('#entry-form [name=boundary]').selectOption('start');
  await node('#entry-form [name=visible]').check();
  await button('Добавить состояние').click();
  let effect = enemy.getByText('Испуганный · 1 р.', { exact: true });
  await effect.focus();
  await expect(enemy.getByRole('tooltip')).toContainText('начало хода · Учебный противник · раунд 1');
  await expect(enemy.getByRole('tooltip')).toContainText('Помеха на проверки и атаки');
  await enemy.getByRole('combobox', { name: /Быстрое состояние/ }).selectOption('Ослеплённый');
  await expect(enemy.getByRole('button', { name: 'Снять Ослеплённый', exact: true })).toBeVisible();
  await page.evaluate(() => { document.querySelector('#app-surface').scrollTop = 0; });
  await page.screenshot({path: path.join(base, 'workshop-master.png'), animations: 'disabled'});
  const waiting = app.waitForEvent('window');
  await button('Показать игрокам').click();
  const viewer = await waiting;
  await viewer.setViewportSize({ width: 960, height: 600 });
  await expect(viewer.getByRole('timer')).toContainText('Пауза');
  await expect(viewer.locator('main')).toContainText('Испуганный');
  await expect(viewer.locator('main')).not.toContainText(/Логово|тайный счётчик|10 \/ 10/);
  await viewer.screenshot({path: path.join(base, 'workshop-player.png'), animations: 'disabled'});
  await button('Скрыть от игроков').click();

  const before = (await state()).battle;
  await app.close();
  await open();
  hero = card('Тестовый герой');
  enemy = card('Учебный противник');
  guard = card('Охрана 1');
  ally = card('Учебный союзник');
  effect = enemy.getByText('Испуганный · 1 р.', { exact: true });
  await button('Продолжить сеанс').click();
  assert.deepEqual((await state()).battle, before);
  await expect(button('Продолжить таймер хода')).toBeVisible();
  await button('Следующий ход').focus();
  await page.keyboard.press('ArrowRight');
  await expect(node('.turn-name')).toHaveText('Учебный противник');
  await expect(node('[data-turn-clock]')).toHaveText('Без лимита');
  await expect(effect).toHaveCount(0);
  await expect(enemy.getByRole('button', { name: 'Снять Ослеплённый', exact: true })).toBeVisible();
  await button('Ход назад').click();
  await expect(node('.turn-name')).toHaveText('Тестовый герой');
  await expect(effect).toHaveCount(0);

  let order;
  await guard.locator('.combat-order-tools summary').click();
  await guard.getByRole('button', { name: 'Бросить за группу', exact: true }).click();
  await node('#entry-form [name=mode]').selectOption('advantage');
  await button('Бросить').click();
  order = (await state()).battle.order;
  assert.equal(new Set(order.filter(item => item.name.startsWith('Охрана')).map(item => item.initiative)).size, 1);
  await ally.getByRole('button', { name: 'Сделать активным: Учебный союзник', exact: true }).click();
  await expect(node('.turn-name')).toHaveText('Учебный союзник');
  await button('Завершить раунд').click();
  await expect(node('.turn-card')).toContainText('Раунд 2');

  await enemy.getByRole('button', { name: 'Урон 10: Учебный противник' }).click();
  await expect(enemy).toContainText('Повержен');
  await guard.getByRole('button', { name: 'Сбежал', exact: true }).click();
  await button('Завершить бой').click();
  await node('#entry-form [name=escaped]').selectOption('half');
  await node('#entry-form [name=adjustment]').fill('5');
  await node('#entry-form summary').click();
  await node('#entry-form').getByRole('checkbox', { name: 'Учебный союзник' }).check();
  await expect(node('#combat-xp-preview')).toContainText('80 XP суммарно · 40 XP на получателя');
  await button('Завершить и записать XP').click();
  await expect(node('#entry-title')).toHaveText('Опыт за бой');
  const finished = await state();
  assert.equal(finished.battle, null);
  assert.equal(finished.completedFights[0].xp.share, 40);
  assert.deepEqual(errors, []);
  console.log('Electron: manual initiative, grouped rolls, Alert swap, lair privacy, temporary HP, heal, exact effect expiry, keyboard, clock pause and restart, public viewer, XP and log.', base);
}

async function runPets() {
  await open();
  await page.evaluate(async () => {
    const api = window.workshop;
    const { state } = await api.load();
    await api.act({ type: 'save-party-member', campaignId: state.context.campaign, id: null,
      fields: { name: 'Лира', level: 2, maxHp: 24, armorClass: 16 } });
  });
  const member = () => node('.party-member').filter({ hasText: 'Лира' });
  const selectPrep = name => node('.prep-rail').getByRole('button', { name, exact: true }).click();
  const wakeBattle = () => button('На игре').click();
  const label = () => node('.turn-name');
  const sequence = () => node('.combat-cards .fighter').allTextContents();
  async function fillPet(name, hp = 8, speed = 30, armor = 13) {
    for (const [field, value] of Object.entries({ name, hp, speed, armor })) {
      await node(`#entry-form [name=${field}]`).fill(String(value));
    }
  }
  await button('Мастерская').click();
  await selectPrep('Группа');
  await member().getByRole('button', { name: 'Добавить питомца' }).click();
  await fillPet('Шип');
  await button('Сохранить питомца').click();
  await expect(member()).toContainText('Шип');
  await selectPrep('Энкаунтеры');
  await button('Новый энкаунтер').click();
  await node('#encounter-editor [name=name]').fill('Путь со стаей');
  await button('Добавить героев из группы').click();
  await page.getByRole('checkbox', { name: /^Лира/ }).check();
  await button('Добавить выбранных').click();
  await node('[data-quick-query]').fill('Wolf');
  await button('Добавить Wolf').click();
  await expect(node('#encounter-editor [data-enc-budget]')).toContainText('Низкая 100 XP');
  const groups = node('.encounter-group');
  for (const group of await groups.all()) {
    await group.locator('summary').click();
    await group.locator('[name=initiative]').fill('16');
  }
  await button('Сохранить').click();
  await selectPrep('Группа');
  await member().getByRole('button', { name: 'Добавить питомца' }).click();
  await fillPet('Пернатый', 6, 40);
  await button('Сохранить питомца').click();
  await wakeBattle();
  await button('Бой').click();
  await button('Заготовки и бои').click();
  await page.locator('#encounter-dialog').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await expect(node('#entry-form')).toContainText('Шип · сразу после хозяина');
  await expect(node('#entry-form')).toContainText('Пернатый · сразу после хозяина');
  await expect(node('#entry-form').getByRole('spinbutton')).toHaveCount(2);
  await node('#entry-form').getByRole('spinbutton', { name: 'Инициатива: Лира' }).fill('18');
  await node('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  assert.deepEqual(await sequence(), ['Лира', 'Шип', 'Пернатый', 'Wolf']);
  await expect(label()).toHaveText('Лира');
  await page.screenshot({path: path.join(base, 'workshop-pets.png'), animations: 'disabled'});
  for (const actor of ['Шип', 'Пернатый', 'Wolf', 'Лира']) {
    await button('Следующий ход').click();
    await expect(label()).toHaveText(actor);
  }
  await expect(node('.turn-card')).toContainText('Раунд 2');
  await card('Шип').getByRole('button', { name: 'Урон 5: Шип' }).click();
  await card('Шип').getByRole('button', { name: 'Лечение 1: Шип' }).click();
  await expect(card('Шип').locator('.hp-value')).toContainText('4 / 8');
  await expect(card('Лира').locator('.hp-value')).toContainText('24 / 24');

  await card('Лира').locator('.combat-order-tools summary').click();
  await card('Лира').getByRole('button', { name: 'Опустить в порядке', exact: true }).click();
  assert.deepEqual(await sequence(), ['Wolf', 'Лира', 'Шип', 'Пернатый']);
  await expect(label()).toHaveText('Лира');
  await card('Лира').getByRole('button', { name: 'Поднять в порядке', exact: true }).click();
  assert.deepEqual(await sequence(), ['Лира', 'Шип', 'Пернатый', 'Wolf']);

  const opened = app.waitForEvent('window');
  await button('Показать игрокам').click();
  const display = await opened;
  await expect(display.locator('main')).toContainText('Шип');
  await card('Лира').getByRole('button', { name: 'Скрыть', exact: true }).click();
  await expect(display.locator('main')).not.toContainText(/Лира|Шип|Пернатый/);
  await card('Лира').getByRole('button', { name: 'Раскрыть', exact: true }).click();
  await card('Пернатый').getByRole('button', { name: 'Раскрыть карточку: Пернатый' }).click();
  await card('Пернатый').getByRole('button', { name: 'Скрыть', exact: true }).click();
  await expect(display.locator('main')).toContainText('Шип');
  await expect(display.locator('main')).not.toContainText('Пернатый');
  assert(!(await display.locator('main').innerHTML()).includes('ownerId'));
  await button('Скрыть от игроков').click();
  await card('Лира').getByRole('button', { name: 'Добавить питомца' }).click();
  await fillPet('Тень', 10, 20, 12);
  await node('#entry-form').getByRole('button', { name: 'Добавить питомца' }).click();
  assert.deepEqual(await sequence(), ['Лира', 'Шип', 'Пернатый', 'Тень', 'Wolf']);
  await card('Тень').getByRole('button', { name: 'Раскрыть карточку: Тень' }).click();
  await card('Тень').getByRole('button', { name: 'Снять с боя…' }).click();
  await button('Снять с боя').click();
  assert.deepEqual(await sequence(), ['Лира', 'Шип', 'Пернатый', 'Wolf']);

  const battle = (await state()).battle;
  await button('Мастерская').click();
  await selectPrep('Группа');
  await expect(member()).not.toContainText('Тень');
  await member().getByRole('button', { name: 'Изменить питомца: Пернатый' }).click();
  await fillPet('Крыло', 9, 45, 14);
  await button('Сохранить питомца').click();
  await member().getByRole('button', { name: 'Изменить питомца: Крыло' }).click();
  await button('Снять питомца…').click();
  await button('Снять питомца').click();
  await expect(member()).not.toContainText('Крыло');
  await member().getByRole('button', { name: 'Изменить питомца: Шип' }).click();
  await node('#entry-form [name=participates]').uncheck();
  await button('Сохранить питомца').click();
  await expect(member()).toContainText('Вне боя');
  await member().getByRole('button', { name: 'Добавить питомца' }).click();
  await fillPet('Сокол');
  await node('#entry-form [name=independent]').check();
  await node('#entry-form [name=petBonus]').fill('3');
  await button('Сохранить питомца').click();
  await wakeBattle();
  assert.deepEqual((await state()).battle, battle);
  await app.close();
  await open();
  await button('Продолжить сеанс').click();
  assert.deepEqual((await state()).battle, battle);
  await expect(card('Шип').locator('.hp-value')).toContainText('4 / 8');
  await button('Заготовки и бои').click();
  await node('#encounter-dialog').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await expect(node('#entry-form')).not.toContainText('Шип');
  const falcon = node('[data-init-row]').filter({hasText:'Сокол'});
  await falcon.locator('[data-init-roll]').click();
  await expect(falcon.locator('.initiative-dice')).toContainText('+ 3');
  await falcon.locator('[data-init-total]').fill('23');
  await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await node('#entry-form [name=confirmReplace]').fill('ДА');
  await node('#entry-form').getByRole('button', { name: 'Подтвердить', exact: true }).click();
  await expect(card('Сокол')).toBeVisible();
  await expect(card('Шип')).toHaveCount(0);
  assert.equal((await sequence())[0],'Сокол');
  await card('Сокол').getByRole('button',{name:'Раскрыть карточку: Сокол'}).click();
  await card('Сокол').locator('.combat-order-tools summary').click();
  await card('Сокол').locator('[data-fighter-move="1"]').click();
  assert.equal((await sequence())[1],'Сокол');
  await expect(card('Пернатый')).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log('Electron: Group CRUD, late-linked pets, one initiative, stable owner movement, round, separate HP, hidden owner and pet, live-only addition/removal and restart.', base);
}

(process.argv.includes('--pets') ? runPets() : run())
  .catch(error => { console.error(error, base); process.exitCode = 1; }).finally(() => app?.close());
