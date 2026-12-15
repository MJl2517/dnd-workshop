export const clamp = (point, min, max) => Math.min(Math.max(min, max), Math.max(min, point));

export function bindPointerDrag(handle, { start, move, finish }) {
  let active;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || active) return;
    const origin = start(event);
    if (!origin) return;
    active = { id: event.pointerId, origin };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (active?.id === event.pointerId) move(event, active.origin);
  });
  handle.addEventListener('lostpointercapture', event => {
    if (active?.id !== event.pointerId) return;
    const { origin } = active;
    active = undefined;
    finish?.(origin);
  });
}
