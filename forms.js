// Every sheet that slides up: what it asks, and what saving it changes.
// A form is { title, start(state, arg) -> values, view(state, values, arg) -> html, save(state, values, arg) -> { errors } or { changes, say } }.
// `changes` are document writes: { "bill:x": fields }, or null to delete one. A form without save only explains something.
import * as E from './engine.js';
import { esc, usd, plain, parseMoney, nth, day, monthName, many, list, today } from './ui.js';

export const newId = () => Math.random().toString(36).slice(2, 8);
export const arg = x => esc(JSON.stringify(x));

/* ---------- fields ---------- */

const wrap = (id, label, input, hint, v) => `<div class="field"><label for="${id}">${label}</label>${input}${v.$errors?.[id] ? `<p class="error" id="${id}-error">${esc(v.$errors[id])}</p>` : hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}</div>`;
const aid = (id, hint, v) => v.$errors?.[id] ? ` aria-invalid="true" aria-describedby="${id}-error"` : hint ? ` aria-describedby="${id}-hint"` : '';
const input = (id, v, more = '') => `<input id="${id}" name="${id}" value="${esc(v[id])}" autocomplete="off" enterkeyhint="done" ${more}>`;
const text = (id, label, v, hint, more = '') => wrap(id, label, input(id, v, `maxlength="60"${aid(id, hint, v)} ${more}`), hint, v);
const amount = (id, v, more = '') => `<span class="money">${input(id, v, `inputmode="decimal" ${more}`)}</span>`;
const money = (id, label, v, hint, more = '') => wrap(id, label, amount(id, v, aid(id, hint, v) + ' ' + more), hint, v);
const percent = (id, label, v) => wrap(id, label, `<span class="percent">${input(id, v, `inputmode="decimal"${aid(id, '', v)}`)}</span>`, '', v);
const date = (id, label, v, hint) => wrap(id, label, `<input type="date" id="${id}" name="${id}" value="${esc(v[id])}"${aid(id, hint, v)}>`, hint, v);
const pick = (id, v, options, more = '') => `<select id="${id}" name="${id}" ${more}>${options.map(([k, t]) => `<option value="${esc(k)}"${String(k) === String(v[id]) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
const select = (id, label, v, options, hint) => wrap(id, label, pick(id, v, options, aid(id, hint, v)), hint, v);
const check = (id, label, v) => `<label class="check" for="${id}"><input type="checkbox" id="${id}" name="${id}"${v[id] ? ' checked' : ''}><span>${label}</span></label>`;
const choice = (id, label, v, options, stacked) => `<fieldset class="choice${stacked ? ' stacked' : ''}"><legend>${label}</legend><div>${options.map(([k, t]) => `<label><input type="radio" name="${id}" id="${id}-${esc(k)}" value="${esc(k)}"${String(k) === String(v[id]) ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
const pair = (...x) => `<div class="pair">${x.join('')}</div>`;
const quiet = (act, label, more = '') => `<button type="button" class="quiet" data-do="${act}" ${more}>${label}</button>`;
const monthDays = Array.from({ length: 31 }, (_, i) => [i + 1, i === 30 ? 'Last day' : nth(i + 1)]);
const dueDays = Array.from({ length: 31 }, (_, i) => [i + 1, nth(i + 1)]);

/* ---------- reading what was typed ---------- */

// Collects mistakes as it reads, so one save shows all of them.
function reader(v) {
  const errors = {};
  return {
    errors,
    money(id, { need = false, blank, max, over } = {}) {
      const c = parseMoney(v[id]);
      if (Number.isNaN(c)) errors[id] = 'Enter an amount like 45 or 45.50.';
      else if (blank && !String(v[id] ?? '').trim()) errors[id] = blank;
      else if (need && !c) errors[id] = 'Enter an amount above zero.';
      else if (max != null && c > max) errors[id] = over || `That is more than ${usd(max)}.`;
      return c || 0;
    },
    name(id, what) { const t = String(v[id] || '').trim().slice(0, 60); if (!t) errors[id] = `Give the ${what} a name.`; return t; },
    rate(id) { const t = String(v[id] ?? '').replace(/[%\s]/g, ''); if (!/^(\d{1,2}(\.\d*)?|\.\d+)$/.test(t)) { errors[id] = 'Enter the yearly rate, like 6.8, or 0.'; return 0; } return Number(t); },
    date(id) { if (!/^\d{4}-\d\d-\d\d$/.test(v[id] || '')) errors[id] = 'Pick a date.'; return v[id]; },
    done(changes, say) { return Object.keys(errors).length ? { errors } : { changes, say }; },
  };
}

/* ---------- trying a change before it is saved ---------- */

const memo = new WeakMap();
const planOf = s => memo.get(s) || memo.set(s, E.plan(s, 12)).get(s);
const checkIn = (s, id) => planOf(s).checks.find(c => c.id === id);
export const standing = s => E.standing(s, planOf(s));                             // loans and trips as they are now, with what is ticked on the check in hand
export const keptFor = c => [c.keepFor, c.keepFor?.also].filter(Boolean).sort((a, b) => a.due - b.due);      // the bills money is kept for: the first one that needs it, and a big one that does not come every month
const ticked = (s, id, key) => s.checks[id]?.ticks?.[key] != null;
const withSettings = (s, x) => ({ ...s, settings: { ...s.settings, ...x } });
export const withLoan = (s, id, x) => ({ ...s, loans: s.loans.map(l => l.id === id ? { ...l, ...x } : l) });
const withSet = (s, id, key, cents) => {
  const c = s.checks[id] || {}, set = { ...c.set };
  if (cents == null) delete set[key]; else set[key] = cents;
  return { ...s, checks: { ...s.checks, [id]: { ...c, set } } };
};
const setOn = (id, set) => ({ ['check:' + id]: { set } });
const lineOf = (s, c, key) => E.linesOf(s, c).find(l => l.key === key).amount;

// What a change does to the rest of the check.
export function effect(s, after, id, skip) {
  const a = checkIn(s, id), b = checkIn(after, id);
  if (!a || !b) return '';
  const moved = E.lineDiff(s, a, b).filter(x => x.key !== skip);
  if (a.keep !== b.keep) moved.push({ name: 'Keep for later bills', from: a.keep, to: b.keep });
  return moved.length ? `<div class="effect"><p>On the ${day(b.date)} check</p><ul>${moved.map(x => `<li><span>${esc(x.name)}</span><b>${usd(x.from)} <i>to</i> ${usd(x.to)}</b></li>`).join('')}</ul></div>` : '';
}
const scope = v => choice('scope', 'Change it for', v, [['all', 'Every check'], ['one', 'Just this one']]);

// The sheets for one line of a check share this: an amount, for this check or for all of them, and what it moves. A line that is ticked stays
// as it is on that check, so there a change starts with the next one.
// `key` is the line, `set` its name among one-check amounts, `usual` the amount every check has, `state` and `write` change that.
const lineForm = ({ title, key, set, usual, state, write, note, whole }) => ({
  title,
  start(s, a) { const one = ticked(s, a.id, key(a)) ? null : s.checks[a.id]?.set?.[set(a)]; return { amount: plain(one ?? usual(s, a)) || '0', scope: one != null ? 'one' : 'all' }; },
  after(s, v, a) { const c = parseMoney(v.amount); return Number.isNaN(c) ? null : v.scope === 'one' ? withSet(s, a.id, set(a), c || 0) : withSet(state(s, a, c || 0), a.id, set(a), null); },
  // What the check really gives this line, and why when that is less than was typed.
  fits(t, a, v) {
    const c = checkIn(t, a.id), typed = parseMoney(v.amount) || 0;
    if (!c) return '';
    const got = lineOf(t, c, key(a)) - (c.loans.find(l => 'loan:' + l.id === key(a))?.min || 0);
    return got >= typed ? '' : whole?.(c, a) ? `Only ${usd(got)} is left to pay.` : v.scope === 'one' ? `This check only has room for ${usd(got)}.` : `${got ? `Only ${usd(got)} of it fits` : 'None of it fits'} on the ${day(c.date)} check.`;
  },
  view(s, v, a) {
    const moved = ticked(s, a.id, key(a)), w = moved ? { ...v, scope: 'all' } : v, on = moved ? { ...a, id: planOf(s).checks[1].id } : a, t = this.after(s, w, a), fits = t && this.fits(t, on, w);
    return `${moved ? '<p class="note">Already marked as moved on this check. A change starts with the next one.</p>' : note?.(s, a) || ''}${money('amount', w.scope === 'one' ? 'From this check' : 'From each check', v, '', 'autofocus')}${moved ? '' : scope(v)}${fits ? `<p class="effect">${fits}</p>` : ''}${t ? effect(s, t, on.id, key(a)) : ''}`;
  },
  save(s, v, a) {
    const r = reader(v), cents = r.money('amount'), one = v.scope === 'one' && !ticked(s, a.id, key(a)), t = this.after(s, v, a), fits = one && t && this.fits(t, a, v);
    if (fits) r.errors.amount = fits;
    return r.done(one ? setOn(a.id, { [set(a)]: cents }) : { ...write(a, cents), ...(s.checks[a.id]?.set?.[set(a)] != null && setOn(a.id, { [set(a)]: null })) });
  },
});

export const forms = {};

/* ---------- one line of a check ---------- */

// Savings or investing. arg: { key: "save" | "invest", id }
forms.goal = lineForm({
  title: (s, a) => a.key === 'save' ? 'Savings' : 'Investing',
  key: a => a.key, set: a => a.key, usual: (s, a) => s.settings[a.key],
  state: (s, a, c) => withSettings(s, { [a.key]: c }), write: (a, c) => ({ settings: { [a.key]: c } }),
});

// Extra on a loan. arg: { loan, id }
forms.extra = lineForm({
  title: (s, a) => s.loans.find(l => l.id === a.loan).name,
  key: a => 'loan:' + a.loan, set: a => 'extra:' + a.loan, usual: (s, a) => s.loans.find(l => l.id === a.loan).extra,
  state: (s, a, c) => withLoan(s, a.loan, { extra: c }), write: (a, c) => ({ ['loan:' + a.loan]: { extra: c } }), whole: (c, a) => c.after.loans[a.loan] === 0,
  note(s, a) {
    const l = s.loans.find(x => x.id === a.loan), due = checkIn(s, a.id)?.loans.find(x => x.id === a.loan);
    return `<p class="note">${due?.min ? `This check already covers the ${usd(due.min)} due ${day(due.dues[0])}.` : `The ${usd(l.min)} minimum isn’t due from this check.`} How much extra?</p>`;
  },
});

// Trip money from one check. arg: { trip, id }
forms.fund = {
  title: (s, a) => tripOf(s, a.trip).name,
  start: (s, a) => ({ amount: plain(checkIn(s, a.id)?.trips.find(t => t.id === a.trip)?.amount) || '0' }),
  after: (s, v, a) => { const c = parseMoney(v.amount); return Number.isNaN(c) ? null : withSet(s, a.id, 'trip:' + a.trip, c || 0); },
  got: (t, a) => checkIn(t, a.id)?.trips.find(x => x.id === a.trip)?.amount || 0,
  fixed: (s, a) => ticked(s, a.id, 'trip:' + a.trip),
  view(s, v, a) {
    if (this.fixed(s, a)) return `<p class="note">Already marked as moved. To change the amount, tap the tick beside it first.</p>`;
    const line = checkIn(s, a.id)?.trips.find(t => t.id === a.trip), t = this.after(s, v, a), later = t && checkIn(t, a.id), next = t && planOf(t).checks.filter(c => c.date > later.date).find(c => c.trips.some(x => x.id === a.trip && x.checks));
    const then = next?.trips.find(x => x.id === a.trip)?.amount;
    return `<p class="note">${usd(line?.need || 0)} still to set aside${line?.checks ? `, from ${many(line.checks, 'check')}` : ''}.</p>
      ${money('amount', 'From this check', v, '', 'autofocus')}
      ${then && this.got(t, a) !== line?.amount ? `<p class="effect">Then ${usd(then)} from the ${day(next.date)} check.</p>` : ''}
      ${t ? effect(s, t, a.id, 'trip:' + a.trip) : ''}
      ${s.checks[a.id]?.set?.['trip:' + a.trip] != null ? quiet('even', 'Go back to even amounts') : ''}`;
  },
  save(s, v, a) {
    const r = reader(v), cents = r.money('amount'), t = this.after(s, v, a), need = checkIn(s, a.id)?.trips.find(x => x.id === a.trip)?.need || 0;
    if (cents > need) r.errors.amount = `Only ${usd(need)} is still needed.`;
    else if (t && this.got(t, a) < cents) r.errors.amount = `This check only has room for ${usd(this.got(t, a))}.`;
    return r.done(setOn(a.id, { ['trip:' + a.trip]: cents === this.got(withSet(s, a.id, 'trip:' + a.trip, null), a) ? null : cents }));      // what it gets anyway is no choice: the line goes on following the plan
  },
};

// The bills one check has to cover, with this month's real amounts. arg: check id
forms.dues = {
  title: (s, id) => `Bills before ${day(checkIn(s, id).until)}`,
  start: (s, id) => Object.fromEntries(checkIn(s, id).bills.map(b => ['b_' + b.id, plain(b.amount) || '0'])),
  view(s, v, id) {
    const c = checkIn(s, id), dues = b => c.bills.filter(x => x.id === b.id).map(x => x.due);
    return c.bills.length ? `<p class="note">Different this time? Changing it here changes only this check. Put 0 if it’s already paid.</p>
      ${c.bills.filter(b => b.due === dues(b)[0]).map(b => money('b_' + b.id, `${esc(b.name)}, due ${dues(b).length > 1 ? `${list(dues(b).map(day))}, each time` : `${day(b.due)}${b.due < c.date ? ', before this check lands' : ''}`}`, v, b.amount !== b.usual ? `Usually ${usd(b.usual)}` : '')).join('')}
      ${quiet('bills', 'Change a bill for good')}` : `<p class="note">Nothing is due before ${day(c.until)}.</p>${quiet('bills', 'See all bills')}`;
  },
  save(s, v, id) {
    const r = reader(v), set = {};
    for (const b of checkIn(s, id).bills) if ('b_' + b.id in v) { const c = r.money('b_' + b.id); set['bill:' + b.id] = c === b.usual ? null : c; }
    return r.done(setOn(id, set));
  },
};

// Why some of this check stays put. arg: check id
forms.keep = {
  title: (s, id) => { const c = checkIn(s, id); return `Keep ${usd(c.keep)}`; },
  start: () => ({}),
  view(s, v, id) {
    const c = checkIn(s, id), f = keptFor(c).map(x => `${esc(x.name)}, ${usd(x.amount)}, is due ${day(x.due)}`);
    return `<p class="note">${f.length ? f.join(', and ') + '. ' : ''}Leaving ${usd(c.keep)} of this check in checking spreads ${f.length ? 'that' : 'later bills'} out, so no single check has to cover it all.</p>
      <p class="note">Nothing to move. Just don’t spend it.</p>`;
  },
};

// Money already there for the bills this check has to cover, and for later ones that do not come every month. After a check that came up
// short it asks how much of the gap was covered another way. arg: check id
forms.kept = {
  title: () => 'What’s already there',
  // `gap` is what the last check came up short, also when some of it was typed as covered since. `most` is what can be typed: that gap, or
  // what is due, or what the last check really kept if that is more.
  sums(s, id) { const c = checkIn(s, id), due = c.billsTotal + c.loans.reduce((t, l) => t + l.min, 0), last = planOf(s).now.last?.held || 0, gap = Math.max(0, -c.kept, -last); return { c, due, gap, most: gap || Math.max(due, c.kept, last) }; },
  start(s, id) { const { c, gap } = this.sums(s, id); return { held: gap && c.kept === -gap ? '' : plain(gap + c.kept) }; },
  view(s, v, id) {
    const { c, due, gap, most } = this.sums(s, id), p = planOf(s), n = parseMoney(v.held), t = Number.isNaN(n) ? null : withSettings(s, { held: Math.min(n || 0, most) - gap, heldAt: Date.now() });
    return `${gap ? `<p class="note">Your last check came up ${usd(gap)} short, so it comes out of this one.</p>` : `<p class="note">${due ? `${usd(due)} is due before ${day(c.until)}, counting loan minimums.${most > due ? ' The rest is for later bills.' : ''}` : `Nothing is due before ${day(c.until)}. It’s all for later bills.`}</p>`}
      ${money('held', gap ? `How much of the ${usd(gap)} did you cover another way?` : most > due ? 'How much is kept in checking for bills?' : 'How much of that do you already have, not counting this check?', v, p.evenKept && !gap ? `With ${usd(p.evenKept)}, this check is no tighter than the others.` : '', 'autofocus')}
      ${t ? effect(s, t, id) : ''}`;
  },
  save(s, v, id) {
    const r = reader(v), { due, gap, most } = this.sums(s, id), held = r.money('held', { max: most, over: gap ? `It was only ${usd(gap)} short.` : most > due ? `The plan has kept ${usd(most)}. Count the rest as savings.` : `Only ${usd(due)} is due. Count the rest as savings.` });
    return r.done({ settings: { held: held - gap, heldAt: Date.now() } });
  },
};

// What everyday life costs between two checks.
forms.min = {
  title: () => 'Everyday money',
  start: s => ({ minSpend: plain(s.settings.minSpend) }),
  view(s, v) {
    const n = parseMoney(v.minSpend), t = Number.isNaN(n) ? null : withSettings(s, { minSpend: n || 0 }), id = planOf(s).checks[0].id;
    return `${money('minSpend', 'Groceries, gas and other everyday things, from one check to the next', v, 'If a check is tight, investing gives first, then extra loan payments, then savings, then trips, so this much is left for you.', 'autofocus')}${t ? effect(s, t, id) : ''}`;
  },
  save(s, v) { const r = reader(v), minSpend = r.money('minSpend'); return r.done({ settings: { minSpend } }); },
};

// A fresh split of what is left, to compare with the one in use.
const newSplit = s => {
  const g = E.suggest(s), now = E.balances(s).loans, live = s.loans.filter(l => now[l.id].bal > 0), rows = [['save', 'Savings', s.settings.save, g.save], ['invest', 'Investing', s.settings.invest, g.invest], ...live.map(l => ['loan:' + l.id, l.name + ', extra', l.extra, g.extra[l.id] || 0])];
  return { ...g, rows: rows.map(([key, name, from, to]) => ({ key, name, from, to })) };
};
forms.suggest = {
  title: () => 'A new split',
  start: () => ({}),
  view(s) {
    const g = newSplit(s), top = s.loans.find(l => l.id === (g.dear || Object.keys(g.extra)[0])), S = s.settings;
    return `<p class="note">Of what’s left after bills and minimums, ${S.minSpend * 2 > planOf(s).typical ? `${usd(S.minSpend)} stays with you for everyday things` : 'half stays with you'}. ${s.trips.length ? 'Trips come next, and the rest' : 'The rest'} goes to ${g.dear ? `savings and extra on ${esc(top.name)}. At ${top.rate}% a year that debt is expensive, so investing waits` : top ? `savings, investing and a little extra on ${esc(top.name)}` : 'savings and investing'}.</p>
      <div class="effect"><p>From each check</p><ul>${g.rows.map(x => `<li><span>${esc(x.name)}</span><b>${x.from === x.to ? usd(x.to) : `${usd(x.from)} <i>to</i> ${usd(x.to)}`}</b></li>`).join('')}</ul></div>`;
  },
  go: 'Use this split',
  save(s) { const g = newSplit(s); return { changes: { settings: { save: g.save, invest: g.invest }, ...Object.fromEntries(g.rows.filter(x => x.key.startsWith('loan:')).map(x => [x.key, { extra: x.to }])) }, say: 'New split in place.' }; },
};

/* ---------- pay ---------- */

const draftPay = v => ({ settings: { pay: [{ day: +v.day1, amount: 0 }, { day: +v.day2, amount: 0 }], weekend: !!v.weekend }, checks: {} });
const payFields = (v, same) => `${pair(select('day1', 'First payday', v, monthDays), money('amount1', 'Take-home', v))}
  ${pair(select('day2', 'Second payday', v, monthDays), money('amount2', 'Take-home', v, '', same ? `placeholder="${esc(v.amount1) || 'Same'}"` : ''))}
  ${check('weekend', 'If that’s a weekend or bank holiday, it lands the business day before', v)}`;
function readPay(r, v) {
  const a = { day: +v.day1, amount: r.money('amount1', { need: true }) }, b = { day: +v.day2, amount: r.money('amount2', { need: true }) };
  if (a.day === b.day) r.errors.day2 = 'Pick two different days.';
  return a.day < b.day ? [a, b] : [b, a];
}

// New paydays start with the check closest to the one that is next now. One that was started stays as it was, also when it is from before
// an earlier change, and they start after it.
forms.pay = {
  title: () => 'Paydays',
  start: s => { const [a, b] = s.settings.pay; return { day1: a.day, amount1: plain(a.amount), day2: b.day, amount2: plain(b.amount), weekend: s.settings.weekend, begin: '' }; },
  moved: (s, v) => { const [a, b] = s.settings.pay, days = [+v.day1, +v.day2].sort((x, y) => x - y); return days[0] !== a.day || days[1] !== b.day; },
  choose(s, v) {
    const [c, then] = E.openSlots(s, 2), half = Object.keys(c.ticks).length || s.checks[c.id]?.own ? c : null, now = half ? then : c, last = E.records(s).at(-1), after = Math.max(last ? E.dn(last.date) : 0, half?.date || 0);
    const near = +v.day1 === +v.day2 || !this.moved(s, v) ? [] : E.slotsNear(draftPay(v), Math.max(today(), after), 2, 3).filter(x => !s.checks[x.id]?.done && x.date > after && x.id !== half?.id);
    return { half, near, begin: near.find(x => x.id === v.begin) || near.reduce((a, b) => a && Math.abs(a.date - now.date) <= Math.abs(b.date - now.date) ? a : b, null), dropped: !half && !last ? c : null };
  },
  view(s, v) {
    const { half, near, begin } = this.choose(s, v);
    return payFields(v) + (near.length ? `${half ? `<p class="note">The ${day(half.date)} check stays as it is.</p>` : ''}${choice('begin', half ? 'The check after that' : 'Next check to split', { begin: begin.id }, near.map(c => [c.id, day(c.date)]))}` : '');
  },
  save(s, v) {
    const r = reader(v), pay = readPay(r, v), set = { pay, weekend: !!v.weekend }, { half, begin, dropped } = this.choose(s, v), out = { settings: set };
    if (begin) set.start = begin.id;
    // What was there was for the bills before the check that is gone now. With any of them past, ask again.
    if (begin && dropped && [...s.bills, ...s.loans].some(x => E.dueDates(x, dropped.date, begin.date).length)) Object.assign(set, { held: 0, heldAt: 0 });
    if (begin && half && !E.onSchedule({ settings: { ...s.settings, ...set } }, half.id)) out['check:' + half.id] = { own: { date: E.iso(half.usualDate), amount: half.usual } };
    return r.done(out);
  },
};

// One check only: its real date and amount. arg: check id
forms.check = {
  title: (s, id) => `The ${day(E.slotAt(s, id).usualDate)} check`,
  start: (s, id) => { const c = E.slotAt(s, id); return { amount: plain(c.amount), date: E.iso(c.date) }; },
  view: (s, v, id) => { const c = E.slotAt(s, id), n = parseMoney(v.amount); return `${money('amount', 'What lands', v, `Usually ${usd(c.usual)}. This changes only this check.`)}${date('date', 'The day it lands', v)}
    ${n && n !== c.amount ? effect(s, { ...s, checks: { ...s.checks, [id]: { ...s.checks[id], amount: n } } }, id) : ''}
    ${c.edited ? quiet('usual', 'Put back the usual date and amount') : ''}${quiet('open', 'Change every check', 'data-form="pay"')}`; },
  save(s, v, id) {
    const r = reader(v), c = E.slotAt(s, id), cents = r.money('amount', { need: true }), on = r.date('date');
    if (!r.errors.date && Math.abs(E.dn(on) - c.usualDate) > 20) r.errors.date = 'That’s far from this payday. To move every check, use “Change every check”.';
    return r.done({ ['check:' + id]: { amount: cents === c.usual ? null : cents, date: on === E.iso(c.usualDate) ? null : on } });
  },
};

/* ---------- bills and loans ---------- */

// Something new, or due on another day than before, can fall while the last finished check is still the one that pays. The plan only looks
// ahead from there, so say it. And if a finished check already covers it, from under its old day, say so, and when the next one is due.
function missed(s, item, old) {
  const when = x => [x.day, x.every || 1, x.every > 1 && x.month].join(), same = old && when(old) === when(item), loan = 'min' in item, done = E.records(s), last = done.at(-1);
  if (loan ? !item.min : same) return '';
  const dues = E.dueDates(item, today(), today() + 800), next = dues.find(E.paidUpTo(s)(loan ? 'loan' : 'bill', { ...item, id: old?.id })), left = x => E.unasked(s, x).includes(next);
  if (same && (!left({ ...item, id: old.id, at: Date.now() }) || old.min && old.balance && left(old))) return '';               // a loan can also get its first minimum, or be owed on again; said once
  const from = done.filter(r => E.dn(r.date) <= next).at(-1);
  const there = from ? `what’s left of your ${day(E.dn(from.date))} check` : 'money you already have';
  if (last && next < E.dn(last.until)) return `The one due ${day(next)} isn’t in the plan. ${item.asOf === E.iso(next) ? `If you haven’t paid it yet, pay it from ${there} and type the new balance` : `Pay it from ${there}`}.`;       // a balance typed that day can have it in it already
  if (next === dues[0]) return '';
  const paid = done.filter(r => r[loan ? 'loans' : 'bills'].some(x => x.id === old.id && (!loan || x.min))).at(-1);        // the check that paid it, not one that only gave something extra
  if (item.byHand && !paid?.loans.some(x => x.id === old.id && x.dues.some(d => d >= item.byHand))) return `The one due ${day(E.dn(item.byHand))} counts as paid. The next is ${day(next)}.`;
  return paid ? `Your ${day(E.dn(paid.date))} check already covers the one due ${day(dues[0])}. The next is ${day(next)}.` : '';
}
// A loan or trip whose line is ticked on the check in hand stays until that check is finished: the money has already moved.
const paidNow = (s, kind, id) => !!id && ticked(s, planOf(s).checks[0].id, kind + ':' + id);
const staying = (s, what, id) => forms[what].stays(s, id) ? `<p class="hint">You marked its money as moved on your ${day(planOf(s).checks[0].date)} check. Once that check is finished, or you take that mark back, you can remove this ${what} here.</p>` : '';

const repeats = [[1, 'Every month'], [3, 'Every 3 months'], [6, 'Every 6 months'], [12, 'Once a year']];
forms.bill = {
  title: (s, id) => id ? 'Edit bill' : 'Add a bill',
  start: (s, id) => { const b = s.bills.find(x => x.id === id) || {}; return { name: b.name || '', amount: plain(b.amount), day: b.day || 1, every: b.every || 1, month: b.month || E.ymd(today())[1] }; },
  view: (s, v, id) => `${text('name', 'What is it?', v, '', `placeholder="Rent, phone, insurance"${id ? '' : ' autofocus'}`)}${pair(money('amount', 'Amount', v), select('day', 'Due on the', v, dueDays))}
    ${select('every', 'How often', v, repeats)}${+v.every > 1 ? select('month', 'A month it’s due', v, Array.from({ length: 12 }, (_, i) => [i + 1, monthName(i + 1)]), 'Checks before then each keep a little back for it.') : ''}`,
  save(s, v, id) {
    const r = reader(v), set = { name: r.name('name', 'bill'), amount: r.money('amount', { need: true }), day: +v.day, every: +v.every, month: +v.month };
    return r.done({ ['bill:' + (id || newId())]: set }, missed(s, set, s.bills.find(b => b.id === id)));
  },
  remove: (s, id) => ({ changes: { ['bill:' + id]: null }, say: `${s.bills.find(b => b.id === id).name} removed.` }),
};

const noMin = { blank: 'Enter the minimum, or 0 if there is none.' };
forms.loan = {
  title: (s, id) => id ? 'Edit loan' : 'Add a loan',
  start: (s, id) => { const l = s.loans.find(x => x.id === id) || {}; return { name: l.name || '', balance: id ? plain(standing(s).loans[id]) || '0' : '', rate: l.rate ?? '', min: plain(l.min), day: l.day || 1 }; },
  view: (s, v, id) => `${text('name', 'Which loan?', v, '', `placeholder="Car, student loan, credit card"${id ? '' : ' autofocus'}`)}
    ${money('balance', 'Balance today', v, id ? 'If your lender shows a different number, type it here and the plan follows it.' : '')}
    ${pair(percent('rate', 'Interest a year', v), money('min', 'Minimum a month', v))}
    ${select('day', 'Due on the', v, dueDays)}${staying(s, 'loan', id)}`,
  stays: (s, id) => paidNow(s, 'loan', id),
  save(s, v, id) {
    const r = reader(v), old = s.loans.find(x => x.id === id), name = r.name('name', 'loan'), balance = r.money('balance', { need: !id }), rate = r.rate('rate'), min = r.money('min', noMin);
    const set = { name, min, day: +v.day, rate }, at = Date.now();
    if (old && !String(v.balance ?? '').trim()) r.errors.balance = 'Enter the balance, or 0 if it’s paid off.';
    // Marked as moved, it has paid what was due under its old day. With a day outside that check’s time, the next check would ask for
    // the same one again. With only its extra moved, and a day inside that time, nobody would ask for the rest of the minimum.
    const paid = x => paidNow(s, 'loan', id) ? planOf(x).checks[0].loans.find(l => l.id === id) : { min: 0 };
    const then = paid(withLoan(s, id, { day: set.day })).min, now = paid(s);
    if (then !== now.min) r.errors.day = `You marked ${then < now.min ? `the one due ${day(now.dues[0])}` : 'its extra payment'} as moved on your ${day(planOf(s).checks[0].date)} check. Once that check is finished, or you take that mark back, you can change the day.`;
    // A new balance starts the count again from today. A new rate counts from the last payment on, so what came before stays as it was,
    // with the interest that was still unpaid beside it.
    const { byHand, ...stands } = E.balances(s).loans[id] || {}, paidOne = byHand && { byHand };                     // a minimum paid by hand is in the balance either way
    if (!old) Object.assign(set, { balance, asOf: E.iso(today()), at, extra: 0, order: at });
    else if (balance !== standing(s).loans[id]) Object.assign(set, paidOne, E.typedBalance(s, { ...old, ...set, ...paidOne }, balance, at));
    else if (rate !== old.rate || min !== old.min || +v.day !== old.day) Object.assign(set, paidOne, { balance: stands.bal, acc: stands.acc, asOf: E.iso(stands.at), at });
    return r.done({ ['loan:' + (id || newId())]: set }, balance ? missed(s, { ...set, ...paidOne }, old) : '');
  },
  remove: (s, id) => ({ changes: { ['loan:' + id]: null }, say: `${s.loans.find(b => b.id === id).name} removed.` }),
};

/* ---------- trips ---------- */

const usualCosts = ['Flights', 'Hotel', 'Tickets', 'Food'], noAmount = 'Enter an amount, or clear the name.';
const tripOf = (s, id) => s.trips.find(t => t.id === id);
const inFund = (s, id) => Math.max(0, standing(s).trips[id] - E.tripCost(tripOf(s, id), s.today).spent);

forms.trip = {
  title: (s, id) => id ? 'Edit trip' : 'Plan a trip',
  start(s, id) {
    const t = tripOf(s, id), cost = t && E.tripCost(t, s.today), v = { name: t?.name || '', date: t?.date || '', by: t?.by || '', saved: t ? plain(inFund(s, id)) || '0' : '', rows: [] };
    for (const x of cost?.items || usualCosts.map(name => ({ id: newId(), name, planned: null }))) { v.rows.push(x.id); v['n_' + x.id] = x.name; v['p_' + x.id] = plain(x.planned); }
    return v;
  },
  view(s, v, id) {
    const total = k => v.rows.reduce((t, x) => t + (parseMoney(v[k + x]) || 0), 0), cell = (k, x, label) => amount(k + x, v, `aria-label="${label} ${esc(v['n_' + x]) || 'this'}"${v.$errors?.[k + x] ? ' aria-invalid="true"' : ''}`), wrong = x => v.$errors?.['p_' + x] || v.$errors?.['s_' + x];
    return `${text('name', 'Where to?', v, '', `placeholder="Disney World"${id ? '' : ' autofocus'}`)}
    ${pair(date('date', 'You leave on', v), date('by', 'Money needed by', v, 'Only if sooner'))}
    <fieldset class="rows${id ? '' : ' three'}"><legend>What it should cost</legend>
    <div class="heads" aria-hidden="true"><span></span><span>Planned</span>${id ? '' : '<span>Paid so far</span>'}</div>
    ${v.rows.map(x => `<div class="line" data-k="${x}">${input('n_' + x, v, 'aria-label="Cost" maxlength="60"')}${cell('p_', x, 'Planned for')}${id ? '' : cell('s_', x, 'Paid so far for')}${wrong(x) ? `<p class="error">${esc(wrong(x))}</p>` : ''}</div>`).join('')}
    ${quiet('row', 'Add another cost', 'data-list="rows"')}</fieldset>
    ${v.$errors?.rows ? `<p class="error">${esc(v.$errors.rows)}</p>` : `<p class="sum">Planned total <b>${usd(total('p_'))}</b></p>`}
    ${money('saved', 'In the trip fund now', v, 'Set aside for this trip and not spent yet.')}${staying(s, 'trip', id)}`;
  },
  stays: (s, id) => paidNow(s, 'trip', id),
  save(s, v, id) {
    const r = reader(v), old = tripOf(s, id), name = r.name('name', 'trip'), on = r.date('date'), fund = r.money('saved'), items = {}, spends = {};
    if (!old && !r.errors.date && E.dn(on) < today()) r.errors.date = 'That day has passed.';
    if (v.by && !r.errors.date && v.by > on) r.errors.by = 'That’s after you leave.';
    v.rows.forEach((x, order) => {
      const planned = r.money('p_' + x), paid = old ? 0 : r.money('s_' + x), label = String(v['n_' + x] || '').trim().slice(0, 60), had = old?.items?.[x], used = old ? E.spentOn(old, x) > 0 : paid > 0;
      if (planned || used) items[x] = { ...(had || {}), name: label || had?.name || 'Other', planned: planned || (old ? 0 : paid), order, ...(had?.paid && planned > had.planned && planned > E.spentOn(old, x) && { paid: false }) };      // planned for more than before, and more than was spent: not all paid any more
      else if (had) items[x] = null;
      else if (label && (old || !usualCosts.includes(label)) && ![v['p_' + x], v['s_' + x]].some(t => String(t ?? '').trim())) r.errors['p_' + x] = noAmount;      // a name typed, and its amount forgotten
      if (paid) spends[newId()] = { item: x, amount: paid, note: '', date: E.iso(today()) };
    });
    if (!Object.values(items).some(Boolean)) r.errors.rows = 'Put an amount on at least one line. A rough guess is fine.';
    const set = { name, date: on, by: v.by || null, items }, spent = old ? E.tripCost(old, s.today).spent : Object.values(spends).reduce((t, x) => t + x.amount, 0);
    // What is ticked on the check in hand is in the fund they see, but counts by itself once that check is finished.
    const moved = E.openSlots(s, 1)[0].ticks['trip:' + id] || 0;
    if (!old || fund !== inFund(s, id)) Object.assign(set, { saved: fund + spent - moved, fund: fund - moved, savedAt: Date.now() });
    if (!old) set.spends = spends;
    return r.done({ ['trip:' + (id || newId())]: set });
  },
  remove: (s, id) => ({ changes: { ['trip:' + id]: null }, say: `${tripOf(s, id).name} removed.` }),
};

// The cost that is not all paid any more without this payment: it was marked so together with it, or nothing else was paid for it.
const reopens = (t, id) => { const x = t.spends?.[id], i = x && t.items?.[x.item]; return i?.paid && i.planned && (i.paid === id || E.spentOn(t, x.item) === x.amount) ? x.item : null; };

// Log one thing that was paid for. arg: { trip, item?, id? }
forms.spend = {
  title: (s, a) => a.id ? 'Edit spending' : 'Log spending',
  start(s, a) { const x = tripOf(s, a.trip).spends?.[a.id], open = E.tripCost(tripOf(s, a.trip), 0).items; return { amount: plain(x?.amount), item: x?.item || open.find(i => i.id === a.item)?.id || (open.find(i => !i.paid && i.spent < i.planned) || open.find(i => !i.paid) || open[0])?.id || 'new', note: x?.note || '', paid: false }; },
  // The cost line with this spending on it, and how much more or less the whole trip will cost with it. Once they have left, it costs what was spent.
  sums(s, v, a) {
    const t = tripOf(s, a.trip), items = E.tripCost(t, 0).items, cents = parseMoney(v.amount) || 0, had = items.find(i => i.id === v.item), rest = had ? had.spent - (t.spends?.[a.id]?.item === v.item ? t.spends[a.id].amount : 0) : 0;
    const under = !!had && !had.paid && had.planned > rest + cents, all = had?.paid || under && v.paid;
    const off = t.spends?.[a.id]?.item !== v.item && reopens(t, a.id);          // moved to another cost: the one it was for
    const then = { ...t, items: { ...t.items, ...(off && { [off]: { ...t.items[off], paid: false } }), [v.item]: had ? { ...t.items[v.item], paid: all } : { planned: 0 } }, spends: { ...t.spends, [a.id || 'this']: { item: v.item, amount: cents } } };
    return { items, it: had, cents, under, all, off, left: had ? had.planned - rest - cents : 0, more: s.today > E.dn(t.date) ? 0 : E.tripCost(then, 0).expected - E.tripCost(t, 0).expected };
  },
  view(s, v, a) {
    const { items, it, cents, under, all, left, more } = this.sums(s, v, a), costs = more ? `The trip now costs ${usd(Math.abs(more))} ${more > 0 ? 'more' : 'less'}.` : '';
    const plan = !it ? 'Not in the plan.' : left < 0 ? `${usd(-left)} over the ${usd(it.planned)} planned.` : !left ? `Right on the ${usd(it.planned)} planned.` : all ? `${usd(left)} under plan.` : `${usd(left)} of the ${usd(it.planned)} planned is left.`;
    return `${money('amount', 'How much?', v, '', a.id ? '' : 'autofocus')}${select('item', 'For', v, [...items.map(i => [i.id, i.name]), ['new', 'Something else']])}
      ${text('note', v.item === 'new' ? 'What was it?' : 'Note', v, '', v.item === 'new' ? '' : 'placeholder="Optional"')}
      ${under && cents ? check('paid', `That’s everything for ${esc(it.name.toLowerCase())}`, v) : ''}
      ${cents ? `<p class="effect">${plan} ${costs}</p>` : ''}`;
  },
  save(s, v, a) {
    const r = reader(v), cents = r.money('amount', { need: true }), id = a.id || newId(), trip = tripOf(s, a.trip), t = { spends: {}, items: {} }, { it, under, more, off } = this.sums(s, v, a), note = String(v.note || '').trim().slice(0, 60);
    let item = v.item;
    if (!it) { item = newId(); t.items[item] = { name: note.slice(0, 60) || 'Something else', planned: 0, paid: true, order: 50 }; }
    else if (under && v.paid) t.items[item] = { paid: id };                    // together with this payment: taking it back takes this back as well
    if (off) t.items[off] = { paid: false };
    t.spends[id] = { item, amount: cents, note: it ? note : '', date: trip.spends?.[a.id]?.date || E.iso(today()) };
    return r.done({ ['trip:' + a.trip]: t }, `${usd(cents)} logged.${more ? ` ${trip.name} now costs ${usd(Math.abs(more))} ${more > 0 ? 'more' : 'less'}.` : ''}`);
  },
  remove(s, a) { const off = reopens(tripOf(s, a.trip), a.id); return { changes: { ['trip:' + a.trip]: { spends: { [a.id]: null }, ...(off && { items: { [off]: { paid: false } } }) } }, say: 'Spending removed.' }; },
};

// One cost line: the plan, what was spent on it, and whether it is finished. arg: { trip, id }
forms.cost = {
  title: (s, a) => tripOf(s, a.trip).items[a.id]?.name || 'Cost',
  start: (s, a) => { const i = tripOf(s, a.trip).items[a.id]; return { name: i.name, planned: plain(i.planned) || '0', paid: !!i.paid }; },
  view(s, v, a) {
    const spends = Object.entries(tripOf(s, a.trip).spends || {}).filter(([, x]) => x && x.item === a.id).sort(([, x], [, y]) => x.date < y.date ? 1 : -1);
    return `${pair(text('name', 'Name', v), money('planned', 'Planned', v))}${check('paid', 'All paid. Count only what was really spent', v)}
      <div class="log"><h3>Spent so far</h3>${spends.map(([id, x]) => `<button type="button" class="entry" data-k="${id}" data-do="open" data-form="spend" data-arg="${arg({ trip: a.trip, id })}"><span>${esc(x.note) || 'Paid'}<small>${day(E.dn(x.date))}</small></span><b>${usd(x.amount)}</b></button>`).join('') || '<p class="hint">Nothing yet.</p>'}
      ${quiet('open', 'Log spending', `data-form="spend" data-arg="${arg({ trip: a.trip, item: a.id })}"`)}</div>`;
  },
  save(s, v, a) { const r = reader(v), name = r.name('name', 'cost'), planned = r.money('planned'); return r.done({ ['trip:' + a.trip]: { items: { [a.id]: { name, planned, paid: v.paid ? tripOf(s, a.trip).items[a.id].paid || true : false } } } }); },
  remove: (s, a) => ({ changes: { ['trip:' + a.trip]: { items: { [a.id]: null }, spends: Object.fromEntries(Object.entries(tripOf(s, a.trip).spends || {}).filter(([, x]) => x?.item === a.id).map(([id]) => [id, null])) } }, say: 'Cost removed.' }),
};

// The trip really will cost more. arg: { trip, more }
forms.more = {
  title: (s, a) => `Add ${usd(a.more)} to ${tripOf(s, a.trip).name}`,
  open: (s, a) => E.tripCost(tripOf(s, a.trip), 0).items.filter(i => !i.paid),
  start(s, a) { const open = this.open(s, a); return { item: (open.find(i => i.spent < i.planned) || open[0])?.id || 'new', name: '' }; },
  view(s, v, a) { return `${choice('item', 'Which cost went up?', v, [...this.open(s, a).map(i => [i.id, esc(i.name)]), ['new', 'Something else']], true)}${v.item === 'new' ? text('name', 'What is it?', v, '', 'placeholder="Souvenirs"') : ''}`; },
  go: 'Add it',
  save(s, v, a) {
    const t = tripOf(s, a.trip), id = v.item === 'new' ? newId() : v.item, name = v.item === 'new' ? String(v.name || '').trim().slice(0, 60) || 'Extra' : undefined, item = E.costMore(t, a.more, id, name).items[id];
    return { changes: { ['trip:' + a.trip]: { items: { [id]: { name: item.name, planned: item.planned, order: item.order ?? 60 } } } }, say: `${usd(a.more)} added to ${t.name}.` };
  },
};

/* ---------- starting with your own numbers ---------- */

const usualBills = ['Rent', 'Electric', 'Internet', 'Phone', 'Car insurance'];
forms.fresh = {
  title: () => 'Your numbers',
  start() {
    const v = { day1: 15, amount1: '', day2: 31, amount2: '', weekend: true, begin: '', minSpend: '', bills: [], loans: [newId()] };
    for (const name of usualBills) { const x = newId(); v.bills.push(x); v['n_' + x] = name; v['a_' + x] = ''; v['d_' + x] = 1; }
    for (const x of v.loans) v['ld_' + x] = 1;
    return v;
  },
  // Only ask which check this is about when one has just landed.
  near(v) { if (+v.day1 === +v.day2) return []; const a = E.slotsNear(draftPay(v), today(), 1, 2); return a[0].date >= today() - 3 && a[0].date <= today() ? a.slice(0, 2) : a.filter(c => c.date > today()).slice(0, 1); },
  begin(v, near) { const off = c => v.begin ? Math.abs(E.dn(c.id) - E.dn(v.begin)) : 0; return near.reduce((a, b) => off(b) < off(a) ? b : a); },       // the one chosen, also after its payday was moved a little
  view(s, v) {
    const near = this.near(v), bad = id => v.$errors?.[id] ? ` aria-invalid="true" aria-describedby="${id}-error"` : '', oops = id => v.$errors?.[id] ? `<p class="error" id="${id}-error">${esc(v.$errors[id])}</p>` : '';
    return `<h3>Your pay</h3>${payFields(v, true)}
      ${near.length > 1 ? choice('begin', 'Which check are we splitting?', { begin: this.begin(v, near).id }, near.map(c => [c.id, c.date <= today() ? `${day(c.date)}, just landed` : day(c.date)])) : ''}
      <h3>Everyday money</h3>${money('minSpend', 'Groceries, gas and other everyday things, from one check to the next', v, 'A guess is fine. The plan leaves you at least this much whenever it can.')}
      <h3>Bills</h3><p class="note">Skip any you don’t have. These come every month; add yearly ones under Pay &amp; bills afterwards. Loan payments go below.</p><div class="rows three due">
      <div class="heads" aria-hidden="true"><span>Bill</span><span>A month</span><span>Due</span></div>
      ${v.bills.map(x => { const n = esc(v['n_' + x]) || 'this bill'; return `<div class="line" data-k="${x}">${input('n_' + x, v, 'aria-label="Bill" maxlength="60" placeholder="Name"')}${amount('a_' + x, v, `aria-label="Amount for ${n}"${bad('a_' + x)}`)}${pick('d_' + x, v, dueDays, `aria-label="Day ${n} is due"`)}${oops('a_' + x)}</div>`; }).join('')}
      ${quiet('row', 'Add another bill', 'data-list="bills"')}</div>
      <h3>Loans and cards you owe on</h3><p class="note">Leave this empty if you have none.</p>
      ${v.loans.map(x => `<div class="loan" data-k="${x}">${text('ln_' + x, 'Name', v, '', 'placeholder="Credit card"')}${pair(money('lb_' + x, 'Balance', v), percent('lr_' + x, 'Interest a year', v))}${pair(money('lm_' + x, 'Minimum a month', v), select('ld_' + x, 'Due on the', v, dueDays))}</div>`).join('')}
      ${quiet('row', 'Add another loan', 'data-list="loans"')}
      <p class="note">Trips can wait. Add one from the Trips tab whenever you like.</p>
      ${Object.values(v.$errors || {}).some(Boolean) ? '<p class="error" role="alert">Some boxes above still need a number.</p>' : ''}`;
  },
  go: 'See my split',
  other: s => s?.settings.example ? ['adopt', 'Keep the example and edit it instead'] : null,
  // The example kept as one’s own plan. What was finished or marked as moved in it was only tried out, unless a check was finished on its
  // payday or later: then everything stays. Otherwise the checks it came with go, all others are open again, and the plan starts at the one in
  // hand. Loans and trip money are what they were before anything was tried, and what is already there for bills is asked.
  adopt(s) {
    const done = E.records(s), at = Date.now(), came = done.slice(0, 2).map(r => r.id);
    if (done.slice(2).some(r => !r.ask && E.dayOf(r.at) >= E.dn(r.date))) return { settings: { example: null } };
    const open = Object.fromEntries(Object.entries(s.checks).filter(([id]) => !came.includes(id) && E.onSchedule(s, id)).map(([id, { done, ticks, till, own, ...c }]) => [id, c]));
    const was = { ...s, checks: { ...Object.fromEntries(came.map(id => [id, s.checks[id]])), ...open } }, shown = standing(was);
    const ahead = E.openSlots(was, 60), older = ahead.filter(c => c.date <= today()).slice(0, -1), start = ahead.filter(c => !older.includes(c)).map(c => c.id).sort()[0], bare = { ...s, settings: { ...s.settings, start }, checks: open };
    const changed = c => c && (c.amount != null || c.date != null || Object.keys(c.set || {}).length);                       // an amount or a day of its own stays
    return {
      settings: { example: null, start },
      ...Object.fromEntries(s.loans.map(l => ['loan:' + l.id, E.typedBalance(bare, l, shown.loans[l.id], at)])),
      ...Object.fromEntries(s.trips.map(t => ['trip:' + t.id, { saved: shown.trips[t.id], savedAt: at }])),
      ...Object.fromEntries(Object.keys(s.checks).map(id => ['check:' + id, changed(open[id]) ? { done: null, ticks: null, till: null, own: null } : null])),
    };
  },
  save(s, v) {
    const r = reader(String(v.amount2).trim() ? v : { ...v, amount2: v.amount1 }), pay = readPay(r, v), minSpend = r.money('minSpend', { need: true }), near = this.near(v), bills = [], loans = [];
    if (!String(v.amount2).trim()) delete r.errors.amount2;         // left blank: the same as the first
    for (const x of v.bills) { const name = String(v['n_' + x] || '').trim().slice(0, 60), cents = r.money('a_' + x, { blank: name && !usualBills.includes(name) && noAmount }); if (cents) bills.push({ id: x, name: name || 'Bill', amount: cents, day: +v['d_' + x], every: 1, month: 1 }); }
    v.loans.forEach((x, order) => {
      if (![v['ln_' + x], v['lb_' + x], v['lr_' + x], v['lm_' + x]].some(t => String(t ?? '').trim())) return;
      loans.push({ id: x, name: String(v['ln_' + x] || '').trim().slice(0, 60) || 'Loan', balance: r.money('lb_' + x, { need: true }), rate: r.rate('lr_' + x), min: r.money('lm_' + x, noMin), day: +v['ld_' + x], asOf: E.iso(today()), at: Date.now(), extra: 0, order });
    });
    if (Object.keys(r.errors).length) return { errors: r.errors };
    const settings = { pay, weekend: !!v.weekend, start: this.begin(v, near).id, minSpend, save: 0, invest: 0, held: 0, heldAt: 0 }, g = E.suggest({ today: today(), settings, bills, loans, trips: [], checks: {} });
    const bare = ({ id, ...x }) => x;
    return { fresh: { ...Object.fromEntries(bills.map(b => ['bill:' + b.id, bare(b)])), ...Object.fromEntries(loans.map(l => ['loan:' + l.id, { ...bare(l), extra: g.extra[l.id] || 0 }])), settings: { ...settings, save: g.save, invest: g.invest, isNew: true } }, say: 'Here’s your split.' };
  },
};
