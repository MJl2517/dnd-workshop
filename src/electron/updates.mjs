import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,rename,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';

const repo='MJl2517/dnd-workshop';
const latest='https://api.github.com/repos/'+repo+'/releases/latest';
const hosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
const versionPattern=/^v?(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;

export function installer(release,current) {
  const match=versionPattern.exec(release.tag_name);
  if(!match||release.draft||release.prerelease) return null;
  const version=match.slice(1).join('.');
  const installed=current.split('.').map(Number);
  const delta=match.slice(1).map((part,i)=>Number(part)-installed[i]).find(n=>n!==0);
  if(!(delta>0)) return null;
  const name='DnD-Workshop-'+version+'-win-x64-setup.exe';
  const url='https://github.com/'+repo+'/releases/download/'+release.tag_name+'/'+name;
  const asset=release.assets.find(item=>item.name===name);
  if(asset?.state!=='uploaded'||asset.browser_download_url!==url||
    !Number.isSafeInteger(asset.size)||asset.size<1||asset.size>512*1024*1024||
    !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw Error('asset');
  return {version,name,url,size:asset.size,digest:asset.digest,notes:typeof release.body==='string'?release.body.slice(0,8000):''};
}

async function verified(file,asset) {
  const info=await stat(file).catch(()=>null);
  if(!info?.isFile()||info.size!==asset.size) return false;
  const hash=createHash('sha256');
  for await(const part of createReadStream(file)) hash.update(part);
  return 'sha256:'+hash.digest('hex')===asset.digest;
}

async function download(asset,request,signal) {
  let url=new URL(asset.url);
  for(let n=0;n<4;n++){
    if(url.protocol!=='https:'||url.port||url.username||url.password||!hosts.has(url.hostname)) throw Error('redirect');
    const res=await request(url,{signal,redirect:'manual',credentials:'omit'});
    if(res.status===200) return res.body;
    await res.body?.cancel();
    if(![301,302,303,307,308].includes(res.status)||!res.headers.get('location')) break;
    url=new URL(res.headers.get('location'),url);
  }
  throw Error('download');
}

export async function checkUpdate(current,dir,report,signal,request=fetch) {
  const res=await request(latest,{redirect:'error',credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
  if(!res.ok) throw Error('github');
  const asset=installer(await res.json(),current);
  if(!asset) return null;
  await mkdir(dir,{recursive:true});
  const file=join(dir,asset.name);
  const result={file,version:asset.version,notes:asset.notes};
  if(await verified(file,asset)) return result;
  const temp=file+'.'+randomUUID()+'.part';
  try {
    const timeout=AbortSignal.any([signal,AbortSignal.timeout(30*60*1000)]);
    let count=0,last=-1;
    const hash=createHash('sha256');
    const stream=await download(asset,request,timeout);
    await pipeline(stream,async function* (chunks) {
      for await(const part of chunks) {
        count+=part.length;
        if(count>asset.size) throw Error('size');
        hash.update(part);
        const percent=Math.floor(100*count/asset.size);
        if(percent!==last) report(asset.version,last=percent);
        yield part;
      }
    },createWriteStream(temp,{flags:'wx'}),{signal:timeout});
    // Only a complete, verified file may appear under the installer name.
    if(count!==asset.size||'sha256:'+hash.digest('hex')!==asset.digest) throw Error('integrity');
    await rename(temp,file);
    return result;
  } finally { await rm(temp,{force:true}); }
}
