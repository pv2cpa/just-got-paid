// Small helpers for the page: escaping, money and dates as words, and updating the page without redrawing it.
import { dn } from './engine.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);

/* ---------- money ---------- */

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }), exact = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const usd = c => (c < 0 ? '−$' : '$') + (c % 100 ? exact : whole).format(Math.abs(c) / 100);
export const about = c => (c < 0 ? '−$' : '$') + whole.format(Math.abs(c) / 100);           // rounded, for estimates
export const plain = c => c == null || c === '' ? '' : (c % 100 ? (c / 100).toFixed(2) : String(c / 100));   // for an input
// "$1,234.5" -> 123450. Blank -> null. Anything that is not an amount -> NaN, and so is "45,50": a comma only goes before three digits.
export function parseMoney(text) {
  const t = String(text ?? '').replace(/[$\s]|,(?=\d{3}(\D|$))/g, '');
  if (!t) return null;
  return /^\d{0,8}(\.\d{0,2})?$/.test(t) && t !== '.' ? Math.round(Number(t) * 100) : NaN;
}

/* ---------- dates (day numbers in, words out) ---------- */

const f = o => { const x = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }); return n => x.format(new Date(n * 864e5)).replace(/([A-Z][a-z]{2}) (\d)/, '$1\u00a0$2'); };     // "Jan 15" never breaks in two
const dated = o => { const near = f(o), far = f({ ...o, year: 'numeric' }); return n => (Math.abs(n - today()) > 330 ? far : near)(n); };       // eleven months away or more: with the year, so it is not taken for this one
export const monthDay = f({ month: 'short', day: 'numeric' });
export const day = dated({ month: 'short', day: 'numeric' });
export const weekday = f({ weekday: 'long' });
export const longDay = dated({ weekday: 'long', month: 'short', day: 'numeric' });
export const month = f({ month: 'short', year: 'numeric' });
export const monthName = m => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' }).format(new Date(Date.UTC(2027, m - 1, 1)));
export const today = () => { const t = new Date(); return dn(`${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`); };   // the date on this phone's clock
export const nth = d => d + (d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th');
export const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
export const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

/* ---------- updating the page ---------- */

// Bring `box` in line with new HTML, keeping the elements that are already there, so that focus, typing,
// a slider being dragged and CSS transitions survive. Rows with data-k are matched by it.
export function render(box, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  morph(box, t.content);
}
function morph(have, want) {
  const keyed = new Map([...have.children].filter(n => n.dataset.k).map(n => [n.dataset.k, n]));
  let at = have.firstChild;
  for (const w of [...want.childNodes]) {
    const k = w.dataset?.k;
    let n = k ? keyed.get(k) : at && at.nodeName === w.nodeName && !at.dataset?.k ? at : null;
    if (n && n.nodeName !== w.nodeName) n = null;
    if (!n) { have.insertBefore(w, at); continue; }
    if (n === at) at = at.nextSibling; else have.insertBefore(n, at);
    patch(n, w);
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next; }
}
function patch(n, w) {
  if (n.nodeType !== 1) { if (n.data !== w.data) n.data = w.data; return; }
  for (const a of [...n.attributes]) if (!w.hasAttribute(a.name) && !(a.name === 'open' && n.nodeName === 'DETAILS')) n.removeAttribute(a.name);
  for (const a of w.attributes) if (n.getAttribute(a.name) !== a.value) n.setAttribute(a.name, a.value);
  if (n !== document.activeElement && 'value' in w && n.nodeName === 'INPUT' && n.value !== w.getAttribute('value')) n.value = w.getAttribute('value') ?? '';
  // What the person picked wins over the markup only while they are on the control.
  if (n !== document.activeElement && (n.type === 'checkbox' || n.type === 'radio')) n.checked = w.hasAttribute('checked');
  const picked = n.nodeName === 'SELECT' ? w.querySelector('option[selected]')?.value : null;
  morph(n, w);
  if (picked != null && n !== document.activeElement && n.value !== picked) n.value = picked;
}

/* ---------- an amount written out, as on a check ---------- */

const ones = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), tens = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export function words(cents) {
  const small = n => n < 20 ? ones[n] : n < 100 ? tens[Math.floor(n / 10)] + (n % 10 ? '-' + ones[n % 10] : '') : `${ones[Math.floor(n / 100)]} hundred${n % 100 ? ' ' + small(n % 100) : ''}`;
  const say = n => n < 1000 ? small(n) : n < 1e6 ? `${say(Math.floor(n / 1000))} thousand${n % 1000 ? ' ' + small(n % 1000) : ''}` : `${say(Math.floor(n / 1e6))} million${n % 1e6 ? ' ' + say(n % 1e6) : ''}`;
  const t = say(Math.floor(cents / 100)) + (cents % 100 ? ` and ${String(cents % 100).padStart(2, '0')}/100` : '');
  return t[0].toUpperCase() + t.slice(1);
}
