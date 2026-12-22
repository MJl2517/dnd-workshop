export function validSlug(slug) {
  return typeof slug === 'string' && /^[a-z0-9][a-z0-9_-]{0,159}$/i.test(slug) && !['search', 'filters'].includes(slug.toLowerCase());
}

// Offsets refer to plain text, never HTML. Validate saved snapshots as well as network responses.
export function validMarks(text, marks) {
  if (!Array.isArray(marks)) return [];
  let cursor = 0;
  const clean = [];
  for (const mark of marks.slice(0, 512)) {
    const { start, end, type, slug } = mark ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < cursor || end <= start || end > text.length) continue;
    if (type !== 'bold' && (!['spells', 'glossary'].includes(type) || !validSlug(slug))) continue;
    clean.push({ start, end, type, ...(type === 'bold' ? {} : { slug }) });
    cursor = end;
  }
  return clean;
}

export function markedText(text, marks, escape) {
  let html = '', cursor = 0;
  for (const {start,end,type,slug} of validMarks(text, marks)) {
    html += escape(text.slice(cursor, start));
    const label = escape(text.slice(start, end));
    html += type === 'bold' ? '<strong>'+label+'</strong>' :
      `<button type="button" class="ttg-inline" data-ttg-kind="${type}" data-ttg-slug="${slug}">${label}</button>`;
    cursor = end;
  }
  return html + escape(text.slice(cursor));
}

export function renderCopy(entry, escape) {
  let offset = 0;
  return entry.copy.map(text => {
    const marks = entry.marks?.filter(m => m.start >= offset && m.end <= offset + text.length)
      .map(m => ({...m,start:m.start-offset,end:m.end-offset}));
    offset += text.length + 1;
    return '<p>'+markedText(text, marks, escape)+'</p>';
  }).join('');
}
