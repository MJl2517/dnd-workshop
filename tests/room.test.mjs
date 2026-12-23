import test from 'node:test';
import assert from 'node:assert/strict';
import {listen} from '../src/features/room/server.mjs';
import {request} from 'node:http';

function probe(host,origin){
    return new Promise((ok,fail)=>{
      const req=request({host:'127.0.0.1',port:8888,agent:false,path:'/api',method:'POST',
        headers:{Host:host,Origin:origin,'Content-Type':'application/json'}},res=>{
        res.resume();ok(res.statusCode);
      });
      req.on('error',fail);req.end('{}');
    });
  }

test('room accepts only the checked local hostname and matching origin',async t=>{
  const address='127.0.0.1', port=8888, domain='party.home.arpa';
  const options={address,port,domain};
  await assert.rejects(listen({...options,domain:'party.example.com'},()=>{}),/home.arpa/);
  await assert.rejects(listen(options,()=>{},async()=>[{address:'127.0.0.2'}]),/DNS/);
  const server=await listen(options,()=>({ok:true}),async name=>{
    assert.equal(name,domain);
    return [{address}];
  });
  t.after(()=>server.close());
  assert.equal(server.alias,'http://party.home.arpa:8888');
  assert.equal(await probe(domain+':8888',server.alias),200);
  assert.equal(await probe(address+':8888',server.ip),200);
  assert.equal(await probe(domain+':8888',server.ip),403);
  assert.equal(await probe('other.home.arpa:8888','http://other.home.arpa:8888'),403);
});

test('dnd.home.arpa works without host DNS and still checks Origin and Host',async t=>{
  const address='127.0.0.1',port=8888,domain='dnd.home.arpa';
  let calls=0;
  const blocked=async()=>{calls++;throw Error('ENOTFOUND');};
  const server=await listen({address,port,domain},()=>({ok:true}),blocked);
  t.after(()=>server.close());
  assert.equal(calls,0);
  assert.equal(server.alias,'http://dnd.home.arpa:8888');
  await assert.rejects(listen({address,port,domain:'other.home.arpa'},()=>{},blocked),/DNS/);
  assert.equal(calls,1);
  await assert.rejects(listen({address,port,domain:'dnd.home.arpa.example'},()=>{},blocked),/home.arpa/);
  for(const [host,origin,status] of [[domain,server.alias,200],[domain,server.ip,403],['wrong.home.arpa',server.alias,403]]){
    assert.equal(await probe(host+':'+port,origin),status);
  }
});

test('room remembers only an active session and requires the same origin for recovery',async t=>{
  let active=true;
  const server=await listen({address:'127.0.0.1',port:8888},(a,token)=>{
    if(a.type==='join')return {session:'example'};
    if(active&&token==='example')return {approved:true};
  });
  t.after(()=>server.close());
  const post=(type,cookie='',origin=server.ip)=>fetch(server.ip+'/api',{method:'POST',
    headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify({type})});
  const header=(await post('join')).headers.get('set-cookie');
  assert.match(header,/HttpOnly; SameSite=Strict; Max-Age=2592000/);
  const cookie=header.split(';')[0];
  assert.equal((await post('resume',cookie,'http://other.home.arpa')).status,403);
  assert.equal((await post('sync',cookie)).status,401);
  const restored=await post('resume',cookie);
  assert.equal(restored.headers.get('cache-control'),'no-store');
  assert.deepEqual(await restored.json(),{approved:true,session:'example'});
  active=false;
  const revoked=await post('resume',cookie);
  assert.equal(revoked.status,401);
  assert.match(revoked.headers.get('set-cookie'),/Max-Age=0/);
});
