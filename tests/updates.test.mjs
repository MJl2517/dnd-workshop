import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {installer,checkUpdate} from '../src/electron/updates.mjs';

const name='DnD-Workshop-0.3.22-win-x64-setup.exe';
const asset={name,state:'uploaded',size:4,digest:'sha256:'+createHash('sha256').update('test').digest('hex'),
  browser_download_url:'https://github.com/MJl2517/dnd-workshop/releases/download/v0.3.22/'+name};
const release={tag_name:'v0.3.22',assets:[asset]};
test('Обновление только вперёд и только из релизов проекта',()=>{
  assert.equal(installer(release,'0.3.9').name,name);
  for(const current of ['0.3.22','0.3.23','0.10.1','1.0.0'])assert.equal(installer(release,current),null);
  for(const change of [{draft:true},{prerelease:true},{tag_name:'v0.3.22-test.1'}])
    assert.equal(installer({...release,...change},'0.3.21'),null);
  for(const change of [{size:1e10},{digest:null},{browser_download_url:'https://example.org/a.exe'}])
    assert.throws(()=>installer({...release,assets:[{...asset,...change}]},'0.3.21'));
});
test('Загрузка, защита от подмены, незавершённых файлов и повторной загрузки',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'workshop-update-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let calls=0;
  const check=reply=>checkUpdate('0.3.21',dir,()=>{},new AbortController().signal,async(url,opts)=>{
    assert.equal(opts.credentials,'omit');
    if(typeof url==='string')return Response.json(release);
    calls++;
    return reply();
  });
  for(const reply of [()=>Response.redirect('https://example.org/'),()=>new Response('fail'),()=>new Response('excess'),()=>new Response('t'),()=>{throw Error('offline')}]) {
    await assert.rejects(check(reply));
    assert.deepEqual(await readdir(dir),[]);
  }
  calls=0;
  const ok=()=>new Response('test');
  const {file}=await check(ok);
  await check(ok);
  assert.equal(calls,1);
  await writeFile(file,'oops');
  await check(ok);
  assert.equal(calls,2);
  assert.equal(await readFile(file,'utf8'),'test');
});
