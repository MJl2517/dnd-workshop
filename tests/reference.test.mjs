import assert from 'node:assert/strict';
import test from 'node:test';
import { categories, detailResult, searchResult } from '../src/features/reference/catalog.mjs';
import { createReferenceService, referenceSiteUrl, referenceUrl } from '../src/electron/reference-api.mjs';

test('reference requests map only to verified TTG endpoints and encode search parameters', () => {
  for (const category of Object.keys(categories)) {
    const url = referenceUrl({ type: 'list', category, page: 1, source: 'PHB', query: 'Роба & robe' });
    assert.equal(url.origin, 'https://api.ttg.club');
    assert.equal(url.pathname, `/api/v2/${category}/search`);
    assert.deepEqual(Object.fromEntries(url.searchParams), { page: '1', pageSize: '20', search: 'Роба & robe', source: 'PHB' });
    assert.equal(referenceSiteUrl({ category, slug: 'fixture-phb' }), `https://new.ttg.club/${category}/fixture-phb`);
  }
  assert.equal(referenceUrl({ type: 'search', query: 'Fireball' }).pathname, '/api/v2/full-text-search');
  const shared = referenceUrl({ type: 'shared-sheet', link: 'https://new.ttg.club/tools/character-sheet/shared/probe_fixture' });
  assert.equal(shared.href, 'https://api.ttg.club/api/v2/tools/character-sheet/shared/probe_fixture');
  assert.throws(() => referenceUrl({ type: 'shared-sheet', link: 'https://evil.example/shared/probe_fixture' }));
  for (const invalid of ['../item', 'https://example.com', 'search', 'x%2fy', 'x?tag=a']) {
    assert.throws(() => referenceUrl({ type: 'detail', category: 'items', slug: invalid }), /Недопустимый/);
    assert.throws(() => referenceSiteUrl({ category: 'items', slug: invalid }));
  }
  assert.throws(() => referenceUrl({ type: 'list', category: 'toString', page: 1, source: '' }));
});

test('reference records retain names, facts and readable text while discarding unrelated fields', () => {
  const record = {
    url: 'owl-phb', name: { rus: 'Сова', eng: 'Owl' }, source: { name: { label: 'PHB' } },
    ac: '11', hit: { hit: 1, formula: '1к4 - 1' },
    actions: [{ name: { rus: 'Когти' }, description: ['{@i Атака:} {@dice к20+3 | text:+3}. <img onerror=alert(1)>'] }]
  };
  const card = detailResult(record, 'bestiary', record.url);
  assert.deepEqual(card.facts, [['КД', '11'], ['ОЗ', '1 (1к4 - 1)']]);
  assert.deepEqual(card.sections[0].actions, [{ name: 'Когти', copy: ['Атака: +3.'] }]);
  assert.equal(card.english, 'Owl');
  assert.equal(card.source, 'PHB');
  assert.equal(searchResult({ items: [{ ...record, type: 'bestiary' }, { ...record, type: 'feats' }] }).entries.length, 1);
  assert.throws(() => detailResult(record, 'bestiary', 'wrong'));
});

test('network access is anonymous, cancels stale work and respects 429', async () => {
  let fetchCount = 0;
  const request = async (url, options) => {
    fetchCount++;
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    if (url.searchParams.get('query') === 'delayed') {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
      });
    }
    return new Response('', { status: 429, headers: { 'Retry-After': '1' } });
  };
  const service = createReferenceService({ request, interval: 0 });
  const stale = service({ type: 'search', query: 'delayed' });
  await assert.rejects(service({ type: 'search', query: 'next' }), /ограничил частоту/);
  assert.equal(await stale, null);
  await assert.rejects(service({ type: 'search', query: 'again' }), /ограничил частоту/);
  assert.equal(fetchCount, 2);
});

test('TTG lists and native spell and condition links survive capture in an encounter', async () => {
  const {renderEntry}=await import('../src/features/reference/view.mjs');
  const {statBlock}=await import('../src/features/bestiary/view.mjs');
  const {readEncounter}=await import('../src/features/battle/encounters.mjs');
  const card=detailResult({url:'mage',name:{rus:'Маг'},ac:12,hit:{hit:20},actions:[
    {name:{rus:'Магия'},description:['Спасбросок {@dice к20+6 | text:+6}:',
      {type:'list',content:[
        ['{@b По желанию:} {@spell Свет|url:light-phb}'],
        ['{@b 1/день:} {@glossary Очарован|url:charmed-phb} (до рассвета)'],
        ['{@spell Опасный|url:../test} <img src=x>']
      ]}]}
  ]},'bestiary','mage');
  const {groups}=readEncounter({name:'Бой',levels:[2],groups:[{side:'enemy',quantity:1,block:card.creature}]});
  for(const html of [renderEntry(card),statBlock(groups[0].block)]){
    assert.match(html,/• <strong>По желанию:<\/strong>/);
    assert.match(html,/data-ttg-slug="light-phb">Свет/);
    assert.match(html,/data-ttg-slug="charmed-phb">Очарован/);
    assert.match(html,/до рассвета/);
    assert.doesNotMatch(html,/\.\.\/test|<img src=x>|\{@/);
  }
});
