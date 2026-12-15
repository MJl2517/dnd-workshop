import { nonemptyText } from '../../state/validation.mjs';
import { contextNameKey } from '../campaigns/context.mjs';
import { resolveCard } from './context.mjs';

export function changeCard(state, action) {
  const { type, level, id, ruleId } = action;
  const card = resolveCard(state, level, id);
  if (!card) throw new Error('Карточка больше не доступна.');
  const { entity, campaign, setting, system } = card;

  if (type === 'edit-context-card') {
    const name = nonemptyText(action.name, 90, true);
    const description = nonemptyText(action.description, 6000);
    const peers = campaign ? state.campaigns.filter(item => item.settingId === setting.id)
      : state.settings.filter(item => item.systemId === system.id);
    if (peers.some(item => item !== entity && contextNameKey(item) === contextNameKey({ name }))) {
      throw new Error('В этой ветке уже есть запись с таким названием.');
    }
    Object.assign(entity, { name, description });
    return;
  }

  const rules = entity.specialRules ?? [];
  const index = rules.findIndex(item => item.id === ruleId);
  if (type === 'remove-context-rule') {
    if (index < 0) throw new Error('Правило больше не доступно.');
    rules.splice(index, 1);
    return;
  }
  if (ruleId !== null && index < 0) throw new Error('Правило больше не доступно.');
  if (index < 0 && rules.length >= 100) throw new Error('В карточке может быть до 100 правил.');
  const rule = {
    id: ruleId ?? crypto.randomUUID(),
    name: nonemptyText(action.name, 90, true),
    text: nonemptyText(action.text, 6000, true)
  };
  if (index === -1) rules.push(rule);
  else rules[index] = rule;
  entity.specialRules = rules;
}
