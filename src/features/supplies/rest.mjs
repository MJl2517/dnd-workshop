const hour=3600;
export function restWait(journey,id){
  const end=journey.restEnds?.[id];
  return end==null?0:Math.max(0,end+16*hour-journey.world);
}
export function restHours(profile,id){
  return profile.supplies?.people?.[id]?.rest??8;
}
export function validateRest(profile,journey,action,actors){
  if(!action.long){
    if(action.seconds<hour) throw Error('Короткий отдых длится минимум час.');
    return;
  }
  const interruptions=action.interruptions??0;
  if(!Number.isInteger(interruptions)||interruptions<0||interruptions>100)throw Error('Проверьте число прерываний.');
  for(const actor of actors){
    const wait=restWait(journey,actor.id);
    if(wait)throw Error(actor.name+' сможет начать отдых через '+Math.ceil(wait/60)+' мин.');
    const hours=restHours(profile,actor.id)+interruptions;
    if(action.seconds<hours*hour)throw Error(actor.name+': нужно минимум '+hours+' ч с учётом прерываний.');
  }
}

