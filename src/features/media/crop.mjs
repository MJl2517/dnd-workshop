export const cropFormats = { original: 'Исходный', portrait: 'Портрет 4:5', square: 'Квадрат 1:1', wide: 'Широкий 16:9' };
const ratios = { portrait: 4 / 5, square: 1, wide: 16 / 9 };

export function cropRect({ width, height }, { format, zoom, x, y }) {
  if (!Object.hasOwn(cropFormats, format) || ![zoom, x, y].every(Number.isFinite) ||
      zoom < 1 || zoom > 3 || x < 0 || x > 1 || y < 0 || y > 1) throw new Error('Проверьте параметры кадрирования.');
  const aspect = format === 'original' ? width / height : ratios[format];
  const frameWidth = Math.max(1, Math.round(Math.min(width, height * aspect) / zoom));
  const frameHeight = Math.max(1, Math.round(Math.min(height, width / aspect) / zoom));
  return { x: Math.round((width - frameWidth) * x), y: Math.round((height - frameHeight) * y),
    width: frameWidth, height: frameHeight };
}
