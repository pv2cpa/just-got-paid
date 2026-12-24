// Made-up plans for the random tests: any paydays, bills, loans and trips, with some checks moved or changed.
import * as E from '../engine.js';

const d = E.dn;
export const sum = (a, f = x => x) => a.reduce((t, x) => t + f(x), 0);
export const lines = c => c.billsTotal + sum(c.loans, l => l.min + l.extra) + sum(c.trips, t => t.amount) + c.save + c.invest + c.keep + c.spend;
export const finish = (s, c, at, all) => ({ ...s, checks: { ...s.checks, [c.id]: { ...(s.checks[c.id] || {}), done: JSON.parse(JSON.stringify(E.recordOf(c, at, all))) } } });
// What the page does with the changes that opening a check again asks for.
export const reopen = (s, id, at) => {
  const { ['check:' + id]: { done, ...c }, settings, ...rest } = E.reopened(s, id, at), { done: was, ...mine } = s.checks[id], of = (kind, x) => ({ ...x, ...rest[kind + ':' + x.id] });
  return { ...s, settings: { ...s.settings, ...settings }, checks: { ...s.checks, [id]: { ...mine, ...c, set: { ...mine.set, ...c.set }, ticks: { ...mine.ticks, ...c.ticks } } }, loans: s.loans.map(l => of('loan', l)), trips: s.trips.map(t => of('trip', t)) };
};
export function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// An ordinary household: the same pay twice a month, everyday bills, maybe insurance, a tax bill, a car loan, a card and a trip, and the starting split.
export function household(seed) {
  const R = rng(seed * 31 + 7), int = (a, b) => a + Math.floor(R() * (b - a + 1)), pick = a => a[int(0, a.length - 1)], base = int(12, 35) * 10000, today = d('2027-01-02') + int(0, 360), pay = pick([[15, 31], [1, 15], [5, 20], [7, 22]]).map(day => ({ day, amount: base }));
  const bill = (name, amount, day, every = 1) => ({ id: name, name, amount: Math.round(amount / 100) * 100, day, every, month: int(1, 12) }), loan = (name, balance, rate, min) => ({ id: name, name, balance, rate, min, day: int(1, 28), extra: 0, asOf: E.iso(today), at: 0 });
  const s = {
    today, checks: {}, settings: { pay, weekend: true, start: E.slotsNear({ settings: { pay, weekend: true }, checks: {} }, today, 0, 1)[0].id, minSpend: int(20, 50) * 1000, save: 0, invest: 0, held: 0, heldAt: 0 },
    bills: [bill('Rent', base * pick([.45, .55, .65]), 1), bill('Electric', int(60, 160) * 100, int(3, 28)), bill('Internet', 6000, 12), bill('Phone', int(40, 90) * 100, 18), ...(R() < .7 ? [bill('Insurance', int(300, 900) * 100, int(1, 28), 6)] : []), ...(R() < .4 ? [bill('Tax', int(6, 24) * 10000, 10, 12)] : [])],
    loans: [...(R() < .7 ? [loan('Car', int(20, 140) * 10000, 7.2, int(18, 38) * 1000)] : []), ...(R() < .6 ? [loan('Card', int(3, 40) * 10000, 22.9, int(4, 10) * 1000)] : [])],
    trips: R() < .7 ? [{ id: 't', name: 'Trip', date: E.iso(today + int(30, 250)), saved: int(0, 6) * 10000, savedAt: 0, items: { a: { name: 'A', planned: int(8, 30) * 10000 } }, spends: {} }] : [],
  };
  if (R() < .7) s.settings.held = E.plan(s, 1).evenKept;
  const start = E.suggest(s);
  Object.assign(s.settings, { save: start.save, invest: start.invest });
  for (const l of s.loans) l.extra = start.extra[l.id] || 0;
  return s;
}
export function randomState(seed) {
  const R = rng(seed), int = (a, b) => a + Math.floor(R() * (b - a + 1)), pick = a => a[int(0, a.length - 1)], cents = (a, b) => R() < .5 ? int(a, b) * 100 : int(a * 100, b * 100);
  const d1 = int(1, 20), base = cents(700, 4000), today = d('2026-12-24') + int(0, 700), money = R() < .15 ? 0 : 1, pay = [{ day: d1, amount: base }, { day: int(d1 + 1, 31), amount: R() < .6 ? base : cents(500, 4000) }];
  const s = {
    today,
    settings: { pay: R() < .2 ? pay.reverse() : pay, weekend: R() < .7, start: E.iso(today).slice(0, 8) + String(pick(pay).day).padStart(2, '0'),
      minSpend: money * cents(0, 700), save: cents(0, 300), invest: cents(0, 300), held: R() < .5 ? 0 : cents(0, 1500), heldAt: 0 },
    bills: Array.from({ length: int(0, 8) }, (_, i) => ({ id: 'b' + i, name: 'Bill ' + i, amount: cents(5, i ? 250 : 1600), day: int(1, 31), every: pick([1, 1, 1, 1, 3, 6, 12]), month: int(1, 12) })),
    loans: Array.from({ length: int(0, 4) }, (_, i) => ({ id: 'l' + i, name: 'Loan ' + i, balance: cents(50, pick([500, 20000])), asOf: E.iso(today - int(0, 20)), at: 0, rate: pick([0, 3.5, 5.5, 7.25, 22.9, 29.99]), min: cents(25, 400), day: int(1, 31), extra: R() < .5 ? 0 : cents(5, 300) })),
    trips: Array.from({ length: int(0, 3) }, (_, i) => ({ id: 't' + i, name: 'Trip ' + i, date: E.iso(today + int(-30, 400)), ...(R() < .2 && { by: E.iso(today + int(-30, 300)) }), saved: cents(0, 800), savedAt: 0, items: { a: { name: 'A', planned: cents(0, 2500), paid: R() < .2 }, b: { name: 'B', planned: cents(0, 900) } }, spends: { x: { item: 'a', amount: cents(0, 900) }, y: { item: 'b', amount: cents(0, 900) } } })),
    checks: {},
  };
  for (const [i, c] of E.openSlots(s, 4).entries()) if (R() < .3) s.checks[c.id] = {
    ...(R() < .5 && { amount: cents(300, 5000) }), ...(R() < .5 && { date: E.iso(c.date + int(-6, 9)) }),
    set: { ...(R() < .5 && { save: cents(0, 500) }), ...(R() < .3 && { 'bill:b0': cents(0, 1500) }), ...(R() < .3 && { 'extra:l0': cents(0, 500) }), ...(R() < .3 && { 'trip:t0': cents(0, 500) }) },
    ticks: i ? {} : { ...(R() < .3 && { save: cents(0, 200) }), ...(R() < .2 && { 'trip:t1': cents(0, 200) }) },
  };
  return s;
}
