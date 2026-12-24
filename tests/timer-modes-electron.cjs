const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron,expect}=require(process.env.WORKSHOP_PLAYWRIGHT_TEST||'@playwright/test');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'timer-modes-'));
(async()=>{
  const app=await _electron.launch({executablePath:path.join(root,'.runtime','electron.exe'),args:[root,'--workshop-data='+dir]});
  try {
    const page=await app.firstWindow();
    page.setDefaultTimeout(5000);
    await page.setViewportSize({width:1366,height:768});
    const go=async mode=>{
      const button=page.locator('#modes [data-go='+mode+']');
      await button.click();
      await expect(button).toHaveAttribute('aria-current','page');
    };
    const toggle=page.locator('#timer-toggle'),label=page.locator('#timer-label');
    const timing=()=>page.evaluate(async()=>(await window.workshop.load()).timing);
    await go('play');
    for(const [mode,other,title] of [['play','prep','Таймер игры'],['prep','play','Таймер подготовки']]){
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed','true');
      const id=(await timing()).running.campaignId;
      const before=(await timing()).totals[id][other];
      await go(other);
      await expect(label).toHaveText(title);
      await expect(toggle).toHaveAttribute('aria-pressed','true');
      const clock=page.locator('#timer-clock');
      await expect(clock).not.toHaveText(await clock.innerText());
      await go(mode);
      assert.equal((await timing()).running.mode,mode);
      await go(other);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed','false');
      const result=await timing();
      assert.equal(result.running,null);
      assert.ok(result.totals[id][mode]>=1000);
      assert.equal(result.totals[id][other],before);
      console.log(mode,result.totals[id]);
    }
  }finally{await app.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
