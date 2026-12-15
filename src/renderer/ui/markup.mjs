export const $ = selector => document.querySelector(selector);
export const ipcMessage = error => error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');

export const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
export const encode = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
export const btn = (label, page, style = '', glyph = '') =>
  `<button class="button ${style}" data-go="${page}">${glyph ? icon(glyph) : ''}${label}</button>`;
