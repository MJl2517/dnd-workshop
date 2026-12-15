export function chronicleDraft({ form, key, getValues, restore, existing }) {
  const storageKey = 'workshop.chronicle.draft.' + key;
  const initial = getValues();
  const baseline = JSON.stringify(initial);
  const status = form.querySelector('[data-draft-status]');
  const discard = form.querySelector('[data-draft-discard]');
  const recovery = form.querySelector('[data-draft-recover]');
  const listeners = new AbortController();
  const opts = { signal: listeners.signal };
  let pending;
  let recovered;
  let timer;
  let finished = false;

  function flush() {
    clearTimeout(timer);
    if (finished || !pending) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ baseline, values:pending }));
      pending = undefined;
      status.textContent = 'Черновик сохранён локально';
      discard.hidden = false;
    } catch { status.textContent = 'Черновик не записан. Можно сохранить запись вручную.'; }
  }
  function remove() {
    clearTimeout(timer);
    pending = recovered = undefined;
    try { localStorage.removeItem(storageKey); }
    catch {
      status.textContent = 'Не удалось очистить черновик.';
      return false;
    }
    discard.hidden = recovery.hidden = true;
    return true;
  }
  function dirty() {
    if (finished) return;
    if (recovered) {
      status.textContent = 'Откройте или удалите прежний черновик, чтобы включить автосохранение.';
      return;
    }
    pending = getValues();
    status.textContent = 'Сохраняем черновик…';
    clearTimeout(timer);
    timer = setTimeout(flush, 550);
  }
  function recover() {
    restore(recovered.values);
    recovered = undefined;
    recovery.hidden = true;
    discard.hidden = false;
    status.textContent = 'Черновик восстановлен';
  }
  try {
    recovered = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (recovered?.values) {
      if (!existing || recovered.baseline === baseline) recover();
      else {
        recovery.hidden = discard.hidden = false;
        status.textContent = 'Запись изменилась после создания черновика.';
      }
    }
  } catch { status.textContent = 'Не удалось прочитать черновик.'; }

  form.addEventListener('input', event => { if (event.target.name) dirty(); }, opts);
  form.addEventListener('change', event => { if (event.target.name) dirty(); }, opts);
  window.addEventListener('pagehide', flush, opts);
  discard.addEventListener('click', () => {
    if (!remove()) return;
    restore(initial);
    status.textContent = 'Черновик удалён';
  }, opts);
  recovery.addEventListener('click', () => { if (recovered) { recover(); dirty(); } }, opts);
  return {
    dirty,
    close() { flush(); listeners.abort(); },
    saved() { finished = true; listeners.abort(); remove(); }
  };
}
