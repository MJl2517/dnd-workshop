import { encode } from '../../renderer/ui/markup.mjs';
import {edges,midpoint,sharedBorders} from './geometry.mjs';

import {routeEstimate,visiblePlaces} from './journey.mjs';

const pointString = list => list.map(p=>p.x+','+p.y).join(' ');
const nodeKey = (node,index) => node.id ?? index;
const publicRaster = value => typeof value==='string' && /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : null;
const short = value => (value.length > 58 ? value.slice(0,55)+'…' : value).split('\n')[0];
const borderCache=new WeakMap();

function borders(regions) {
  if(!borderCache.has(regions)) borderCache.set(regions,sharedBorders(regions));
  return borderCache.get(regions);
}
const timeText=seconds=>[[Math.floor(seconds/86400),'д'],[Math.floor(seconds/3600)%24,'ч'],
  [Math.floor(seconds/60)%60,'мин'],[seconds%60,'с']]
  .flatMap(([value,unit])=>value?`${value} ${unit}`:[]).join(' ');
function partyToken(here,map,scale,minimum) {
  if(!here) return '';
  const shortSide=Math.min(map.width,map.height);
  const size=Math.max(Math.min(scale,shortSide/500),Math.min(minimum,shortSide/185));
  const x=Math.max(21*size,Math.min(map.width-21*size,here.x));
  const below=here.y<56*size;
  const y=here.y+(below?34:-34)*size;
  const tip=(here.x-x)/size;
  return `<g class="pc-party-token" role="img" aria-label="Партия здесь"
    transform="translate(${x} ${y}) scale(${size})">
    <path d="M${tip} ${below?-27:27}L-6 ${below?-15:15}H6Z"/><circle r="18"/>
    <path class="pc-party-symbol" d="M-11 7q0-5 5-6m17 6q0-5-5-6M-6 8V6A6 6 0 0 1 6 6v2"/>
    <circle class="pc-party-symbol" cy="-3" r="4"/><path class="pc-party-symbol" d="M-9 -6a3 3 0 0 0 0 6m18-6a3 3 0 0 1 0 6"/>
  </g>`;
}
function routeLabel(points,estimate,marker,offset) {
  if(!estimate) return '';
  const parts=points.slice(1).map((b,index)=>{
    const a=points[index];
    return {a,b,length:Math.hypot(b.x-a.x,b.y-a.y)};
  }).filter(part=>part.length);
  let along=parts.reduce((sum,row)=>sum+row.length,0)/2;
  const section=parts.find(part=>{if(along<=part.length) return true;along-=part.length;return false;});
  if(!section) return '';
  const {a,b,length}=section,t=along/length;
  const dx=b.x-a.x,dy=b.y-a.y;
  const [forward,reverse]=Math.abs(dx)>=Math.abs(dy)?(dx>=0?['→','←']:['←','→']):(dy>=0?['↓','↑']:['↑','↓']);
  const first=timeText(estimate.forward);
  const label=estimate.reverse!=null && estimate.reverse!==estimate.forward?
    `≈ ${forward} ${first} · ${reverse} ${timeText(estimate.reverse)}`:`≈ ${first}`;
  const hint=estimate.local?'Заданная длительность локального перехода':
    'Базовое время пешком до проверок. Обычный темп, где он разрешён.';
  return `<text class="pc-route-label" x="${a.x+dx*t}" y="${a.y+dy*t+offset*marker}" font-size="${21*marker}"
    text-anchor="middle" aria-label="${encode(hint+': '+label)}">${encode(label)}<title>${hint}</title></text>`;
}

export function drawMap(map,{background,current,selected,journey,drafting,outline,brief=false,labelRatio=1,partyMinimum=0,routeOffset=-11,edit=false,selectedVertex,conflicted=[]}={}) {
  const scale=Math.max(map.width,map.height)/1000;
  const marker=scale*labelRatio;
  const nodes=new Map(map.nodes.map((node,index)=>[nodeKey(node,index),node]));
  const raster=publicRaster(background);
  const master=journey&&!brief ? visiblePlaces(map,journey) : null;
  const fog=master?.fog ?? [];
  const geometry = brief ? '' : map.regions.map(region=>
    `<polygon class="pc-region${selected&&selected.id===region.id?' pc-selected':''}" data-pc-object="region" data-pc-id="${encode(region.id ?? '')}"
       fill="${region.color}" points="${pointString(region.points)}"/>
    ${fog.includes(region)?`<polygon points="${pointString(region.points)}" class="pc-gm-fog" fill="url(#pc-shroud)" pointer-events="none"/>`:''}`).join('') +
    borders(map.regions).map(({a,b,owners})=>{
      const owner=owners.find(region=>selected?.id!=null&&region.id===selected.id) ?? owners[0];
      return `<line class="pc-border${owners.length>1?' pc-border-shared':''}${selected?.id!=null&&selected.id===owner.id?' pc-selected':''}
        ${owners.some(region=>conflicted.includes(region.id))?' pc-border-conflict':''}"
        x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${owner.color}" vector-effect="non-scaling-stroke"/>`;
    }).join('')+
    map.routes.map(route=>{
      const start=nodes.get(route.from),end=nodes.get(route.to);
      if(!start||!end) return '';
      const path=[start,...route.bends,end];
      const points=pointString(path);
      return `<polyline class="pc-route-hit" data-pc-object="route" data-pc-id="${encode(route.id ?? '')}" points="${points}" vector-effect="non-scaling-stroke"/>
        <polyline class="pc-route${route.road?' pc-road':''}${selected&&selected.id===route.id?' pc-selected':''}" points="${points}"
          ${route.oneWay?'marker-end="url(#pc-arrow)"':''} vector-effect="non-scaling-stroke"/>
        ${routeLabel(path,Object.hasOwn(route,'estimate')?route.estimate:routeEstimate(map,route),marker,routeOffset)}`;
    }).join('');
  const labels = brief ? '' : (map.notes ?? []).map(note=>`<g class="pc-note" data-pc-object="note" data-pc-id="${encode(note.id)}">
      <circle cx="${note.x}" cy="${note.y}" r="${9*marker}"/><text x="${note.x+13*marker}" y="${note.y}" font-size="${22*marker}">${encode(short(note.text))}</text></g>`).join('');
  const chosen=edit&&selected&&(selected.kind==='region' ? map.regions : selected.kind==='route' ? map.routes : []).find(row=>row.id===selected.id);
  const handles=chosen && (chosen.points ?? chosen.bends).map((vertex,index)=>
    `<circle class="pc-vertex${selectedVertex===index?' pc-vertex-active':''}" data-pc-vertex="${index}"
      ${chosen.points?`role="button" tabindex="0" aria-label="Вершина ${index+1}. Delete удаляет точку"`:''}
      cx="${vertex.x}" cy="${vertex.y}" r="${9*scale}" vector-effect="non-scaling-stroke"/>`).join('');
  const insert=chosen?.points?.map((a,index)=>{
    const b=chosen.points[(index+1)%chosen.points.length];
    const {x,y}=midpoint(a,b);
    return `<g class="pc-insert" data-pc-insert="${index}" tabindex="0" role="button" aria-label="Вставить вершину на ребре ${index+1}"
      transform="translate(${x} ${y}) scale(${scale})"><circle r="9" vector-effect="non-scaling-stroke"/><path d="M-4 0h8M0-4v8" vector-effect="non-scaling-stroke"/></g>`;
  }).join('');
  return `<defs>${fog.length?`<pattern id="pc-shroud" width="${20*scale}" height="${20*scale}" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <rect width="100%" height="100%" fill="#080b15" opacity=".49"/><rect width="${3*scale}" height="100%" fill="#ffe2aa" opacity=".43"/>
      </pattern>`:''}<marker id="pc-arrow" markerWidth="12" markerHeight="12" refX="8" refY="4" orient="auto" markerUnits="strokeWidth">
      <path d="M1 1L8 4L1 7" fill="none" stroke="#dac69d"/></marker></defs>
    <rect width="${map.width}" height="${map.height}" class="pc-paper"/>
    ${raster&&!brief?`<image href="${raster}" width="${map.width}" height="${map.height}" preserveAspectRatio="none"/>`:''}
    ${publicRaster(map.clouds)?mistLayer(map):''}
    ${geometry}${labels}
    ${map.nodes.map((node,index)=>{
      const key=nodeKey(node,index), chosen=selected?.id===key;
      const seen=master?.known.has(key);
      const eye=master ? `<g role="img" aria-label="${seen?'Видна игрокам':'Скрыта от игроков'}" transform="translate(${node.x+18*marker} ${node.y-14*marker}) scale(${marker})" pointer-events="none">
        <title>${seen?'Видна игрокам':'Скрыта от игроков'}</title>
        <rect width="28" height="28" rx="8" fill="#101819"/>
        <use href="#i-${seen?'eye':'eye-off'}" x="2" y="2" width="24" height="24" fill="none" stroke="${seen?'#99e3c9':'#ffc189'}" stroke-width="2" stroke-linecap="round"/>
      </g>` : '';
      return `<g class="pc-node${current===key?' pc-party':''}${chosen?' pc-selected':''}"
        data-pc-object="node" data-pc-id="${encode(key)}">
        <circle cx="${node.x}" cy="${node.y}" r="${(node.center?13:10)*marker}" fill="${node.color??'#8db7a1'}" vector-effect="non-scaling-stroke"/>
        ${eye}${node.showName!==false || brief ? `<text x="${node.x+(master?52:18)*marker}" y="${node.y+7*marker}" font-size="${24*marker}">${encode(short(node.title))}</text>`:''}
      </g>`;
    }).join('')}
    ${insert || ''}${handles || ''}${partyToken(nodes.get(current),map,scale,partyMinimum)}
    ${outline?`<polygon class="pc-fit" points="${pointString(outline)}" fill="#70e5bb" fill-opacity=".29" stroke="#92ffda" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      ${outline.map(p=>`<circle class="pc-vertex" cx="${p.x}" cy="${p.y}" r="${5*scale}"/>`).join('')}`:''}
    ${drafting?.length?`<polyline class="pc-draft-line" points="${pointString(drafting)}" vector-effect="non-scaling-stroke"/>
      ${drafting.map(point=>`<circle class="pc-vertex" cx="${point.x}" cy="${point.y}" r="${8*scale}"/>`).join('')}`:''}`;
}

export function paintPng(map,{brief=false}={}) {
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1800/Math.max(map.width,map.height));
  canvas.width=Math.round(map.width*scale);
  canvas.height=Math.round(map.height*scale);
  const ctx=canvas.getContext('2d');
  ctx.scale(scale,scale);
  ctx.fillStyle=brief?'#f0ece1':'#18201e';
  ctx.fillRect(0,0,map.width,map.height);
  const nodeMap=new Map(map.nodes.map(node=>[node.id,node]));
  const spacing=Math.min(map.width,map.height)/70;
  const width=spacing/3;
  function path(points){
    ctx.beginPath();
    points.forEach((point,index)=>index?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y));
  }
  if(!brief) {
    for(const region of map.regions) {
      ctx.strokeStyle=region.color;ctx.fillStyle=region.color+'33';ctx.lineWidth=width/2;
      path(region.points);ctx.closePath();ctx.fill();ctx.stroke();
    }
    for(const route of map.routes) {
      const start=nodeMap.get(route.from),end=nodeMap.get(route.to);
      if(!start||!end) continue;
      ctx.strokeStyle=route.road?'#e1ba88':'#9db6a8';ctx.lineWidth=width/2;
      path([start,...route.bends,end]);ctx.stroke();
    }
  }
  ctx.font=`600 ${spacing*1.35}px Segoe UI, sans-serif`;
  for(const node of map.nodes) {
    ctx.fillStyle=brief?'#2e3c36':node.color;
    ctx.beginPath();ctx.arc(node.x,node.y,spacing*.52,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=brief?'#201d1a':'#f3eddf';
    const label=short(node.title);
    ctx.fillText(label,Math.max(3,Math.min(node.x+spacing,map.width-ctx.measureText(label).width-4)),Math.max(spacing,node.y-spacing*.6));
  }
  return canvas.toDataURL('image/png');
}

// The mask is also a bitmap. There are no secret vertices under the animation.
function mistLayer({width,height,clouds}) {
  const bank = phase => Array.from({length:48},(_,i)=>{
    const x=((i*37+phase)%100)/100, y=((i*61+phase)%103)/103;
    return `<ellipse cx="${width*x}" cy="${height*y}" rx="${width*(.08+i%6*.029)}" ry="${height*(.06+i%4*.026)}" fill="url(#pc-vapor)"/>`;
  }).join('');
  return `<defs>
    <mask id="pc-cloud-cover" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">
      <image href="${clouds}" width="${width}" height="${height}" preserveAspectRatio="none"/>
    </mask>
    <radialGradient id="pc-vapor"><stop stop-color="#b2c5cf" stop-opacity=".24"/>
      <stop offset="1" stop-color="#657899" stop-opacity="0"/></radialGradient></defs>
    <g mask="url(#pc-cloud-cover)" pointer-events="none">
      <g class="pc-mist">${bank(0)}</g><g class="pc-mist reverse">${bank(27)}</g>
    </g>`;
}
