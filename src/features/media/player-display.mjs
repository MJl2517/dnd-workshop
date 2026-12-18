import { BrowserWindow } from 'electron';
import { fileURLToPath } from 'node:url';
import { imageDataUrl } from '../context-cards/local-cover.mjs';
import { publicCombat } from '../battle/public-view.mjs';

const documentUrl = new URL('../battle/player-board.html', import.meta.url);
const documentPath = fileURLToPath(documentUrl);
const preload = fileURLToPath(new URL('../pointcrawl/player-preload.cjs', import.meta.url));

export function playerDisplay(owner) {
  let player;
  let ready;
  let active;
  let time=null;
  let hub,invitation=null;
  let panelKey=crypto.randomUUID();
  let map;
  const media={};
  let foreground;
  let combat;
  let controls={};
  let mapSerial=0;
  let revision = 0;
  let fight;
  let number = 0;
  const roster = new Map();
  const matches = (kind, id) => active?.kind === kind && active.id === id;

  const on=(id,fallback=true)=>!controls[id]?.removed&&(controls[id]?.visible ?? fallback);
  const locked=id=>controls[id]?.locked===true;
  const presentingBattle=()=>Boolean(combat&&on('combat'));
  const presentingMedia=()=>foreground&&media[foreground]&&on(foreground);
  const layout=()=>hub?.layout;

  function modules() {
    const combatShown=presentingBattle();
    const medium=presentingMedia() ? foreground : null;
    const rows=[
      ['quests',Boolean(hub?.quests.length),on('quests',layout()?.showQuests),layout()?.panels.quests.hidden],
      ...(hub?.supplies?[['supplies',true,on('supplies'),layout().panels.supplies.hidden]]:[]),
      ['map',Boolean(map),on('map'),layout()?.panels.map.hidden],
      ['calendar',Boolean(hub?.calendar),on('calendar',layout()?.showCalendar),layout()?.panels.calendar.hidden],
      ['clock',Boolean(hub?.hasCampaign),on('clock',layout()?.showClock)],
      ['npc',Boolean(media.npc),on('npc')],
      ['stock',Boolean(media.stock),on('stock')],
      ['combat',Boolean(combat),on('combat')]
    ];
    return rows.map(([id,available,enabled,locallyHidden])=>{
      let state='empty';
      if(available) {
        if(controls[id]?.removed) state='removed';
        else if(!enabled||locallyHidden) state='hidden';
        else if(id!=='combat'&&combatShown) state='combat';
        else if((id==='map'&&medium)||(['npc','stock'].includes(id)&&id!==medium)) state='behind';
        else state='shown';
      }
      return {id,state,locked:locked(id),locallyHidden:Boolean(locallyHidden)};
    });
  }
  function status() {
    return active ? {...active,hasMap:Boolean(map),modules:modules()} : null;
  }
  function report() {
    if (!owner.isDestroyed() && !owner.webContents.isDestroyed()) {
      owner.webContents.send('workshop:player-display',status());
    }
  }

  function closeWindow() {
    if (player && !player.isDestroyed()) player.close();
  }

  const isPlayer = event => player && !player.isDestroyed() && event.sender===player.webContents &&
    event.senderFrame===player.webContents.mainFrame && event.senderFrame.url===documentUrl.href;
  const deliver=(target,name,data)=>target.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent('${name}', { detail: ${JSON.stringify(data)} }))`);
  function hubSnapshot() {
    const showQuests=hub.hasCampaign&&on('quests',layout().showQuests);
    return {invitation,key:panelKey,layout:{...layout(),showQuests,showClock:hub.hasCampaign&&on('clock',layout().showClock)},
      calendar:on('calendar',layout().showCalendar)?hub.calendar:null,
      supplies:on('supplies')?hub.supplies:null,
      locks:{supplies:locked('supplies'),calendar:locked('calendar'),map:locked('map'),quests:locked('quests')},quests:showQuests?hub.quests:[]};
  }

  async function show(kind, id, payload, raise = true) {
    if (!player || player.isDestroyed()) {
      const created = new BrowserWindow({ width: 900, height: 660, show: false, title: 'Экран игроков',
        backgroundColor: '#120f0c', autoHideMenuBar: true,
        webPreferences: { partition: 'workshop-player-display', preload, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      created.webContents.on('will-navigate', event => event.preventDefault());
      created.on('closed', () => {
        if (player !== created) return;
        player = undefined;
        active = undefined;
        roster.clear();
        revision++;
        report();
      });
      player = created;
      ready = created.loadFile(documentPath);
    }
    const target = player;
    const request = ++revision;
    const current = () => request === revision && !target.isDestroyed();
    active = { kind, id };
    try {
      await ready;
      if (!current()) return;
      await deliver(target,'workshop:show',kind==='combat'?{kind,payload,locked:locked('combat')}:
        {kind,payload,time,hub:hubSnapshot(),map:map?{serial:map.serial}:null});
      if (current()) {
        if(raise&&!target.isVisible()) target.show();
        report();
      }
    } catch (error) {
      if (!current()) return;
      closeWindow();
      throw error;
    }
  }

  function project(battle, readPortrait) {
    if (fight !== battle.id) {
      fight = battle.id;
      roster.clear();
    }
    const keys = new Map();
    const snapshot = publicCombat(battle, readPortrait, id => {
      const entry = roster.get(id);
      const key = entry?.key ?? String(++number);
      keys.set(id, { key });
      return key;
    });
    const output = new Map(snapshot.fighters.map(row => [row.key, row]));
    for (const fighter of battle.order) {
      const entry = keys.get(fighter.id);
      if (!entry || !Number.isFinite(fighter.hp)) continue;
      entry.vital = fighter.hp + (fighter.temp ?? 0);
      const initial = roster.get(fighter.id)?.vital;
      if (initial != null && initial !== entry.vital) {
        output.get(entry.key).impact = entry.vital < initial ? 'damage' : 'healing';
      }
    }
    roster.clear();
    for (const [id, entry] of keys) roster.set(id, entry);
    return snapshot;
  }

  function restore(raise=false) {
    if(!raise&&(!player||player.isDestroyed())) return;
    if(presentingBattle()) return show('combat',combat.id,combat.payload,raise);
    if(presentingMedia()) return show(foreground,media[foreground].id,media[foreground].payload,raise);
    if(map&&on('map')) return show('pointcrawl',map.id,map.payload,raise);
    return show('hub',null,null,raise);
  }
  function remove(kind) {
    if(kind==='combat') {combat=undefined;roster.clear();}
    else if(kind==='map') map=undefined;
    else if(kind==='npc'||kind==='stock') {
      delete media[kind];
      if(foreground===kind) foreground=undefined;
    } else {
      controls[kind]={removed:true};
      return;
    }
    delete controls[kind];
  }
  function restoreLobby(raise=false) {
    if(presentingBattle()&&matches('combat',combat.id)) {report();return;}
    return restore(raise);
  }
  function showMap(id,payload) {
    foreground=undefined;
    map={id,payload,serial:++mapSerial};
    controls.map={...controls.map,visible:true};
    return restoreLobby(true);
  }
  function beginCombat(id,battle,readPortrait) {
    controls.combat={...controls.combat,visible:true};
    combat={id,payload:project(battle,readPortrait)};
    return restore(true);
  }

  owner.on('closed', closeWindow);
  return {
    status,
    open() {
      if(player&&!player.isDestroyed()) {player.show();report();return;}
      return restore(true);
    },
    hide() {
      if(active?.kind==='combat') remove('combat');
      else if(active?.kind==='pointcrawl') controls.map={...controls.map,visible:false};
      else if(presentingMedia()) controls[foreground]={...controls[foreground],visible:false};
      return restore();
    },
    setTime(next) {
      if(time?.label===next?.label && time?.time===next?.time) return;
      time=next;
      const target=player;
      if(target&&!target.isDestroyed()&&active?.kind!=='combat') return ready.then(()=>{
        if(target===player&&!target.isDestroyed()&&active?.kind!=='combat') return deliver(target,'workshop:game-clock',time);
      });
    },
    setHub(next) {
      if(!next.supplies)delete controls.supplies;
      if(hub&&hub.layout.showCalendar!==next.layout.showCalendar) delete controls.calendar;
      hub=next;
      report();
      const target=player;
      if(target&&!target.isDestroyed()&&active?.kind!=='combat') return ready.then(()=>{
        if(target===player&&!target.isDestroyed()&&active?.kind!=='combat') return deliver(target,'workshop:hub',hubSnapshot());
      });
    },
    changeCampaign(next,nextHub) {
      invitation=null;
      time=next;
      hub=nextHub;
      map=foreground=combat=undefined;
      delete media.npc;
      delete media.stock;
      controls={};
      panelKey=crypto.randomUUID();
      roster.clear();
      return restore();
    },
    async invitation(value){
      invitation=value;
      const target=player;
      if(!target||target.isDestroyed()||active?.kind==='combat') return;
      await ready;
      if(target===player&&!target.isDestroyed()) await deliver(target,'workshop:hub',hubSnapshot());
    },
    roomBattle(){
      if(active?.kind!=='combat'||!presentingBattle())return null;
      const {round,fighters,previous,current,next,portraits}=combat.payload;
      return {round,previous,current,next,portraits,fighters:fighters.map(({impact,effects,...publicRow})=>({
        ...publicRow, effects:effects.map(({icon,label,remaining})=>({icon,label,remaining}))
      }))};
    },
    roomMap(){
      if(active?.kind!=='pointcrawl'||!map||!on('map')||hub.layout.panels.map.hidden) return;
      return {...map,locked:locked('map')||hub.layout.panels.map.collapsed};
    },
    primaryMap:()=>map?.id,
    retainMap(id) {
      if(!map||map.id===id) return;
      remove('map');
      if(active?.kind==='pointcrawl') return restore();
      report();
    },
    fullscreen(event,value) {
      if(!isPlayer(event) || (value!==undefined && typeof value!=='boolean')) throw new Error('Экран игроков недоступен.');
      const fullscreen=value ?? !player.isFullScreen();
      player.setFullScreen(fullscreen);
      return fullscreen;
    },
    acceptsPanel(event,key,panel) {
      if(!isPlayer(event)||key!==panelKey||active?.kind==='combat') return false;
      if(panel==='reset') return !locked('supplies')&&!locked('quests')&&!locked('map')&&!locked('calendar');
      return !locked(panel)&&((panel==='map'&&active?.kind==='pointcrawl')||
        (panel==='supplies'&&on('supplies')&&Boolean(hub.supplies))||
        (panel==='calendar'&&on('calendar',layout().showCalendar)&&Boolean(hub.calendar))||
        (panel==='quests'&&on('quests',layout().showQuests)&&hub.quests.length>0));
    },
    control(id,command) {
      const row=modules().find(row=>row.id===id);
      if(!active||!row||row.state==='empty') throw new Error('Этот модуль ещё не опубликован.');
      if(command==='remove') remove(id);
      else if(command==='lock'||command==='unlock') controls[id]={...controls[id],locked:command==='lock'};
      else if(command==='show'||command==='hide') {
        controls[id]={...controls[id],removed:false,visible:command==='show'};
        if(command==='show'&&id==='map') foreground=undefined;
        if(command==='show'&&(id==='npc'||id==='stock')) foreground=id;
      } else throw new Error('Неизвестная команда показа.');
      if(id==='combat') {
        if((command==='lock'||command==='unlock')&&matches('combat',combat?.id)) {
          report();
          return deliver(player,'workshop:combat-lock',locked('combat'));
        }
        return restore();
      }
      return restoreLobby();
    },
    isShowing: matches,
    acceptsMapRequest(event,id) {
      const {hidden,collapsed}=hub.layout.panels.map;
      return !hidden&&!collapsed&&!locked('map')&&matches('pointcrawl',id)&&isPlayer(event);
    },
    close(kind,id) {
      if(kind==='combat'&&combat?.id===id) {remove(kind);return restore();}
      if(media[kind]?.id!==id) return;
      remove(kind);
      return restoreLobby();
    },
    async toggle(kind, id, bytes, name, description) {
      if (matches(kind,id)) {controls[kind]={...controls[kind],visible:false};return restore();}
      if (!bytes && (kind!=='npc'||!name)) throw new Error('Изображение недоступно.');
      const image=imageDataUrl(bytes);
      media[kind]={id,payload:name?{name,image,...(description?{description}:{})}:image};
      controls[kind]={...controls[kind],visible:true};
      foreground=kind;
      return restoreLobby(true);
    },
    toggleCombat(id, battle, readPortrait) {
      if (matches('combat',id)) {remove('combat');return restore();}
      return beginCombat(id,battle,readPortrait);
    },
    startCombat(id,battle,readPortrait) {
      if(player&&!player.isDestroyed()&&player.isVisible()) return beginCombat(id,battle,readPortrait);
    },
    refreshCombat(id, battle, readPortrait) {
      if(combat?.id!==id) return;
      combat={id,payload:project(battle,readPortrait)};
      if(presentingBattle()) return restore(!player?.isVisible());
    },
    toggleMap(id, payload) {
      if(matches('pointcrawl',id)) {controls.map={...controls.map,visible:false};return restore();}
      return showMap(id,payload);
    },
    returnMap(id) {
      if(map?.id!==id) throw new Error('Сначала покажите карту текущего путешествия.');
      foreground=undefined;
      controls.map={...controls.map,visible:true};
      return restoreLobby(true);
    },
    refreshMap(id,payload) {
      if(map?.id!==id) return;
      map={id,payload,serial:++mapSerial};
      if(matches('pointcrawl',id)) return restore();
    }
  };
}
