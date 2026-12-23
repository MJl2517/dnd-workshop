import test from 'node:test';
import assert from 'node:assert/strict';
import {generateMonster,examples,ratings} from '../src/features/bestiary/codex.mjs';

const answer={name:'Медный страж',type:'Конструкт',size:'Большой',speeds:'30 фт.',armor:17,initiativeMod:2,
  hitDiceCount:10,abilities:{str:18,dex:14,con:16,int:9,wis:11,cha:6},actions:'Кулак. +7 к попаданию.',
  tactics:'Защищает проход.',balance:'Высокая защита компенсирована малой дальностью.'};
test('ХБ использует только SRD, задание мастера и фиксированный ПО',async()=>{
 for(const cr of ratings)assert.ok(examples(cr).every(b=>b.source==='srd'&&b.actions));
 const input={description:'Бронзовая статуя',role:'Защитник',cr:'5',notes:'секрет123'};
 const {block}=await generateMonster(input,null,async({stdin,schema})=>{
   assert.ok(!stdin.includes(input.notes)&&stdin.includes(input.role)&&stdin.includes('Бонус'.toLowerCase()+' мастерства +3'));
   assert.ok(examples('5').every(b=>stdin.includes(b.name)));
   assert.ok(schema.properties.abilities);
   return {...answer,cr:'8',xp:1,hp:3,portraitId:'secret'};
 });
 assert.equal(block.cr,'5');assert.equal(block.xp,1800);assert.equal(block.hp,85);
 assert.equal(block.hitDice,'10d10+30');assert.equal(block.initiativeScore,12);
 assert.equal(block.portraitId,undefined);
 const high=await generateMonster({...input,cr:'27'},null,async()=>answer);
 assert.ok(high.warnings.length);
 await assert.rejects(generateMonster({...input,cr:'31'},null,async()=>answer));
 await assert.rejects(generateMonster(input,null,async()=>({...answer,actions:''})));
});
