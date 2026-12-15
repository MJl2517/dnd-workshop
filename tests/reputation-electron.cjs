const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const previous = process.env.WORKSHOP_REFERENCE;
const data = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-reputation-'));
const errors = [];
let app;
let page;
const node = selector => page.locator(selector);
const button = name => page.getByRole('button', { name, exact: true });
const state = () => page.evaluate(() => window.workshop.load());
const faction = name => node('.rep-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
const openFaction = name => faction(name).getByRole('button', { name: 'Открыть фракцию' }).click();

async function open(project = root) {
  app = await _electron.launch({ executablePath: path.join(project, '.runtime', 'electron.exe'),
    args: [project, '--workshop-data=' + data, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(9000);
  page.on('pageerror', error => { errors.push(error.message); console.error(error); });
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setContentSize(1366, 768);
    window.setFocusable(false);
  });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function close() {
  const active = app;
  app = undefined;
  await active?.close();
}

async function prep(section = 'Репутация') {
  await button('Открыть мастерскую').click();
  await node('.prep-rail').getByRole('button', { name: section, exact: true }).click();
}

async function run() {
  if (previous) { await open(previous); await close(); }
  await open();
  const initial = (await state()).state;
  const id = initial.context.campaign;
  const sibling = initial.campaigns.find(item => item.id !== id && item.settingId === initial.context.setting);
  assert(sibling);

  await prep('NPC');
  await button('Добавить NPC').click();
  await node('#npc-name').fill('Лоцман');
  await node('#entry-form input[value=setting]').check();
  await button('Сохранить NPC').click();
  await expect(button('Открыть NPC Лоцман')).toBeVisible();
  await node('.prep-rail').getByRole('button', { name: 'Репутация', exact: true }).click();
  await expect(node('#reputation-prep')).toContainText('Фракций пока нет');
  await button('Создать фракцию').click();
  await node('[name=name]').fill('Смотрители Врат');
  await node('[name=description]').fill('**Опытный союзник**');
  await node('[name=dm_notes]').fill('Дозорный скрывает карту.');
  await node('#rep-form-tags').fill('Дозор');
  await node('#rep-form-tags').press('Enter');
  await button('Стандартная лестница').click();
  const thresholds = node('[name=rank_threshold]');
  assert.deepEqual(await thresholds.evaluateAll(inputs => inputs.map(input => Number(input.value))), [1, 3, 10, 25, 50]);
  const names = ['Посыльный', 'Страж', 'Магистр', 'Старший', 'Хранитель'];
  for (const [index, title] of names.entries()) await node('[name=rank_title]').nth(index).fill(title);
  await node('[name=rank_benefits]').first().fill('Доступ к причалу');
  await button('Сохранить фракцию').click();
  const wardens = faction('Смотрители Врат');
  await expect(wardens).toBeVisible();
  await expect(wardens).toContainText('До звания «Посыльный» — 1');
  await expect(wardens.getByRole('button', { name: '−1', exact: true })).toBeDisabled();
  await wardens.getByRole('button', { name: '+2', exact: true }).click();
  await node('#rep-reason').fill('Помогли дозору');
  await button('Записать изменение').click();
  await expect(wardens).toContainText('До звания «Страж» — 1');
  await openFaction('Смотрители Врат');
  await expect(node('#reputation-dialog strong').filter({ hasText: 'Опытный союзник' })).toBeVisible();
  await expect(node('.rep-events')).toContainText('Помогли дозору');
  await expect(node('.rep-events')).toContainText('0 → 2');
  await expect(node('.rep-ranks')).toContainText('Доступ к причалу');
  await button('Изменить состав').click();
  await node('[data-rep-choice-search]').fill('лоцман');
  await page.getByRole('checkbox', { name: 'Лоцман' }).check();
  await button('Сохранить связи').click();
  await expect(button('Лоцман')).toBeVisible();
  await page.screenshot({ path: path.join(data, 'reputation.png') });
  await button('Лоцман').click();
  await expect(node('#npc-title')).toHaveText('Лоцман');
  await expect(node('#npc-dialog [data-faction-open]')).toHaveText('Смотрители Врат');
  await button('Изменить связи').click();
  await page.getByRole('checkbox', { name: 'Смотрители Врат' }).uncheck();
  await button('Сохранить связи').click();
  await expect(node('#npc-dialog [data-faction-open]')).toHaveCount(0);
  await button('Закрыть NPC').click();
  await openFaction('Смотрители Врат');
  await button('Архивировать с подтверждением…').click();
  await button('Отмена').click();
  await expect(node('.rep-events')).toContainText('Помогли дозору');
  await button('Архивировать с подтверждением…').click();
  await button('Архивировать фракцию').click();
  await expect(button('Восстановить')).toBeVisible();
  await button('Восстановить').click();
  await expect(node('.rep-events')).toContainText('Помогли дозору');
  await node('#reputation-dialog [data-close]').click();

  const preset = path.join(data, 'catalog.json');
  fs.writeFileSync(preset, JSON.stringify({ schema: 'ogma.reputation.presets.v1', title: 'Пробный каталог', factions: [
    { id: 'mappers', name: 'Картографы', ranks: [{ title: 'Подмастерье', threshold: 1 }] }
  ] }));
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, preset);
  await button('Подгрузить фракции').click();
  await expect(node('#entry-title')).toHaveText('Подгрузить фракции');
  await node('#entry-form [data-rep-pick]').click();
  await page.getByRole('checkbox', { name: /Картографы/ }).check();
  await page.getByRole('switch', { name: 'Запомнить каталог для сеттинга' }).check();
  await button('Добавить выбранные (1)').click();
  await expect(faction('Картографы')).toBeVisible();
  await node('#reputation-prep [data-rep-query]').fill('картограф');
  await expect(wardens).toHaveCount(0);
  await node('#reputation-prep [data-rep-query]').clear();

  await button('На игре').click();
  await button('Бой').click();
  await button('Начать бой').click();
  await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
  await button('Следующий ход').click();
  await node('#timer-toggle').click();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  const battle = (await state()).state.profiles[id].battle;
  await button('Репутация').click();
  await openFaction('Смотрители Врат');
  await expect(node('.rep-events')).toContainText('Помогли дозору');
  await node('#reputation-dialog [data-close]').click();
  await button('Следующий ход').focus();
  await page.keyboard.press('Slash');
  await node('#query').fill('Смотрители Врат');
  await node('#results').getByRole('button', { name: /Смотрители Врат.*Фракция/ }).click();
  await expect(node('#reputation-title')).toHaveText('Смотрители Врат');
  await node('#reputation-dialog [data-close]').click();
  await expect(button('Следующий ход')).toBeFocused();
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual((await state()).state.profiles[id].battle, battle);

  await button('Журнал').click();
  await button('Ссылка на фракцию').click();
  await node('#entry-form [data-choice-id]').filter({ hasText: 'Смотрители Врат' }).click();
  await expect(node('#journal-faction-references [data-faction-open]')).toHaveText('Смотрители Врат');
  await button('Сохранить заметку').click();
  await button('Главная').click();
  await node('#campaign-select').selectOption(sibling.id);
  await prep();
  await expect(node('#reputation-prep')).toContainText('Фракций пока нет');
  await button('Подгрузить фракции').click();
  await button('Локальный JSON').click();
  await expect(page.getByRole('checkbox', { name: /Картографы/ })).toBeVisible();
  await button('Отмена').click();
  await button('Главная').click();
  await button('Добавить сеттинг').click();
  await node('#entry-name').fill('Чужая земля');
  await button('Создать сеттинг').click();
  await node('#campaign-name').fill('Чужая кампания');
  await node('#campaign-form').getByRole('button', { name: 'Создать кампанию' }).click();
  await expect(node('#campaign-select option:checked')).toHaveText('Чужая кампания');
  await prep();
  await expect(node('#reputation-prep')).toContainText('Фракций пока нет');
  await button('Подгрузить фракции').click();
  await expect(page.getByRole('checkbox', { name: /Картографы/ })).toHaveCount(0);
  await button('Отмена').click();
  await button('Главная').click();
  await node('#setting-select').selectOption(initial.context.setting);
  await node('#campaign-select').selectOption(id);
  await close();

  if (previous) {
    await open(previous);
    await button('На игре').click();
    await button('Бой').click();
    await expect(button('Следующий ход')).toBeVisible();
    assert.deepEqual((await state()).state.profiles[id].battle, battle);
    await close();
  }
  await open();
  await prep();
  await openFaction('Смотрители Врат');
  await expect(node('.rep-events')).toContainText('Помогли дозору');
  await button('Архивировать с подтверждением…').click();
  await button('Архивировать фракцию').click();
  await button('Удалить с подтверждением…').click();
  await button('Удалить фракцию').click();
  await expect(node('#reputation-prep').getByRole('heading', { name: 'Смотрители Врат' })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log('Reputation Electron: standard ranks, adjustments and history, Markdown, NPC links, archive/restore/delete, presets, two campaign boundaries, journal, search/round/timer, restart and rollback.', data);
}

run().catch(error => { console.error(error, data); process.exitCode = 1; }).finally(close);
