const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {_electron,expect}=require(process.env.WORKSHOP_PLAYWRIGHT_TEST||'@playwright/test');
const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'workshop-card-art-'));
const bin=path.join(data,'OpenAI/Codex/bin');
fs.mkdirSync(bin,{recursive:true});
fs.copyFileSync(process.env.WORKSHOP_ART_FIXTURE || path.join(root,'src/renderer/assets/play.png'),path.join(data,'fixture.png'));
// Test executable in the isolated profile. No actual generation or account needed.
fs.writeFileSync(path.join(data,'cli.cs'),String.raw`
using System;
using System.IO;
class Fixture {
 static void Main(string[] args) {
  string dir=Environment.GetEnvironmentVariable("LOCALAPPDATA");
  if(Array.IndexOf(args,"login")>=0){
    if(File.Exists(Path.Combine(dir,"logout"))) {Console.Error.WriteLine("Not logged in");return;}
    Console.Error.WriteLine("Logged in using ChatGPT");return;
  }
  if(Array.IndexOf(args,"sandbox")>=0)return;
  Console.InputEncoding=System.Text.Encoding.UTF8;
  var prompt=Console.In.ReadToEnd();
  File.WriteAllText(Path.Combine(dir,"prompt.txt"),prompt);
  if(prompt.Contains("WAIT_TEST"))System.Threading.Thread.Sleep(12000);
  string id=Guid.NewGuid().ToString();
  string generated=Path.Combine(dir,"generated_images",id);
  Directory.CreateDirectory(generated);
  File.Copy(Path.Combine(dir,"fixture.png"),Path.Combine(generated,"ig_demo.png"));
  Console.WriteLine("{\"type\":\"thread.started\",\"thread_id\":\""+id+"\"}");
  File.WriteAllText("reply.json","{\"status\":\"created\"}");
  Console.WriteLine("{\"type\":\"turn.completed\"}");
 }
}`);
execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
 ['/nologo','/out:'+path.join(bin,'codex.exe'),path.join(data,'cli.cs')]);
let app;
async function open(){
 app=await _electron.launch({executablePath:path.join(root,'.runtime/electron.exe'),args:[root,'--workshop-data='+data,'--force-device-scale-factor=1'],env:{...process.env,LOCALAPPDATA:data,CODEX_HOME:data}});
 const page=await app.firstWindow();
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setFocusable(false));
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>console.error(e.message));
 await page.setViewportSize({width:1366,height:768});
 await page.getByRole('button',{name:'Открыть мастерскую'}).click();
 return page;
}
(async()=>{
 let page=await open();
 for(const kind of ['scenes','items','npc']){
  const npc=kind==='npc';
  await page.locator('.prep-rail [data-section="'+kind+'"]').click();
  if(npc)await page.getByRole('button',{name:'Добавить NPC'}).click();
  else await page.locator('[data-new-record]').click();
  const form=page.locator('#entry-form');
  await form.locator(npc?'#npc-name':'[name=title]').fill(npc?'Мая':kind==='items'?'Янтарный ключ':'Старый маяк');
  await form.locator(npc?'[name=description]':'[name=text]').fill('Янтарное свечение');
  await form.locator('[name=notes]').fill('PRIVATE_NOTE');
  const dialog=page.locator('.card-art-dialog');
  await form.locator('[data-generate-art]').click();
  await expect(dialog.locator('[name=description]')).toHaveValue(/Янтарное/);
  const submit=dialog.locator('[type=submit]');
  const extra=dialog.locator('[name=instructions]');
  if(kind==='scenes'){
   const logout=path.join(data,'logout');
   fs.writeFileSync(logout,'1');
   await submit.click();
   await expect(dialog.locator('[role=status]')).toContainText('вход через ChatGPT');
   fs.unlinkSync(logout);
   await extra.fill('WAIT_TEST');
   await submit.click();
   await page.waitForTimeout(600);
   await dialog.locator('[data-back]').click();
   await expect(dialog).toHaveCount(0);
   await page.waitForTimeout(300);
   await form.locator('[data-generate-art]').click();
  }
  await extra.fill('Мягкая акварель');
  if(kind==='items') await page.screenshot({path:path.join(data,'art.png'),animations:'disabled'});
  await submit.click();
  await expect(submit).toHaveText('Использовать арт');
  if(kind==='items') await page.screenshot({path:path.join(data,'preview.png'),animations:'disabled'});
  assert(await dialog.locator('img').evaluate(i=>i.naturalWidth>0));
  const prompt=fs.readFileSync(path.join(data,'prompt.txt'),'utf8');
  assert(!prompt.includes('PRIVATE_NOTE')&&prompt.includes('Мягкая акварель')&&prompt.includes('Янтарное'));
  await submit.click();
  await expect(form.locator('.crop-frame img')).toHaveAttribute('src',/^data:image\/jpeg/);
  await form.locator('[type=submit]').click();
  await expect(form).not.toBeVisible();
  console.log('Saved',kind);
 }
 await app.close();
 page=await open();
 for(const kind of ['scenes','items','npc']){
  await page.locator('.prep-rail [data-section="'+kind+'"]').click();
  await expect(page.locator(kind==='npc'?'#npc-prep img[src]':'.record-images img[src]').first()).toBeVisible();
 }
 console.log('PASS',data);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app?.close());
