import { $, icon } from './markup.mjs';

export function entryDialog() {
  const dialog = $('#entry-dialog');
  const form = $('#entry-form');
  const errorNote = dialog.querySelector('.inline-error');
  let submitEntry;

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (dialog.open) submitEntry(new FormData(form));
  });
  form.addEventListener('invalid', event => {
    const section = event.target.closest('details');
    if (section) section.open = true;
  }, true);

  return {
    open({ title, context, fields = '', caption, submit, danger = false, onClose, imageLayout = false, trackLayout = false, wideLayout = false, leadingAction = '' }) {
      submitEntry = submit;
      dialog.classList.toggle('entry-image-layout', imageLayout);
      dialog.classList.toggle('entry-track-layout', trackLayout);
      dialog.classList.toggle('entry-wide-layout', wideLayout);
      $('#entry-title').textContent = title;
      $('#entry-context').textContent = context;
      errorNote.hidden = true;
      form.innerHTML = fields + `<div class="actions">
        ${leadingAction}
        <button class="button" type="button" data-close>Отмена</button>
        <button class="button ${danger ? 'danger' : 'primary'}" type="submit">${trackLayout ? icon('save') : ''}${caption}</button>
      </div>`;
      if (onClose) dialog.addEventListener('close', onClose, { once: true });
      if (!dialog.open) dialog.showModal();
      (form.querySelector('[data-entry-initial]') ?? form.querySelector('input:not([type="hidden"])'))?.focus({ preventScroll: true });
    },
    isOpen: () => dialog.open,
    close: () => dialog.close(),
    clearError: () => { errorNote.hidden = true; },
    reportError(message) {
      if (!dialog.open) return false;
      errorNote.textContent = message;
      errorNote.hidden = false;
      return true;
    }
  };
}
