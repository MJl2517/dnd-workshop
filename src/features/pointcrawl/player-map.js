'use strict';
// A local viewport over the already public drawing. Fractions survive panel resize and live updates.
function createMapViewer() {
  let scene, zoom=1, x=0, y=0;
  return function mount(frame,key) {
    if(scene!==key) {scene=key;zoom=1;x=y=0;}
    const drawing=frame.firstElementChild;
    const pointers=new Map();
    frame.tabIndex=0;
    frame.setAttribute('aria-label','Карта. Плюс и минус — масштаб, стрелки — перемещение, ноль — вся карта');
    frame.insertAdjacentHTML('beforeend',`<div class="map-tools">
      <button type="button" aria-label="Уменьшить карту" title="Уменьшить">−</button>
      <button type="button" aria-label="Показать карту целиком" title="Показать целиком (0)"></button>
      <button type="button" aria-label="Увеличить карту" title="Увеличить">+</button></div>`);
    const [minus,reset,plus]=frame.querySelectorAll('.map-tools button');
    function move(factor=1, ax=.5, ay=.5, dx=0, dy=0) {
      if(frame.closest('[inert]')) return;
      const next=Math.min(8,Math.max(1,zoom*factor));
      // SVG meet can leave empty margins. Clamp to the painted area, keeping smaller axes centred.
      const box=drawing.viewBox?.baseVal;
      const ratio=box&&frame.clientWidth ? box.width*frame.clientHeight/(box.height*frame.clientWidth) : 1;
      function bound(value,extent) {
        const centre=(1-next)/2;
        const radius=Math.max(0,next*Math.min(1,extent)-1)/2;
        return Math.max(centre-radius,Math.min(centre+radius,value));
      }
      x=bound(ax+(x-ax)*next/zoom+dx,ratio);
      y=bound(ay+(y-ay)*next/zoom+dy,1/ratio);
      zoom=next;
      drawing.style.transform=`translate(${x*100}%,${y*100}%) scale(${zoom})`;
      reset.textContent=Math.round(zoom*100)+'%';
      frame.classList.toggle('zoomed',zoom>1);
    }
    move();
    minus.onclick=()=>move(.8);
    plus.onclick=()=>move(1.25);
    reset.onclick=()=>move(0);
    frame.onkeydown=e=>{
      if(e.target!==frame||e.ctrlKey||e.metaKey||e.altKey) return;
      const step={ArrowLeft:[.1,0],ArrowRight:[-.1,0],ArrowDown:[0,-.1],ArrowUp:[0,.1]}[e.key];
      if(step) move(1,.5,.5,...step);
      else if(['+','=','-','0'].includes(e.key)) move(e.key==='0'?0:e.key==='-'?.8:1.25);
      else return;
      e.preventDefault();
    };
    frame.addEventListener('wheel',e=>{
      if(e.ctrlKey||e.metaKey||!e.deltaY||e.target.closest('.map-tools')) return;
      e.preventDefault();
      const rect=frame.getBoundingClientRect();
      move(Math.exp(-Math.sign(e.deltaY)*.18),(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height);
    },{passive:false});
    function gesture() {
      const [a,b=a]=pointers.values();
      return {x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,
        span:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
    }
    frame.onpointerdown=e=>{
      if(e.target.closest('.map-tools')||![0,2].includes(e.button)||pointers.size>=2) return;
      frame.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,e);
      frame.classList.add('panning');
    };
    frame.oncontextmenu=e=>e.preventDefault();
    frame.onpointermove=e=>{
      if(!pointers.has(e.pointerId)) return;
      const a=gesture(), rect=frame.getBoundingClientRect();
      pointers.set(e.pointerId,e);
      const b=gesture();
      move(a.span?b.span/a.span:1,(a.x-rect.left)/rect.width,(a.y-rect.top)/rect.height,
        (b.x-a.x)/rect.width,(b.y-a.y)/rect.height);
    };
    frame.onpointerup=frame.onpointercancel=frame.onlostpointercapture=e=>{
      pointers.delete(e.pointerId);
      if(!pointers.size) frame.classList.remove('panning');
    };
    return move;
  };
}
