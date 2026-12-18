import test from 'node:test';
import assert from 'node:assert/strict';
import {sheetUpdates,personalSheet} from '../src/features/room/personal.mjs';
import {applyTtgImport} from '../src/features/workshop/ttg-import.mjs';

const link='https://new.ttg.club/tools/character-sheet/shared/sampleOnlySecret';
const id=crypto.randomUUID();
const dto={id,name:'Руна',data:{name:'Руна',level:4}};
function fixture(fetch=async()=>dto){
  const profile={party:[{name:'Руна',id:'a',level:2,ttgLinkId:1,notes:'GM_ONLY'}],ttgCharacterIds:{a:id}};
  const handle=sheetUpdates(()=>profile,()=>link,plan=>applyTtgImport(profile,plan),fetch);
  return {profile,act:(type,ticket,valid=true)=>handle({type:'sheet-'+type,ticket,hero:'not-me',link:'https://invalid.example'},'a',()=>valid)};
}
test('Mobile updates only the assigned hero using the stored link and a single-use ticket',async()=>{
  const {act,profile}=fixture(async arg=>{assert.equal(arg.link,link);return dto});
  const preview=await act('preview');
  assert.ok(preview.ticket);
  assert.doesNotMatch(JSON.stringify([preview,personalSheet(profile,'a')]),/GM_ONLY|sampleOnlySecret|ttgLinkId|sourceId/);
  assert.equal(profile.party[0].level,2);
  assert.ok((await act('confirm','wrong')).error);
  assert.equal((await act('confirm',preview.ticket)).saved,true);
  assert.ok((await act('confirm',preview.ticket)).error);
  assert.equal(profile.party[0].level,4);
  assert.equal(profile.party[0].notes,'GM_ONLY');
});
test('Reject revoked, stale, cancelled, mismatched and unavailable sheets',async()=>{
  for(const reason of ['edited','cancel','revoked']){
    const {profile,act}=fixture();
    const {ticket}=await act('preview');
    if(reason==='edited')profile.party[0].notes='changed';
    if(reason==='cancel')await act('cancel',ticket);
    assert.ok((await act('confirm',ticket,reason!=='revoked')).error);
    assert.equal(profile.party[0].level,2);
  }
  for(const fetch of [async()=>({...dto,id:crypto.randomUUID()}),async()=>{throw Error(link)}]){
    const response=await fixture(fetch).act('preview');
    assert.ok(response.error);assert.ok(!response.error.includes(link));
  }
});
test('A pending fetch loses access when the player leaves or the link is detached',async()=>{
  let connected=true;
  const {act}=fixture(async()=>{connected=false;return dto});
  const {profile}=fixture();
  const handler=sheetUpdates(()=>profile,()=>link,()=>assert.fail(),async()=>{connected=false;return dto});
  assert.ok((await handler({type:'sheet-preview'},'a',()=>connected)).error);
  assert.ok((await act('preview',null,false)).error);
  profile.partyDetails={a:{present:false}};
  assert.equal(personalSheet(profile,'a'),undefined);
});
