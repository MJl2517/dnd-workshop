const assert = require('node:assert/strict');

const sample = [
  ['magic-items', 'Магические предметы', 'bag-fixture-dmg', 'Сумка проверки', 'Fixture Bag', 'DMG', 'Тип и редкость', 'Чудесный, редкий'],
  ['bestiary', 'Бестиарий', 'owl-fixture-mm', 'Сова проверки', 'Fixture Owl', 'MM', 'КД', '13'],
  ['items', 'Предметы', 'robe-fixture-phb', 'Роба проверки', 'Fixture Robe', 'PHB', 'Стоимость', '1 зм'],
  ['spells', 'Заклинания', 'fireball-fixture-phb', 'Огненный шар', 'Fireball', 'PHB', 'Школа', 'Воплощение'],
  ['glossary', 'Правила', 'concentration-fixture-phb', 'Концентрация', 'Concentration', 'PHB', 'Раздел', 'Общее']
];

module.exports = async function exerciseReference(app, page, expect) {
  await app.evaluate(({ shell }, rows) => {
    const state = globalThis.referenceCheck = { calls: [], mode: 'ok', browser: [] };
    const records = rows.map(([type, , url, rus, eng, label]) => ({
      type, url, name: { rus, eng }, source: { name: { label } }
    }));
    globalThis.fetch = async (input, options) => {
      const url = new URL(input);
      state.calls.push({ path: url.pathname, params: Object.fromEntries(url.searchParams), credentials: options.credentials });
      if (state.mode === 'offline') throw new TypeError('offline');
      if (state.mode === 'rate') return new Response('', { status: 429, headers: { 'Retry-After': '1' } });
      const [, , , category, slug] = url.pathname.split('/');
      if (category === 'full-text-search') return Response.json({ items: [records[3], records[0], records[4]] });
      const record = records.find(item => item.type === category);
      if (slug === 'search') {
        if (category === 'magic-items' && url.searchParams.get('page') === '0') {
          return Response.json([record, ...Array.from({ length: 19 }, (_, i) =>
            ({ ...record, url: `test-${i}`, name: { rus: `Предмет ${i + 1}` } }))]);
        }
        if (category === 'magic-items') return Response.json([{ ...record, url: 'second-page', name: { rus: 'Вторая страница' } }]);
        return Response.json([record]);
      }
      const details = {
        'magic-items': { subtitle: 'Чудесный, редкий' },
        bestiary: { ac: '13', hit: { hit: 5 }, actions: [{ name: { rus: 'Когти' }, description: ['Проверка действия.'] }] },
        items: { cost: '1 зм' }, spells: { level: 3, school: 'Воплощение', duration: 'Мгновенная' }, glossary: { tagCategory: 'Общее' }
      };
      return Response.json({
        ...record, ...details[category], url: slug, description: ['{@i Описание} <img src="noise" onerror="bad">']
      });
    };
    shell.openExternal = async url => { state.browser.push(url); };
  }, sample);
  const track = () => app.evaluate(() => globalThis.referenceCheck);
  const button = name => page.getByRole('button', { name, exact: true });
  const node = selector => page.locator(selector);
  const setMode = value => app.evaluate((_electron, mode) => { globalThis.referenceCheck.mode = mode; }, value);

  await button('Справочник').click();
  await expect(node('#reference')).toBeVisible();
  await expect(node('#reference-results .result')).toHaveCount(20);
  await button('Следующая').click();
  await expect(node('#reference-page')).toHaveText('Страница 2');
  await expect(node('#reference-results')).toContainText('Вторая страница');
  await button('Предыдущая').click();
  await expect(node('#reference-results .result')).toHaveCount(20);
  await node('#reference-results .result').last().scrollIntoViewIfNeeded();
  await node('#reference-results .result').last().click();
  await expect(node('#reference-detail-body')).toContainText('Чудесный, редкий');
  await page.keyboard.press('Escape');
  await expect(node('#reference-results .result').last()).toBeFocused();
  assert(await node('#reference-results').evaluate(element => element.scrollTop) > 0);

  for (const [, section, , title, english, source, fact, value] of sample) {
    await node('#reference').getByRole('button', { name: section, exact: true }).click();
    if (section === 'Правила') {
      await expect(node('#reference-local-rules')).toBeVisible();
      await expect(node('#reference-remote')).toBeHidden();
      await node('#reference-rules-network input').check();
    }
    const hit = node('#reference-results .result').filter({ hasText: title });
    await expect(hit).toContainText(english);
    await expect(hit).toContainText(source);
    await hit.click();
    await expect(node('#reference-detail-title')).toHaveText(title);
    const card = node('#reference-detail-body');
    await expect(card).toContainText(fact);
    await expect(card).toContainText(value);
    await expect(card.locator('img')).toHaveCount(0);
    if (section === 'Бестиарий') await expect(card).toContainText('Когти');
    await button('К списку').click();
    await expect(hit).toBeFocused();
  }
  await node('#reference-source').selectOption('PHB');
  await page.locator('#reference-query').fill('Concentration');
  await button('Найти в разделе').click();
  await expect.poll(async () => (await track()).calls.at(-1)).toMatchObject({
    path: '/api/v2/glossary/search', params: { page: '0', pageSize: '20', source: 'PHB', search: 'Concentration' }, credentials: 'omit'
  });
  await button('Закрыть справочник').click();

  await button('Следующий ход').focus();
  await page.keyboard.press('Slash');
  const calls = (await track()).calls.length;
  await node('#query').fill('Fireball');
  await expect(node('#search-ttg')).toBeHidden();
  assert.equal((await track()).calls.length, calls);
  await node('#search-ttg-toggle').check();
  await expect(node('#search-ttg-results .result')).toHaveCount(3);
  await node('#search-ttg-category').selectOption('spells');
  await node('#search-ttg-source').selectOption('PHB');
  await expect(node('#search-ttg-results .result')).toHaveCount(1);
  await expect(node('#search-ttg-results .result')).toContainText('Fireball');
  await node('#search-ttg-results .result').click();
  await expect(node('#reference-detail-title')).toHaveText('Огненный шар');
  await button('Открыть на TTG Club').click();
  await expect.poll(async () => (await track()).browser).toEqual(['https://new.ttg.club/spells/fireball-fixture-phb']);
  await button('Закрыть справочник').click();
  await expect(node('#search-ttg-results .result')).toBeFocused();

  await setMode('rate');
  await node('#query').fill('морской лед');
  await expect(node('#results .result')).toContainText('Пролив');
  await expect(node('#search-ttg-status')).toContainText('ограничил частоту');
  await page.waitForTimeout(1100);
  await setMode('offline');
  await button('Повторить поиск TTG').click();
  await expect(node('#search-ttg-status')).toContainText('недоступен');
  await expect(node('#results .result')).toContainText('Пролив');
  await page.keyboard.press('Escape');
  await expect(button('Следующий ход')).toBeFocused();
  await expect(node('.turn-card .eyebrow')).toContainText('Раунд 2');
  await expect(node('.combat-unit.acting .hp-value strong, .hp-panel .hp-value strong')).toHaveText('19 / 25 ОЗ');
  await expect(node('#timer-toggle')).toHaveAttribute('aria-pressed', 'true');
};
