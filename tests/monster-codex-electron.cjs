const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron,expect}=require(process.env.WORKSHOP_PLAYWRIGHT_TEST||'@playwright/test');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-hb-'));
let app;
(async()=>{
 const {generateMonster}=await import('../src/features/bestiary/codex.mjs');
 const draft=await generateMonster({cr:'3',description:'Страж'},null,async()=>({
   name:'Страж перевала',type:'Конструкт',size:'Большой',speeds:'30 фт.',armor:15,initiativeMod:2,
   hitDiceCount:8,abilities:{str:16,dex:14,con:14,int:9,wis:11,cha:6},actions:'Кулак. +5 к попаданию, 2к8 + 3 дробящего урона.',
   tactics:'Охраняет мост.',balance:'Медленный защитник с короткой дальностью.'}));
 const exe=process.env.WORKSHOP_PORTABLE;
 app=await _electron.launch({executablePath:exe?path.join(exe,'DnD Workshop.exe'):path.join(root,'.runtime','electron.exe'),
 args:[...(exe?[]:[root]),'--workshop-data='+dir]});
 const page=await app.firstWindow();page.setDefaultTimeout(5000);
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.setViewportSize({width:1366,height:768});
 await app.evaluate(({ipcMain},draft)=>{
   globalThis.artCalls=[];
   ipcMain.removeHandler('workshop:generator');
   ipcMain.handle('workshop:generator',(_,a)=>{if(a.op==='monster')return draft;});
   ipcMain.removeHandler('workshop:card-art');
   ipcMain.handle('workshop:card-art',(_,a)=>{
     if(a.type==='card-generate'){globalThis.artCalls.push(a.description);
       if(globalThis.artCalls.length===1)throw Error('Тестовый отказ');
       return {token:'test',url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0yQAAAAASUVORK5CYII='};}
   });
 },draft);
 const loc=s=>page.locator(s);
 const click=s=>loc(s).click();
 const shot=async n=>{if(process.env.GEN_SHOTS)await page.screenshot({path:path.join(process.env.GEN_SHOTS,n+'.png')});};
 await click('#bestiary-open');
 for(const art of [false,true]){
   await click('[data-monster-codex]');
   await loc('#monster-brief [name=description]').fill('Статуя из зелёной бронзы с янтарными глазами');
   await loc('#monster-brief [name=role]').fill('Защитник прохода');
   await loc('#monster-brief [name=attacks]').fill('Отбрасывает врагов от моста');
   await loc('#monster-brief [name=spells]').fill('Без магии');
   if(art){await loc('#monster-brief [name=art]').check();await shot('brief');}
   await click('button[form=monster-brief]');
   if(art){
     await expect(loc('.card-art-dialog [role=status]')).toContainText('Тестовый отказ');
     assert.match((await app.evaluate(()=>globalThis.artCalls))[0],/янтарными/);
     await click('.card-art-dialog [type=submit]');
     await expect(loc('.card-art-dialog [type=submit]')).toHaveText('Использовать арт');
     await click('.card-art-dialog [aria-label=Закрыть]');
   }else assert.deepEqual(await app.evaluate(()=>globalThis.artCalls),[]);
   await expect(loc('#entry-form [name=hp]')).toHaveValue('60');
   await expect(loc('#entry-form .monster-review')).toContainText('ПО 3');
   if(!art)await click('#entry-form [data-close]');
 }
 await shot('draft');
 await loc('#entry-form [name=name]').fill('Бронзовый привратник');
 await click('#entry-form [type=submit]');
 await expect(loc('#entry-dialog')).not.toBeVisible();
 await expect(loc('#bestiary-title')).toContainText('Бронзовый привратник');
 const saved=await page.evaluate(async()=>{const {state:s}=await window.workshop.load();return s.settings.find(t=>t.id===s.context.setting).bestiary;});
 assert.equal(saved.filter(b=>b.name==='Бронзовый привратник').length,1);
 assert.ok(!saved.some(b=>b.name==='Страж перевала'));
 assert.deepEqual(errors,[]);console.log('PASS draft, opt-in art, failure recovery, save');
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(async()=>{await app?.close()});
