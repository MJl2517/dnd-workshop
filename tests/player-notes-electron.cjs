const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {_electron,expect}=require(process.env.WORKSHOP_PLAYWRIGHT_TEST||'@playwright/test');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-mobile-'));
let app,gm;
const errors=[];
const profile=()=>gm.evaluate(async()=>{const {state}=await window.workshop.load();return state.profiles[state.context.campaign]});
const call=(method,action)=>gm.evaluate(async([method,action])=>{
  const {state:{context:{campaign}}}=await window.workshop.load();
  return window.workshop[method]({campaign,campaignId:campaign,...action});
},[method,action]);
const act=a=>call('act',a),room=(type,fields)=>call('room',{type,...fields});
async function open(){
  app=await _electron.launch({executablePath:path.join(root,'.runtime','electron.exe'),args:[root,'--workshop-data='+dir,'--force-device-scale-factor=1']});
  gm=await app.firstWindow();gm.setDefaultTimeout(6000);
  gm.on('pageerror',err=>errors.push(err.message));
  await expect(gm.getByRole('heading',{name:'Стол мастера'})).toBeVisible();
}
(async()=>{
  await open();
  await act({type:'save-party-member',id:null,fields:{name:'Руна',level:4,characterClass:'Бард',notes:'GM_SECRET'}});
  await act({type:'save-party-member',id:null,fields:{name:'Финн',level:2,notes:'GM_OTHER'}});
  const [one,two]=(await profile()).party;
  await room('add-account',{name:'Первый'});await room('add-account',{name:'Второй'});
  const {ip,pin,accounts}=await room('start',{address:'127.0.0.1',port:8888});
  const post=async(body,token='')=>{
    const res=await fetch(ip+'/api',{method:'POST',headers:{Origin:ip,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    return res.ok?res.json():{denied:res.status};
  };

  async function connect(account,hero,code=pin){
    const join={type:'join',pin:code,account:account.id};
    const {heroes}=await post(join);
    const {session}=await post({...join,hero:heroes.find(h=>h.name===hero.name).id});
    const user=(await room('status')).users.find(x=>x.hero===hero.id);
    await room('approve',{id:user.id,hero:hero.id});
    return session;
  }
  const a=await connect(accounts[0],one),b=await connect(accounts[1],two);
  const sync=token=>post({type:'sync'},token);
  const {journalKey}=await sync(a);
  const write={type:'write',journalKey,personal:true};
  await post({...write,body:'Ключ <b>здесь</b>'},a);
  await post({...write,personal:false,body:'Мост'},a);
  assert.equal((await sync(b)).privateEntries.length,0);
  assert.equal((await sync(b)).entries.length,1);
  assert.ok((await post({type:'notes-list'},b)).denied);
  await assert.rejects(room('notes-list',{campaign:'other'}));
  await gm.reload();await gm.locator('[data-go=play]').first().click();
  const panel=gm.locator('#player-notes');
  const click=name=>panel.getByRole('button',{name,exact:true}).click();
  await gm.locator('[data-player-notes]:visible').first().click();
  await expect(panel.locator('article')).toHaveCount(2);
  await panel.locator('input').fill('ключ');
  await expect(panel.locator('article')).toHaveCount(1);
  await expect(panel.locator('article b')).toHaveCount(0);
  await click('Изменить');
  const note=(await sync(a)).privateEntries[0];
  await post({...write,id:note.id,previous:note.body,body:'Правка игрока'},a);
  await panel.locator('textarea').fill('Черновик');
  await click('Сохранить');
  await expect(panel.locator('[role=alert]')).toContainText('изменена');
  await expect(panel.locator('textarea')).toHaveValue('Черновик');
  await click('Отмена');await panel.locator('input').fill('');
  await click('Личные');await expect(panel.locator('article')).toContainText('Правка игрока');
  await click('Изменить');await panel.locator('textarea').fill('Личная правка');await click('Сохранить');
  await expect(panel.locator('article')).toContainText('Личная правка');
  assert.equal((await sync(a)).privateEntries[0].body,'Личная правка');
  assert.equal((await sync(b)).privateEntries.length,0);
  await click('Общие');await click('Изменить');await panel.locator('textarea').fill('Общая правка');await click('Сохранить');
  await expect(panel.locator('article')).toContainText('Общая правка');
  assert.equal((await sync(b)).entries[0].body,'Общая правка');
  await click('Удалить…');await click('Отмена');await click('Удалить…');
  await panel.locator('.hold').focus();await gm.keyboard.down('Space');
  await expect(panel.locator('.hold')).toHaveCount(0);await gm.keyboard.up('Space');
  assert.equal((await sync(a)).entries.length,0);
  await post({...write,personal:false,body:'Общий маршрут'},a);
  await room('stop');
  await room('disable-account',{id:accounts[0].id});
  await room('remove-account',{id:accounts[0].id});
  await room('add-account',{name:accounts[0].name});
  await app.close();await open();
  await gm.locator('[data-go=prep]').first().click();
  await gm.locator('[data-player-notes]:visible').first().click();
  const offline=gm.locator('#player-notes');
  await offline.getByRole('button',{name:'Без привязки'}).click();
  await expect(offline.locator('article')).toHaveCount(2);
  await expect(offline).toContainText('Личная правка');
  await offline.locator('article').filter({hasText:'Личная правка'}).locator('[data-edit]').click();
  await offline.locator('textarea').fill('Архив');
  await offline.getByRole('button',{name:'Сохранить'}).click();
  await expect(offline).toContainText('Архив');
  const reopened=await room('start',{address:'127.0.0.1',port:8888});
  const replacement=reopened.accounts.find(x=>x.name===accounts[0].name);
  assert.notEqual(replacement.id,accounts[0].id);
  const c=await connect(replacement,one,reopened.pin);
  const data=await sync(c);
  assert.equal(data.privateEntries.length,0);
  assert.equal(data.entries[0].mine,false);
  assert.equal(data.entries[0].body,'Общий маршрут');
  for(const row of await room('notes-list')){
    assert.ok(row.detached);
    await room('notes-delete',{...row,previous:row.body});
  }
  assert.equal((await room('notes-list')).length,0);
  await room('stop');
  assert.deepEqual(errors,[]);
  console.log('PASS player notes: two sessions, GM UI, conflict, private/shared sync, hold, offline restart, detached notes, name reuse');
})().catch(err=>{console.error(err,errors);process.exitCode=1;}).finally(async()=>{await app?.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:4});});
