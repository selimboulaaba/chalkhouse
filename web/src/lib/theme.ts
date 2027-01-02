// Light or dark, and how big the text is. Both live with the other settings ("ch-settings" in localStorage) and end
// up as data-theme and data-text on <html>, which globals.css reads.

import type { TextSize } from './settings';

export type Theme = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

/** Page colors for the browser's own bars. Same as --t-page in globals.css. */
const BAR = { light: '#f1f1f2', dark: '#111113' };

/** Runs in <head> before the first paint, so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `(function(){var t,z;try{var s=JSON.parse(localStorage.getItem("ch-settings")).state;t=s.theme;z=s.textSize}catch(e){}if(z==="large"||z==="largest")document.documentElement.dataset.text=z;if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t})()`;

export function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme !== 'system') return theme;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applyTheme(theme: Theme): void {
  const t = resolveTheme(theme);
  document.documentElement.dataset.theme = t;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.content = BAR[t];
  });
}

export function applyTextSize(size: TextSize): void {
  document.documentElement.dataset.text = size;
}
