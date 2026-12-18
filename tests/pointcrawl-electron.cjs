const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');
const release = path.resolve(__dirname,'..');
const previous = process.env.WORKSHOP_PREVIOUS;
const canSeedOverlap = previous&&path.basename(previous)==='0.2.28';
const profileRoot = fs.mkdtempSync(path.join(process.env.WORKSHOP_TEST_DIR || os.tmpdir(),'workshop-0231-test-'));
const evidence = process.env.WORKSHOP_0231_SHOTS;
const testRaster = path.join(release,'src','renderer','assets','play.png');
const demoPortrait = process.env.WORKSHOP_DEMO_PORTRAIT ?? testRaster;
let app, page;
const pageErrors=[];
const button = (name, root=page) => root.getByRole('button',{name,exact:true});
const find = query => page.locator(query);
const click = name => button(name).click();
const form = name => find(`#entry-form [name="${name}"]`);
const read = async () => (await page.evaluate(()=>window.workshop.load())).state;
const save = action => page.evaluate(async action=>{
  const {state}=await window.workshop.load();
  return window.workshop.act({campaignId:state.context.campaign,...action});
},action);
const files = action => page.evaluate(async action=>{
  const {state}=await window.workshop.load();
  return window.workshop.pointcrawl({campaignId:state.context.campaign,...action});
},action);

async function open(project=release) {
  app=await _electron.launch({executablePath:path.join(project,'.runtime','electron.exe'),
    args:[project,'--workshop-data='+profileRoot,'--force-device-scale-factor=1']});
  page=await app.firstWindow();
  page.setDefaultTimeout(7500);
  page.on('pageerror',error=>{pageErrors.push(error.stack);});
  await page.setViewportSize({width:1366,height:768});
  await expect(page.getByRole('heading',{name:'Стол мастера'})).toBeVisible();
}
async function shot(name,root=page) {
  if(!evidence || (process.env.WORKSHOP_MAP_SHOTS&&!['Марш.png','Приближение.png'].includes(name))) return;
  fs.mkdirSync(evidence,{recursive:true});
  await root.screenshot({timeout:30000,path:path.join(evidence,name),animations:'disabled'});
}
async function chooseFile(filename) {
  await app.evaluate(({dialog},filename)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[filename]});
  },filename);
}
async function saveFile(filename) {
  await app.evaluate(({dialog},filename)=>{
    dialog.showSaveDialog=async()=>({canceled:false,filePath:filename});
  },filename);
}
function makeWave() {
  const rate=8000, data=Buffer.alloc(rate*8*2), head=Buffer.alloc(44);
  for(let i=0;i<data.length/2;i++) data.writeInt16LE(Math.round(600*Math.sin(i/15)),i*2);
  head.write('RIFF');head.writeUInt32LE(data.length+36,4);head.write('WAVEfmt ',8);
  head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);
  head.writeUInt32LE(rate,24);head.writeUInt32LE(rate*2,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);
  head.write('data',36);head.writeUInt32LE(data.length,40);
  const file=path.join(profileRoot,'Тестовый ветер.wav');
  fs.writeFileSync(file,Buffer.concat([head,data]));
  return file;
}
async function coords(x,y) {
  const svg=find('.pc-canvas svg');
  await svg.scrollIntoViewIfNeeded();
  return svg.evaluate((el,[x,y])=>{
    const loc=new DOMPoint(x,y).matrixTransform(el.getScreenCTM());
    return {clientX:loc.x,clientY:loc.y};
  },[x,y]);
}
async function point(x,y) {
  const {clientX,clientY}=await coords(x,y);
  await page.mouse.click(clientX,clientY);
}
async function polygon(title,coords,neighbor,terrain) {
  await click('Регион');
  for(const [x,y] of coords) await point(x,y);
  if(neighbor) {
    const left=await find('.pc-fit').evaluate(el=>el.getBBox().x);
    assert.ok(Math.abs(left-640)<4);
    await shot('Подгонка региона.png');
  }
  await click('Замкнуть контур');
  await form('title').fill(title);
  if(title==='Лесной остров') {
    await find('#pc-parent').locator('..').locator('summary').click();
    await find('#pc-parent [data-pc-add]').filter({hasText:'Пепельные высоты'}).click();
  }
  if(neighbor) await find('#pc-related').locator('..').locator('..').locator('summary').click();
  if(neighbor) await find('#pc-related [data-pc-add]').filter({hasText:neighbor}).click();
  if(terrain) await form('terrain').selectOption(terrain);
  await click('Добавить');
}
async function node(title,x,y,region,{secret=false,assets=[]}={}) {
  await click('Локация');
  await point(x,y);
  await form('title').fill(title);
  await expect(find('[data-pc-node-region]')).toHaveText('Регион · '+region);
  await find('.pc-fold summary').filter({hasText:'Описание и заметки'}).click();
  await form('notes').fill('GM_PRIVATE');
  if(secret) await form('hidden').check();
  else await form('center').check();
  if(assets.length) await find('.pc-fold summary').filter({hasText:'Материалы'}).click();
  if(assets.length) {
    await find('#pc-assets [data-type="NPC"]').click();
    await expect(find('#pc-assets [data-pc-add]')).toHaveCount(1);
    await find('#pc-assets [data-type=""]').click();
    await find('.pc-fold summary').filter({hasText:'Описание и заметки'}).click();
    await shot('Материалы локации.png');
  }
  for(const title of assets) {
    await find('#pc-assets [data-pc-filter]').fill(title);
    await find('#pc-assets [data-pc-add]').filter({hasText:title}).click();
  }
  await click('Добавить');
}
async function prep() {await click('Мастерская');await click('Путешествия');}
async function live() {await click('На игре');await click('Путешествие');}
async function setGameDate(date,time) {
  const form=find('[data-game-calendar]');
  await form.locator('[name=date]').fill(date);
  await form.locator('[name=time]').fill(time);
  await click('Сохранить игровое время');
  await expect(find('.game-calendar-reading strong')).toHaveText(time);
}
const setOf = (state,id) => state.settings.find(row=>row.id===id);
const waitSaved = async () => {
  await click('Сохранить схему');
  await expect(find('[data-pc-dirty]')).toHaveText('Схема сохранена');
};
async function dragPoint(from,to) {
  const [a,b]=await Promise.all([coords(...from),coords(...to)]);
  await page.mouse.move(a.clientX,a.clientY);
  await page.mouse.down();
  await page.mouse.move(b.clientX,b.clientY,{steps:6});
  await page.mouse.up();
}
async function tokenAt(owner,name) {
  const root=owner.locator('.pc-canvas svg, #player-pointcrawl svg').filter({visible:true});
  await expect(root.locator('.pc-party text')).toHaveText(name);
  const token=root.getByRole('img',{name:'Партия здесь'});
  await expect(token).toBeVisible();
  await expect.poll(async()=>{const box=await token.boundingBox();return Math.min(box?.width??0,box?.height??0);}).toBeGreaterThanOrEqual(18);
}
async function slide(owner,handle,dx,dy) {
  const b=await handle.boundingBox();
  await owner.mouse.move(b.x+b.width/2,b.y+b.height/2);
  await owner.mouse.down();
  await owner.mouse.move(b.x+b.width/2+dx,b.y+b.height/2+dy,{steps:6});
  await owner.mouse.up();
}
const deskRow=id=>find(`#hub-console [data-hub-module="${id}"]`);
const deskCommand=(id,cmd)=>deskRow(id).locator(`[data-hub-control="${cmd}"]`);
const workspaceCount=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length);

async function moveHubPanels(player,campaign) {
  await player.setViewportSize({width:1920,height:1080});
  await expect.poll(()=>player.evaluate(()=>innerWidth)).toBe(1920);
  const panel=id=>player.locator(`[data-hub-panel="${id}"]`);
  const state=()=>read().then(state=>state.profiles[campaign].hubLayout?.panels);
  const map=panel('map'),quests=panel('quests');
  let box=await map.boundingBox();
  assert.ok(box.x+box.width<=(await quests.boundingBox()).x);
  await slide(player,map.locator('[data-hub-grip]'),90,70);
  await expect.poll(async()=>(await map.boundingBox()).x).toBeGreaterThan(box.x+45);
  box=await map.boundingBox();
  await slide(player,map.locator('[data-hub-resize]'),-130,-100);
  await expect.poll(async()=>(await map.boundingBox()).width).toBeLessThan(box.width-70);
  box=await quests.boundingBox();
  await slide(player,quests.locator('[data-hub-grip]'),-105,95);
  await expect.poll(async()=>(await quests.boundingBox()).x).toBeLessThan(box.x-50);
  box=await quests.boundingBox();
  await slide(player,quests.locator('[data-hub-resize]'),45,80);
  await expect.poll(async()=>(await quests.boundingBox()).width).toBeGreaterThan(box.width+20);
  await expect.poll(async()=>(await state())?.quests.height).toBeGreaterThan(180);
  const positions=await state();
  await quests.locator('[data-hub-collapse]').click();
  await expect(quests.locator('[data-hub-content]')).toBeHidden();
  await quests.locator('[data-hub-hide]').click();
  await expect(quests).toBeHidden();
  await expect(deskRow('quests')).toHaveAttribute('data-module-state','hidden');
  await button('Вернуть квесты',player).click();
  await expect(quests).toBeVisible();
  await expect(quests.locator('[data-hub-content]')).toBeHidden();
  await quests.locator('[data-hub-collapse]').click();

  await map.locator('[data-hub-collapse]').click();
  await expect(map.locator('[data-hub-content]')).toBeHidden();
  await map.locator('[data-hub-collapse]').click();
  await map.locator('[data-hub-hide]').click();
  await expect(map).toBeHidden();
  await button('Вернуть карту',player).click();
  await expect(map).toBeVisible();
  await expect.poll(state).toEqual(positions);

  await player.setViewportSize({width:1366,height:768});
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.title==='Экран игроков').webContents.setZoomFactor(1.25));
  await expect.poll(()=>player.evaluate(()=>devicePixelRatio)).toBe(1.25);
  await expect.poll(()=>player.evaluate(()=>[...document.querySelectorAll('.hub-float')].every(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0&&r.top>=0&&r.bottom<=innerHeight+.5&&r.right<=innerWidth+.5;
  }))).toBe(true);
  assert.ok(await player.evaluate(()=>document.querySelector('.hub-stage').clientWidth===document.querySelector('.hub-frame').clientWidth));
  assert.ok((await map.boundingBox()).x+(await map.boundingBox()).width<=(await quests.boundingBox()).x+.5);
  assert.ok(await player.locator('.pc-route-label').evaluate(label=>{
    const r=label.getBoundingClientRect();
    return [...label.ownerSVGElement.querySelectorAll('.pc-node text')].every(node=>{
      const n=node.getBoundingClientRect();
      return n.right<=r.left||n.left>=r.right||n.bottom<=r.top||n.top>=r.bottom;
    });
  }));
  await shot('01 Плавающие карта и квесты.png',player);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.title==='Экран игроков').webContents.setZoomFactor(1));
  await player.setViewportSize({width:1366,height:768});
  return positions;
}
async function inspectCanvas(width,height,zoom) {
  await page.setViewportSize({width,height});
  await app.evaluate(({BrowserWindow},zoom)=>BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(zoom),zoom);
  const canvas=find('.pc-full-editor svg.pc-svg');
  const {ratio,uncovered}=await canvas.evaluate(canvas=>{
    const box=canvas.getBoundingClientRect();
    const area=innerWidth*innerHeight;
    const hud=canvas.closest('dialog').querySelectorAll('.pc-editor-top > *, .pc-editor-tools button, .pc-editor-footer > *');
    let covered=0;
    for(const element of hud) {
      const rect=element.getBoundingClientRect();
      covered+=rect.width*rect.height;
    }
    return {ratio:box.width*box.height/area,uncovered:1-covered/area};
  });
  assert.ok(ratio>=.9&&uncovered>=.88,`Холст ${ratio*100}%, свободная площадь ${uncovered*100}%`);
  await expect(find('[data-pc-inspector]')).toBeHidden();
  await click('Локация');
  const target=await coords(320,400);
  await canvas.evaluate(canvas=>{
    globalThis.panProbe={trusted:false,capturedOutside:false,capturedOverControl:false,menuPrevented:false};
    canvas.addEventListener('pointermove',event=>{
      if(event.buttons&2) {
        globalThis.panProbe.trusted=event.isTrusted;
        if(event.clientX<20||event.clientY<20) globalThis.panProbe.capturedOutside=canvas.hasPointerCapture(event.pointerId);
        if(document.elementFromPoint(event.clientX,event.clientY)?.closest('button')) {
          globalThis.panProbe.capturedOverControl=canvas.hasPointerCapture(event.pointerId);
        }
      }
    });
    canvas.addEventListener('contextmenu',event=>{globalThis.panProbe.menuPrevented=event.defaultPrevented;});
  });
  const initial=await canvas.getAttribute('viewBox');
  const selection=await canvas.locator('.pc-selected').count();
  await page.mouse.move(target.clientX,target.clientY);
  await page.mouse.down({button:'right'});
  const control=await find('[data-pc-editor=close]').boundingBox();
  await page.mouse.move(control.x+control.width/2,control.y+control.height/2,{steps:5});
  await page.mouse.move(-5,8,{steps:2});
  await page.mouse.move(8,8,{steps:5});
  await page.mouse.up({button:'right'});
  const panned=await canvas.getAttribute('viewBox');
  assert.notEqual(panned,initial);
  assert.equal(await canvas.locator('.pc-selected').count(),selection);
  await expect(page.locator('#entry-dialog')).toBeHidden();
  const probe=await page.evaluate(()=>globalThis.panProbe);
  assert.ok(probe.trusted&&probe.capturedOutside&&probe.capturedOverControl&&probe.menuPrevented,JSON.stringify(probe));
  assert.equal(await canvas.getAttribute('data-dragging'),null);
  await page.mouse.move(40,40);
  assert.equal(await canvas.getAttribute('viewBox'),panned);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].focus());
  await page.mouse.move(100,300);
  await page.mouse.down({button:'right'});
  await expect(canvas).toHaveAttribute('data-dragging','true');
  await app.evaluate(({BrowserWindow})=>{
    const side=new BrowserWindow({show:false,width:300,height:180,title:'Тест фокуса'});
    globalThis.focusProbe=side;
    side.show();
    side.focus();
  });
  await expect(canvas).not.toHaveAttribute('data-dragging','true');
  await app.evaluate(()=>{globalThis.focusProbe.close();globalThis.focusProbe=null;});
  await page.mouse.up({button:'right'});
  await click('Вписать');
  const anchor=await coords(300,350);
  const before=await canvas.evaluate(canvas=>({
    scroll:document.querySelector('#app-surface').scrollTop,
    innerWidth,
    innerHeight,
    devicePixelRatio
  }));
  await page.mouse.move(anchor.clientX,anchor.clientY);
  await page.mouse.wheel(0,-120);
  await expect.poll(()=>canvas.getAttribute('viewBox')).not.toBe(initial);
  const after=await coords(300,350);
  assert.ok(Math.hypot(anchor.clientX-after.clientX,anchor.clientY-after.clientY)<2);
  assert.equal(await page.locator('#app-surface').evaluate(row=>row.scrollTop),before.scroll);
  await click('Вписать');
  await click('Выбрать');
  console.log(`Canvas ${width}×${height} zoom ${zoom}: ${(ratio*100).toFixed(1)}%; area outside controls ${(uncovered*100).toFixed(1)}%; CSS ${before.innerWidth}×${before.innerHeight}, DPR ${before.devicePixelRatio}.`);
}

(async()=>{
  await open(previous || release);
  const initial=await read();
  const {campaign,setting}=initial.context;
  const sibling=initial.campaigns.find(row=>row.settingId===setting&&row.id!==campaign).id;
  if(process.env.WORKSHOP_TRANSFER_TEST){
    await chooseFile(testRaster);
    const background=await files({type:'background',name:'Карта переправы'});
    const {outcome:id}=await save({type:'pointcrawl-save',id:null,map:{title:'Старый тракт',width:1600,height:1000,north:'up',
      background,backgroundPublic:true,context:'Запись мастера',regions:[],nodes:[
        {id:'a',title:'Постоялый двор',x:200,y:300},{id:'b',title:'Пристань',x:600,y:340}],
      routes:[{id:'ab',from:'a',to:'b',seconds:5400,road:true,bends:[{x:400,y:310}]}]}});
    await save({type:'pointcrawl-journey',mapId:id,revision:0,command:'position',to:'a'});
    await app.close();app=null;await open();
    await prep();
    const json=path.join(profileRoot,'export.json');
    await saveFile(json);
    await click('Экспорт JSON');
    await expect.poll(()=>fs.existsSync(json)&&fs.statSync(json).size>0).toBe(true);
    const exported=JSON.parse(fs.readFileSync(json));
    assert.ok(exported.backgroundJPEG);
    const branch=(await save({type:'create',level:'setting',parent:initial.context.system,name:'Новая земля',detail:''})).state.context.setting;
    const dest=(await save({type:'create',level:'campaign',parent:branch,name:'Путь',detail:''})).state.context.campaign;
    await page.reload();await prep();
    await click('Импорт сцены');
    await find('[data-scenes-query]').fill('тракт');
    await shot('Миры.png');
    await find('[data-source]').filter({hasText:'Старый тракт'}).click();
    await click('Импортировать');
    await expect(find('[data-pc-card]')).toHaveCount(1);
    const bad=path.join(profileRoot,'bad.json');
    fs.writeFileSync(bad,JSON.stringify({...exported,backgroundJPEG:'abcd'}));
    await chooseFile(bad);
    await assert.rejects(files({type:'choose-map'}),/JPEG/);
    await chooseFile(json);await click('Импорт сцены');await click('Из файла JSON…');
    await form('title').fill('Из файла');
    await click('Импортировать');
    await expect(find('[data-pc-card]')).toHaveCount(2);
    await expect(find('.pc-card-image img:visible')).toHaveCount(2);
    await shot('Сцены.png');
    await click('Мастерская');await click('Игровой календарь');
    const calendar=find('[data-game-calendar]');
    await calendar.locator('[name=calendar]').selectOption('harptos');
    await calendar.locator('[name=date-year]').fill('1492');
    await calendar.locator('[name=date-period]').selectOption('7');
    await calendar.locator('[name=date-day]').fill('30');
    await calendar.locator('[name=time]').fill('23:55');
    await click('Сохранить игровое время');
    await expect(find('.game-calendar-reading')).toContainText('Флеймрул');
    await shot('Харптос.png');
    await calendar.locator('[name=calendar]').selectOption('gregorian');
    await calendar.locator('[name=calendar]').selectOption('harptos');
    await expect(calendar.locator('[name=date-day]')).toHaveValue('30');
    await expect(calendar.locator('[name=date-period]')).toHaveValue('7');
    for(const width of [1366,1092,1920]){
      await page.setViewportSize({width,height:768});
      assert.ok(await find('.bar-inner').evaluate(bar=>bar.scrollWidth<=bar.clientWidth+1&&bar.clientHeight<80),'header '+width);
    }
    await page.setViewportSize({width:1366,height:768});
    await button('Ещё').first().click();await expect(find('#quick-npcs')).toBeVisible();
    await shot('Меню.png');await page.keyboard.press('Escape');
    await click('Квесты');await click('Новый квест');await form('title').fill('Сигнальные огни');
    await form('mode').selectOption('date');await form('due-date-period').selectOption('25');
    await expect(find('[data-quest-preview]')).toContainText('Встреча Щитов');
    await click('Сохранить квест');await expect(find('#entry-dialog')).toBeHidden();
    await click('На игре');
    const opened=app.waitForEvent('window');
    await click('Экран игроков');
    const screen=await opened;
    await screen.setViewportSize({width:1366,height:768});
    await find('[data-hub-console-toggle]').click();
    const panel=screen.locator('#player-calendar');
    const control=(id,cmd)=>find(`[data-hub-module="${id}"] [data-hub-control="${cmd}"]`).click();
    await expect(panel).toBeHidden();
    await control('calendar','show');
    await expect(panel.locator('[aria-current=date]')).toHaveText('30');
    await panel.locator('[data-step="1"]').click();
    await expect(panel.locator('h3')).toContainText('Элеасис');
    await panel.locator('[data-step="0"]').click();
    await control('clock','hide');
    await expect(screen.locator('#public-game-time')).toBeHidden();
    await expect(panel).toBeVisible();
    await control('clock','show');
    await click('+10 мин');
    await expect(find('#game-play-bar')).toContainText('Середина лета');
    await expect(panel.locator('[aria-current=date]')).toHaveText('Середина лета');
    await click('+1 день');await expect(find('#game-play-bar')).toContainText('Встреча Щитов');
    await expect(panel.locator('[aria-current=date]')).toHaveText('Встреча Щитов');
    await shot('Календарь игроков.png',screen);
    await control('calendar','lock');await expect(panel.locator('[data-hub-collapse]')).toBeDisabled();
    await control('calendar','unlock');await panel.locator('[data-hub-collapse]').click();
    await expect(panel.locator('.month-view')).toBeHidden();
    await panel.locator('[data-hub-collapse]').click();
    await control('calendar','hide');await expect(panel).toBeHidden();
    await control('calendar','show');
    await save({type:'game-time',command:'set',date:'2024-02-29',time:'19:20'});
    await expect(panel.locator('[aria-current=date]')).toHaveText('29');
    await expect(panel.locator('.month-days span')).toHaveCount(29);
    await screen.setViewportSize({width:1092,height:614});
    await shot('Февраль.png',screen);
    await save({type:'game-time',command:'set',calendar:'harptos',date:'1492-25-01',time:'00:05'});
    await expect(panel.locator('[aria-current=date]')).toHaveText('Встреча Щитов');
    await control('calendar','hide');
    await screen.setViewportSize({width:1366,height:768});
    await screen.evaluate(()=>window.addEventListener('workshop:show',event=>{globalThis.lastProjection=event.detail;}));
    await chooseFile(demoPortrait);
    const photo=await page.evaluate(campaignId=>window.workshop.npcPortrait({type:'pick',campaignId,id:null}),dest);
    await save({type:'save-npc',id:null,portrait:photo.previewId,fields:{name:'Ари Смотритель',scope:'campaign',
      description:'У переправы вас встречает хранитель старого моста. На поясе у него звенят медные ключи.',notes:'GM_PRIVATE'}});
    await chooseFile(testRaster);
    const artId=await page.evaluate(async campaignId=>{
      const {previewId}=await window.workshop.stock({type:'pick',campaignId});
      const rows=await window.workshop.stock({type:'save',campaignId,id:null,previewId,fields:{scope:'campaign',name:'GM_TITLE',category:'art',tags:''}});
      return rows.at(-1).id;
    },dest);
    await save({type:'workshop-record',op:'save',id:null,kind:'scenes',fields:{title:'Сумерки',text:'На дальнем берегу зажигаются огни.',notes:'GM_PRIVATE',tags:'',artIds:[artId]}});
    await page.reload();await click('На игре');await click('Сцены');
    await find('[data-record-image]').first().click();
    await find('[data-stock-action=toggle-display]').click();
    const copy=screen.locator('#shared-copy');
    await expect(copy).toContainText('На дальнем берегу');
    await screen.locator('#shared-art').evaluate(img=>img.decode());
    assert.ok(await screen.evaluate(()=>!JSON.stringify(lastProjection).includes('GM_')));
    await shot('Сцена.png',screen);
    await page.keyboard.press('Escape');
    await button('Ещё').first().click();await find('#quick-npcs').click();await click('Открыть NPC Ари Смотритель');
    await find('[data-npc-display]').click();
    await expect(copy).toContainText('медные ключи');
    assert.ok(await screen.evaluate(()=>!JSON.stringify(lastProjection).includes('GM_')));
    const face=screen.locator('#shared-npc img');
    await face.evaluate(img=>img.decode());
    assert.ok((await face.boundingBox()).height>590);
    await shot('Портрет.png',screen);
    await find('[data-npc-display]').click();await expect(face).toBeHidden();
    await find('[data-share-description]').uncheck();await find('[data-npc-display]').click();
    await expect(face).toBeVisible();await expect(copy).toBeHidden();
    assert.deepEqual(await screen.evaluate(()=>Object.keys(lastProjection.payload)),['name','image']);
    await screen.close();
    await app.close();app=null;await open();
    const state=await read();
    assert.equal(state.profiles[dest].gameCalendar.calendar,'harptos');
    assert.equal(state.profiles[campaign].pointcrawl.positions[id],'a');
    const scenes=setOf(state,branch).travelScenes;
    assert.equal(new Set([id,...scenes.map(s=>s.id)]).size,3);
    for(const map of scenes){
      assert.deepEqual(map.routes,exported.scene.routes);assert.deepEqual(map.nodes,exported.scene.nodes);
      assert.equal(map.context,'Запись мастера');assert.ok(map.background&&map.background!==background);
      assert.equal(map.backgroundPublic,false);assert.ok(!state.profiles[dest].pointcrawl.positions[map.id]);
    }
    await click('На игре');await expect(find('#game-play-bar')).toContainText('Встреча Щитов');
    assert.deepEqual(pageErrors,[]);
    console.log('Transfer, background x2, calendar, header, scene, NPC, restart OK');return;
  }
  const legacyRegions=canSeedOverlap?[
    {id:'old-a',title:'Старый лес',terrain:'forest',points:[{x:150,y:210},{x:450,y:210},{x:450,y:380},{x:150,y:380}]},
    {id:'old-b',title:'Старые холмы',terrain:'hills',points:[{x:380,y:245},{x:620,y:245},{x:620,y:445},{x:380,y:445}]}
  ]:[];
  const {outcome:oldMapId}=await save({type:'pointcrawl-save',id:null,map:{title:'Старый тракт',width:1600,height:1000,north:'up',
    context:'Заметка в прежней версии',regions:legacyRegions,nodes:[{id:'legacy-start',title:'Постоялый двор',x:200,y:300}],routes:[],
    notes:Array.from({length:14},(_,index)=>({id:'old-note-'+index,text:'Старая отметка '+index,x:50+index*50,y:540}))}});
  await save({type:'pointcrawl-journey',mapId:oldMapId,revision:0,command:'position',to:'legacy-start'});
  if(previous) {await app.close();app=null;await open();}
  assert.equal((await read()).profiles[campaign].pointcrawl.positions[oldMapId],'legacy-start');
  const beforeMigration=setOf(await read(),setting).travelScenes.find(row=>row.id===oldMapId);
  assert.equal(beforeMigration.nodes[0].regionId,null);
  assert.deepEqual(beforeMigration.regions.map(row=>row.points),legacyRegions.map(row=>row.points));
  const {state:branch}=await save({type:'create',level:'setting',parent:initial.context.system,name:'Другой материк',detail:''});
  const otherSetting=branch.context.setting;
  const {state:foreignBranch}=await save({type:'create',level:'campaign',parent:otherSetting,name:'За дальним морем',detail:''});
  const foreign=foreignBranch.context.campaign;
  await save({type:'select',level:'setting',id:setting});
  await save({type:'select',level:'campaign',id:campaign});
  await page.reload();
  await save({type:'note',area:'journal',text:'Исходные заметки из 0.2.28.'});
  const planned=await save({type:'save-chronicle',kind:'session',id:null,fields:{
    title:'Встреча за столом',number:1,date:'2030-10-12',status:'plan',planned:'Календарь реальных встреч',links:[],prep:null,play:null
  }});
  const realSession=planned.state.profiles[campaign].sessions.find(row=>row.title==='Встреча за столом');
  await chooseFile(demoPortrait);
  const portrait=await page.evaluate(async campaignId=>window.workshop.npcPortrait({type:'pick',campaignId,id:null}),campaign);
  await save({type:'save-npc',id:null,portrait:portrait.previewId,fields:{name:'Ари Смотритель',scope:'campaign',
    role:'Сторож переправы',notes:'GM_NPC_PRIVATE',description:'GM_NPC_DESCRIPTION'}});
  await chooseFile(testRaster);
  await page.evaluate(async campaignId=>{
    const {previewId}=await window.workshop.stock({type:'pick',campaignId});
    return window.workshop.stock({type:'save',campaignId,id:null,previewId,
      fields:{scope:'setting',name:'Карта переправы',tags:'Переправа',category:'handout'}});
  },campaign);
  await chooseFile(makeWave());
  const sound=await page.evaluate(()=>window.workshop.audio({type:'import-local'}));
  assert.equal(sound.tracks.at(-1).kind,'local');
  await click('Мастерская');
  await shot('Обзор мастерской.png');
  await click('На игре');
  await shot('Обзор на игре.png');
  for(const [name,level] of [['Ари',4],['Северин',8]]) await save({type:'save-party-member',id:null,fields:{name,level,perception:level+10,languages:name}});
  await page.reload();
  await click('На игре');
  await click('Группа');
  const switches=find('[data-party-action=presence]');
  await switches.last().click();
  await expect(find('[data-party-count]')).toHaveText('1');
  await expect(find('[data-party-levels]')).toHaveText('4');
  await expect(find('[data-party-total=languages]')).toHaveText('Ари');
  await expect(switches.last()).toHaveAttribute('aria-checked','false');
  await shot('Состав группы.png');
  await switches.first().press('Space');
  await expect(find('[data-party-count]')).toHaveText('0');
  await click('Мастерская');
  for(const [section,add,title] of [['Сцены','Новая сцена','Зал зимней стражи'],['Предметы','Новый предмет','Ключ от башни']]) {
    await click(section);
    await click(add);
    await form('title').fill(title);
    await chooseFile(path.join(release,'src','renderer','assets','workshop.png'));
    await find('[data-art-pick]').click();
    await expect(find('[data-art-chosen] img')).toHaveCount(1);
    await find('[data-art-library] summary').click();
    await find('[data-art-catalog] button[title="Карта переправы"]').click();
    await expect(find('[data-art-chosen] img')).toHaveCount(2);
    await form('text').fill('Серебро мерцает в полумраке.');
    await form('notes').fill('Тайник за старым зеркалом.');
    if(section==='Предметы') {await form('count').fill('3');await form('owner').fill('Ари');}
    await find('#record-tags').fill('Стража');
    await find('#record-tags').press('Enter');
    if(section==='Предметы') await shot('Арты предмета.png');
    await button('Сохранить',find('#entry-dialog')).click();
    const card=find('[data-record]').filter({hasText:title});
    await expect(card).toContainText('Стража');
    await expect(card.locator('[data-record-image]')).toHaveCount(2);
    if(section==='Сцены') {
      await card.locator('[data-op=use]').click();
      await expect(card).toContainText('На игре');
      await shot('Сцены кампании.png');
      await find('.record-filters input[type=search]').fill('зимней');
      await expect(find('[data-record]')).toHaveCount(1);
    } else {
      await card.locator('[data-op=edit]').click();
      await form('count').fill('2');
      await button('Сохранить',find('#entry-dialog')).click();
      await expect(card).toContainText('× 2');
      await shot('Предметы кампании.png');
      await find('#search-open').click();
      await find('#query').fill('Ключ от башни');
      await expect(find('#results')).toContainText('Ключ от башни');
      await click('Закрыть поиск');
      await click('Новый предмет');
      await form('title').fill('Временная запись');
      await button('Сохранить',find('#entry-dialog')).click();
      const spare=find('[data-record]').filter({hasText:'Временная запись'});
      await spare.locator('[data-op=delete]').click();
      await form('word').fill('УДАЛИТЬ');
      await button('Удалить',find('#entry-dialog')).click();
      await expect(spare).toHaveCount(0);
    }
  }
  await click('Игровой календарь');
  await expect(find('.game-calendar-reading strong')).toHaveText('Не задано');
  await setGameDate('2024-02-28','23:55');
  await shot('01 Игровой календарь.png');
  await click('Путешествия');
  await click('Новая сцена');
  await form('title').fill('Переправа у Пепельных высот');
  await form('summary').fill('Из ольхового леса через сторожевую дорогу.');
  await click('Создать сцену');
  await expect(find('[data-pc-card]')).toHaveCount(2);
  await expect(find('.pc-full-editor')).toHaveCount(0);
  await click('Переправа у Пепельных высот Из ольхового леса через сторожевую дорогу.');
  await polygon('Ольховый лес',[[100,205],[640,205],[640,720],[125,720]]);
  await polygon('Пепельные высоты',[[520,320],[1440,260],[1450,650],[520,610]],'Ольховый лес','mountains');
  await polygon('Лесной остров',[[1030,630],[920,815],[1205,825]]);
  await node('Туманная пристань',320,400,'Ольховый лес',{assets:['Карта переправы','Ари Смотритель','Тестовый ветер']});
  await node('Каменная застава',1140,420,'Пепельные высоты');
  await node('Закрытая шахта',625,470,'Ольховый лес',{secret:true});
  await waitSaved();
  const freshMap=state=>setOf(state,setting).travelScenes.find(row=>row.id!==oldMapId);
  const checkedMap=async()=>freshMap(await read());
  const geometry=await checkedMap();
  const [west,east,island]=geometry.regions;
  assert.ok(east.points.some(p=>Math.hypot(p.x-island.points[0].x,p.y-island.points[0].y)<.001));
  await expect(find('.pc-border-shared')).toHaveCount(1);
  await point(220,280);
  const sharedEdge=west.points.findIndex((p,i)=>{
    const q=west.points[(i+1)%west.points.length];
    return Math.hypot(p.x-q.x,p.y-q.y)>150&&east.points.some(v=>v.x===p.x&&v.y===p.y)&&east.points.some(v=>v.x===q.x&&v.y===q.y);
  });
  assert.ok(sharedEdge>=0);
  const insert=find(`[data-pc-insert="${sharedEdge}"]`);
  const originalVertex=await insert.evaluate(node=>{
    const [x,y]=node.getAttribute('transform').match(/translate\(([^ ]+) ([^)]+)\)/).slice(1).map(Number);
    return [x,y];
  });
  await insert.focus();
  await page.keyboard.press('Enter');
  await expect(find('.pc-border-shared')).toHaveCount(2);
  await dragPoint(originalVertex,[590,465]);
  await waitSaved();
  let edited=await checkedMap();
  assert.ok(edited.regions.slice(0,2).every(row=>row.points.some(p=>Math.hypot(p.x-590,p.y-465)<4)));
  assert.equal(edited.nodes[2].regionId,east.id);
  assert.equal(edited.nodes[2].notes,'GM_PRIVATE');
  await expect(find('[data-pc-editor=remove-vertex]')).toBeVisible();
  assert.ok(await find('[data-pc-inspector]').evaluate(pane=>pane.scrollWidth<=pane.clientWidth));
  await shot('01 Общая граница и вершины.png');
  await click('Убрать вершину');
  await expect(find('.pc-border-shared')).toHaveCount(1);
  await waitSaved();
  edited=await checkedMap();
  assert.equal(edited.nodes[2].regionId,west.id);
  const beforeInvalid=await find(`polygon[data-pc-id="${west.id}"]`).getAttribute('points');
  const vertex=edited.regions[0].points.reduce((best,p)=>p.x+p.y<best.x+best.y?p:best);
  await dragPoint([vertex.x,vertex.y],[815,475]);
  await expect(find('[data-pc-editor-status]')).toContainText(/Пересекаются|пересекает сам себя/);
  assert.equal(await find(`polygon[data-pc-id="${west.id}"]`).getAttribute('points'),beforeInvalid);
  await dragPoint([625,470],[770,540]);
  await waitSaved();
  assert.equal((await checkedMap()).nodes[2].regionId,east.id);
  await dragPoint([770,540],[800,770]);
  await waitSaved();
  assert.equal((await checkedMap()).nodes[2].regionId,null);
  await dragPoint([800,770],[480,550]);
  await waitSaved();
  assert.equal((await checkedMap()).nodes[2].regionId,west.id);
  await click('Путь');
  await point(320,400);
  await point(772,460);
  await point(920,370);
  await point(1140,420);
  await form('title').fill('Путь через перевал');
  await form('hours').fill('6');
  await form('minutes').fill('20');
  await find('.pc-fold summary').filter({hasText:'Заметки мастера'}).click();
  await form('notes').fill('Секрет пути: под мостом тайник.');
  await click('Добавить');
  await click('Путь');
  await point(320,400);
  await point(480,550);
  await form('title').fill('Тайный лаз');
  await form('minutes').fill('17');
  await form('hidden').check();
  await click('Добавить');
  await find('.pc-editor-more summary').click();
  await click('Общая заметка');
  await form('context').fill('Секрет сцены: у стражи двойной агент.');
  await click('Применить к схеме');
  await click('Материалы');
  await find('#pc-quick-assets [data-pc-add]').filter({hasText:'Карта переправы'}).click();
  await find('#pc-quick-assets [data-type="Локация"]').click();
  await find('#pc-quick-assets [data-pc-add]').filter({hasText:'Каменная застава'}).click();
  await shot('Типы материалов.png');
  await click('Применить к схеме');
  await waitSaved();
  let state=await read();
  const baseline=freshMap(state);
  assert.ok([baseline,...baseline.routes].some(row=>row.assets.some(ref=>ref.kind==='location')));
  assert.equal(baseline.context,'Секрет сцены: у стражи двойной агент.');
  assert.equal(baseline.routes[0].notes,'Секрет пути: под мостом тайник.');
  assert.ok(baseline.routes.some(row=>row.assets.length)||baseline.assets.length);
  assert.equal(baseline.regions.length,3);
  assert.equal(baseline.regions[1].adjacent[0],baseline.regions[0].id);
  assert.equal(baseline.routes[0].bends.length,2);
  assert.equal(baseline.routes[0].seconds,22800);
  await expect(find('.pc-route-label')).toHaveText([/9 ч 30 мин.*6 ч 20 мин/,/17 мин/]);
  await click('Закрыть панель');
  await inspectCanvas(1366,768,1.25);
  await inspectCanvas(1920,1080,1);

  const png=path.join(profileRoot,'scene.png');
  await saveFile(png);
  await find('.pc-editor-more summary').click();
  await click('Схема PNG');
  await expect.poll(()=>fs.existsSync(png)).toBe(true);
  assert.equal(fs.readFileSync(png).readUInt32BE(16),1600);
  const json=path.join(profileRoot,'scene.json');
  await saveFile(json);
  await find('.pc-editor-more summary').click();
  await click('Экспорт игровой схемы');
  await expect.poll(()=>fs.existsSync(json)).toBe(true);
  assert.deepEqual(JSON.parse(fs.readFileSync(json,'utf8')).scene,baseline);
  const art=await files({type:'art-prepare',id:baseline.id,style:'Тёмная акварель',
    nodeIds:[baseline.nodes[0].id,baseline.nodes[2].id]});
  assert.deepEqual(art.items.map(row=>row.text),['Туманная пристань']);
  assert.ok(art.reference.startsWith('data:image/png;base64,'));
  assert.doesNotMatch(JSON.stringify(art.items),/GM_PRIVATE|Закрытая шахта|nodeId/);
  if(process.env.WORKSHOP_EXPECT_CODEX_NO_SESSION==='1') await assert.rejects(files({type:'art-generate',id:baseline.id,token:art.id}),
    /вход через ChatGPT/);
  await app.evaluate(({clipboard})=>{clipboard.writeText=text=>{globalThis.testClipboard=text;};});
  await click('Сгенерировать изображение');
  await form('style').fill('Тёмная акварель');
  await find('#pc-brief-nodes [data-pc-add]').filter({hasText:'Туманная пристань'}).click();
  await expect(find('#pc-brief-nodes')).not.toContainText('Закрытая шахта');
  await click('Скопировать промпт');
  await expect(find('[data-pc-art-status]')).toHaveText('Промпт скопирован.');
  const prompt=await app.evaluate(()=>globalThis.testClipboard);
  assert.match(prompt,/Туманная пристань|Тёмная акварель/);
  assert.doesNotMatch(prompt,/GM_PRIVATE|Секрет |Закрытая шахта|Путь через перевал|Тайный лаз/);
  const briefName=path.join(profileRoot,'brief.json');
  await saveFile(briefName);
  await click('Скачать JSON');
  await expect(find('[data-pc-art-status]')).toHaveText('Бриф сохранён.');
  const brief=JSON.parse(fs.readFileSync(briefName,'utf8'));
  assert.equal(brief.format,'pointcrawl-map-brief');
  assert.deepEqual(brief.items.map(row=>[row.id,row.text]),[['place-1','Туманная пристань']]);
  assert.deepEqual(brief.edges,[]);
  assert.doesNotMatch(JSON.stringify(brief),/GM_PRIVATE|Секрет |Закрытая шахта|Путь через перевал|Тайный лаз/);
  await click('Отмена');
  await chooseFile(testRaster);
  await click('Загрузить карту');
  await click('Выбрать файл…');
  await expect(find('#pc-base [data-pc-remove]')).toContainText('подложка');
  await expect(find('[data-pc-background-preview]')).toBeVisible();
  await form('public').check();
  await click('Применить к схеме');
  await waitSaved();
  const painted=freshMap(await read());
  assert.deepEqual({...painted,background:null,backgroundPublic:false},baseline);
  assert.ok(painted.background);
  await point(800,850);
  await shot('02 Полноэкранный редактор.png');
  await find('[data-pc-editor=close]').click();
  await expect(find('[data-pc-card]')).toHaveCount(2);
  await find('.pc-overview').evaluate(element=>element.scrollIntoView({block:'start'}));
  await shot('01 Карточки сцен.png');
  await page.setViewportSize({width:1366,height:768});
  await click('Старый тракт');
  if(canSeedOverlap) await expect(find('[data-pc-legacy-warning]')).toContainText('Старый лес');
  await click('Объекты');
  const panel=find('[data-pc-inspector]');
  assert.ok(await panel.evaluate(row=>row.scrollHeight>row.clientHeight));
  const oldViewBox=await find('.pc-full-editor .pc-svg').getAttribute('viewBox');
  await page.bringToFront();
  const panelBox=await panel.boundingBox();
  await page.mouse.move(panelBox.x+Math.min(120,panelBox.width/2),panelBox.y+Math.min(135,panelBox.height/2));
  const wheel=panel.evaluate(row=>new Promise(resolve=>row.addEventListener('wheel',event=>resolve(event.isTrusted),{once:true})));
  // Wait for the newly opened dialog to commit its scrollable area to Chromium's compositor.
  await panel.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect.poll(async()=>{
    await page.mouse.wheel(0,240);
    return panel.evaluate(row=>row.scrollTop);
  }).toBeGreaterThan(0);
  assert.equal(await wheel,true);
  assert.equal(await find('.pc-full-editor .pc-svg').getAttribute('viewBox'),oldViewBox);
  if(canSeedOverlap) {
    await point(550,330);
    await click('Заменить контур');
    for(const [x,y] of [[650,240],[960,240],[960,440],[650,450]]) await point(x,y);
    await click('Замкнуть контур');
    await expect(find('[data-pc-legacy-warning]')).toHaveText('');
    await waitSaved();
    const repaired=setOf(await read(),setting).travelScenes.find(row=>row.id===oldMapId);
    assert.deepEqual(repaired.regions[0].points,beforeMigration.regions[0].points);
    assert.equal(repaired.nodes[0].regionId,null);
  }
  await find('[data-pc-editor=close]').first().click();

  await live();
  await find('.pc-scenes summary').click();
  await click(baseline.title);
  await click('Активировать сцену');
  await form('region').selectOption({label:'Ольховый лес'});
  await button('Активировать сцену',find('#entry-dialog')).click();
  await tokenAt(page,'Туманная пристань');
  await expect(find('.pc-canvas svg image')).toHaveCount(1);
  await shot('03 Токен партии у мастера.png');
  await expect(button('Воспроизвести')).toBeVisible();
  assert.ok(!await page.locator('audio').evaluateAll(elements=>elements.some(el=>!el.paused)));
  await click('Воспроизвести');
  await expect.poll(()=>page.locator('audio').evaluateAll(elements=>elements.some(el=>!el.paused&&el.currentTime>0))).toBe(true);
  const waiting=app.waitForEvent('window');
  await click('Экран игроков');
  const player=await waiting;
  player.on('pageerror',error=>pageErrors.push(error.stack));
  await expect(player.locator('#player-hub-neutral')).toBeVisible();
  await expect(player.locator('#player-pointcrawl')).toBeHidden();
  await expect(find('#hub-console')).toBeVisible();
  await expect(find('#audio-dock')).toBeVisible();
  const audioBox=await find('#audio-dock').boundingBox();
  const deskBox=await find('#hub-console').boundingBox();
  assert.ok(deskBox.x+deskBox.width<=audioBox.x||deskBox.y+deskBox.height<=audioBox.y||
    deskBox.y>=audioBox.y+audioBox.height||deskBox.x>=audioBox.x+audioBox.width);
  await expect(find('[data-hub-console-items]')).toBeHidden();
  const height=await find('#app-surface').evaluate(el=>el.clientHeight);
  await find('[data-hub-console-toggle]').click();
  assert.equal(await find('#app-surface').evaluate(el=>el.clientHeight),height);
  await expect(find('[data-hub-console-items]')).toBeVisible();
  await expect(player.locator('#public-game-time')).toHaveText('23:55');
  const localClock=player.locator('#public-local-time');
  const initialWallTime=await localClock.textContent();
  await expect(localClock).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
  await expect(localClock).not.toHaveText(initialWallTime);
  await expect(player.locator('#public-game-time')).toHaveText('23:55');
  await button('На весь экран',player).click();
  const full=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.getTitle()==='Экран игроков').isFullScreen());
  await expect.poll(full).toBe(true);
  await player.keyboard.press('Escape');
  await expect.poll(full).toBe(false);
  await click('+10 мин');
  await expect(player.locator('#public-game-time')).toHaveText('00:05');
  await expect(player.locator('#public-game-date')).toContainText('29 февраля 2024');
  await click('+1 день');
  await expect(player.locator('#public-game-date')).toContainText('1 марта 2024');
  await click('+1 ч');
  await expect(player.locator('#public-game-time')).toHaveText('01:05');
  const clockSeconds=600+86400+3600;
  const {outcome:travelQuest}=await save({type:'save-quest',id:null,fields:{
    title:'Доставить весть до рассвета',description:'Доберитесь до заставы.',notes:'GM_TRAVEL_QUEST',
    tasks:[{description:'Вручить письмо',done:false}],deadline:{mode:'duration',amount:9,unit:'hours'}
  }});
  await save({type:'publish-quest',id:travelQuest,published:true});
  const questClock=window=>window.locator('#player-quests .quest-time strong');
  await expect(questClock(player)).toHaveText('Осталось 9 ч.');
  await player.evaluate(()=>{
    globalThis.lastProjection=null;
    window.addEventListener('workshop:show',event=>{globalThis.lastProjection=event.detail;});
  });
  await click('Показать карту игрокам');
  await expect(player.locator('#player-pointcrawl')).toBeVisible();
  await player.setViewportSize({width:1366,height:768});
  await expect(player.locator('.pc-node')).toHaveCount(2);
  await expect(player.locator('#player-pointcrawl')).not.toContainText(/GM_PRIVATE|Закрытая шахта|Ари Смотритель/);
  await expect(player.locator('svg image')).toHaveCount(1);
  await tokenAt(player,'Туманная пристань');
  await expect(player.locator('.pc-route-label')).toHaveText([/9 ч 30 мин.*6 ч 20 мин/]);
  assert.equal(await player.evaluate(()=>window.workshop),undefined);
  assert.deepEqual(await player.evaluate(()=>Object.keys(window.travelPlayer)),['request','fullscreen','panel']);
  await assert.rejects(player.evaluate(()=>window.travelPlayer.request('00000000-0000-0000-0000-000000000000')),/недоступен/);
  await expect(player.locator('.march-strip strong')).toHaveText('00:00:00');
  const viewport=player.locator('.map-viewport');
  const mapTransform=()=>viewport.locator('svg').evaluate(el=>el.style.transform);
  await expect(viewport).toBeVisible();
  assert.ok((await player.locator('.march-strip progress').boundingBox()).height>=14);
  const area=await viewport.boundingBox();
  const mx=area.x+area.width*.45,my=area.y+area.height*.5;
  await player.mouse.move(mx,my);
  await player.mouse.wheel(0,-120);
  await expect(viewport.locator('.map-tools')).toContainText('120%');
  const initialZoom=await mapTransform();
  await player.mouse.down();await player.mouse.move(mx+24,my+12,{steps:5});await player.mouse.up();
  assert.notEqual(await mapTransform(),initialZoom);
  assert.deepEqual(await viewport.boundingBox(),area);
  await viewport.focus();await player.keyboard.press('0');
  await expect(viewport.locator('.map-tools')).toContainText('100%');
  const imageURL=()=>player.locator('.pc-svg > image').getAttribute('href');
  const original=await imageURL();
  await point(1240,520);
  await click('Скрыть туманом');
  await expect(find('.pc-canvas .pc-gm-fog')).toHaveCount(2);
  await find('[data-hub-console-toggle]').click();
  await shot('Штриховка мастера.png');
  await find('[data-hub-console-toggle]').click();
  await expect(player.locator('.pc-region')).toHaveCount(1);
  await expect(player.locator('.pc-node')).toHaveCount(1);
  await expect(player.locator('[data-travel-offer]')).toHaveCount(0);
  assert.notEqual(await imageURL(),original);
  assert.doesNotMatch(await player.evaluate(()=>JSON.stringify(lastProjection)),/Каменная застава|Лесной остров|Пепельные высоты/);
  const drift=()=>player.locator('.pc-mist').first().evaluate(el=>getComputedStyle(el).translate);
  assert.equal(await player.locator('.pc-mist ellipse').first().evaluate(el=>getComputedStyle(el).stroke),'none');
  const initialDrift=await drift();
  await expect.poll(drift).not.toBe(initialDrift);
  await player.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(drift).toBe('none');
  await player.emulateMedia({reducedMotion:'no-preference'});
  await shot('Туман на карте игроков.png',player);
  await click('Вид игроков');
  await expect(find('.pc-canvas .pc-node')).toHaveCount(1);
  assert.equal(await find('.pc-canvas image').getAttribute('href'),await imageURL());
  await click('Вид мастера');
  await click('Раскрыть игрокам');
  await expect(player.locator('.pc-region')).toHaveCount(3);
  assert.equal(await imageURL(),original);
  await click('Вид игроков');
  await expect(find('.pc-canvas .pc-node')).toHaveCount(2);
  await expect(find('.pc-canvas .pc-note')).toHaveCount(0);
  await click('Вид мастера');
  await expect(find('.pc-canvas .pc-node')).toHaveCount(3);
  await point(320,400);
  const motion=()=>player.evaluate(()=>getComputedStyle(document.querySelector('#player-hub-neutral'),'::after').transform);
  const firstFrame=await motion();
  await expect.poll(motion).not.toBe(firstFrame);
  await player.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(motion).toBe('none');
  await player.emulateMedia({reducedMotion:'no-preference'});
  const gm=await app.browserWindow(page);
  const boardWindow=await app.browserWindow(player);
  await gm.evaluate(w=>w.minimize());
  await expect.poll(()=>gm.evaluate(w=>w.isMinimized())).toBe(true);
  assert.ok(await boardWindow.evaluate(w=>w.isVisible()&&!w.isMinimized()&&!w.getParentWindow()));
  await gm.evaluate(w=>w.restore());
  const offer=button('Каменная застава',player);
  // The actual drag and resize use the same local hub that issues route offers.
  const placement=await moveHubPanels(player,campaign);
  await deskCommand('map','lock').click();
  await expect(player.locator('#hub-map')).toHaveAttribute('data-locked','true');
  assert.ok(await player.locator('#hub-map [data-hub-content]').evaluate(el=>el.inert));
  const route=await player.locator('[data-travel-offer]').getAttribute('data-travel-offer');
  await assert.rejects(player.evaluate(token=>window.travelPlayer.request(token),route),/недоступен/);
  const lockedBox=await player.locator('#hub-map').boundingBox();
  await slide(player,player.locator('#hub-map [data-hub-grip]'),40,35);
  assert.deepEqual(await player.locator('#hub-map').boundingBox(),lockedBox);
  await deskCommand('map','unlock').focus();
  await page.keyboard.press('Enter');
  await expect(player.locator('#hub-map')).toHaveAttribute('data-locked','false');
  await deskCommand('quests','lock').focus();
  await page.keyboard.press('Space');
  await expect(player.locator('#player-quests [data-hub-collapse]')).toBeDisabled();
  await deskCommand('quests','unlock').click();
  await deskCommand('map','hide').click();
  await expect(player.locator('#hub-map')).toBeHidden();
  await deskCommand('map','show').click();
  await expect(offer).toBeVisible();
  await expect.poll(workspaceCount).toBe(2);
  await shot('02 Токен и путь на экране игроков.png',player);
  await shot('06 Игрок выбирает путь.png',player);
  const oldOffer=await offer.getAttribute('data-travel-offer');
  await offer.click();
  await expect(find('[data-pc-request]')).toContainText('Заявка игроков');
  await expect(player.locator('[data-travel-status]')).toHaveText('Заявка отправлена мастеру');
  const journey=()=>read().then(state=>state.profiles[campaign].pointcrawl);
  assert.equal((await journey()).world,clockSeconds);
  assert.equal((await journey()).positions[baseline.id],baseline.nodes[0].id);
  assert.equal(await player.locator('.pc-party text').textContent(),'Туманная пристань');
  await assert.rejects(player.evaluate(token=>window.travelPlayer.request(token),oldOffer),/недоступен/);
  await click('Отклонить заявку');
  await expect(player.locator('[data-travel-status]')).toHaveText('Мастер отклонил заявку');
  assert.equal((await journey()).world,clockSeconds);
  assert.equal((await journey()).positions[baseline.id],baseline.nodes[0].id);
  await click('Каменная застава');
  await expect(find('[data-pc-request]')).toContainText('Заявка со слов игроков');
  await click('Отклонить заявку');
  await find('[data-hub-console-toggle]').click();
  await click('Частное событие');
  await form('title').fill('Сигнал у переправы');
  await form('body').fill('На противоположном берегу зажёгся фонарь.');
  await click('Записать мастеру');
  await expect(player.locator('#player-pointcrawl')).not.toContainText('Сигнал у переправы');
  await click('Опубликовать игрокам');
  await expect(player.locator('#player-pointcrawl')).toContainText('Сигнал у переправы');
  await player.locator('#player-pointcrawl').evaluate(el=>{el.dataset.retained='да';el.querySelector('svg').dataset.retained='да';});
  const handout=find('.pc-material').filter({hasText:'Карта переправы'});
  await button('Показать игрокам',handout).click();
  await expect(player.locator('#shared-art')).toBeVisible();
  await expect(player.locator('#player-pointcrawl')).toBeHidden();
  await expect(player.locator('#player-pointcrawl svg')).toHaveAttribute('data-retained','да');
  const npc=find('.pc-material').filter({hasText:'Ари Смотритель'});
  await button('Показать игрокам',npc).click();
  await expect(player.locator('#shared-npc figcaption')).toHaveText('Ари Смотритель');
  await expect(player.locator('#shared-npc img')).toBeVisible();
  await expect(player.locator('#shared-art')).not.toHaveAttribute('src',/.+/);
  assert.deepEqual(await player.evaluate(()=>Object.keys(globalThis.lastProjection.payload)),['name','image']);
  assert.doesNotMatch(await player.evaluate(()=>JSON.stringify(globalThis.lastProjection.payload.name)),/GM_NPC|Сторож/);
  await find('[data-hub-console-toggle]').click();
  await deskCommand('npc','remove').click();
  await expect(deskRow('npc')).toHaveAttribute('data-module-state','empty');
  await expect(player.locator('#shared-npc')).toBeHidden();
  await expect(player.locator('#hub-map')).toBeVisible();
  await button('Показать игрокам',npc).click();
  await expect(player.locator('#shared-npc figcaption')).toHaveText('Ари Смотритель');
  await player.setViewportSize({width:1920,height:1080});
  assert.ok(await player.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot('03 Показ NPC игрокам.png',player);
  await click('Вернуться к карте');
  await expect(player.locator('#player-pointcrawl')).toContainText('Сигнал у переправы');
  await expect(player.locator('#player-pointcrawl svg')).toHaveAttribute('data-retained','да');
  await expect(player.locator('#shared-npc figcaption')).toHaveText('');
  await click('Скрыть показ');
  await expect(player.locator('#player-hub-neutral')).toBeVisible();
  await expect(player.locator('#hub-map')).toBeHidden();
  await click('Вернуться к карте');
  await expect(offer).toBeVisible();
  await offer.click();
  await expect(find('[data-pc-request]')).toBeVisible();
  const pending=(await journey()).pending;
  await player.locator('#player-quests [data-hub-collapse]').click();
  await expect(player.locator('#player-quests [data-hub-content]')).toBeHidden();
  await click('Бой');
  await button('Начать бой',find('#initiative')).click();
  await expect(find('#entry-title')).toHaveText('Порядок инициативы');
  await expect(player.locator('#hub-map')).toBeVisible();
  await expect(player.locator('.player-screen')).toBeHidden();
  assert.equal((await read()).profiles[campaign].battle,null);
  await button('Начать бой',find('#entry-dialog')).click();
  await expect(player.locator('.player-screen')).toBeVisible();
  await expect(player.locator('#player-lobby')).toBeHidden();
  assert.ok(await player.locator('#player-lobby').evaluate(el=>el.inert));
  assert.ok(await player.locator('.player-screen').evaluate(el=>el.clientWidth===innerWidth&&el.clientHeight===innerHeight));
  await expect(deskRow('map')).toHaveAttribute('data-module-state','combat');
  await expect(deskRow('quests')).toHaveAttribute('data-module-state','combat');
  await expect.poll(workspaceCount).toBe(2);
  const fighter=(await read()).profiles[campaign].battle;
  await shot('02 Боевой показ без панелей.png',player);
  await deskCommand('clock','hide').click();
  await expect(deskRow('clock')).toHaveAttribute('data-module-state','hidden');
  await save({type:'publish-quest',id:travelQuest,published:false});
  await expect(deskRow('quests')).toHaveAttribute('data-module-state','empty');
  await save({type:'publish-quest',id:travelQuest,published:true});
  await deskCommand('stock','hide').click();
  await deskCommand('stock','show').click();
  await expect(deskRow('stock')).toHaveAttribute('data-module-state','combat');
  await expect(player.locator('.player-screen')).toBeVisible();
  await expect(player.locator('#shared-art')).toBeHidden();
  await deskCommand('stock','hide').click();
  await deskCommand('combat','remove').click();
  await expect(player.locator('.player-screen')).toBeHidden();
  await expect(player.locator('#hub-map')).toBeVisible();
  await expect(player.locator('#player-quests [data-hub-content]')).toBeHidden();
  assert.deepEqual((await journey()).pending,pending);
  assert.deepEqual((await read()).profiles[campaign].battle,fighter);
  await expect(player.locator('.hub-clock-label').first()).toBeHidden();
  await deskCommand('clock','show').click();
  await find('[data-hub-console-toggle]').click();
  await player.locator('#player-quests [data-hub-collapse]').click();
  await shot('03 Пульт мастера.png');
  await expect.poll(async()=>(await read()).profiles[campaign].hubLayout.panels).toEqual(placement);
  await find('[data-battle-display]').click();
  await expect(player.locator('.player-screen')).toBeVisible();
  await click('Завершить бой');
  await click('Завершить и записать XP');
  await button('Готово',find('#entry-dialog')).click();
  await expect(player.locator('#hub-map')).toBeVisible();
  assert.equal((await read()).profiles[campaign].battle,null);
  assert.deepEqual((await journey()).pending,pending);
  await click('Путешествие');
  await find('.pc-editor .pc-head').evaluate(element=>element.scrollIntoView({block:'start'}));
  await shot('03 Мастер рассматривает заявку.png');
  await shot('04 Игроки ждут решения.png',player);
  await click('Рассмотреть заявку');
  await expect(find('[data-pc-forecast]')).toContainText('09:30:00');
  await click('Утвердить переход');
  assert.equal((await journey()).world,clockSeconds);
  await tokenAt(page,'Туманная пристань');await tokenAt(player,'Туманная пристань');
  await click('Продолжить путь');
  await expect(button('Долгий отдых в пути')).toBeVisible();
  await expect(player.locator('[data-travel-status]')).toHaveText('Партия остановилась в пути');
  await tokenAt(page,'Туманная пристань');await tokenAt(player,'Туманная пристань');
  await expect(questClock(player)).toHaveText('Осталось 1 ч.');
  const camp=(await read()).profiles[campaign].pointcrawl;
  assert.equal(camp.walked,28800);
  await expect(player.locator('.march-strip strong')).toHaveText('08:00:00');
  await player.evaluate(()=>window.getSelection().removeAllRanges());
  await shot('Марш.png',player);
  await viewport.locator('button').last().click();
  await viewport.locator('button').last().click();
  await shot('Приближение.png',player);
  await viewport.locator('button').nth(1).click();
  assert.equal(camp.positions[baseline.id],baseline.nodes[0].id);
  await click('Задать игровую дату и время');
  await form('date').fill('2024-03-31');
  await form('time').fill('01:30');
  await button('Сохранить',find('#entry-dialog')).click();
  await expect(player.locator('#public-game-time')).toHaveText('01:30');
  assert.deepEqual(await journey(),camp);
  assert.deepEqual((await read()).profiles[campaign].sessions.find(row=>row.id===realSession.id),realSession);
  await page.setViewportSize({width:1600,height:900});
  await find('.pc-editor').evaluate(element=>element.scrollIntoView({block:'start'}));
  await shot('05 Остановка партии в пути.png');
  await app.close();app=null;

  if(previous) {
    await open(previous);
    assert.equal((await read()).profiles[campaign].pointcrawl.active.id,camp.active.id);
    assert.equal(freshMap(await read()).summary,baseline.summary);
    await save({type:'note',area:'journal',text:'Записано прежней версией на временной базе.'});
    await app.close();app=null;
  }
  await open();
  await click('На игре');
  await click('Сцена');
  await expect(find('.banner h1')).toHaveText('Зал зимней стражи');
  await expect(find('[data-record-image]')).toHaveCount(2);
  await find('[data-record-image]').last().click();
  await expect(find('#stock-dialog img')).toHaveAttribute('src',/^data:image/);
  const showArt=app.waitForEvent('window');
  await find('#stock-dialog [data-stock-action=toggle-display]').click();
  const artWindow=await showArt;
  await expect(artWindow.locator('#shared-art')).toHaveAttribute('src',/^data:image/);
  await expect(artWindow.locator('body')).not.toContainText('Тайник за старым зеркалом');
  await artWindow.close();
  await page.keyboard.press('Escape');
  await click('Предметы');
  await expect(find('[data-record-image]')).toHaveCount(2);
  await find('[data-gallery] summary').click();
  await expect(find('#stock-prep [data-stock-img]')).toHaveCount(4); // handout, two uploads and map background
  for(const name of ['Зал зимней стражи','Ключ от башни','Карта переправы'])
    await expect(find('[data-stock-open]').filter({hasText:name})).toHaveCount(1);
  await click('Путешествие');
  await expect(button('Долгий отдых в пути')).toBeVisible();
  assert.deepEqual((await journey()).active,camp.active);
  const savedProfile=(await read()).profiles[campaign];
  assert.equal(savedProfile.items[0].count,2);
  assert.equal(savedProfile.scenes.find(row=>row.id===savedProfile.currentScene).title,'Зал зимней стражи');
  assert.equal((await read()).profiles[sibling].items,undefined);
  if(previous) assert.equal((await read()).profiles[campaign].notes.journal,'Записано прежней версией на временной базе.');
  const reopening=app.waitForEvent('window');
  await click('Показать карту игрокам');
  let restoredPlayer=await reopening;
  restoredPlayer.on('pageerror',error=>pageErrors.push(error.stack));
  await restoredPlayer.setViewportSize({width:1366,height:768});
  await tokenAt(page,'Туманная пристань');await tokenAt(restoredPlayer,'Туманная пристань');
  await expect(restoredPlayer.locator('#public-game-time')).toHaveText('01:30');
  assert.deepEqual((await read()).profiles[campaign].hubLayout.panels,placement);
  await click('Долгий отдых в пути');
  for(const checked of await find('#entry-form [name^="rest-"]').all()) await checked.check();
  await click('Подтвердить отдых');
  await tokenAt(page,'Туманная пристань');await tokenAt(restoredPlayer,'Туманная пристань');
  await expect(questClock(restoredPlayer)).toContainText('Просрочено');
  await expect(restoredPlayer.locator('.march-strip strong')).toHaveText('00:00:00');
  await expect(restoredPlayer.locator('.pc-arrival')).toHaveCount(0);
  await click('Продолжить путь');
  await expect(restoredPlayer.locator('.march-strip strong')).toHaveText('01:30:00');
  await expect(find('.pc-head .caption')).toContainText('Каменная застава');
  await tokenAt(page,'Каменная застава');await tokenAt(restoredPlayer,'Каменная застава');
  const marker=restoredPlayer.locator('.pc-party-token');
  const moving=await marker.boundingBox();
  await expect.poll(async()=> (await marker.boundingBox()).x).toBeGreaterThan(moving.x+10);
  const arrival=restoredPlayer.locator('.pc-arrival');
  await expect(arrival).toContainText('Пепельные высоты');
  await expect(arrival).toContainText('Каменная застава');
  await expect.poll(()=>arrival.evaluate(el=>Number(getComputedStyle(el).opacity))).toBeGreaterThan(.95);
  if(evidence) await restoredPlayer.screenshot({path:path.join(evidence,'04 Прибытие партии.png')});
  assert.equal(Object.values((await read()).profiles[campaign].partyDetails).filter(m=>m.present===false).length,2);
  assert.equal((await journey()).world,63000+clockSeconds);
  await expect(restoredPlayer.locator('#public-game-time')).toHaveText('11:00');
  await app.close();app=null;
  await open();await live();
  await tokenAt(page,'Каменная застава');
  const afterArrival=app.waitForEvent('window');
  await click('Показать карту игрокам');
  restoredPlayer=await afterArrival;
  await tokenAt(restoredPlayer,'Каменная застава');
  await expect(restoredPlayer.locator('.pc-arrival')).toHaveCount(0);
  await save({type:'select',level:'campaign',id:sibling});
  state=await read();
  assert.equal(state.context.campaign,sibling);
  assert.equal(state.profiles[sibling].pointcrawl,undefined);
  assert.equal(freshMap(state).id,baseline.id);
  await expect(restoredPlayer.locator('#player-hub-neutral')).toBeVisible();
  await expect(restoredPlayer.locator('#player-quests')).toBeHidden();
  await expect(restoredPlayer.locator('#player-pointcrawl')).toBeEmpty();
  await expect(restoredPlayer.locator('#public-game-time')).toHaveText('Не задано');
  for(const module of ['quests','map','stock','npc','combat']) await expect(deskRow(module)).toHaveAttribute('data-module-state','empty');
  await assert.rejects(page.evaluate(campaignId=>window.workshop.playerHub({type:'return-map',campaignId}),sibling),/Сначала покажите/);
  await page.reload();
  await click('Мастерская');
  await click('Игровой календарь');
  await setGameDate('2031-02-14','18:45');
  await expect(restoredPlayer.locator('#public-game-time')).toHaveText('18:45');
  await save({type:'select',level:'campaign',id:campaign});
  await expect(restoredPlayer.locator('#public-game-time')).toHaveText('11:00');
  await save({type:'select',level:'setting',id:otherSetting});
  await save({type:'select',level:'campaign',id:foreign});
  state=await read();
  assert.equal(state.context.campaign,foreign);
  await assert.rejects(files({type:'show-map',id:baseline.id}),/Сцена недоступна/);
  const legacy=process.env.WORKSHOP_PYTHON_EXAMPLE;
  if(legacy) {
    await app.close();app=null;
    await open();
    const before=fs.readFileSync(legacy);
    await chooseFile(legacy);
    await prep();
    await click('Импорт сцены');
    await click('Из файла JSON…');
    await click('Импортировать');
    await expect(find('[data-pc-card]')).toHaveCount(1);
    const imported=setOf(await read(),otherSetting).travelScenes[0];
    const raw=JSON.parse(before);
    assert.equal(imported.nodes.length,raw.items.filter(row=>row.kind==='node').length);
    assert.ok(imported.routes.every(row=>row.seconds===null&&!row.road));
    assert.deepEqual(fs.readFileSync(legacy),before);
  }
  assert.deepEqual(pageErrors,[]);
  await restoredPlayer.close();
  await expect(find('#hub-console')).toBeHidden();
  console.log('Windows Electron: floating map and quests, two real drag/resize gestures, master console, request lock, full combat and restored lobby; Pointcrawl, calendar, legacy saves and import.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(app)await app.close();});
