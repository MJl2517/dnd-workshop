import {periods} from './harptos.mjs';

export function dateFields(reading,name='date'){
  if(reading?.calendar!=='harptos')return `<label class="monster-field">${name==='date'?'Игровая дата':'Дата срока'}<input name="${name}" type="date" min="0001-01-01" max="9999-12-31" required value="${reading?.date??''}"></label>`;
  const [year,period,num]=(reading.date||'-01-01').split('-').map(Number);
  return `<label class="monster-field">Год ЛД<input required type="number" min="1" max="9999" name="${name}-year" value="${year||''}"></label>
    <label class="monster-field">Месяц или праздник<select name="${name}-period" data-period>
    ${periods.map(row=>`<option value="${row.code}" ${row.code===period?'selected':''}>${row.name}</option>`).join('')}</select></label>
    <label class="monster-field" ${period>12?'hidden':''}>День<input type="number" required min="1" max="30" name="${name}-day" value="${num}"></label>`;
}
export function readDate(data,name='date'){
  if(!data.has(name+'-period'))return data.get(name);
  const part=(key,size=2)=>String(Number(data.get(name+'-'+key))).padStart(size,'0');
  return [part('year',4),part('period'),Number(part('period'))>12?'01':part('day')].join('-');
}

document.addEventListener('change',({target})=>{
  if(!target.matches('[data-period]'))return;
  const input=target.form.elements.namedItem(target.name.replace('-period','-day'));
  input.closest('label').hidden=Number(target.value)>12;
  if(Number(target.value)>12)input.value=1;
});
