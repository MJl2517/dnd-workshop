import { chooseJsonFile } from './json-file.mjs';
import { parseTtgExport } from '../features/workshop/ttg-import.mjs';

export async function chooseTtgExport(window) {
  const text = await chooseJsonFile(window, 'Выберите JSON-экспорт листа TTG Club');
  return text === null ? null : parseTtgExport(text);
}
