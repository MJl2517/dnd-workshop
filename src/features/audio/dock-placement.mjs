import {bindPointerDrag, clamp} from '../../renderer/ui/pointer-drag.mjs';

const margin = 12;
const positionKey = 'workshop.audio.position';

export function setupDockPlacement(dock, handle, relayout) {
  let position;
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
  } catch {}

  function bounds() {
    const top = Math.ceil(document.querySelector('.titlebar').getBoundingClientRect().height) + 8;
    return { top, right: innerWidth - dock.offsetWidth - margin, bottom: innerHeight - dock.offsetHeight - margin };
  }

  function current() {
    const { top, right, bottom } = bounds();
    return {
      x: clamp(position ? position.x * right : right, margin, right),
      y: clamp(position ? position.y * bottom : bottom, top, bottom)
    };
  }

  function save() {
    try { localStorage.setItem(positionKey, JSON.stringify(position ?? null)); } catch {}
  }

  function move(x, y) {
    const { top, right, bottom } = bounds();
    position = { x: clamp(x, margin, right) / Math.max(1, right), y: clamp(y, top, bottom) / Math.max(1, bottom) };
    relayout();
  }

  function sync() {
    if (dock.hidden) return;
    const point = current();
    const modal = document.querySelector('dialog.beside-audio[open]');
    const onRight = point.x + dock.offsetWidth / 2 >= innerWidth / 2;
    // Keep the entire native video surface beside the modal, even when the
    // master had previously placed the dock in the middle of the workspace.
    const x = modal ? (onRight ? bounds().right : margin) : point.x;
    const y = point.y;
    dock.style.left = `${Math.round(x)}px`;
    dock.style.top = `${Math.round(y)}px`;
    const reserved = `${dock.offsetWidth + 2 * margin}px`;
    document.body.style.setProperty('--audio-dialog-left', onRight ? '0px' : reserved);
    document.body.style.setProperty('--audio-dialog-right', onRight ? reserved : '0px');
  }

  bindPointerDrag(handle, {
    start(event) {
      const { x, y } = current();
      return { x: event.clientX - x, y: event.clientY - y };
    },
    move(event, origin) { move(event.clientX - origin.x, event.clientY - origin.y); },
    finish:save
  });
  handle.addEventListener('keydown', event => {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = directions[event.key];
    if (!direction && event.key !== 'Home') return;
    event.preventDefault();
    if (!direction) { position = undefined; relayout(); }
    else {
      const { x, y } = current();
      const step = event.shiftKey ? 100 : 24;
      move(x + direction[0] * step, y + direction[1] * step);
    }
    save();
  });
  return { sync };
}
