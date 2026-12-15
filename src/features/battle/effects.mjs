import { nonemptyText } from '../../state/validation.mjs';
import { effectEnd } from './turns.mjs';

// Short D&D 2024 rules reminders. Effect descriptions stay in the master's UI.
export const statusRules = {
  Бессознательный: 'Недееспособен и лежит ничком. Скорость 0. Автопровал спасбросков Силы и Ловкости. Атаки с преимуществом, попадания в пределах 5 футов критические.',
  Захваченный: 'Скорость 0. Атаки по другим целям с помехой. Схватившее существо может перемещать цель.',
  Схваченный: 'Скорость 0. Атаки по другим целям с помехой. Схватившее существо может перемещать цель.',
  Испуганный: 'Помеха на проверки и атаки, пока источник страха виден. Нельзя добровольно приблизиться к источнику.',
  Истощение: 'Каждый уровень даёт −2 к тестам к20 и −5 футов скорости. Шестой уровень смертелен.',
  Недееспособный: 'Нельзя действовать, говорить и поддерживать концентрацию. Инициатива с помехой.',
  Невидимый: 'Обычно атаки существа с преимуществом, по нему с помехой. Инициатива с преимуществом. Видящие его существа обходят эти преимущества в бою.',
  Оглохший: 'Не слышит и автоматически проваливает проверки, требующие слуха.',
  Окаменевший: 'Недееспособен, скорость 0. Автопровал спасбросков Силы и Ловкости. Атаки по нему с преимуществом. Сопротивление урону и иммунитет к состоянию Отравленный.',
  Опутанный: 'Скорость 0. Собственные атаки и спасброски Ловкости с помехой, атаки по нему с преимуществом.',
  Ослеплённый: 'Не видит и проваливает проверки зрения. Собственные атаки с помехой, по нему с преимуществом.',
  Отравленный: 'Помеха на атаки и проверки характеристик.',
  Очарованный: 'Нельзя атаковать очаровавшего или вредить ему способностями. Он получает преимущество в социальных проверках с целью.',
  Парализованный: 'Недееспособен, скорость 0. Автопровал спасбросков Силы и Ловкости. Атаки по нему с преимуществом, а попадания в пределах 5 футов критические.',
  Распластанный: 'Нужно встать за половину скорости или ползти. Собственные атаки с помехой. По цели в пределах 5 футов атакуют с преимуществом, дальше с помехой.',
  Ошеломлённый: 'Недееспособен, проваливает спасброски Силы и Ловкости. Атаки по нему с преимуществом.',
  Концентрация: 'После получения урона спасбросок Телосложения с КС 10 или половиной урона, если это больше (максимум 30). Недееспособность прекращает концентрацию.'
};

const incapacitating = ['Бессознательный', 'Недееспособный', 'Ошеломлённый', 'Парализованный', 'Окаменевший'];
const dependencies = ['Бессознательный', 'Недееспособный', 'Распластанный'];
const canonical = { Схваченный: 'Захваченный', Опрокинутый: 'Распластанный' };
const english = ['unconscious', 'grappled', 'grappled', 'frightened', 'exhaustion', 'incapacitated', 'invisible', 'deafened',
  'petrified', 'restrained', 'blinded', 'poisoned', 'charmed', 'paralyzed', 'prone', 'stunned', 'concentrating'];
export const statusIcons = Object.fromEntries(Object.keys(statusRules).map((label, index) => [label, english[index]]));

function immune(fighter, label) {
  const values = (fighter.block?.conditionImmunities ?? '').toLocaleLowerCase().split(/[,;·]/).map(value => value.trim());
  return values.some(value => value === label.toLocaleLowerCase() || value === statusIcons[label]);
}

export function addEffect(battle, fighter, action) {
  const label = nonemptyText(action.label, 80, true);
  const status = action.standard === true && Object.hasOwn(statusRules, label) ? canonical[label] ?? label : undefined;
  const names = status === 'Бессознательный' ? dependencies : [status ?? label];
  const visible = action.visible === true;
  const time = effectEnd(battle, action.rounds, action.boundary ?? 'round', action.anchorId ?? fighter.id);
  const current = fighter.effects ??= [];
  if (status && immune(fighter, status)) throw new Error('В статблоке указан иммунитет к этому состоянию.');
  if (status === 'Концентрация' && current.some(effect => incapacitating.includes(effect.status))) {
    throw new Error('Существо с недееспособностью не может концентрироваться.');
  }
  const added = names.filter(name => !status || !immune(fighter, name) &&
    !current.some(effect => effect.status === name && effect.endsRound === time.endsRound && effect.boundary === time.boundary));
  if (current.length + added.length > 24) throw new Error('На участнике уже слишком много эффектов.');
  if (status && incapacitating.includes(status)) fighter.effects = current.filter(effect => effect.status !== 'Концентрация');
  for (const name of added) fighter.effects.push({ id: crypto.randomUUID(), label: name, visible, ...time,
    ...(status ? { status: name } : {}) });
}

export function setOutcome(battle, fighter, value) {
  if (fighter.side === 'lair') throw new Error('Для логова исход участника недоступен.');
  fighter.defeated = value === 'defeated';
  fighter.escaped = value === 'escaped';
  fighter.effects = (fighter.effects ?? []).filter(effect => !effect.fromDefeat);
  if (fighter.defeated) {
    fighter.effects = fighter.effects.filter(effect => effect.status !== 'Концентрация');
    for (const status of dependencies) {
      if (fighter.effects.length === 24) break;
      if (!immune(fighter, status) && !fighter.effects.some(effect => effect.status === status)) {
        fighter.effects.push({ id: crypto.randomUUID(), label: status, visible: true, expiresIn: null, status, fromDefeat: true });
      }
    }
  }
}

export function syncHealthOutcome(battle, fighter) {
  if (fighter.hp === 0 && !fighter.defeated && !fighter.escaped) setOutcome(battle, fighter, 'defeated');
  else if (fighter.hp > 0 && fighter.defeated) setOutcome(battle, fighter, 'active');
}
