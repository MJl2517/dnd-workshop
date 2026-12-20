import {app,shell} from 'electron';
import {existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {checkUpdate} from './updates.mjs';

export function setupUpdates(window,dataDir) {
  // The portable archive has the same executable but no NSIS uninstaller.
  if(!app.isPackaged||process.platform!=='win32'||!existsSync(join(dirname(process.execPath),'Uninstall.exe'))) return ()=>null;
  const controller=new AbortController();
  const version=app.getVersion();
  let state={message:'Автопроверка при запуске и каждые 6 часов'},busy=false,ready,retry;
  function show(message) {
    state={message,busy,ready:ready?.version,notes:ready?.notes};
    if(!window.isDestroyed()) window.webContents.send('workshop:update-status',state);
  }
  async function check(retryOnce=false) {
    if(busy||controller.signal.aborted) return;
    clearTimeout(retry);
    busy=true;
    show('Проверяем GitHub…');
    try {
      ready=await checkUpdate(version,join(dataDir,'updates'),(v,p)=>show('Загрузка '+v+' · '+p+'%'),controller.signal);
      busy=false;
      show(ready?'Скачана версия '+ready.version+'. Закройте Мастерскую и запустите установщик из папки.':'Установлена актуальная версия '+version);
    } catch(error) {
      busy=false;
      const invalid=['integrity','size','asset','redirect'].includes(error.message);
      if(retryOnce&&!controller.signal.aborted&&!invalid) retry=setTimeout(check,60000);
      if(ready&&!existsSync(ready.file)) ready=null;
      show(ready?'Ранее скачана версия '+ready.version:
        invalid?'Установщик не прошёл проверку. Повторите позже.':
        'Обновление недоступно. Проверьте сеть и место на диске.');
    }
  }
  const startup=setTimeout(()=>check(true),5000);
  const interval=setInterval(check,6*60*60*1000);
  window.once('closed',()=>{clearInterval(interval);clearTimeout(startup);clearTimeout(retry);controller.abort();});
  return action=>{
    if(action==='check'){clearTimeout(startup);void check();}
    if(action==='show'&&ready) {
      if(existsSync(ready.file)) shell.showItemInFolder(ready.file);
      else {ready=null;void check();}
    }
    return state;
  };
}
