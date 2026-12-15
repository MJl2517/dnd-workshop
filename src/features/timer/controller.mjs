import { $, ipcMessage } from '../../renderer/ui/markup.mjs';

const clockLabel = milliseconds => {
  const seconds = Math.floor(milliseconds / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
};

export function setupWorkTimer({ api, runExclusive, showError }) {
  const dock = $('#work-timer');
  const toggle = $('#timer-toggle');
  const label = $('#timer-label');
  const action = $('#timer-action');
  const clock = $('#timer-clock');
  const errorNote = $('#timer-error');
  let timing = { totals: {}, running: null, saveFailed: false };
  let mode = null;
  let campaignId = null;
  let receivedAt = 0;
  let tick;

  function paint() {
    if (!mode) return;
    const active = timing.running?.mode === mode && timing.running.campaignId === campaignId;
    const elapsedSinceUpdate = active ? performance.now() - receivedAt : 0;
    const value = clockLabel((timing.totals[campaignId]?.[mode] ?? 0) + elapsedSinceUpdate);
    if (clock.textContent !== value) clock.textContent = value;
    const pressed = String(active);
    if (toggle.getAttribute('aria-pressed') !== pressed) {
      toggle.setAttribute('aria-pressed', pressed);
      action.textContent = active ? 'Пауза' : 'Начать';
    }
    errorNote.hidden = !timing.saveFailed;
    if (active && !tick) tick = setInterval(paint, 250);
    if (!active && tick) {
      clearInterval(tick);
      tick = undefined;
    }
  }

  function accept(snapshot) {
    timing = snapshot;
    receivedAt = performance.now();
    paint();
  }

  api.onTimerChanged(accept);
  toggle.addEventListener('click', () => runExclusive(async () => {
    if (!mode) return;
    try {
      accept(await api.toggleTimer(mode, campaignId));
    } catch (error) {
      showError(ipcMessage(error));
    }
  }));

  return {
    accept,
    totals: () => timing.totals,
    pausedMessage() {
      if (timing.saveFailed) return 'Не удалось сохранить время. Мастерская повторит попытку.';
      return Object.keys(timing.totals).length ? 'Таймеры на паузе. Учтённое время видно в статистике.' : '';
    },
    show(page, id) {
      mode = id && page !== 'home' ? (page === 'prep' ? 'prep' : 'play') : null;
      campaignId = id;
      if (!mode && tick) {
        clearInterval(tick);
        tick = undefined;
      }
      dock.hidden = !mode;
      document.body.classList.toggle('has-work-timer', Boolean(mode));
      label.textContent = mode === 'prep' ? 'Таймер подготовки' : 'Таймер игры';
      paint();
    }
  };
}
