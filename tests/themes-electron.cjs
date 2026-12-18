// Run on a machine with the five local collections. No personal profile is opened.
const { _electron, expect } = require(process.env.WORKSHOP_PLAYWRIGHT_TEST || '@playwright/test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(__dirname,'..');
const data=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-themes-'));
let app;
async function open() {
  app=await _electron.launch({executablePath:path.join(root,'.runtime','electron.exe'),args:[root,'--workshop-data='+data]});
  const page=await app.firstWindow();
  page.setDefaultTimeout(9000);
  await page.setViewportSize({width:1366,height:768});
  await expect(page.locator('.portal img[data-local=true]')).toHaveCount(2);
  await page.locator('.portal img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
  return page;
}
async function shot(page,name) {
  if(process.env.WORKSHOP_SHOTS) {
    fs.mkdirSync(process.env.WORKSHOP_SHOTS,{recursive:true});
    await page.screenshot({path:path.join(process.env.WORKSHOP_SHOTS,name+'.png'),animations:'disabled'});
  }
}
async function settings(page) {
  await page.locator('#settings-open').click();
  await page.locator('#background-settings-open').click();
}
(async()=>{
  let page=await open();
  await shot(page,'Главная');
  await settings(page);
  await expect(page.locator('.art-targets')).toContainText('Щит веры');
  await expect(page.locator('.art-targets')).toContainText('Корона Безумия');
  await expect(page.locator('#art-options [data-group]')).toHaveCount(5);
  for(let i=0;i<5;i++){
    await page.locator('#art-options [data-group="'+i+'"]').click();
    const images=page.locator('.art-grid img');
    await expect(images).toHaveCount(12,{timeout:15000});
    await images.evaluateAll(rows=>Promise.all(rows.map(img=>img.decode())));
    if(i===2) await shot(page,'Галерея');
  }
  await page.locator('[data-op="apply:4:2"]').click();
  await expect(page.locator('[data-target=play]')).toContainText('Луч холода · № 3');
  await page.locator('#art-options [data-target=workshop]').click();
  await page.locator('[data-op="apply:1:0"]').click();
  await expect(page.locator('[data-target=workshop]')).toContainText('Корона Безумия · № 1');
  await app.close();
  page=await open();
  await settings(page);
  await expect(page.locator('[data-target=play]')).toContainText('Луч холода · № 3');
  await expect(page.locator('[data-target=workshop]')).toContainText('Корона Безумия · № 1');
  await page.locator('[data-slot=play][data-op=fallback]').click();
  await expect(page.locator('.portal.warm img')).toHaveAttribute('data-local','false');
  await expect(page.locator('.portal.cool img')).toHaveAttribute('data-local','true');
  console.log('60 thumbnails, separate selection, restart, fallback OK');
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>app?.close());
