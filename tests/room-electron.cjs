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
  const {outcome:id}=await save({type:'pointcrawl-save',id:null,map:{title:'Северный тракт',background:imageId,backgroundPublic:false,width:1600,height:1000,north:'up',
    regions:[{id:'forest',title:'Лес',terrain:'forest',points:square(50),adjacent:['mountains']},
      {id:'mountains',title:'Горы',terrain:'mountains',points:square(800)}],
    nodes:[{id:'a',title:'Пристань',x:320,y:370,regionId:'forest',center:true,notes:'GM_PRIVATE'},
      {id:'b',title:'Дозор',x:1150,y:370,regionId:'mountains',center:true},
      {id:'secret',title:'GM_SECRET',x:300,y:300,regionId:'forest',hidden:true}],
    routes:[{id:'road',from:'a',to:'b',seconds:3600,road:true,risk:true,bends:[{x:700,y:500}]}]}});
  await save({type:'pointcrawl-journey',mapId:id,revision:0,command:'activate',regionId:'forest'});
  await page.reload();await click('На игре');await click('Игровая комната');
  const panel=find('#room-panel');
  for(const name of ['Лис','Луна']){
    await panel.locator('.room-add input').fill(name);
    await click('Добавить имя');
    await expect(panel.locator('.room-accounts')).toContainText(name);
  }
  await shot('Комната — имена.png');
  const lan=process.env.WORKSHOP_TEST_LAN;
  await panel.locator('[name=address]').selectOption(lan||'127.0.0.1');
  await panel.locator('summary').click();
  if(lan){
    await click('dnd.home.arpa · порт 80');
    await expect(panel.locator('[name=domain]')).toHaveValue('dnd.home.arpa');
    await expect(panel.locator('[name=port]')).toHaveValue('80');
  }else await panel.locator('[name=port]').selectOption('8787');
  const opened=app.waitForEvent('window',{timeout:8000});
  await click('Открыть комнату и показать QR');
  const player=await opened;
  await player.setViewportSize({width:1366,height:768});
  await expect(player.locator('#room-invite')).toBeVisible();
  await expect.poll(()=>player.locator('#room-invite img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(50);
  if(lan){
    const {domain,ip,pin}=await room('status');
    assert.equal(domain,'http://dnd.home.arpa');
    assert.equal(ip,'http://'+lan);
    await expect(player.locator('#room-invite')).toContainText(domain);
    // Simulate only the phone's DNS answer. HTTP, QR, session and server are real.
    const request=(path,body)=>new Promise((resolve,reject)=>{
      const req=require('node:http').request(domain+path,{family:4,lookup:(_,opts,cb)=>cb(null,lan,4),
        method:body?'POST':'GET',headers:{Origin:domain,'Content-Type':'application/json'}},res=>{
        let data='';
        res.on('data',chunk=>data+=chunk);
        res.on('end',()=>resolve({status:res.statusCode,data}));
      });
      req.setTimeout(4000,()=>req.destroy(Error('LAN timeout')));
      req.on('error',reject);req.end(body&&JSON.stringify(body));
    });
    const page=await request('/');
    assert.equal(page.status,200);assert.match(page.data,/Игровая комната/);
    const answer=await request('/api',{type:'join',pin});
    assert.equal(answer.status,200);assert.equal(JSON.parse(answer.data).accounts.length,2);
    await room('invite',{mode:'ip'});
    await expect(player.locator('#room-invite')).toContainText(ip);
    await room('stop');
    console.log('LAN 80: domain invitation, HTTP GET, join, fallback IP, close OK');
    return;
  }
  await shot('Комната — вход.png',player);
  const {ip,pin}=await room('status');
  assert.match(pin,/^[A-F0-9]{6}$/);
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
  await button('Лис',phone).click();
  await button('Ари',phone).click();
  await expect(phone.locator('main')).toContainText('Ждём');
  await click('Разрешить вход');
  await expect(phone.locator('.hero')).toBeVisible({timeout:8000});
  await shot('Телефон — кампания.png',phone);
  await shot('Комната — участники.png');
  await panel.locator('[data-section=travel]').click();
  await shot('Комната — действия.png');
  await panel.locator('[data-section=people]').click();
  const home=phone.locator('nav button');
  const go=async i=>{
    await home.click();
    await expect(home).toBeHidden();
    await phone.locator(`.tile[data-tab="${i}"]`).click();
  };
  await expect(home).toBeHidden();
  await expect(phone.locator('.tile svg')).toHaveCount(8);
  await shot('Телефон — главная.png',phone);
  const original=await phone.evaluate(()=>sessionStorage.room);
  await phone.locator('.tile[data-tab="1"]').click();
  await phone.goBack();
  await expect(phone.locator('.hero')).toBeVisible();
  await app.evaluate(()=>{globalThis.realNow=Date.now;Date.now=()=>globalThis.realNow()+3600000;});
  try{
    assert.equal((await post({type:'sync'},original)).status,200);
  }finally{await app.evaluate(()=>{Date.now=globalThis.realNow;});}
  await phone.reload();
  await expect(phone.locator('.hero')).toBeVisible();
  assert.equal(await phone.evaluate(()=>sessionStorage.room),original);
  console.log('PASS Back to hub and approved session after one hour');
  await phone.locator('.tile[data-tab="7"]').click();
  await expect(home).toBeVisible();
  await expect(phone.locator('nav button')).toHaveCount(1);
  await phone.locator('#lookup input[type=search]').fill('Fireball');
  await button('Искать в TTG Club',phone).click();
  await expect(phone.locator('.lookup-row').first()).toBeVisible({timeout:15000});
  await shot('Телефон — поиск.png',phone);
  await phone.locator('.lookup-row').first().click();
  await expect(phone.locator('#detail h2')).toBeVisible({timeout:15000});
  await shot('Телефон — справочник.png',phone);
  await button('← К результатам',phone).click();
  await go(4);
  const note=phone.locator('#journal textarea');
  await note.fill('PRIVATE_ЛИС');
  await button('Сохранить себе',phone).click();
  await expect(phone.locator('#entries')).toContainText('PRIVATE_ЛИС');
  await phone.reload();
  await expect(phone.locator('#journal')).toBeVisible();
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
  await go(3);
  const mobileList=phone.locator('main article');
  await expect(mobileList).toHaveCount(0);
  await find('[popovertarget=bar-more]').click();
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
  await click('На игре');
  await click('Путешествие');
  await click('Показать карту игрокам');
  assert.equal((await sync()).data.travel.background,null);
  await click('Открыть подложку игрокам');
  await click('Разрешить показ');
  await expect.poll(async()=>!!(await sync()).data.travel?.background).toBe(true);
  const publicPicture=(await sync()).data.travel.background;
  const scene=(await read()).settings.find(s=>s.id===state.context.setting).travelScenes.find(m=>m.id===id);
  scene.regions.push({id:'cave',title:'GM_CAVE',hidden:true,terrain:'forest',
    points:[{x:100,y:780},{x:590,y:780},{x:590,y:980},{x:100,y:980}]});
  await save({type:'pointcrawl-save',id,map:scene});
  await expect.poll(async()=>(await sync()).data.travel?.background!==publicPicture).toBe(true);
  await click('Игровая комната');
  await expect(player.locator('.pc-party-token')).toBeVisible();
  const view=await sync();
  assert.doesNotMatch(JSON.stringify(view),/GM_|notes|secret|routeId|portraitId|ttgLinkId/);
  const t=view.data.travel;
  assert.equal(t.options.length,1);
  assert.match(t.background?.slice(0,20)??'',/^data:image/);
  await go(5);
  await expect(phone.locator('[data-kind=route]')).toBeVisible({timeout:7000});
  await phone.locator('[data-kind=route]').click();
  await expect.poll(()=>phone.locator('.map img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(50);
  await phone.getByLabel('Увеличить карту').click();
  await expect(phone.locator('.map-tools')).toContainText('125%');
  await phone.getByLabel('Показать карту целиком').click();
  await expect(phone.locator('.map-tools')).toContainText('100%');
  await shot('Телефон — путешествие.png',phone);
  const cdp=await phone.context().newCDPSession(phone);
  const box=await phone.locator('.map-viewport').boundingBox();
  const touch=(type,offsets)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:offsets.map((dx,id)=>({id,x:box.x+box.width/2+dx,y:box.y+box.height/2}))});
  await touch('touchStart',[-40,40]);
  await touch('touchMove',[-80,80]);
  await touch('touchEnd',[]);
  await expect(phone.locator('.map-tools')).toContainText('200%');
  await shot('Телефон — приближение.png',phone);
  await phone.getByLabel('Показать карту целиком').click();
  await cdp.detach();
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
  const free=(await (await post({type:'join',pin})).json()).accounts;
  assert.deepEqual(free.map(row=>row.name),['Луна']);
  const available=(await (await post({type:'join',pin,account:free[0].id})).json()).heroes;
  assert.deepEqual(available.map(row=>row.name),['Эйра']);
  const second=available[0];
  const {session:secondToken}=await (await post({type:'join',pin,account:free[0].id,hero:second.id})).json();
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
  await click('Закрыть пульт');
  const party=(await read()).profiles[campaign].party;
  const portraitId=await page.evaluate(async()=> (await window.workshop.combatPortrait({type:'pick'})).id);
  await save({type:'save-encounter',id:null,fields:{name:'Брод',levels:[5,5],groups:[
    {side:'player',portraitId,memberId:party[0].id,alert:true,advantage:'advantage',quantity:1,block:{name:'Ари',armor:15,hp:30,initiativeMod:3}},
    {side:'player',memberId:party[1].id,initiative:25,quantity:1,block:{name:'Эйра',armor:15,hp:30}},
    {side:'enemy',portraitId,quantity:1,block:{name:'Страж',armor:13,hp:15}},
    {side:'enemy',quantity:1,hidden:true,block:{name:'GM_HIDDEN',armor:11,hp:12}}]}});
  await page.reload();await click('На игре');await click('Бой');
  await click('Заготовки и бои');
  await button('Начать бой',find('#encounter-dialog')).click();
  await go(6);
  assert.equal((await sync()).initiative,null);
  await click('Разрешить броски с телефонов');
  const revoked=(await sync()).initiative.ticket;
  await click('Остановить броски с телефонов');
  assert.equal((await post({type:'roll',ticket:revoked},token)).status,400);
  await click('Разрешить броски с телефонов');
  const ticket=(await sync()).initiative.ticket;
  await expect.poll(()=>phone.evaluate(()=>user?.initiative?.ticket)).toBe(ticket);
  assert.equal((await post({type:'roll',ticket},secondToken)).status,400);
  await button('Бросить инициативу',phone).click();
  await expect(phone.locator('main')).toContainText('Применён');
  const roll=(await sync()).initiative.roll;
  assert.equal(roll.dice.length,2);
  assert.equal(roll.total,Math.max(...roll.dice)+3);
  assert.equal((await post({type:'roll',ticket},token)).status,400);
  await expect(find('[data-init-row="0"]')).toContainText('Бросок игрока');
  await expect(find('[data-init-row="0"].phone-roll img')).toBeVisible();
  await expect(find('[data-init-row="2"] img')).toBeVisible();
  await click('Остановить броски с телефонов');
  await click('Разрешить броски с телефонов');
  const once=(await sync()).initiative;
  assert.equal((await post({type:'roll',ticket:once.ticket},token)).status,400);
  await click('Бросить всем');
  await expect(find('[data-init-row="0"] [data-init-total]')).toHaveValue(String(roll.total));
  await shot('Телефон — инициатива.png',phone);
  await click('Остановить броски с телефонов');
  const secondWindow=app.waitForEvent('window',{timeout:6000});
  await app.evaluate(({BrowserWindow},url)=>{
    globalThis.allyPhone=new BrowserWindow({show:false,width:360,height:740,webPreferences:{
      partition:'temp-room-ally',sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    return allyPhone.loadURL(url);
  },ip);
  const allyPhone=await secondWindow;
  await allyPhone.evaluate(token=>sessionStorage.room=token,secondToken);
  await allyPhone.reload();
  await allyPhone.locator('.tile[data-tab="6"]').click();
  const offer=phone.locator('[data-exchange-request]');
  const total=id=>find(`[data-init-row="${id}"] [data-init-total]`);
  assert.equal((await post({type:'exchange-request',target:firstUser.id},secondToken)).status,400);
  await offer.click();
  const reject=button('Отклонить',allyPhone);
  await expect(reject).toBeVisible();
  const pending=(await sync()).exchange.pending.id;
  assert.equal((await post({type:'exchange-accept',request:pending},token)).status,400);
  await expect(total(0)).toHaveValue(String(roll.total));
  await reject.click();
  await expect(phone.locator('.initiative-exchange')).toContainText('Союзник отклонил запрос');
  await expect(total(0)).toHaveValue(String(roll.total));
  await offer.click();
  await expect(button('Подтвердить обмен',allyPhone)).toBeVisible();
  await shot('Телефон — запрос обмена.png',allyPhone);
  const accepted=(await sync()).exchange.pending.id;
  await button('Подтвердить обмен',allyPhone).click();
  await expect(total(0)).toHaveValue('25');
  await expect(total(1)).toHaveValue(String(roll.total));
  assert.equal((await post({type:'exchange-accept',request:accepted},secondToken)).status,400);
  await shot('Подготовка — обмен инициативой.png');
  await button('Начать бой',find('#entry-dialog')).click();
  await expect(phone.locator('.fighter')).toHaveCount(3);
  assert.equal((await sync()).exchange,null);
  await allyPhone.close();
  const started=await sync();
  assert.equal(started.initiative,null);
  assert.doesNotMatch(JSON.stringify(started),/GM_|memberId|portraitId|block"|alwaysReady/);
  assert.equal(started.battle.fighters.find(f=>f.name==='Ари').initiative,25);
  assert.equal(started.battle.fighters.find(f=>f.name==='Эйра').initiative,roll.total);
  assert.equal((await post({type:'roll',ticket},token)).status,400);
  const guard=(await read()).profiles[campaign].battle.order.find(f=>f.name==='Страж');
  await save({type:'battle-display-options',fields:{enemyNames:false,playerHp:true}});
  await save({type:'hp',id:guard.id,delta:-9});
  await save({type:'add-fighter-effect',id:guard.id,label:'Распластанный',standard:true,visible:true,rounds:2});
  const wounded=phone.locator('.fighter.wounded');
  await expect(wounded).toContainText('Противник');
  await expect(wounded.locator('.condition')).toHaveText('Распластанный · 2 раунда');
  await expect.poll(()=>wounded.locator('img').evaluateAll(images=>images.filter(img=>img.naturalWidth>0).length)).toBe(2);
  await expect(phone.locator('.fighter>img')).toHaveCount(2);
  assert.doesNotMatch(JSON.stringify((await sync()).battle),/Страж|GM_HIDDEN|конец хода/);
  await shot('Телефон — бой.png',phone);
  await click('Следующий ход');
  await expect.poll(async()=>(await sync()).battle.current).not.toBe(started.battle.current);
  await find('[data-battle-display]').first().click();
  await expect.poll(async()=>(await sync()).battle).toBeNull();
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
  const account=(await (await post({type:'join',pin:fresh})).json()).accounts[0].id;
  const hero=(await (await post({type:'join',pin:fresh,account})).json()).heroes[1];
  const again=await (await post({type:'join',pin:fresh,hero:hero.id,account})).json();
  const pending=(await room('status')).users[0];
  await room('approve',{id:pending.id,hero:pending.hero});
  const restored=await (await post({type:'sync'},again.session)).json();
  assert.deepEqual(restored.entries,first.entries);
  assert.equal(restored.me,'Эйра');
  assert.equal(restored.privateEntries[0].body,'PRIVATE_ЛИС');
  await room('stop');
  }
  assert.deepEqual(pageErrors,[]);
  console.log('Room: QR, mobile 390x844, join + approval, public projection, map, reject, lock, duplicate/stale, group hour, pending route, revoke, campaign stop OK');
})().catch(async error=>{
  console.error(error);
  if(page)console.error(await page.locator('#room-panel [role=alert]').textContent().catch(()=>''),pageErrors);
  process.exitCode=1;
}).finally(async()=>{if(app)await app.close();});
