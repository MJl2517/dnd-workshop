import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browseBestiary, facetOptions, facetValues, freshFilters, parseCr } from '../src/features/bestiary/facets.mjs';
import { srd } from '../src/features/bestiary/srd-data.mjs';
import { bestiaryMetadata, bestiaryRequest, writeBestiaryParams } from '../src/features/bestiary/ttg-filters.mjs';
import { summarize } from '../src/features/reference/catalog.mjs';

test('Challenge ranges distinguish zero and fractions from unknown, with inclusive boundaries and stable sorting', () => {
  const cards = ['', '1/8', '1/4', '1/2', '0', '2'].map((cr, index) => ({ name: String(index), cr }));
  const filters = { ...freshFilters(), min: '0', max: '½', sort: 'cr-up' };
  assert.deepEqual(browseBestiary(cards, filters).matches.map(card => card.cr), ['0', '1/8', '1/4', '1/2']);
  assert.deepEqual(browseBestiary(cards, { ...filters, min: '', max: '', sort: 'cr-down' }).matches.map(card => card.cr),
    ['2', '1/2', '1/4', '1/8', '0', '']);
  assert.match(browseBestiary(cards, { ...filters, min: '2' }).rangeError, /граница/);
  assert(Number.isNaN(parseCr('1/3')));
  assert.equal(parseCr('0,125'), 0.125);
});

test('Facets combine with text, OR inside one group and AND across groups', () => {
  const cards = [
    { name: 'Forest wolf', type: 'Beast', size: 'Medium', source: 'homebrew', edition: '2024', habitats: ['Лес'] },
    { name: 'Swamp wolf', type: 'Undead', size: 'Medium', source: 'homebrew', edition: '2024', habitats: ['Болото'] },
    { name: 'Other wolf', type: 'Undead', size: 'Large', source: 'homebrew', edition: '2024', habitats: ['Лес'] },
    { name: 'Lost wolf', type: 'Beast', source: 'homebrew', edition: '2024' },
    { name: 'Marsh rat', type: 'Beast', size: 'Medium', source: 'homebrew', edition: '2024', habitats: ['Болото'] }
  ];
  const filters = { ...freshFilters(), query: 'Волк' };
  const options = facetOptions(cards);
  for (const [facet, labels] of Object.entries({ habitat: ['Лес', 'Болото'], type: ['Зверь', 'Нежить'],
    size: ['Средний'], edition: ['D&D 2024'], origin: ['Хоумбрю'], source: ['Хоумбрю сеттинга'] })) {
    for (const label of labels) filters.facets[facet].add(options[facet].find(option => option.label === label).key);
  }
  assert.deepEqual(browseBestiary(cards, filters).matches.map(card => card.name), ['Forest wolf', 'Swamp wolf']);
  assert.deepEqual(facetValues(cards[3]).habitat.map(value => value.key), ['unknown']);
  assert.deepEqual(facetOptions(srd).habitat.map(value => value.label), ['Не указано']);
  assert.deepEqual(facetValues({ source: 'srd', type: 'or Small Undead', size: 'Medium' }).size.map(value => value.label),
    ['Средний', 'Маленький']);
});

test('TTG facets translate real option codes and leave unavailable row fields unknown', () => {
  const official = { key: 'OFFICIAL', values: [{ name: 'Бестиарий', value: 'MM' }] };
  const group = (key, values) => ({ key, values: values.map(([value, name]) => ({ value, name })) });
  const meta = bestiaryMetadata({ sources: [official], filters: [
    group('cr', [[-1,'—'],[10,'0'],[25,'1/8'],[50,'1/4'],[100,'1/2'],[200,'1']]),
    group('type', [['FEY','Фея'],['BEAST','Зверь']]),
    group('size', [['SMALL','Маленький']]),
    group('habitat', [['FOREST','Лес'],['DESERT','Пустыня']]),
    group('srdVersion', [['5.2','SRD 5.2'],['5.2.1','SRD 5.2.1']])
  ] });
  const filters = { ...freshFilters(), min: '0', max: '1/4', sort: 'cr-up' };
  for (const [facet, choices] of Object.entries(meta.options)) {
    if (facet === 'tags' || facet === 'origin') continue;
    for (const option of choices) filters.facets[facet].add(option.key);
  }
  const plan = bestiaryRequest(filters, meta);
  const params = new URLSearchParams();
  writeBestiaryParams(params, plan.criteria);
  assert.deepEqual(Object.fromEntries(params), { grouping: 'CHALLENGE_RATING', sorting: 'CHALLENGE_RATING',
    cr: '0,10,25,50', type: 'FEY,BEAST', type_union: '1', habitat: 'FOREST,DESERT', habitat_union: '1',
    size: 'SMALL', source: 'MM', srdVersion: '5.2,5.2.1' });
  assert.throws(() => writeBestiaryParams(params, { habitat: ['FOREST&source=elsewhere'] }), /фильтры/);
  const row = summarize({ url: 'goblin-warrior-mm', name: { rus: 'Гоблин воин' },
    challengeRailing: '1/4', experience: 50, type: 'Фея (гоблиноид)', typeCodes: ['FEY'], subtype: 'гоблиноид' }, 'bestiary').creatureMetadata;
  assert.deepEqual([row.cr, row.xp, row.size, row.edition, row.subtype], ['1/4', 50, '', 'unknown', 'гоблиноид']);
});
