export function holdToConfirm({ canStart, confirm, duration }) {
  let hold;

  function cancel() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold.button.classList.remove('holding');
    hold = undefined;
  }

  function bind(button) {
    function begin(source) {
      if (hold || !canStart()) return;
      button.classList.add('holding');
      const timer = setTimeout(() => {
        // A blur may race with the timer. Verify focus again before confirming.
        const stillFocused = document.visibilityState === 'visible' &&
          document.hasFocus() && document.activeElement === button;
        cancel();
        if (stillFocused) confirm();
      }, duration);
      hold = { button, source, timer };
    }

    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || hold) return;
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
      begin(event.pointerId);
    });
    button.addEventListener('pointermove', event => {
      if (hold?.source !== event.pointerId) return;
      const { left, right, top, bottom } = button.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) cancel();
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(name, event => {
        if (hold?.source === event.pointerId) cancel();
      });
    }
    button.addEventListener('keydown', event => {
      if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat) begin(event.key);
    });
    button.addEventListener('keyup', event => {
      if (hold?.source === event.key) cancel();
    });
    button.addEventListener('blur', cancel);
  }

  window.addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', cancel);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') cancel(); });
  return { bind, cancel };
}
