// Light or dark. The choice lives with the other settings ("ch-settings" in localStorage) and ends
// up as data-theme on <html>, which globals.css reads.

export type Theme = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

/** Page colors for the browser's own bars. Same as --t-page in globals.css. */
const BAR = { light: '#f1f1f2', dark: '#111113' };

/** Runs in <head> before the first paint, so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `(function(){var t;try{t=JSON.parse(localStorage.getItem("ch-settings")).state.theme}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t})()`;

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
