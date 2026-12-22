import { initiativeRoll } from './initiative.mjs';

export const followsOwner = row => row.ownerId != null && !row.independent;

export function newPet(owner, pet, id, roll, prepared = false) {
  const bonus = pet.bonus ?? 0;
  const rolled = pet.independent && !prepared ? initiativeRoll(bonus, 'normal', false, roll) : null;
  return {
    id, ownerId: owner.id, name: pet.name, role: 'Питомец', side: 'ally',
    max: pet.hp, hp: pet.hp, temp: 0, armor: pet.armor, speeds: `${pet.speed} фт.`,
    initiative: rolled?.total ?? owner.initiative, bonus: pet.independent ? bonus : owner.bonus ?? 0, effects: [],
    ...(pet.independent ? { independent: true } : {}),
    ...(rolled ? { lastInitiativeRoll: rolled } : {})
  };
}

export function withPets(order) {
  const attached = new Map();
  for (const fighter of order) {
    if (!followsOwner(fighter)) continue;
    if (!attached.has(fighter.ownerId)) attached.set(fighter.ownerId, []);
    attached.get(fighter.ownerId).push(fighter);
  }
  return order.filter(fighter => !followsOwner(fighter)).flatMap(fighter => [
    fighter, ...(attached.get(fighter.id) ?? []).map(pet => {
      pet.initiative = fighter.initiative;
      return pet;
    })
  ]);
}
