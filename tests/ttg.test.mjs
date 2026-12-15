import assert from 'node:assert/strict';
import test from 'node:test';
import { profileName, sharedSheetUrl, ttgSheetsPage } from '../src/features/profile/ttg.mjs';

test('TTG links allow only the public character-sheet share route', () => {
  const url = `${ttgSheetsPage}/shared/Demo_ab-12`;
  assert.equal(sharedSheetUrl(` ${url}/\n`), url);
  for (const invalid of [
    ttgSheetsPage, `${ttgSheetsPage}/123`, `${url}?next=https://example.com`, `${url}#note`,
    url.replace('https:', 'http:'), url.replace('new.ttg.club', 'new.ttg.club.example.com'),
    url.replace('new.ttg.club', 'new.ttg.club@example.com'), url.replace('new.ttg.club', 'example.com@new.ttg.club'),
    url.replace('new.ttg.club', 'new.ttg.club:8443'), url.replace('/shared/', '/shared/../shared/'),
    url.replace('Demo_ab-12', '%2fhidden'), url.replace('Demo_ab-12', 'demo\\other'), 123
  ]) {
    assert.throws(() => sharedSheetUrl(invalid), /через «Поделиться»/);
  }
  assert.equal(profileName('  Мастер  '), 'Мастер');
  assert.throws(() => profileName('   ', true), /Введите название/);
});
