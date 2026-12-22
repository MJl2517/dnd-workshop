import { markedText } from '../reference/inline.mjs';
import { encode, icon } from '../../renderer/ui/markup.mjs';
import { portraitField, portraitImage } from '../../renderer/ui/portrait.mjs';
import { abilityNames, creatureXp, hasCombatStats, statFacts, statSections } from './model.mjs';
import { parseCr } from './facets.mjs';

const abilities = ['СИЛ', 'ЛОВ', 'ТЕЛ', 'ИНТ', 'МДР', 'ХАР'];
export const editionName = code => code === '2024' || code === '2014' ? `D&D ${code}` : 'Редакция не указана';
export const sourceName = block => block.source === 'srd' ? 'SRD 5.2.1' :
  block.source === 'ttg' ? ['TTG Club', block.book].filter(Boolean).join(' · ') :
    block.source === 'homebrew' ? 'Хоумбрю сеттинга' : 'Ручной статблок';

export function ttgPreview(item, versions) {
  const impliedEdition = versions?.length && versions.every(version => version.startsWith('5.2')) ? '2024' :
    versions?.length && versions.every(version => version.startsWith('5.1')) ? '2014' : 'unknown';
  const metadata = item.creatureMetadata ?? {};
  return { id: 'ttg:' + item.slug, slug: item.slug, name: item.title, originalName: item.english,
    source: 'ttg', book: item.source, tags: [], preview: true, ...metadata,
    edition: metadata.edition && metadata.edition !== 'unknown' ? metadata.edition : impliedEdition };
}

export function statBlock(block) {
  const measures = [['КД', block.armor], ['Макс. ОЗ', block.hp], ['КО', block.cr || null], ['Опыт', creatureXp(block)],
    ['Инициатива', block.initiativeMod == null ? null : `${block.initiativeMod >= 0 ? '+' : ''}${block.initiativeMod}${block.initiativeScore == null ? '' : ` (${block.initiativeScore})`}`]];
  return `<article class="monster-stat">
      ${block.portraitId ? `<div class="monster-portrait">${portraitImage(block.portraitId)}</div>` : ''}
      <p class="caption">${encode(sourceName(block))} · ${editionName(block.edition)}${block.page ? ` · с. ${block.page}` : ''}</p>
      ${block.originalName && block.originalName !== block.name ? `<p class="caption">${encode(block.originalName)}</p>` : ''}
      ${!hasCombatStats(block) ? '<p class="side-note">Неполная карточка. Для боя нужны КД и максимальные ОЗ.</p>' : ''}
      <dl class="monster-measures">${measures.map(([label, value]) => `<div><dt>${label}</dt><dd>${encode(value ?? '—')}</dd></div>`).join('')}</dl>
      <dl class="monster-abilities">${abilityNames.map((key, index) => {
        const score = block.abilities?.[key];
        const mod = score == null ? null : Math.floor((score - 10) / 2);
        return `<div><dt>${abilities[index]}</dt><dd>${score ?? '—'} ${mod == null ? '' : `<small>(${mod >= 0 ? '+' : ''}${mod})</small>`}</dd></div>`;
      }).join('')}</dl>
      <dl class="monster-facts"><div><dt>Среда обитания</dt><dd>${encode(block.habitats?.length ? block.habitats.join(' · ') : 'Не указано')}</dd></div>
        ${block.source === 'ttg' && !block.size ? '<div><dt>Размер</dt><dd>Не указано</dd></div>' : ''}
        ${Object.entries(statFacts).filter(([key]) => block[key]).map(([key, label]) =>
        `<div><dt>${label}</dt><dd>${encode(block[key])}</dd></div>`).join('')}</dl>
      ${Object.entries(statSections).filter(([key]) => block[key]).map(([key, label]) =>
        `<section class="monster-prose"><h3>${label}</h3><p>${markedText(block[key], block.marks?.[key], encode)}</p></section>`).join('')}
      ${block.notes ? `<section class="monster-prose npc-gm"><h3>Заметки мастера</h3><p>${encode(block.notes)}</p></section>` : ''}
    </article>`;
}

export function creatureFields(block = {}) {
  const field = (name, label, type = 'text', limits = '') => `<label class="monster-field">${label}
    <input name="${name}" type="${type}" value="${encode(block[name] ?? '')}" ${limits}></label>`;
  const options = [['2024', 'D&D 2024'], ['2014', 'D&D 2014'], ['unknown', 'Без редакции']];
  return `<div class="portrait-layout">${portraitField(block.portraitId)}<div class="monster-editor">
      <section>
        ${field('name', 'Название', 'text', 'required maxlength="120" data-entry-initial')}
        ${field('originalName', 'Название на языке источника', 'text', 'maxlength="120"')}
        <label class="monster-field">Редакция<select name="edition">${options.map(([value, name]) =>
          `<option value="${value}" ${(block.edition ?? '2024') === value ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
        <div class="monster-edit-grid">
          ${field('armor', 'КД', 'number', 'min="0" max="99"')}
          ${field('hp', 'Макс. ОЗ', 'number', 'min="1" max="9999"')}
          ${field('cr', 'КО', 'text', 'maxlength="12" placeholder="Например, 1/4"')}
          ${field('xp', 'Опыт', 'number', 'min="0" max="2000000"')}
          ${field('initiativeMod', 'Модификатор инициативы', 'number', 'min="-30" max="50"')}
          ${field('initiativeScore', 'Постоянная инициатива', 'number', 'min="-20" max="70"')}
        </div>
        <div class="monster-edit-grid">${abilityNames.map((key, index) => `<label class="monster-field">${abilities[index]}
          <input name="${key}" type="number" min="1" max="30" value="${encode(block.abilities?.[key] ?? '')}"></label>`).join('')}</div>
        <div id="monster-tags-host"></div>
        ${field('habitats', 'Среды обитания через запятую', 'text', 'maxlength="320" placeholder="Например, лес, болото"')}
        <details ${block.speeds ? 'open' : ''}><summary>Скорости, чувства и прочие параметры</summary>
          <div class="monster-fact-fields">${Object.entries(statFacts).map(([key, label]) => field(key, label, 'text', 'maxlength="1200"')).join('')}</div>
        </details>
      </section>
      <section class="monster-text-fields">${[...Object.entries(statSections), ['notes', 'Заметки мастера']].map(([key, label]) =>
        `<label class="monster-field">${label}<textarea name="${key}" rows="3" maxlength="${key === 'notes' ? 12000 : 30000}">${encode(block[key] ?? '')}</textarea></label>`
      ).join('')}</section>
    </div></div>`;
}

export function creatureCard(block, index, allowed) {
  const type = block.subtype && !block.type?.toLocaleLowerCase('ru').includes(block.subtype.toLocaleLowerCase('ru'))
    ? [block.type, block.subtype].filter(Boolean).join(' · ') : block.type;
  const facts = [type, sourceName(block), block.edition !== 'unknown' && block.edition ? editionName(block.edition) : ''].filter(Boolean).join(' · ');
  const badges = [block.cr ? `ПО ${block.cr}` : 'ПО —', creatureXp(block) != null ? `${creatureXp(block)} XP` : 'XP —'].join(' · ');
  return `<article class="monster-card" data-card-id="${encode(block.id)}" data-card-source="${block.source}" data-card-edition="${encode(block.edition ?? 'unknown')}">
    ${portraitImage(block.portraitId)}
    <div class="monster-card-body">
      <h3><button class="monster-open" type="button" data-monster-open="${index}" title="${encode(block.originalName || block.name)}">${encode(block.name)}</button></h3>
      <p class="monster-card-facts">${encode(badges)}</p>
      <p class="caption monster-card-source" title="${encode(facts)}">${encode(facts)}</p>
    </div>
    <button class="button icon-button monster-book" type="button" data-monster-open="${index}" title="Статблок" aria-label="${block.preview ? 'Открыть' : 'Статблок'}">${icon('book')}</button>
    ${allowed && (block.preview || hasCombatStats(block)) ? `<button class="button primary icon-button" type="button" data-monster-pick="${index}" aria-label="В состав" title="В состав">${icon('plus')}</button>` : ''}
    <p class="caption monster-row-error" data-row-error role="status" hidden></p>
  </article>`;
}

export function creatureList(blocks, sort, picker) {
  const groups = new Map();
  for (const [index, block] of blocks.entries()) {
    const cr = parseCr(block.cr);
    const key = Number.isFinite(cr) ? String(cr) : 'unknown';
    const group = sort === 'name' ? 'flat' : key;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(creatureCard(block, index, picker));
  }
  const fractions = { '0.125': '1/8', '0.25': '1/4', '0.5': '1/2' };
  return [...groups].map(([key, cards]) => `<section class="monster-group">
    ${key === 'flat' ? '' : `<h2 class="monster-group-heading" data-cr-group="${key}">${key === 'unknown' ? 'ПО не указано' : `ПО ${fractions[key] ?? key}`}</h2>`}
    <div class="monster-grid">${cards.join('')}</div></section>`).join('');
}
