import {records} from '../workshop/records.mjs';
import { $, encode, ipcMessage } from '../../renderer/ui/markup.mjs';
import { selection, systemLabel } from '../campaigns/context.mjs';
import { materialLabels } from '../campaigns/content.mjs';
import { categories } from '../reference/catalog.mjs';
import { entryButtons, sourceOptions } from '../reference/view.mjs';
import { factionsFor, factionText } from '../reputation/model.mjs';
import { npcCatalog, npcText } from '../npcs/model.mjs';
import { creatureText } from '../bestiary/model.mjs';
import { sourceName as creatureSource } from '../bestiary/view.mjs';
import { chronicleKey, chronicleRecords } from '../sessions/chronicle-records.mjs';
import { localRules, searchPriority } from './preferences.mjs';

const initiativeHelp = ['rules', 'Очередь инициативы', 'После последнего участника начинается следующий раунд. Выбор строки меняет цель редактирования ОЗ.'];
const normalize = text => text.toLowerCase().replaceAll('ё', 'е');

export function setupSearch(getState, getCampaign, reference, openReferenceEntry, openNpc, openFaction, bestiary, openChronicle) {
  const dialog = $('#search');
  const queryInput = $('#query');
  const results = $('#results');
  const ttg = $('#search-ttg');
  const ttgToggle = $('#search-ttg-toggle');
  const ttgCategory = $('#search-ttg-category');
  const ttgSource = $('#search-ttg-source');
  const ttgStatus = $('#search-ttg-status');
  const ttgResults = $('#search-ttg-results');
  const priorityResults = $('#search-priority-results');
  const ttgRetry = $('#search-ttg-retry');
  let matches = [];
  let entries = [];
  let shown = [];
  let primary = [];
  let limited = false;
  let searchRevision = 0;
  let debounce;
  let returnTo;
  ttgCategory.insertAdjacentHTML('beforeend', Object.entries(categories).map(([key, label]) =>
    `<option value="${key}">${label}</option>`).join(''));
  sourceOptions(ttgSource, []);

  function updateResults() {
    const campaign = getCampaign();
    const { setting, system } = selection(getState());
    const query = normalize(queryInput.value.trim());
    const scope = [];
    if (campaign) {
      const profile=getState().profiles[campaign.id];
      const cards=['scenes','items'].flatMap(kind=>records(campaign,profile,kind).map(row=>
        [kind,row.title,[row.text,row.owner,row.count!=null?'Количество · '+row.count:'',row.tags.join(' · ')].filter(Boolean).join(' · '),'Заметки мастера',row.notes]));
      scope.push(...[...campaign.quick,...campaign.materials.filter(([kind])=>kind!=='scenes'),...cards].map(material=>({material,scope:campaign.name})));
    }
    if (query) scope.push(...npcCatalog(getState()).map(npc => ({
      material: ['npc', npc.name, npcText(npc)], scope: npc.origin, npcId: npc.id
    })));
    if (query && campaign) scope.push(...factionsFor(getState()).map(faction => ({
      material: ['faction', faction.name, factionText(faction)], scope: campaign.name, factionId: faction.id
    })));
    if (query && campaign) scope.push(...chronicleRecords(getState().profiles[campaign.id]).map(item => ({
      material: ['chronicle', item.title, [item.planned, item.happened, ...(item.tags ?? [])].join(' ')],
      scope: campaign.name, chronicleId: chronicleKey(item)
    })));
    if (query.length >= 2 && bestiary) scope.push(...[...bestiary.local(), ...bestiary.srd].map(monster => ({
      material: ['monster', monster.name, creatureText(monster)], scope: creatureSource(monster), monster
    })));
    if (setting?.description) scope.push({ material: ['rules', setting.name, setting.description], scope: setting.name });
    if (system?.id === 'dnd') scope.push({ material: initiativeHelp, scope: systemLabel(system) });
    if (query) scope.push(...localRules(getState()).map(rule => ({
      material: ['rules', rule.name, rule.text], scope: rule.source
    })));
    const monsterSource = searchPriority('monsters');
    const ruleSource = searchPriority('rules');
    const rank = item => item.monster?.source === monsterSource || item.material[0] === 'rules' && ruleSource === 'local' ? 1 : 0;
    const hint = item => {
      if (item.monster && item.monster.source !== monsterSource) return ' · Доп. источник';
      if (item.material[0] === 'rules' && ruleSource === 'ttg') return ' · Локальные правила';
      return '';
    };
    matches = scope
      .filter(({ material }) => normalize(material.slice(1).join(' ')).includes(query))
      .sort((a, b) => rank(b) - rank(a) || Number(normalize(b.material[1]).includes(query)) - Number(normalize(a.material[1]).includes(query)));
    results.innerHTML = matches.slice(0, 40).map((item, index) => {
      const { material: [type, title], scope } = item;
      return `<button class="result" type="button" data-result="${index}"><strong>${encode(title)}</strong><small>${{ faction: 'Фракция', monster: 'Бестиарий' }[type] ?? materialLabels[type]} · ${encode(scope)}${hint(item)}</small></button>`;
    }).join('')
      || '<p class="muted">Совпадений нет.</p>';
    if (matches.length > 40) results.insertAdjacentHTML('beforeend', '<p class="caption">Показаны первые 40 совпадений. Уточните запрос.</p>');
  }

  function filterTtg() {
    const filtered = entries.filter(entry => (!ttgCategory.value || entry.type === ttgCategory.value) &&
      (!ttgSource.value || entry.source === ttgSource.value));
    primary = filtered.filter(item => item.type === 'bestiary' && searchPriority('monsters') === 'ttg' ||
      item.type === 'glossary' && searchPriority('rules') === 'ttg');
    shown = filtered.filter(item => !primary.includes(item));
    priorityResults.hidden = !primary.length;
    priorityResults.innerHTML = primary.length ? '<h3 class="search-section-title">TTG Club · приоритетный источник</h3>' +
      entryButtons(primary, 'ttg-primary') : '';
    ttgResults.innerHTML = entryButtons(shown, 'ttg-result');
    ttgStatus.textContent = filtered.length
      ? limited ? 'Показаны совпадения среди первых 120 результатов. Уточните запрос.' : ''
      : 'Нет совпадений в выбранных разделах и источниках.';
  }

  function cancelTtg() {
    clearTimeout(debounce);
    ++searchRevision;
    reference({ type: 'cancel', scope: 'search' }).catch(() => {});
  }

  function updateTtg(delay = 320) {
    cancelTtg();
    priorityResults.hidden = true;
    priorityResults.innerHTML = '';
    ttg.hidden = !ttgToggle.checked;
    if (ttg.hidden) return;
    ttgResults.innerHTML = '';
    entries = [];
    shown = [];
    ttgRetry.hidden = true;
    const query = queryInput.value.trim();
    if (query.length < 2 || query.length > 120) {
      ttgStatus.textContent = 'Для поиска на TTG Club введите от 2 до 120 символов.';
      return;
    }
    const revision = searchRevision;
    ttgStatus.textContent = 'Ищем в TTG Club…';
    debounce = setTimeout(async () => {
      try {
        const answer = await reference({ type: 'search', query });
        if (revision !== searchRevision || !answer) return;
        ({ entries, limited } = answer);
        sourceOptions(ttgSource, entries);
        filterTtg();
      } catch (error) {
        if (revision !== searchRevision) return;
        ttgStatus.textContent = ipcMessage(error);
        ttgRetry.hidden = false;
      }
    }, delay);
  }

  function open() {
    if (!getState() || $('dialog[open]')) return;
    returnTo = document.activeElement;
    queryInput.value = '';
    ttgToggle.checked = false;
    ttgCategory.value = '';
    ttgSource.value = '';
    updateResults();
    updateTtg();
    dialog.showModal();
    queryInput.focus();
  }

  $('#search-open').addEventListener('click', open);
  queryInput.addEventListener('input', () => {
    updateResults();
    if (ttgToggle.checked) updateTtg();
  });
  ttgToggle.addEventListener('change', () => updateTtg(0));
  ttgCategory.addEventListener('change', () => { if (entries.length) filterTtg(); });
  ttgSource.addEventListener('change', () => { if (entries.length) filterTtg(); });
  ttgRetry.addEventListener('click', () => updateTtg(0));
  ttgResults.addEventListener('click', event => {
    const button = event.target.closest('[data-ttg-result]');
    if (button) openReferenceEntry(shown[button.dataset.ttgResult], button);
  });
  priorityResults.addEventListener('click', event => {
    const button = event.target.closest('[data-ttg-primary]');
    if (button) openReferenceEntry(primary[button.dataset.ttgPrimary], button);
  });
  dialog.addEventListener('close', cancelTtg);
  results.addEventListener('click', event => {
    const button = event.target.closest('[data-result]');
    if (!button) return;
    const { material: [, title, text, secretTitle, secret], scope, npcId, factionId, monster, chronicleId } = matches[button.dataset.result];
    if (npcId || factionId || monster || chronicleId) {
      dialog.close();
      if (npcId) openNpc(npcId, returnTo);
      else if (factionId) openFaction(factionId, returnTo);
      else if (chronicleId) openChronicle(chronicleId, returnTo);
      else bestiary.openResult(monster, returnTo);
      return;
    }
    results.innerHTML = `<article class="result-detail"><p class="caption">${encode(scope)}</p><h3 tabindex="-1">${encode(title)}</h3><p>${encode(text)}</p>${secret ? `<p class="side-note"><strong>${encode(secretTitle)}.</strong> ${encode(secret)}</p>` : ''}</article>`;
    results.querySelector('h3').focus();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (event.target.closest('select')) return;
    const items = [...dialog.querySelectorAll('[data-ttg-primary], [data-result], [data-ttg-result]')].filter(item => !item.closest('[hidden]'));
    if (!items.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? Math.min(items.length - 1, current + 1) : Math.max(0, current - 1);
    items[next].focus();
  });
  document.addEventListener('keydown', event => {
    if (!(event.key === '/' || event.code === 'Slash') || event.ctrlKey || event.altKey || event.metaKey ||
        event.repeat || event.isComposing || event.target.closest?.('input,textarea,select,[contenteditable]') ||
        $('dialog[open]')) return;
    event.preventDefault();
    open();
  });
}
