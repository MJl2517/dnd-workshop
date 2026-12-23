import {encode as e,ipcMessage} from '../../renderer/ui/markup.mjs';
import {hoard,treasure,tiers,rarities,partyTier,interval,percentile} from './hoard.mjs';

const options=labels=>labels.map((label,i)=>`<option value="${i}">${label}</option>`).join('');

const headings=tiers.map(t=>`<th>${t.levels}</th>`).join('');
const reference=`<details class="hoard-guide"><summary>Редкость и ориентиры выдачи по уровням</summary>
  <p>Редкость одного предмета · 1к100. Значение 00 означает 100.</p>
  <table class="gen-table"><thead><tr><th>Редкость</th>${headings}</tr></thead><tbody>
  ${rarities.map((name,i)=>`<tr><td>${name}</td>${tiers.map(t=>`<td>${interval(t,i)}</td>`).join('')}</tr>`).join('')}
  </tbody></table>
  <p>Ориентир на весь этап для всей группы. Для частоты находок можно ориентироваться на одну сокровищницу за сессию.</p>
  <table class="gen-table"><thead><tr><th>Редкость</th>${headings}<th>Всего</th></tr></thead><tbody>
  ${rarities.map((name,i)=>`<tr><td>${name}</td>${tiers.map(t=>`<td>${t.awards[i]}</td>`).join('')}<td>${tiers.reduce((s,t)=>s+t.awards[i],0)}</td></tr>`).join('')}
  <tr><th>Всего</th>${tiers.map(t=>`<th>${t.awards.reduce((a,b)=>a+b)}</th>`).join('')}<th>100</th></tr>
  </tbody></table></details>`;

export function openHoard({panel,show,api,error,profile}){
  show('Сокровищница',`<div class="hoard-fields">
    <label>ПО сокровищницы<select name="cr">${options(treasure.map(t=>t.cr))}</select></label>
    <label>Размер сокровищницы<select name="mode"><option value="single">Обычная</option><option value="twice">Два независимых броска</option><option value="double">Удвоить один результат</option></select></label>
    </div><div class="caption" data-rules></div>
    <section class="hoard-output" aria-live="polite" hidden></section>${reference}`,
    '<button class="button" data-gen="back">К списку</button><button class="button" data-copy-hoard hidden>Копировать результат</button><button class="button primary" data-treasure>Сгенерировать</button>');
  const out=panel.querySelector('.hoard-output'),copy=panel.querySelector('[data-copy-hoard]');
  const fields=panel.querySelector('.hoard-fields');
  const cr=fields.querySelector('[name=cr]'),mode=fields.querySelector('[name=mode]');
  let summary='';
  function configure(){
    const row=treasure[cr.value];
    const {tier,level}=partyTier(profile,+cr.value);
    const basis=level?'Средний уровень активных героев '+level:'Уровни группы не заданы. Используем этап по ПО';
    panel.querySelector('[data-rules]').textContent=basis+' · Редкость по уровням '+tiers[tier].levels+
      ' · Золото '+row.dice+'к'+row.sides+' × '+row.mult+' · Предметы 1к'+row.items+(row.minus?' − 1':'');
    out.hidden=copy.hidden=true;error('');
  }
  fields.onchange=configure;configure();
  copy.onclick=async()=>{
    try{await api.generator({op:'copy-system',text:summary});copy.textContent='Скопировано';}
    catch(err){error(ipcMessage(err));}
  };
  panel.querySelector('[data-treasure]').onclick=()=>{
    const row=treasure[cr.value];
    const {gold,quantity,copies,batches,tier}=hoard({cr:+cr.value,mode:mode.value},profile);
    const title=gold.toLocaleString('ru')+' зм · Предметов '+quantity;
    const suffix=copies===2?' × 2':'';
    const lines=['Сокровищница · ПО '+row.cr+' · Уровни '+tiers[tier].levels+' · '+mode.selectedOptions[0].textContent,title];
    out.innerHTML='<h3>'+title+'</h3>'+batches.map(({money,dice,countDie,items},i)=>{
      const note=(batches.length===2?'Клад '+(i+1)+' · ':'')+'Золото ['+dice.join(', ')+'] × '+row.mult+suffix+' = '+money*copies+' зм · Предметы ['+countDie+']'+(row.minus?' − 1':'')+' = '+items.length+(copies===2?' (× 2)':'');
      lines.push(note);
      return '<p class="caption">'+e(note)+'</p>'+items.map(({name,theme,themeDie,rank,check,die})=>{
        const trace=theme+' ('+themeDie+') · Редкость '+percentile(check)+' · Предмет '+percentile(die);
        lines.push(name+suffix+' · '+rarities[rank]+' · '+trace);
        return `<div class="hoard-item"><div><strong>${e(name)}${suffix}</strong><div class="caption">${trace}</div></div><span>${rarities[rank]}</span></div>`;
      }).join('');
    }).join('');
    summary=lines.join('\n');
    copy.textContent='Копировать результат';
    out.hidden=copy.hidden=false;
    out.scrollIntoView({block:'nearest'});
  };
}
