import {personalSheet,sheetUpdates} from './personal.mjs';
import {publicPartyReport} from '../workshop/party-stats.mjs';
import {publicSupplies} from '../supplies/model.mjs';
import {createReferenceService} from '../../electron/reference-api.mjs';
import {roomExchanges} from './exchanges.mjs';
import {initiativeModes,initiativeRoll} from '../battle/initiative.mjs';
import {createHash} from 'node:crypto';
import {listen,code,key,invite,interfaces} from './server.mjs';
import {selection} from '../campaigns/context.mjs';
import {publicGameTime} from '../game-calendar/model.mjs';
import {publicQuests} from '../quests/model.mjs';
import {npcCatalog} from '../npcs/model.mjs';
import {activeScene,publicDepartures,readyActors,nodeAt,regionAt,canForage} from '../pointcrawl/journey.mjs';
import {allowedPaces,paceNames,terrains} from '../pointcrawl/rules.mjs';

const labels={route:'Переход',search:'Поиск локаций',forage:'Пропитание',navigation:'Навигация',rest:'Долгий отдых',short:'Короткий отдых'};
const jpeg=bytes=>bytes?'data:image/jpeg;base64,'+Buffer.from(bytes).toString('base64'):null;
function check(ok){if(!ok) throw Error('Действие устарело или недоступно. Обновите комнату.');}
function integer(n,min,max){check(Number.isInteger(n)&&n>=min&&n<=max);return n;}

export function gameRoom(owner,read,db,display,portraits,commit){
  let room,opening=false;
  const swaps=roomExchanges(pair=>owner.webContents.send('workshop:room-exchange',pair));
  const accounts=()=>db.accounts(read().context.campaign).filter(row=>row.active);
  const profile=()=>read().profiles[read().context.campaign];
  const party=()=> (profile()?.party??[]).filter(hero=>profile().partyDetails?.[hero.id]?.present!==false);
  const notify=()=>{if(!owner.isDestroyed()) owner.webContents.send('workshop:room-update');};
  function stop(){
    const old=room;
    swaps.close(old?.prep?.id);
    room=null;
    old?.server.close();
    if(old&&!owner.isDestroyed()) display.invitation(null).catch(()=>{});
    notify();
  }
  owner.on('closed',stop);
  owner.webContents.on('did-start-loading',()=>{
    if(!room?.prep)return;
    swaps.close(room.prep.id);
    room.prep=null;
  });
  function clean(){
    if(!room) return;
    if(room.campaign!==read().context.campaign) return stop();
    for(const [token,user] of room.users) {
      if(!party().some(row=>row.id===user.hero)||(!user.approved&&Date.now()-user.seen>300000)) {
        room.users.delete(token);
        if(room.guide===user.id) room.guide=null;
        notify();
      }
    }
  }
  const catalog=()=>npcCatalog(read()).filter(n=>n.encountered);
  const materials=()=>[...(profile().scenes??[]),...(profile().items??[])].filter(r=>r.artIds?.length);
  function travel(){
    const j=profile()?.pointcrawl;
    const screen=display.roomMap();
    if(!screen||!j||screen.id!==activeScene(j)) return;
    const map=selection(read()).setting.travelScenes?.find(row=>row.id===screen.id);
    if(!map||screen.payload.current===null) return;
    const from=nodeAt(map,j.positions[map.id]);
    const options=publicDepartures(map,j).map(item=>{
      const edge=map.routes.find(row=>row.id===item.routeId), end=nodeAt(map,item.to);
      const local=from.regionId&&from.regionId===end.regionId;
      const paces=local?['normal']:allowedPaces(regionAt(map,end)??terrains.forest,edge.road,j.movement);
      return {...item,paces};
    });
    return {map,j,options,screen};
  }
  function allowed(user,t){
    if(!user.approved||room.locked||!t||t.screen.locked||t.j.pending) return [];
    if(t.j.active) return t.j.active.phase==='camp'&&!room.blocked.has('rest')?['rest']:[];
    const actions=['rest','short'];
    if(readyActors(profile()).some(a=>a.id===user.hero)) {
      actions.push('navigation','search');
      if(canForage(t.j,user.hero)) actions.push('forage');
    }
    if(t.options.length&&(!room.guide||user.id===room.guide)) actions.push('route');
    return actions.filter(a=>!room.blocked.has(a));
  }
  function validate(user,proposal){
    const t=travel(),kind=proposal.kind;
    check(allowed(user,t).includes(kind)&&!room.blocked.has(kind)&&proposal.rev===t.j.revision&&proposal.scene===t.map.id);
    if(kind==='route'){
      const option=t.options[proposal.index];
      check(Number.isInteger(proposal.index)&&option?.paces.includes(proposal.pace)&&option.routeId===proposal.edge);
      return option;
    }
  }
  function propose(user,a){
    const t=travel();
    check(!user.request&&t&&a.rev===t.j.revision&&a.scene===room.sceneKey&&room.scene===t.map.id);
    const p={id:key(),kind:a.kind,rev:a.rev,scene:t.map.id};
    check(Object.hasOwn(labels,p.kind)&&typeof p.kind==='string');
    p.label=labels[p.kind];
    if(p.kind==='route'){
      p.index=integer(a.index,0,t.options.length-1);
      const option=t.options[p.index];
      p.edge=option.routeId;
      p.pace=a.pace;
      check(option.paces.includes(p.pace));
      p.label+=' · '+option.title+' · '+paceNames[p.pace];
    }else if(!['rest','short'].includes(p.kind)){
      p.row={id:user.hero,total:integer(a.total,-100,200)};
      p.label+=' · итог '+p.row.total;
      if(p.kind==='forage'){
        Object.assign(p.row,{food:integer(a.food,1,6),water:integer(a.water,1,6),wisdom:integer(a.wisdom,-10,20)});
        p.label+=' · еда '+p.row.food+' · вода '+p.row.water+' · Мдр '+p.row.wisdom;
      }
    }
    validate(user,p);
    user.request=p;
    user.result='Заявка у мастера';
    notify();
  }
  function accept(user){
    const p=user.request, option=validate(user,p);
    const action={type:'pointcrawl-journey',campaignId:room.campaign,mapId:p.scene,revision:p.rev,command:p.kind};
    let batch=[user];
    if(option) Object.assign(action,{command:'request',source:'players',routeId:option.routeId,to:option.to,pace:p.pace});
    else if(['rest','short'].includes(p.kind)){
      const members=profile().pointcrawl.active?.members??readyActors(profile());
      Object.assign(action,{command:'rest',long:p.kind==='rest',seconds:p.kind==='rest'?28800:3600,confirmed:members.map(m=>m.id)});
    }else if(p.kind==='navigation') Object.assign(action,{actor:user.hero,total:p.row.total});
    else {
      batch=[...room.users.values()].filter(u=>u.request?.kind===p.kind);
      batch.forEach(u=>validate(u,u.request));
      action.rows=batch.map(u=>u.request.row);
    }
    commit(action);
    for(const u of batch){u.request=null;u.result=option?'Передано мастеру на подтверждение перехода':'Принято мастером';}
  }
  function reconcile(){
    clean();
    if(!room) return;
    if(room.prep) swaps.update(room.prep.id,room.prep.candidates,[...room.users.values()]);
    for(const u of room.users.values()) if(u.request){
      try{validate(u,u.request);}catch{u.request=null;u.result='Условия изменились. Подайте заявку заново.';notify();}
    }
  }
  // Keep the large bitmap and portraits out of unchanged polling responses.
  function snapshot(user,a){
    const t=travel(), state=read(), {campaign,setting}=selection(state);
    if(room.scene!==t?.map.id){room.scene=t?.map.id;room.sceneKey=key();}
    // The player window can change without a database write.
    const displayState=display.status();
    const shown=displayState?.kind==='npc'?displayState.id:null;
    const signature=[state,shown,room.version,t?.screen.payload,t?.screen.locked];
    if(signature.some((v,i)=>v!==room.signature?.[i])){

      const {background,nodes,current,width,height,routes,status,walked,title}=t?.screen.payload??{};
      const activeParty=party();
      const group=activeParty.map(({id,name,level,characterClass})=>({name,level,characterClass,photo:portraits.read(profile().partyDetails?.[id]?.portraitId)}));
      const npcs=npcCatalog(state)
        .filter(npc=>npc.id===shown || npc.pinned || (room.npcs && npc.encountered))
        .sort((a,b)=>Number(b.id===shown)-Number(a.id===shown))
        .map(({name,id})=>({name,photo:jpeg(db.readNpcPortrait(id,true))}));
      const arts=materials().filter(r=>room.shared.has(r.id)).map(r=>({name:r.title,photos:r.artIds.filter(id=>db.stockItem(id,setting.id,campaign.id)).map(id=>jpeg(db.stockImage(id,true)))}));
      const quests=publicQuests(profile()).map(({title,description,tasks,progress,timing})=>({title,description,tasks,progress,timing}));
      room.snapshot={supplies:publicSupplies(profile()),version:key(),campaign:campaign.name,cover:jpeg(db.readCover('campaign',campaign.id,true)),time:publicGameTime(profile()),group,report:publicPartyReport(activeParty,profile().partyDetails),npcs,arts,quests,
        travel:t?{scene:room.sceneKey,rev:t.j.revision,title,walked,status,background,width,height,current,
          nodes:nodes.map(({title,x,y,showName})=>({title:showName===false?'Локация':title,x,y})),
          routes:routes.map(({from,to,bends})=>({from,to,bends})),
          options:t.options.map(({title,paces})=>({title,paces}))}:null};
      room.signature=signature;
    }
    // Never put owner-specific permissions in the shared map snapshot.
    const slot=room.prep?.slots.get(user.hero);
    const initiative=slot?{ticket:slot.ticket,mode:initiativeModes[slot.mode],bonus:slot.bonus,roll:slot.roll}:null;
    const battle=display.roomBattle();
    // Send only the current public gallery, once per change and per phone.
    const pictures=battle?.portraits ?? [];
    if(!room.pictures || room.pictures.length!==pictures.length ||
      pictures.some((url,index)=>url!==room.pictures[index])){
      room.pictures=pictures;
      room.gallery=key();
    }
    if(battle && a.gallery===room.gallery)delete battle.portraits;
    return {accountName:user.name,legacyKey:user.legacyKey,
      privateEntries:a.edition===room.edition&&a.journalKey===user.journalKey?null:user.privateEntries,
      battle,gallery:room.gallery,initiative,exchange:swaps.view(user),journalKey:user.journalKey,edition:room.edition,
      entries:a.edition===room.edition&&a.journalKey===user.journalKey?null:
        room.entries.map(({id,author,hero,body})=>({id,author,body,mine:hero===user.account})),
      approved:true,me:party().find(h=>h.id===user.hero).name,actions:allowed(user,t),
      pending:!!user.request,result:user.result,guide:room.guide===user.id,
      data:a.version===room.snapshot.version?null:room.snapshot};
  }
  function dispatch(a,token){
    reconcile();
    if(!room) return;
    if(a.type==='join'){
      if(a.pin!==room.pin) return;
      const taken=[...room.users.values()];
      const free=accounts().filter(account=>!taken.some(u=>u.account===account.id));
      if(!a.account)return {accounts:free.map(({id,name})=>({id,name}))};
      const account=free.find(row=>row.id===a.account);
      if(!account)return {unavailable:true};
      const heroes=party().filter(hero=>!taken.some(u=>u.hero===hero.id)).map(({name,id})=>{
        if(!room.aliases.has(id))room.aliases.set(id,key());
        return {name,id:room.aliases.get(id)};
      });
      if(!a.hero)return {heroes};
      if(!heroes.some(h=>h.id===a.hero)||room.users.size>=24)return {unavailable:true};
      const session=key();
      const hero=party().find(h=>room.aliases.get(h.id)===a.hero).id;
      room.users.set(session,{id:key(),name:account.name,account:account.id,hero,seen:Date.now(),approved:false});
      notify();
      return {session};
    }
    const user=room.users.get(token);
    if(!user) return;
    if(a.type==='leave'){
      room.users.delete(token);
      if(room.guide===user.id)room.guide=null;
      notify();
      return {left:true};
    }
    user.seen=Date.now();
    if(!user.approved) return {approved:false};
    if(a.type==='my-sheet')return {sheet:personalSheet(profile(),user.hero)};
    if(['sheet-preview','sheet-confirm','sheet-cancel'].includes(a.type)){
      const active=room,hero=user.hero;
      const valid=()=>room===active&&active.users.get(token)===user&&user.approved&&user.hero===hero&&
        active.campaign===read().context.campaign&&party().some(m=>m.id===hero);
      user.sheets??=sheetUpdates(profile,id=>db.readSheetUrl(active.campaign,id),
        plan=>commit({type:'apply-party-json',campaignId:active.campaign},plan));
      return user.sheets(a,hero,valid);
    }
    if(a.type==='reference'){
      // The catalogue cannot be used to pass an arbitrary sheet URL.
      let request={type:'search',query:a.query};
      if(a.slug) request={type:'detail',category:a.category,slug:a.slug};
      else if(a.category) request={type:'list',category:a.category,query:a.query,page:a.page,source:a.source};
      user.reference??=createReferenceService();
      const active=room;
      return user.reference(request).then(result=>{
        if(room!==active||active.users.get(token)!==user)return;
        if(!result)return {retry:true};
        const {creature,...publicData}=result;
        return publicData;
      }).catch(()=>({retry:true}));
    }
    if(['exchange-request','exchange-accept','exchange-reject','exchange-cancel'].includes(a.type)){
      check(swaps.act(user,a));
    }else if(a.type==='roll'){
      // The phone supplies only its one-use ticket. All dice and modifiers come from the GM.
      const slot=room.prep?.slots.get(user.hero);
      check(slot&&a.ticket===slot.ticket&&!slot.roll);
      slot.roll=initiativeRoll(slot.bonus,slot.mode,slot.alwaysReady);
      owner.webContents.send('workshop:room-roll',{phase:room.prep.id,id:slot.id,mode:slot.mode,roll:slot.roll});
    }else if(a.type==='write'||a.type==='erase'){
      check(a.journalKey===user.journalKey);
      const personal=a.personal===true;
      const rows=personal?user.privateEntries:room.entries;
      const old=rows.find(row=>row.id===a.id);
      if(a.id!==undefined)check(old&&(personal||old.hero===user.account)&&old.body===a.previous);
      if(a.type==='erase'){
        check(old);
        if(personal)db.deletePrivate(old.id,user.account);
        else db.removeEntry(old.id,room.campaign,user.account);
      }else{
        check(typeof a.body==='string'&&a.body.trim()&&a.body.length<=1500);
        check(old||rows.length<100);
        if(personal)db.savePrivate(old?.id??key(),user.account,a.body.trim());
        else db.writeEntry(old?.id??key(),room.campaign,user.account,user.name,a.body.trim());
      }
      refreshEntries(personal?user.account:null);
    }else if(a.type==='request') propose(user,a);
    else if(a.type==='withdraw') {user.request=null;user.result='Отозвано';notify();}
    else check(a.type==='sync');
    return snapshot(user,a);
  }
  function refreshEntries(account){
    if(room){
      if(account===null)room.entries=db.roomEntries(room.campaign);
      else for(const player of room.users.values()){
        if(player.approved&&player.account===account) player.privateEntries=db.privateEntries(account);
      }
      room.edition=key();
    }
    notify();
  }
  function status(){
    reconcile();
    const disabled=db.accounts(read().context.campaign).filter(row=>!row.active);
    if(!room) return {interfaces:interfaces(),accounts:accounts(),disabled};
    return {running:true,disabled,accounts:accounts(),ip:room.server.ip,domain:room.server.alias,pin:room.pin,show:room.show,locked:room.locked,
      npcs:room.npcs,npcCount:catalog().length,guide:room.guide,labels,blocked:[...room.blocked],
      materials:materials().map(r=>({name:r.title,id:r.id,shared:room.shared.has(r.id)})),
      heroes:party().map(({name,id})=>({name,id})),
      users:[...room.users.values()].map(({name,id,hero,approved,request,seen})=>({name,id,hero,approved,request,online:Date.now()-seen<15000}))};
  }
  async function invitation(mode){
    const target=room;
    if(mode) {
      check(display.status()?.kind!=='combat');
      await display.open();
    }
    if(room!==target) return;
    target.show=mode;
    await display.invitation(mode?invite(mode==='domain'?target.server.alias:target.server.ip,target.pin):null);
  }
  async function handle(a){
    reconcile();
    if(a.type==='status') return status();
    check(profile()&&a.campaign===read().context.campaign);
    // Master IPC only. Never include these rows in room status or a phone snapshot.
    if(a.type==='notes-list')return db.playerNotes(a.campaign);
    if(a.type==='notes-edit'||a.type==='notes-delete'){
      check(typeof a.personal==='boolean'&&typeof a.id==='string'&&typeof a.previous==='string');
      if(a.type==='notes-edit'&&(typeof a.body!=='string'||!a.body.trim()||a.body.length>1500))
        throw Error('Введите от 1 до 1500 символов.');
      const owner=db.changePlayerNote(a.campaign,{...a,body:a.type==='notes-edit'?a.body.trim():undefined});
      refreshEntries(a.personal?owner:null);
      return true;
    }
    if(a.type==='add-account'){
      const name=typeof a.name==='string'?a.name.trim().replace(/\s+/gu,' '):'';
      if(!name||name.length>40)throw Error('Введите имя до 40 символов.');
      const same=db.accounts(a.campaign).find(row=>row.name.toLowerCase()===name.toLowerCase());
      if(same?.active)throw Error('Это имя уже есть за столом.');
      if(same)db.enableAccount(same.id,a.campaign,true);
      else db.addAccount('player:'+key(),a.campaign,name);
      return status();
    }
    if(a.type==='remove-account'){
      db.removeAccount(a.id,a.campaign);
      return status();
    }
    if(a.type==='disable-account'){
      if(room&&[...room.users.values()].some(u=>u.account===a.id))throw Error('Сначала отключите игрока.');
      db.enableAccount(a.id,a.campaign,false);
      return status();
    }
    if(a.type==='initiative'){
      if(!room)return false;
      if(!a.rows){
        if(room.prep?.id!==a.phase)return [];
        room.prep=null;
        return swaps.close(a.phase);
      }
      check(typeof a.phase==='string'&&Array.isArray(a.rows)&&a.rows.length<=200&&
        Array.isArray(a.candidates)&&a.candidates.length<=200);
      const old=room.prep?.id===a.phase?room.prep.slots:new Map();
      const slots=new Map();
      for(const row of a.rows){
        if(!party().some(hero=>hero.id===row.memberId))continue;
        check(Object.hasOwn(initiativeModes,row.mode)&&Number.isInteger(row.bonus));
        const prior=old.get(row.memberId);
        slots.set(row.memberId,prior?.mode===row.mode&&prior.id===row.id?prior:{...row,ticket:key()});
      }
      const candidates=a.candidates.filter(row=>party().some(hero=>hero.id===row.memberId));
      room.prep={id:a.phase,slots,candidates};
      swaps.update(a.phase,candidates,[...room.users.values()],a.handled);
      return true;
    }
    if(a.type==='start'){
      if(!accounts().length)throw Error('Сначала добавьте имя игрока.');
      check(!opening&&!room&&display.status()?.kind!=='combat');
      opening=true;
      try{
        let tls;
        if(a.secure==='on'){
          const {dialog}=await import('electron');
          const {filePaths}=await dialog.showOpenDialog(owner,{title:'Сертификат HTTPS комнаты',properties:['openFile'],filters:[{name:'PKCS#12',extensions:['pfx','p12']}]});
          if(!filePaths.length)throw Error('Выбор сертификата отменён.');
          const {readFile}=await import('node:fs/promises');
          tls={pfx:await readFile(filePaths[0]),passphrase:a.password||''};
          try{(await import('node:tls')).createSecureContext(tls);}catch{throw Error('Проверьте сертификат PFX и пароль.');}
        }
        const server=await listen({...a,tls},dispatch);
        if(owner.isDestroyed()||a.campaign!==read().context.campaign){server.close();throw Error('Кампания изменилась.');}
        room={server,campaign:a.campaign,entries:db.roomEntries(a.campaign),edition:key(),pin:code(),aliases:new Map(),users:new Map(),blocked:new Set(),shared:new Set(),version:0};
        await invitation(server.alias?'domain':'ip');
      }catch(error){stop();throw error;}finally{opening=false;}
    }else{
      check(room);
      const users=[...room.users.values()], u=users.find(user=>user.id===a.id);
      if(a.type==='stop') {stop();return status();}
      if(a.type==='invite') {check([null,'ip','domain'].includes(a.mode));await invitation(a.mode);}
      else if(a.type==='rotate'){check(display.status()?.kind!=='combat');swaps.close(room.prep?.id);room.prep=null;room.aliases.clear();room.pin=code();room.users.clear();room.guide=null;await invitation(room.server.alias?'domain':'ip');}
      else if(a.type==='lock') room.locked=!room.locked;
      else if(a.type==='npcs') room.npcs=!room.npcs;
      else if(a.type==='block'||a.type==='share'){
        const set=a.type==='block'?room.blocked:room.shared;
        check(a.type==='block'?Object.hasOwn(labels,a.id):materials().some(r=>r.id===a.id));
        if(set.has(a.id)) set.delete(a.id);else set.add(a.id);
      }else{
        check(u);
        if(a.type==='kick'){
          for(const [k,v] of room.users) if(v===u) room.users.delete(k);
          if(room.guide===u.id) room.guide=null;
        }else if(a.type==='approve'){
          check(party().some(h=>h.id===a.hero)&&!users.some(other=>other!==u&&other.hero===a.hero));
          u.journalKey=u.account;
          u.privateEntries=db.privateEntries(u.account);
          u.legacyKey=createHash('sha256').update(JSON.stringify([room.campaign,a.hero])).digest('hex');
          u.sheets=null;u.hero=a.hero;u.approved=true;u.request=null;u.result='';
        }else if(a.type==='guide'&&u.approved) room.guide=room.guide===u.id?null:u.id;
        else if(u.request&&u.request.id===a.request){
          if(a.type==='accept') accept(u);
          else if(a.type==='reject'){u.request=null;u.result='Отклонено мастером';}
          else check(false);
        }else check(false);
      }
    }
    if(room) room.version++;
    notify();
    return status();
  }
  return {handle,stop,reconcile};
}
