import {encode as e,icon} from '../../renderer/ui/markup.mjs';
import {sizes,capacityFactor} from './inventory.mjs';
import {goods,previewCarrier,round,dailyNeeds} from './model.mjs';

export const helpButton = `<button type="button" class="button" data-sup-guide>${icon('book')}Как это работает</button>`;

export function guide(){
  const dialog=document.createElement('dialog');
  dialog.className='supply-guide';
  dialog.setAttribute('aria-labelledby','sup-guide-title');
  dialog.innerHTML=`<header class="dialog-header"><h2 id="sup-guide-title">Снабжение группы</h2>
    <button class="plain icon-button" aria-label="Закрыть руководство">${icon('close')}</button></header>
    <section><h3>1. Проверьте лист</h3>
    <p>Откройте «Группа → Персонажи» и на карточке выберите «Обновить из TTG» для привязанного листа или «Обновить из JSON». Подтвердите изменения. Снабжение использует последнюю сохранённую версию. Фоновой синхронизации и списания на сайте нет.</p>
    <p>Кнопка «Лист TTG» показывает импортированный инвентарь. Мастерская складывает вес вещей с учётом количества и монет (50 монет на фунт). «От» означает неполные данные. Если известен точный вес, впишите его в «Вес до припасов». Очистка ручного значения возвращает расчёт.</p></section>
    <section><h3>2. Уточните потребности</h3>
    <p>Приложение берёт размер из листа, если он известен. Без размера предлагается Средний. Особенности происхождения задайте сами. Размер для питания меняет и пищу, и воду. Размер для груза влияет только на грузоподъёмность.</p>
    <table><thead><tr><th>Размер</th><th>Пища, фнт./сут.</th><th>Вода, гал./сут.</th></tr></thead>
    <tbody>${sizes.map((size,i)=>`<tr><td>${size}</td><td>${dailyNeeds[i]}</td><td>${dailyNeeds[i]}</td></tr>`).join('')}</tbody></table>
    <p><b>Норма</b> нужна для проверки недоедания. <b>Выдача</b> определяет плановый расход и прогноз запаса. Например, у верховой лошади норма 4 фунта, а на день предлагается 10 фунтов фуража. Пачка рационов весит 2 фунта, Среднему герою её хватает на два дня.</p></section>
    <section><h3>3. Не считайте один груз дважды</h3>
    <p><b>По весу.</b> К весу вещей прибавляются местные запасы и пустые бурдюки. Чтобы вести уже внесённые в TTG рационы здесь, выберите «Лист TTG → В запасы…». Вес переданной стопки вычитается из базы, остаток ведётся в Мастерской.</p>
    <p><b>Резерв в TTG.</b> Для условного предмета весом 40 фунтов укажите резерв 40. База уже включает этот вес. Припасы занимают резерв, вес сверх него вызывает предупреждение. При расходовании резерв в самом листе остаётся прежним.</p>
    <p><b>Отдельное хранилище.</b> Добавьте его через «+ Хранилище» и задайте предел. Его содержимое не увеличит вес героя. Если выбрать этот режим на самом герое, запасы по-прежнему прибавляются к его базе.</p>
    <p>Предел берётся из импорта, если доступен. Свой предел важнее расчёта. Ручная Сила или размер для груза заменяют предел листа формулой «Сила × 15 × коэффициент размера» без бонуса листа.</p></section>
    <section><h3>4. Подтвердите расход за день</h3>
    <p>Задайте игровой календарь и нажмите «Начать учёт с сегодняшнего дня». После игровой полуночи откройте «Распределить за сутки». Уточните фактические порции и отметьте воду или еду извне, если группа нашла источник. Списание произойдёт после подтверждения. Отдых сам по себе ничего не списывает.</p>
    <p>В сводке участвуют только доступные носители. Для героя также нужна отметка «Состоит в группе». «Показать игрокам» открывает общие остатки и прогноз.</p></section>`;
  document.body.append(dialog);
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}

const field=(name,label,body,hint)=>`<div class="sup-field"><label for="sup-${name}">${label}</label>${body}
  <small id="sup-tip-${name}">${hint}</small></div>`;
const attrs=name=>`name="${name}" id="sup-${name}" aria-describedby="sup-tip-${name}"`;
const choice=(name,label,value,options,hint)=>field(name,label,
  `<select ${attrs(name)}>${Object.entries(options).map(([k,v])=>`<option value="${k}" ${String(value??'')===k?'selected':''}>${v}</option>`).join('')}</select>`,hint);
const toggle=(name,label,on)=>`<label class="combat-temp"><input type="checkbox" role="switch" name="${name}" ${on?'checked':''}>${label}</label>`;
const tab=(id,text)=>`<button type="button" class="button" data-sup-tab="${id}" aria-controls="sup-panel-${id}">${text}</button>`;

export function editFields(r,kind){
  const horse=kind==='horse',store=kind==='store',hero=kind==='hero',pack=r?.pack;
  const c=r?.config??(horse?{strength:16,size:3,diet:'feed',ration:10}:{});
  const number=(name,label,hint,options='')=>field(name,label,
    `<input type="number" ${attrs(name)} min="0" step="${['strength','skins'].includes(name)?1:0.001}" value="${e(c[name]??'')}" ${options}>`,hint);
  const size=(name,label,auto,hint)=>choice(name,label,c[name],{'':auto,...sizes},hint);
  const source=pack?'Последний импорт TTG · '+pack.items.length+' поз. · '+(pack.incomplete?'от ':'')+pack.weight+' фнт. с монетами':'Инвентарь TTG не загружен';
  return `<div class="sup-config">
    <div class="sup-config-head">
    ${store||horse||kind==='companion'?`<label>Название <input name="name" maxlength="90" value="${e(r?.name??(horse?'Верховая лошадь':''))}" required></label>`:''}
    ${hero?`<div><b>${source}</b><small>Без автообновления. Обновить можно в «Группе» на карточке героя.</small></div>`:''}
    ${toggle('away',store?'Хранилище недоступно':'Вне похода',c.away)}${helpButton}</div>
    <div data-sup-preview role="status" aria-live="polite"></div>
    <div class="sup-tabs">${store?'':tab('needs','Питание и отдых')}${tab('load','Нагрузка')}${tab('water','Ёмкости для воды')}</div>
    ${store?'<input type="hidden" name="diet" value="none">':`<section id="sup-panel-needs" class="sup-config-grid">
      ${size('size','Размер существа',pack?.physical!=null?'Из TTG · '+sizes[pack.physical]:'По умолчанию · Средний','Определяет потребности в еде и воде.')}
      ${choice('diet','Вид пищи',c.diet??'food',{food:'Еда',feed:'Фураж',none:'Пища не нужна'},'Из какого запаса выдавать порции.')}
      ${size('dietSize','Размер для еды и воды','Как у существа','Меняйте только при особой потребности.')}
      ${number('portion','Норма пищи, фнт./сут.','Минимум для полного питания. По нему проверяем недоедание.')}
      ${number('ration','Выдавать, фнт./сут.','Столько предложим списать за день. По выдаче считаем, на сколько дней хватит еды.')}
      ${number('water','Норма воды, гал./сут.','Питьё за день. Тару укажите отдельно.')}
      ${hero?number('rest','Продолжительный отдых, ч','Минимальная длительность в путешествии.','placeholder="8" max="24"'):''}
      ${toggle('dry','Вода не нужна',c.dry)}
    </section>`}
    <section id="sup-panel-load" class="sup-config-grid" hidden>
      ${choice('mode','Как учитывать запасы',c.mode??(store?'separate':'dynamic'),{dynamic:'Прибавлять по весу',reserved:'Резерв в TTG',separate:'Независимое'},'')}
      ${number('base','Вес до припасов, фнт.',store?'Вес пустого хранилища.':hero?'Снаряжение и монеты без запасов Мастерской. Ввод вручную заменяет вес из TTG.':'Снаряжение без припасов. Для лошади учтите седло и всадника.')}
      ${number('capacity','Предел веса, фнт.','Если указать, заменит расчёт грузоподъёмности.')}
      ${number('reserve','Уже занято в TTG, фнт.','Вес условного груза в листе. Введите больше нуля.')}
      ${store?'':number('strength','Сила','Ручное значение заменит расчёт из листа.','max="99"')+size('loadSize','Размер для груза',pack?.loadSize!=null?'Из TTG · '+sizes[pack.loadSize]:'Как у существа','Для усиленной грузоподъёмности. На питание не влияет.')}
      <p class="sup-explanation" data-load-hint></p>
    </section>
    <section id="sup-panel-water" class="sup-config-grid" hidden>
      ${number('skins','Бурдюки вне листа, шт.','Каждый добавляет 1 фунт веса и ½ галлона объёма.','placeholder="0" max="10000"')}
      ${number('waterLimit','Другие ёмкости, гал.','Общий объём без добавления веса тары. Сюда входят бурдюки, уже учтённые в TTG.','placeholder="Без ограничения"')}
      <div class="sup-explanation" data-water-hint></div>
      <p class="sup-explanation">Галлон воды весит 8 фунтов. Если тара уже есть в листе, укажите её объём только в «Других ёмкостях». Без заданной тары лимита нет.</p>
    </section>
    <small>Пустые поля используют расчёт. Введённые числа заменяют его до очистки поля. Изменения вступят в силу после сохранения.</small>
  </div>`;
}

export function setupSettings(profile,row,kind){
  const root=document.querySelector('#entry-form .sup-config');
  const form=root.closest('form'), input=name=>root.querySelector('[name="'+name+'"]');
  const preview=root.querySelector('[data-sup-preview]');
  const store=kind==='store', pack=row?.pack;
  const stats=profile.partyDetails?.[row?.id]?.stats;
  const tabs=root.querySelectorAll('[data-sup-tab]');
  function show(id){
    for(const tab of tabs){
      const on=tab.dataset.supTab===id;
      tab.setAttribute('aria-pressed',String(on));
      root.querySelector('#'+tab.getAttribute('aria-controls')).hidden=!on;
    }
  }
  for(const tab of tabs) tab.onclick=()=>show(tab.dataset.supTab);
  show(store?'load':'needs');
  root.querySelector('[data-sup-guide]').onclick=guide;
  root.addEventListener('invalid',event=>{
    const section=event.target.closest('section');
    if(section) show(section.id.slice('sup-panel-'.length));
  },true);
  const locked=Boolean(row?.adopted.length);
  input('mode').disabled=input('base').disabled=locked;
  if(locked) {
    const hidden=document.createElement('input');
    hidden.type='hidden';hidden.name='mode';hidden.value='dynamic';
    root.append(hidden);
  }
  const metric=(label,value,info,warn=false)=>`<div><small>${label}</small><strong class="${warn?'sup-warn':''}">${value}</strong><small>${info}</small></div>`;
  function update(){
    const fields=Object.fromEntries(new FormData(form));
    const reserved=fields.mode==='reserved';
    input('reserve').closest('.sup-field').hidden=!reserved;
    input('reserve').required=reserved;
    input('reserve').min=reserved?'0.001':'0';
    root.querySelector('#sup-tip-mode').textContent=locked?'Есть переданные стопки TTG. Их вес вычитается автоматически.':
      reserved?'Вес уже входит в базу. Запасы занимают резерв.':
      fields.mode==='separate'?'Вес базы и запасов суммируется у этого носителя.':'Запасы добавляются к весу вещей.';
    if(!store){
      const noFood=fields.diet==='none';
      for(const field of ['portion','ration']) input(field).closest('.sup-field').hidden=noFood;
      input('water').closest('.sup-field').hidden=Boolean(fields.dry);
    }
    let r;
    try { r=previewCarrier(profile,row,kind,fields); }
    catch(error){
      preview.innerHTML='<p class="sup-warn">'+e(error.message)+'</p>';
      root.querySelector('[data-load-hint]').textContent='';
      root.querySelector('[data-water-hint]').textContent='';
      return;
    }
    const c=r.config, size=c.dietSize??r.size, norm=dailyNeeds[size];
    const loadSize=c.loadSize??pack?.loadSize??r.size;
    const auto=previewCarrier(profile,row,kind,{...fields,capacity:'',base:''});
    input('base').placeholder=String(auto.base??(kind==='hero'?'Вес неизвестен':'0'));
    input('capacity').placeholder=String(auto.capacity??'Не задан');
    input('waterLimit').placeholder=c.skins?'0':'Без ограничения';
    if(!store){
      input('portion').placeholder=input('water').placeholder=String(norm);
      input('ration').placeholder=String(r.portion);
      input('strength').placeholder=String(stats?.abilities?.strength?.score??'Не указана');
    }
    const capSource=c.capacity!=null?'Предел задан вручную':
      c.strength==null&&c.loadSize==null&&pack?.capacity!=null?'По данным листа TTG':
      r.capacity==null?'Предел неизвестен':('Сила '+r.strength+' × 15 × '+capacityFactor[loadSize]);
    const needs=store?'':metric('Выдача пищи за сутки',r.diet==='none'?'Не нужна':r.ration+' фнт. · '+goods[r.diet][0].toLowerCase(),
      r.diet==='none'?'По настройке':'Норма '+r.portion+' фнт. · '+(c.portion!=null?'вручную':sizes[size]))+
      metric('Вода за сутки',c.dry?'Не нужна':r.water+' гал.',c.dry?'По настройке':c.water!=null?'Задано вручную':'По размеру · '+sizes[size]);
    const excess=r.capacity!=null&&r.total>r.capacity;
    const baseSource=c.base!=null?'Вручную':pack?r.adopted.length?'TTG без переданных вещей':'Из TTG':store?'Тара':'Вне TTG';
    const loadText=(r.incomplete?'от ':'')+r.total+' / '+(r.capacity??'—')+' фнт.';
    const warning=c.away?'Вне похода. Потребности и запасы не входят в сводку.':
      row&&profile.party.some(h=>profile.partyDetails?.[h.id]?.present===false&&(h.id===row.id||profile.partyDetails[h.id].pets?.some(p=>p.id===row.id)))?'Герой или хозяин питомца не состоит в группе. В сводке не учитывается.':'';
    preview.innerHTML=needs+
      metric('Вес вещей',r.base==null?(kind==='hero'?'Неизвестен':'0 фнт.'):(r.incomplete?'от ':'')+r.base+' фнт.',baseSource+(r.incomplete?' · неполные данные':''),r.incomplete)+
      metric(reserved?'Занято в резерве':'Запасы и тара',r.weight+(reserved?' / '+c.reserve:'')+' фнт.',reserved?(r.free<0?'Резерв превышен':'Уже входят в базу'):'Прибавлены к весу',reserved&&r.free<0)+
      metric('Нагрузка / предел',loadText,excess?'Перегруз на '+round(r.total-r.capacity)+' фнт.':capSource,excess)+
      (warning?'<p>'+warning+'</p>':'');
    const deduction=pack&&c.base==null&&r.adopted.length?' Из '+pack.weight+' фнт. в листе исключено '+round(pack.weight-r.base)+' фнт. переданных стопок.':'';
    root.querySelector('[data-load-hint]').textContent=(r.capacity==null?'Укажите предел или Силу. Без предела нельзя проверить перегруз.':c.capacity!=null?'Используется ручной предел.':c.strength==null&&c.loadSize==null&&pack?.capacity!=null?'Используется предел из импорта.':'Расчёт без бонусов листа · '+capSource+'.')+deduction+
      (r.incomplete?' Учтён только известный вес. Проверьте вещи и монеты в листе.':'')+
      (pack?.capacity!=null&&(c.capacity!=null||c.loadSize!=null||c.strength!=null)?' При импорте предел был '+pack.capacity+' фнт.':'');
    root.querySelector('[data-water-hint]').textContent='Воды сейчас '+(r.stock.water??0)+' гал. · '+(r.waterLimit==null?'без ограничения':'вместимость '+r.waterLimit+' гал.');
  }
  root.addEventListener('input',update);
  root.addEventListener('change',update);
  update();
}
