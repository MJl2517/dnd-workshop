export const ttgSheetsPage = 'https://new.ttg.club/tools/character-sheet';

export function sharedSheetUrl(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  // Accept the public share route only. Keep the opaque key out of error messages.
  if (text.length > 2000 ||
      !/^https:\/\/new\.ttg\.club\/tools\/character-sheet\/shared\/[A-Za-z0-9_-]+\/?$/.test(text)) {
    throw new Error('Вставьте ссылку с new.ttg.club, полученную через «Поделиться» на листе.');
  }
  return new URL(text.replace(/\/$/, '')).href;
}

export function profileName(value, required = false) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length > 80 || (required && !name)) {
    throw new Error('Введите название длиной до 80 символов.');
  }
  return name;
}
