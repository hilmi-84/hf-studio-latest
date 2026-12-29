/**
 * Strips stale landing-page fragments (e.g. #capabilities) and empty trailing "#"
 * from non-landing pages (workspace, editor, settings, admin, auth).
 *
 * Landing page intentionally opts out via `allowLandingFragments: true` so
 * in-page anchor navigation continues to work natively.
 */
export const LANDING_ONLY_FRAGMENTS = Object.freeze([
  '#capabilities',
  '#architecture',
  '#deployment',
]);

export function stripStaleLandingFragment(win = globalThis.window) {
  if (!win?.location || !win?.history || typeof win.history.replaceState !== 'function') {
    return false;
  }

  const rawHref = String(win.location.href || '');
  if (!rawHref.includes('#')) {
    return false;
  }

  const hash = String(win.location.hash || '');
  const normalizedHash = hash.toLowerCase();
  const shouldStrip = hash === '' || LANDING_ONLY_FRAGMENTS.includes(normalizedHash);
  if (!shouldStrip) {
    return false;
  }

  const pathname = win.location.pathname || '/';
  const search = win.location.search || '';
  const cleanUrl = `${pathname}${search}`;
  win.history.replaceState(null, '', cleanUrl);
  return true;
}

if (typeof globalThis.window !== 'undefined') {
  stripStaleLandingFragment(globalThis.window);
}
