const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');
const root = path.resolve(__dirname, '..');
const previous = process.env.WORKSHOP_PREVIOUS;
const profile = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(),'workshop-0224-'));
const evidence = process.env.WORKSHOP_0224_SHOTS;
let app, page, home, sibling, setting, npcId;

const button = (name, scope = page) => scope.getByRole('button',{name,exact:true});
const form = () => page.locator('#entry-form');
const prep = name => button(name,page.locator('.prep-rail')).click();
const settings = () => page.locator('#settings');
const state = () => page.evaluate(() => window.workshop.load());
const act = action => page.evaluate(async action => {
  const {state} = await window.workshop.load();
  return window.workshop.act({campaignId:state.context.campaign,...action});
},action);
const jump = name => button(name).click();

async function open(project) {
  app = await _electron.launch({ executablePath:path.join(project,'.runtime','electron.exe'),
    args:[project,'--workshop-data='+profile,'--force-device-scale-factor=1'] });
  page = await app.firstWindow();
  page.setDefaultTimeout(7500);
  await page.setViewportSize({width:1366,height:768});
  await expect(page.getByRole('heading',{name:'Стол мастера'})).toBeVisible();
}

async function shot(name) {
  if (!evidence) return;
  fs.mkdirSync(evidence,{recursive:true});
  await page.screenshot({path:path.join(evidence,name),animations:'disabled'});
}

async function seedLegacy() {
  const {state:initial} = await state();
  home = initial.context.campaign;
  setting = initial.context.setting;
  sibling = initial.campaigns.find(row=>row.id!==home && row.settingId===setting).id;
  await act({type:'note',area:'journal',text:'Отметка старой версии про сигнальную башню.'});
  await act({type:'save-session',id:null,title:'Ночной дозор',date:'2026-01-02',status:'done',prep:30,play:90});
  await act({type:'save-npc',id:null,fields:{name:'Мира Таль',role:'Смотрительница маяка',scope:'setting',tags:'Дозор'}});
  npcId = (await state()).state.settings.find(item=>item.id===setting).npcs.at(-1).id;
  await act({type:'save-context-rule',level:'setting',id:setting,ruleId:null,name:'Маяк в тумане',text:'Колокол звучит один раз за раунд.'});
  await act({type:'select',level:'campaign',id:sibling});
  await act({type:'save-session',id:null,title:'Соседняя встреча',date:'2026-01-03',status:'done',prep:15,play:60});
  await act({type:'select',level:'campaign',id:home});
}

async function testChronicle() {
  await jump('Мастерская');
  await prep('Хроника');
  const timeline = page.locator('[data-chronicle-list]');
  const card = page.locator('#chronicle-dialog');
  await expect(timeline).toContainText('Ночной дозор');
  await timeline.getByText('Прежние записи').click();
  await expect(timeline).toContainText('Отметка старой версии');
  await jump('Сессия');
  await form().locator('[name=title]').fill('Под туманным маяком');
  await form().locator('[name=number]').fill('2');
  await form().locator('[name=planned]').fill('Проверить огни в гавани.');
  await button('Сохранить',form()).click();
  await expect(card).toContainText('Проверить огни в гавани.');
  await button('Добавить событие',card).click();
  await form().locator('[name=title]').fill('Зазвонил колокол');
  await form().locator('[name=happened]').fill('На пристани услышали тревогу.');
  const picker = form().locator('[data-links-picker]');
  await picker.getByRole('searchbox').fill('Ночной');
  await button('+ Ночной дозор',picker).click();
  await button('Сохранить',form()).click();
  await expect(card).toContainText('На пристани услышали тревогу.');
  await card.getByRole('link',{name:'Ночной дозор',exact:true}).click();
  await expect(card.getByRole('heading',{name:'Ночной дозор'})).toBeVisible();
  await button('Назад',card).click();
  await expect(card.getByRole('heading',{name:'Зазвонил колокол'})).toBeVisible();
  await button('Изменить',card).click();
  await form().locator('[name=happened]').fill('На пристани услышали три удара.');
  await button('Сохранить',form()).click();
  await expect(card).toContainText('три удара');
  await button('Закрыть хронику',card).click();
  await expect(timeline.locator('.chronicle-card').first()).toContainText('Под туманным маяком');
  await shot('01-Хроника.png');
  await page.locator('[data-chronicle-query]').fill('колокол');
  await expect(timeline.getByRole('link',{name:'Зазвонил колокол'})).toBeVisible();
  await jump('Поиск');
  await page.locator('#query').fill('три удара');
  await page.locator('#results').getByRole('button',{name:/Зазвонил колокол/}).click();
  await expect(card).toContainText('три удара');
  await button('Закрыть хронику',card).click();
  await jump('Главная');
  await page.locator('#campaign-select').selectOption(sibling);
  await jump('Мастерская');
  await prep('Хроника');
  await expect(timeline).toContainText('Соседняя встреча');
  await expect(timeline).not.toContainText('Зазвонил колокол');
  await jump('Главная');
  await page.locator('#campaign-select').selectOption(home);
}

async function testNpc() {
  await jump('Мастерская');
  await prep('NPC');
  await button('Открыть NPC Мира Таль').click();
  const meeting = page.getByRole('switch',{name:'Игроки встречали'});
  await expect(meeting).not.toBeChecked();
  await meeting.check();
  await expect.poll(async()=> (await state()).state.profiles[home].encounteredNpcs).toEqual([npcId]);
  await shot('02-Отметка-NPC.png');
  await jump('Закрыть NPC');
  await jump('Не встречали');
  await expect(page.locator('#npc-prep')).toContainText('NPC не найдены');
  await jump('Встречали');
  await expect(button('Открыть NPC Мира Таль')).toBeVisible();
  await jump('Главная');
  await page.locator('#campaign-select').selectOption(sibling);
  await jump('Мастерская');
  await prep('NPC');
  await button('Открыть NPC Мира Таль').click();
  await expect(meeting).not.toBeChecked();
  await jump('Закрыть NPC');
  await jump('Главная');
  await page.locator('#campaign-select').selectOption(home);
}

async function testSettings() {
  const dialog = settings();
  await jump('Мастерская');
  await page.locator('#timer-toggle').click();
  await expect(page.locator('#timer-toggle')).toHaveAttribute('aria-pressed','true');
  await jump('Настройки');
  await dialog.getByRole('switch',{name:'КД участников'}).check();
  await dialog.getByRole('switch',{name:'Скорости участников'}).check();
  await button('Сохранить настройки показа',dialog).click();
  await expect(dialog).toContainText('Настройки показа сохранены');
  await shot('03-Настройки-боя.png');
  await button('Статистика',dialog).click();
  await button('Сбросить счётчики…',dialog).click();
  const confirm = page.locator('#statistics-confirm');
  await expect(confirm).toBeVisible();
  await button('Удерживайте для сброса',confirm).click();
  await confirm.getByText('Подтвердить без удержания').click();
  assert.equal((await state()).state.profiles[home].statisticsBaseline,undefined);
  await shot('04-Сброс-статистики.png');
  await confirm.locator('#statistics-word').fill('СБРОС');
  await button('Сбросить статистику',confirm).click();
  await expect(confirm).toBeHidden();
  const snapshot = await state();
  assert(snapshot.state.profiles[home].statisticsBaseline.timing.prep > 0);
  assert(snapshot.timing.running);
  assert.equal(snapshot.state.profiles[sibling].statisticsBaseline,undefined);
  const { scopeStats } = await import('../src/features/sessions/statistics.mjs');
  assert.equal(scopeStats(snapshot.state,'campaign',undefined,snapshot.timing.totals).completed,0);
  assert.equal(scopeStats(snapshot.state,'setting',undefined,snapshot.timing.totals).completed,1);
  assert.equal(scopeStats(snapshot.state,'system',undefined,snapshot.timing.totals).completed,1);
  assert.equal(snapshot.state.profiles[home].sessions.length,2);
  assert.equal(snapshot.state.profiles[home].chronicleEvents.length,1);
  await expect.poll(async()=> (await state()).timing.totals[home].prep).toBeGreaterThan(snapshot.state.profiles[home].statisticsBaseline.timing.prep);
  await button('Вернуть полную статистику',dialog).click();
  await expect(dialog).toContainText('Полная статистика восстановлена');
  const restored = await state();
  assert.equal(scopeStats(restored.state,'campaign').completed,1);
  await button('Сбросить счётчики…',dialog).click();
  await expect(confirm).toBeVisible();
  const hold = button('Удерживайте для сброса',confirm);
  await hold.focus();
  await expect.poll(()=>page.evaluate(()=>document.hasFocus())).toBe(true);
  await page.keyboard.down('Space');
  await expect(hold).toHaveClass(/holding/);
  await expect(confirm).toBeHidden({timeout:3500});
  await page.keyboard.up('Space');
  await button('Вернуть полную статистику',dialog).click();
  await expect(dialog).toContainText('Полная статистика восстановлена');
  await button('Поиск',dialog).click();
  await dialog.locator('[name=monsters]').selectOption('ttg');
  await dialog.locator('[name=rules]').selectOption('local');
  await button('Сохранить приоритеты',dialog).click();
  await expect(dialog).toContainText('Приоритеты сохранены');
  await button('Закрыть настройки',dialog).click();
  await jump('Поиск');
  await expect(page.locator('#search-ttg-toggle')).not.toBeChecked();
  await page.locator('#query').fill('Маяк в тумане');
  await expect(page.locator('#results')).toContainText('Маяк в тумане');
  await jump('Закрыть поиск');
  await jump('Справочник');
  await button('Правила',page.locator('#reference')).click();
  await expect(page.locator('#reference-local-rules')).toContainText('Маяк в тумане');
  await expect(page.locator('#reference-remote')).toBeHidden();
  await jump('Закрыть справочник');
  await app.evaluate(() => {
    const request = globalThis.fetch;
    globalThis.fetch = (input, config) => {
      const url = new URL(input);
      if (!url.pathname.endsWith('/full-text-search')) return request(input,config);
      return Promise.resolve(Response.json({items:[
        {url:'wolf-test-mm',type:'bestiary',name:{rus:'Волк',eng:'Wolf'},source:{name:{label:'MM'}}},
        {url:'wolf-test-phb',type:'glossary',name:{rus:'Правило волка',eng:'Wolf Rule'},source:{name:{label:'PHB'}}}
      ]}));
    };
  });
  await jump('Поиск');
  await page.locator('#query').fill('Wolf');
  await expect(page.locator('#results')).toContainText('Wolf');
  await expect(page.locator('#search-priority-results')).toBeHidden();
  await page.locator('#search-ttg-toggle').check();
  await expect(page.locator('#search-priority-results')).toContainText('Волк');
  await expect(page.locator('#search-priority-results')).not.toContainText('Правило волка');
  await expect(page.locator('#search-ttg-results')).toContainText('Правило волка');
  await jump('Закрыть поиск');
  const saved = await act({type:'save-encounter',id:null,fields:{
    name:'Проверка экрана',levels:[4],groups:[
      {side:'enemy',initiative:12,quantity:1,block:{name:'Варг',hp:30,armor:15,speeds:'50 футов'}},
      {side:'enemy',initiative:10,quantity:1,block:{name:'Скрытый противник',hp:10,armor:12}}
    ]
  }});
  await act({type:'launch-encounter',id:saved.outcome});
  const after = await state();
  const hidden = after.state.profiles[home].battle.order.find(row=>row.name==='Скрытый противник');
  await act({type:'update-fighter',id:hidden.id,fields:{hidden:true}});
  await page.reload();
  await jump('К текущему бою');
  const next = app.waitForEvent('window');
  await jump('Показать игрокам');
  const player = await next;
  await expect(player.locator('main')).toContainText('КД 15');
  await expect(player.locator('main')).toContainText('50 футов');
  await expect(player.locator('main')).not.toContainText('Скрытый противник');
}

(async () => {
  try {
    await open(previous ?? root);
    await seedLegacy();
    if (previous) { await app.close(); await open(root); }
    await testChronicle();
    await testNpc();
    await testSettings();
    await app.close();
    await open(root);
    const restarted = await state();
    assert(restarted.state.profiles[home].encounteredNpcs.includes(npcId));
    assert(restarted.state.profiles[home].chronicleEvents[0].happened.includes('три удара'));
    assert.deepEqual(restarted.state.profiles[home].combatDisplay,{playerHp:true,enemyNames:true,armor:true,speeds:true});
    assert.equal(await page.evaluate(()=>localStorage.getItem('workshop.search.priority.monsters')),'ttg');
    await app.close();
    if (previous) {
      await open(previous);
      const rolledBack = await state();
      assert.equal(rolledBack.state.profiles[home].notes.journal,'Отметка старой версии про сигнальную башню.');
      assert.equal(rolledBack.state.profiles[home].sessions.length,2);
      assert.equal(rolledBack.state.profiles[home].battle.order.length,2);
      await act({type:'note',area:'journal',text:'Запись после отката.'});
      await app.close();
      await open(root);
      const current = await state();
      assert.equal(current.state.profiles[home].notes.journal,'Запись после отката.');
      assert.equal(current.state.profiles[home].chronicleEvents.length,1);
    }
    console.log(JSON.stringify({profile,evidence,chronicle:true,npc:true,settings:true,rollback:!!previous}));
  } finally { await app?.close().catch(()=>{}); }
})().catch(error=>{console.error(error);process.exitCode=1;});
