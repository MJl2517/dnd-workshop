import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fitRegion} from '../src/features/pointcrawl/fit.mjs';
import {blankMap,readMap} from '../src/features/pointcrawl/graph.mjs';
import {conflicts,insertVertex,linkBorders,moveVertex,regionFor,relation,removeVertex,sharedBorders,snapContour} from '../src/features/pointcrawl/geometry.mjs';
import {initialJourney,publicMap,routeEstimate} from '../src/features/pointcrawl/journey.mjs';
import {drawMap} from '../src/features/pointcrawl/drawing.mjs';

const p=(x,y)=>({x,y});
const box=(x,y,w,h)=>[p(x,y),p(x+w,y),p(x+w,y+h),p(x,y+h)];
const region=(id,points,terrain='forest')=>({id,title:id,points,terrain});
const west=region('Лес',box(100,100,400,400));
const east=region('Горы',box(500,200,400,200),'mountains');
const template={...blankMap(),id:'scene',regions:[west,east],nodes:[],routes:[]};

test('one edge for a partial overlap and a single vertex edited in both regions',()=>{
  assert.deepEqual(conflicts([west,east]),[]);
  let boundaries=sharedBorders([west,east]).filter(row=>row.owners.length===2);
  assert.equal(boundaries.length,1);
  assert.deepEqual([boundaries[0].a,boundaries[0].b],[p(500,200),p(500,400)]);
  const inserted=insertVertex([west,east],west.id,1);
  assert.deepEqual(inserted.vertex,p(500,300));
  assert.ok(inserted.regions.every(row=>row.points.some(q=>q.x===500 && q.y===300)));
  const moved=moveVertex(inserted.regions,west.id,p(500,300),p(540,320),12);
  assert.ok(moved.every(row=>row.points.some(q=>q.x===540&&q.y===320)));
  assert.equal(conflicts(moved).length,0);
  boundaries=sharedBorders(moved).filter(row=>row.owners.length===2);
  assert.equal(boundaries.length,2);
  assert.equal(relation(moved[0].points,p(539,320)),1);
  assert.equal(relation(moved[1].points,p(541,320)),1);
  const removed=removeVertex(moved,west.id,p(540,320));
  assert.ok(removed.every(row=>!row.points.some(q=>q.x===540)));
  assert.equal(conflicts(removed).length,0);
  assert.equal(sharedBorders(removed).filter(row=>row.owners.length===2).length,1);
});

test('snap an extended segment and preserve a T contact without overlap',()=>{
  const almost=box(505,55,400,500);
  const snapped=snapContour(almost,[west],12);
  assert.deepEqual([snapped[0],snapped[3]],[p(500,55),p(500,555)]);
  assert.equal(conflicts([west,region('Сосед',snapped)]).length,0);
  const tip=region('Поляна',[p(260,30),p(365,30),p(310,100)]);
  const joined=linkBorders([west,tip],new Set([tip.id]));
  assert.ok(joined[0].points.some(q=>q.x===310&&q.y===100));
  assert.equal(sharedBorders(joined).filter(row=>row.owners.length===2).length,0);
  const moved=moveVertex(joined,west.id,p(310,100),p(320,125),12);
  assert.ok(moved.every(row=>row.points.some(q=>q.x===320&&q.y===125)));
  assert.equal(conflicts(moved).length,0);
  assert.throws(()=>removeVertex(joined,west.id,p(310,100)),/стык/);
});

test('crossings, containment, coincident interiors and self-crossings are rejected',()=>{
  const overlap=region('Пересечение',box(450,270,240,240));
  const enclosed=region('Внутри',box(150,145,80,70));
  const reversed=region('Двойник',[...west.points].reverse());
  for(const other of [overlap,enclosed,reversed]) assert.equal(conflicts([west,other]).length,1);
  assert.equal(conflicts([west,region('Далеко',box(1000,100,100,100))]).length,0);
  assert.equal(conflicts([west,region('Угол',box(500,500,100,100))]).length,0);
  const legacy=readMap({...template,regions:[west,overlap]});
  assert.equal(conflicts(legacy.regions).length,1);
  assert.deepEqual(readMap({...legacy,summary:'Только описание'},{before:legacy}).regions,legacy.regions);
  assert.throws(()=>readMap({...template,regions:[west,overlap]},{before:readMap(template)}),/Пересекаются.*Лес/);
  const fixed=readMap({...legacy,regions:[west,east]},{before:legacy});
  assert.equal(conflicts(fixed.regions).length,0);
  assert.throws(()=>readMap({...template,regions:[{...west,points:[p(100,100),p(500,500),p(100,500),p(500,100)]}]},
    {before:readMap(template)}),/сам себя/);
});

test('location affiliation is inferred only on affected edits and boundary ties keep the old region',()=>{
  const node={id:'pin',title:'Пристань',...p(470,300),regionId:west.id,center:true,hidden:true,search:17,
    notes:'GM',assets:[{kind:'stock',id:'map-link'}]};
  const manual={id:'manual',title:'Старый узел',...p(170,170)};
  const initial=readMap({...template,nodes:[node,manual]});
  assert.equal(initial.nodes[1].regionId,null);
  let changed=readMap({...initial,nodes:[{...initial.nodes[0],...p(500,300)},initial.nodes[1]]},{before:initial});
  assert.equal(changed.nodes[0].regionId,west.id);
  assert.equal(regionFor(changed.regions,p(500,300),east.id),east.id);
  assert.equal(regionFor(changed.regions,p(500,300),null),west.id);
  changed=readMap({...initial,nodes:[{...initial.nodes[0],...p(600,300)},initial.nodes[1]]},{before:initial});
  assert.deepEqual(changed.nodes[0],{...initial.nodes[0],...p(600,300),regionId:east.id,center:false});
  assert.equal(changed.nodes[1].regionId,null);
  const narrower=region(east.id,box(620,200,280,200),'mountains');
  const shifted=readMap({...changed,regions:[west,narrower]},{before:changed});
  assert.equal(shifted.nodes[0].regionId,null);
  assert.deepEqual(shifted.nodes[0].assets,initial.nodes[0].assets);
  assert.equal(shifted.nodes[0].search,17);
});

test('route labels honor directions, actual local minutes and public visibility',()=>{
  const map=readMap({...template,nodes:[
    {id:'a',title:'Пристань',...p(290,270),regionId:west.id},
    {id:'b',title:'Дозор',...p(780,270),regionId:east.id},
    {id:'c',title:'Приют',...p(220,380),regionId:west.id}],
    routes:[{id:'path',from:'a',to:'b',seconds:3600,bends:[p(410,320),p(520,312)]},
      {id:'short',from:'a',to:'c',seconds:1020,oneWay:true},{id:'hidden',from:'b',to:'c',seconds:7320,hidden:true}]});
  assert.deepEqual(routeEstimate(map,map.routes[0]),{forward:5400,reverse:3600,local:false});
  assert.deepEqual(routeEstimate(map,map.routes[1]),{forward:1020,reverse:null,local:true});
  const projection=publicMap(map,{...initialJourney(),positions:{scene:'a'}});
  const svg=drawMap(projection,{current:projection.current});
  assert.equal(projection.routes.length,2);
  assert.match(svg,/≈ → 1 ч 30 мин · ← 1 ч/);
  assert.match(svg,/≈ 17 мин/);
  assert.doesNotMatch(svg,/7320|hidden|≈ 2 ч 2 мин/);
  assert.match(svg,/pc-party-token.*Партия здесь/);
});

test('drawing across a jagged edge and a second neighbor preserves their shape',()=>{
  const ridge=region('ridge',[p(100,100),p(500,100),p(615,190),p(465,260),p(510,500),p(100,500)]);
  const north=region('north',box(700,100,100,100));
  const map={...template,regions:[ridge,north]};
  const snapshot=structuredClone(map);
  const clicks=box(400,150,500,250).reverse();
  const fitted=fitRegion(clicks,map);
  assert.deepEqual(map,snapshot);
  assert.equal(clicks.length,4);
  assert.ok(fitted.some(v=>v.x===615&&v.y===190));
  assert.ok(fitted.some(v=>v.x===465&&v.y===260));
  const saved=readMap({...map,regions:[...map.regions,region('new',fitted)]},{before:map});
  assert.deepEqual(conflicts(saved.regions),[]);
  assert.equal(relation(fitted,p(750,175)),-1);
  assert.equal(relation(fitted,p(750,275)),1);
  assert.ok(sharedBorders(saved.regions).filter(b=>b.owners.length===2).length>=6);
});
test('fit keeps touching outlines and rejects empty, split, holed or crossed drawings',()=>{
  const map={...template,regions:[west]};
  assert.equal(fitRegion(east.points,map),east.points);
  assert.throws(()=>fitRegion(box(120,120,100,100),map),/занят/);
  assert.throws(()=>fitRegion(box(20,150,600,100),map),/несколько/);
  assert.throws(()=>fitRegion(box(20,20,600,600),map),/целый регион/);
  assert.throws(()=>fitRegion([p(0,0),p(600,600),p(0,600),p(600,0)],map),/сам себя/);
});

test('Глаз мастера соответствует видимости локации, включая туман и раскрытие',()=>{
  const map=readMap({...template,nodes:[
    {id:'a',title:'Мост',x:200,y:200,regionId:west.id},
    {id:'b',title:'Вход',x:650,y:250,regionId:east.id,hidden:true}
  ]});
  const journey=initialJourney();
  const eyes=()=>[...drawMap(map,{journey}).matchAll(/href="#i-(eye(?:-off)?)"/g)].map(m=>m[1]);
  assert.deepEqual(eyes(),['eye','eye-off']);
  journey.revealed.scene=['b'];
  assert.deepEqual(eyes(),['eye','eye']);
  journey.concealed={scene:[west.id]};
  assert.deepEqual(eyes(),['eye-off','eye']);
  const view=drawMap(publicMap(map,journey));
  assert.doesNotMatch(view,/i-eye|Мост/);
  assert.match(view,/Вход/);
});
