import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseTtgExport, parseTtgShared, planTtgImport, applyTtgImport } from '../src/features/workshop/ttg-import.mjs';

const sample = JSON.parse(readFileSync(new URL('./fixtures/ttg-character.json', import.meta.url), 'utf8'));
const parse = value => parseTtgExport(JSON.stringify(value));

test('TTG imports only supported fields and rejects files outside the export format', () => {
  const { fields } = parse({
    ...sample, armorClass: { base: 11 }, inventory: undefined, skills: sample.skills.map(({ name, proficiency }) => ({ name, proficiency })),
    perception: 123, player: 'Игрок', notes: '<b>Текст листа</b>',
    stats: { unknown: true }
  });
  assert.deepEqual(fields, {
    name: 'Корвин', characterClass: 'Воин + Плут', level: 4, maxHp: 27,
    skills: ['Внимательность', 'Скрытность'], languages: ['Общий', 'Гномий'], tools: ['Воровские инструменты']
  });
  for (const invalid of [
    null, [], { data: sample }, { ...sample, name: '<img>' }, { ...sample, avatarUrl: 'https://example.com' },
    { ...sample, id: 'new-character' }, { ...sample, level: '4' }, { ...sample, skills: {} },
    { ...sample, proficiencies: { tools: [23] } }
  ]) assert.throws(() => parse(invalid), /не соответствует/);
  for (const invalid of ['<html><title>Login</title>', '{"name":']) assert.throws(() => parseTtgExport(invalid), /прочитать как JSON/);
});

test('updates match the source id and keep skipped fields, master notes, link and card id', () => {
  const profile = { notes: { journal: 'Сцена' }, battle: { round: 4 } };
  const parsed = parse(sample);
  const first = planTtgImport(profile, null, parsed);
  assert.equal(profile.party, undefined);
  applyTtgImport(profile, first);
  const [member] = profile.party;
  assert.equal(member.armorClass, 19);
  assert.equal(member.perception, 12);
  assert.throws(() => planTtgImport(profile, null, parsed), /уже есть/);
  assert.throws(() => planTtgImport(profile, member.id, { ...parsed, sourceId: crypto.randomUUID() }), /другому персонажу/);
  Object.assign(member, { player: 'Аня', notes: 'Заметка мастера', ttgLinkId: 13, perception: 14 });
  const { id } = member;
  const update = planTtgImport(profile, id, parse({
    id: sample.id, avatarUrl: null, name: 'Корвин Серый', level: 5, health: { max: 0 }
  }));
  assert.deepEqual(update.differences, [
    { label: 'Имя персонажа', before: 'Корвин', after: 'Корвин Серый' },
    { label: 'Уровень', before: 4, after: 5 }
  ]);
  applyTtgImport(profile, update);
  assert.equal(profile.party.length, 1);
  assert.deepEqual(profile.party[0], {
    id, name: 'Корвин Серый', player: 'Аня', notes: 'Заметка мастера', ttgLinkId: 13,
    perception: 14, armorClass: 19, level: 5, maxHp: 27, characterClass: 'Воин + Плут',
    skills: ['Внимательность', 'Скрытность'], languages: ['Общий', 'Гномий'], tools: ['Воровские инструменты']
  });
  assert.deepEqual(profile.battle, { round: 4 });
  const manual = { party: [{ id: 'manual', name: 'Другое имя' }] };
  assert.throws(() => planTtgImport(manual, 'manual', parsed), /Имя в JSON отличается/);
  assert.throws(() => planTtgImport({ party: [] }, id, parsed), /в этой кампании/);
});

test('public sheets use the DTO id and retain the same allowlist as exported files', () => {
  const id = 'a50a987b-6e5c-4246-862b-6cab2ca2ed4c';
  const parsed = parseTtgShared({ id, name: sample.name, data: { ...sample, avatarUrl: 'https://example.com/image.png' } });
  assert.equal(parsed.sourceId, id);
  assert.deepEqual(parsed.fields, parse(sample).fields);
  assert.throws(() => parseTtgShared({ id, name: sample.name, data: JSON.stringify(sample) }), /не соответствует/);
});
