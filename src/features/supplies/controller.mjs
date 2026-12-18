import {encode as e} from '../../renderer/ui/markup.mjs';
import {gameTime,readingAt} from '../game-calendar/model.mjs';
import {sizes,packLabel,suggest} from './inventory.mjs';
import {roster,summary,goods,keys,overdue,harvests,round,modes,dayMs} from './model.mjs';
import {restWait} from './rest.mjs';

const btn=(action,text,id='',style='')=>`<button type="button" class="button ${style}" data-supply="${action}" data-id="${e(id)}">${text}</button>`;
const tag=(name,text,checked)=>`<label class="combat-temp"><input type="checkbox" role="switch" name="${name}" ${checked?'checked':''}>${text}</label>`;
const num=(name,label,value='',attrs='')=>`<label>${label}<input type="number" step="0.001" min="0" name="${name}" value="${e(value??'')}" ${attrs}></label>`;
const select=(name,label,options,value)=>`<label>${label}<select name="${name}">${Object.entries(options).map(([k,v])=>`<option value="${e(k)}" ${String(value??'')===k?'selected':''}>${e(v)}</option>`).join('')}</select></label>`;
const sizeField=(name,label,value,auto)=>select(name,label,[['',auto],...sizes.entries()].reduce((o,[k,v])=>({...o,[k]:v}),{}),value);
const types={hero:'Герой',pet:'Питомец',companion:'Спутник',store:'Хранилище'};
const inventory=r=>keys.filter(k=>r.stock[k]).map(k=>goods[k][0]+' '+r.stock[k]+' '+goods[k][1]).join(' · ');
const load=r=>`${r.conflict?'<p class="sup-warn">Стопка TTG изменилась. Сверьте остаток вручную, общие запасы сохранены.</p>':''}
    ${r.incomplete?'от ':''}${r.total} / ${r.capacity??'—'} фнт.${r.mode==='reserved'?' · резерв '+r.weight+' / '+r.config.reserve:''}`;
const over=r=>r.free<0||(r.capacity!=null&&r.total>r.capacity);
const caption=r=>r.kind==='store'?'':(r.portion?goods[r.diet][0]+' '+r.ration+(r.ration!==r.portion?' (норма '+r.portion+')':'')+' фнт.':'Без еды')+' · '+(r.water?r.water+' гал.':'Без воды');
function rowView(r,p){
  const wait=restWait(p.pointcrawl??{world:0},r.id);
  return `<article class="sup-row" data-lookup="${e(r.name.toLowerCase())}">
    <div><small>${types[r.kind]} · ${r.available?'В пути':'Вне похода'}</small><h3>${e(r.name)}</h3>
    <p>${caption(r)}</p>${wait?'<p>До отдыха '+Math.ceil(wait/60)+' мин.</p>':''}
    ${r.health.fast?'<strong>Без пищи · '+r.health.fast+' дн.</strong>':''}
    ${r.health.hunger||r.health.thirst?'<p class="sup-warn">Восстановление истощения ограничено · '+[r.health.hunger?'голод':'',r.health.thirst?'жажда':''].filter(Boolean).join(', ')+'</p>':''}</div>
    <div><small>${modes[r.mode]} · припасы ${r.weight} фнт.</small>
    <strong class="${over(r)?'sup-warn':''}">${load(r)}${over(r)?' · Перегруз':''}</strong>
    ${r.capacity?`<progress value="${r.total}" max="${r.capacity}"></progress>`:''}
    <p>${inventory(r)||'Нет общих запасов'}${r.waterLimit!=null?' · ёмкости '+r.waterLimit+' гал.':''}</p>
    ${r.incomplete?'<small>Неполный вес · обновите TTG или задайте базу</small>':''}</div>
    <div class="actions">${btn('add','+ Запасы',r.id)}${btn('edit','Настроить',r.id)}
      ${inventory(r)?btn('transfer','Передать',r.id)+btn('use','Потратить',r.id):''}
      ${r.pack?btn('pack','Лист TTG',r.id):''}</div></article>`;
}
export function supplyPage(p){
  const rows=roster(p),s=p.supplies, {totals,needs}=summary(p),pending=overdue(p);
  const choices=harvests(p);
  return `<section class="panel supplies"><header class="party-heading"><h2>Снабжение</h2><div class="actions">
    ${btn('back','Персонажи')}${btn('publish',s?.published?'Скрыть от игроков':'Показать игрокам')}</div></header>
    <div class="sup-metrics">${keys.map(k=>`<div><small>${goods[k][0]}</small><strong>${totals[k]} ${goods[k][1]}</strong>
    ${needs[k]?`<span class="${totals[k]<needs[k]?'sup-warn':''}">${Math.floor(totals[k]/needs[k])} дн. · ${needs[k]}/сут.</span>`:''}</div>`).join('')}</div>
    <div class="sup-strip">${!gameTime(p)?'Для учёта дней задайте игровой календарь.':s?.day==null?btn('start','Начать учёт с сегодняшнего дня'):
      pending?btn('settle','Распределить за сутки · ожидают '+pending,'','primary'):'Расход за завершённые сутки учтён'}
      ${btn('companion','+ Спутник')}${btn('horse','+ Лошадь')}${btn('store','+ Хранилище')}
      ${rows.length?btn('buy','Купить')+btn('split','Распределить'):''}
      ${choices.length&&rows.length?btn('harvest','Забрать добычу · '+choices.length):''}</div>
    <p class="caption">Зелья лечения указаны по видам. В сводке только доступные общие запасы. Вещи и монеты TTG входят в вес по последнему обновлению листа. Для уже учтённых вещей используйте резерв.</p>
    ${rows.length>6?'<input type="search" data-sup-search placeholder="Найти носителя или хранилище" aria-label="Поиск носителя">':''}
    <div data-sup-list></div>
    ${!rows.length?'<p>Добавьте героя в «Группе», спутника или хранилище для первых запасов.</p>':''}
    <details class="sup-log"${s?.history?.[0]?.details?.some(line=>line.includes('истощение +'))?' open':''}><summary>Журнал снабжения · ${s?.history?.length??0}</summary>
    ${s?.undo?btn('undo','Отменить последнюю операцию'):''}
    ${(s?.history??[]).map(h=>`<p><small>${e(h.date)}</small> ${e(h.title)}<br>${h.details.map(e).join('<br>')}</p>`).join('')}</details></section>`;
}
function editFields(r,kind){
  const horse=kind==='horse',store=kind==='store',c=r?.config??(horse?{strength:16,size:3,diet:'feed',ration:10}:{});
  const name=store||horse||kind==='companion'?`<label>Название<input name="name" maxlength="90" value="${e(r?.name??(horse?'Верховая лошадь':''))}" required></label>`:'';
  return `<div class="sup-form"><div class="sup-fields">${name}${tag('away',store?'Недоступно в путешествии':'Не путешествует с группой',c.away)}</div>
  ${store?'':`<fieldset><legend>Потребности за сутки</legend><div class="sup-fields">
    ${sizeField('size','Размер',c.size,'По листу / Средний')}${select('diet','Питание',{food:'Еда',feed:'Фураж',none:'Не требуется'},c.diet??'food')}
    ${tag('dry','Не нужна вода',c.dry)}${sizeField('dietSize','Размер для питания',c.dietSize,'По размеру')}
    ${num('portion','Норма питания · фнт.',c.portion)}${num('ration','Выдача · фнт.',c.ration)}${num('water','Своя норма · гал.',c.water)}
    ${kind==='hero'?num('rest','Особый отдых · ч',c.rest,'placeholder="8"'):''}</div></fieldset>`}
  <fieldset><legend>Нагрузка · фунты</legend><div class="sup-fields">
    ${select('mode','Учёт припасов',modes,c.mode??(store?'separate':'dynamic'))}
    ${num('capacity','Свой предел',c.capacity)}${num('skins','Бурдюки вне TTG · шт.',c.skins)}${num('waterLimit','Прочие ёмкости · гал.',c.waterLimit)}${num('reserve','Резерв в TTG',c.reserve)}
    ${num('base','Вес до припасов',c.base,`placeholder="${r?.pack?.weight??'Снаряжение и всадник'}"`)}
    ${store?'':num('strength','Сила',c.strength)+sizeField('loadSize','Размер для груза',c.loadSize,'По листу / размеру')}
    </div><p class="caption">Бурдюк весит 1 фнт. и вмещает ½ галлона. Галлон воды — 8 фнт. Если тара уже есть в базе, укажите её объём в прочих ёмкостях. Без заданных ёмкостей объём не ограничен. Пустые поля используют данные листа и нормы по размеру. Резерв уже входит в вес TTG. Независимое хранилище имеет собственный предел.</p></fieldset></div>`;
}
function daily(p,rows){
  const time=gameTime(p);
  return `<div class="sup-form"><p>Доступно · ${['food','feed','water'].map(k=>goods[k][0]+' '+summary(p).totals[k]+' '+goods[k][1]).join(' · ')}</p><p>${e(readingAt(p.supplies.day*dayMs,time.calendar).label)} · Укажите съеденное и выпитое. Для выпаса, водопоя или магии отметьте внешний источник. Ноль означает пропуск.</p>
    ${rows.map((r,i)=>`<fieldset><legend>${e(r.name)} · ${caption(r)}</legend><div class="sup-fields">
      ${r.portion?num('f'+i,goods[r.diet][0]+' · фнт.',r.ration,'required max="'+Math.max(r.portion,r.ration)+'"'):''}
      ${r.water?num('w'+i,'Вода · гал.',r.water,'required max="'+r.water+'"'):''}
      ${r.portion?`<label>Телосложение · Сл 10<input type="number" name="s${i}" placeholder="Если 0 < еда < ½"></label>`:''}
      ${r.portion?tag('ef'+i,'Пища извне'):''}${r.water?tag('ew'+i,'Вода извне'):''}</div></fieldset>`).join('')}
    <p data-daily-result role="status"></p><p class="caption">Меньше половины воды — +1 истощение. Меньше половины пищи — спасбросок. Без пищи — +1 с пятого дня ежедневно. Последствия выводятся в журнале, примените их в листах вручную.</p></div>`;
}

const goodOptions=Object.fromEntries(keys.map(k=>[k,goods[k][0]+' · '+goods[k][1]]));
function picker(rows){
  return `<input type="search" data-find-bag placeholder="Найти получателя" aria-label="Найти получателя"><div data-bags>${rows.map((r,i)=>`<label class="combat-temp"><input type="radio" name="to" value="${e(r.id)}" ${!i?'checked':''} required>${e(r.name)} · ${load(r)}</label>`).join('')}</div>`;
}
function mountFilter(){
  const input=document.querySelector('[data-find-bag]');
  if(input)input.oninput=()=>{
    const choices=[...document.querySelectorAll('[data-bags] label')];
    for(const choice of choices)choice.hidden=!choice.textContent.toLowerCase().includes(input.value.toLowerCase());
    const first=choices.find(c=>!c.hidden);
    choices.forEach(c=>c.querySelector('input').checked=c===first);
  };
}
export function setupSupplies({view,getProfile,getCampaign,change,entry,render,isBusy}){
  let selected=null;
  function mount(){
    const party=view.querySelector('.party-panel');
    if(!party||selected!==getCampaign()?.id){selected=null;return;}
    const p=getProfile(),rows=roster(p);
    party.outerHTML=supplyPage(p);
    const input=view.querySelector('[data-sup-search]');
    const draw=(limit=24)=>{
      const matches=rows.filter(r=>r.name.toLowerCase().includes(input?.value.toLowerCase()??''));
      const list=view.querySelector('[data-sup-list]');
      list.innerHTML=matches.slice(0,limit).map(r=>rowView(r,p)).join('')+(matches.length>limit?'<button class="button" data-more-bags>Показать ещё</button>':'');
      const more=list.querySelector('[data-more-bags]');
      if(more)more.onclick=()=>draw(limit+24);
    };
    if(input)input.oninput=()=>draw();
    draw();
  }
  view.addEventListener('click',event=>{
    const button=event.target.closest('[data-supply]');
    if(!button||isBusy())return;
    const {supply:cmd,id}=button.dataset;
    const campaignId=getCampaign().id;
    if(cmd==='open'||cmd==='back'){
      selected=cmd==='open'?campaignId:null;
      render();return;
    }
    const p=getProfile(),s=p.supplies,rows=roster(p),r=rows.find(x=>x.id===id);
    const active=rows.filter(x=>x.available);
    const save=(command,fields={},extra={})=>change({type:'supply',campaignId,command,id,fields,...extra},()=>{
      if(entry.isOpen())entry.close();
      render();
    });
    function open(title,fields,submit,caption='Сохранить',wideLayout=false,danger=false,leadingAction=''){
      entry.open({title,fields,submit,caption,wideLayout,danger,leadingAction,context:r?.name??getCampaign().name});
      mountFilter();
    }
    if(cmd==='publish'){
      if(s?.published)return save(cmd);
      return open('Показать запасы группе?','<p>На экране игроков и в комнате будут видны общие количества, казна и прогноз. Личные вещи и имена носителей останутся у мастера.</p>',()=>save(cmd),'Показать');
    }
    if(cmd==='start')return save(cmd);
    if(cmd==='undo')return open('Отменить операцию?',`<p>${e(s.history[0].title)}</p>`,()=>save(cmd),'Отменить операцию',false,true);
    if(['edit','horse','store','companion'].includes(cmd)){
      const kind=r?.kind??cmd;
      const remove=r&&s?.extras.some(x=>x.id===id);
      open(r?'Настройки':cmd==='store'?'Новое хранилище':'Новый спутник',editFields(r,kind),
        data=>save('edit',{...Object.fromEntries(data),kind:kind==='horse'?'companion':kind}),'Сохранить',true,false,
        remove?'<button type="button" class="button danger" data-sup-remove>Удалить…</button>':'');
      if(remove)document.querySelector('[data-sup-remove]').onclick=()=>open('Убрать из экспедиции?','<p>Можно убрать только пустое хранилище или спутника без груза.</p>',()=>save('remove'),'Убрать',false,true);
      return;
    }
    if(cmd==='pack'){
      open('Инвентарь TTG',`<p>${e(packLabel(r.pack))}</p><p>${r.pack.coins.map((n,i)=>(n??'—')+' '+['мм','см','эм','зм','пм'][i]).join(' · ')}</p>
      <input type="search" data-pack-query placeholder="Поиск по вещам" aria-label="Поиск по вещам"><div data-pack-list></div>`,()=>entry.close(),'Готово');
      const q=document.querySelector('[data-pack-query]');
      const refresh=(limit=30)=>{
        const list=document.querySelector('[data-pack-list]');
        const matches=r.pack.items.filter(x=>x.name.toLowerCase().includes(q.value.toLowerCase()));
        list.innerHTML=matches.slice(0,limit).map(x=>`<p>${e(x.name)} · ${x.quantity??'—'} × ${x.weight||'—'} фнт. ${r.adopted.some(a=>a.id===x.id)?' · В учёте':x.id&&x.quantity&&x.weight?'<button class="button" type="button" data-adopt="'+r.pack.items.indexOf(x)+'">В запасы…</button>':''}</p>`).join('')||'Нет совпадений';
        if(matches.length>limit){
          const more=document.createElement('button');more.type='button';more.className='button';more.textContent='Ещё';
          more.onclick=()=>refresh(limit+30);list.append(more);
        }
      };
      document.querySelector('[data-pack-list]').onclick=event=>{
        const i=event.target.closest('[data-adopt]')?.dataset.adopt;
        if(i==null)return;
        const item=r.pack.items[i],key=suggest(item);
        const types=Object.fromEntries(Object.entries(goodOptions).filter(([k])=>!['water','gold'].includes(k)));
        open('Передать стопку в общие запасы',`<p>${e(item.name)} · ${item.quantity} × ${item.weight} фнт.</p>
          ${select('good','Учитывать как',{'':'Выберите тип',...types},key)}
          <p>Еда и фураж учитываются по весу, зелья поштучно. Вес этой стопки исключится из базы TTG. Остатки ведутся здесь. Лист на сайте не изменится.</p>`,
          d=>save('adopt',{index:Number(i),good:d.get('good')}),'Передать');
      };
      q.oninput=()=>refresh();refresh();return;
    }
    if(cmd==='settle'){
      const people=active.filter(r=>r.kind!=='store');
      open('Закрыть сутки',daily(p,people),d=>save(cmd,Object.fromEntries(people.map((r,i)=>[r.id,{
        food:d.get('f'+i)??0,water:d.get('w'+i)??0,outsideFood:d.has('ef'+i),outsideWater:d.has('ew'+i),
        save:d.get('s'+i)?Number(d.get('s'+i)):null
      }])),{day:s.day}),'Подтвердить выдачу',true);
      const dailyForm=document.querySelector('#entry-form .sup-form');
      const report=()=>{
        const d=new FormData(dailyForm.closest('form')),left=summary(p).totals;
        people.forEach((row,i)=>{
          if(row.portion&&!d.has('ef'+i))left[row.diet]-=Number(d.get('f'+i));
          if(!d.has('ew'+i))left.water-=Number(d.get('w'+i));
          const saveField=dailyForm.querySelector('[name=s'+i+']');
          if(saveField){
            const food=Number(d.get('f'+i));
            saveField.required=food>0&&food<row.portion/2;
            saveField.closest('label').hidden=!saveField.required;
          }
        });
        const out=dailyForm.querySelector('[data-daily-result]');
        out.textContent='После выдачи · '+['food','feed','water'].map(k=>goods[k][0]+' '+round(left[k])+' '+goods[k][1]).join(' · ');
        out.classList.toggle('sup-warn',Object.values(left).some(v=>round(v)<0));
      };
      dailyForm.oninput=report;report();return;
    }
    if(cmd==='harvest'){
      const choices=harvests(p);
      return open('Добыча в пути',`<div class="sup-form">${choices.map((h,i)=>`<label class="combat-temp"><input type="radio" name="harvest" value="${e(h.id)}" ${i?'':'checked'}>Час мира ${Math.floor(h.world/3600)} · ${h.food} фнт. еды и ${h.water} гал. воды</label>`).join('')}${picker(active)}</div>`,
        d=>save(cmd,{},{id:d.get('to'),harvestId:d.get('harvest')}),'Забрать');
    }
    const split=cmd==='split',buy=cmd==='buy',move=cmd==='transfer';
    const options=move||cmd==='use'?Object.fromEntries(Object.entries(goodOptions).filter(([k])=>r.stock[k])):goodOptions;
    const names={add:'Пополнить запасы',transfer:'Передать',use:'Потратить',buy:'Купить',split:'Распределить поступление'};
    open(names[cmd],`<div class="sup-form"><div class="sup-fields">${select('good','Ресурс',options)}${num('amount',buy?'Количество / пачки':'Количество',1,'required')}
    ${buy?num('cost','Общая цена · зм','','placeholder="По прайсу для еды и фуража"'):''}</div>
    ${buy?'<p>Еда — пачки по 2 фнт. за 0,5 зм. Фураж — по 10 фнт. за 0,05 зм. Для остальных укажите цену вручную. Списание из общей казны.</p>':''}
    ${split?`<div class="actions"><button type="button" class="button" data-even>Поровну</button><button type="button" class="button" data-capacity>По свободному весу</button></div>
    <div class="sup-fields">${active.map(row=>num(e(row.id),e(row.name)+' · '+(row.free??'—')+' фнт. своб.',0)).join('')}</div>`:''}
    ${move||buy?picker(rows.filter(x=>x.id!==id)):''}
    <p class="caption" data-preview-weight></p></div>`,d=>save(cmd,Object.fromEntries(d),buy?{id:d.get('to')}:{}),names[cmd],split);
    const form=document.querySelector('#entry-form');
    function preview(){
      const d=new FormData(form),k=d.get('good'),amount=Number(d.get('amount'));
      const dest=move||buy?rows.find(row=>row.id===d.get('to')):r;
      const total=amount*(buy?(k==='food'?2:k==='feed'?10:1):1)*goods[k][2];
      const warn=dest?.free!=null&&dest.free<total&&cmd!=='use';
      const box=form.querySelector('[data-preview-weight]');
      box.classList.toggle('sup-warn',warn);
      box.textContent='Вес · '+round(total)+' фнт.'+(warn?' · Перегруз на '+round(total-dest.free)+' фнт.':'')+
        (k==='water'&&cmd!=='use'&&dest?.waterLimit!=null?' · свободно '+round(dest.waterLimit-(dest.stock.water??0))+' гал.':'')+
        (split?' · Распределено '+round(active.reduce((sum,row)=>sum+Number(d.get(row.id)),0)):'');
    }
    form.querySelector('.sup-form').addEventListener('input',preview);
    form.querySelector('.sup-form').addEventListener('change',preview);
    if(split)for(const mode of ['even','capacity'])form.querySelector('[data-'+mode+']').onclick=()=>{
      const k=form.elements.good.value;
      const scale=['food','feed','water','gold'].includes(k)?1000:1;
      const total=Math.round(Number(form.elements.amount.value)*scale);
      const weights=active.map(row=>mode==='even'?1:Math.max(0,row.free??0));
      const sum=weights.reduce((a,b)=>a+b,0);
      let fraction=0,assigned=0;
      active.forEach((row,i)=>{
        fraction+=weights[i];
        const target=sum?Math.round(total*fraction/sum):0;
        form.elements.namedItem(row.id).value=(target-assigned)/scale;
        assigned=target;
      });
      preview();
    };
    preview();
  });
  return {mount,select(){selected=getCampaign()?.id;}};
}

