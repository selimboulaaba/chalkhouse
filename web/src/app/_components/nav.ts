/** Read ?next= and only allow same-site paths (no protocol-relative or absolute URLs). */
export function safeNext(fallback = '/home'): string {
  if (typeof window === 'undefined') return fallback;
  const next = new URLSearchParams(window.location.search).get('next');
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') && !next.startsWith('/onboarding')) {
    return next;
  }
  return fallback;
}
