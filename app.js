// "Just got paid": puts the pieces together. Holds what is on screen, handles taps and typing, and redraws.
import * as E from './engine.js';
import { openStore } from './store.js';
import { forms, newId } from './forms.js';
import { screens, sheet, alarm, movable } from './screens.js';
import { example } from './example.js';
import { render, today, esc, usd } from './ui.js';

const TABS = ['next', 'loans', 'trips', 'bills'], KEEP = 'just-got-paid-screen';
const $ = s => document.querySelector(s);

// Everything about the screen that is not part of the plan. Plain data, so a reload of the page can put it back.
let ui = { tab: 'next', pick: null, sheets: [], play: {}, more: {}, rip: null, toast: null, sent: null, draft: null };
let store = null, docs = new Map(), state = null, status = 'saved', undo = null, later = null, toastTimer = 0;      // later: what is left to do once the message is gone

/* ---------- the plan, from its documents ---------- */

const BLANK = { weekend: true, minSpend: 0, save: 0, invest: 0, held: 0, heldAt: 0 };
const real = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== null && v !== undefined));     // null marks something taken away
const num = (v, or = 0) => Number.isFinite(v) ? v : or;

function assemble() {
  const s = docs.get('settings');
  if (!s?.pay || !s.start) return null;
  const all = kind => [...docs].filter(([id, d]) => id.startsWith(kind + ':') && d.p === s.p).map(([id, d]) => ({ ...real(d), id: id.slice(kind.length + 1) }));
  return {
    today: today(),
    settings: { ...BLANK, ...real(s) },
    bills: all('bill').map(b => ({ ...b, name: b.name || 'Bill', amount: num(b.amount), day: num(b.day, 1) })).sort((a, b) => a.day - b.day || a.name.localeCompare(b.name)),
    loans: all('loan').map(l => ({ ...l, name: l.name || 'Loan', balance: num(l.balance), acc: num(l.acc), rate: num(l.rate), min: num(l.min), day: num(l.day, 1), extra: num(l.extra), asOf: l.asOf || E.iso(today()) })).sort((a, b) => num(a.order) - num(b.order) || a.name.localeCompare(b.name)),
    trips: all('trip').filter(t => t.date).map(t => ({ ...t, name: t.name || 'Trip' })).sort((a, b) => a.date < b.date ? -1 : 1),
    checks: Object.fromEntries(all('check').map(c => [c.id, { ...c, set: real(c.set), ticks: real(c.ticks) }])),
  };
}

/* ---------- saving ---------- */

// Write changes, and remember how things were so the message can offer Undo.
function commit(changes, say) {
  const p = state.settings.p, before = Object.fromEntries(Object.keys(changes).map(id => [id, store.get(id)])), some = {}, whole = {};
  for (const [id, c] of Object.entries(changes)) {
    if (c === null || id === 'settings') some[id] = c;
    else if (before[id] && before[id].p !== p) whole[id] = { p, ...c };       // left over from an earlier plan: replace it, do not add to it
    else some[id] = { p, ...c };
  }
  if (!say) quiet();                                                          // an Undo that is still showing would take this back as well
  store.replace(whole); store.write(some);
  if (say) toast(say, () => put(before));
}
function put(before) {
  store.replace(Object.fromEntries(Object.entries(before).filter(([, d]) => d)));
  store.write(Object.fromEntries(Object.entries(before).filter(([, d]) => !d).map(([id]) => [id, null])));
}

// Start another plan: its documents first, then the one that switches to it. The plan before it is not looked at any more, but its documents
// stay until the message is gone. So Undo only has to switch back, and closing the page halfway loses neither of the two.
function swap(fresh, say, from) {
  const p = newId(), old = Object.fromEntries(docs), { settings, ...rest } = fresh;
  ui = { ...ui, pick: null, sheets: [], play: {}, more: {}, rip: null, draft: from ? null : ui.draft, sent: from ? { p, v: from.v, typed: from.typed } : null };
  store.replace({ ...Object.fromEntries(Object.entries(rest).map(([id, d]) => [id, { p, ...d }])), settings: { p, ...settings } });
  go('next');
  const clear = () => { const gone = docs.get('settings')?.p === p ? Object.keys(old).filter(id => docs.has(id) && docs.get(id).p !== p) : []; if (gone.length) store.write(Object.fromEntries(gone.map(id => [id, null]))); };
  if (!old.settings) return clear();
  toast(say, () => { ui.sent = null; ui.pick = null; if (from) ui.draft = drafted(from); put({ ...Object.fromEntries(Object.keys(rest).map(id => [id, old[id]])), settings: old.settings }); });
  later = clear;
}
// What was typed to start a plan is kept until all of it is stored. If the page was closed before that, the sheet comes back as it was.
function arrived() {
  const x = ui.sent;
  ui.sent = null;
  if (x && docs.get('settings')?.p !== x.p) ui.sheets = [{ form: 'fresh', v: x.v, typed: x.typed }];
}

// A message at the bottom. Its time starts once no sheet is covering it.
function toast(say, back) { quiet(); undo = back || null; ui.toast = { say, undo: !!back }; draw(); }
function quiet() { const then = later; clearTimeout(toastTimer); toastTimer = 0; ui.toast = undo = later = null; then?.(); }
function hush() { quiet(); draw(); }
const check = (id, fields) => ({ ['check:' + id]: fields });
const go = tab => { if (location.hash !== '#' + tab) location.hash = tab; else scrollTo(0, 0); ui.tab = tab; draw(); };

/* ---------- drawing ---------- */

let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => queued && paint()); } }
function paint() {
  queued = false;
  if (state && state.today !== today()) { state = assemble(); ui.pick = null; follow(); }             // a new day: back to the check that is next now
  const view = { s: state, ui, status, now: today(), home: navigator.standalone }, was = document.activeElement, part = was?.closest('section, form, .own');
  render($('#app'), alarm(status) + (state ? screens[ui.tab](view) : screens.hello(view)));
  document.body.classList.toggle('bare', !state);
  $('#tabs').hidden = !state;
  for (const a of document.querySelectorAll('#tabs a')) a.hash === '#' + ui.tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  render($('#toast'), ui.toast ? `<div><span>${esc(ui.toast.say)}</span>${ui.toast.undo ? '<button type="button" data-do="undo">Undo</button>' : ''}</div>` : '');
  const box = $('#sheet'), top = ui.sheets.at(-1);
  if (top) {
    if (box.dataset.of !== key(top)) { box.replaceChildren(); box.dataset.of = key(top); }
    render(box, sheet(view, top));
    if (!box.open) box.showModal();
    if (top.focus !== null) { (top.focus && box.querySelector('#' + top.focus) || box.querySelector('[autofocus]') || $('#sheet-title'))?.focus(); top.focus = null; box.querySelector('.body')?.scrollTo(0, 0); }
  } else if (box.open) { box.close(); box.replaceChildren(); delete box.dataset.of; }
  // What was tapped may be gone now. Someone using a keyboard or a screen reader goes on from the next button near it, not from the top.
  if (was && !was.isConnected && document.activeElement === document.body) (top ? $('#sheet-title') : part?.isConnected && part.querySelector('.step button, .go, [data-play]') || $('#app .go'))?.focus({ preventScroll: true });
  if (top) { clearTimeout(toastTimer); toastTimer = 0; } else if (ui.toast) toastTimer ||= setTimeout(hush, Math.max(8000, ui.toast.say.length * 100));      // a long one takes longer to read
}
const key = x => x.form + JSON.stringify(x.arg ?? null);

/* ---------- sheets ---------- */

// The longest one, to start with one's own numbers, is kept as it was typed when it is closed, for when it is opened again. Also when the phone
// ended the page in between, as it may do while the numbers are looked up in another app.
const drafted = x => x.typed ? { v: { ...x.v, $errors: undefined }, typed: x.typed } : null;
function open(form, arg, focus) { ui.sheets.push({ form, arg, focus, v: forms[form].start(state, arg), ...(form === 'fresh' && ui.draft) }); draw(); }
function close(x = ui.sheets.at(-1)) {
  if (x?.form === 'fresh') ui.draft = drafted(x);
  ui.sheets = ui.sheets.filter(y => y !== x);
  const under = ui.sheets.at(-1);
  if (under) { if (!exists(under)) return close(); renew(under); }
  draw();
}
// Boxes nobody has typed in follow the plan, also when it changes in another tab or a new day begins while the sheet is open.
// One about something that is gone closes.
const follow = () => { ui.sheets = ui.sheets.filter(exists); for (const x of ui.sheets) if (x.arg !== undefined || x.form === 'pay' || x.form === 'min') renew(x); };
const renew = x => {
  const t = x.typed?.item && x.typed.item !== 'new' && state.trips.find(t => t.id === x.arg.trip);
  if (t && !t.items?.[x.typed.item]) delete x.typed.item;                    // the cost that was chosen is gone: what shows as chosen is what is saved
  x.v = { ...forms[x.form].start(state, x.arg), ...x.typed, $errors: x.v.$errors };
};
function typed(name, value) {
  const x = ui.sheets.at(-1), { $errors: was, ...v } = { ...x.v, [name]: value }, now = was && forms[x.form].save(state, v, x.arg).errors || {};
  x.v = v; x.typed = { ...x.typed, [name]: value };
  if (was) x.v.$errors = Object.fromEntries(Object.keys(was).filter(id => id !== name && now[id]).map(id => [id, now[id]]));      // what has been put right is not said again
}

// Whether what a sheet is about is still there: it may have been removed here or in another tab.
function exists({ form, arg: a }) {
  if (form === 'fresh') return true;
  if (!state) return false;
  const has = (list, id) => state[list].some(x => x.id === id), open = id => E.openSlots(state, 40).some(c => c.id === id);
  if (['bill', 'loan', 'trip'].includes(form)) return a === undefined || has(form + 's', a);
  if (a?.trip && !has('trips', a.trip) || a?.loan && !has('loans', a.loan)) return false;
  if (form === 'cost' || form === 'spend') { const t = state.trips.find(x => x.id === a.trip); return form === 'cost' ? !!t.items?.[a.id] : !a.id || !!t.spends?.[a.id]; }
  const id = typeof a === 'string' ? a : ['extra', 'goal', 'fund'].includes(form) ? a.id : null;
  return id === null || open(id);
}

function save() {
  const x = ui.sheets.at(-1), f = x && forms[x.form];
  if (!f?.save || f.fixed?.(state, x.arg)) return;
  const out = f.save(state, x.v, x.arg);
  if (out.errors) { x.v = { ...x.v, $errors: out.errors }; paint(); const bad = $('#sheet [aria-invalid]') || $('#sheet .error'); bad?.focus?.(); bad?.scrollIntoView({ block: 'center' }); return; }
  if (out.fresh) return swap(out.fresh, out.say, x);
  if (x.form === 'loan' || x.form === 'extra') delete ui.play[x.form === 'loan' ? x.arg : x.arg.loan];
  if (x.form === 'more') delete ui.more[x.arg.trip];
  commit(out.changes, out.say); close(x);
}

/* ---------- finishing checks ---------- */

const first = id => { const c = E.plan(state, 1).checks[0]; return c.id === id ? c : null; };
function finish(c, from) {
  ui.pick = c.id; ui.rip = { id: c.id, keys: movable(state, c).filter(r => c.ticks[r.key] == null).map(r => r.key), from };
  commit(check(c.id, { done: E.recordOf(c, Date.now()) }));
}
function tick(id, key, from) {
  const c = first(id), rows = c ? movable(state, c) : [], row = rows.find(r => r.key === key);
  if (!row) return;
  const on = c.ticks[key] == null;
  if (on) try { navigator.vibrate?.(14); } catch {}
  if (on && rows.every(r => r === row || c.ticks[r.key] != null)) return finish(c, from);      // that was the last one
  ui.rip = on ? { id, keys: [key], from } : null;
  commit(check(id, { ticks: { [key]: on ? row.amount : null }, ...(on && { till: E.iso(c.until) }) }));
}

/* ---------- what each tap does ---------- */

const acts = {
  open: d => open(d.form, d.arg ? JSON.parse(d.arg) : undefined, d.focus),
  cancel: () => close(),
  undo: () => { const back = undo; later = null; hush(); back?.(); },
  pick: d => { ui.pick = d.id; scrollTo(0, 0); draw(); },
  go: d => go(d.tab),
  tick: d => tick(d.id, d.key),
  finish: d => { const c = first(d.id); if (c) finish(c); },
  reopen: d => { ui.pick = d.id; ui.rip = null; commit(E.reopened(state, d.id, Date.now())); },
  // Older checks nobody finished: write them down as planned, or as unknown.
  caught: d => {
    const now = today(), changes = {}, all = !!d.all;
    let s = state;
    for (let at = Date.now(); ; at++) {
      const [c, next] = E.plan(s, 2).checks;
      if (next.date > now) break;
      const done = E.recordOf(c, at, all);
      Object.assign(changes, check(c.id, { done }));
      s = { ...s, checks: { ...s.checks, [c.id]: { ...s.checks[c.id], done } } };
    }
    ui.pick = null; commit(changes, all ? 'Marked as done.' : 'OK. What you ticked, bills and minimums count as paid, the rest doesn’t.');
  },
  none: () => commit({ settings: { held: 0, heldAt: Date.now() } }),
  settle: () => commit({ settings: { isNew: null } }),
  adopt: () => { commit(forms.fresh.adopt(state), 'It’s your plan now. Change the numbers on each tab.'); close(); },
  example: () => swap(example(today(), Date.now()), ''),
  usual: () => { const x = ui.sheets.at(-1); commit(check(x.arg, { date: null, amount: null })); close(x); },
  even: () => { const x = ui.sheets.at(-1); commit(check(x.arg.id, { set: { ['trip:' + x.arg.trip]: null } })); close(x); },
  bills: () => { ui.sheets = []; go('bills'); },
  row: d => {
    const x = ui.sheets.at(-1), id = newId();
    if (x.form === 'fresh') typed(d.list === 'bills' ? 'd_' + id : 'ld_' + id, 1);
    typed(d.list, [...x.v[d.list], id]); paint();
    $(`#${d.list === 'loans' ? 'ln_' : 'n_'}${id}`)?.focus();
  },
  remove: () => { const x = ui.sheets.at(-1), out = forms[x.form].remove(state, x.arg); commit(out.changes, out.say); close(x); },
  extra: d => { const x = ui.play[d.id]; delete ui.play[d.id]; const c = E.openSlots(state, 1)[0]; commit({ ['loan:' + d.id]: { extra: x }, ...(c.set['extra:' + d.id] != null && check(c.id, { set: { ['extra:' + d.id]: null } })) }, x ? `${usd(x)} extra from each check.` : 'No more extra payments.'); },
  unplay: d => { delete ui.play[d.id]; draw(); },
  more: d => { ui.more[d.id] = Math.max(5000, (ui.more[d.id] ?? (d.by === '30000' ? 0 : 30000)) + Number(d.by)); draw(); },
};

/* ---------- pulling a coupon off with a thumb ---------- */

let pull = null, pulled = false;
function pulling(app) {
  app.addEventListener('pointerdown', e => { pulled = false; const li = e.target.closest?.('.slip') && e.target.closest('.coupon.can:not(.torn)'); pull = li && e.isPrimary && !e.button ? { li, slip: li.querySelector('.slip'), x: e.clientX, y: e.clientY, dx: 0, on: false } : null; });
  app.addEventListener('pointermove', e => {
    if (!pull || !e.isPrimary) return;
    const dx = Math.max(0, e.clientX - pull.x);
    if (!pull.on) { if (Math.abs(e.clientY - pull.y) > 12) pull = null; if (!pull || dx < 10) return; pull.on = pulled = true; try { pull.slip.setPointerCapture(e.pointerId); } catch {} pull.li.classList.add('pulling'); }
    pull.dx = dx; pull.slip.style.transform = pull.at = `translate(${Math.round(dx)}px,${Math.round(dx * .04)}px) rotate(${Math.min(6, dx * .03).toFixed(2)}deg)`;
  });
  const end = e => { if (!pull?.on) { pull = null; return; } const { li, slip, dx, at } = pull; pull = null; li.classList.remove('pulling'); slip.style.transform = ''; if (e.type === 'pointerup' && dx > 90) tick(li.dataset.id, li.dataset.key, at); };
  app.addEventListener('pointerup', end); app.addEventListener('pointercancel', end);
  app.addEventListener('click', e => { if (pulled) { pulled = false; e.stopPropagation(); e.preventDefault(); } }, true);      // a pull is not also a tap
}

/* ---------- a tap too many ---------- */

// A tap is for what was there when it was aimed. So what the one before it changed is drawn first, and a second one on the same spot does not
// count for whatever took the place of what was tapped, nor do more of them in a row. But a tab, a line and "$50 more" only show something:
// they work again a moment after the first tap, and do not stay dead for as long as someone keeps tapping.
let tapped = null;
const job = b => b.dataset.do === 'pick' ? 'pick' : Object.values(b.dataset).join();      // paydays may be tapped through quickly
function aim(e) {
  const found = e.target === $('#sheet') ? e.target : e.target.closest?.('button, a, summary, label, input, select'), on = found?.control || found, was = on && job(on);
  if (!on) return;
  if (queued && on.matches('button, a')) paint();
  const dead = on.matches('a') ? 500 : on.matches('[data-do=open], [data-do=more]') ? 950 : Infinity;
  const again = tapped && e.timeStamp - tapped.at < 600 && e.timeStamp - tapped.from < dead && (e.detail ? Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 30 : on === tapped.on || !tapped.on.isConnected);
  if (!on.isConnected || job(on) !== was || again && (!tapped.on.isConnected || job(on) !== tapped.was)) { if (again) tapped.at = e.timeStamp; e.preventDefault(); e.stopImmediatePropagation(); return; }
  tapped = { on, was, at: e.timeStamp, from: e.timeStamp, x: e.clientX, y: e.clientY };
}
// The same for a slider, which moves without a tap of its own: the one just before, at the same height, closed or changed what was over it.
function astray(e) {
  const at = e.target.getBoundingClientRect();
  return tapped && e.timeStamp - tapped.at < 600 && (!tapped.on.isConnected || job(tapped.on) !== tapped.was) && tapped.y > at.top - 30 && tapped.y < at.bottom + 30;
}

/* ---------- starting ---------- */

const keep = () => JSON.parse(JSON.stringify({ ...ui, pick: null, toast: null, rip: null }));
async function start() {
  let kept = null;
  try { kept = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); } catch {}
  if (!kept) try { const x = JSON.parse(localStorage.getItem(KEEP)); if (x?.v && x.typed) ui.draft = x; } catch {}
  if (TABS.includes(kept?.tab)) ui = { ...ui, ...kept, sheets: (kept.sheets || []).filter(x => forms[x.form]) };
  if (TABS.includes(location.hash.slice(1))) ui.tab = location.hash.slice(1);
  addEventListener('hashchange', () => { const t = location.hash.slice(1); ui.tab = TABS.includes(t) ? t : 'next'; scrollTo(0, 0); draw(); });
  $('#tabs').addEventListener('click', e => { const to = e.target.closest('a')?.hash.slice(1); if (to === 'next') ui.pick = null; if (to === ui.tab) { scrollTo(0, 0); draw(); } });      // "Next check" is always the one that is next now
  document.addEventListener('click', aim, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }, true);              // a key held down counts once
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-do]'); if (b && b.getAttribute('aria-disabled') !== 'true') { e.preventDefault(); acts[b.dataset.do]?.(b.dataset); } });
  pulling($('#app'));
  // A slider moves as soon as a thumb comes down on it, also when that thumb only scrolls the page, or stops it. Then it goes back to where it was.
  let had = null, rolled = -1000;
  const back = e => {
    if (!had || e.type === 'pointerup' && (!had.rolling || Math.abs(e.clientX - had.x) > 10)) return;
    ui.play[had.id] = had.was; had.on.value = (had.was ?? state.loans.find(l => l.id === had.id)?.extra ?? 0) / 100; had = null; draw();
  };
  document.addEventListener('scroll', e => { rolled = e.timeStamp; }, { passive: true });
  $('#app').addEventListener('pointerdown', e => { const on = e.target, id = on.dataset.play; had = id && e.pointerType !== 'mouse' ? { on, id, was: ui.play[id], x: e.clientX, rolling: e.timeStamp - rolled < 200 } : null; });
  $('#app').addEventListener('pointerup', back); $('#app').addEventListener('pointercancel', back);
  $('#app').addEventListener('input', e => {
    const id = e.target.dataset.play, usual = state?.loans.find(l => l.id === id)?.extra;
    if (!id) return;
    if (astray(e)) { e.target.value = (ui.play[id] ?? usual ?? 0) / 100; return; }
    ui.play[id] = Number(e.target.value) * 100;
    if (ui.play[id] === usual) delete ui.play[id];
    draw();
  });
  const box = $('#sheet');
  box.addEventListener('cancel', e => { e.preventDefault(); close(); });
  box.addEventListener('click', e => { if (e.target === box && !ui.sheets.at(-1)?.typed) close(); });          // beside the sheet, unless something was typed
  box.addEventListener('submit', e => { e.preventDefault(); save(); });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.nodeName === 'INPUT' && long(ui.sheets.at(-1))) { e.preventDefault(); e.target.blur(); } });      // the keyboard’s Done key only puts it away where there is more to fill in
  box.addEventListener('input', e => { const t = e.target; if (t.name) { typed(t.name, t.type === 'checkbox' ? t.checked : t.value); draw(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stash(); else draw(); });           // the date may have changed while it was away
  addEventListener('pagehide', stash);
  draw();
  // elsewhere: another tab has saved something. An Undo that is still showing would take that back as well, so it goes.
  store = await openStore({
    onDocs: (d, elsewhere) => { docs = d; state = assemble(); if (elsewhere && undo) { undo = null; ui.toast.undo = false; } follow(); draw(); },
    onStatus: x => { status = x; if (x === 'saved') arrived(); draw(); },
  });
  draw();
}
const long = x => ['fresh', 'trip'].includes(x?.form) || ['bill', 'loan'].includes(x?.form) && x.arg === undefined || x?.form === 'spend' && !x.arg.id && !x.arg.item;      // with a day it is due on, or what it was for, still to choose
const stash = () => {
  const x = ui.sheets.find(x => x.form === 'fresh'), typed = x ? drafted(x) : ui.draft;
  try { sessionStorage.setItem(KEEP, JSON.stringify(keep())); } catch {}
  try { if (typed) localStorage.setItem(KEEP, JSON.stringify(typed)); else localStorage.removeItem(KEEP); } catch {}
};

start();
