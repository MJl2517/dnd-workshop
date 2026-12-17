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
  if(!evidence) return;
  fs.mkdirSync(evidence,{recursive:true});
  await root.screenshot({path:path.join(evidence,name),animations:'disabled'});
}
(async()=>{
  await open();
  const state=await read(), campaign=state.context.campaign;
  const room=(type,fields={})=>page.evaluate(a=>window.workshop.room(a),{campaign,type,...fields});
  for(const name of ['Ари','Эйра','GM_RESERVE']) await save({type:'save-party-member',id:null,fields:{name,level:5,notes:'GM_PRIVATE',characterClass:'Бард'}});
  await save({type:'party-presence',id:(await read()).profiles[campaign].party[2].id,fields:{present:false}});
  await save({type:'save-npc',id:null,fields:{scope:'campaign',name:'Дозорный',notes:'GM_PRIVATE',description:'GM_DESCRIPTION'}});
  await save({type:'encountered-npc',id:(await read()).profiles[campaign].npcs[0].id,fields:{encountered:true}});
  for(const title of ['За перевалом','GM_HIDDEN']){
    const {outcome:id}=await save({type:'save-quest',id:null,fields:{title,deadline:{mode:'none'},description:'Найти дозор',notes:'GM_PRIVATE',tasks:[{description:'Перейти мост',done:false}]}});
    if(title==='За перевалом')await save({type:'publish-quest',id,published:true});
  }
  await save({type:'game-time',command:'set',date:'2028-04-03',time:'10:00'});
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},testRaster);
  const portrait=await page.evaluate(campaignId=>window.workshop.npcPortrait({type:'pick',id:null,campaignId}),campaign);
  await save({type:'save-npc',id:null,portrait:portrait.previewId,fields:{name:'Ари Смотритель',scope:'setting',notes:'GM_PRIVATE',description:'GM_NPC_PRIVATE'}});
  const sharedId=(await read()).settings.find(s=>s.id===state.context.setting).npcs[0].id;
  const imageId=await page.evaluate(async campaignId=>{
    const {previewId}=await window.workshop.stock({type:'pick',campaignId});
    const rows=await window.workshop.stock({type:'save',campaignId,id:null,previewId,fields:{scope:'campaign',name:'GM_TITLE',category:'art',tags:''}});
    return rows.at(-1).id;
  },campaign);
  await save({type:'workshop-record',op:'save',id:null,kind:'scenes',fields:{title:'Замок',text:'GM_SCENE',notes:'GM_SECRET',tags:'',artIds:[imageId]}});
  const square=x=>[{x,y:50},{x:x+650,y:50},{x:x+650,y:700},{x,y:700}];
  const {outcome:id}=await save({type:'pointcrawl-save',id:null,map:{title:'Северный тракт',width:1600,height:1000,north:'up',
    regions:[{id:'forest',title:'Лес',terrain:'forest',points:square(50),adjacent:['mountains']},
      {id:'mountains',title:'Горы',terrain:'mountains',points:square(800)}],
    nodes:[{id:'a',title:'Пристань',x:320,y:370,regionId:'forest',center:true,notes:'GM_PRIVATE'},
      {id:'b',title:'Дозор',x:1150,y:370,regionId:'mountains',center:true},
      {id:'secret',title:'GM_SECRET',x:300,y:300,regionId:'forest',hidden:true}],
    routes:[{id:'road',from:'a',to:'b',seconds:3600,road:true,risk:true,bends:[{x:700,y:500}]}]}});
  await save({type:'pointcrawl-journey',mapId:id,revision:0,command:'activate',regionId:'forest'});
  await page.reload();await click('На игре');await click('Игровая комната');
  const panel=find('#room-panel');
  await panel.locator('[name=address]').selectOption('127.0.0.1');
  await panel.locator('summary').click();
  await panel.locator('[name=port]').selectOption('8787');
  const opened=app.waitForEvent('window',{timeout:8000});
  await click('Открыть комнату и показать QR');
  const player=await opened;
  await player.setViewportSize({width:1366,height:768});
  await expect(player.locator('#room-invite')).toBeVisible();
  await expect.poll(()=>player.locator('#room-invite img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(50);
  await shot('Комната — вход.png',player);
  const {ip,pin}=await room('status');
  if(process.env.WORKSHOP_JSQR){
    const decode=require(process.env.WORKSHOP_JSQR);
    const pixels=await app.evaluate(({nativeImage},b64)=>{
      const image=nativeImage.createFromBuffer(Buffer.from(b64,'base64'));
      return {...image.getSize(),data:image.toBitmap().toString('base64')};
    },(await player.screenshot()).toString('base64'));
    assert.equal(decode(new Uint8ClampedArray(Buffer.from(pixels.data,'base64')),pixels.width,pixels.height)?.data,ip+'/#'+pin);
    console.log('QR decoded from Electron screenshot');
  }
  const post=async(body,token='',origin=ip)=>fetch(ip+'/api',{method:'POST',headers:{Origin:origin,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({type:'join',pin},'','https://invalid.example')).status,403);
  assert.equal((await post({type:'sync'})).status,401);
  assert.equal((await post({type:'join',pin:'wrong'})).status,401);
  const phonePromise=app.waitForEvent('window',{timeout:6000});
  await app.evaluate(({BrowserWindow},url)=>{
    globalThis.mobile=new BrowserWindow({show:false,width:390,height:844,webPreferences:{partition:'temp-room',sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    return mobile.loadURL(url);
  },ip+'/#'+pin);
  const phone=await phonePromise;
  phone.setDefaultTimeout(7500);
  await phone.setViewportSize({width:390,height:844});
  phone.on('pageerror',err=>pageErrors.push(err.message));
  await phone.locator('#nickname').fill('Лис');
  await button('Ари',phone).click();
  await expect(phone.locator('main')).toContainText('Ждём');
  await click('Разрешить вход');
  await expect(phone.locator('.hero')).toBeVisible({timeout:8000});
  await shot('Телефон — кампания.png',phone);
  await shot('Комната — участники.png');
  await panel.locator('[data-section=travel]').click();
  await shot('Комната — действия.png');
  await panel.locator('[data-section=people]').click();
  const outgoing=[];
  phone.on('request',req=>outgoing.push(req.postData()||''));
  const book=phone.locator('nav [data-tab="4"]');
  await book.click();
  const note=phone.locator('#journal textarea');
  await note.fill('PRIVATE_ЛИС');
  await button('Сохранить себе',phone).click();
  await phone.reload();
  await book.click();
  await expect(phone.locator('#entries')).toContainText('PRIVATE_ЛИС');
  await phone.locator('[data-book=shared]').click();
  await note.fill('Ключ спрятан у переправы');
  await button('Поделиться с группой',phone).click();
  await expect(phone.locator('#entries')).toContainText('Ключ спрятан');
  await phone.locator('[data-edit]').click();
  await note.fill('Ключ от башни у смотрителя переправы.');
  await button('Сохранить для группы',phone).click();
  await expect(phone.locator('#entries')).toContainText('Ключ от башни');
  await shot('Телефон — заметки.png',phone);
  assert.ok(!outgoing.join('').includes('PRIVATE_ЛИС'));
  const token=await phone.evaluate(()=>sessionStorage.room);
  const sync=async()=> (await post({type:'sync'},token)).json();
  const first=await sync();
  assert.equal(first.entries.length,1);
  assert.equal(first.entries[0].mine,true);
  assert.equal(first.data.group.length,2);
  assert.equal(first.data.quests.length,1);
  assert.equal(first.data.npcs.length,0);
  assert.equal(first.data.arts.length,0);
  const material=(await room('status')).materials[0];
  await room('share',{id:material.id});
  const shared=(await sync()).data;
  assert.match(shared.arts[0].photos[0],/^data:image/);
  assert.doesNotMatch(JSON.stringify(shared),/GM_/);
  await room('share',{id:material.id});
  assert.equal((await sync()).data.arts.length,0);
  await room('npcs');
  assert.equal((await sync()).data.npcs[0].name,'Дозорный');
  await click('Скрыть QR');
  await expect(player.locator('#room-invite')).toBeHidden();
  await room('npcs');
  await click('Закрыть пульт');
  await phone.locator('nav [data-tab="3"]').click();
  const mobileList=phone.locator('main article');
  await expect(mobileList).toHaveCount(0);
  await find('#quick-npcs').click();
  await click('Открыть NPC Дозорный');
  await find('[data-npc-display]').click();
  await expect(mobileList).toHaveText(['Дозорный']);
  await find('[data-npc-display]').click();
  await expect(mobileList).toHaveCount(0);
  await find('[data-npc-pinned]').click();
  await expect(mobileList).toHaveText(['Дозорный']);
  await click('К списку NPC');
  await click('Открыть NPC Ари Смотритель');
  await find('[data-npc-display]').click();
  await expect(mobileList).toHaveCount(2);
  await expect(mobileList.first()).toHaveText('Ари Смотритель');
  await expect(mobileList.first().locator('img')).toHaveAttribute('src',/^data:image/);
  await shot('Телефон — NPC.png',phone);
  await find('[data-npc-pinned]').click();
  await expect(find('[data-npc-pinned]')).toBeChecked();
  await find('[data-npc-display]').click();
  await expect(player.locator('#shared-npc')).toBeHidden();
  await shot('Карточка NPC.png');
  const listNpc=async()=> (await sync()).data.npcs;
  assert.equal((await listNpc()).length,2);
  assert.doesNotMatch(JSON.stringify(await listNpc()),/GM_|notes|description|portraitId/);
  for(const scope of ['campaign','setting']){
    await find('[data-npc-edit]').click();
    await find('#entry-form [name=scope][value='+scope+']').check();
    await expect(find('[data-npc-move-warning]')).toBeVisible();
    if(scope==='campaign') await shot('Перенос NPC.png');
    await click('Сохранить NPC');
    await expect(find('#entry-dialog')).toBeHidden();
    const st=await read();
    const common=st.settings.find(s=>s.id===state.context.setting).npcs.filter(r=>r.id===sharedId);
    const local=st.profiles[campaign].npcs.filter(r=>r.id===sharedId);
    assert.equal(common.length,Number(scope==='setting'));
    assert.equal(local.length,Number(scope==='campaign'));
    assert.equal([...common,...local][0].notes,'GM_PRIVATE');
    await expect(find('#npc-content img')).toHaveAttribute('src',/^data:image/);
    await expect(mobileList).toHaveCount(2);
  }
  await page.keyboard.press('Escape');
  await click('Игровая комната');
  await files({type:'show-map',id,campaignId:campaign});
  await expect(player.locator('.pc-party-token')).toBeVisible();
  const view=await sync();
  assert.doesNotMatch(JSON.stringify(view),/GM_|notes|secret|routeId|portraitId|ttgLinkId/);
  const t=view.data.travel;
  assert.equal(t.options.length,1);
  await phone.locator('nav [data-tab="5"]').click();
  await expect(phone.locator('[data-kind=route]')).toBeVisible({timeout:7000});
  await phone.locator('[data-kind=route]').click();
  await shot('Телефон — путешествие.png',phone);
  await phone.locator('[value=normal]').click();
  await expect(panel.locator('.room-request')).toContainText('Дозор');
  await shot('Комната — управление.png');
  await click('Отклонить');
  const action={type:'request',scene:t.scene,rev:t.rev,kind:'search',total:17};
  await room('lock');
  assert.equal((await post(action,token)).status,400);
  await room('lock');
  assert.equal((await post(action,token)).status,200);
  assert.equal((await post(action,token)).status,400);
  const second=(await (await post({type:'join',pin})).json()).heroes[1];
  const {session:secondToken}=await (await post({type:'join',pin,name:'Луна',hero:second.id})).json();
  const waiting=(await room('status')).users.find(u=>!u.approved);
  await room('approve',{id:waiting.id,hero:waiting.hero});
  const otherBook=await (await post({type:'sync'},secondToken)).json();
  assert.equal(otherBook.entries[0].mine,false);
  assert.equal(otherBook.entries[0].body,'Ключ от башни у смотрителя переправы.');
  assert.doesNotMatch(JSON.stringify(otherBook),/PRIVATE_ЛИС/);
  const erase={type:'erase',journalKey:otherBook.journalKey,id:otherBook.entries[0].id,previous:otherBook.entries[0].body};
  assert.equal((await post(erase,secondToken)).status,400);
  const added=await (await post({type:'write',journalKey:otherBook.journalKey,body:'Луна'},secondToken)).json();
  assert.equal((await sync()).entries.length,2);
  assert.equal((await post({...erase,id:added.entries[0].id,previous:'Луна'},secondToken)).status,200);
  assert.equal((await post({...action,total:14},secondToken)).status,200);
  await panel.locator('[data-room=accept]').first().click();
  await expect.poll(async()=> (await read()).profiles[campaign].pointcrawl.world).toBe(3600);
  assert.equal((await post(action,token)).status,400);
  assert.equal((await read()).profiles[campaign].pointcrawl.history.at(-1).rows.length,2);
  for(const kind of ['forage','navigation','short','rest']){
    const t=(await sync()).data.travel;
    assert.equal((await post({...action,kind,rev:t.rev,total:26,wisdom:2,food:4,water:5},token)).status,200);
    const u=(await room('status')).users[0];
    await room('accept',{id:u.id,request:u.request.id});
    if(kind==='forage')assert.ok(!(await sync()).actions.includes('forage'));
  }
  assert.equal((await sync()).data.time.time,'21:00');
  const fresh=(await sync()).data.travel;
  const firstUser=(await room('status')).users[0];
  await room('guide',{id:firstUser.id});
  assert.equal((await post({...action,kind:'route',index:0,rev:fresh.rev,pace:'normal'},secondToken)).status,400);
  assert.equal((await post({...action,kind:'route',index:0,rev:fresh.rev,pace:'normal'},token)).status,200);
  await click('В пульт путешествия');
  await expect.poll(async()=> (await read()).profiles[campaign].pointcrawl.pending?.to).toBe('b');
  assert.equal((await read()).profiles[campaign].pointcrawl.world,39600);
  await room('rotate');
  assert.equal((await post({type:'sync'},token)).status,401);
  const other=state.campaigns.find(row=>row.settingId===state.context.setting&&row.id!==campaign);
  await save({type:'select',level:'campaign',id:other.id});
  assert.ok(!(await room('status')).running);
  await assert.rejects(post({type:'sync'},token));
  await phone.close();
  await app.close();app=null;
  await open();
  await save({type:'select',level:'campaign',id:campaign});
  const saved=await read();
  assert.ok(saved.profiles[campaign].pinnedNpcs.includes(sharedId));
  assert.equal(saved.profiles[other.id].pinnedNpcs,undefined);
  assert.ok(saved.settings.find(s=>s.id===state.context.setting).npcs.find(n=>n.id===sharedId).portrait);
  {
  await room('start',{address:'127.0.0.1',port:8787});
  const fresh=(await room('status')).pin;
  const hero=(await (await post({type:'join',pin:fresh})).json()).heroes[0];
  const again=await (await post({type:'join',pin:fresh,hero:hero.id,name:'Лис'})).json();
  const pending=(await room('status')).users[0];
  await room('approve',{id:pending.id,hero:pending.hero});
  const restored=await (await post({type:'sync'},again.session)).json();
  assert.deepEqual(restored.entries,first.entries);
  await room('stop');
  }
  assert.deepEqual(pageErrors,[]);
  console.log('Room: QR, mobile 390x844, join + approval, public projection, map, reject, lock, duplicate/stale, group hour, pending route, revoke, campaign stop OK');
})().catch(async error=>{
  console.error(error);
  if(page)console.error(await page.locator('#room-panel [role=alert]').textContent().catch(()=>''),pageErrors);
  process.exitCode=1;
}).finally(async()=>{if(app)await app.close();});
