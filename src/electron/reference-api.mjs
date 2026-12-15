import { setTimeout as wait } from 'node:timers/promises';
import { detailResult, listResult, pageSize, searchResult, validCategory, validSlug, validSource } from '../features/reference/catalog.mjs';
import { sharedSheetUrl } from '../features/profile/ttg.mjs';
import { bestiaryMetadata, writeBestiaryParams } from '../features/bestiary/ttg-filters.mjs';

const apiRoot = 'https://api.ttg.club/api/v2/';
const maxBytes = 2 * 1024 * 1024;
export const referenceScopes = new Set(['search', 'list', 'detail', 'shared-sheet', 'encounter:list', 'bestiary:list', 'bestiary:detail', 'bestiary:filters']);

export function referenceUrl(action) {
  const { type, category, slug, page, source } = action ?? {};
  const query = typeof action?.query === 'string' ? action.query.trim() : '';
  if (query.length > 120 || /[\u0000-\u001f]/u.test(query)) throw new Error('Введите запрос длиной до 120 символов.');
  if (type === 'search' && query.length >= 2) {
    const url = new URL('full-text-search', apiRoot);
    url.searchParams.set('query', query);
    return url;
  }
  if (type === 'detail' && validCategory(category) && validSlug(slug)) return new URL(`${category}/${slug}`, apiRoot);
  if (type === 'filters' && category === 'bestiary') return new URL('bestiary/filters', apiRoot);
  if (type === 'shared-sheet') {
    const shared = new URL(sharedSheetUrl(action.link));
    const token = shared.pathname.split('/').at(-1);
    if (token.length > 128) throw new Error('Вставьте штатную ссылку «Поделиться» на лист TTG Club.');
    return new URL(`tools/character-sheet/shared/${token}`, apiRoot);
  }
  if (type === 'list' && validCategory(category) && Number.isSafeInteger(page) && page >= 0 &&
      (source === '' || validSource(source))) {
    const url = new URL(`${category}/search`, apiRoot);
    url.searchParams.set('page', String(page));
    url.searchParams.set('pageSize', String(pageSize));
    if (query) url.searchParams.set('search', query);
    if (source) url.searchParams.set('source', source);
    if (category === 'bestiary' && action.purpose === 'bestiary') writeBestiaryParams(url.searchParams, action.criteria);
    return url;
  }
  throw new Error('Недопустимый запрос к справочнику TTG Club.');
}

export function referenceSiteUrl({ category, slug } = {}) {
  if (!validCategory(category) || !validSlug(slug)) throw new Error('Запись TTG Club не найдена.');
  return new URL(`https://new.ttg.club/${category}/${slug}`).href;
}

async function parseResponse(response) {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json') || !response.body ||
      Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw new Error('TTG Club вернул неожиданный формат ответа.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Ответ TTG Club слишком большой.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('TTG Club вернул повреждённый JSON.');
  }
}

export function createReferenceService({ request = (...args) => fetch(...args), interval = 340 } = {}) {
  const running = new Map();
  const cache = new Map();
  let nextRequest = 0;
  let retryAfter = 0;
  const rateMessage = 'TTG Club ограничил частоту запросов. Повторите чуть позже.';

  function cancel(scope) {
    if (referenceScopes.has(scope)) running.get(scope)?.abort();
  }

  return async action => {
    if (action?.type === 'cancel') return cancel(action.scope);
    const url = referenceUrl(action);
    let scope = action.type;
    // Catalogue, reference and encounter searches can coexist in the same window.
    if (action.category === 'bestiary') {
      if (action.type === 'filters' || action.purpose === 'bestiary') scope = 'bestiary:' + action.type;
      else if (action.purpose === 'encounter' && action.type === 'list') scope = 'encounter:list';
      else if (action.purpose === 'encounter' && action.type === 'detail') scope = 'encounter:detail:' + action.slug;
    }
    cancel(scope);
    const lifetime = scope === 'bestiary:filters' ? 15 * 60_000 : scope === 'bestiary:list' ? 5 * 60_000 : 0;
    const cached = lifetime ? cache.get(url.href) : null;
    if (cached?.expires > Date.now()) return cached.data;
    const controller = new AbortController();
    running.set(scope, controller);
    try {
      while (nextRequest > Date.now()) await wait(nextRequest - Date.now(), undefined, { signal: controller.signal });
      if (retryAfter > Date.now()) throw new Error(rateMessage);
      nextRequest = Date.now() + interval;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8500)]);
      let response;
      try {
        response = await request(url, {
          signal, method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
          headers: { Accept: 'application/json' }
        });
      } catch {
        if (controller.signal.aborted) return null;
        throw new Error('TTG Club недоступен. Проверьте подключение и повторите.');
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429) {
          const value = response.headers.get('retry-after');
          const seconds = value && /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
          retryAfter = Date.now() + Math.min(60, Math.max(1, Number.isFinite(seconds) ? seconds : 8)) * 1000;
          throw new Error(rateMessage);
        }
        if (response.status === 404) {
          throw new Error(scope === 'shared-sheet' ? 'Лист по этой ссылке недоступен. Проверьте ссылку и доступ на TTG Club.' : 'Запись TTG Club больше недоступна.');
        }
        throw new Error('TTG Club сейчас не отвечает на запрос. Повторите позже.');
      }
      const payload = await parseResponse(response);
      if (scope === 'shared-sheet') return payload;
      if (lifetime) {
        const data = action.type === 'filters' ? bestiaryMetadata(payload) : listResult(payload, action.category);
        cache.delete(url.href);
        if (cache.size >= 24) cache.delete(cache.keys().next().value);
        cache.set(url.href, { expires: Date.now() + lifetime, data });
        return data;
      }
      if (action.type === 'list') return listResult(payload, action.category);
      if (action.type === 'detail') return detailResult(payload, action.category, action.slug);
      return searchResult(payload);
    } catch (error) {
      if (controller.signal.aborted) return null;
      if (error.name === 'AbortError' || error.name === 'TimeoutError') {
        throw new Error('TTG Club не ответил вовремя. Повторите запрос.');
      }
      throw error;
    } finally {
      if (running.get(scope) === controller) running.delete(scope);
    }
  };
}
