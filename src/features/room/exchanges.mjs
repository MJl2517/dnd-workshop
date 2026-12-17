import { canExchange } from '../battle/initiative.mjs';
import { key } from './server.mjs';

export function roomExchanges(notify) {
  let phase;
  let rows = new Map(), players = new Map();
  const requests = new Map(), results = new Map();
  let accepted = [];

  function close(id) {
    if (phase !== id) return [];
    const confirmed = accepted;
    phase = undefined;
    rows.clear();
    players.clear();
    requests.clear();
    results.clear();
    accepted = [];
    return confirmed;
  }

  const participant = user => user?.approved && players.get(user.id) === user && rows.get(user.hero);
  const involved = user => [...requests.values()].find(r => r.source === user || r.target === user);
  function options(source, target) {
    const from = participant(source), to = participant(target);
    return from && to && canExchange(from, to) &&
      !accepted.some(r => [r.source, r.target].some(id => id === from.id || id === to.id));
  }
  function valid(request) {
    return options(request.source, request.target) &&
      rows.get(request.source.hero)?.initiative === request.sourceTotal &&
      rows.get(request.target.hero)?.initiative === request.targetTotal &&
      rows.get(request.source.hero)?.id === request.from &&
      rows.get(request.target.hero)?.id === request.to;
  }
  function update(id, candidates, users, handled = []) {
    if (phase !== id) close(phase);
    phase = id;
    accepted = accepted.filter(pair => !handled.includes(pair.id));
    rows = new Map(candidates.map(row => [row.memberId, row]));
    players = new Map(users.map(user => [user.id, user]));
    for (const [id, request] of requests) {
      if (valid(request)) continue;
      requests.delete(id);
      results.set(request.source, 'Запрос больше недоступен. Проверьте инициативу.');
      results.set(request.target, 'Запрос больше недоступен. Проверьте инициативу.');
    }
  }

  function view(user) {
    if (!phase || !players.has(user.id)) return null;
    const pending = involved(user);
    return {
      targets: pending ? [] : [...players.values()].filter(target => options(user, target) && !involved(target))
        .map(target => ({ id: target.id, name: rows.get(target.hero).name, total: rows.get(target.hero).initiative })),
      pending: pending ? {
        id: pending.id, incoming: pending.target === user,
        name: pending.target === user ? pending.sourceName : pending.targetName,
        from: pending.sourceTotal, to: pending.targetTotal
      } : null,
      message: results.get(user) ?? ''
    };
  }

  function act(user, action) {
    if (!phase || players.get(user.id) !== user) return false;
    if (action.type === 'exchange-request') {
      const target = players.get(action.target);
      if (!options(user, target) || involved(user) || involved(target)) return false;
      const from = rows.get(user.hero), to = rows.get(target.hero);
      const id = key();
      requests.set(id, { id, source: user, target, from: from.id, to: to.id,
        sourceName: from.name, targetName: to.name, sourceTotal: from.initiative, targetTotal: to.initiative });
      results.delete(user);
      results.delete(target);
      return true;
    }
    const request = requests.get(action.request);
    if (!request || !valid(request)) return false;
    const cancel = action.type === 'exchange-cancel';
    if (user !== (cancel ? request.source : request.target)) return false;
    requests.delete(request.id);
    if (action.type === 'exchange-accept') {
      const { id, from, to, sourceTotal, targetTotal } = request;
      const pair = { id, phase, source: from, target: to, sourceTotal, targetTotal };
      accepted.push(pair);
      results.set(request.source, 'Союзник согласился на обмен.');
      results.set(request.target, 'Вы согласились на обмен.');
      notify(pair);
    } else {
      results.set(request.source, cancel ? 'Вы отозвали запрос.' : 'Союзник отклонил запрос.');
      results.set(request.target, cancel ? 'Союзник отозвал запрос.' : 'Вы отклонили запрос.');
    }
    return true;
  }
  return { update, close, view, act };
}
