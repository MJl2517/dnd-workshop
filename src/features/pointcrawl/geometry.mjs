const epsilon=1e-6;
const point=(x,y)=>({x,y});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
export const equal=(a,b)=>distance(a,b)<=epsilon;
export const edges=points=>points.map((a,index)=>({a,b:points[(index+1)%points.length],index}));
export const midpoint=(a,b)=>point((a.x+b.x)/2,(a.y+b.y)/2);
const orientation=points=>Math.sign(edges(points).reduce((area,{a,b})=>area+a.x*b.y-b.x*a.y,0));
function side(a,b,p) {
  const determinant=cross(a,b,p);
  return Math.abs(determinant)<=epsilon*distance(a,b)?0:Math.sign(determinant);
}
function projection(p,a,b,clamped=false) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=(dx*(p.x-a.x)+dy*(p.y-a.y))/(dx*dx+dy*dy);
  const u=clamped?Math.max(0,Math.min(1,t)):t;
  return {x:a.x+dx*u,y:a.y+dy*u,t};
}
export function onEdge(p,a,b) {
  if(equal(a,b)) return equal(p,a);
  const nearest=projection(p,a,b,true);
  return distance(p,nearest)<=epsilon;
}
export function intersects(a,b,c,d) {
  return side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0||
    onEdge(c,a,b)||onEdge(d,a,b)||onEdge(a,c,d)||onEdge(b,c,d);
}
export function relation(points,p) {
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const a=points[j],b=points[i];
    if(onEdge(p,a,b)) return 0;
    if((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside?1:-1;
}
export function regionFor(regions,p,previous) {
  const prior=regions.find(region=>region.id===previous);
  if(prior&&relation(prior.points,p)>=0) return prior.id;
  return regions.find(region=>relation(region.points,p)===1)?.id ??
    regions.find(region=>relation(region.points,p)===0)?.id ?? null;
}

function splitEdge(a,b,vertices) {
  const middle=vertices.filter(p=>!equal(p,a)&&!equal(p,b)&&onEdge(p,a,b)).sort((p,q)=>distance(a,p)-distance(a,q));
  return [a,...middle.filter((p,index)=>!index||!equal(p,middle[index-1])),b];
}
function bounds({points}) {
  return {left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),
    top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))};
}
const near=(a,b)=>a.left<=b.right+epsilon&&a.right>=b.left-epsilon&&a.top<=b.bottom+epsilon&&a.bottom>=b.top-epsilon;

function areasOverlap(a,b) {
  const sign=orientation(a)===orientation(b)?1:-1;
  for(const first of edges(a)) for(const second of edges(b)) {
    const {a:p,b:q}=first,{a:r,b:s}=second;
    const pr=side(p,q,r),ps=side(p,q,s);
    if(pr*ps<0&&side(r,s,p)*side(r,s,q)<0) return true;
    if(pr||ps) continue;
    const {t:l}=projection(r,p,q),{t:h}=projection(s,p,q);
    // Collinear overlap is valid only when both interiors lie on opposite sides.
    if(Math.sign(h-l)===sign && (Math.min(1,Math.max(l,h))-Math.max(0,Math.min(l,h)))*distance(p,q)>epsilon) return true;
  }
  const enters=(outline,other)=>edges(outline).some(({a,b})=>{
    const pieces=splitEdge(a,b,other);
    return pieces.slice(1).some((q,i)=>relation(other,midpoint(pieces[i],q))===1);
  });
  return a.some(p=>relation(b,p)===1)||b.some(p=>relation(a,p)===1)||enters(a,b)||enters(b,a);
}

export function overlappingNeighbors(points,regions) {
  const box=bounds({points});
  return regions.filter(row=>near(box,bounds(row))&&areasOverlap(points,row.points));
}

export function conflicts(regions,changed=null) {
  const boxes=regions.map(bounds);
  return regions.flatMap((a,i)=>regions.slice(i+1).flatMap((b,j)=>
    (!changed||changed.has(a.id)||changed.has(b.id))&&near(boxes[i],boxes[i+j+1])&&areasOverlap(a.points,b.points)?[[a,b]]:[]));
}
export const overlapMessage=([a,b])=>'Пересекаются области «'+a.title+'» и «'+b.title+'». Разведите границы.';

export function changedContours(before,after) {
  const old=new Map(before.map(row=>[row.id,JSON.stringify(row.points)]));
  const changed=new Set(after.filter(row=>old.get(row.id)!==JSON.stringify(row.points)).map(row=>row.id));
  const live=new Set(after.map(row=>row.id));
  for(const row of before) if(!live.has(row.id)) changed.add(row.id);
  return changed;
}

function segmented(regions) {
  const boxes=regions.map(bounds);
  return regions.map((region,i)=>{
    const neighbors=regions.flatMap((other,j)=>i!==j&&near(boxes[i],boxes[j])?other.points:[]);
    return {...region,points:edges(region.points).flatMap(({a,b})=>splitEdge(a,b,neighbors).slice(0,-1).map(p=>point(p.x,p.y)))};
  });
}
function edgeKey(a,b) {
  const key=p=>Math.round(p.x/epsilon)+','+Math.round(p.y/epsilon);
  return [key(a),key(b)].sort().join(':');
}

export function sharedBorders(regions) {
  const borders=new Map();
  for(const region of segmented(regions)) for(const {a,b} of edges(region.points)) {
    const key=edgeKey(a,b);
    if(!borders.has(key)) borders.set(key,{a,b,owners:[]});
    borders.get(key).owners.push(region);
  }
  return [...borders.values()];
}

export function linkBorders(regions,edited) {
  return segmented(regions).map((region,index)=>{
    const previous=regions[index];
    if(edited.has(region.id)) return region;
    const editedRegions=regions.filter(other=>edited.has(other.id));
    const points=region.points.filter(p=>previous.points.some(q=>equal(p,q))||
      editedRegions.some(other=>other.points.some(q=>equal(p,q))));
    return {...previous,points};
  });
}

function candidates(regions) {
  return regions.flatMap(region=>edges(region.points)).filter(({a,b})=>!equal(a,b));
}
function nearest(p,segments,radius) {
  let endpoint,endpointGap=radius/2;
  let best,score=radius;
  for(const {a,b} of segments) {
    const q=projection(p,a,b,true);
    const gap=distance(q,p);
    if(gap<=score) {score=gap;best=q;}
    for(const vertex of [a,b]) if(distance(vertex,p)<=endpointGap) {
      endpointGap=distance(vertex,p);endpoint=vertex;
    }
  }
  const chosen=endpoint??best;
  return chosen?point(chosen.x,chosen.y):null;
}
export function snapPoint(p,regions,radius) {
  return nearest(p,candidates(regions),radius) ?? p;
}

function alignment(a,b,borders,radius,fixed=false) {
  if(equal(a,b)) return null;
  let best,score=radius;
  for(const {a:p,b:q} of borders) {
    const u=projection(a,p,q),v=projection(b,p,q);
    const gap=Math.max(distance(a,u),distance(b,v));
    if(gap>score||Math.min(u.t,v.t)>=1||Math.max(u.t,v.t)<=0||
        fixed&&!equal(u,a)||Math.abs(u.t-v.t)*distance(p,q)<distance(a,b)*.9) continue;
    score=gap;best=[point(u.x,u.y),point(v.x,v.y)];
  }
  return best;
}

export function snapContour(points,regions,radius,closed=true) {
  if(points.length<2) return points.map(p=>snapPoint(p,regions,radius));
  const borders=candidates(regions);
  const aligned=new Map();
  for(const {a,b,index} of edges(points).slice(0,closed?points.length:-1)) {
    const offer=alignment(a,b,borders,radius);
    if(!offer) continue;
    const next=(index+1)%points.length;
    if(aligned.has(index)&&!equal(aligned.get(index),offer[0]) || aligned.has(next)&&!equal(aligned.get(next),offer[1])) continue;
    aligned.set(index,offer[0]);aligned.set(next,offer[1]);
  }
  return points.map((p,i)=>aligned.get(i) ?? nearest(p,borders,radius) ?? p);
}

export function insertVertex(regions,id,index) {
  const region=regions.find(row=>row.id===id);
  const {a,b}=edges(region.points)[index];
  const points=[...region.points];
  const vertex=midpoint(a,b);
  points.splice(index+1,0,vertex);
  return {vertex,regions:linkBorders(regions.map(row=>row===region?{...row,points}:row),new Set([id]))};
}

export function moveVertex(regions,id,original,next,radius) {
  const linked=linkBorders(regions,new Set([id]));
  const owners=linked.filter(row=>row.points.some(p=>equal(p,original)));
  const borders=candidates(linked).filter(({a,b})=>!onEdge(original,a,b));
  let snapped=nearest(next,borders,radius);
  if(!snapped) for(const owner of owners) {
    const index=owner.points.findIndex(p=>equal(p,original));
    for(const adjacent of [owner.points.at(index-1),owner.points[(index+1)%owner.points.length]]) {
      const aligned=alignment(adjacent,next,borders,radius,true);
      if(aligned) {snapped=aligned[1];break;}
    }
    if(snapped) break;
  }
  const changed=new Set(owners.map(row=>row.id));
  const moved=linked.map(row=>changed.has(row.id)?{...row,points:row.points.map(p=>equal(p,original)?snapped??next:p)}:row);
  return linkBorders(moved,changed);
}

export function removeVertex(regions,id,vertex) {
  const linked=linkBorders(regions,new Set([id]));
  const owners=linked.filter(row=>row.points.some(p=>equal(p,vertex)));
  const joins=new Set(owners.map(row=>{
    const index=row.points.findIndex(p=>equal(p,vertex));
    return edgeKey(row.points.at(index-1),row.points[(index+1)%row.points.length]);
  }));
  if(joins.size>1) throw new Error('Вершина соединяет разные границы. Сначала перенесите стык.');
  if(owners.some(row=>row.points.length<=3)) throw new Error('У региона должно остаться не меньше трёх вершин.');
  return linked.map(row=>owners.includes(row)?{...row,points:row.points.filter(p=>!equal(p,vertex))}:row);
}
