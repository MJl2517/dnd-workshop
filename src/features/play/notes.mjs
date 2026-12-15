export function bindNotes(view, change) {
  view.addEventListener('submit', event => {
    const form = event.target;
    if (!form.dataset.note) return;
    event.preventDefault();
    change({
      type: 'note', area: form.dataset.note, index: Number(form.dataset.index),
      text: form.querySelector('textarea').value
    });
  });
}
