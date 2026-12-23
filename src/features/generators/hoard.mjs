// DMG 2024 p. 120, including the 11–16 multiplier correction in errata v1.
export const treasure=[
  {cr:'0–4',dice:2,sides:4,mult:100,items:4,minus:1},
  {cr:'5–10',dice:8,sides:10,mult:100,items:3,minus:0},
  {cr:'11–16',dice:8,sides:8,mult:1000,items:4,minus:0},
  {cr:'17+',dice:6,sides:10,mult:10000,items:6,minus:0}
];
export const rarities=['Обычный','Необычный','Редкий','Очень редкий','Легендарный'];
export const tiers=[
  {levels:'1–4',ends:[54,91,100,100,100],awards:[6,4,1,0,0]},
  {levels:'5–10',ends:[30,81,98,100,100],awards:[10,17,6,1,0]},
  {levels:'11–16',ends:[11,34,70,93,100],awards:[3,7,11,7,2]},
  {levels:'17–20',ends:[0,0,20,64,100],awards:[0,0,5,11,9]}
];

export function rarity(tier,value){
  if(!tiers[tier]||!Number.isInteger(value)||value<1||value>100)throw Error('Нужен результат 1к100 от 1 до 100.');
  return tiers[tier].ends.findIndex(end=>value<=end);
}

export function percentile(n){
  return n===100?'00':String(n).padStart(2,'0');
}

export function interval(tier,index){
  const first=(tier.ends[index-1]??0)+1,last=tier.ends[index];
  return first>last?'—':percentile(first)+'–'+percentile(last);
}

import {equipment} from './equipment.mjs';


export const themes=['Магия','Вооружение','Инструменты','Реликвии'];

export function itemAt(theme,index,value){
  if(!Number.isInteger(value)||value<1||value>100)throw Error('Нужен бросок 1к100.');
  const result=equipment[theme]?.[index]?.find(([end])=>value<=end);
  if(!result)throw Error('Не найдена таблица предметов.');
  return result[1];
}

export function partyTier(profile,cr){
  const levels=(profile.party??[]).filter(hero=>profile.partyDetails?.[hero.id]?.present!==false)
    .map(hero=>hero.level).filter(level=>Number.isInteger(level)&&level>=1&&level<=20);
  if(!levels.length)return {tier:cr,level:null};
  const level=Math.floor(levels.reduce((sum,n)=>sum+n,0)/levels.length);
  return {tier:[4,10,16,20].findIndex(max=>level<=max),level};
}

export function hoard({cr,mode},profile,random=Math.random){
  const row=treasure[cr];
  if(!row||!['single','twice','double'].includes(mode))throw Error('Проверьте параметры.');
  const {tier,level}=partyTier(profile,cr);
  const roll=sides=>1+Math.floor(random()*sides);
  const copies=mode==='double'?2:1;
  const batches=Array.from({length:mode==='twice'?2:1},()=>{
    const dice=Array.from({length:row.dice},()=>roll(row.sides));
    const money=dice.reduce((a,b)=>a+b)*row.mult;
    const countDie=roll(row.items);
    const items=Array.from({length:countDie-row.minus},()=>{
      const themeDie=roll(4),theme=themes[themeDie-1];
      const check=roll(100),rank=rarity(tier,check);
      const die=roll(100);
      return {themeDie,theme,check,rank,die,name:itemAt(theme,rank,die)};
    });
    return {dice,money,countDie,items};
  });
  return {tier,level,batches,copies,gold:copies*batches.reduce((a,b)=>a+b.money,0),
    quantity:copies*batches.reduce((a,b)=>a+b.items.length,0)};
}
