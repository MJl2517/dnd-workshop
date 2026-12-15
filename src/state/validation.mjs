export function nonemptyText(value, limit, required = false) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) {
    throw new Error(required ? 'Проверьте название' : 'Проверьте длину текста');
  }
  return value.trim();
}

export function integer(value, from, to) {
  return Number.isInteger(value) && value >= from && value <= to;
}
