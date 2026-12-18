export const sizes=['Крошечный','Маленький','Средний','Большой','Огромный','Исполинский'];
export const capacityFactor=[.5,1,1,2,4,8];
export const currencies=['copper','silver','electrum','gold','platinum'];
const valid=n=>Number.isFinite(n)&&n>=0&&n<=1e7;
function size(value){
  const key=String(value??'').trim().toLowerCase();
  const i=key==='громадный'?5:sizes.findIndex(s=>s.toLowerCase()===key);
  return i<0?null:i;
}

// Store only the fields needed for weight. Missing weight and empty inventory are distinct.
export function readPack(sheet,stats){
  if(!Array.isArray(sheet.inventory)||sheet.inventory.length>2000)return;
  const items=sheet.inventory.map(row=>({
    id:typeof row?.id==='string'&&row.id.length<=160?row.id:'',
    name:typeof row?.name==='string'?row.name.trim().slice(0,160):'Без названия',
    quantity:Number.isInteger(row?.quantity)&&valid(row.quantity)?row.quantity:null,
    weight:valid(row?.weight)?row.weight:null
  }));
  const coins=currencies.map(key=>sheet.currency?.[key]).map(n=>Number.isInteger(n)&&valid(n)?n:null);
  const known=items.reduce((sum,row)=>sum+row.weight*row.quantity,0)+coins.reduce((a,b)=>a+b,0)/50;
  const cap=sheet.carryingCapacity;
  const physical=size(sheet.size), loadSize=size(cap?.size)??physical;
  const strength=stats?.abilities?.strength?.score;
  const base=valid(cap?.custom)?cap.custom:Number.isFinite(strength)&&loadSize!==null?strength*15*capacityFactor[loadSize]:null;
  const bonus=Number.isFinite(cap?.bonus)?cap.bonus:0;
  return {items,coins,physical,loadSize,weight:Math.round(known*10)/10,
    incomplete:coins.includes(null)||items.some(r=>r.quantity===null||(!r.weight&&r.quantity)),
    capacity:base===null?null:Math.max(0,base+bonus)};
}
export function suggest(item){
  if(/фураж|^feed\b/i.test(item.name))return 'feed';
  if(/рацион|па[её]к|^rations?\b/i.test(item.name))return 'food';
  if(/зелье.*лечения|potion of .*healing/i.test(item.name)){
    if(/превосход|supreme/i.test(item.name))return 'supreme';
    if(/отличн|superior/i.test(item.name))return 'superior';
    if(/больш|greater/i.test(item.name))return 'greater';
    return 'heal';
  }
  return '';
}
export function packLabel(pack){
  return pack?(pack.incomplete?'от ':'')+pack.weight+' / '+(pack.capacity??'—')+' фнт. · '+pack.items.length+' поз. · '+(pack.coins[3]??'—')+' зм':'—';
}

