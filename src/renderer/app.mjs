import {setupGenerators} from '../features/generators/controller.mjs';
import {setupSupplies} from '../features/supplies/controller.mjs';
import { $, ipcMessage } from './ui/markup.mjs';
import {setupRoom} from '../features/room/controller.mjs';
import { entryDialog } from './ui/entry-dialog.mjs';
import { loadPortraits, setupPortraitFields } from './ui/portrait.mjs';
import { activeCampaign, currentProfile } from '../features/campaigns/content.mjs';
import { setupCampaigns } from '../features/campaigns/controller.mjs';
import { setupContextCards } from '../features/context-cards/controller.mjs';
import { setupAudio } from '../features/audio/controller.mjs';
import { renderHome } from '../features/home/view.mjs';
import { setupSessions } from '../features/sessions/controller.mjs';
import { setupChronicle } from '../features/sessions/chronicle.mjs';
import { chronicleMaterials } from '../features/sessions/chronicle-materials.mjs';
import { setupCalendar } from '../features/sessions/calendar.mjs';
import { setupPointcrawl } from '../features/pointcrawl/controller.mjs';
import { setupGameCalendar } from '../features/game-calendar/controller.mjs';
import { setupQuests } from '../features/quests/controller.mjs';
import { setupHubConsole } from '../features/game-calendar/hub-console.mjs';
import { renderJournal, renderScene } from '../features/play/view.mjs';
import { bindNotes } from '../features/play/notes.mjs';
import { setupBattle } from '../features/battle/controller.mjs';
import { bestiaryScrollRoot, setupBestiary } from '../features/bestiary/controller.mjs';
import { setupEncounters } from '../features/battle/encounter-controller.mjs';
import {playPage} from '../features/workshop/view.mjs';
import { setupWorkshop } from '../features/workshop/controller.mjs';
import { setupParty } from '../features/workshop/party-controller.mjs';
import { setupReputation } from '../features/reputation/controller.mjs';
import { setupNpcs } from '../features/npcs/controller.mjs';
import { setupSearch } from '../features/search/controller.mjs';
import { setupReference } from '../features/reference/controller.mjs';
import { setupBackgrounds } from '../features/media/backgrounds.mjs';
import { setupStock } from '../features/media/stock-view.mjs';
import { setupWorkTimer } from '../features/timer/controller.mjs';
import { setupProfile } from '../features/profile/controller.mjs';
import { setupSettings } from '../features/profile/settings.mjs';

const api = window.workshop;

$('#whats-new').onclick=()=>{
  const notes=$('#release-notes');
  notes.hidden=!notes.hidden;
  $('#whats-new').setAttribute('aria-expanded',String(!notes.hidden));
};
function displayUpdate(status) {
  if(!status) return;
  $('#update-settings').hidden=false;
  $('#update-message').textContent=status.message;
  $('#next-release').hidden=!status.ready;
  if(status.ready){
    $('#next-heading').textContent='Скачано · '+status.ready;
    $('#next-notes').textContent=status.notes||'Для этого релиза нет описания.';
  }
  $('#update-check').disabled=status.busy===true;
  $('#update-ready').hidden=$('#update-show').hidden=!status.ready;
  if(status.ready) $('#update-ready').textContent='Обновление '+status.ready+' · Открыть папку';
}
api.onUpdate(displayUpdate);
api.updates('status').then(displayUpdate);
$('#update-check').onclick=()=>api.updates('check').then(displayUpdate);
$('#update-ready').onclick=$('#update-show').onclick=()=>api.updates('show').then(displayUpdate);
const view = $('#view');
const surface = $('#app-surface');
const saveStatus = $('#save-status');
const errorNote = $('#error');
const entry = entryDialog();
setupPortraitFields();
let demo;
let state;
let page = 'home';
let renderedPage;
let busy = false;
let libraryReturn;

const getState = () => state;
const getCampaign = () => activeCampaign(state, demo);
const getProfile = () => currentProfile(state);
const isBusy = () => busy;

const workTimer = setupWorkTimer({ api, runExclusive, showError });
const backgrounds = setupBackgrounds({ view, changeArt: api.art, runExclusive });
const artwork = backgrounds.artwork;
setupProfile({ entry, change, render, api: api.profile, getCampaign: () => state && (getCampaign() ?? null), runExclusive });
setupSettings({ getCampaign: () => state && getCampaign(), getProfile: () => state && getProfile(), change, render, isBusy });
const bestiary = setupBestiary({ getState, entry, change, reference: api.reference, showPage: showBestiary, hidePage: hideBestiary, surface });
const encounters = setupEncounters({ getProfile, getCampaign, change, render, entry, bestiary, reference: api.reference, isBusy });
const battle = setupBattle({ view, getCampaign, getProfile, change, render, entry, artwork, isBusy, onWindowBlur: api.onBlur,
  encounters, bestiary, showPlayers: api.battleDisplay, onDisplay: api.onPlayerDisplay, showError });
const npcs = setupNpcs({ getState, entry, change, portraitApi: api.npcPortrait, onDisplay: api.onPlayerDisplay, isBusy });
const reputation = setupReputation({ getState, entry, change, fileApi: api.reputationFile, isBusy, openNpc: npcs.open, refreshNpc: npcs.refreshOpen });
const stock = setupStock({ api: api.stock, onDisplay: api.onPlayerDisplay, getState, entry });
const chronicle = setupChronicle({ view, getState, getCampaign, getProfile, getTiming:workTimer.totals, change, entry, isBusy, render,
  async loadMaterials(campaignId) {
    const items = await api.stock({ type:'list', campaignId });
    return state.context.campaign === campaignId ? chronicleMaterials(state, items) : [];
  },
  openMaterial(row, trigger) {
    return row.kind === 'npc' ? npcs.open(row.id, trigger) : stock.openLinked(row.id, trigger);
  }
});
const workshop = setupWorkshop({ view, stock, getState, getCampaign, getProfile, change, entry, render, artwork, isBusy, chronicle: chronicle.fields });
setupRoom(api,getCampaign,entry);
const gameCalendar=setupGameCalendar({view,entry,getCampaign,getProfile,api,change,render,showError});
const hubConsole=setupHubConsole({api,getCampaign,showError});
const mountGenerators=setupGenerators({view,getState,getDemo:()=>demo,change,api,isBusy,showError});
setupQuests({view,entry,getCampaign,getProfile,change,render,isBusy});
const pointcrawl=setupPointcrawl({view,getState,getProfile,api,entry,change,render,artwork,npcs,stock,audio:()=>audio,showError});
const supplyUI=setupSupplies({view,getProfile,getCampaign,change,entry,render,isBusy});
setupParty({ view, getCampaign, getProfile, change, render, entry, profileApi: api.profile, partyFile: api.partyFile, runExclusive, isBusy, showError });
const sessions = setupSessions({ view, getState, getCampaign, getProfile, change, render, entry, isBusy, getTiming: workTimer.totals });
const campaigns = setupCampaigns({
  view, getState, change, render, entry, isBusy,
  onContextChanged() {
    battle.resetSelection();
    encounters.reset();
    workshop.reset();
    chronicle.reset();
    pointcrawl.reset();
    sessions.followContext();
  }
});
const calendar = setupCalendar({
  getState, isBusy,
  openSession(campaignId, id, trigger, onFailure) {
    const show = () => {
      if (!chronicle.open('session-' + id, trigger) && onFailure) onFailure();
    };
    if (state.context.campaign === campaignId) show();
    else campaigns.openCampaign(campaignId, {
      beforeRender() {
        hideBestiary();
        audio.hide();
        page = 'home';
      },
      after:show,
      onError(message) {
        showError(message);
        onFailure?.();
      }
    });
  }
});
const contextCards = setupContextCards({
  view, getState, entry, change, coverApi: api.contextCover, isBusy,
  refreshHome() { if (page === 'home') render(); }
});
const openReferenceEntry = setupReference(api.reference, getState);
setupSearch(getState, getCampaign, api.reference, openReferenceEntry, npcs.open, reputation.open, bestiary, chronicle.open);
const audio = setupAudio({ api: api.audio, entry, view, updateNavigation, beforeOpen: hideBestiary });
bindNotes(view, change);
api.onPartyUpdated(({campaignId,member,detail,source})=>{
  if(state?.context.campaign!==campaignId)return;
  const p=getProfile(),index=p.party?.findIndex(m=>m.id===member.id);
  if(!(index>=0))return;
  p.party[index]=member;
  if(detail)(p.partyDetails??={})[member.id]=detail;
  (p.ttgCharacterIds??={})[member.id]=source;
  if(view.querySelector('.party-panel,.supplies'))render();
});
api.onTravelRequest(({campaignId,journey})=>{
  if(state?.context.campaign!==campaignId || (getProfile().pointcrawl?.revision ?? 0)>=journey.revision) return;
  state.profiles[campaignId].pointcrawl=journey;
  updateNavigation();
  if(page==='travel' && !audio.isOpen() && !libraryReturn) pointcrawl.mount();
});

const pages = {
  home: (campaign, profile) => renderHome({
    campaign, profile, artwork,
    context: campaigns.renderContext(), campaigns: campaigns.renderCampaigns(),
    stats: sessions.renderStats(), journal: sessions.renderJournal(), timerNote: workTimer.pausedMessage()
  }),
  prep: workshop.page,
  scene: (campaign, profile) => renderScene(campaign, profile, artwork),
  battle: battle.page,
  travel:pointcrawl.page,
  journal: (campaign, profile) => renderJournal(campaign, profile, artwork)
};

function render(focus) {
  battle.beforeRender();
  const campaign = getCampaign();
  workTimer.show(page, campaign?.id);
  view.classList.toggle('entering', renderedPage !== page);
  renderedPage = page;
  const body=pages[page]?.(campaign,getProfile());
  view.innerHTML=['home','prep','battle','travel'].includes(page)?body:playPage(page,campaign,getProfile(),artwork,body);
  workshop.mount();
  mountGenerators();
  supplyUI.mount();
  npcs.sync();
  reputation.sync();
  stock.sync();
  encounters.mount();
  chronicle.draw();
  pointcrawl.mount();
  calendar.refresh();
  loadPortraits(view);
  contextCards.enableQuick(Boolean(campaign));
  if (page === 'home') contextCards.thumbnails();

  updateNavigation();
  battle.afterRender();
  if (focus) view.querySelector(focus === 'heading' ? 'h1' : focus)?.focus({ preventScroll: true });
}

function updateNavigation() {
  const campaign = state && getCampaign();
  const mode = libraryReturn ? 'bestiary' : audio.isOpen() ? 'audio' : ['home', 'prep'].includes(page) ? page : 'play';
  gameCalendar.sync(Boolean(campaign&&mode==='play'));
  for (const button of $('#modes').querySelectorAll('[data-go]')) {
    button.disabled = !campaign && button.dataset.go !== 'home';
    if (button.dataset.go === mode) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }

  if (mode === 'audio') $('#audio-open').setAttribute('aria-current', 'page');
  else $('#audio-open').removeAttribute('aria-current');
  if (mode === 'bestiary') $('#bestiary-open').setAttribute('aria-current', 'page');
  else $('#bestiary-open').removeAttribute('aria-current');
}

function showBestiary(trigger) {
  if (!state || busy) return false;
  if (!libraryReturn) {
    libraryReturn = { trigger, scroll: bestiaryScrollRoot(surface).scrollTop, audio: audio.isOpen(),
      resumeEncounter: encounters.suspendForBestiary(trigger) };
    if (libraryReturn.audio) audio.hide();
    view.hidden = true;
    $('#bestiary').hidden = false;
    bestiaryScrollRoot(surface).scrollTop = 0;
  }
  updateNavigation();
  return true;
}

function hideBestiary(restore = false) {
  if (!libraryReturn) return;
  const previous = libraryReturn;
  libraryReturn = undefined;
  bestiary.leave();
  $('#bestiary').hidden = true;
  view.hidden = false;
  previous.resumeEncounter?.(restore);
  if (restore) {
    if (previous.audio) $('#audio-open').click();
    bestiaryScrollRoot(surface).scrollTop = previous.scroll;
    if (previous.trigger?.isConnected && !previous.trigger.closest('[hidden]')) {
      previous.trigger.focus({ preventScroll: true });
    } else (previous.audio ? $('#audio-library-title') : view.querySelector('h1'))?.focus({ preventScroll: true });
  }
  updateNavigation();
}

function showError(message) {
  errorNote.textContent = message;
  errorNote.hidden = !message;
}

async function runExclusive(work) {
  if (busy) return;
  busy = true;
  try {
    await work();
  } finally {
    busy = false;
  }
}

function change(action, onSuccess, onFailure) {
  return runExclusive(async () => {
    errorNote.hidden = true;
    entry.clearError();
    saveStatus.classList.add('saving');
    try {
      const result = await api.act({ campaignId: state.context.campaign, ...action });
      const campaignId=result.state.context.campaign;
      const notified=state.context.campaign===campaignId && state.profiles[campaignId]?.pointcrawl;
      const persisted=result.state.profiles[campaignId];
      if(notified && persisted && notified.revision>(persisted.pointcrawl?.revision ?? 0)) persisted.pointcrawl=notified;
      state = result.state;
      workTimer.accept(result.timing);
      onSuccess?.(result.outcome);
      calendar.refresh();
      if (action.type !== 'open-mode') saveStatus.lastChild.textContent = ' Сохранено на этом компьютере';
    } catch (error) {
      if (action.type === 'select') {
        const select = $(`#${action.level}-select`);
        if (select) select.value = state.context[action.level] ?? '';
      }
      const message = ipcMessage(error);
      if (onFailure) onFailure(message);
      else if (!entry.reportError(message)) showError(message);
      saveStatus.lastChild.textContent = ' Изменение не сохранено';
    } finally {
      saveStatus.classList.remove('saving');
    }
  });
}

function go(target) {
  if (busy || !state) return;
  if (target !== 'home' && !state.context.campaign) return;
  hideBestiary();
  audio.hide();
  if (target === 'continue') target = getProfile().page ?? 'scene';
  if (target === page) return;

  function switchPage() {
    page = target;
    render('heading');
    window.scrollTo(0, 0);
    surface.scrollTop = 0;
  }

  if (['battle', 'scene', 'journal', 'travel'].includes(target)) {
    if (target === 'battle') battle.selectCurrent();
    change({ type: 'visit', page: target==='travel'?'scene':target }, switchPage);
  } else {
    change({ type: 'open-mode', mode: ['home','prep'].includes(target)?target:'play' }, switchPage);
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || !state) return;
  if (button.hasAttribute('data-sup-due')&&!busy) {
    supplyUI.select();
    if(page==='party')render();else go('party');
    return;
  }
  if (button.dataset.go) go(button.dataset.go);
  if (button.hasAttribute('data-close')) button.closest('dialog').close();
  if (!busy && button.dataset.jump) {
    const destination = document.getElementById(button.dataset.jump);
    destination?.scrollIntoView({ block: 'start' });
    destination?.focus({ preventScroll: true });
  }
});

api.load().then(data => {
  $('#current-version').textContent=data.version;
  hubConsole.sync(data.playerDisplay);
  ({ demo, state } = data);
  workTimer.accept(data.timing);
  backgrounds.setArt(data.art);
  sessions.followContext();
  render();
}).catch(error => {
  view.querySelector('p').textContent = 'Не удалось открыть мастерскую.';
  showError(error.message);
});

$('#bar-more').addEventListener('click',event=>{
  if(event.target.closest('button')){
    event.currentTarget.hidePopover();
    $('[popovertarget=bar-more]').focus({preventScroll:true});
  }
},true);
