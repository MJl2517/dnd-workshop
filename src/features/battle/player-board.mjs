import { clockText,WALK_LIMIT } from '../pointcrawl/rules.mjs';
import { drawMap } from '../pointcrawl/drawing.mjs';
import { encode } from '../../renderer/ui/markup.mjs';
import {mapPanelAvailable,paintHub} from '../game-calendar/hub-panels.mjs';

const screen = document.querySelector('.player-screen');
const board = document.querySelector('.player-board');
const slider = document.querySelector('.player-slider-track');
const order = document.querySelector('.player-order-track');
const empty = document.querySelector('.player-empty-panel');
const centerEmpty = document.querySelector('.center-empty');
const art = document.querySelector('#shared-art');
const npcScreen = document.querySelector('#shared-npc');
const neutral = document.querySelector('#player-hub-neutral');
const lobby = document.querySelector('#player-lobby');
const gameReading = document.querySelector('#public-game-time');
const gameDate = document.querySelector('#public-game-date');
const localReading = document.querySelector('#public-local-time');
const fullScreenButton = document.querySelector('#player-fullscreen');
const localClock = new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function paintClocks(reading) {
  gameReading.textContent=reading?.time ?? 'Не задано';
  gameDate.textContent=reading?.label ?? '';
}
function readLocalClock() {
  const now=new Date();
  localReading.textContent=localClock.format(now);
  localReading.dateTime=now.toISOString();
}
readLocalClock();
setInterval(readLocalClock,1000);
window.addEventListener('workshop:game-clock',event=>paintClocks(event.detail));
window.addEventListener('workshop:hub',event=>paintHub(event.detail));
async function setFullscreen(value) {
  try {
    const expanded=await window.travelPlayer.fullscreen(value);
    const label=expanded?'Выйти из полноэкранного режима':'На весь экран';
    fullScreenButton.setAttribute('aria-label',label);
    fullScreenButton.title=label+' · F11';
  } catch {}
}
fullScreenButton.addEventListener('click',()=>setFullscreen());
window.addEventListener('keydown',event=>{
  if(event.key==='F11') {event.preventDefault();setFullscreen();}
  else if(event.key==='Escape') setFullscreen(false);
});
const mapScreen = document.querySelector('#player-pointcrawl');
const clock = document.querySelector('.turn-timer');
const banner = document.querySelector('.initiative-intro-banner');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let snapshot;
let clockInterval;
let introTimeout;
const cards = new Map();
const rows = new Map();
const mountMap=createMapViewer();
let mapSerial,fitViewport;
let mapProjection, departure;
let shownKind;
const mapSize=new ResizeObserver(([entry])=>{
  if(!mapProjection) return;
  const {width,height}=entry.contentRect;
  const {background,current}=mapProjection;
  const scale=Math.min(width/mapProjection.width,height/mapProjection.height);
  if(scale<=0) return;
  fitViewport?.();
  entry.target.innerHTML=drawMap(mapProjection,{background,current,
    labelRatio:Math.max(1,.66/(Math.max(mapProjection.width,mapProjection.height)/1000*scale)),
    partyMinimum:.7/scale,routeOffset:37});
  if(departure) {
    announceArrival(entry.target,departure,mapProjection);
    departure=null;
  }
});
function announceArrival(svg,from,{nodes,routes,current,arrival}) {
  const to=nodes[current], route=routes[arrival.path];
  const move=!reduced.matches && document.body.dataset.hubMotion!=='false';
  const token=svg.querySelector('.pc-party-token');
  let delay=0;
  if(move && token) {
    const reverse=route?.from===current;
    const start=route && nodes[reverse?route.to:route.from];
    // Never draw a guessed shortcut through fog, even for a teleport.
    if(start?.x===from.x && start.y===from.y && (reverse||route.to===current)) {
      const points=[start,...(reverse?[...route.bends].reverse():route.bends),to];
      const lengths=[0];
      points.slice(1).forEach(({x,y},i)=>lengths.push(lengths[i]+Math.hypot(x-points[i].x,y-points[i].y)));
      const total=lengths.at(-1);
      if(total) {
        delay=1500;
        token.animate(points.map(({x,y},i)=>({translate:`${x-to.x}px ${y-to.y}px`,offset:lengths[i]/total})),
          {duration:delay,easing:'ease-in-out'});
      }
    }
    token.animate([{filter:'brightness(1)'},{filter:'brightness(1.7) drop-shadow(0 0 12px #f7c373)'},{filter:'brightness(1)'}],
      {duration:900,delay});
  }
  const caption=document.createElement('div');
  caption.className='pc-arrival';
  caption.setAttribute('role','status');
  for(const [tag,text] of [['small',arrival.region],['strong',to.showName===false?'Прибытие':to.title]]) {
    if(!text) continue;
    const line=document.createElement(tag);
    line.textContent=text;
    caption.append(line);
  }
  mapScreen.append(caption);
  if(move) caption.animate([{opacity:0,translate:'0 8px'},{opacity:1,translate:'0 0',offset:.16},
    {opacity:1,offset:.81},{opacity:0,translate:'0 -5px'}],{duration:4200,delay,fill:'both'}).onfinish=()=>caption.remove();
  else setTimeout(()=>caption.remove(),4200);
}

mapScreen.addEventListener('click',async event=>{
  const choice=event.target.closest('[data-travel-offer]');
  if(!choice || choice.disabled) return;
  const controls=choice.closest('section');
  for(const button of controls.querySelectorAll('button')) button.disabled=true;
  try { await window.travelPlayer.request(choice.dataset.travelOffer); }
  catch {
    const status=mapScreen.querySelector('[data-travel-status]');
    if(status) status.textContent='Переход больше недоступен. Выберите актуальный маршрут.';
    for(const button of controls.querySelectorAll('button')) button.disabled=false;
  }
});

function make(tag, className = '', value = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = value;
  return node;
}

function glyph(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

const tooltip = make('span', 'player-effect-tooltip');
tooltip.setAttribute('role', 'tooltip');
tooltip.id = 'player-effect-tip';
tooltip.hidden = true;
document.body.append(tooltip);
let focusedTip;
let pointedTip;

function lockCombat(locked) {
  screen.inert=Boolean(locked);
  if(locked) {pointedTip=focusedTip=undefined;showTip();}
}
window.addEventListener('workshop:combat-lock',event=>lockCombat(event.detail));

function showTip() {
  const button = pointedTip ?? focusedTip;
  tooltip.hidden = !button?.isConnected;
  if (tooltip.hidden) { tooltip.textContent = ''; return; }
  tooltip.textContent = button.dataset.hint;
  const anchor = button.getBoundingClientRect();
  const bounds = tooltip.getBoundingClientRect();
  tooltip.style.left = Math.max(12, Math.min(innerWidth - bounds.width - 12, anchor.left)) + 'px';
  tooltip.style.top = (anchor.bottom + bounds.height + 8 < innerHeight ?
    anchor.bottom + 8 : Math.max(12, anchor.top - bounds.height - 8)) + 'px';
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !tooltip.hidden) {
    pointedTip = focusedTip = undefined;
    showTip();
  }
});
window.addEventListener('resize', showTip);
reduced.addEventListener('change', ({ matches }) => {
  if (!matches) return;
  for (const animation of board.getAnimations({ subtree: true })) animation.cancel();
  clearTimeout(introTimeout);
  board.classList.remove('intro');
  banner.hidden = true;
});

function effects(values) {
  const section = make('div', 'chip-row player-order-effects');
  for (const effect of values) {
    const hint = [effect.label, effect.hint, effect.end && 'Истекает: ' + effect.end + '.'].filter(Boolean).join(' · ');
    const button = make('button', 'chip player-effect');
    button.type = 'button';
    button.dataset.hint = hint;
    button.setAttribute('aria-label', [effect.label, effect.remaining != null && effect.remaining + ' раундов'].filter(Boolean).join(' · '));
    if (effect.icon) {
      const icon = make('img', 'status-icon');
      icon.src = './statuses/' + effect.icon + '.svg';
      icon.alt = '';
      button.append(icon, make('span', 'player-sr-label', effect.label));
    }
    const label = effect.icon ? effect.remaining != null && effect.remaining + ' р.' :
      effect.label + (effect.remaining != null ? ' · ' + effect.remaining + ' р.' : '');
    if (label) button.append(make('span', '', label));
    button.addEventListener('pointerenter', () => { pointedTip = button; showTip(); });
    button.addEventListener('pointerleave', () => { if (pointedTip === button) pointedTip = undefined; showTip(); });
    button.addEventListener('focus', () => { focusedTip = button; button.setAttribute('aria-describedby', tooltip.id); showTip(); });
    button.addEventListener('blur', () => { if (focusedTip === button) focusedTip = undefined; button.removeAttribute('aria-describedby'); showTip(); });
    section.append(button);
  }
  return section;
}

const roleLabel = { previous: 'Прошлый ход', current: 'Сейчас ходит', next: 'Следующий ход', both: 'Прошлый и следующий ход' };
const conditionClass = { 'Повержен': 'defeated', 'Сбежал': 'escaped', 'Окровавлен': 'bloodied' };

function fighterContent(node, fighter, portrait, compact, slot, number) {
  const state = conditionClass[fighter.condition] ?? '';
  node.classList.toggle('ally', fighter.side === 'ally');
  for (const condition of Object.values(conditionClass)) node.classList.toggle(condition, state === condition);
  node.classList.toggle('concentrating', fighter.effects.some(effect => effect.icon === 'concentrating'));
  const current = fighter.current;
  node.classList.toggle('current', current);
  node.classList.toggle('active', compact && current);
  if (current) node.setAttribute('aria-current', 'step');
  else node.removeAttribute('aria-current');
  if (compact) node.setAttribute('aria-label', fighter.name);
  else node.dataset.slot = slot;
  const signature = JSON.stringify([fighter.name, fighter.initiative, portrait, fighter.condition, fighter.effects,
    fighter.armor, fighter.speeds, fighter.hp, fighter.max, fighter.temp, slot, number]);
  if (signature === node.rendered) return;
  node.rendered = signature;
  const focusedEffect = node.contains(document.activeElement) ? document.activeElement?.dataset.hint : null;
  const visual = make('div', compact ? 'player-order-token empty' : 'player-visual', compact ? fighter.initiative : '');
  if (portrait) {
    const image = make('img', compact ? 'player-order-token' : 'player-token');
    image.src = portrait;
    image.alt = '';
    if (compact) visual.replaceChildren(image);
    else visual.append(image, make('div', 'player-token-init', fighter.initiative));
  } else if (!compact) visual.append(make('div', 'player-init', fighter.initiative));
  const info = make('div', compact ? 'player-order-info' : 'player-info');
  const name = make(compact ? 'h3' : 'h2', '', fighter.name);
  if (!compact) info.append(make('span', 'slide-role', roleLabel[slot]));
  info.append(name);
  const meta = [
    compact && 'Иниц. ' + fighter.initiative, fighter.armor != null && 'КД ' + fighter.armor,
    fighter.speeds, fighter.hp != null && 'Хиты ' + fighter.hp + '/' + fighter.max + (fighter.temp ? ' +' + fighter.temp + ' врем.' : '')
  ].filter(Boolean);
  if (meta.length) info.append(make('p', '', meta.join(' · ')));
  if (fighter.effects.length) info.append(effects(fighter.effects));
  if (fighter.condition) {
    const label = make('span', compact ? 'player-order-badge ' + state : 'chip outcome-chip ' + state, fighter.condition);
    if (state === 'defeated' || state === 'escaped') label.prepend(glyph(state === 'defeated' ? 'death' : 'escape'));
    info.append(label);
  }
  node.replaceChildren(...(state === 'defeated' ? [make('span', 'blood-trail')] : []),
    ...(compact ? [make('span', 'player-order-turn', number)] : []), visual, info);
  if (focusedEffect) Array.from(node.querySelectorAll('button'))
    .find(button => button.dataset.hint === focusedEffect)?.focus({ preventScroll: true });
}

function syncTrack(track, map, items, compact, oldSnapshot) {
  const layout = items.map(({ fighter, slot }) => fighter.key + ':' + (slot ?? '')).join(',');
  const bounds = new Map(track.dataset.layout === layout ? [] :
    [...map].map(([key, node]) => [key, node.getBoundingClientRect()]));
  track.dataset.layout = layout;
  const keys = new Set(items.map(item => item.fighter.key));
  for (const [key, node] of map) {
    if (!keys.has(key)) {
      // A participant can disappear by becoming hidden. Never animate a copy of that identity.
      node.remove();
      map.delete(key);
    }
  }
  for (const [index, item] of items.entries()) {
    const { fighter, slot, number, portrait } = item;
    let node = map.get(fighter.key);
    if (!node) {
      node = make('article', compact ? 'player-order-row' : 'player-card');
      node.dataset.key = fighter.key;
      map.set(fighter.key, node);
    }
    const target = track.children[index + Number(!compact)];
    if (target !== node) track.insertBefore(node, target ?? null);
    node.style.setProperty('--intro-index', index);
    fighterContent(node, fighter, portrait, compact, slot, number);
  }
  if (reduced.matches || !oldSnapshot) return;
  for (const { fighter } of items) {
    const node = map.get(fighter.key);
    const before = bounds.get(fighter.key);
    const after = node.getBoundingClientRect();
    if (before && after.width) {
      const dx = before.x + before.width / 2 - after.x - after.width / 2;
      const dy = before.y + before.height / 2 - after.y - after.height / 2;
      const scale = before.width / after.width;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2 || Math.abs(1 - scale) > .02) {
        node.motion?.cancel();
        node.motion = node.animate([{ translate: dx + 'px ' + dy + 'px', scale: String(scale) },
          { translate: '0 0', scale: '1' }], { duration: compact ? 520 : 420, easing: 'ease' });
      }
    }
    const old = oldSnapshot.fighters.find(row => row.key === fighter.key);
    if (old && old.condition !== fighter.condition && ['Повержен', 'Сбежал'].includes(fighter.condition)) {
      node.animate([{ opacity: 1 }, { opacity: .46 }, { opacity: 1 }], { duration: 460 });
    }
    if (!old || !fighter.impact) continue;
    const delta = fighter.hp == null ? 0 : fighter.hp + (fighter.temp ?? 0) - old.hp - (old.temp ?? 0);
    const hit = fighter.impact;
    node.classList.remove('hp-event', 'damage', 'healing');
    node.querySelector('.floating-hp-event')?.remove();
    void node.offsetWidth;
    node.classList.add('hp-event', hit);
    if (delta) node.append(make('span', 'floating-hp-event ' + hit + (compact ? ' compact' : ''), (delta > 0 ? '+' : '') + delta));
    clearTimeout(node.hitTimeout);
    node.hitTimeout = setTimeout(() => {
      node.classList.remove('hp-event', 'damage', 'healing');
      node.querySelector('.floating-hp-event')?.remove();
    }, 850);
  }
}

function updateClock(value) {
  clearInterval(clockInterval);
  clock.hidden = !value;
  if (!value) return;
  const update = () => {
    const seconds = Math.ceil(Math.max(0, value.paused ?? value.deadline - Date.now()) / 1000);
    clock.textContent = value.unlimited ? 'Ход без лимита' :
      (value.paused != null ? 'Пауза · ' : '') + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  };
  update();
  if (value.deadline) clockInterval = setInterval(update, 250);
}

function showCombat(payload) {
  const old = snapshot;
  snapshot = payload;
  screen.hidden = false;
  art.hidden = true;
  art.removeAttribute('src');
  const list = payload?.fighters ?? [];
  empty.hidden = Boolean(list.length);
  board.hidden = !list.length;
  updateClock(payload?.clock);
  if (!list.length) {
    syncTrack(slider, cards, [], false);
    syncTrack(order, rows, [], true);
    showTip();
    return;
  }
  board.querySelector('.player-order-header strong').textContent = 'Раунд ' + payload.round;
  centerEmpty.hidden = payload.current != null;
  const named = new Map(list.map((fighter, index) => [fighter.key, { fighter, number: index + 1,
    portrait: payload.portraits?.[fighter.portrait] }]));
  const slots = ['previous', 'current', 'next'].filter(slot => named.has(payload[slot]) &&
    !(slot === 'next' && payload.next === payload.previous));
  syncTrack(slider, cards, slots.map(slot => ({
    ...named.get(payload[slot]), slot: slot === 'previous' && payload.next === payload.previous ? 'both' : slot
  })), false, old);
  const pivot = Math.max(0, list.findIndex(fighter => fighter.key === (payload.current ?? payload.next)));
  const start = Math.max(0, Math.min(pivot - 2, list.length - 7));
  syncTrack(order, rows, list.slice(start, start + 7).map(fighter => named.get(fighter.key)), true, old);
  order.style.setProperty('--visible-rows', String(Math.min(7, list.length)));
  if (!old?.fighters.length && !reduced.matches) {
    board.classList.add('intro');
    banner.hidden = false;
    clearTimeout(introTimeout);
    introTimeout = setTimeout(() => { board.classList.remove('intro'); banner.hidden = true; }, 2180);
  }
  showTip();
}

window.addEventListener('workshop:show', event => {
  const { kind, payload, time, hub, map, locked } = event.detail;
  lobby.hidden=kind==='combat';
  lobby.inert=lobby.hidden;
  if(kind==='combat') {
    lockCombat(locked);
    showCombat(payload);
    shownKind=kind;
    return;
  }
  screen.inert=false;
  screen.hidden=true;
  if(snapshot) {
    pointedTip=focusedTip=undefined;
    snapshot=null;
    clearTimeout(introTimeout);
    board.classList.remove('intro');
    banner.hidden=true;
    updateClock(null);
    syncTrack(slider,cards,[],false);
    syncTrack(order,rows,[],true);
    showTip();
  }
  paintHub(hub);
  paintClocks(time);
  if(kind!==shownKind) {document.querySelector('.hub-stage').scrollTop=0;shownKind=kind;}
  if(!map) {document.querySelector('#hub-map-title').textContent='Карта путешествия';mapSize.disconnect();mapScreen.replaceChildren();fitViewport=mapSerial=mapProjection=undefined;}
  mapPanelAvailable(kind==='pointcrawl');
  if(kind==='pointcrawl'&&map.serial!==mapSerial) {
    mapSize.disconnect();
    mapSerial=map.serial;
    const previous=mapProjection?.nodes[mapProjection.current];
    const destination=payload.nodes[payload.current];
    departure=previous && destination && payload.arrival && mapProjection.title===payload.title &&
      (previous.x!==destination.x||previous.y!==destination.y) ? previous : null;
    mapProjection=payload;
    const scroll=mapScreen.parentElement.scrollTop;
    const open=mapScreen.querySelector('details')?.open;
    const {title,width,height,current,background,nodes,regions,events,departures,status}=payload;
    document.querySelector('#hub-map-title').textContent=title;
    const walked=payload.walked;
    mapScreen.innerHTML=`<div class="march-strip" data-overtime="${walked>WALK_LIMIT}">
      <span>Марш</span><strong>${clockText(walked)}</strong>
      <progress aria-label="Марш после долгого отдыха" value="${Math.min(walked,WALK_LIMIT)}" max="${WALK_LIMIT}"></progress>
      <span>${walked>WALK_LIMIT?'Сверх нормы +'+clockText(walked-WALK_LIMIT):'из 8 ч'}</span></div>
      <div class="map-viewport"><svg class="pc-svg" viewBox="0 0 ${width} ${height}" aria-label="Открытая карта"></svg></div>
      <div class="travel-tray">
      <p role="status" data-travel-status>${encode(status ?? '')}</p>
      ${departures?.length?`<section class="pc-departures"><h2>Переход</h2><div>${departures.map(({title,token})=>
        `<button type="button" aria-label="${encode(title)}" data-travel-offer="${encode(token)}">${encode(title)}</button>`).join('')}</div></section>`:''}

      <details ${open?'open':''}><summary>Известные места</summary>${[...regions,...nodes].map(row=>
        `<h2>${encode(row.title)}</h2><p>${encode(row.description)}</p>`).join('')}</details>
      ${events.length?`<section><h2>События · ${events.length}</h2><h3>${encode(events.at(-1).title)}</h3>
        <p>${encode(events.at(-1).body)}</p></section>`:''}</div>`;
    fitViewport=mountMap(mapScreen.querySelector('.map-viewport'),JSON.stringify([hub.key,title,width,height]));
    mapSize.observe(mapScreen.querySelector('svg'));
    mapScreen.parentElement.scrollTop=scroll;
  }
  neutral.hidden=kind==='stock'||kind==='npc';
  const presentation=document.querySelector('#shared-presentation');
  presentation.hidden=!neutral.hidden;
  const detail=neutral.hidden&&typeof payload==='object'?payload:null;
  const copy=document.querySelector('#shared-copy');
  copy.hidden=!detail?.description;
  const paragraph=copy.querySelector('p');
  if(paragraph.textContent!==(detail?.description??'')||copy.querySelector('h2').textContent!==(detail?.name??'')) {
    copy.querySelector('h2').textContent=detail?.name??'';
    paragraph.textContent=detail?.description??'';
    copy.scrollTop=0;
  }
  art.hidden=kind!=='stock';
  if(kind==='stock') {
    const image=detail?.image??payload;
    if(art.getAttribute('src')!==image) art.src=image;
  }
  else art.removeAttribute('src');
  npcScreen.hidden=kind!=='npc';
  const portrait=npcScreen.querySelector('img');
  if(kind==='npc') {
    npcScreen.querySelector('figcaption').textContent=payload.name;
    if(payload.image&&portrait.getAttribute('src')!==payload.image) portrait.src=payload.image;
    portrait.hidden=!payload.image;
  } else {
    npcScreen.querySelector('figcaption').textContent='';
    portrait.hidden=true;
  }
  if(portrait.hidden) portrait.removeAttribute('src');
});
