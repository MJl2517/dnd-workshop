import { selection } from '../campaigns/context.mjs';

export const priorities = {
  monsters: { homebrew: 'Хоумбрю сеттинга', srd: 'Встроенный SRD', ttg: 'TTG Club' },
  rules: { local: 'Правила сеттинга и кампании', ttg: 'TTG Club' }
};

export function searchPriority(domain) {
  const value = localStorage.getItem('workshop.search.priority.' + domain);
  return Object.hasOwn(priorities[domain], value) ? value : Object.keys(priorities[domain])[0];
}

export function saveSearchPriority(domain, value) {
  if (Object.hasOwn(priorities, domain) && Object.hasOwn(priorities[domain], value)) {
    localStorage.setItem('workshop.search.priority.' + domain, value);
  }
}

export function localRules(state) {
  const { setting, campaign } = selection(state);
  return [setting, campaign].flatMap(entity => (entity?.specialRules ?? []).map(rule => ({ ...rule, source: entity.name })));
}
