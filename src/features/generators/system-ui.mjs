import {encode as e,icon,ipcMessage} from '../../renderer/ui/markup.mjs';
import {individual,coins,climates,weather,trinket} from './system.mjs';
import {trinkets} from './trinkets.mjs';

const entries=[
  ['hoard','Сокровищница','Золото и магические предметы'],
  ['individual','Индивидуальные сокровища','Монеты одного существа или группы'],
  ['weather','Погода','Температура, ветер и осадки'],
  ['trinket','Безделушки','100 необычных находок']
];
export const systemCatalog=`<section class="gen-builtin"><h3>Встроенные генераторы</h3>
  <div class="gen-tiles">${entries.map(([key,title,desc])=>`<button type="button" class="button" data-gen="${key}">
  <span><strong>${title}</strong><span class="caption">${desc}</span></span>${icon('arrow')}</button>`).join('')}</div></section>`;

const formula=r=>r.n+'к'+r.sides+(r.mult>1?' × '+r.mult:'');
const controls={
  individual:()=>`<div class="hoard-fields"><label>ПО существа<select name="cr">${coins.map((r,i)=>`<option value="${i}">${r.cr} · ${formula(r)} ${r.unit}</option>`).join('')}</select></label>
    <label>Число похожих существ<input type="number" min="1" value="1" name="count"></label></div>
    <label class="gen-toggle"><input type="checkbox" role="switch" name="average">Взять среднее значение</label>`,
  weather:()=>`<label class="gen-toggle"><input type="checkbox" role="switch" name="hb">HB поправка на климат региона</label>
    <label class="gen-climate" hidden>Тип местности<select name="terrain">${Object.entries(climates).slice(1).map(([key,[name]])=>`<option value="${key}">${name}</option>`).join('')}</select></label>`,
  trinket:()=>'<p class="caption">Бросьте 1к100, чтобы найти случайную безделушку.</p>'
};

export function openSystem(key,{panel,show,api,error}){
  const [,title]=entries.find(([id])=>id===key);
  show(title,`${controls[key]()}<div class="caption" data-info></div>
    <section class="hoard-output" aria-live="polite" hidden></section>
    ${key==='trinket'?`<details class="hoard-guide"><summary>Все безделушки · 100</summary><table class="gen-table"><tbody>
      ${trinkets.map((name,i)=>`<tr><td>${i+1}</td><td>${e(name)}</td></tr>`).join('')}</tbody></table></details>`:''}`,
    '<button class="button" data-gen="back">К списку</button><button class="button" data-copy-hoard hidden>Копировать результат</button><button class="button primary" data-generate>Бросить</button>');
  const field=name=>panel.querySelector('[name='+name+']');
  const info=panel.querySelector('[data-info]'),out=panel.querySelector('.hoard-output');
  const copy=panel.querySelector('[data-copy-hoard]'),generate=panel.querySelector('[data-generate]');
  const climate=()=>field('hb').checked?field('terrain').value:'base';
  function configure(){
    error('');copy.hidden=out.hidden=true;
    if(key==='individual'){
      const row=coins[field('cr').value];
      info.textContent='Среднее за одно существо · '+row.avg+' '+row.unit+'. Для группы умножаем один результат на число существ.';
      generate.textContent=field('average').checked?'Рассчитать':'Бросить';
    }
    if(key==='weather'){
      panel.querySelector('.gen-climate').hidden=!field('hb').checked;
      const [name,[normal,cold],[calm,light],[dry,weak]]=climates[climate()];
      info.textContent=(field('hb').checked?'HB · '+name:'Базовая таблица')+' · 3 × 1к20';
      for(const line of ['Холоднее '+(cold-normal)*5+'% · Теплее '+(20-cold)*5+'%',
        'Ветер · лёгкий '+(light-calm)*5+'% · сильный '+(20-light)*5+'%',
        'Осадки '+(20-dry)*5+'% · лёгкие '+(weak-dry)*5+'% · сильные '+(20-weak)*5+'%']){
        const div=document.createElement('div');div.textContent=line;info.append(div);
      }
    }
  }
  panel.querySelector('.gen-body').oninput=configure;configure();
  generate.onclick=()=>{
    try{
      error('');
      let lines;
      if(key==='individual'){
        const count=Number(field('count').value),cr=field('cr').value;
        const {dice,each,total,unit}=individual(cr,count,field('average').checked);
        lines=[total.toLocaleString('ru')+' '+unit,'ПО '+coins[cr].cr+' · '+(dice.length?formula(coins[cr])+' ['+dice.join(', ')+']':'Среднее')+' · '+each+' '+unit+' × '+count];
      }else if(key==='weather'){
        const place=climate();
        const {dice,delta,temperature,breeze,precipitation}=weather(place);
        lines=[place==='base'?'Погода':'Погода · HB · '+climates[place][0],
          'Температура · '+temperature+' [1к20 → '+dice[0]+(delta?', 1к4 → '+delta:'')+']',
          'Ветер · '+breeze+' [1к20 → '+dice[1]+']','Осадки · '+precipitation+' [1к20 → '+dice[2]+']'];
      }else{
        const {value,name}=trinket();
        lines=[name,'1к100 → '+value];
      }
      out.innerHTML='<h3>'+e(lines[0])+'</h3>'+lines.slice(1).map(line=>'<div>'+e(line)+'</div>').join('');
      copy.hidden=out.hidden=false;copy.textContent='Копировать результат';
      copy.onclick=async()=>{
        try{await api.generator({op:'copy-system',text:lines.join('\n')});copy.textContent='Скопировано';}
        catch(err){error(ipcMessage(err));}
      };
      out.scrollIntoView({block:'nearest'});
    }catch(err){error(err.message);}
  };
}
