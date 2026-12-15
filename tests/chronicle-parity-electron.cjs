const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');
const release = path.resolve(__dirname,'..');
const previous = process.env.WORKSHOP_PREVIOUS;
const profile = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(),'workshop-0225-'));
const evidence = process.env.WORKSHOP_0225_SHOTS;
const today = new Date().toLocaleDateString('sv-SE');
let app, page, home, sibling, sessionId, stockId;
const button = (name, root = page) => root.getByRole('button',{name,exact:true});
const find = query => page.locator(query);
const jump = name => button(name).click();
const chronicle = () => find('#chronicle-dialog');
const calendar = () => find('#session-calendar');
const form = () => find('#entry-form');
const read = () => page.evaluate(()=>window.workshop.load());
const act = action => page.evaluate(async action => {
  const {state} = await window.workshop.load();
  return window.workshop.act({campaignId:state.context.campaign,...action});
},action);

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

async function seed() {
  const {state:initial} = await read();
  home = initial.context.campaign;
  sibling = initial.campaigns.find(row=>row.id!==home && row.settingId===initial.context.setting).id;
  await act({type:'note',area:'journal',text:'Исходные заметки из 0.2.24.'});
  const saved = await act({type:'save-chronicle',kind:'session',id:null,fields:{
    title:'Переправа в сумерках',number:7,date:today,status:'plan',prep:null,play:null,planned:'Проверить огни.',tags:'Причал',links:[]
  }});
  sessionId = saved.outcome.slice(8);
  await act({type:'save-chronicle',kind:'session',id:null,fields:{
    title:'Первый путь',number:6,date:today,status:'done',prep:40,play:150,happened:'Следопыты нашли тропу.',tags:'Река',links:[]
  }});
  await act({type:'save-chronicle',kind:'event',id:null,fields:{title:'Сигнал у моста',sessionId,links:[],happened:'Маяк загорелся.'}});
  await act({type:'save-npc',id:null,fields:{name:'Ари Смотритель',scope:'campaign',role:'Сторож переправы'}});
  await app.evaluate(({dialog}, filename)=>{
    dialog.showOpenDialog = async()=>({canceled:false,filePaths:[filename]});
  },path.join(previous ?? release,'src','renderer','assets','play.png'));
  const stocks = await page.evaluate(async ()=>{
    const api = window.workshop;
    const {state} = await api.load();
    const campaignId = state.context.campaign;
    for (const [name,category] of [['Старая переправа','map'],['Записка дозора','handout'],['Холмы на рассвете','art']]) {
      const {previewId} = await api.stock({type:'pick',campaignId});
      await api.stock({type:'save',campaignId,id:null,previewId,fields:{name,category,scope:'campaign',tags:'Переправа'}});
    }
    return api.stock({type:'list',campaignId});
  });
  stockId = stocks.find(row=>row.category==='map').id;
  await act({type:'select',level:'campaign',id:sibling});
  await act({type:'save-chronicle',kind:'session',id:null,fields:{
    title:'Совет в башне',number:3,date:today,status:'plan',play:null,prep:null,links:[]
  }});
  await act({type:'select',level:'campaign',id:home});
}

async function checkCalendar() {
  const reminder = find('#session-reminder');
  await expect(reminder).toContainText('Скоро игра');
  await expect(reminder).toContainText('Ещё запланировано: 1');
  await shot('01-Локальное-напоминание.png');
  await jump('Календарь игр');
  const todayCell = calendar().locator(`[data-calendar-day="${today}"]`);
  const list = calendar().locator('[data-calendar-day-list]');
  await expect(list.getByRole('button')).toHaveCount(3);
  await button('Следующий месяц',calendar()).click();
  await expect(list).toContainText('Выберите день');
  await button('Предыдущий месяц',calendar()).click();
  await todayCell.click();
  await calendar().getByRole('switch',{name:'Текущая кампания'}).check();
  await expect(list.getByRole('button')).toHaveCount(2);
  await calendar().getByRole('switch',{name:'Текущая кампания'}).uncheck();
  await shot('02-Календарь-игр.png');
  await list.getByRole('button',{name:/Совет в башне/}).click();
  await expect(chronicle()).toContainText('Совет в башне');
  assert.equal((await read()).state.context.campaign,sibling);
  await button('Закрыть хронику',chronicle()).click();
  await expect(calendar()).toBeVisible();
  await expect(todayCell).toBeFocused();
  await expect(list.getByRole('button')).toHaveCount(3);
  await button('Напоминания…',calendar()).click();
  const settings = find('#session-reminder-settings');
  await settings.locator('[name=days]').fill('2');
  await button('Сохранить напоминания',settings).click();
  await button('Закрыть календарь',calendar()).click();
  await button('До завтра',reminder).click();
  await expect(reminder).toBeVisible();
  await button('Скрыть',reminder).click();
  await expect(reminder).toBeHidden();
  await assert.rejects(act({type:'save-chronicle',kind:'event',id:null,fields:{title:'Чужая картинка',links:['stock-'+stockId]}}),/ссылки/);
  await find('#campaign-select').selectOption(home);
}

async function openSession() {
  await jump('Мастерская');
  await button('Хроника',find('.prep-rail')).click();
  await find('[data-chronicle-list]').getByRole('link',{name:'Переправа в сумерках',exact:true}).click();
  await expect(chronicle()).toContainText('Проверить огни');
}

async function stageDraft() {
  await openSession();
  await button('Изменить',chronicle()).click();
  await form().locator('[name=happened]').fill('**Колокол у переправы**\n\n- Встретили сторожа\n- Нашли ключ.');
  const picker = form().locator('[data-links-picker]');
  for (const [query, name] of [
    ['переправа','+ Старая переправа · Карты'],['ари','+ Ари Смотритель · NPC'],['записка','+ Записка дозора · Раздатка']
  ]) {
    await picker.getByRole('searchbox').fill(query);
    await button(name,picker).click();
  }
  await expect(form().locator('[data-draft-status]')).toHaveText('Черновик сохранён локально');
  await expect(form().locator('[data-draft-recover]')).toBeHidden();
  await shot('03-Сохранённый-черновик.png');
  await button('Отмена',form()).click();
  assert.equal((await read()).state.profiles[home].sessionDetails[sessionId].happened,'');
}

async function restoreDraft() {
  await expect(find('#session-reminder')).toBeHidden();
  await openSession();
  await button('Изменить',chronicle()).click();
  await expect(form().locator('[data-draft-status]')).toHaveText('Черновик восстановлен');
  await expect(form().locator('[name=happened]')).toHaveValue(/Колокол у переправы/);
  await expect(form().locator('[data-chronicle-picked]')).toContainText('Записка дозора');
  await button('Сохранить',form()).click();
  await expect(chronicle().locator('.chronicle-prose strong')).toHaveText('Колокол у переправы');
  await expect(chronicle()).toContainText('Связанные материалы');
  await shot('04-Сессия-и-материалы.png');
  const map = button('Старая переправа · Карты',chronicle());
  await map.click();
  await expect(find('#stock-dialog')).toBeVisible();
  await expect.poll(()=>find('#stock-dialog img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),1);
  await page.keyboard.press('Escape');
  await expect(map).toBeFocused();
  await button('Ари Смотритель · NPC',chronicle()).click();
  await expect(find('#npc-dialog')).toContainText('Сторож переправы');
  await jump('Закрыть NPC');
  await expect(chronicle()).toBeVisible();
  await expect(button('Ари Смотритель · NPC',chronicle())).toBeFocused();
  await button('Записка дозора · Раздатка',chronicle()).click();
  await expect(find('#stock-title')).toHaveText('Записка дозора');
  await page.keyboard.press('Escape');
  await button('Закрыть хронику',chronicle()).click();
  await page.getByText('Период, теги и материалы',{exact:true}).click();
  await find('[data-chronicle-material-filter]').selectOption('Карты');
  const timeline = find('[data-chronicle-list]');
  await expect(timeline).toContainText('Переправа в сумерках');
  await expect(timeline).not.toContainText('Первый путь');
  await button('Управление тегами').click();
  const tags = find('#chronicle-tags');
  await tags.getByRole('searchbox').fill('Причал');
  await button('Переименовать',tags).click();
  await form().locator('[name=name]').fill('Гавань');
  await button('Сохранить тег',form()).click();
  await jump('Закрыть теги');
  await expect(timeline).toContainText('Гавань');
}

async function checkBulk() {
  await jump('Мастерская');
  await button('Хроника',find('.prep-rail')).click();
  await jump('Выбрать сессии');
  await page.getByRole('checkbox',{name:'Выбрать: Переправа в сумерках'}).check();
  await jump('Удалить выбранные (1)…');
  await button('Удалить',form()).click();
  await expect(find('#entry-dialog')).toContainText('Введите УДАЛИТЬ');
  await form().locator('[name=word]').fill('УДАЛИТЬ');
  await button('Удалить',form()).click();
  const timeline = find('[data-chronicle-list]');
  await expect(timeline).toContainText('Без сессии');
  await expect(timeline).toContainText('Сигнал у моста');
  assert.equal((await read()).state.profiles[home].chronicleEvents[0].sessionId,null);
}

async function checkDraftConflict() {
  await openSession();
  await button('Изменить',chronicle()).click();
  await form().locator('[name=happened]').fill('После встречи появился новый черновик.');
  await button('Отмена',form()).click();
  await button('Закрыть хронику',chronicle()).click();
  await act({type:'save-session',id:sessionId,title:'Переправа в сумерках',date:today,status:'done',prep:35,play:100});
  await page.reload();
  await openSession();
  await button('Изменить',chronicle()).click();
  await expect(form().locator('[data-draft-status]')).toHaveText('Запись изменилась после создания черновика.');
  await expect(form().locator('[name=happened]')).toHaveValue(/Колокол у переправы/);
  await button('Восстановить черновик',form()).click();
  await expect(form().locator('[name=happened]')).toHaveValue(/новый черновик/);
  await button('Удалить черновик',form()).click();
  await expect(form().locator('[name=status]')).toHaveValue('done');
  await expect(form().locator('[name=happened]')).toHaveValue(/Колокол у переправы/);
  await button('Отмена',form()).click();
  await button('Закрыть хронику',chronicle()).click();
  await jump('Главная');
}

(async()=>{
  try {
    await open(previous ?? release);
    await seed();
    await app.close();
    await open(release);
    await checkCalendar();
    await stageDraft();
    await app.close();
    await open(release);
    await restoreDraft();
    const updated = (await read()).state.profiles[home].chronicleAttachments['session-'+sessionId];
    assert.equal(updated.length,3);
    await app.close();
    if (previous) {
      await open(previous);
      assert.deepEqual((await read()).state.profiles[home].chronicleAttachments['session-'+sessionId],updated);
      await openSession();
      await button('Изменить',chronicle()).click();
      await form().locator('[name=planned]').fill('Проверить огни. Дополнение в предыдущей версии.');
      await button('Сохранить',form()).click();
      await expect(chronicle()).toContainText('Дополнение в предыдущей версии.');
      await button('Закрыть хронику',chronicle()).click();
      await act({type:'note',area:'journal',text:'Запись, сделанная в 0.2.24 после отката.'});
      await app.close();
    }
    await open(release);
    assert.deepEqual((await read()).state.profiles[home].chronicleAttachments['session-'+sessionId],updated);
    if (previous) assert.match((await read()).state.profiles[home].notes.journal,/после отката/);
    await checkDraftConflict();
    await checkBulk();
    console.log(JSON.stringify({profile,evidence,calendar:true,drafts:true,materials:true,tags:true,bulk:true,rollback:!!previous}));
  } finally { await app?.close().catch(()=>{}); }
})().catch(error=>{console.error(error);process.exitCode=1;});
