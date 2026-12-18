import { createHash } from 'node:crypto';
import { nativeImage } from 'electron';
import { selection } from '../campaigns/context.mjs';
import { pickCover } from '../context-cards/local-cover.mjs';
import { combatPortraitUrl, fetchTtgPortrait, ttgImageUrl } from './ttg-portrait.mjs';

const portraitId = /^[a-f0-9]{64}$/;
const limit = 128;
const templateRefs = template => template.groups?.map(group => group.portraitId) ?? [];
const battleRefs = battle => battle?.order.map(fighter => fighter.portraitId) ?? [];
const profileRefs = profile => [
  ...Object.values(profile?.partyDetails ?? {}).map(detail => detail.portraitId),
  ...(profile?.encounters ?? []).flatMap(templateRefs), ...battleRefs(profile?.battle),
  ...(profile?.savedFights ?? []).flatMap(battleRefs), ...(profile?.completedFights ?? []).flatMap(battleRefs)
];
const settingRefs = setting => setting?.bestiary?.map(block => block.portraitId) ?? [];
export const combatPortraitRecord = bytes => ({ id: createHash('sha256').update(bytes).digest('hex'), bytes });

export function combatPortraits(window, database, getState) {
  const pending = new Map();
  const remote = new Map();
  let generation = 0;
  let picker;
  const context = () => {
    const state = getState();
    return `${state.context.setting ?? ''}|${state.context.campaign ?? ''}`;
  };
  const visible = () => {
    const state = getState();
    const { setting, campaign } = selection(state);
    return new Set([...settingRefs(setting), ...profileRefs(state.profiles[campaign?.id])]);
  };
  const staged = id => pending.get(id)?.context === context() ? pending.get(id).bytes : undefined;
  const read = id => combatPortraitUrl(portraitId.test(id ?? '') ? database.combatPortrait(id) : null);
  const changes = action => {
    if (action.type === 'save-encounter') return Array.isArray(action.fields?.groups) ? templateRefs(action.fields) : [];
    if (action.type === 'add-fight-group') return [action.group?.portraitId];
    if (['save-creature', 'save-party-member', 'update-fighter', 'battle-ttg-portrait'].includes(action.type)) return [action.fields?.portraitId];
    return [];
  };

  function stage(bytes, scope) {
    const { id } = combatPortraitRecord(bytes);
    if (pending.size >= limit) pending.delete(pending.keys().next().value);
    pending.set(id, { context: scope, bytes });
    return { id, url: combatPortraitUrl(bytes) };
  }

  return {
    async handle({ type, ids, paths, artToken } = {}) {
      if (type === 'read') {
        if (!Array.isArray(ids) || ids.length > limit || ids.some(id => typeof id !== 'string' || !portraitId.test(id))) {
          throw new Error('Проверьте список портретов.');
        }
        const accessible = visible();
        return Object.fromEntries([...new Set(ids)].map(id =>
          [id, combatPortraitUrl(staged(id)) ?? (accessible.has(id) ? read(id) : null)]));
      }
      if (type === 'ttg' && getState().context.campaign && Array.isArray(paths) && paths.length <= 4) {
        const scope = context();
        const revision = generation;
        const signal = AbortSignal.timeout(4200);
        for (const url of new Set(paths.map(path => ttgImageUrl(path)).filter(Boolean))) {
          if (revision !== generation || signal.aborted) break;
          if (!remote.has(url)) {
            if (remote.size >= 24) remote.delete(remote.keys().next().value);
            remote.set(url, fetchTtgPortrait(url, signal).catch(() => null));
          }
          const bytes = await remote.get(url);
          if (!bytes) remote.delete(url);
          if (bytes && revision === generation) return stage(bytes, scope);
        }
        return null;
      }
      if (type !== 'pick' || !getState().context.setting) throw new Error('Выберите контекст для портрета.');
      const request = { context: context() };
      picker = request;
      try {
        const image = await pickCover(window, 'Выберите портрет', artToken);
        if (!image || picker !== request || request.context !== context()) return null;
        const source = nativeImage.createFromBuffer(image.thumbnail);
        const { width, height } = source.getSize();
        const side = Math.min(width, height);
        const bytes = source.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side })
          .resize({ width: Math.min(side, 192), quality: 'best' }).toJPEG(83);
        if (!bytes.length) throw new Error('Не удалось подготовить портрет.');
        return stage(bytes, request.context);
      } finally { if (picker === request) picker = undefined; }
    },
    prepare(action) {
      const ids = [...new Set(changes(action).filter(id => id != null && id !== ''))];
      if (!ids.length) return [];
      const accessible = visible();
      const writes = [];
      for (const id of ids) {
        if (typeof id !== 'string' || !portraitId.test(id)) throw new Error('Проверьте выбранный портрет.');
        const bytes = staged(id);
        if (bytes) writes.push({ id, bytes });
        else if (!accessible.has(id) || !database.combatPortrait(id)) throw new Error('Снова выберите портрет в этой кампании.');
      }
      return writes;
    },
    read,
    reset() { pending.clear(); remote.clear(); generation++; picker = undefined; },
    committed(writes) { for (const { id } of writes) pending.delete(id); }
  };
}
