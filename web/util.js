export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => root.querySelectorAll(s);
export const enc = encodeURIComponent;
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const motion = () => (reduceMotion.matches ? 'auto' : 'smooth');

export const isOpen = (id) => (id === 'library'
  ? document.body.classList.contains('library-open')
  : !$(`#${id}`).hidden);

export function formatDate(d, style = 'long') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const [y, m, day] = d.split('-').map(Number);
  const opts = style === 'long'
    ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'short', year: 'numeric' };
  return new Intl.DateTimeFormat(undefined, opts).format(new Date(y, m - 1, day));
}

export function currentView() {
  const path = location.pathname.replace(/\/+$/, '');
  if (path === '/feed') return 'feed';
  if (path === '/favorites') return 'favorites';
  if (path.startsWith('/strip/')) return 'strip';
  return 'read';
}

export const SITE_TITLE = 'panels by shehab';

export const stripPath = (s) => `/strip/${enc(s.endpoint)}/${enc(s.date)}`;

export function linkedStrip() {
  const m = location.pathname.match(/^\/strip\/([^/]+)\/([^/]+)\/?$/);
  if (!m) return null;
  try {
    return { ep: decodeURIComponent(m[1]), date: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
}

const READABLE_SCALE = 0.6;

export function tooTallToFit(img, boxW, boxH) {
  const { naturalWidth: w, naturalHeight: h } = img;
  if (!w || !h || !boxW || !boxH) return false;
  const scale = boxH / h;
  return scale < boxW / w && scale < READABLE_SCALE;
}

const KEY_SCROLL = { ArrowDown: 0.15, ArrowUp: -0.15, PageDown: 0.9, PageUp: -0.9 };

export function scrollByKey(el, key) {
  const step = KEY_SCROLL[key];
  if (!step || el.scrollHeight <= el.clientHeight) return false;
  el.scrollBy({ top: step * el.clientHeight, behavior: motion() });
  return true;
}
