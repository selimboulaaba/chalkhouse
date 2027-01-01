// Small color helpers shared by Avatar and ColorSwatchPicker.

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Darker by `k`, 0 to 1. */
export function shade(hex: string, k: number): string {
  const rgb = hexToRgb(hex);
  return rgb ? `rgb(${rgb.map((v) => Math.round(v * k)).join(' ')})` : hex;
}

export function luminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Cue white or pine, whichever reads better on `hex`. */
export function readableOn(hex: string): string {
  return luminance(hex) > 0.36 ? '#141416' : '#F5F5F6';
}

/** The ball-set colors offered for avatars. */
export const AVATAR_COLORS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '#FF5A43', label: 'House red' },
  { value: '#FF9CC2', label: 'Pink' },
  { value: '#E2B33C', label: 'Yellow (1 ball)' },
  { value: '#1D4E8F', label: 'Blue (2 ball)' },
  { value: '#B8322B', label: 'Red (3 ball)' },
  { value: '#5B3A8C', label: 'Purple (4 ball)' },
  { value: '#D9682B', label: 'Orange (5 ball)' },
  { value: '#2F7D4F', label: 'Green (6 ball)' },
  { value: '#7A2630', label: 'Maroon (7 ball)' },
  { value: '#1B1B1F', label: 'Black (8 ball)' },
  { value: '#C9A04E', label: 'Brass' },
  { value: '#9CC3EE', label: 'Chalk' },
];
