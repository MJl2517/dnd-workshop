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
    const api=window.workshop;
    const {state}=await api.load();
    const {creature}=await api.reference({type:'detail',category:'bestiary',slug:'drow-mage-of-lolth-fraif'});
    await api.act({type:'save-encounter',campaignId:state.context.campaign,id:null,fields:{
      name:'Проверка заклинаний',levels:[5],groups:[{side:'enemy',quantity:1,initiative:12,block:creature}]
    }});
  });
  await app.close();
  await open();
  await button('На игре').click();
  await button('Бой').click();
  await button('Заготовки и бои').click();
  for(const id of ['#encounter-dialog','#entry-form']) await node(id).getByRole('button',{name:'Начать бой',exact:true}).click();
  const drow=card('Дроу маг Ллос');
  await expect(drow).toBeVisible();
  const original=(await state()).battle;
  await drow.locator('[data-fighter-stat]').click();
  const prose=node('.monster-prose').filter({hasText:'Использование заклинаний'});
  await expect(prose).toContainText('1/день:');
  await expect(prose.locator('[data-ttg-kind=spells]')).toHaveCount(5);
  for(const [slug,name] of [['mage-armor-phb','Доспехи мага'],['armor-class-phb','Класс Доспеха']]){
    await prose.locator('[data-ttg-slug="'+slug+'"]').first().click();
    await expect(node('#reference-detail-body')).not.toBeEmpty({timeout:16000});
    console.log(slug,await node('#reference-detail-title').textContent());
    await expect(node('#reference-detail-title')).toContainText(new RegExp(name,'i'));
    if(slug==='mage-armor-phb'){
      await node('#reference-detail-body [data-ttg-slug=armor-class-phb]').first().click();
      await expect(node('#reference-detail-body')).not.toBeEmpty({timeout:16000});
      await expect(node('#reference-detail-title')).toHaveText('Класс доспеха');
      await node('#reference-back').click();
      await expect(node('#reference-detail-title')).toHaveText('Доспехи мага');
    }
    await page.keyboard.press('Escape');
    await expect(prose).toBeVisible();
  }
  assert.equal((await state()).battle.round,original.round);
  const ipPin=await page.evaluate(async()=>{
    const api=window.workshop;
    const {state:{context:{campaign}}}=await api.load();
    await api.act({type:'save-party-member',campaignId:campaign,id:null,fields:{name:'Руна',level:3}});
    await api.room({type:'add-account',campaign,name:'Тест'});
    return api.room({type:'start',campaign,address:'127.0.0.1',port:8888});
  });
  const opened=app.waitForEvent('window');
  await app.evaluate(({BrowserWindow},url)=>{
    globalThis.roomTest=new BrowserWindow({show:false,width:390,height:844,webPreferences:{partition:'temp-room',sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    return roomTest.loadURL(url);
  },ipPin.ip+'/#'+ipPin.pin);
  const phone=await opened;
  phone.setDefaultTimeout(12500);
  phone.on('pageerror',err=>errors.push(err.message));
  await phone.getByRole('button',{name:'Тест'}).click();
  await phone.getByRole('button',{name:'Руна'}).click();
  await expect(phone.locator('main')).toContainText('Ждём');
  await page.evaluate(async()=>{
    const api=window.workshop;
    const {state:{context:{campaign}}}=await api.load();
    const [user]=(await api.room({type:'status'})).users;
    await api.room({type:'approve',campaign,id:user.id,hero:user.hero});
  });
  await phone.locator('[data-tab="7"]').click();
  await phone.locator('#lookup input[type=search]').fill('Дроу маг Ллос');
  await phone.locator('#lookup button.primary').click();
  await phone.locator('.lookup-row').first().click();
  const spell=phone.locator('[data-ttg-slug=summon-fiend-phb]');
  await spell.click();
  await expect(phone.locator('#detail h2')).toContainText('Призыв');
  await phone.locator('#detail > button').click();
  await expect(spell).toBeVisible();
  assert.deepEqual(errors,[]);
  console.log('PASS saved TTG encounter, nested lists, spell and glossary, web room');
}
run().catch(async err=>{console.error(err,errors,await node('#reference-detail-status').textContent().catch(()=>''));process.exitCode=1;}).finally(()=>app?.close());
