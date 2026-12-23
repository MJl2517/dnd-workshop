import {setupUpdates} from './update-controller.mjs';
import {clipboard} from 'electron';
import {selection as selectedContext} from '../features/campaigns/context.mjs';
import {generatorJob} from '../features/generators/codex.mjs';
import {updateGenerators} from '../features/generators/model.mjs';
import {publicSupplies,updateSupply} from '../features/supplies/model.mjs';
import {gameRoom} from '../features/room/room.mjs';
import { app, ipcMain, shell } from 'electron';
import demo from '../demo/campaigns.mjs';
import { documentUrl } from './window.mjs';
import { handleAction } from '../state/workshop.mjs';
import { pointcrawlMain, updatePointcrawl } from '../features/pointcrawl/storage.mjs';
import { activeScene, initialJourney } from '../features/pointcrawl/journey.mjs';
import { gameTime, publicGameTime, updateGameTime } from '../features/game-calendar/model.mjs';
import { hubLayout, updateHubLayout, updateHubPanel } from '../features/game-calendar/hub-layout.mjs';
import { publicQuests, questActions, updateQuest } from '../features/quests/model.mjs';
import { applyChronicle } from '../features/sessions/chronicle-model.mjs';
import { chronicleMaterials } from '../features/sessions/chronicle-materials.mjs';
import { profileName, sharedSheetUrl, ttgSheetsPage } from '../features/profile/ttg.mjs';
import { applyTtgImport, parseTtgShared, planTtgImport } from '../features/workshop/ttg-import.mjs';
import { chooseTtgExport } from './party-file.mjs';
import { createReferenceService, referenceScopes, referenceSiteUrl } from './reference-api.mjs';
import { createCoverHandler } from '../features/context-cards/local-cover.mjs';
import { audioLibrary } from '../features/audio/library.mjs';
import { npcActions, updateNpc } from '../features/npcs/model.mjs';
import { npcPortraits } from '../features/npcs/portraits.mjs';
import { playerDisplay } from '../features/media/player-display.mjs';
import { setupStockMain } from '../features/media/stock-main.mjs';
import { applyReputation, factionActions, removeNpcMembership } from '../features/reputation/model.mjs';
import { reputationFiles } from './reputation-file.mjs';
import { applyCreatureAction } from '../features/bestiary/model.mjs';
import { applyEncounterAction, encounterActions } from '../features/battle/encounters.mjs';
import { combatPortraitRecord, combatPortraits } from '../features/media/combat-portraits.mjs';
import { combatPortraitUrl, readTtgAvatar } from '../features/media/ttg-portrait.mjs';

async function openBrowser(url) {
  try {
    await shell.openExternal(url);
  } catch {
    throw new Error('Не удалось открыть системный браузер.');
  }
}

export function registerHandlers(window, database, backgrounds, timer, dataDir) {
  let state = database.state;
  let partyPreview;
  const partySnapshot = profile => JSON.stringify([profile.party ?? [], profile.ttgCharacterIds ?? {}, profile.partyDetails ?? {}]);
  const reference = createReferenceService();
  const audio = audioLibrary(window, database, dataDir, openBrowser);
  const display = playerDisplay(window);
  const pointcrawl = pointcrawlMain(window,database,()=>state,display);
  const activeProfile=()=>state.profiles[state.context.campaign];
  const projectHub=()=>{
    const profile=activeProfile();
    const reading=gameTime(profile);
    const calendar=reading?{date:reading.date,kind:reading.calendar??'gregorian'}:null;
    return {supplies:publicSupplies(profile),hasCampaign:Boolean(profile),layout:hubLayout(profile?.hubLayout),quests:publicQuests(profile),calendar};
  };
  const travelScene=()=>activeScene(activeProfile()?.pointcrawl ?? initialJourney());
  const refreshClock=()=>display.setTime(publicGameTime(activeProfile()))?.catch(()=>{});
  refreshClock();
  display.setHub(projectHub());
  const portraits = npcPortraits(window, database, () => state, display);
  const combatArt = combatPortraits(window, database, () => state);
  const stock = setupStockMain(window, database, () => state, display);
  const reputation = reputationFiles(window, () => state);
  window.webContents.session.protocol.handle('workshop-audio', audio.media);
  function fromWindow(handler) {
    return (event, ...args) => {
      // Reject subframes and other documents even when they share the process.
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
          event.senderFrame.url !== documentUrl.href) throw new Error('Недопустимый источник IPC');
      return handler(...args);
    };
  }

  const createTable=generatorJob(window);
  ipcMain.handle('workshop:generator',fromWindow(action=>{
    if(action?.op==='copy-system'){
      if(typeof action.text!=='string'||action.text.length>64000)throw Error('Проверьте размер результата.');
      return clipboard.writeText(action.text);
    }
    if(action?.op!=='copy') return createTable(action);
    const table=selectedContext(state).setting?.generators?.find(t=>t.id===action.id);
    const row=table?.rows.find(r=>Number.isSafeInteger(action.total)&&r.from<=action.total&&action.total<=r.to);
    if(!row) throw Error('Результат недоступен.');
    clipboard.writeText(row.description);
  }));
  ipcMain.handle('workshop:updates',fromWindow(setupUpdates(window,dataDir)));
  ipcMain.handle('workshop:load', fromWindow(() => ({
    version: app.getVersion(), demo, state, timing: timer.snapshot(), playerDisplay:display.status(),
    art: { play: backgrounds.load('play'), workshop: backgrounds.load('workshop') }
  })));
  const room=gameRoom(window,()=>state,database,display,combatArt,(action,plan)=>{
    if(plan){
      applyAction(action,plan);
      const p=activeProfile();
      window.webContents.send('workshop:party-updated',{campaignId:action.campaignId,
        member:p.party.find(m=>m.id===plan.id),detail:p.partyDetails?.[plan.id],source:plan.sourceId});
      return;
    }
    applyAction(action);
    window.webContents.send('workshop:travel-requested',{campaignId:action.campaignId,journey:activeProfile().pointcrawl});
  });
  ipcMain.handle('workshop:room',fromWindow(action=>room.handle(action)));
  ipcMain.handle('workshop:act',fromWindow(action=>applyAction(action)));
  function applyAction(action,roomPlan) {
    if (action?.type === 'open-mode') {
      if (action.mode === 'home') timer.setContext('home', null);
      else if (['prep','play'].includes(action.mode) && action.campaignId && action.campaignId === state.context.campaign) {
        timer.setContext(action.mode, state.context.campaign);
      } else {
        throw new Error('Выберите кампанию');
      }
      return { state, timing: timer.snapshot() };
    }
    if (action?.type === 'reset' && !window.isFocused()) throw new Error('Для сброса вернитесь к окну боя');
    // Publish the new in-memory snapshot only after SQLite succeeds.
    const next = structuredClone(state);
    let removal, importedSheet;
    let importedAvatar;
    let updatedPortrait;
    let outcome,sceneImage;
    if(action?.type==='remove-context'){
      handleAction(next,action);
      const owner=action.level==='campaign'?activeProfile():action.level==='setting'?state.settings.find(row=>row.id===action.id):null;
      removal={type:action.type,level:action.level,id:action.id,npcs:owner?.npcs??[]};
      if(action.level==='campaign') {
        const pictures=new Set(database.stockItems(state.context.setting,action.id)
          .filter(row=>row.scope==='campaign').map(row=>row.id));
        const actors=new Set(removal.npcs.map(row=>row.id));
        const shared=next.settings.find(row=>row.id===state.context.setting);
        for(const map of shared.travelScenes??[]) {
          if(pictures.has(map.background)) throw new Error('Сначала замените подложку кампании на общей карте «'+map.title+'».');
          for(const row of [map,...map.nodes,...map.regions,...map.routes]) {
            if(row.assets) row.assets=row.assets.filter(ref=>!(ref.kind==='stock'&&pictures.has(ref.id)||ref.kind==='npc'&&actors.has(ref.id)));
          }
        }
        timer.setContext('home',null);
      }
    } else if(action?.type==='remove-link'){
      if(!action.campaignId||action.campaignId!==state.context.campaign||!Number.isSafeInteger(action.id)) throw new Error('Выберите текущую кампанию.');
      for(const member of next.profiles[action.campaignId].party??[]) if(member.ttgLinkId===action.id) member.ttgLinkId=null;
      removal=action;
    } else if (action?.type === 'apply-party-json') {
      const { campaignId, previewId } = action;
      const profile = next.profiles[campaignId];
      if (!roomPlan && (!partyPreview?.plan || partyPreview.previewId !== previewId || !campaignId ||
          campaignId !== state.context.campaign || campaignId !== partyPreview.campaignId ||
          partySnapshot(profile) !== partyPreview.snapshot)) {
        throw new Error('Группа или кампания сменилась. Снова откройте предпросмотр.');
      }
      const member = applyTtgImport(profile, roomPlan??partyPreview.plan);
      if (!roomPlan&&partyPreview.avatar) {
        importedAvatar = partyPreview.avatar;
        const detail = (profile.partyDetails ??= {})[member.id] ??= {};
        detail.portraitId = importedAvatar.id;
        detail.portraitSource = 'ttg';
      }
      if (!roomPlan&&partyPreview.newLink) importedSheet = { member, campaignId, url: partyPreview.newLink };
    } else if (npcActions.includes(action?.type)) {
      const picture = portraits.change(action);
      const id = updateNpc(next, action, picture ? Boolean(picture.bytes) : undefined);
      if (picture) updatedPortrait = { ...picture, id };
      if (action.type === 'remove-npc') removeNpcMembership(next, id);
    } else if (factionActions.includes(action?.type)) {
      const presets = action.type === 'add-faction-presets' ? reputation.prepare(next, action) : undefined;
      outcome = applyReputation(next, action, presets);
    } else if (['pointcrawl-save','pointcrawl-journey','pointcrawl-remove'].includes(action?.type)) {
      if(action.command==='settings' && gameTime(activeProfile()) && action.world!==(activeProfile().pointcrawl?.world ?? 0)) {
        throw new Error('Измените дату и время в игровом календаре.');
      }
      if(action.type==='pointcrawl-save'&&action.importToken){
        ({outcome,image:sceneImage}=pointcrawl.prepareImport(action,next));
      }else outcome=updatePointcrawl(next,action,database);
    } else if(action?.type==='generator') {
      outcome=updateGenerators(next,demo,action);
    } else if(action?.type==='supply') {
      if(!action.campaignId||action.campaignId!==state.context.campaign)throw Error('Выберите текущую кампанию.');
      updateSupply(next.profiles[action.campaignId],action);
    } else if(action?.type==='game-time') {
      if(!action.campaignId || action.campaignId!==state.context.campaign) throw new Error('Выберите текущую кампанию.');
      updateGameTime(next.profiles[action.campaignId],action);
    } else if(questActions.includes(action?.type)||action?.type==='hub-layout') {
      if(!action.campaignId||action.campaignId!==state.context.campaign) throw new Error('Выберите текущую кампанию.');
      const profile=next.profiles[action.campaignId];
      if(action.type==='hub-layout') updateHubLayout(profile,action.fields);
      else outcome=updateQuest(profile,action);
    } else if (['save-chronicle', 'remove-chronicle', 'remove-chronicles', 'set-chronicle-tags'].includes(action?.type)) {
      const { campaignId } = action;
      if (!campaignId || campaignId !== state.context.campaign) throw new Error('Выберите текущую кампанию.');
      const materials = action.type === 'save-chronicle' ? chronicleMaterials(next, database.stockItems(next.context.setting, campaignId)) : [];
      outcome = applyChronicle(next.profiles[campaignId], action, materials);
    } else if (['reset-statistics', 'restore-statistics'].includes(action?.type)) {
      const { campaignId } = action;
      if (!campaignId || campaignId !== state.context.campaign) throw new Error('Выберите текущую кампанию.');
      const profile = next.profiles[campaignId];
      if (action.type === 'restore-statistics') delete profile.statisticsBaseline;
      else {
        const timing = timer.checkpoint();
        if (timing.saveFailed) throw new Error('Не удалось сохранить время. Повторите сброс.');
        profile.statisticsBaseline = { sessions: profile.sessions.map(session => session.id), timing: timing.totals[campaignId] ?? {} };
      }
    } else if (['save-creature', 'remove-creature'].includes(action?.type)) {
      outcome = applyCreatureAction(next, action);
    } else if (encounterActions.includes(action?.type)) {
      outcome = applyEncounterAction(next, action);
    } else {
      outcome = handleAction(next, action, id => Boolean(database.readSheetUrl(state.context.campaign, id)));
    }
    const combatPictures = combatArt.prepare(action);
    if (importedAvatar) combatPictures.push(importedAvatar);
    const images=action.type==='workshop-record'&&action.op==='save'
      ?stock.prepareRecord(action,next.profiles[action.campaignId][action.kind].find(row=>row.id===outcome)):[];
    if(sceneImage)images.push(sceneImage);
    database.saveState(next, importedSheet, updatedPortrait, combatPictures,images,removal);
    if(removal?.level==='campaign'&&removal.type==='remove-context') timer.forget(removal.id);
    if(removal?.type==='remove-link') partyPreview=undefined;
    if(action.importToken)pointcrawl.committed();
    stock.committed(images);
    combatArt.committed(combatPictures);
    if (updatedPortrait) display.close('npc',updatedPortrait.id)?.catch(()=>{});
    if (updatedPortrait?.previewId) portraits.discard(updatedPortrait.previewId);
    if (action.type === 'apply-party-json' || state.context.campaign !== next.context.campaign) partyPreview = undefined;
    if (state.context.setting !== next.context.setting || state.context.campaign !== next.context.campaign) combatArt.reset();
    const changedCampaign=state.context.campaign!==next.context.campaign;
    if(changedCampaign) { room.stop();portraits.reset();stock.reset(); }
    if (state.context.campaign !== next.context.campaign || action.type === 'add-faction-presets') reputation.reset();
    // The timer owns its original campaign even when the new context has already saved.
    if (action.type === 'visit') timer.setContext('play', next.context.campaign);
    else if (state.context.campaign !== next.context.campaign) timer.setContext('home', null);
    state = next;
    if(changedCampaign) display.changeCampaign(publicGameTime(activeProfile()),projectHub())?.catch(()=>{});
    else if(action.type==='pointcrawl-journey'||action.type==='pointcrawl-remove'||action.type==='game-time') {
      refreshClock();
      display.setHub(projectHub())?.catch(()=>{});
      display.retainMap(travelScene())?.catch(()=>{});
      if(action.type==='game-time'&&action.command==='advance') pointcrawl.refresh(travelScene())?.catch(()=>{});
    }
    if(questActions.includes(action.type)||action.type==='hub-layout'||action.type==='supply'||action.type.includes('party')) display.setHub(projectHub())?.catch(()=>{});
    if(action.type==='pointcrawl-save' || action.type==='pointcrawl-journey') pointcrawl.refresh(outcome)?.catch(()=>{});
    if (encounterActions.includes(action.type) || ['hp', 'advance', 'retreat', 'end-round', 'battle-round', 'reset', 'start'].includes(action.type)) {
      const campaignId = state.context.campaign;
      const battle = state.profiles[campaignId]?.battle;
      if(battle&&['start','launch-encounter','resume-fight'].includes(action.type)) display.startCombat(campaignId,battle,combatArt.read)?.catch(()=>{});
      else if (battle) display.refreshCombat(campaignId, battle, combatArt.read)?.catch(() => {});
      else display.close('combat',campaignId)?.catch(()=>{});
    }
    return { state, timing: timer.snapshot(), outcome };
  }
  ipcMain.handle('workshop:art', fromWindow((slot, operation) => backgrounds.change(window, slot, operation)));
  ipcMain.handle('workshop:timer-toggle', fromWindow((mode, campaignId) => timer.toggle(mode, campaignId)));
  ipcMain.handle('workshop:context-cover', fromWindow(createCoverHandler(window, database, () => state)));
  ipcMain.handle('workshop:audio', fromWindow(audio.handle));
  ipcMain.handle('workshop:npc-portrait', fromWindow(portraits.handle));
  ipcMain.handle('workshop:combat-portrait', fromWindow(combatArt.handle));
  ipcMain.handle('workshop:stock', fromWindow(stock.handle));
  ipcMain.handle('workshop:card-art', fromWindow(pointcrawl.cardArt));
  ipcMain.handle('workshop:pointcrawl', fromWindow(pointcrawl.handle));
  ipcMain.handle('workshop:player-hub',fromWindow(action=>{
    if(!action?.campaignId || action.campaignId!==state.context.campaign) throw new Error('Выберите текущую кампанию.');
    if(action.type==='open') return display.open();
    if(action.type==='hide') return display.hide();
    if(action.type==='return-map') return pointcrawl.handle(action);
    if(action.type==='control') {
      if(action.command==='show'&&['map','quests','calendar','supplies'].includes(action.module)) {
        const row=display.status()?.modules.find(row=>row.id===action.module);
        if(row?.state!=='empty'&&row?.locallyHidden) {
          const current=hubLayout(activeProfile().hubLayout).panels[action.module];
          savePanel({panel:action.module,state:{...current,hidden:false}})?.catch(()=>{});
        }
      }
      return display.control(action.module,action.command);
    }
    throw new Error('Неизвестное действие экрана игроков.');
  }));
  function savePanel(action) {
    const next=structuredClone(state);
    updateHubPanel(next.profiles[state.context.campaign],action);
    database.saveState(next);
    state=next;
    return display.setHub(projectHub());
  }
  ipcMain.handle('workshop:player-panel',(event,action)=>{
    if(!activeProfile()||!display.acceptsPanel(event,action?.key,action?.panel)) throw new Error('Панель недоступна.');
    return savePanel(action);
  });
  ipcMain.handle('workshop:player-fullscreen',(event,value)=>display.fullscreen(event,value));
  ipcMain.handle('workshop:travel-player-request',(event,token)=>{
    const action=pointcrawl.playerRequest(event,token);
    const next=structuredClone(state);
    const id=updatePointcrawl(next,action,database);
    database.saveState(next);
    state=next;
    const journey=state.profiles[action.campaignId].pointcrawl;
    window.webContents.send('workshop:travel-requested',{campaignId:action.campaignId,journey});
    pointcrawl.refresh(id)?.catch(()=>{});
    return true;
  });
  ipcMain.handle('workshop:battle-display', fromWindow(campaignId => {
    const battle = campaignId === state.context.campaign && state.profiles[campaignId]?.battle;
    if (!battle) throw new Error('В текущей кампании нет активного боя.');
    return display.toggleCombat(campaignId, battle, combatArt.read);
  }));
  ipcMain.handle('workshop:reputation-file', fromWindow(reputation.handle));
  ipcMain.handle('workshop:reference', fromWindow(action => {
    if (action?.type === 'website') return openBrowser(referenceSiteUrl(action));
    if (!['search', 'list', 'detail', 'filters', 'cancel'].includes(action?.type) ||
        (action.type === 'cancel' && (!referenceScopes.has(action.scope) || action.scope === 'shared-sheet'))) {
      throw new Error('Недопустимый запрос к справочнику TTG Club.');
    }
    return reference(action);
  }));
  ipcMain.handle('workshop:party-file', fromWindow(async ({ campaignId, id, discard, source = 'file', link }) => {
    if (typeof discard === 'string') {
      if (partyPreview?.previewId === discard) partyPreview = undefined;
      return;
    }
    if (!campaignId || campaignId !== state.context.campaign) throw new Error('Выберите кампанию.');
    if (!['file', 'shared'].includes(source)) throw new Error('Выберите источник листа.');
    const profile = state.profiles[campaignId];
    const member = id === null ? null : profile.party?.find(item => item.id === id);
    if (id !== null && !member) throw new Error('Выберите карточку в этой кампании.');
    const draft = { previewId: crypto.randomUUID(), campaignId, snapshot: partySnapshot(profile) };
    partyPreview = draft;
    try {
      let sheet;
      if (source === 'shared') {
        const saved = member?.ttgLinkId ? database.readSheetUrl(campaignId, member.ttgLinkId) : null;
        if (member && !saved) throw new Error('Выберите сохранённую ссылку TTG в карточке персонажа.');
        const url = sharedSheetUrl(member ? saved : link);
        if (!member) {
          const linkId = database.findSheetLinkId(campaignId, url);
          if (linkId && profile.party?.some(item => item.ttgLinkId === linkId)) {
            throw new Error('Ссылка уже привязана к карточке в группе. Обновите её через «Обновить из TTG».');
          }
          draft.newLink = url;
        }
        const payload = await reference({ type: 'shared-sheet', link: url });
        if (payload) sheet = parseTtgShared(payload);
      } else {
        sheet = await chooseTtgExport(window);
      }
      if (!sheet) {
        if (partyPreview === draft) partyPreview = undefined;
        return null;
      }
      if (partyPreview !== draft || campaignId !== state.context.campaign ||
          partySnapshot(state.profiles[campaignId]) !== draft.snapshot) {
        throw new Error('Группа или кампания сменилась. Снова выберите файл.');
      }
      draft.plan = planTtgImport(profile, id, sheet);
      const current = profile.partyDetails?.[id];
      let avatar;
      let avatarUnavailable = false;
      if (sheet.avatar && (!current?.portraitId || current.portraitSource === 'ttg') && current?.portraitSource !== 'manual') {
        const bytes = await readTtgAvatar(sheet.avatar, source === 'shared');
        if (partyPreview !== draft || campaignId !== state.context.campaign ||
            partySnapshot(state.profiles[campaignId]) !== draft.snapshot) {
          throw new Error('Группа или кампания сменилась. Снова откройте предпросмотр.');
        }
        if (bytes) {
          const record = combatPortraitRecord(bytes);
          if (record.id !== current?.portraitId) {
            draft.avatar = record;
            avatar = combatPortraitUrl(bytes);
          }
        } else avatarUnavailable = true;
      }
      const { differences, statChanges, firstLink } = draft.plan;
      return { previewId: draft.previewId, name: sheet.fields.name, differences, statChanges, firstLink, avatar, avatarUnavailable };
    } catch (error) {
      if (partyPreview === draft) partyPreview = undefined;
      throw error;
    }
  }));
  ipcMain.handle('workshop:profile', fromWindow(({ type, campaignId, name, url, id }) => {
    if (type === 'open-ttg') return openBrowser(ttgSheetsPage);
    if (type === 'save-name') {
      database.saveProfile(profileName(name));
      return;
    }

    // The renderer must still be showing the campaign this request was made for.
    if (campaignId !== state.context.campaign) throw new Error('Кампания сменилась. Откройте профиль снова.');
    if (type === 'read') {
      return { name: database.readProfile(), links: campaignId ? database.readSheetLinks(campaignId) : [] };
    }
    if (!campaignId) throw new Error('Сначала выберите кампанию.');
    if (type === 'save-link') {
      database.saveSheetLink(campaignId, profileName(name, true), sharedSheetUrl(url));
      return database.readSheetLinks(campaignId);
    }
    if (type === 'open-link' && Number.isSafeInteger(id)) {
      const savedUrl = database.readSheetUrl(campaignId, id);
      if (!savedUrl) throw new Error('Ссылка не найдена в этой кампании.');
      return openBrowser(sharedSheetUrl(savedUrl));
    }
    throw new Error('Неизвестная команда профиля.');
  }));
}
