const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const project = path.resolve(__dirname, '..');
const base = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-0222-'));
const manualFile = path.join(project, 'src', 'renderer', 'assets', 'play.png');
let app, page;
const button = name => page.getByRole('button', { name, exact: true });
const card = name => page.getByRole('article', { name, exact: true });
const profile = () => page.evaluate(async () => {
  const { state } = await window.workshop.load();
  return state.profiles[state.context.campaign];
});
const act = action => page.evaluate(async action => {
  const { state } = await window.workshop.load();
  return window.workshop.act({ ...action, campaignId: state.context.campaign });
}, action);

async function open(root = project) {
  app = await _electron.launch({ executablePath: path.join(root,'.runtime','electron.exe'),
    args: [root, '--workshop-data=' + base, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(7500);
  await page.setViewportSize({ width:1366, height:768 });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function usableImage(image) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
}

async function assertGeometry(name) {
  const metrics = await card(name).evaluate(article => {
    const rects = [...article.querySelectorAll('.turn-index, .combat-card-utility-buttons .button, .outcome-tag, .fighter-stat')]
      .filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect().toJSON());
    const frame = article.getBoundingClientRect();
    const contained = rects.every(rect => rect.left >= frame.left - 1 && rect.right <= frame.right + 1);
    const overlap = rects.some((first, index) => rects.slice(index + 1).some(second =>
      Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 &&
      Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1));
    const surface = document.querySelector('#app-surface');
    const limit = surface.getBoundingClientRect().right;
    const documentFits = document.documentElement.scrollWidth <= innerWidth && surface.scrollWidth <= surface.clientWidth + 1;
    const outside = documentFits ? [] : [...surface.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > limit + 2)
      .slice(0, 12).map(el => [el.tagName, el.id, el.className.baseVal ?? el.className, Math.round(el.getBoundingClientRect().right)]);
    return { contained, overlap, documentFits, outside };
  });
  assert.deepEqual(metrics, { contained:true, overlap:false, documentFits:true, outside:[] });
}

(async () => {
  try {
    await open();
    await button('На игре').click();
    await button('Бой').click();
    await button('Начать бой').click();
    await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
    await button('Завершить раунд').click();
    const original = (await profile()).battle;
    const active = original.order[original.turn];
    await card(active.name).getByRole('button',{name:'Урон 1: ' + active.name}).click();
    const damaged = (await profile()).battle;
    assert.equal(damaged.order.find(row => row.id === active.id).hp, active.hp - 1);
    await button('Заготовки и бои').click();
    await button('Новый энкаунтер').click();
    const editor = page.locator('#encounter-editor');
    await expect(editor).toBeVisible();
    await editor.locator('[name=name]').fill('Подкрепление из TTG');
    await editor.getByRole('button',{name:'Фильтры бестиария'}).click();
    await expect(page.locator('#bestiary')).toBeVisible();
    await page.locator('#bestiary-back').click();
    await expect(editor.locator('[name=name]')).toHaveValue('Подкрепление из TTG');
    await editor.getByRole('switch', { name:'Искать также в TTG Club' }).check();
    await editor.getByRole('searchbox',{name:'Найти монстра'}).fill('werewolf');
    const remote = editor.locator('[data-quick-id="ttg:werewolf-mm"]');
    try { await expect(remote).toContainText('700 XP', {timeout:14000}); }
    catch (error) { console.error(await editor.locator('.encounter-search').innerText()); throw error; }
    await remote.locator('[data-quick-add]').click();
    const group = editor.locator('[data-group]');
    await expect(group).toHaveCount(1, {timeout:15000});
    await usableImage(group.locator('[data-enc-portrait] img'));
    await group.locator('[name=quantity]').fill('4');
    await group.locator('summary').click();
    await group.locator('[name=hpMode]').selectOption('random');
    await expect(group).toContainText(/11к8\s*\+\s*22/);
    await page.screenshot({path:path.join(base,'encounter-in-combat.png'),animations:'disabled'});
    await editor.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(page.locator('#encounter-dialog')).toBeHidden();
    assert.deepEqual((await profile()).battle, damaged);
    const saved = (await profile()).encounters.find(item => item.name === 'Подкрепление из TTG');
    assert(saved?.groups[0]?.portraitId);
    assert.equal(saved.groups[0].quantity,4);

    await button('Заготовки и бои').click();
    await button('Изменить').click();
    await expect(editor.locator('[name=name]')).toHaveValue(saved.name);
    await group.locator('summary').click();
    await group.locator('[name=initiative]').fill('13');
    await editor.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(page.locator('#encounter-dialog')).toBeHidden();
    assert.deepEqual((await profile()).battle, damaged);

    await button('Заготовки и бои').click();
    await button('Добавить как подкрепление').click();
    await expect(page.locator('#encounter-dialog')).toBeHidden();
    const reinforced = (await profile()).battle;
    assert.equal(reinforced.round, damaged.round);
    assert.equal(reinforced.order[reinforced.turn].id, active.id);
    assert.deepEqual(reinforced.order.filter(row => damaged.order.some(old => old.id === row.id)), damaged.order);
    const arrivals = reinforced.order.filter(row => row.block?.id === 'ttg:werewolf-mm');
    assert.equal(arrivals.length,4);
    assert.equal(new Set(arrivals.map(row => row.portraitId)).size,1);
    assert(arrivals.every(row => row.hp === row.max && row.hp >= 33 && row.hp <= 110));
    const werewolf = arrivals.find(actor => actor.name.endsWith(' 4'));
    assert(werewolf);
    await usableImage(card(werewolf.name).locator('img.combat-portrait'));
    const photo = await card(werewolf.name).locator('img.combat-portrait').getAttribute('src');

    const longName = 'Мира Тихая Завеса, хранительница всех троп Изумрудного Леса и Хрустальной башни';
    await act({type:'add-fight-group',group:{ block:{ name:longName,hp:30,armor:15 },side:'ally',quantity:1,initiative:8 }});
    const fighter = (await profile()).battle.order.find(row => row.name === longName);
    for (let index=0; index<13; index++) {
      await act({type:'add-fighter-effect',id:fighter.id,label:'Открытый эффект ' + (index + 1),rounds:2,visible:true});
    }
    await page.reload();
    await button('Продолжить сеанс').click();
    const status = card(longName).getByRole('button',{name:'Таймер эффекта',exact:true});
    await status.click();
    await page.locator('[data-condition-search]').fill('испуг');
    await expect(page.locator('.conditions-picker button:visible')).toHaveCount(1);
    await button('Испуганный').click();
    await expect(page.locator('[data-condition-description]')).toContainText('Помеха на проверки');
    await page.locator('#entry-form [name=visible]').check();
    await page.screenshot({path:path.join(base,'effects.png'),animations:'disabled'});
    await button('Добавить состояние').click();
    await card(werewolf.name).getByRole('button',{name:'Сбежал',exact:true}).click();
    await expect(card(werewolf.name).locator('.outcome-tag')).toHaveText('Сбежал');

    for (const [width,height,zoom] of [[1366,768,1],[1920,1080,1],[1366,768,1.25]]) {
      await page.setViewportSize({width,height});
      await app.evaluate(({ BrowserWindow }, zoom) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(zoom), zoom);
      await expect.poll(() => page.evaluate(() => Math.round(devicePixelRatio*100))).toBe(Math.round(zoom*100));
      await assertGeometry(werewolf.name);
      await assertGeometry(longName);
    }
    await card(werewolf.name).scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(base,'combat-125.png'),animations:'disabled'});
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1));
    await card(werewolf.name).getByRole('button',{name:'Вернуть сбежавшего'}).click();

    const opened = app.waitForEvent('window');
    await button('Показать игрокам').click();
    const viewer = await opened;
    await viewer.setViewportSize({width:1366,height:768});
    await viewer.emulateMedia({reducedMotion:'reduce'});
    await card(werewolf.name).getByRole('button',{name:'Сделать активным: ' + werewolf.name}).click();
    await usableImage(viewer.locator('.player-card.current .player-token'));
    assert.equal(await viewer.locator('.player-card.current .player-token').getAttribute('src'),photo);
    await card(werewolf.name).getByRole('button',{name:'Скрыть',exact:true}).click();
    await expect(viewer.locator('main')).not.toContainText(werewolf.name);
    await expect(viewer.locator('.player-card.current')).toHaveCount(0);

    await card(longName).getByRole('button',{name:'Сделать активным: ' + longName}).click();
    for (const [width,height,zoom] of [[1366,768,1],[1920,1080,1],[1366,768,1.25]]) {
      await viewer.setViewportSize({width,height});
      await app.evaluate(({ BrowserWindow }, zoom) =>
        BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Экран игроков').webContents.setZoomFactor(zoom), zoom);
      await expect(viewer.locator('.player-card.current h2')).toHaveText(longName);
      const screenFits = await viewer.evaluate(() => {
        const active = document.querySelector('.player-card.current').getBoundingClientRect();
        const next = document.querySelector('.player-card[data-slot=next]')?.getBoundingClientRect();
        const list = document.querySelector('.player-order-pane').getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth && active.right <= list.left &&
          (!next || active.bottom <= next.top + 1);
      });
      assert(screenFits);
    }
    await viewer.screenshot({path:path.join(base,'player-125.png'),animations:'disabled'});

    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled:false,filePaths:[file] });
    }, manualFile);
    await card(werewolf.name).getByRole('button',{name:'Параметры',exact:true}).click();
    await page.locator('#entry-dialog [data-portrait-pick]').click();
    await expect(page.locator('#entry-dialog input[name=portraitId]')).not.toHaveValue(saved.groups[0].portraitId);
    await page.locator('#entry-form').getByRole('button',{name:'Сохранить параметры',exact:true}).click();
    await usableImage(card(werewolf.name).locator('img.combat-portrait'));
    assert.notEqual(await card(werewolf.name).locator('img.combat-portrait').getAttribute('src'),photo);
    assert.equal(await viewer.evaluate(() => [...document.querySelectorAll('img')].some(item => item.src.startsWith('data:image/jpeg'))),false);
    const settled = (await profile()).battle;
    await assert.rejects(() => act({type:'battle-ttg-portrait',id:werewolf.id,battleId:settled.id ?? null,
      fields:{portraitId:saved.groups[0].portraitId}}), /уже получил портрет/);

    await button('Скрыть от игроков').click();
    await button('Заготовки и бои').click();
    await button('Начать бой').click();
    await page.locator('#entry-form').getByRole('button', { name: 'Начать бой', exact: true }).click();
    const hold = button('Удержать для переключения');
    await hold.focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(180);
    await page.keyboard.up('Space');
    await expect(hold).toBeVisible();
    assert.equal((await profile()).battle.id, settled.id);
    await page.keyboard.down('Space');
    await expect(hold).toBeHidden({timeout:5000});
    await page.keyboard.up('Space');
    const next = await profile();
    assert.notEqual(next.battle.id,settled.id);
    const archived = next.savedFights.at(-1);
    assert.deepEqual(archived,{...settled,id:settled.id ?? archived.id,title:settled.title ?? 'Прежний бой'});
    await app.close();

    await open();
    await button('Продолжить сеанс').click();
    assert.deepEqual((await profile()).battle,next.battle);
    await usableImage(page.locator('.combat-portrait').first());
    if (process.env.WORKSHOP_REFERENCE) {
      await app.close();
      await open(process.env.WORKSHOP_REFERENCE);
      await button('Продолжить сеанс').click();
      assert.deepEqual((await profile()).battle,next.battle);
      await usableImage(page.locator('.combat-portrait').first());
      await app.close();
      await open();
      await button('Продолжить сеанс').click();
    }
    const old = (await profile()).battle.order[0];
    await act({type:'update-fighter',id:old.id,fields:{portraitId:''}});
    await page.reload();
    await button('Продолжить сеанс').click();
    const legacy = card(old.name);
    await legacy.getByRole('button',{name:'Загрузить портрет TTG'}).click();
    await usableImage(legacy.locator('img.combat-portrait'));
    const restored = (await profile()).battle.order.find(row => row.id === old.id);
    assert.equal(restored.portraitId,old.portraitId);
    assert.equal(restored.hp,old.hp);
    console.log(JSON.stringify({ photos:base, rolls:arrivals.map(row=>row.hp), source:'live TTG' }));
  } finally { await app?.close().catch(() => {}); }
})().catch(error => { console.error(error.message); console.error(base); process.exitCode = 1; });
