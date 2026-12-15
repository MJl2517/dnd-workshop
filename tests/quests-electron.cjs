const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');

const release=path.resolve(__dirname,'..');
const previous=process.env.WORKSHOP_PREVIOUS;
const shots=process.env.WORKSHOP_0230_SHOTS;
const profileRoot=fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR||os.tmpdir(),'workshop-0230-quests-'));
const title='Огни над Стеклянной гаванью';
const longTitle='Переправить дозорных через затопленные галереи Старой обсерватории до начала прилива';
const errors=[];
let app,gm;
const button=(name,page=gm)=>page.getByRole('button',{name,exact:true});
const find=selector=>gm.locator(selector);
const form=()=>find('#entry-form');
const field=name=>form().locator(`[name="${name}"]`);
const card=name=>find('.quest-card').filter({has:gm.getByRole('heading',{name,exact:true})});
const playerPanel=player=>player.locator('#player-quests');
const visibleQuest=(player,name)=>playerPanel(player).locator('details').filter({has:player.getByText(name,{exact:true})});
const read=()=>gm.evaluate(()=>window.workshop.load());
const profile=async()=>{const {state}=await read();return state.profiles[state.context.campaign];};
const act=action=>gm.evaluate(async action=>{
  const {state}=await window.workshop.load();
  return window.workshop.act({campaignId:state.context.campaign,...action});
},action);

async function open(project=release) {
  app=await _electron.launch({executablePath:path.join(project,'.runtime','electron.exe'),
    args:[project,'--workshop-data='+profileRoot,'--force-device-scale-factor=1']});
  gm=await app.firstWindow();
  gm.on('pageerror',error=>errors.push(error.stack));
  await gm.setViewportSize({width:1600,height:900});
  await expect(gm.getByRole('heading',{name:'Стол мастера'})).toBeVisible();
}
async function close() {await app.close();app=null;}
async function showHub() {
  await button('На игре').click();
  const opened=app.waitForEvent('window');
  await button('Экран игроков').click();
  const player=await opened;
  player.on('pageerror',error=>errors.push(error.stack));
  await expect(player.locator('#player-hub-neutral')).toBeVisible();
  return player;
}
async function questPage() {
  await button('Мастерская').click();
  await button('Квесты').click();
  await expect(gm.getByRole('heading',{name:'Квесты',exact:true})).toBeVisible();
}
async function fillQuest(name,description,notes,tasks=[]) {
  await button('Новый квест').click();
  await field('title').fill(name);
  await field('description').fill(description);
  await field('notes').fill(notes);
  for(const [index,text] of tasks.entries()) {
    await button('Добавить пункт').click();
    await form().getByRole('textbox',{name:`Описание пункта ${index+1}`,exact:true}).fill(text);
  }
}
async function saveQuest(name) {
  await button('Сохранить квест').click();
  await expect(card(name)).toBeVisible();
}
async function settings() {
  await find('#settings-open').click();
  await find('[data-settings-section=hub]').click();
  return find('[data-hub-settings]');
}
async function saveLayout() {
  await button('Сохранить раскладку').click();
  await expect(find('[data-settings-status]')).toHaveText('Раскладка сохранена.');
  await button('Закрыть настройки').click();
}
async function shot(name,page=gm) {
  if(!shots) return;
  fs.mkdirSync(shots,{recursive:true});
  await page.screenshot({path:path.join(shots,name),animations:'disabled'});
}
async function capture(player,width,height,zoom) {
  await player.setViewportSize({width,height});
  await app.evaluate(({BrowserWindow},zoom)=>BrowserWindow.getAllWindows().find(w=>w.title==='Экран игроков').webContents.setZoomFactor(zoom),zoom);
  await expect.poll(()=>player.evaluate(()=>devicePixelRatio)).toBe(zoom);
}
async function inspectLayout(player,{left,bottom}) {
  const box=await player.evaluate(()=>{
    const bounds=selector=>{const {left,top,right,bottom}=document.querySelector(selector).getBoundingClientRect();return {left,top,right,bottom};};
    return {stage:bounds('.hub-stage'),panel:bounds('#player-quests'),clock:bounds('#player-hub-clock'),width:innerWidth,height:innerHeight};
  });
  assert.ok(box.panel.left>=0 && box.panel.right<=box.width && box.panel.bottom<=box.height);
  assert.ok(Math.abs(box.stage.right-box.stage.left-box.width)<1);
  assert.ok(left?box.panel.left<box.width/2:box.panel.left>box.width/2);
  assert.ok(bottom?box.clock.top>=box.stage.bottom:box.clock.bottom<=box.stage.top);
}

(async()=>{
  await open(previous||release);
  const initial=await read();
  const campaign=initial.state.context.campaign;
  const sibling=initial.state.campaigns.find(row=>row.id!==campaign&&row.settingId===initial.state.context.setting).id;
  assert.equal((await profile()).quests,undefined);
  await act({type:'note',area:'journal',text:'Исходная запись из предыдущего релиза'});
  if(previous) {await close();await open();}
  assert.equal((await profile()).notes.journal,'Исходная запись из предыдущего релиза');
  await questPage();
  await fillQuest('Зов каравана','Узнайте, где остановился обоз.','GM_NO_CLOCK');
  assert.ok(await field('mode').locator('option[value=date]').evaluate(option=>option.disabled));
  assert.ok(await field('mode').locator('option[value=duration]').evaluate(option=>option.disabled));
  await saveQuest('Зов каравана');
  await expect(card('Зов каравана')).toContainText('0 из 0 · 0%');
  assert.equal((await profile()).quests[0].deadline,null);

  const player=await showHub();
  await player.evaluate(()=>{
    window.hubEvents=[];
    window.addEventListener('workshop:hub',event=>hubEvents.push(event.detail));
    window.addEventListener('workshop:show',event=>hubEvents.push(event.detail.hub));
  });
  await expect(playerPanel(player)).toBeHidden();
  await expect(player.locator('#public-game-time')).toHaveText('Не задано');
  await button('Мастерская').click();
  await button('Игровой календарь').click();
  await find('[data-game-calendar] [name=date]').fill('2024-02-28');
  await find('[data-game-calendar] [name=time]').fill('23:55');
  await button('Сохранить игровое время').click();
  await expect(player.locator('#public-game-time')).toHaveText('23:55');
  await button('Квесты').click();
  await fillQuest(title,'Зажгите сигнальные огни на причалах, пока корабли ещё вне гавани.','Смотритель оставил второй ключ под фонарём.',
    ['Поднять сигнальный фонарь','Найти хранителя маяка']);
  await form().getByRole('button',{name:'Поднять пункт',exact:true}).nth(1).click();
  await form().getByRole('checkbox',{name:'Пункт 1 выполнен',exact:true}).check();
  await field('mode').selectOption('duration');
  await field('unit').selectOption('days');
  await expect(form().locator('[data-quest-preview]')).toContainText('29 февраля 2024 г. · 23:55');
  await shot('01 Редактор квеста.png');
  await saveQuest(title);
  await expect(card(title)).toContainText('1 из 2 · 50%');
  await expect(card(title).locator('.quest-tasks label')).toHaveText(['Найти хранителя маяка','Поднять сигнальный фонарь']);
  await expect(playerPanel(player)).toBeHidden();
  await card(title).getByRole('button',{name:'Показать игрокам',exact:true}).click();
  await expect(playerPanel(player)).toBeVisible();
  await expect(visibleQuest(player,title)).toContainText('Осталось 1 дн.');
  await card(title).getByRole('button',{name:'Скрыть от игроков',exact:true}).click();
  await expect(playerPanel(player)).toBeHidden();
  await card(title).getByRole('button',{name:'Показать игрокам',exact:true}).click();
  await card(title).getByRole('checkbox',{name:'Поднять сигнальный фонарь',exact:true}).check();
  await expect(visibleQuest(player,title)).toContainText('2 из 2 · 100%');

  await fillQuest(longTitle,'Запасной путь проходит через архив.','GM_OBSERVATORY <img>',['Открыть архив','Проверить отметки прилива']);
  await field('mode').selectOption('date');
  await field('due-date').fill('2024-02-29');
  await field('due-time').fill('23:55');
  await expect(form().locator('[data-quest-preview]')).toContainText('29 февраля 2024 г. · 23:55');
  await saveQuest(longTitle);
  const saved=(await profile()).quests;
  assert.deepEqual(saved[1].deadline,saved[2].deadline);
  await card(longTitle).getByRole('button',{name:'Показать игрокам',exact:true}).click();
  await expect(visibleQuest(player,longTitle)).toContainText('0%');
  await shot('02 Квесты в Мастерской.png');
  await capture(player,1920,1080,1);
  await inspectLayout(player,{left:false,bottom:false});
  await visibleQuest(player,longTitle).locator('summary').click();
  await shot('03 Квесты на экране игроков.png',player);

  const layout=await settings();
  await layout.locator('[name=questPosition]').selectOption('bottom-left');
  await layout.locator('[name=questSize]').selectOption('large');
  await layout.locator('[name=clockPosition]').selectOption('bottom');
  await layout.locator('[name=clockSize]').selectOption('small');
  await layout.getByRole('switch',{name:'Анимация фона'}).uncheck();
  await shot('04 Настройки экрана игроков.png');
  await saveLayout();
  await expect(player.locator('.hub-frame')).toHaveAttribute('data-quest-position','bottom-left');
  assert.equal(await player.locator('#player-hub-neutral').evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
  await capture(player,1366,768,1.25);
  await inspectLayout(player,{left:true,bottom:true});

  for(let n=1;n<=10;n++) {
    const {outcome:id}=await act({type:'save-quest',id:null,fields:{title:`Дополнительное задание ${n}`,
      description:'Задание дозора.',notes:'GM_EXTRA',tasks:[],deadline:{mode:'none'}}});
    await act({type:'publish-quest',id,published:true});
  }
  await expect(playerPanel(player).locator('details')).toHaveCount(12);
  const scroller=playerPanel(player).getByRole('region',{name:'Список квестов'});
  await scroller.focus();
  await player.keyboard.press('End');
  await expect.poll(()=>scroller.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await player.keyboard.press('Home');
  await expect.poll(()=>scroller.evaluate(el=>el.scrollTop)).toBe(0);
  await scroller.blur();
  assert.ok(await scroller.evaluate(el=>el.scrollWidth===el.clientWidth));
  await shot('05 Крупная панель при 125 процентах.png',player);
  const currentClock=await player.locator('#public-local-time').textContent();
  const timing=visibleQuest(player,title).locator('.quest-time strong');
  await expect.poll(()=>player.locator('#public-local-time').textContent()).not.toBe(currentClock);
  await expect(timing).toHaveText('Осталось 1 дн.');

  await button('На игре').click();
  await button('+1 день').click();
  await expect(player.locator('#public-game-date')).toContainText('29 февраля');
  await expect(timing).toHaveText('Срок истёк');
  await expect(visibleQuest(player,title)).toContainText('2 из 2 · 100%');
  await button('+10 мин').click();
  await expect(player.locator('#public-game-date')).toContainText('1 марта');
  await expect(timing).toHaveText('Просрочено на 10 мин.');
  const before=await read();
  const preset=before.demo.campaigns.find(row=>row.id===campaign);
  await act({type:'start',initiative:preset.creatures.map((_row,i)=>20-i)});
  await expect(player.getByRole('heading',{name:'Боевой порядок'})).toBeVisible();
  await expect(player.locator('#player-lobby')).toBeHidden();
  await expect(player.locator('.player-card[data-slot=current]')).toBeVisible();
  await shot('06 Квесты рядом с боем.png',player);
  const battle=(await profile()).battle;
  const hide=await settings();
  await hide.getByRole('switch',{name:'Показывать панель квестов'}).uncheck();
  await hide.getByRole('switch',{name:'Показывать панель часов'}).uncheck();
  await saveLayout();
  await expect(playerPanel(player)).toBeHidden();
  await expect(player.locator('.hub-clock-label').first()).toBeHidden();
  await expect(player.getByRole('heading',{name:'Боевой порядок'})).toBeVisible();
  assert.deepEqual((await profile()).battle,battle);
  await gm.evaluate(id=>window.workshop.battleDisplay(id),campaign);
  await expect(player.locator('#player-lobby')).toBeVisible();
  await expect(player.locator('#player-fullscreen')).toBeVisible();
  await expect(playerPanel(player)).toBeHidden();
  assert.deepEqual(await player.evaluate(()=>window.hubEvents.at(-1).quests),[]);

  const show=await settings();
  await show.getByRole('switch',{name:'Показывать панель квестов'}).check();
  await show.getByRole('switch',{name:'Показывать панель часов'}).check();
  await saveLayout();
  await expect(playerPanel(player)).toBeVisible();
  assert.deepEqual((await profile()).battle,battle);
  const safe=await player.evaluate(()=>JSON.stringify(window.hubEvents));
  for(const secret of ['Зов каравана','второй ключ','GM_','<img>',saved[0].id,saved[1].tasks[0].id]) assert.ok(!safe.includes(secret),secret);
  assert.deepEqual(await player.evaluate(()=>Object.keys(window.travelPlayer)),['request','fullscreen','panel']);
  assert.equal(await player.evaluate(()=>window.workshop),undefined);

  await act({type:'select',level:'campaign',id:sibling});
  await expect(player.locator('#player-hub-neutral')).toBeVisible();
  await expect(playerPanel(player)).toBeHidden();
  await expect(player.locator('.hub-frame')).toHaveAttribute('data-quest-position','top-right');
  assert.equal((await profile()).quests,undefined);
  await assert.rejects(act({type:'publish-quest',id:saved[1].id,published:true}),/не найден/);
  await act({type:'select',level:'campaign',id:campaign});
  await expect(playerPanel(player)).toBeVisible();
  await expect(player.locator('.hub-frame')).toHaveAttribute('data-quest-position','bottom-left');
  await close();

  if(previous) {
    await open(previous);
    await act({type:'note',area:'journal',text:'Запись после отката на 0.2.29'});
    await close();
  }
  await open();
  if(previous) assert.equal((await profile()).notes.journal,'Запись после отката на 0.2.29');
  assert.deepEqual((await profile()).battle,battle);
  const restarted=await showHub();
  await expect(restarted.locator('.hub-frame')).toHaveAttribute('data-quest-position','bottom-left');
  await expect(restarted.locator('.hub-frame')).toHaveAttribute('data-quest-size','large');
  await expect(restarted.locator('body')).toHaveAttribute('data-clock-position','bottom');
  await expect(visibleQuest(restarted,title)).toContainText('2 из 2 · 100%');
  await expect(visibleQuest(restarted,title).locator('.quest-time strong')).toHaveText('Просрочено на 10 мин.');
  await settings();
  await button('Сбросить раскладку').click();
  await expect(find('[data-settings-status]')).toHaveText('Раскладка сброшена.');
  await expect(restarted.locator('.hub-frame')).toHaveAttribute('data-quest-position','top-right');
  await expect.poll(()=>restarted.locator('#player-hub-neutral').evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('hub-drift');
  await restarted.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await restarted.locator('#player-hub-neutral').evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
  await button('Закрыть настройки').click();
  await questPage();
  await card(longTitle).getByRole('button',{name:'Изменить',exact:true}).click();
  await field('description').fill('Проверьте запасной путь через архив.');
  await saveQuest(longTitle);
  assert.deepEqual((await profile()).quests.find(q=>q.title===longTitle).deadline,saved[2].deadline);
  await card(longTitle).getByRole('button',{name:'Удалить квест',exact:true}).click();
  await field('word').fill('УДАЛИТЬ');
  await button('Удалить').click();
  await expect(card(longTitle)).toHaveCount(0);
  await expect(visibleQuest(restarted,longTitle)).toHaveCount(0);
  assert.deepEqual(errors,[]);
  console.log('Windows Electron: quest editor, publication, privacy, leap day, layout and motion, long lists, two campaigns, battle, restart and rollback.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app) await app.close();});
