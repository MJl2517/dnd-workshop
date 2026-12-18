import { $, encode, icon, ipcMessage } from '../../renderer/ui/markup.mjs';

const modules={supplies:'Снабжение',quests:'Квесты',map:'Карта путешествия',clock:'Время',calendar:'Календарь',npc:'NPC',stock:'Арты и раздатки',combat:'Бой'};
const glyphs={supplies:'group',quests:'check',map:'pin',clock:'clock',calendar:'calendar',npc:'npc',stock:'scene',combat:'swords'};
const states={empty:'Нет текущего показа',removed:'Панель убрана',hidden:'Скрыто',combat:'Временно перекрыто боем',
  behind:'Другой материал на экране',shown:'На экране'};

export function setupHubConsole({api,getCampaign,showError}) {
  const dock=$('#hub-console');
  const rows=dock.querySelector('[data-hub-console-items]');
  const expand=dock.querySelector('[data-hub-console-toggle]');
  const audio=$('#audio-dock');
  let latest='';
  let busy=false;

  function place() {
    dock.style.removeProperty('--hub-console-right');
    dock.style.removeProperty('--hub-console-bottom');
    if(dock.hidden||audio.hidden) return;
    const here=dock.getBoundingClientRect();
    const player=audio.getBoundingClientRect();
    if(here.right<=player.left||here.left>=player.right||here.bottom<=player.top||here.top>=player.bottom) return;
    if(player.left>=here.width+32 && (player.left-here.width>340||!document.body.classList.contains('has-work-timer'))) dock.style.setProperty('--hub-console-right',`${here.right-player.left+12}px`);
    else dock.style.setProperty('--hub-console-bottom',`${here.bottom-player.top+12}px`);
  }
  const watch=new ResizeObserver(place);
  watch.observe(audio);
  watch.observe(dock);
  new MutationObserver(place).observe(audio,{attributes:true,attributeFilter:['style','hidden']});
  addEventListener('resize',place);

  function sync(display) {
    dock.hidden=!display;
    const data=display?.modules ?? [];
    const serialized=JSON.stringify(data);
    if(latest===serialized) return;
    latest=serialized;
    const focused=document.activeElement?.dataset.hubControl;
    const focusedModule=document.activeElement?.closest('[data-hub-module]')?.dataset.hubModule;
    const status=(command,glyph,label)=>`<button class="button icon-button" type="button" data-hub-control="${command}"
      aria-label="${encode(label)}" title="${encode(label)}">${icon(glyph)}</button>`;
    rows.innerHTML=data.map(({id,state,locked})=>{
      const name=modules[id];
      const fixed=id==='supplies'||id==='clock'||id==='quests'||id==='calendar';
      const shown=state==='shown'||state==='combat';
      const empty=state==='empty';
      const removed=state==='removed';
      return `<li data-hub-module="${id}" data-module-state="${state}">
        <div class="hub-console-module">${icon(glyphs[id])}<div><strong>${name}</strong><small>${empty&&id==='calendar'?'Задайте игровую дату':empty&&id==='quests'?'Нет опубликованных квестов':states[state]}${locked?' · заблокировано':''}</small></div></div>
        ${empty?'':`<div class="hub-console-actions">
          ${shown?status('hide','eye-off',`Скрыть · ${name}`):status('show','eye',`${removed?'Вернуть панель':'Показать'} · ${name}`)}
          ${removed?'':status(locked?'unlock':'lock',locked?'unlock':'lock',`${locked?'Разблокировать':'Заблокировать'} · ${name}`)}
          ${removed?'':status('remove','close',`${fixed?'Убрать панель':'Убрать с экрана'} · ${name}`)}</div>`}
        </li>`;
    }).join('');
    if(focusedModule) {
      const row=rows.querySelector(`[data-hub-module="${focusedModule}"]`);
      const next=row?.querySelector(`[data-hub-control="${focused}"]`) ??
        row?.querySelector('[data-hub-control]') ?? expand;
      next.focus({preventScroll:true});
    }
    place();
  }
  expand.addEventListener('click',()=>{
    rows.hidden=!rows.hidden;
    expand.setAttribute('aria-expanded',String(!rows.hidden));
    place();
  });
  rows.addEventListener('click',async event=>{
    const button=event.target.closest('[data-hub-control]');
    const campaignId=getCampaign()?.id;
    if(!button||!campaignId||busy) return;
    busy=true;
    try {
      await api.playerHub({type:'control',campaignId,module:button.closest('[data-hub-module]').dataset.hubModule,command:button.dataset.hubControl});
    } catch(error) { showError(ipcMessage(error)); }
    finally {busy=false;}
  });
  api.onPlayerDisplay(sync);
  return {sync};
}
