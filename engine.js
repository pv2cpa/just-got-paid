// The money rules behind "Just got paid". Pure functions: no page, no saving, no clock.
// Money is integer cents. Dates inside the engine are day numbers (days since 1970-01-01);
// dates in saved data are local calendar strings, "YYYY-MM-DD". A state is never changed in place.

const DAY = 864e5;
const LOOK = 26;                                      // checks to look ahead when evening out bills: a year and a little more, so a yearly bill is always in sight
const FAR = 1440;                                     // checks to follow a loan before calling it "never": 60 years
const CRUMB = 500;                                    // a line cut to less than this is not worth moving
const DEAR = 8;                                       // a loan at this yearly rate or more comes before investing in a starting split
const GIVES = ['invest', 'extra', 'save', 'trips'];   // what gives first when a check is tight

const up = c => Math.ceil(c / 100) * 100;             // round up to a whole dollar
const sum = (list, f = x => x) => list.reduce((t, x) => t + f(x), 0);

/* ---------- dates ---------- */

export const dn = s => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
export const ymd = n => { const t = new Date(n * DAY); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };
export const iso = n => { const [y, m, d] = ymd(n); return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const on = (y, m, day) => Math.round(Date.UTC(y, m - 1, Math.min(day, lastDay(y, m))) / DAY);
export const dayOf = ms => { const t = new Date(ms); return dn(`${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`); };       // the date it was on this phone at that moment

// Weekends and US bank holidays, when paychecks do not land.
export function bankClosed(n) {
  const [, m, d] = ymd(n), w = new Date(n * DAY).getUTCDay(), week = Math.ceil(d / 7);
  if (w === 0 || w === 6) return true;
  if (w === 1 && ((m === 1 || m === 2) && week === 3 || m === 5 && d > 24 || m === 9 && week === 1 || m === 10 && week === 2)) return true;
  if (w === 4 && m === 11 && week === 4) return true;
  return [[1, 1], [6, 19], [7, 4], [11, 11], [12, 25]].some(([a, b]) => m === a && (d === b || w === 1 && d === b + 1));   // a Sunday one moves to Monday
}

/* ---------- paychecks ---------- */

// A check is known by its month and payday as scheduled ("2027-02-31" is February's last-day check), so moving its
// date or amount never changes which check it is, and changing the paydays never gives a new check an old one's name.
// One that was being split when the paydays changed has `own`: the date and amount it had under the old ones.
export function slotAt(state, id) {
  const [y, m, day] = id.split('-').map(Number), mine = state.checks[id] || {}, own = mine.own;
  let usualDate = own ? dn(own.date) : on(y, m, day);
  if (!own && state.settings.weekend) while (bankClosed(usualDate)) usualDate--;
  const usual = own ? own.amount : state.settings.pay.find(p => p.day === day).amount;
  return {
    id, usualDate, usual,
    date: mine.date ? dn(mine.date) : usualDate,
    amount: mine.amount ?? usual,
    edited: mine.date != null || mine.amount != null,
    set: mine.set || {}, ticks: mine.ticks || {}, done: mine.done || null,
    till: mine.till && Object.keys(mine.ticks || {}).length ? dn(mine.till) : 0,      // where its bills stopped when a line was ticked: what was paid then stays paid, wherever the next check lands
  };
}

// Every check from one on, in scheduled order.
function* idsFrom(state, id) {
  const days = state.settings.pay.map(p => p.day).sort((a, b) => a - b), two = n => String(n).padStart(2, '0');
  for (let [y, m] = id.split('-').map(Number); ; m === 12 ? (m = 1, y++) : m++) for (const day of days) if (`${y}-${two(m)}-${two(day)}` >= id) yield `${y}-${two(m)}-${two(day)}`;
}
const inOrder = (a, b) => a.date - b.date || (a.id < b.id ? -1 : 1);

// Whether a check is one of the plan's paydays as they are now.
export const onSchedule = (state, id) => id >= state.settings.start && state.settings.pay.some(p => p.day === Number(id.slice(8)));

// The next n unfinished checks from the plan's start, in the order they land, with any from before the paydays changed.
export function openSlots(state, n) {
  const own = Object.keys(state.checks).filter(id => state.checks[id].own), out = own.map(id => slotAt(state, id)).filter(s => !s.done);
  for (const id of idsFrom(state, state.settings.start)) {
    if (own.includes(id)) continue;
    const s = slotAt(state, id);
    if (!s.done && out.push(s) === n + 4) break;
  }
  return out.sort(inOrder).slice(0, n);
}

// The same, kept for as long as the state is, for the long looks ahead.
const lists = new WeakMap();
function slot(state, i) {
  let a = lists.get(state);
  if (!a || i >= a.length) lists.set(state, a = openSlots(state, Math.max(60, i * 2)));
  return a[i];
}

// Checks around a date, whatever has been finished or moved, to choose where a plan starts.
export function slotsNear(state, today, back = 1, ahead = 3) {
  const all = [], plain = { ...state, checks: {} };
  for (const id of idsFrom(plain, iso(today - 100))) { all.push(slotAt(plain, id)); if (all.length === 16) break; }
  all.sort(inOrder);
  const i = all.findIndex(s => s.date > today);
  return all.slice(Math.max(0, i - back), i + ahead);
}

// Finished checks, oldest first.
export const records = state => Object.entries(state.checks).filter(([, c]) => c.done).map(([id, c]) => ({ id, ...c.done })).sort((a, b) => a.at - b.at);

// Where the bills of the first unfinished check start: right after the finished ones, or at the plan's first payday even if that check was moved.
const firstDay = (state, until) => until ?? Math.min(slotAt(state, idsFrom(state, state.settings.start).next().value).usualDate, slot(state, 0).usualDate, slot(state, 0).date);

// Where the bills of each check from the next one on start. What was ticked on the next one covered what was due up to `till`: when the check after it
// lands later, a minimum of a loan paid by then that falls due in between is still left to that check.
function starts(state, until) {
  const at = i => slot(state, i), start = firstDay(state, until), { till, ticks } = at(0), gap = till && state.loans.some(l => ticks['loan:' + l.id] != null && dueDates(l, till, at(1).date).length);
  return i => i === 0 ? start : i === 1 && gap ? Math.max(start, till) : Math.max(at(i).date, start, till);
}

/* ---------- due dates ---------- */

// Every date from (inclusive) to (exclusive) on which something is due.
export function dueDates(item, from, to) {
  const out = [], every = item.every || 1;
  if (to <= from) return out;
  let [y, m] = ymd(from);
  for (;;) {
    const first = on(y, m, 1);
    if (first >= to) return out;
    const d = on(y, m, item.day);
    if (d >= from && d < to && (every === 1 || (m - (item.month || 1) + 24) % every === 0)) out.push(d);
    if (++m > 12) { m = 1; y++; }
  }
}

/* ---------- loans ---------- */

const accrue = (loan, s, date) => date <= s.at ? s : { bal: s.bal, acc: s.acc + s.bal * loan.rate / 36500 * (date - s.at), at: date };
const owed = s => s.bal + Math.round(s.acc);
function payDown(s, amount) {
  const interest = Math.min(Math.round(s.acc), amount), bal = s.bal - (amount - interest);
  return { bal, acc: bal <= 0 ? 0 : s.acc - interest, at: s.at, interest };
}

// One check's payment to one loan. A balance the person typed already includes a minimum that was due by that day.
// (`extra` is below zero when less than the minimum was paid.)
function pay(loan, s, date, { min, dues, extra }) {
  const t = accrue(loan, s, date), typed = dn(loan.asOf), late = dues.filter(d => d > typed).length;
  return payDown(t, Math.max(0, Math.min(Math.round(min * late / (dues.length || 1)) + extra, owed(t))));
}

/* ---------- trips ---------- */

export const spentOn = (trip, itemId) => sum(Object.values(trip.spends || {}).filter(x => x && x.item === itemId), x => x.amount);

// The cost lines of a trip. Once they have left, only what was really spent counts.
export function tripCost(trip, today) {
  const over = today > dn(trip.date);
  const items = Object.entries(trip.items || {}).filter(([, x]) => x).map(([id, x]) => {
    const spent = spentOn(trip, id);
    return { id, ...x, spent, expected: x.paid || over ? spent : Math.max(x.planned, spent) };
  }).sort((a, b) => (a.order || 0) - (b.order || 0));
  return { items, over, planned: sum(items, x => x.planned), spent: sum(items, x => x.spent), expected: sum(items, x => x.expected) };
}

// The last day a check can still help: when the money is needed, or the day they leave once that has passed.
export const deadline = (trip, date) => trip.by && dn(trip.by) >= date ? Math.min(dn(trip.by), dn(trip.date)) : dn(trip.date);

/* ---------- where everything stands today ---------- */

// The latest number the person typed, plus every finished check recorded after they typed it. What they type is what they see:
// a payment that was already written down by then is in it.
// `opening` is a finished check about to be opened again: what fell due in its time will be asked from it, whatever came after it.
export function balances(state, opening) {
  const s = state.settings, recs = records(state), after = t => recs.filter(r => r.at > (t || 0)), last = recs.at(-1);
  const loans = {}, trips = {}, first = recs.length ? begun(recs) : firstDay(state);
  for (const l of state.loans) {
    let b = { bal: l.balance, acc: l.acc || 0, at: dn(l.asOf) };
    // Due before the first check, or in the time of a check that was finished before this loan came: paid from money that was already there.
    const late = unasked(state, l, opening).filter(d => d > b.at && d <= state.today);
    let { byHand } = l;                                                 // the last one that came off this way: it stays paid when the loan is changed after it
    for (const d of l.min ? [...dueDates(l, Math.max(b.at + 1, dayOf(l.at || 0)), Math.min(first, state.today + 1)), ...late] : []) { if (owed(accrue(l, b, d))) byHand = iso(d); b = pay(l, b, d, { min: l.min, dues: [d], extra: 0 }); }
    for (const r of after(l.at)) for (const p of r.loans || []) if (p.id === l.id) b = pay(l, b, dn(r.date), { min: p.min, dues: p.dues.map(dn), extra: p.extra });
    loans[l.id] = { bal: b.bal, acc: b.acc, at: b.at, ...(byHand && { byHand }) };
  }
  for (const t of state.trips) trips[t.id] = (t.saved || 0) + sum(after(t.savedAt).flatMap(r => r.trips || []).filter(p => p.id === t.id), p => p.amount);
  const typed = (s.heldAt || 0) > (last?.at || 0);
  return {
    loans, trips, last: last || null,
    held: typed || !last ? s.held || 0 : last.held,     // kept back for bills; below zero means still owed from a check that came up short
    known: typed || !!last && !last.ask,                // false when nobody has said yet how much is there
    until: last ? dn(last.until) : null,                // bills due before this day belong to finished checks
  };
}

// Whether a bill or a loan minimum due on a day is one the finished checks have not paid yet. When it is moved to a later day after that, the
// same one is not due again: the next one is at least half its usual time after the last, and in another month.
export const paidUpTo = state => paidBy(records(state));
function paidBy(recs) {
  const last = {};
  for (const r of recs) for (const [id, due, every] of [...(r.bills || []).map(b => ['bill:' + b.id, b.due, b.every]), ...(r.loans || []).filter(l => l.min).flatMap(l => l.dues.map(d => ['loan:' + l.id, d]))]) if (!(last[id]?.at >= dn(due))) last[id] = { at: dn(due), every: every || 1 };
  return (kind, x) => { const r = last[kind + ':' + x.id], p = x.byHand && !(r?.at >= dn(x.byHand)) ? { at: dn(x.byHand), every: 1 } : r; return due => !p || due - p.at >= 16 * Math.min(x.every || 1, p.every) && iso(due).slice(0, 7) !== iso(p.at).slice(0, 7); };
}

// The day the time of the finished checks begins.
const begun = recs => Math.min(dn(recs[0].date), dn((recs[0].own || recs[0]).date));

// Minimums in that time that no check is ever asked for: the loan was added, or changed so that they are due, while the last finished check was
// still the one that pays. `opening` is left out.
export function unasked(state, loan, opening) {
  const recs = records(state), then = recs.filter(r => r.at < loan.at && r.id !== opening), last = then.at(-1);
  return last ? dueDates(loan, Math.max(dayOf(loan.at), begun(recs)), dn(last.until)).filter(paidBy(then)('loan', loan)) : [];
}

/* ---------- the plan ---------- */

// Lay out the next n checks. For each: amount + kept + short = bills + loans + trips + save + invest + keep + spend, exactly.
// With untilLoansEnd it goes on until every loan is gone, or the one with that id, to say when that is and what interest it takes.
export function plan(state, n = 6, { untilLoansEnd = false } = {}) {
  const S = state.settings, everyday = S.minSpend || 0, now = balances(state), out = [], ends = {}, interest = {}, bills = [], due = [], dues = {}, at = i => slot(state, i), open = paidUpTo(state);
  const from = starts(state, now.until);
  const billsIn = i => bills[i] ||= state.bills.flatMap(b => dueDates(b, from(i), from(i + 1)).filter(open('bill', b)).map(due => ({ id: b.id, name: b.name, due, usual: b.amount, amount: at(i).set['bill:' + b.id] ?? b.amount, every: b.every || 1 })))
    .sort((a, b) => a.due - b.due || a.name.localeCompare(b.name));
  const billsDue = i => due[i] ??= sum(billsIn(i), b => b.amount), duesIn = (l, i) => (dues[l.id] ||= [])[i] ||= dueDates(l, from(i), from(i + 1)).filter(open('loan', l));
  const minimum = (l, s, i) => { const dues = duesIn(l, i), most = owed(accrue(l, s, at(i).date)); return { dues, most, min: Math.min(l.min * dues.length, most) }; };

  const loans = state.loans.map(l => ({ l, s: now.loans[l.id], was: Infinity, had: Infinity })), aside = { ...now.trips };
  const base = (sum(S.pay, p => p.amount) - sum(state.bills, b => b.amount / (b.every || 1))) / 2;       // what a check has left after bills, on average
  let held = now.held, typical = 0, evenKept = 0, going = 0;

  for (let i = 0; i < (untilLoansEnd ? FAR : n); i++) {
    if (i >= n) {
      const left = loans.filter(x => x.s.bal > 0);
      if (!left.some(x => untilLoansEnd === true || x.l.id === untilLoansEnd)) break;                    // all gone
      if (i % 48 === 0) {                                                                                 // or never going to be: for two years none of them shrank or ended, which could make room for the others
        if (left.length === going && left.every(x => owed(x.s) >= x.was && x.s.bal >= x.had)) break;
        going = left.length;
        for (const x of left) { x.was = owed(x.s); x.had = x.s.bal; }
      }
    }
    const c = at(i), owing = loans.filter(x => x.s.bal > 0 || c.ticks['loan:' + x.l.id] != null);        // a payment already made stays, even if the loan is gone now

    // 1. What has to be paid out of each of the checks ahead: bills, and every loan's minimum until it is gone. And what a normal check
    //    has free: the average pay less the average bills and the minimums of the loans still owed after it.
    const must = Array.from({ length: LOOK }, (_, k) => billsDue(i + k)), normal = must.map(() => base);
    for (const { l, s } of owing) {
      let t = s;
      for (let k = 0; k < LOOK && t.bal > 0; k++) { const d = minimum(l, t, i + k); must[k] += d.min; t = pay(l, t, at(i + k).date, { ...d, extra: 0 }); if (t.bal > 0) normal[k] -= l.min / 2; }
    }

    // 2. How much to keep back for later checks: enough that none comes up short, spread evenly. What is more than that, like a bonus
    //    or money already there, is not parked: then only what lets every later check have a normal amount free is kept.
    const lands = k => Math.min(at(i + k).amount, at(i + k).usual), room = held + c.amount - must[0], usual = Math.floor(normal[0]);
    let running = room, even = room, need = 0, most = 0, tight = 1;
    for (let k = 1; k < LOOK; k++) {
      running += lands(k) - must[k];
      if (Math.floor(running / (k + 1)) < even) { even = Math.floor(running / (k + 1)); tight = k; }
    }
    const soon = Math.min(even, normal.at(-1)), fair = (k, least = 0) => Math.max(0, Math.floor(Math.max(normal[k], least)));       // soon: an even share now may already count on a loan that ends
    for (let k = 1; k < LOOK; k++) { need += must[k] + fair(k, soon) - lands(k); most = Math.max(most, need); }
    // When a later bill cannot be covered whatever is kept, leave enough to live on and let the plan show the shortfall.
    let free = room < 0 ? room : even < 0 ? Math.max(room - most, Math.min(room, everyday)) : usual > 0 ? Math.max(room - most, even) : even;
    let keep = room < 0 ? 0 : room - free;
    const round = up(keep) - keep;
    if (round <= free) { free -= round; keep += round; }
    if (i === 0) {
      typical = usual;
      let have = 0;
      must.forEach((m, k) => { have += m + fair(k) - lands(k); evenKept = Math.max(evenKept, have); });
      evenKept = Math.min(must[0], up(evenKept));
    }

    // 3. What each goal asks for. `moved`: already ticked, so it is what it is. `set`: chosen for this check only.
    const asks = [], ask = (group, key, usually, most, order, more) => {
      const moved = c.ticks[key] != null, set = c.set[key] != null, amount = moved ? c.ticks[key] : Math.max(0, Math.min(set ? c.set[key] : usually, most));
      asks.push({ group, key, ask: amount, amount, moved, fixed: moved || set, order, ...more });
    };
    for (const t of state.trips) {
      // A check from before they left asks what it asked then, whenever it is finished, unless what is in the fund was typed more than a day after that.
      const need = Math.max(0, tripCost(t, dayOf(t.savedAt || 0) > dn(t.date) + 1 ? state.today : Math.min(state.today, c.date)).expected - aside[t.id]), by = deadline(t, c.date);
      let checks = 0;
      while (at(i + checks).date <= by) checks++;
      if (need > 0 || c.ticks['trip:' + t.id]) ask('trips', 'trip:' + t.id, up(need / Math.max(1, checks)), need, -dn(t.date), { id: t.id, name: t.name, need, checks });
    }
    ask('save', 'save', S.save || 0, Infinity, 0);
    ask('invest', 'invest', S.invest || 0, Infinity, 0);
    const mins = owing.map(({ l, s }) => ({ l, ...minimum(l, s, i) }));
    for (const d of mins) {
      const moved = c.ticks['loan:' + d.l.id];
      if (moved != null) asks.push({ group: 'extra', key: 'extra:' + d.l.id, ask: moved - d.min, amount: moved - d.min, moved: true, fixed: true });
      else ask('extra', 'extra:' + d.l.id, d.l.extra || 0, d.most - d.min, d.l.rate);
    }

    // 4. If that would leave too little to live on, some of them give. What was chosen for this check gives only when there is nothing left at all.
    const trim = (least, may) => {
      let gap = least - (free - sum(asks, a => a.amount));
      for (const group of GIVES) for (const a of asks.filter(x => x.group === group && may(x)).sort((x, y) => x.order - y.order)) {
        if (gap <= 0) return;
        let cut = Math.min(a.amount, up(gap));
        if (a.amount - cut < CRUMB) cut = a.amount;
        a.amount -= cut; gap -= cut;
      }
    };
    trim(everyday, a => !a.fixed);
    trim(0, a => !a.moved);
    const got = Object.fromEntries(asks.map(a => [a.key, a])), rest = free - sum(asks, a => a.amount);

    // 5. Which bill the money kept back is for: the first later check that needs a real part of it, or else the one that set the amount.
    //    One that does not come every month is saved up for over several checks, so it is named as well.
    let keepFor = null;
    if (keep > 0) {
      const needs = (m, k) => k > 0 && m + Math.max(0, even) - lands(k) >= Math.min(keep / 4, 10000), k = must.findIndex(needs), j = i + (k > 0 ? k : tight), big = list => list.reduce((a, x) => x.amount > (a?.amount || 0) ? x : a, null);
      const odd = billsIn(j).filter(x => x.every > 1), alone = k > 1 && odd.length > 0 && !needs(must[k] - sum(odd, x => x.amount), k);       // further off, and able to pay its monthly bills by itself: then it is only for the other ones
      const main = big(alone ? odd : [...billsIn(j), ...owing.flatMap(({ l }) => duesIn(l, j).map(due => ({ name: l.name, due, amount: l.min })))]);
      const rare = big(must.slice(1, Math.max(tight, k) + 1).flatMap((_, k) => billsIn(i + k + 1)).filter(x => x.every > 1 && x.amount * 5 >= keep));
      const same = main && rare && rare.due === main.due && rare.name === main.name, also = !same ? rare : alone ? null : big(billsIn(j).filter(x => x.every === 1 && x.amount * 5 >= keep));       // the big one is named already: the largest monthly bill beside it
      // When that check is smaller just this once by more than its largest bill, no bill of its own is why.
      if (main && at(j).usual - at(j).amount <= main.amount) keepFor = { name: main.name, due: main.due, amount: main.amount, ...(also && { also: { name: also.name, due: also.due, amount: also.amount } }) };
    }

    const row = {
      id: c.id, date: c.date, from: from(i), until: from(i + 1), amount: c.amount, usual: c.usual, usualDate: c.usualDate, edited: c.edited, ticks: c.ticks, set: c.set,
      kept: held, bills: billsIn(i), billsTotal: billsDue(i),
      loans: mins.map(d => { const x = got['extra:' + d.l.id]; return { id: d.l.id, name: d.l.name, dues: d.dues, min: d.min, extra: x.amount, ask: x.ask, fixed: x.fixed }; }),
      trips: asks.filter(a => a.group === 'trips').map(({ id, name, amount, ask, need, checks, fixed }) => ({ id, name, amount, ask, need, checks, fixed })),
      save: got.save.amount, saveAsk: got.save.ask, invest: got.invest.amount, investAsk: got.invest.ask,
      keep, keepFor, spend: Math.max(0, rest), short: Math.max(0, -rest), free, spare: Math.max(0, free - fair(0)),
    };
    out.push(row);

    // 6. Carry it forward. What a check could not cover is still owed from the next one.
    held = keep - row.short;
    for (const x of owing) {
      x.s = pay(x.l, x.s, c.date, row.loans.find(y => y.id === x.l.id));
      interest[x.l.id] = (interest[x.l.id] || 0) + x.s.interest;
      if (x.s.bal <= 0) ends[x.l.id] ??= c.date;
    }
    for (const t of row.trips) aside[t.id] += t.amount;
    row.after = { held, trips: { ...aside }, loans: Object.fromEntries(loans.map(x => [x.l.id, x.s.bal])) };
  }
  return { checks: out, ends, interest, now, typical, evenKept };
}

// Where loans and trips stand right now: with what is already ticked on the check in hand, as the lender and the trip fund show it.
export function standing(state, { now, checks: [c] }) {
  return {
    loans: Object.fromEntries(state.loans.map(l => [l.id, c.ticks['loan:' + l.id] != null ? c.after.loans[l.id] : now.loans[l.id].bal])),
    trips: Object.fromEntries(state.trips.map(t => [t.id, now.trips[t.id] + (c.ticks['trip:' + t.id] || 0)])),
  };
}

// What to write down when someone types a loan's balance. A payment already ticked on the check in hand is in the number they see, so it
// is added back: the balance then reads as typed now, and still does once that check is finished. It counts as of today, or of `latest`.
export function typedBalance(state, loan, shown, at, latest = Infinity) {
  const c = slot(state, 0), ticked = c.ticks['loan:' + loan.id] || 0, asOf = iso(Math.min(ticked ? Math.max(state.today, c.date) : state.today, latest)), as = balance => ({ balance, acc: 0, asOf, at });
  const leaves = x => plan({ ...state, trips: [], loans: [{ ...loan, ...as(x) }] }, 1).checks[0].after.loans[loan.id];
  let low = shown, high = shown + ticked;
  while (low < high) { const mid = Math.ceil((low + high) / 2); if (leaves(mid) > shown) high = mid - 1; else low = mid; }
  return as(low);
}

// What is written down when a check is finished. Balances are worked out from these, so undoing is just removing one.
// With `all` false, only the lines ticked as moved count, and nobody knows what was kept back.
// `own` is its usual date and amount, for when it is opened again after the paydays changed.
export function recordOf(c, at, all = true) {
  const did = (key, amount) => all || key in c.ticks ? amount : 0;
  return {
    at, date: iso(c.date), until: iso(c.until), amount: c.amount, own: { date: iso(c.usualDate), amount: c.usual }, kept: c.kept, held: all ? c.keep - c.short : 0, ask: !all,
    keep: all ? c.keep : 0, keepFor: c.keepFor && { name: c.keepFor.name, due: iso(c.keepFor.due), ...(c.keepFor.also && { also: { name: c.keepFor.also.name, due: iso(c.keepFor.also.due) } }) }, spend: all ? c.spend : 0, short: all ? c.short : 0,
    bills: c.bills.map(b => ({ id: b.id, name: b.name, due: iso(b.due), amount: b.amount, ...(b.every > 1 && { every: b.every }) })),
    loans: c.loans.map(l => ({ id: l.id, name: l.name, dues: l.dues.map(iso), min: l.min, extra: did('loan:' + l.id, l.extra) })).filter(l => l.min + l.extra > 0),
    trips: c.trips.map(t => ({ id: t.id, name: t.name, amount: did('trip:' + t.id, t.amount) })).filter(t => t.amount > 0),
    save: did('save', c.save), invest: did('invest', c.invest),
  };
}

// What to write when the last finished check is opened again: { "check:x": fields, … }. A number typed since then had that check's payments
// in it, so they are taken out of it once more, and what was typed as kept from it gives way to what it started with itself. Finishing it
// again then leads back to the numbers as they were typed: those loans and trips ask the same of it as before. It keeps the date and the
// amount it had, also when the pay or the paydays changed since.
export function reopened(state, id, at) {
  const { done, ...mine } = state.checks[id], own = onSchedule(state, id) ? null : mine.own || done.own || { date: done.date, amount: done.amount }, now = balances(state, id), paid = done.loans || [], was = records(state).at(-2);
  const is = slotAt({ ...state, checks: { ...state.checks, [id]: { ...mine, ...(own && { own }) } } }, id), had = { ...(own && { own }), ...(is.amount !== done.amount && { amount: done.amount }), ...(iso(is.date) !== done.date && { date: done.date }) };
  const set = {}, out = { ['check:' + id]: { done: null, ...had, set } };
  const open = ticks => ({ ...state, checks: { ...state.checks, [id]: { ...mine, ...had, ticks: { ...mine.ticks, ...Object.fromEntries(paid.map(l => ['loan:' + l.id, l.min + l.extra])), ...ticks } } } }), asks = plan(open(), 1).checks[0].loans;
  for (const l of state.loans) {
    const x = l.at > done.at && paid.find(x => x.id === l.id), b = now.loans[l.id];
    if (!x) continue;
    // As of the day it was typed, but from before its minimum was due, which has not been paid after all. With interest still unpaid after
    // that check, all of the payment went to interest and the balance was not touched by it.
    // Moved since to a day in that check's time, it can also ask for a minimum now that it had not paid. The number has that one in it if it was typed after its day.
    const { dues } = asks.find(y => y.id === l.id), all = x.extra + (x.min || l.min * dues.filter(d => d <= dn(l.asOf)).length), day = Math.min(Math.max(dn(l.asOf), dn(done.date)), ...[...x.dues.map(dn), ...dues].map(d => d - 1));
    out['loan:' + l.id] = Math.round(b.acc) > 0 ? { balance: b.bal, acc: b.acc + all, asOf: iso(day), at } : typedBalance(open({ ['loan:' + l.id]: all }), l, b.bal, at, day);
    set['extra:' + l.id] = Math.max(0, x.extra);
  }
  for (const t of state.trips) {
    const x = t.savedAt > done.at && (done.trips || []).find(x => x.id === t.id), key = 'trip:' + t.id, cost = tripCost(t, state.today);
    if (!x || mine.ticks?.[key] == null && (t.fund ?? now.trips[t.id] - cost.spent) < x.amount) continue;      // less than that in the fund when it was typed: it cannot have been in there
    out[key] = { saved: t.saved - x.amount, ...(t.fund != null && { fund: t.fund - x.amount }) };
    set[key] = x.amount;
    if (now.trips[t.id] > cost.expected) (out['check:' + id].ticks ||= {})[key] = x.amount;                    // more than it needs: it would not ask for that again, so the line stays marked as moved
  }
  if (state.settings.heldAt > done.at) out.settings = was && !was.ask && was.held === done.kept ? { held: 0, heldAt: 0 } : { held: done.kept, heldAt: done.at };
  return out;
}

/* ---------- comparing plans ---------- */

// The lines of a check that a change can move, spending first.
export const linesOf = (state, c) => [
  { key: 'spend', name: 'Left to spend', amount: c.spend - c.short },
  ...state.trips.map(t => ({ key: 'trip:' + t.id, name: t.name, amount: c.trips.find(x => x.id === t.id)?.amount || 0 })),
  { key: 'save', name: 'Savings', amount: c.save }, { key: 'invest', name: 'Investing', amount: c.invest },
  ...state.loans.map(l => { const x = c.loans.find(y => y.id === l.id); return { key: 'loan:' + l.id, name: l.name, amount: x ? x.min + x.extra : 0 }; }),
];

// Which lines differ between two versions of the same check: [{ key, name, from, to }].
export const lineDiff = (state, a, b) => { const B = linesOf(state, b); return linesOf(state, a).map((x, i) => ({ key: x.key, name: x.name, from: x.amount, to: B[i].amount })).filter(x => x.from !== x.to); };

// How many checks it takes to see every trip through, and at least a year. A date ten years off is a slip of the finger.
export function reach(state) {
  const last = Math.max(0, ...state.trips.map(t => dn(t.date)));
  let n = 0;
  while (n < 240 && slot(state, n).date <= last) n++;
  return Math.max(LOOK, n + 3);
}

// How much a trip will be missing on the day its money is needed, if the plan is followed.
export function tripShort(state, { checks, now }, trip) {
  const by = deadline(trip, state.today), before = checks.filter(c => c.date <= by).at(-1);
  return Math.max(0, tripCost(trip, state.today).expected - (before ? before.after : standing(state, { checks, now })).trips[trip.id]);
}

// The first thing ahead that this plan cannot cover: a later check, or a trip.
export function trouble(state, p) {
  const list = p.checks.slice(1).filter(c => c.short > 0).slice(0, 1).map(c => ({ date: c.date, amount: c.short }));
  for (const t of state.trips) if (state.today <= dn(t.date)) { const amount = tripShort(state, p, t); if (amount > 0) list.push({ date: deadline(t, state.today), amount, trip: t.name }); }
  return list.sort((a, b) => a.date - b.date)[0] || null;
}

// The same trip with `more` added to one of its costs, or as a line of its own.
export const costMore = (trip, more, item = 'more', name = 'Extra') => ({ ...trip, items: { ...trip.items, [item]: { order: 99, name, ...trip.items?.[item], planned: Math.max(trip.items?.[item]?.planned || 0, spentOn(trip, item)) + more } } });

// What gives if a trip costs more: every line of the first check that changes, before and after, and what each gives up in total by the time
// the trip is paid for. `now` is the plan as it is, if it was already worked out until the loans end.
export function whatIf(state, tripId, more, now) {
  const then = { ...state, trips: state.trips.map(t => t.id === tripId ? costMore(t, more, 'whatif') : t) }, n = reach(state);
  const run = (s, p = plan(s, n, { untilLoansEnd: true })) => { const t = s.trips.find(x => x.id === tripId); return { p, lines: p.checks.map(c => linesOf(s, c)), short: tripShort(s, p, t), paid: p.checks.findIndex(c => c.after.trips[tripId] >= tripCost(t, s.today).expected) }; };
  const a = run(state, now), b = run(then), until = b.paid < 0 ? n : Math.max(a.paid, b.paid) + 1, total = (x, k) => sum(x.lines.slice(0, until), l => l[k].amount);
  const first = Math.max(0, a.lines.findIndex((l, i) => l.some((x, k) => x.amount !== b.lines[i]?.[k].amount)));
  return {
    until, by: b.paid < 0 ? null : b.p.checks[until - 1].date, on: a.p.checks[first].date,
    lines: a.lines[first].map((x, k) => ({ key: x.key, name: x.name, from: x.amount, to: b.lines[first][k].amount, total: total(b, k) - total(a, k) })),
    ends: state.loans.map(l => ({ id: l.id, name: l.name, from: a.p.ends[l.id] ?? null, to: b.p.ends[l.id] ?? null })),
    shortFrom: a.short, shortTo: b.short,
  };
}

/* ---------- playing with one loan ---------- */

// Follow one loan to zero with a steady extra from every check, whatever the rest of the plan says. What is already ticked stays.
export function payoff(state, loan, extra = 0) {
  const now = balances(state), at = i => slot(state, i), from = starts(state, now.until), moved = at(0).ticks['loan:' + loan.id];
  const open = paidUpTo(state)('loan', loan);
  let s = now.loans[loan.id] || { bal: loan.balance, acc: 0, at: dn(loan.asOf) }, interest = 0;
  if (s.bal <= 0) return { done: true, date: null, interest: 0 };
  for (let i = 0; i < FAR; i++) {
    const dues = dueDates(loan, from(i), from(i + 1)).filter(open);
    const min = Math.min(loan.min * dues.length, owed(accrue(loan, s, at(i).date)));
    s = pay(loan, s, at(i).date, { dues, min, extra: i === 0 && moved != null ? moved - min : extra });
    interest += s.interest;
    if (s.bal <= 0) return { date: at(i).date, interest };
  }
  return { never: true, interest };
}

export const monthsBetween = (a, b) => { const [y1, m1] = ymd(a), [y2, m2] = ymd(b); return (y2 - y1) * 12 + m2 - m1; };

/* ---------- a starting split ---------- */

// What is usually left after bills and trips, shared out. Only somewhere to start: every line can be changed.
export function suggest(state) {
  const bare = { ...state, settings: { ...state.settings, save: 0, invest: 0 }, loans: state.loans.map(l => ({ ...l, extra: 0 })) }, { checks: [c], typical, now } = plan(bare, 1);
  const share = Math.max(0, typical - sum(c.trips, t => t.ask) - Math.max(state.settings.minSpend || 0, Math.ceil(typical / 2))), five = x => Math.floor(x / 500) * 500;
  const top = state.loans.filter(l => now.loans[l.id].bal > 0).sort((a, b) => b.rate - a.rate)[0], dear = !!top && top.rate >= DEAR;
  return { save: five(share * .45), invest: dear ? 0 : five(share * (top ? .4 : .55)), extra: top ? { [top.id]: five(share * (dear ? .55 : .15)) } : {}, dear: dear ? top.id : null };
}

// What the last finished check still paid for and this plan no longer needs to: trips that are over or fully saved, loans that are gone.
export function freed(state, check) {
  const { last, loans } = balances(state);
  if (!last || last.ask) return [];
  return [
    ...(last.trips || []).filter(t => state.trips.some(x => x.id === t.id) && !check.trips.some(x => x.id === t.id)).map(t => ({ name: t.name, amount: t.amount, per: 'check' })),
    ...(last.loans || []).filter(l => loans[l.id]?.bal <= 0).map(l => {
      // The extra it really got in a month, from its last payments but the very last, which was only the rest: not all of it may have fitted.
      const x = state.loans.find(y => y.id === l.id), got = records(state).flatMap(r => (r.loans || []).filter(y => y.id === l.id).map(y => y.extra)).slice(-5, -1), months = got.map((e, i) => e + (got[i + 1] ?? got[i - 1] ?? e)), all = 2 * (x.extra || 0);
      return { name: l.name, amount: x.min + (months.length ? Math.min(all, Math.max(...months)) : all), per: 'month', loan: true };
    }),
  ];
}
