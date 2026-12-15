const assert = require('node:assert/strict');

const link = 'https://new.ttg.club/tools/character-sheet/shared/workshop-share-fixture';
const title = 'Фарра';

module.exports = async function exerciseShared(app, page, expect, sample) {
  await app.evaluate((_electron, sheet) => {
    const state = globalThis.sharedCheck = { calls: [], mode: 'missing' };
    const id = 'a50a987b-6e5c-4246-862b-6cab2ca2ed4c';
    globalThis.fetch = async (input, options) => {
      state.calls.push({ url: String(input), method: options.method, credentials: options.credentials, redirect: options.redirect, headers: options.headers });
      if (state.mode === 'missing') return new Response('', { status: 404 });
      if (state.mode === 'rate') return new Response('', { status: 429, headers: { 'Retry-After': '1' } });
      if (state.mode === 'offline') throw new TypeError('offline');
      const sourceId = state.mode === 'wrong' ? 'c910ed06-4ce8-4705-9918-19b03b496154' : id;
      const data = state.mode === 'first'
        ? { ...sheet, name: 'Фарра', avatarUrl: 'https://example.com/fixture.png', level: 6 }
        : { name: 'Фарра', level: 9 };
      return Response.json({ id: sourceId, name: 'Фарра', data });
    };
  }, sample);
  const button = name => page.getByRole('button', { name, exact: true });
  const input = page.getByLabel('Ссылка «Поделиться»');
  const error = page.locator('#entry-dialog .inline-error');
  const card = page.locator('.party-member').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const mode = value => app.evaluate((_electron, status) => { globalThis.sharedCheck.mode = status; }, value);
  const calls = () => app.evaluate(() => globalThis.sharedCheck.calls);

  await button('Импорт по ссылке TTG').click();
  await input.fill('https://example.com/tools/character-sheet/shared/workshop-share-fixture');
  await button('Загрузить для проверки').click();
  await expect(error).toContainText('полученную через «Поделиться»');
  assert.equal((await calls()).length, 0);
  await input.fill(link);
  await button('Загрузить для проверки').click();
  await expect(error).toContainText('Лист по этой ссылке недоступен');
  await mode('rate');
  await button('Загрузить для проверки').click();
  await expect(error).toContainText('ограничил частоту');
  await page.waitForTimeout(1100);
  await mode('offline');
  await button('Загрузить для проверки').click();
  await expect(error).toContainText('TTG Club недоступен');
  await mode('first');
  await button('Загрузить для проверки').click();
  await expect(page.locator('#entry-title')).toHaveText('Проверка импорта из TTG');
  await expect(card).toHaveCount(0);
  await button('Отмена').click();
  await expect(card).toHaveCount(0);
  await button('Импорт по ссылке TTG').click();
  await input.fill(link);
  await button('Загрузить для проверки').click();
  await button('Импортировать персонажа').click();
  await expect(card.locator('.party-numbers dd')).toHaveText(['6', '19', '27', '13']);
  const cardId = await card.getAttribute('data-party-member');
  await expect(card.getByRole('button', { name: 'Лист TTG', exact: true })).toBeVisible();
  await button('Импорт по ссылке TTG').click();
  await input.fill(link);
  await button('Загрузить для проверки').click();
  await expect(error).toContainText('Ссылка уже привязана');
  await input.fill(link.replace('workshop-share-fixture', 'workshop-share-alias'));
  await button('Загрузить для проверки').click();
  await expect(error).toContainText('Этот персонаж уже есть в группе');
  await button('Отмена').click();

  await card.getByRole('button', { name: 'Редактировать' }).click();
  await page.getByLabel('Игрок', { exact: true }).fill('Аня');
  await page.getByLabel('Заметки', { exact: true }).fill('Сохранить эту заметку.');
  await button('Сохранить персонажа').click();
  await mode('wrong');
  await card.getByRole('button', { name: 'Обновить из TTG' }).click();
  await expect(error).toContainText('другому персонажу TTG Club');
  await button('Отмена').click();
  await mode('update');
  await card.getByRole('button', { name: 'Обновить из TTG' }).click();
  await expect(page.locator('#entry-title')).toHaveText('Проверка обновления из TTG');
  await expect(page.locator('.party-preview tr').filter({ hasText: 'Уровень' }).locator('td')).toHaveText(['6', '9']);
  await button('Применить изменения').click();
  await expect(card.locator('.party-numbers dd')).toHaveText(['9', '19', '27', '13']);
  await expect(card).toContainText('Сохранить эту заметку.');
  await expect(card).toContainText('Аня');
  await expect(card).toHaveAttribute('data-party-member', cardId);
  const requests = await calls();
  assert(requests.length >= 5);
  for (const request of requests) {
    assert.match(request.url, /^https:\/\/api\.ttg\.club\/api\/v2\/tools\/character-sheet\/shared\/workshop-share-(fixture|alias)$/);
    assert.equal(request.method, 'GET');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'error');
    assert.deepEqual(request.headers, { Accept: 'application/json' });
  }
};
