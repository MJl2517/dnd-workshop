const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = path.resolve(__dirname, '..');
const testDir = process.env.WORKSHOP_TEST_DIR || os.tmpdir();
const live = process.env.WORKSHOP_LIVE_TTG === '1';
const baseline = process.env.WORKSHOP_REFERENCE;
const evidence = fs.mkdtempSync(path.join(testDir, 'workshop-bestiary-'));
let app;
let page;
const find = selector => page.locator(selector);
const button = name => page.getByRole('button', { name, exact: true });

async function open(project, profile) {
  app = await _electron.launch({ executablePath: path.join(project, '.runtime', 'electron.exe'),
    args: [project, '--workshop-data=' + profile, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(14000);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1366, 768);
    BrowserWindow.getAllWindows()[0].setFocusable(false);
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

function measure() {
  return page.evaluate(() => {
    const surface = document.querySelector('#app-surface').getBoundingClientRect();
    const cards = [...document.querySelectorAll('#bestiary .monster-card')].map(card => card.getBoundingClientRect());
    return { full: cards.filter(card => card.top >= Math.max(0, surface.top) && card.bottom <= Math.min(innerHeight, surface.bottom)).length,
      firstHeight: Math.round(cards[0].height) };
  });
}

async function requests() {
  return app.evaluate(() => globalThis.bestiaryTestRequests);
}

async function trackNetwork(mock) {
  await app.evaluate((_electron, mock) => {
    globalThis.bestiaryTestRequests = [];
    const previous = globalThis.fetch;
    const make = (key, values) => ({ key, values: values.map(([value, name]) => ({ value, name })) });
    const filters = {
      filters: [
        make('cr', [[10,'0'],[25,'1/8'],[50,'1/4'],[100,'1/2'],[200,'1']]),
        make('type', [['FEY','Фея'],['BEAST','Зверь']]),
        make('habitat', [['FOREST','Лес'],['DESERT','Пустыня']]),
        make('size', [['SMALL','Маленький']]),
        make('tag', [['гоблиноид','гоблиноид']]),
        make('srdVersion', [['5.2','SRD 5.2'],['5.2.1','SRD 5.2.1']])
      ], sources: [make('OFFICIAL', [['MM','Бестиарий']])]
    };
    const mob = (url, rus, eng, challengeRailing, experience, type = 'Фея (гоблиноид)', typeCodes = ['FEY']) => ({
      url, name: { rus, eng }, challengeRailing, experience, type, typeCodes, subtype: 'гоблиноид',
      source: { name: { label: 'MM' }, group: { label: 'Basic' } }
    });
    const list = [mob('forest-sprite-test', 'Лесной дух', 'Forest Sprite', '0', 10),
      ...Array.from({ length: 22 }, (_item, n) => mob('small-fey-' + n, 'Маленькая фея ' + n, 'Small Fey ' + n, '1/8', 25)),
      mob('goblin-warrior-mm', 'Гоблин воин', 'Goblin Warrior', '1/4', 50),
      mob('third-fey', 'Фея с ПО 1/2', 'Third Fey', '1/2', 100),
      mob('goblin-boss-mm', 'Гоблин босс', 'Goblin Boss', '1', 200)];
    globalThis.fetch = async (input, config) => {
      const url = new URL(input);
      globalThis.bestiaryTestRequests.push({ path: url.pathname, params: Object.fromEntries(url.searchParams) });
      if (!mock) return previous(input, config);
      if (url.pathname.endsWith('/filters')) return Response.json(filters);
      if (!url.pathname.endsWith('/search')) return new Response(null, { status: 404 });
      if (url.searchParams.get('search') === 'offline') throw new Error('test network');
      if (url.searchParams.get('search') === 'stale') await new Promise(resolve=>setTimeout(resolve,900));
      const constrain = (key, value) => !url.searchParams.has(key) || url.searchParams.get(key).split(',').some(key => value.includes(key));
      const query = url.searchParams.get('search') === 'stale' ? '' : url.searchParams.get('search')?.toLowerCase();
      const size = Number(url.searchParams.get('pageSize'));
      const start = Number(url.searchParams.get('page')) * size;
      return Response.json(list.filter(row => (!query || row.name.eng.toLowerCase().includes(query) || row.name.rus.toLowerCase().includes(query)) &&
        constrain('cr', [String(row.experience)]) && constrain('type', row.typeCodes) && constrain('habitat', ['FOREST']) &&
        constrain('size', ['SMALL']) && constrain('source', ['MM']) && constrain('srdVersion', ['5.2']) &&
        constrain('tag', ['гоблиноид'])).slice(start, start + size));
    };
  }, mock);
}

async function run() {
  let before;
  if (baseline && !live) {
    await open(baseline, path.join(evidence, 'before'));
    await button('Бестиарий').click();
    await expect(find('#bestiary .monster-card').first()).toBeVisible();
    before = await measure();
    await page.screenshot({path: path.join(evidence, 'before.png'), animations: 'disabled'});
    await app.close();
  }
  const profile = path.join(evidence, 'current');
  await open(root, profile);
  await trackNetwork(!live);
  let viewport = find('#bestiary');
  const errors = [];
  page.on('pageerror', issue => errors.push(issue.message));
  await button('Бестиарий').click();
  await expect(viewport.locator('.monster-card').first()).toBeVisible();
  const after = await measure();
  if (before) assert(after.full > before.full && after.firstHeight < before.firstHeight, JSON.stringify({ before, after }));
  await page.screenshot({path: path.join(evidence, 'after.png'), animations: 'disabled'});
  const remoteCards = viewport.locator('[data-card-source=ttg]');
  assert.equal((await requests()).length, 0);
  await button('TTG Club').click();
  await expect(viewport).toContainText('Сетевые запросы к TTG Club выключены.');
  assert.equal((await requests()).length, 0);
  await viewport.getByRole('switch', { name: 'Разрешить запросы к TTG Club' }).check();
  await expect(remoteCards.first()).toBeVisible({ timeout: 17000 });
  assert((await requests()).some(item => item.path.endsWith('/search') && item.params.page === '0' && !item.params.search));
  assert.equal(await viewport.locator('[data-card-source=srd]').count(),0);
  await expect(viewport.locator('[data-facet=habitat]').getByRole('checkbox', { name: 'Лес', exact: true })).toBeVisible();
  const byGroups = async () => viewport.locator('[data-cr-group]').evaluateAll(nodes =>
    nodes.map(node => node.dataset.crGroup).filter(group => group !== 'unknown').map(Number));
  const byPage = () => expect.poll(async () => (await requests()).some(item => item.params.page === '1'));
  await page.evaluate(() => { document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight; });
  await byPage().toBe(true);
  await expect.poll(async () => (await byGroups()).length).toBeGreaterThan(live ? 0 : 1);
  const groups = await byGroups();
  assert.deepEqual(groups, [...new Set(groups)].sort((a,b) => a-b));
  assert(!(await requests()).some(item => !item.path.endsWith('/search') && !item.path.endsWith('/filters')));

  const query = viewport.getByRole('searchbox', { name: 'Имя, тип или тег' });
  let fractions = groups;
  if (live) {
    await query.fill('гоблин');
    await viewport.locator('[data-cr-bound][name=min]').fill('1/8');
    await viewport.locator('[data-cr-bound][name=max]').fill('1/2');
    await expect.poll(byGroups, { timeout: 17000 }).toEqual([0.125, 0.25, 0.5]);
    fractions = await byGroups();
    await button('Сбросить').click();
  }
  const changeFacet = async (facet, label) => {
    const area = viewport.locator(`[data-facet=${facet}]`);
    if (await area.getAttribute('open') === null) await area.locator('summary').click();
    const filter = area.locator('[data-facet-query]');
    if (await filter.count()) await filter.fill(label);
    await area.getByRole('checkbox', { name: label, exact: true }).check();
  };
  await query.fill('Goblin Warrior');
  await viewport.locator('[data-cr-bound][name=max]').fill('1/4');
  await changeFacet('type', 'Фея');
  await changeFacet('habitat', 'Лес');
  await changeFacet('size', 'Маленький');
  await changeFacet('source', 'TTG Club · MM');
  await changeFacet('edition', 'D&D 2024');
  const warrior = viewport.locator('[data-card-id="ttg:goblin-warrior-mm"]');
  await expect(warrior).toContainText('ПО 1/4 · 50 XP', { timeout: 17000 });
  await expect(warrior).toContainText('гоблиноид');
  await expect(warrior).toHaveAttribute('data-card-edition', '2024');
  assert((await requests()).some(({params}) => params.cr === '0,10,25,50' && params.type === 'FEY' &&
    params.habitat === 'FOREST' && params.size === 'SMALL' && params.source === 'MM' && params.srdVersion === '5.2,5.2.1'));
  assert(!(await requests()).some(item => !item.path.endsWith('/search') && !item.path.endsWith('/filters')));

  await button('Сбросить').click();
  await query.fill('Гоблин босс');
  await changeFacet('edition', 'D&D 2024');
  const boss = viewport.locator('[data-card-id="ttg:goblin-boss-mm"]');
  await expect(boss).toContainText('ПО 1 · 200 XP', { timeout: 17000 });
  await expect(boss).toHaveAttribute('data-card-edition', '2024');
  await page.screenshot({path: path.join(evidence, 'ttg.png'), animations: 'disabled'});
  if (!live) {
    await boss.getByRole('button', { name: 'Открыть', exact: true }).click();
    await expect(viewport).toContainText('Статблок TTG Club');
    await button('К списку').click();
    await button('Сбросить').click();
    await query.fill('offline');
    await expect(viewport.locator('[data-bestiary-status]')).toContainText('Список TTG Club');
    await expect(viewport).toContainText('Каталог TTG Club недоступен');
    await query.fill('stale');
    await expect.poll(async()=> (await requests()).some(item=>item.params.search==='stale')).toBe(true);
    await button('Встроенный SRD').click();
    await query.fill('wolf');
    await expect(viewport.locator('[data-card-id="srd:wolf"]')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(remoteCards).toHaveCount(0);
    await button('Хоумбрю сеттинга').click();
    await expect(viewport.locator('[data-card-source=srd]')).toHaveCount(0);
    await expect(remoteCards).toHaveCount(0);
    await button('TTG Club').click();
    await query.clear();
    await expect(remoteCards.first()).toBeVisible();
    assert.deepEqual(errors, []);
  }
  await app.close();
  await open(root, profile);
  viewport = find('#bestiary');
  await trackNetwork(!live);
  await button('Бестиарий').click();
  await expect(viewport.getByRole('switch', { name: 'Разрешить запросы к TTG Club' })).toBeChecked();
  await expect(viewport.locator('[data-card-source=ttg]').first()).toBeVisible({ timeout: 17000 });
  console.log(JSON.stringify({ live, before, after, groups, fractions, evidence }));
}

run().catch(error => { console.error(error, evidence); process.exitCode = 1; }).finally(() => app?.close());
