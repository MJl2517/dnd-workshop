import { integer, nonemptyText } from '../../state/validation.mjs';

export function readPet(fields) {
  const { name, hp, speed, armor } = fields ?? {};
  if (!integer(hp, 1, 9999) || !integer(speed, 0, 999) || !integer(armor, 0, 99)) {
    throw new Error('Проверьте ОЗ, скорость и КД питомца.');
  }
  const { participates = true, independent = false, bonus = 0 } = fields;
  if (typeof participates !== 'boolean' || typeof independent !== 'boolean' || !integer(bonus, -20, 20)) {
    throw new Error('Проверьте участие и бонус инициативы питомца.');
  }
  return { name: nonemptyText(name, 90, true), hp, speed, armor, participates, independent, bonus };
}

export function petsFor(profile, id) {
  if (!id || !profile?.party?.some(member => member.id === id)) return [];
  return profile.partyDetails?.[id]?.pets ?? [];
}

export function applyPetAction(profile, { type, id, petId, fields }) {
  if (!profile.party?.some(member => member.id === id)) throw new Error('Герой недоступен в этой кампании.');
  const details = profile.partyDetails ??= {};
  const member = details[id] ??= {};
  const pets = member.pets ??= [];
  if (type === 'save-party-pet' && petId === null) {
    if (pets.length >= 12) throw new Error('У одного героя может быть до 12 питомцев.');
    pets.push({ id: crypto.randomUUID(), ...readPet(fields) });
    return;
  }
  const index = pets.findIndex(pet => pet.id === petId);
  if (index < 0) throw new Error('Питомец недоступен у этого героя.');
  if (type === 'remove-party-pet') pets.splice(index, 1);
  else Object.assign(pets[index], readPet(fields));
}
