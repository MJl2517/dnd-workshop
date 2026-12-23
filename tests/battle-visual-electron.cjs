const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const root = process.env.WORKSHOP_VISUAL_BEFORE || path.resolve(__dirname, '..');
const before = Boolean(process.env.WORKSHOP_VISUAL_BEFORE);
const base = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-visual-'));
const photos = process.env.WORKSHOP_COMBAT_SHOTS || base;
const prefix = before ? 'before' : 'after';
let app;
let page;
let viewer;
let previousId;
const getButton = label => page.getByRole('button', { name: label, exact: true });
const fighter = name => page.getByRole('article', { name, exact: true });
const current = () => viewer.locator('.player-card[data-slot=current] h2');
const slot = name => viewer.locator('.player-card[data-slot=' + name + '] h2');
const state = () => page.evaluate(async () => {
  const { state } = await window.workshop.load();
  return state.profiles[state.context.campaign].battle;
});
const edit = (name, action) => page.evaluate(async ({ name, action }) => {
  const { state } = await window.workshop.load();
  const campaignId = state.context.campaign;
  const id = state.profiles[campaignId].battle.order.find(fighter => fighter.name === name).id;
  return window.workshop.act({ ...action, id, campaignId });
}, { name, action });

async function startWindow() {
  app = await _electron.launch({ executablePath: path.join(root, '.runtime', 'electron.exe'),
    args: [root, '--workshop-data=' + base, '--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(7500);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByRole('heading', { name: 'Стол мастера' })).toBeVisible();
}

async function startFight() {
  await page.evaluate(async () => {
    const api = window.workshop;
    const { state } = await api.load();
    const campaignId = state.context.campaign;
    const participants = [
      ['Мира',21,'player'], ['Ренн',18,'player'], ['Гоблин-разведчик',16], ['Лира',14,'player'],
      ['Тестовый герой',13,'player'], ['Костяной страж',12], ['Сова-спутник',11],
      ['Кобольд',10], ['Учебный противник',9], ['Василиск',8]
    ];
    const saved = await api.act({ type:'save-encounter', campaignId, id:null, fields:{
      name:'Проверка референса', difficulty:1, levels:[3,3,3,3],
      groups:participants.map(([name,initiative,side='enemy']) => ({
        side, quantity:1, initiative,
        block:{name, armor:side==='player'?16:10, hp:side==='player'?28:10, cr:'1/4', xp:50,
          ...(side !== 'player' ? { speeds:'30 футов' } : {})}
      }))
    }});
    await api.act({ type:'launch-encounter', campaignId, id:saved.outcome });
    await api.act({ type:'battle-display-options', campaignId, fields:{ playerHp:true, enemyNames:true, armor:true, speeds:true } });
  });
  await page.reload();
  await getButton('На игре').click();
  await getButton('Бой').click();
  await expect(page.locator('.turn-name')).toHaveText('Мира');
}

async function openViewer() {
  const waiting = app.waitForEvent('window');
  await getButton('Показать игрокам').click();
  viewer = await waiting;
  await viewer.setViewportSize({ width: 1366, height:768 });
  await expect(viewer.locator('main')).toBeVisible();
}

async function screenshot() {
  for (const [width, height] of [[1366, 768], [1920, 1080]]) {
    await page.setViewportSize({width,height});
    await viewer.setViewportSize({width,height});
    await page.evaluate(() => {
      document.scrollingElement.scrollTop = 0;
      document.querySelector('#app-surface').scrollTop = 0;
    });
    await page.screenshot({path:path.join(photos, 'workshop-' + prefix + '-master-' + width + '.png'),animations:'disabled',scale:'css'});
    await viewer.screenshot({path:path.join(photos, 'workshop-' + prefix + '-player-' + width + '.png'),animations:'disabled',scale:'css'});
    if (!before) {
      const compact = await viewer.locator('.player-order-row').evaluateAll(rows => rows.map(row => {
        const bounds = row.getBoundingClientRect();
        return bounds.top >= 0 && bounds.bottom <= innerHeight && bounds.height > 32;
      }));
      assert.deepEqual(compact, Array(7).fill(true));
    }
  }
}

async function verify() {
  await expect(current()).toHaveText('Мира');
  await expect(slot('previous')).toHaveCount(0);
  await expect(slot('next')).toHaveText('Ренн');
  await expect(viewer.locator('.player-order-row')).toHaveCount(7);
  assert.equal(await viewer.locator('.player-order-row').evaluateAll(rows => new Set(rows.map(row => row.dataset.key)).size), 7);
  assert.equal(await viewer.evaluate(() => typeof window.workshop === 'undefined' && typeof require === 'undefined'), true);
  await expect.poll(() => viewer.evaluate(() => document.getAnimations().some(animation => animation.animationName === 'player-card-current-intro'))).toBe(true);
  await expect(viewer.locator('.initiative-intro-banner')).toBeHidden({timeout:4000});
  await viewer.evaluate(() => { window.savedRenn = [...document.querySelectorAll('.player-card')].find(card => card.textContent.includes('Ренн')); });
  await getButton('Следующий ход').click();
  await expect(current()).toHaveText('Ренн');
  await expect(slot('previous')).toHaveText('Мира');
  await expect(slot('next')).toHaveText('Гоблин-разведчик');
  assert.equal(await viewer.locator('.player-card.current').evaluate(card => card === window.savedRenn), true);
  await expect.poll(() => viewer.evaluate(() => document.getAnimations().some(animation =>
    animation.playState === 'running' && !animation.animationName))).toBe(true);
  await screenshot();

  const renn = fighter('Ренн');
  await renn.getByRole('button', {name:'Лечение 5: Ренн'}).click({modifiers:['Shift']});
  await expect(renn.locator('.hp-value')).toContainText('+5 врем.');
  await renn.getByRole('button', {name:'Урон 10: Ренн'}).click();
  await expect(renn.locator('.hp-value')).toContainText('23 / 28');
  await expect(viewer.locator('.player-card.current .floating-hp-event')).toHaveText('-10');
  await renn.getByRole('button', {name:'Лечение 5: Ренн'}).click();
  await expect(renn.locator('.hp-value')).toContainText('28 / 28');
  await expect(viewer.locator('.player-card.current .floating-hp-event')).toHaveText('+5');
  await expect(viewer.locator('.initiative-intro-banner')).toBeHidden();

  await edit('Ренн', {type:'add-fighter-effect',label:'Испуганный',standard:true,rounds:1,boundary:'round',visible:true});
  await edit('Ренн', {type:'add-fighter-effect',label:'Закрытое состояние',rounds:4,visible:false});
  const chip = viewer.locator('.player-card.current').getByRole('button',{name:/Испуганный/});
  await expect(chip).toBeVisible();
  await expect.poll(() => chip.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await chip.focus();
  await expect(viewer.getByRole('tooltip')).toContainText('начало раунда 2');
  await expect(viewer.getByRole('tooltip')).toContainText('Помеха на проверки');
  await chip.press('Escape');
  await expect(viewer.getByRole('tooltip')).toBeHidden();
  await chip.hover();
  await expect(viewer.getByRole('tooltip')).toBeVisible();
  await expect(viewer.locator('main')).not.toContainText('Закрытое состояние');
  await viewer.screenshot({path:path.join(photos, 'workshop-after-tooltip.png'),animations:'disabled',scale:'css'});

  await edit('Гоблин-разведчик', {type:'update-fighter',fields:{hidden:true}});
  await expect(slot('next')).toHaveText('Лира');
  await expect(viewer.locator('main')).not.toContainText('Гоблин-разведчик');
  await getButton('Следующий ход').click();
  await expect(page.locator('.turn-name')).toHaveText('Гоблин-разведчик');
  await expect(current()).toHaveCount(0);
  await expect(slot('previous')).toHaveText('Ренн');
  await expect(slot('next')).toHaveText('Лира');
  assert.equal(await viewer.evaluate(() => document.body.innerText.includes('Гоблин-разведчик')), false);

  await fighter('Лира').getByRole('button',{name:'Сбежал',exact:true}).click();
  await expect(fighter('Лира')).toHaveClass(/escaped/);
  await fighter('Тестовый герой').getByRole('button',{name:'Повержен',exact:true}).click();
  await expect(fighter('Тестовый герой')).toHaveClass(/defeated/);
  const dead=viewer.locator('.player-order-row.defeated');
  await expect(dead).toHaveCount(1);
  await viewer.screenshot({path:path.join(photos,'defeated.png'),animations:'disabled'});
  await viewer.setViewportSize({width:1366,height:768});
  await viewer.screenshot({path:path.join(photos,'defeated-1366.png'),animations:'disabled'});
  assert.ok(await dead.evaluate(row=>{
    const rect=s=>row.querySelector(s).getBoundingClientRect();
    const [turn,token,info]=['.player-order-turn','.player-order-token','.player-order-info'].map(rect);
    return turn.right<=token.left&&token.right<=info.left&&info.width>80&&rect('.player-order-badge').bottom<=row.getBoundingClientRect().bottom+1;
  }));
  await getButton('Следующий ход').click();
  await expect(page.locator('.turn-name')).toHaveText('Костяной страж');
  await fighter('Лира').getByRole('button',{name:'Вернуть сбежавшего'}).click();
  await expect(fighter('Лира')).not.toHaveClass(/escaped/);
  await fighter('Тестовый герой').getByRole('button',{name:'Вернуть в бой'}).click();
  await expect(fighter('Тестовый герой')).not.toHaveClass(/defeated/);
  await getButton('Следующий ход').click();
  await getButton('Следующий ход').click();
  await getButton('Следующий ход').click();
  await getButton('Следующий ход').click();
  await expect(current()).toHaveText('Василиск');
  await getButton('Следующий ход').click();
  await expect(viewer.locator('.player-order-header strong')).toHaveText('Раунд 2');
  await expect(slot('previous')).toHaveText('Василиск');
  await expect(current()).toHaveText('Мира');
  await expect(viewer.getByRole('button',{name:/Испуганный/})).toHaveCount(0);

  await viewer.emulateMedia({reducedMotion:'reduce'});
  await getButton('Следующий ход').click();
  await expect(current()).toHaveText('Ренн');
  assert.equal(await viewer.evaluate(() => document.getAnimations().length), 0);
  previousId = (await state()).actedIds[0];
  await app.close();
  await startWindow();
  await getButton('Продолжить сеанс').click();
  await expect(page.locator('.turn-name')).toHaveText('Ренн');
  assert.equal((await state()).actedIds[0], previousId);
  await openViewer();
  await expect(slot('previous')).toHaveText('Мира');
}

(async () => {
  try {
    await startWindow();
    await startFight();
    await openViewer();
    if (before) {
      await getButton('Следующий ход').click();
      await expect(viewer.locator('main')).toContainText('Ренн');
      await screenshot();
    } else await verify();
    console.log('Electron screenshots and scenario passed: ' + prefix + ', ' + base);
  } finally { await app?.close().catch(() => {}); }
})().catch(error => { console.error(error); process.exitCode = 1; });
