'use strict';
function openLookup(){
  if($('#lookup'))return;
  const labels={'':'Все',spells:'Заклинания',bestiary:'Бестиарий',items:'Предметы','magic-items':'Магические предметы',glossary:'Правила'};
  main.innerHTML=`<h1>Справочник</h1><form id="lookup">
    <input type="search" maxlength="120" placeholder="Название на русском или английском" aria-label="Запрос">
    <div class="actions">${Object.entries(labels).map(([id,title])=>
      `<button type="button" data-category="${id}" aria-pressed="${!id}">${title}</button>`).join('')}</div>
    <input hidden name="source" placeholder="Книга, например PHB" aria-label="Книга" maxlength="28">
    <button class="primary">Искать в TTG Club</button></form>
    <div id="results" aria-live="polite"></div><section id="detail" hidden></section>`;
  const form=$('#lookup'), results=$('#results'), detail=$('#detail');
  let category='', rows=[], request, serial=0, position=0;
  form.onclick=event=>{
    const button=event.target.closest('[data-category]');
    if(!button)return;
    category=button.dataset.category;
    for(const option of form.querySelectorAll('[data-category]'))option.setAttribute('aria-pressed',String(option===button));
    form.elements.source.hidden=!category;
    results.replaceChildren();
    serial++;
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const query=form.querySelector('input').value.trim();
    if(!category&&query.length<2){results.textContent='Введите от двух символов или выберите раздел.';return;}
    request={category,query,source:form.elements.source.value.trim().toUpperCase(),page:0};
    list();
  };
  async function load(params,host){
    const id=++serial;
    host.textContent='Загрузка…';
    try{
      const response=await fetch('/api',{method:'POST',headers:{Authorization:token,'Content-Type':'application/json'},
        body:JSON.stringify({type:'reference',...params})});
      const answer=await response.json();
      if(id!==serial||!host.isConnected)return;
      if(!response.ok||answer.retry||!answer.entries&&!answer.sections)throw Error();
      return answer;
    }catch{
      if(id===serial)host.textContent='Справочник недоступен. Проверьте сеть и повторите поиск.';
    }
  }
  async function list(){
    const data=await load(request,results);
    if(!data)return;
    rows=data.entries;
    results.innerHTML=rows.map((row,index)=>`<button class="lookup-row" data-result="${index}">
      ${esc(row.title)}<small>${[row.english,labels[row.type],row.source].filter(Boolean).map(esc).join(' · ')}</small></button>`).join('')||'<p>Ничего не найдено</p>';
    if(data.limited)results.insertAdjacentHTML('beforeend','<small>Показаны первые результаты. Уточните запрос.</small>');
    results.insertAdjacentHTML('beforeend',`<div class="actions">${request.page?'<button data-step="-1">Назад</button>':''}
      ${data.hasNext?'<button data-step="1">Ещё →</button>':''}</div>`);
  }
  results.onclick=async event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.step){request.page+=Number(button.dataset.step);scrollTo(0,0);return list();}
    const row=rows[button.dataset.result];
    position=scrollY;
    form.hidden=results.hidden=true;
    detail.hidden=false;
    detail.innerHTML='<button>← К результатам</button><div></div>';
    detail.querySelector('button').onclick=()=>{
      serial++;
      detail.hidden=true;
      form.hidden=results.hidden=false;
      scrollTo(0,position);
    };
    scrollTo(0,0);
    const host=detail.querySelector('div');
    const data=await load({category:row.type,slug:row.slug},host);
    if(!data)return;
    const paragraphs=copy=>copy.map(text=>`<p>${esc(text)}</p>`).join('');
    host.innerHTML=`<h2>${esc(data.title)}</h2><small>${esc(data.english)} · ${esc(data.source)}</small>`+
      data.facts.map(([name,value])=>`<p><b>${esc(name)}</b> ${esc(value)}</p>`).join('')+
      data.sections.map(section=>`<h3>${esc(section.title)}</h3>${paragraphs(section.copy||[])}`+
        (section.actions||[]).map(action=>`<b>${esc(action.name)}</b>${paragraphs(action.copy)}`).join('')).join('');
  };
}
