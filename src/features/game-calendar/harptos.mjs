// Both calendars count elapsed days from 1 January of year 1. Switching views keeps quest deadlines intact.
const day=86400000;
const origin=Date.parse('0001-01-01T00:00Z');
const months=['Хаммер','Алтуриак','Чес','Тарсак','Миртул','Киторн','Флеймрул','Элеасис','Элейнт','Марпенот','Уктар','Найтол'];
const festivals={1:'Середина зимы',4:'Зелёные травы',7:'Середина лета',9:'Праздник урожая',11:'Пир Луны'};
export const periods=months.flatMap((name,i)=>{
  const month=i+1;
  const rows=[{name,code:month,length:30}];
  if(festivals[month]) rows.push({name:festivals[month],code:month+12,length:1});
  if(month===7) rows.push({name:'Встреча Щитов',code:25,length:1});
  return rows;
});
const yearStart=y=>(y-1)*365+Math.floor((y-1)/4);
const length=(row,y)=>row.code===25&&y%4!==0?0:row.length;
const pad=n=>String(n).padStart(2,'0');

export function harptosEpoch(date,time){
  const [year,period,num]=date.split('-').map(Number);
  const [hours,minutes]=time.split(':').map(Number);
  let days=yearStart(year);
  for(const row of periods){
    if(row.code===period && num>=1 && num<=length(row,year))
      return origin+(days+num-1)*day+(hours*60+minutes)*60000;
    days+=length(row,year);
  }
  throw new Error(period===25?'Встреча Щитов бывает только в годы, кратные четырём.':'Проверьте дату Фаэруна. В месяце 30 дней.');
}

export function harptosReading(epoch){
  const days=Math.floor((epoch-origin)/day);
  if(days<0||days>=yearStart(10000))return null;
  const year=Math.floor((4*days+3)/1461)+1;
  let index=days-yearStart(year);
  for(const row of periods){
    const count=length(row,year);
    if(index<count)return {calendar:'harptos',epoch,time:new Date(epoch).toISOString().slice(11,16),
      date:[String(year).padStart(4,'0'),pad(row.code),pad(index+1)].join('-'),
      label:(count===1?'':(index+1)+' ')+row.name+' · '+year+' ЛД'};
    index-=count;
  }
}
