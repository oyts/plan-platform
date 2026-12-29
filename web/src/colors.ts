export const commonColors = ['#002FA7', '#217A55', '#A33A32', '#7C4C9B', '#B06C16', '#20242E'];
export function normalizeHex(value: string): string | null {
  const raw = value.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) return '#' + raw.split('').map(c => c + c).join('').toUpperCase();
  return /^[0-9a-f]{6}$/i.test(raw) ? '#' + raw.toUpperCase() : null;
}
export function hexToRgb(value: string): number[] | null {
  const hex = normalizeHex(value); return hex ? [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) : null;
}
export function rgbToHex(values: (string | number)[]): string | null {
  if (values.length !== 3 || values.some(v => !/^\d{1,3}$/.test(String(v)) || Number(v) > 255)) return null;
  return '#' + values.map(v => Number(v).toString(16).padStart(2, '0')).join('').toUpperCase();
}

export interface HsvColor { hue: number; saturation: number; brightness: number }

export function hexToHsv(hex: string, previousHue = 0): HsvColor | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map(channel => channel / 255) as [number, number, number];
  const top = Math.max(r, g, b), spread = top - Math.min(r, g, b);
  const sector = !spread ? previousHue / 60 : top === r ? (g - b) / spread : top === g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
  return { hue: (sector * 60 + 360) % 360, saturation: top ? spread / top : 0, brightness: top };
}

export function hsvToHex({ hue, saturation, brightness }: HsvColor): string {
  const chroma = saturation * brightness, sector = hue / 60;
  const secondary = chroma * (1 - Math.abs(sector % 2 - 1));
  const [r, g, b] = sector < 1 ? [chroma, secondary, 0] : sector < 2 ? [secondary, chroma, 0] :
    sector < 3 ? [0, chroma, secondary] : sector < 4 ? [0, secondary, chroma] :
      sector < 5 ? [secondary, 0, chroma] : [chroma, 0, secondary];
  return rgbToHex([r, g, b].map(channel => Math.round((channel + brightness - chroma) * 255)))!;
}
