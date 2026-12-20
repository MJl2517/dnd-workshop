import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {allowedPaces,duration,HOUR,leg,walk} from '../src/features/pointcrawl/rules.mjs';
import {blankMap,exportMap,illustrationBrief,importMap,readMap} from '../src/features/pointcrawl/graph.mjs';
import {activeScene,applyJourney,availableRoutes,initialJourney,publicDepartures,publicMap,travelQuote} from '../src/features/pointcrawl/journey.mjs';
import {briefPng} from '../src/features/pointcrawl/brief-png.mjs';
import {inflateSync} from 'node:zlib';
import {chatGptLogin,completed,runProcess} from '../src/features/pointcrawl/codex-process.mjs';

const square=x=>[{x,y:50},{x:x+550,y:50},{x:x+550,y:500},{x,y:500}];
const map=readMap({...blankMap('Перевалы'),id:'map',context:'GM_PRIVATE',background:'local-art',
  regions:[{id:'forest',title:'Лес',terrain:'forest',points:square(50),adjacent:['mountains'],
    tables:[{schemaVersion:1,name:'В лесу',results:[{title:'Огонёк',text:'Зов',weight:2},{title:'Шум',text:'Ветер',weight:1}]}]},
  {id:'mountains',title:'Горы',terrain:'mountains',points:square(800)}],
  nodes:[{id:'a',title:'Пристань',x:200,y:200,regionId:'forest',center:true,notes:'GM_PRIVATE'},
    {id:'b',title:'Дозор',x:1050,y:200,regionId:'mountains',center:true},
    {id:'secret',title:'Секрет',x:300,y:300,regionId:'forest',hidden:true}],
  routes:[{id:'road',from:'a',to:'b',seconds:HOUR,road:true,risk:true,bends:[{x:700,y:250}]},
    {id:'lost',from:'b',to:'a',seconds:10*HOUR,oneWay:true,risk:true},
    {id:'hidden',from:'a',to:'secret',seconds:HOUR,hidden:true}]});

test('Бриф без узлов передаёт только открытые контуры и замыкает их на PNG',()=>{
  const scene=structuredClone(map);
  Object.assign(scene.regions[0],{notes:'GM_PRIVATE',description:'Берёзы'});
  const brief=illustrationBrief(scene,'',[]);
  assert.deepEqual(brief.regions[0],{title:'Лес',points:square(50)});
  assert.doesNotMatch(JSON.stringify(brief),/GM_PRIVATE|Берёзы|Огонёк|mountains/);
  const png=briefPng(brief);
  const pixels=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  const red=(x,y)=>pixels[y*3001+1+x*3];
  assert.equal(red(31,130),60);
  assert.equal(red(120,130),240);
  assert.deepEqual(illustrationBrief(scene,'',[],{contours:false}).regions,[]);
  assert.equal(illustrationBrief(scene,'',[],{regionDescriptions:true}).regions[0].description,'Берёзы');
  scene.regions[1].parentId='forest';
  const hidden=illustrationBrief(scene,'',['a','b'],{},{concealed:{map:['forest']}});
  assert.deepEqual([hidden.regions,hidden.items],[[],[]]);
});

test('направление, дороги, арктика, полёт, транспорт и точность времени',async()=>{
  const forest=map.regions[0], mountains=map.regions[1], arctic={terrain:'arctic',maxPace:'fast'};
  const flying={...walk,mode:'special',speed:60,ignoreTerrain:true};
  const wagon={...walk,mode:'vehicle',mph:5};
  assert.deepEqual(allowedPaces(arctic,true),['slow','normal']);
  assert.deepEqual(allowedPaces({...arctic,equipped:true},true),['slow','normal','fast']);
  assert.deepEqual(allowedPaces(forest,false,{...walk,slower:true}),['slow']);
  assert.deepEqual(travelQuote(map,initialJourney(),'a','b',map.routes[0],'normal'),
    {paces:['slow','normal'],seconds:HOUR,dc:15,risk:false,pace:'normal'});
  assert.equal(travelQuote(map,initialJourney(),'b','a',map.routes[0],'fast').seconds,2700);
  assert.equal(travelQuote(map,initialJourney(),'a','secret',null,'fast',3660).seconds,3660);
  assert.equal(duration(null,'fast',mountains,false,flying,10),4500);
  assert.equal(duration(null,'normal',mountains,false,wagon,10),7200);
  assert.equal(duration(101,'fast',forest,true,walk,null,1),84);
  assert.ok(!availableRoutes(map,'a').some(row=>row.id==='lost'));
  if(process.env.WORKSHOP_FOUNDRY_POINTCRAWL) {
    const ref=await import(pathToFileURL(process.env.WORKSHOP_FOUNDRY_POINTCRAWL));
    for(const terrain of [forest,mountains,arctic,{...arctic,equipped:true}]) for(const road of [true,false]) {
      for(const move of [walk,{...walk,slower:true},flying,wagon]) {
        assert.deepEqual(allowedPaces(terrain,road,move),ref.allowedPaces(terrain,road,move));
        for(const pace of allowedPaces(terrain,road,move))
          assert.equal(duration(3511,pace,terrain,road,move,15,3),ref.journeySeconds(3511,pace,terrain,road,move,15,30));
      }
    }
    for(const elapsed of [0,8,9,10]) for(const march of [false,true]) {
      const {seconds,dc,arrive}=leg(11*HOUR,elapsed*HOUR,elapsed*HOUR,march);
      const orig=ref.travelLeg(11*HOUR,elapsed*HOUR,elapsed*HOUR,march);
      assert.deepEqual({seconds,dc,arrive},{seconds:orig.seconds,dc:orig.save,arrive:orig.arrive});
    }
  }
});

function fixture() {
  const profile={party:[{id:'one',name:'Ада'},{id:'two',name:'Мира'}]};
  let number=0;
  const act=(command,fields={})=>profile.pointcrawl=applyJourney(profile,map,
    {command,revision:profile.pointcrawl?.revision ?? 0,...fields},()=>`test-${++number}`,()=>.7);
  return {act,profile};
}

test('8 часов, сохранённый бросок после отдыха, 9/10/11 часов, иммунитет и устаревшие действия',()=>{
  const start=(act,march)=>{act('position',{to:'b'});return act('begin',
    {to:'a',routeId:'lost',pace:'normal',actor:'one',total:3,d6:2,march});};
  const {act,profile}=fixture();
  const original=start(act,false).active;
  assert.equal(original.total,12*HOUR);
  assert.equal(act('step').active.phase,'camp');
  assert.equal(profile.pointcrawl.positions.map,'b');
  assert.equal(profile.pointcrawl.walked,8*HOUR);
  assert.throws(()=>act('rest',{long:true,confirmed:['one'],seconds:8*HOUR}),/общий/);
  profile.pointcrawl=JSON.parse(JSON.stringify(profile.pointcrawl));
  const rested=act('rest',{long:true,confirmed:['one','two'],seconds:8*HOUR});
  assert.equal(rested.active.id,original.id);
  assert.deepEqual(rested.active.navigation,original.navigation);
  assert.equal(rested.walked,0);
  assert.equal(act('step').positions.map,'a');
  assert.equal(profile.pointcrawl.world,20*HOUR);
  assert.throws(()=>act('step',{revision:1}),/изменилось/);
  const march=fixture();
  start(march.act,true);
  march.act('step');
  for(const dc of [11,12,13]) {
    assert.equal(march.act('step').active.dc,dc);
    march.act('saves',{rows:[{id:'one',total:dc-1},{id:'two',total:1,exempt:true}]});
  }
  assert.deepEqual(march.profile.pointcrawl.exhaustion,{one:3});
  assert.equal(march.act('undo').active.phase,'saves');
  assert.deepEqual(publicMap(map,initialJourney()).events,[]);
});

test('заявка и отклонение не двигают группу, подтверждение применяется ровно один раз',()=>{
  const {act,profile}=fixture();
  const start=act('activate',{regionId:'forest'});
  assert.equal(activeScene(start),map.id);
  assert.equal(start.positions.map,'a');
  assert.deepEqual(publicDepartures(map,start),[{routeId:'road',to:'b',title:'Дозор'}]);
  const {pending}=act('request',{routeId:'road',to:'b',source:'players'});
  assert.deepEqual(publicDepartures(map,profile.pointcrawl),[]);
  assert.throws(()=>act('request',{routeId:'road',to:'b'}),/рассматривает/);
  assert.equal(act('reject',{requestId:pending.id}).positions.map,'a');
  assert.equal(profile.pointcrawl.world,0);
  assert.throws(()=>act('reject',{requestId:pending.id}),/рассмотрена/);
  const next=act('request',{routeId:'road',to:'b'}).pending;
  assert.throws(()=>act('begin',{routeId:'road',to:'b',pace:'normal',requestId:pending.id}),/изменилась/);
  assert.equal(act('begin',{routeId:'road',to:'b',pace:'normal',requestId:next.id}).positions.map,'a');
  assert.equal(profile.pointcrawl.world,0);
  assert.equal(act('step').positions.map,'b');
  assert.equal(profile.pointcrawl.world,HOUR);
  assert.throws(()=>act('step'),/исходной/);
  assert.equal(act('activate').positions.map,'b');
  assert.equal(profile.pointcrawl.world,HOUR);
});

test('поиск, пропитание, таблицы и белый список экрана игроков',()=>{
  const {act,profile}=fixture();
  act('teleport',{to:'a',source:'GM_PRIVATE'});
  assert.throws(()=>act('search',{rows:[{id:'one',total:5}],reveal:'secret'}),/недоступна/);
  const hidden=publicMap(map,profile.pointcrawl,'data:image/png;base64,base');
  assert.equal(hidden.background,null);
  assert.doesNotMatch(JSON.stringify(hidden),/Секрет|GM_PRIVATE|secret|hidden|local-art|lost/);
  assert.equal(act('search',{rows:[{id:'one',total:15},{id:'two',total:16}],reveal:'secret'}).world,HOUR);
  const forage=act('forage',{rows:[{id:'one',total:12,wisdom:-1,food:2,water:5}]});
  assert.deepEqual([forage.history.at(-1).rows[0].food,forage.history.at(-1).rows[0].water],[1,4]);
  assert.throws(()=>act('forage',{rows:[{id:'one',total:12}]}),/уже искал/);
  const event=act('event',{table:0,roll:3}).events[0];
  assert.equal(event.title,'Шум');
  assert.equal(publicMap(map,profile.pointcrawl).events.length,0);
  const view=publicMap(map,act('publish',{id:event.id}));
  assert.deepEqual(view.events,[{title:'Шум',body:'Ветер'}]);
  assert.match(JSON.stringify(view),/Секрет/);
  assert.doesNotMatch(JSON.stringify(view),/GM_PRIVATE|rolled|secret|hidden/);
});

test('схема и иллюстрация сериализуются раздельно, Python v1 сохраняет координаты и подписи',async()=>{
  assert.deepEqual(importMap(exportMap(map)),{...map,id:null});
  const brief=illustrationBrief(map,'акварель',['a','secret']);
  assert.deepEqual(brief.items.map(row=>row.text),['Пристань']);
  assert.deepEqual(brief.edges,[]);
  assert.doesNotMatch(JSON.stringify(brief),/GM_PRIVATE|Секрет|local-art/);
  const png=briefPng(brief);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1000,625]);
  const examples=process.env.WORKSHOP_PYTHON_POINTCRAWL?.split('|') ?? [];
  for(const filename of examples) {
    const raw=JSON.parse(await readFile(filename,'utf8'));
    const imported=importMap(raw);
    assert.equal(imported.context,raw.context ?? '');
    assert.deepEqual(imported.nodes.map(row=>({id:row.id,x:row.x,y:row.y,text:row.title,description:row.description})),
      raw.items.filter(row=>row.kind==='node').map(({id,x,y,text,description=''})=>({id,x,y,text,description})));
    assert.deepEqual(imported.notes,raw.items.filter(row=>row.kind==='note').map(({id,text,x,y})=>({id,text,x,y})));
    assert.deepEqual(imported.routes.map(({id,title,road,seconds})=>({id,title,road,seconds})),
      raw.edges.map(({id,label})=>({id,title:label,road:false,seconds:null})));
  }
  assert.throws(()=>readMap({...map,nodes:[...map.nodes,{...map.nodes[0],id:'misplaced',x:790}]}),/внутри/);
});

test('контракт CLI, отказ без ChatGPT, тайм-аут и отмена на локальном тестовом процессе',async()=>{
  const run=(source,options)=>runProcess(process.execPath,['-e',source],options);
  assert.equal(completed(await run('console.log(JSON.stringify({type:"turn.completed"}))')),true);
  assert.equal(completed({code:0,output:'created'}),false);
  assert.equal(chatGptLogin({code:0,output:'Logged in using an API key'}),false);
  assert.equal(chatGptLogin({code:0,output:'Logged in using ChatGPT'}),true);
  await assert.rejects(run('setTimeout(()=>{},5000)',{timeout:100}),/вовремя/);
  const controller=new AbortController();
  const pending=run('setTimeout(()=>{},5000)',{signal:controller.signal});
  controller.abort();
  await assert.rejects(pending,/отменено/);
});

test('туман наследуется независимо от смежности, раскрытие и отмена изолированы',()=>{
  const scene=structuredClone(map);
  scene.backgroundPublic=true;
  scene.regions[1].parentId='forest';
  const restored=importMap(exportMap(scene));
  assert.equal(restored.regions[1].parentId,'forest');
  scene.regions[0].parentId='mountains';
  assert.throws(()=>readMap(scene),/Циклическая/);
  const journey=initialJourney();
  const act=(state,visible,command='reveal')=>applyJourney({pointcrawl:state},restored,
    {command,id:'forest',visible,revision:state.revision},()=> 'action');
  restored.id='map';
  const closed=act(journey,false);
  const safe=publicMap(restored,closed,'private');
  assert.equal(safe.background,null);
  assert.deepEqual([safe.nodes,safe.routes,safe.regions],[[],[],[]]);
  assert.equal(publicMap(restored,journey).regions.length,2);
  assert.equal(publicMap(restored,act(closed,true)).regions.length,2);
  assert.equal(publicMap(restored,act(closed,null,'undo')).regions.length,2);
  restored.regions[0].hidden=true;
  assert.equal(illustrationBrief(restored,'',['b']).items.length,0);
});

test('переход через закрытую область не даёт ни линии, ни заявки',()=>{
  const scene=structuredClone(map);
  scene.regions.push({id:'fog',title:'Закрыто',hidden:true,points:[
    {x:660,y:120},{x:720,y:120},{x:720,y:380},{x:660,y:380}]});
  const state={...initialJourney(),scene:'map',positions:{map:'a'}};
  assert.equal(publicMap(scene,state).routes.length,0);
  assert.equal(publicDepartures(scene,state).length,0);
});
