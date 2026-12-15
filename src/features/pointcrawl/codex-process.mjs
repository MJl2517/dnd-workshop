import { spawn } from 'node:child_process';
import { access, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

export async function installedCodex() {
  const local=process.env.LOCALAPPDATA;
  if(!local) return null;
  const directory=path.join(local,'OpenAI','Codex','bin');
  const candidates=[path.join(directory,'codex.exe')];
  for(const entry of await readdir(directory,{withFileTypes:true}).catch(()=>[])) {
    if(entry.isDirectory()&&/^[a-f0-9]{8,40}$/i.test(entry.name)) candidates.push(path.join(directory,entry.name,'codex.exe'));
  }
  const found=await Promise.all(candidates.map(file=>stat(file).then(info=>info.isFile()?{file,time:info.mtimeMs}:null).catch(()=>null)));
  const best=found.filter(Boolean).sort((a,b)=>b.time-a.time)[0]?.file;
  if(best) { await access(best); return best; }
  return null;
}

export function processEnvironment() {
  const allowed=new Set(['systemroot','systemdrive','windir','path','pathext','comspec','userprofile','homedrive','homepath',
    'localappdata','appdata','temp','tmp','programfiles','programdata','codex_home','username']);
  return Object.fromEntries(Object.entries(process.env).filter(([key])=>allowed.has(key.toLowerCase())));
}

export function artPermissions(generatedImages) {
  const generated=JSON.stringify(generatedImages.split(path.sep).join('/'));
  return ['-c','windows.sandbox="mxc"','-c',
    'permissions={workshop-map={filesystem={":root"="deny",":minimal"="read",":workspace_roots"="write",'+
    generated+'="read"},network={enabled=false}}}','-c','default_permissions="workshop-map"'];
}

export function runProcess(executable,args,{cwd,signal,timeout=240_000,stdin}={}) {
  return new Promise((resolve,reject)=>{
    if(signal?.aborted) {reject(new Error('Задание отменено.'));return;}
    const child=spawn(executable,args,{cwd,env:processEnvironment(),shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']});
    let output='';
    let stopped;
    const terminate=reason=>{if(!stopped){stopped=reason;child.kill();}};
    const abort=()=>terminate('Задание отменено.');
    const timer=setTimeout(()=>terminate('Codex не завершил задачу вовремя.'),timeout);
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
    signal?.addEventListener('abort',abort,{once:true});
    child.stdin.on('error',()=>{});
    child.stdin.end(stdin,'utf8');
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{
      output+=chunk;
      if(output.length>2_000_000) terminate('Вывод Codex превысил лимит.');
    });
    child.once('error',()=>{cleanup();reject(new Error('Не удалось запустить установленный Codex CLI.'));});
    child.once('close',code=>{
      cleanup();
      if(stopped) reject(new Error(stopped));
      else resolve({code,output});
    });
  });
}

export const chatGptLogin = result => result.code===0 && /logged in using chatgpt/i.test(result.output);
export const completed = result => result.code===0 && result.output.split(/\r?\n/).some(line=>{
  try {return JSON.parse(line).type==='turn.completed';} catch {return false;}
});
