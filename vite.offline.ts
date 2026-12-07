/**
 * The single-file build (`vite build --mode single`) runs offline: from disk,
 * or inside an app that serves it with a strict CSP (mtkprof ships it). It
 * loads nothing from the network, so the Google Fonts the hosted app uses are
 * dropped and the page falls back to the system fonts its CSS already names.
 */

/** `<link>`s to Google Fonts (stylesheet, preconnect) in index.html. */
const FONT_LINK = /\s*<link\b[^>]*\bhref="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*>/g;

/** `@import url('https://fonts.googleapis.com/…')` in a stylesheet (the URL has `;` in it: match the quotes). */
const FONT_IMPORT = /@import\s+(?:url\(\s*)?(["'])https:\/\/fonts\.googleapis\.com\/[^"']*\1\s*\)?\s*;?/g;

export function dropRemoteFonts(text: string): string {
  return text.replace(FONT_LINK, '').replace(FONT_IMPORT, '');
}
