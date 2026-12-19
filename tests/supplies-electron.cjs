const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {_electron,expect}=require(process.env.WORKSHOP_PLAYWRIGHT_TEST||'@playwright/test');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'supply-'));
const errors=[];
let app,gm;
async function open(project=root){
 app=await _electron.launch({executablePath:path.join(project,'.runtime','electron.exe'),args:[project,'--workshop-data='+dir,'--force-device-scale-factor=1']});
 gm=await app.firstWindow(); gm.setDefaultTimeout(4500);gm.on('pageerror',err=>errors.push(err.message));
 await gm.setViewportSize({width:1366,height:768});
 await expect(gm.locator('[data-go="prep"]').first()).toBeVisible();
}
const click=sel=>gm.locator(sel).first().click();
const action=cmd=>click('[data-supply="'+cmd+'"]');
const submit=async()=>{await click('#entry-form button[type=submit]');await expect(gm.locator('#entry-dialog')).not.toBeVisible()};
async function act(type,changes){
 await gm.evaluate(async ([type,changes])=>{
   const {state}=await window.workshop.load();
   await window.workshop.act({type,campaignId:state.context.campaign,...changes});
 },[type,changes]);
}
const profile=()=>gm.evaluate(async()=>{const {state}=await window.workshop.load();return state.profiles[state.context.campaign]});
(async()=>{
 if(process.env.WORKSHOP_PREVIOUS){await open(process.env.WORKSHOP_PREVIOUS);await app.close()}
 await open();
 await act('game-time',{command:'set',date:'2024-02-28',time:'23:55'});
 await click('[data-go="play"]');
 const ready=app.waitForEvent('window',{timeout:6000});await click('#player-display-open, [data-player-open], button:text-is("Экран игроков")');
 const player=await ready;player.on('pageerror',err=>errors.push(err.message));
 await click('[data-go="party"]');await action('open');
 await action('horse');
 let summary=gm.locator('[data-sup-preview]'), form=gm.locator('#entry-form');
 const field=name=>form.locator('[name="'+name+'"]').first();
 const tab=name=>click('[data-sup-tab="'+name+'"]');
 const shot=async name=>{await gm.waitForTimeout(300);return gm.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'})};
 await expect(summary).toContainText('10 фнт.');
 await expect(summary).toContainText('Норма 4');
 await expect(summary).toContainText('4 гал.');
 await submit();
 await action('start');await expect(gm.locator('[data-supply=start]')).toHaveCount(0);
 await action('add');await gm.locator('#entry-form [name=amount]').fill('8');await submit();
 const horse=(await profile()).supplies.extras[0].id;
 for(const good of ['water','feed']) await act('supply',{command:'add',id:horse,fields:{good,amount:20}});
 const clock=gm.locator('[data-clock-input]');
 await clock.fill('25:00');await clock.press('Enter');
 await expect(player.locator('#public-game-time')).toHaveText('23:55');
 await clock.press('Escape');
 await expect(clock).toHaveValue('23:55');
 await clock.fill('22:40');await clock.press('Enter');
 await expect(player.locator('#public-game-time')).toHaveText('22:40');
 await clock.fill('23:55');await click('.game-quick-time button');
 await expect(player.locator('#public-game-time')).toHaveText('23:55');
 for(const [label,time] of [['+1 мин','23:56'],['+10 мин','00:06'],['+1 ч','01:06'],['−1 ч','00:06'],['−10 мин','23:56'],['−1 мин','23:55'],['+10 мин','00:05']]){
   await gm.getByRole('button',{name:label,exact:true}).click();
   await expect(clock).toHaveValue(time);
   await expect(player.locator('#public-game-time')).toHaveText(time);
 }
 await action('publish');await submit();
 await expect(gm.locator('[data-sup-due]')).toBeVisible();
 await action('settle');await submit();
 await expect(gm.locator('[data-sup-due]')).toHaveCount(0);
 await expect(player.locator('#player-supplies')).toContainText('10 фнт.');
 await expect(player.locator('#player-supplies')).not.toContainText('Верховая');
 await player.setViewportSize({width:1366,height:768});
 await gm.screenshot({path:path.join(dir,'gm.png')});await player.screenshot({path:path.join(dir,'player.png')});
 assert.equal((await profile()).supplies.stock[horse].water,16);
 await app.close();
 if(process.env.WORKSHOP_PREVIOUS){await open(process.env.WORKSHOP_PREVIOUS);await act('game-time',{command:'advance',seconds:600});await app.close()}
 await open();
 assert.equal((await profile()).supplies.stock[horse].feed,10);
 await click('[data-go="prep"]');await click('[data-section="party"]');await action('open');
 await expect(gm.locator('.supplies')).toContainText('Верховая лошадь');
 await action('back');
 const file=path.join(dir,'hero.json');
 fs.writeFileSync(file,JSON.stringify({name:'Руна',id:crypto.randomUUID(),level:3,size:'Средний',abilities:{strength:16},
  currency:{gold:50,silver:0,platinum:0,copper:0,electrum:0},carryingCapacity:{size:'Большой'},
  inventory:[{id:'one',weight:2,quantity:3,name:'Рационы'}]}));
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file);
 await click('[data-party-action="import-json"]');await submit();await action('open');
 summary=gm.locator('[data-sup-preview]');form=gm.locator('#entry-form');
 const hero=gm.locator('.sup-row').filter({hasText:'Руна'});
 await hero.locator('[data-supply=edit]').click();
 await expect(summary).toContainText('7 / 480');
 await expect(summary).toContainText('Норма 1');
 await shot('needs');
 await field('dietSize').selectOption('3');
 await expect(summary).toContainText('Норма 4');
 await expect(summary).toContainText('4 гал.');
 await field('ration').fill('6');
 await form.locator('[data-sup-guide]').click();
 await expect(gm.locator('.supply-guide')).toContainText('Резерв');
 await shot('guide');
 await gm.keyboard.press('Escape');
 await expect(field('ration')).toHaveValue('6');
 await tab('load');
 await field('capacity').fill('5');
 await expect(summary).toContainText('Перегруз на 2');
 await field('capacity').clear();
 await expect(summary).toContainText('7 / 480');
 await field('mode').selectOption('reserved');
 await field('reserve').fill('4');
 await expect(summary).toContainText('0 / 4');
 await tab('water');await field('skins').fill('3');
 await expect(gm.locator('[data-water-hint]')).toContainText('1.5 гал.');
 await form.locator('[data-close]').click();
 await expect(hero).toContainText('7 / 480');
 await action('pack');await click('[data-adopt]');await submit();
 await expect(gm.locator('.sup-row').filter({hasText:'Руна'})).toContainText('7 / 480');
 await expect(gm.locator('.sup-row').filter({hasText:'Руна'})).toContainText('Еда 6');
 await hero.locator('[data-supply=edit]').click();
 await tab('load');
 await expect(field('base')).toBeDisabled();
 await expect(summary).toContainText('7 / 480');
 await expect(gm.locator('[data-load-hint]')).toContainText('исключено 6');
 await shot('load');
 await submit();
 await expect(hero).toContainText('7 / 480');
 await action('store');await field('name').fill('Лагерь');await field('capacity').fill('120');await submit();
 await expect(gm.locator('.supplies')).toContainText('0 / 120');
 assert.deepEqual(errors,[]);console.log('PASS',dir);
})().catch(async err=>{console.error(errors,err.message.slice(0,800),dir);if(gm&&!gm.isClosed())console.error((await gm.locator('body').innerText()).slice(-450));process.exitCode=1}).finally(async()=>{await app?.close()});

