import {encode} from '../../renderer/ui/markup.mjs';

export function questMeters({progress,timing}) {
  const {done,total,percent}=progress;
  return `<div class="quest-meter"><div><span>Выполнено</span><strong>${done} из ${total} · ${percent}%</strong></div>
    <progress max="100" value="${percent}" aria-label="Выполнение квеста"></progress></div>
    ${timing?`<div class="quest-meter quest-time" data-status="${timing.status}">
      <div><span>До срока</span><strong>${encode(timing.remaining)}</strong></div>
      ${timing.percent===null?'':`<progress max="100" value="${timing.percent}" aria-label="Оставшееся время"></progress>`}
      <small>${encode(timing.label)}</small></div>`:''}`;
}
