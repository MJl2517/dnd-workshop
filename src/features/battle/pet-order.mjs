export function newPet(owner, pet, id) {
  return {
    id, ownerId: owner.id, name: pet.name, role: 'Питомец', side: 'ally',
    max: pet.hp, hp: pet.hp, temp: 0, armor: pet.armor, speeds: `${pet.speed} фт.`,
    initiative: owner.initiative, bonus: owner.bonus ?? 0, effects: []
  };
}

export function withPets(order) {
  const attached = new Map();
  for (const fighter of order) {
    if (fighter.ownerId == null) continue;
    if (!attached.has(fighter.ownerId)) attached.set(fighter.ownerId, []);
    attached.get(fighter.ownerId).push(fighter);
  }
  return order.filter(fighter => fighter.ownerId == null).flatMap(fighter => [
    fighter, ...(attached.get(fighter.id) ?? []).map(pet => {
      pet.initiative = fighter.initiative;
      return pet;
    })
  ]);
}
