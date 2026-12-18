const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {_electron,expect}=require(process.env.WORKSHOP_PLAYWRIGHT_TEST||'@playwright/test');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-mobile-'));
let app,gm,phone;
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
  const links=await call('profile',{type:'save-link',name:'Руна',url:'https://new.ttg.club/tools/character-sheet/shared/sampleOnlySecret'});
  await act({type:'save-party-member',id:null,fields:{name:'Руна',level:4,characterClass:'Бард',notes:'GM_SECRET',ttgLinkId:links.at(-1).id}});
  await act({type:'save-party-member',id:null,fields:{name:'Финн',level:2,notes:'GM_OTHER'}});
  const [one,two]=(await profile()).party;
  const add=(id,good,amount)=>act({type:'supply',command:'add',id,fields:{good,amount}});
  await add(one.id,'water',2);await add(one.id,'food',5);await add(two.id,'gold',127);
  await gm.reload();await gm.locator('[data-go=play]').first().click();await gm.locator('[data-go=party]').first().click();
  await gm.locator('[data-supply=open]').click();
  await room('add-account',{name:'Первый'});await room('add-account',{name:'Второй'});
  const {ip,pin,accounts}=await room('start',{address:'127.0.0.1',port:8888});
  const post=async(body,token='')=>{
    const res=await fetch(ip+'/api',{method:'POST',headers:{Origin:ip,Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    return res.json();
  };
  const joined=await post({type:'join',pin,account:accounts[1].id});
  const {session}=await post({type:'join',pin,account:accounts[1].id,hero:joined.heroes.find(r=>r.name==='Финн').id});
  assert.equal((await post({type:'my-sheet'},session)).approved,false);
  const approve=async hero=>{const u=(await room('status')).users.find(x=>x.hero===hero);await room('approve',{id:u.id,hero});};
  await approve(two.id);
  const other=await post({type:'my-sheet',hero:one.id},session);
  assert.equal(other.sheet.name,'Финн');assert.equal(other.sheet.linked,false);
  assert.ok((await post({type:'sheet-preview',hero:one.id},session)).error);
  const opened=app.waitForEvent('window',{timeout:6000});
  await app.evaluate(({BrowserWindow},url)=>{
    globalThis.mobile=new BrowserWindow({show:false,width:390,height:844,webPreferences:{partition:'temp-room',sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    return mobile.loadURL(url);
  },ip+'/#'+pin);
  phone=await opened;phone.on('pageerror',e=>errors.push(e.message));phone.setDefaultTimeout(7000);
  await phone.setViewportSize({width:390,height:844});
  const click=name=>phone.getByRole('button',{name,exact:true}).click();
  await click('Первый');await click('Руна');await expect(phone.locator('main')).toContainText('Ждём');
  await approve(one.id);
  await phone.locator('[data-tab="8"]').click();
  await expect(phone.locator('#personal')).toContainText('21 /');
  assert.ok(!(await phone.locator('body').innerText()).includes('127 зм'));
  await act({type:'supply',command:'publish'});
  await expect(phone.locator('#personal')).toContainText('127 зм');
  const data={id:crypto.randomUUID(),name:'Руна',data:{name:'Руна',level:5,health:{max:38},armorClass:{base:14,custom:true,bonuses:[],abilities:[]},skills:[{name:'Внимательность',ability:'wisdom',proficiency:'proficient',bonuses:[]}],size:'Средний',abilities:{strength:16,wisdom:14,dexterity:12},
    carryingCapacity:{size:'Большой'},currency:{copper:0,silver:0,electrum:0,gold:50,platinum:0},
    inventory:[{id:'secretId',name:'Рационы',quantity:3,weight:2},{id:'r',name:'Ключ от башни',quantity:1,weight:1}]}};
  await app.evaluate((_,payload)=>{
    globalThis.fetch=async(url,options)=>{
      if(String(url)!=='https://api.ttg.club/api/v2/tools/character-sheet/shared/sampleOnlySecret'||options.credentials!=='omit')throw Error('Invalid fixture request');
      return Response.json(payload);
    };
  },data);
  await click('Обновить из TTG');await expect(phone.locator('#personal-update')).toContainText('Ключ от башни');
  await phone.screenshot({path:path.join(dir,'diff.png'),fullPage:true});
  await click('Отмена');await expect(phone.locator('[data-sheet=preview]')).toBeVisible();assert.equal((await profile()).party[0].level,4);
  await new Promise(resolve=>setTimeout(resolve,3600));
  await click('Обновить из TTG');await click('Применить');
  await expect(phone.locator('#personal')).toContainText('29 / 480');
  await expect(gm.locator('.supplies')).toContainText('29 / 480');
  const p=await profile();assert.equal(p.party[0].notes,'GM_SECRET');assert.equal(p.party[0].level,5);assert.equal(p.party[1].level,2);
  assert.equal(p.party.length,2);assert.equal(p.supplies.stock[one.id].food,5);
  const publicView=JSON.stringify(await post({type:'sync'},session));
  assert.doesNotMatch(publicView,/GM_SECRET|secretId|Ключ от башни|sampleOnlySecret/);
  const privateView=await phone.evaluate(async()=>JSON.stringify(await (await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:sessionStorage.room},body:'{"type":"my-sheet"}'})).json()));
  assert.doesNotMatch(privateView,/secretId|GM_SECRET|GM_OTHER|sampleOnlySecret/);
  await phone.screenshot({path:path.join(dir,'personal.png'),fullPage:true});
  await phone.locator('#sheet-pack summary').click();await phone.locator('#personal-query').fill('ключ');
  await expect(phone.locator('#personal-items')).toContainText('Ключ');
  await expect(phone.locator('#personal-items')).not.toContainText('Рационы');
  await phone.setViewportSize({width:320,height:680});assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await act({type:'supply',command:'publish'});await expect(phone.locator('#personal')).not.toContainText('127 зм');
  await room('stop');await app.close();await open();
  assert.equal((await profile()).party[0].level,5);assert.deepEqual(errors,[]);console.log('PASS',dir);
})().catch(async err=>{console.error(errors,err.message.slice(0,600),dir);if(phone&&!phone.isClosed())console.error((await phone.locator('body').innerText()).slice(0,380));process.exitCode=1}).finally(async()=>{await app?.close()});
