const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');
const root = path.resolve(__dirname, '..');
const base = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(), 'workshop-0223-'));
const input = path.join(base, 'hero.json');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ttg-character.json'), 'utf8'));
let app, page;
const button = name => page.getByRole('button', { name, exact:true });
const modal = () => page.locator('#entry-form');
const card = name => page.getByRole('article', { name, exact:true });
const profile = () => page.evaluate(async () => {
  const {state} = await window.workshop.load();
  return state.profiles[state.context.campaign];
});
const act = action => page.evaluate(async action => {
  const {state} = await window.workshop.load();
  return window.workshop.act({...action,campaignId:state.context.campaign});
}, action);

async function open(project = root) {
  app = await _electron.launch({ executablePath:path.join(project,'.runtime','electron.exe'),
    args:[project,'--workshop-data='+base,'--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  await page.setViewportSize({width:1366,height:768});
  await expect(page.getByRole('heading', {name:'Стол мастера'})).toBeVisible();
}

async function art(locator) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
}

async function initiative() {
  await button('Заготовки и бои').click();
  await page.locator('#encounter-dialog').getByRole('button',{name:'Начать бой',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Порядок инициативы'})).toBeVisible();
}

(async () => {
  try {
    await open();
    const avatar = await app.evaluate(({nativeImage}, file) =>
      nativeImage.createFromPath(file).resize({width:120}).toDataURL(), path.join(root,'src','renderer','assets','play.png'));
    const otherAvatar = await app.evaluate(({nativeImage}, file) =>
      nativeImage.createFromPath(file).resize({width:120}).toDataURL(), path.join(root,'src','renderer','assets','workshop.png'));
    fs.writeFileSync(input, JSON.stringify({...fixture,avatarUrl:avatar}));
    await app.evaluate(({dialog}, file) => {dialog.showOpenDialog = async () => ({canceled:false,filePaths:[file]});},input);
    await button('Мастерская').click();
    await page.locator('.prep-rail').getByRole('button',{name:'Группа',exact:true}).click();
    await button('Импорт из JSON').click();
    await art(modal().locator('.combat-portrait'));
    await button('Импортировать персонажа').click();
    let hero = (await profile()).party.find(row => row.name === fixture.name);
    const id = hero.id;
    const partyCard = page.locator(`[data-party-member="${id}"]`);
    await art(partyCard.locator('.combat-portrait'));
    const record = (await profile()).partyDetails[id];
    assert.equal(record.portraitSource,'ttg');
    await partyCard.locator('[data-party-action="edit"]').click();
    await modal().getByText('Инициатива и черты',{exact:true}).click();
    await modal().locator('[name=initiativeModifier]').fill('4');
    await modal().locator('[name=initiativeAlert]').check();
    await modal().locator('[name=initiativeReady]').check();
    await button('Сохранить персонажа').click();
    fs.writeFileSync(input, JSON.stringify({...fixture,avatarUrl:otherAvatar}));
    await partyCard.locator('[data-party-action="update-json"]').click();
    await art(modal().locator('.combat-portrait'));
    await button('Применить изменения').click();
    assert.notEqual((await profile()).partyDetails[id].portraitId,record.portraitId);
    assert.equal((await profile()).partyDetails[id].initiative.modifier,4);

    // Exercise the official shared DTO and avatar route without a real person's sheet.
    const sharedId = '12865a29-d605-4fcc-abbf-2ad99fc8242a';
    const sharedPath = '/s3/character-sheet/check/fixture.png';
    await app.evaluate((_electron,{body,image,sharedPath}) => {
      const network = globalThis.fetch;
      globalThis.fetch = (input, config) => {
        const url = new URL(input);
        if (url.pathname === '/api/v2/tools/character-sheet/shared/workshop_e2e') return Promise.resolve(new Response(
          JSON.stringify(body),{headers:{'content-type':'application/json'}}));
        if (url.origin === 'https://new.ttg.club' && url.pathname === sharedPath) return Promise.resolve(new Response(
          Buffer.from(image.split(',')[1],'base64'),{headers:{'content-type':'image/png','cache-control':'public, max-age=60'}}));
        return network(input,config);
      };
    }, {body:{id:sharedId,name:'Мира',data:{...fixture,id:sharedId,name:'Мира',avatarUrl:sharedPath}},image:otherAvatar,sharedPath});
    const shared = await page.evaluate(async () => {
      const {state} = await window.workshop.load();
      return window.workshop.partyFile({campaignId:state.context.campaign,id:null,source:'shared',
        link:'https://new.ttg.club/tools/character-sheet/shared/workshop_e2e'});
    });
    assert.match(shared.avatar,/^data:image\/png/);
    await act({type:'apply-party-json',previewId:shared.previewId});
    const ally = (await profile()).party.find(row => row.name === 'Мира');
    assert((await profile()).partyDetails[ally.id].portraitId);

    const creature = await page.evaluate(async () => (await window.workshop.reference({
      type:'detail',category:'bestiary',slug:'adult-red-dragon-mm',purpose:'encounter'
    })).creature);
    assert.match(creature.speeds,/летая 80 фт\., лазая 40 фт\./);
    const member = (row) => ({side:'player',memberId:row.id,quantity:1,initiative:null,
      block:{name:row.name,armor:row.armorClass,hp:row.maxHp}});
    await act({type:'save-encounter',id:null,fields:{name:'Проверка инициативы', levels:[4,4],
      groups:[member(hero),member(ally),{side:'enemy',quantity:1,initiative:null,block:creature}]}});
    await page.reload();
    await button('На игре').click();
    await button('Бой').click();
    await initiative();
    assert.equal((await profile()).battle,null);
    const row = name => modal().locator('[data-init-row]').filter({has:page.getByText(name,{exact:true})});
    await modal().getByRole('spinbutton',{name:'Инициатива: Мира'}).fill('22');
    await modal().getByRole('combobox',{name:'Бросок: '+hero.name}).selectOption('advantage');
    await modal().getByRole('combobox',{name:'Бросок: '+creature.name}).selectOption('disadvantage');
    await page.evaluate(() => {
      window.savedRandom = Math.random;
      const dice = [2,8,3,17,7];
      Math.random = () => (dice.shift() - 1) / 20 + .001;
    });
    await button('Бросить всем').click();
    await page.evaluate(() => {Math.random = window.savedRandom;});
    await expect(row(hero.name).locator('.initiative-die')).toHaveText(['2','8','3']);
    await expect(row(hero.name).locator('.initiative-die.used')).toHaveText('3');
    await expect(row(hero.name)).toContainText('Применён 3 + 4 = 7');
    await expect(row(creature.name).locator('.initiative-die')).toHaveText(['17','7']);
    await expect(row(creature.name).locator('.initiative-die.used')).toHaveText('7');
    await expect(modal().getByRole('spinbutton',{name:'Инициатива: Мира'})).toHaveValue('22');
    await page.screenshot({path:path.join(base,'dice.png'),animations:'disabled'});

    await modal().getByRole('spinbutton',{name:'Инициатива: '+creature.name}).fill('8');
    await button(hero.name+': обменяться инициативой').click();
    await expect(modal().locator('[data-init-candidates]')).not.toContainText(creature.name);
    await button('Мира · 22').click();
    await expect(modal().getByRole('spinbutton',{name:'Инициатива: '+hero.name})).toHaveValue('22');
    await expect(modal().getByRole('spinbutton',{name:'Инициатива: Мира'})).toHaveValue('7');
    await expect(button(hero.name+': обменяться инициативой')).toBeDisabled();
    await modal().getByRole('button',{name:'Начать бой',exact:true}).click();
    await expect(page.locator('.turn-name')).toHaveText(hero.name);
    await art(card(hero.name).locator('.combat-portrait'));
    await expect(card(hero.name)).toContainText('Применён 3 + 4 = 7');
    const before = (await profile()).battle;
    assert.equal(before.order.find(row => row.memberId === id).alertUsed,true);
    assert.equal(before.order.find(row => row.memberId === id).lastInitiativeRoll.applied,3);

    await button('Настройки показа').click();
    await modal().locator('[name=armor]').check();
    await modal().locator('[name=speeds]').check();
    await button('Сохранить настройки показа').click();
    const viewerPromise = app.waitForEvent('window');
    await button('Показать игрокам').click();
    const viewer = await viewerPromise;
    await art(viewer.locator('.player-card.current .player-token'));
    await card(creature.name).getByRole('button',{name:'Сделать активным: '+creature.name}).click();
    await expect(viewer.locator('.player-card.current')).toContainText('летая 80 фт.');
    await expect(viewer.locator('.player-card.current')).toContainText('лазая 40 фт.');
    await expect(viewer.locator('.player-card.current')).toContainText('КД');
    await button('Скрыть от игроков').click();
    await initiative();
    await expect(row(hero.name)).toContainText('Всегда начеку');
    await expect(button(hero.name+': обменяться инициативой')).toBeEnabled();
    await modal().getByRole('button',{name:'Начать бой',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Переключить активный бой?'})).toBeVisible();
    await modal().locator('[name=confirmReplace]').fill('ДА');
    await button('Подтвердить').click();
    await expect(page.locator('#entry-dialog')).toBeHidden();
    const next = await profile();
    assert.notEqual(next.battle.id,before.id);
    assert.equal(next.battle.publicOptions.armor,true);
    assert.equal(next.battle.publicOptions.speeds,true);
    assert.equal(next.partyDetails[id].initiative.alwaysReady,true);
    await app.close();
    await open();
    await button('Продолжить сеанс').click();
    assert.deepEqual((await profile()).battle,next.battle);
    await art(card(hero.name).locator('.combat-portrait'));
    console.log(JSON.stringify({profile:base,dragonSpeed:creature.speeds,heroAvatar:'export',sharedAvatar:'fixture'}));
  } finally { await app?.close().catch(() => {}); }
})().catch(error => {console.error(error.message); console.error(base); process.exitCode = 1;});
