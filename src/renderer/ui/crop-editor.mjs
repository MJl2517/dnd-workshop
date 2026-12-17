import { encode, icon } from './markup.mjs';
import { cropFormats, cropRect } from '../../features/media/crop.mjs';

export function cropFields(alt) {
  return `<div class="image-crop">
    <div class="crop-frame" tabindex="0" role="group" aria-label="Область кадрирования" aria-describedby="crop-help">
      <img alt="${encode(alt)}" draggable="false">
    </div>
    <div class="crop-controls">
      <label><span class="crop-format-label">${icon('crop')}Формат кадра</span><select data-crop-format>${Object.entries(cropFormats).map(([id, name]) =>
        `<option value="${id}">${name}</option>`).join('')}</select></label>
      <button class="button" type="button" data-crop-reset>В центр</button>
    </div>
    <label class="crop-zoom">Масштаб <input data-crop-zoom type="range" min="1" max="3" step="0.05" value="1"></label>
    <p class="caption" id="crop-help">Перетащите изображение или используйте стрелки на рамке.</p>
  </div>`;
}

const clamp = value => Math.max(0, Math.min(1, value));

export function setupCropEditor(root, defaultFormat = 'original') {
  const panel = root.querySelector('.image-crop');
  const frame = panel.querySelector('.crop-frame');
  const image = frame.querySelector('img');
  const format = panel.querySelector('[data-crop-format]');
  const zoom = panel.querySelector('[data-crop-zoom]');
  let size;
  let x = .5;
  let y = .5;
  let origin;
  const params = () => ({ format: format.value, zoom: Number(zoom.value), x, y });

  function draw() {
    if (!size) return;
    const crop = cropRect(size, params());
    frame.style.setProperty('--crop-ratio', String(crop.width / crop.height));
    image.style.width = `${100 * size.width / crop.width}%`;
    image.style.height = `${100 * size.height / crop.height}%`;
    image.style.left = `${-100 * crop.x / crop.width}%`;
    image.style.top = `${-100 * crop.y / crop.height}%`;
  }

  function center() { x = y = .5; draw(); }
  panel.querySelector('[data-crop-reset]').addEventListener('click', center);
  format.addEventListener('change', center);
  zoom.addEventListener('input', draw);
  frame.addEventListener('pointerdown', event => {
    if (!size || event.button !== 0 || !event.isPrimary) return;
    origin = { id: event.pointerId, px: event.clientX, py: event.clientY, x, y };
    frame.setPointerCapture(event.pointerId);
  });
  frame.addEventListener('pointermove', event => {
    if (origin?.id !== event.pointerId) return;
    const crop = cropRect(size, params());
    if (size.width > crop.width) x = clamp(origin.x - (event.clientX - origin.px) * crop.width / frame.clientWidth / (size.width - crop.width));
    if (size.height > crop.height) y = clamp(origin.y - (event.clientY - origin.py) * crop.height / frame.clientHeight / (size.height - crop.height));
    draw();
  });
  frame.addEventListener('lostpointercapture', () => { origin = undefined; });
  const arrows = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  frame.addEventListener('keydown', event => {
    const direction = arrows[event.key];
    if (!size || !direction) return;
    event.preventDefault();
    x = clamp(x + .05 * direction[0]);
    y = clamp(y + .05 * direction[1]);
    draw();
  });
  return {
    show(preview, placement) {
      size = preview.size;
      image.src = preview.url;
      format.value = placement?.format ?? defaultFormat;
      zoom.value = placement?.zoom ?? 1;
      x = placement?.x ?? .5;
      y = placement?.y ?? .5;
      panel.setAttribute('data-active', '');
      draw();
    },
    clear() {
      size = origin = undefined;
      image.removeAttribute('src');
      panel.removeAttribute('data-active');
    },
    value: () => size ? params() : undefined
  };
}
