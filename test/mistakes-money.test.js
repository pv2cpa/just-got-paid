// Mistakes found in the money rules: each of these was wrong once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { sample } from './sample.js';
import { finish, reopen } from './random.js';

const d = E.dn, edit = f => { const s = sample(); f(s); return s; }, after = (s, n, at = 1000) => { for (let i = 0; i < n; i++) s = finish(s, E.plan(s, 1).checks[0], at + i); return s; };
const change = (s, kind, id, x) => ({ ...s, [kind]: s[kind].map(y => y.id === id ? { ...y, ...x } : y) }), bal = (s, id) => E.balances(s).loans[id].bal;

/* ---------- what is due, once ---------- */

test('a bill or loan moved to a later day after a check has paid it is not asked for again', () => {
  const s = after(sample(), 2), dues = s => E.plan(s, 4).checks.map(c => [E.iso(c.date), ...c.bills.filter(b => b.id === 'phone').map(b => E.iso(b.due)), ...c.loans.filter(l => l.id === 'edu').flatMap(l => l.dues.map(E.iso))]);       // Jan 18 and Jan 21 are paid
  assert.deepEqual(dues(change(change(s, 'bills', 'phone', { day: 30 }), 'loans', 'edu', { day: 31 })), [['2027-01-29'], ['2027-02-12'], ['2027-02-26', '2027-02-28', '2027-02-28'], ['2027-03-15', '2027-03-30']]);
  assert.deepEqual(dues(change(s, 'bills', 'phone', { day: 2 }))[0], ['2027-01-29'], 'the 18th became the 2nd: fifteen days later is still the same one');
  assert.deepEqual(dues(change(s, 'bills', 'phone', { day: 5 }))[0], ['2027-01-29', '2027-02-05'], 'a month’s next one is asked for as always');
  assert.equal(E.payoff(change(s, 'loans', 'edu', { day: 31 }), change(s, 'loans', 'edu', { day: 31 }).loans[1], 0).date, E.plan(change(s, 'loans', 'edu', { day: 31 }), 1, { untilLoansEnd: 'edu' }).ends.edu, 'and the Loans page counts the same way');
  const home = after(edit(s => { s.bills.push({ id: 'home', name: 'Home', amount: 30000, day: 20, every: 3, month: 1 }); }), 2), next = s => E.plan(s, 12).checks.flatMap(c => c.bills.filter(b => b.id === 'home').map(b => E.iso(b.due)))[0];
  assert.deepEqual([next(home), next(change(home, 'bills', 'home', { month: 2, day: 10 }))], ['2027-04-20', '2027-05-10'], 'every three months: three weeks later is the same one');
});

test('a loan ticked before the next check is moved past its due day keeps its minimum in the plan, and every bill comes once', () => {
  const s = edit(s => { s.loans[0] = { ...s.loans[0], day: 17, extra: 5000 }; s.checks['2026-12-31'] = { ticks: { 'loan:car': 5000 }, till: '2027-01-15' }; s.checks['2027-01-15'] = { date: '2027-01-19' }; }), [a, b, c] = E.plan(s, 3).checks, car = x => x.loans.find(l => l.id === 'car');
  assert.deepEqual([car(a).min, car(a).extra, car(a).dues, car(b).min, car(b).dues.map(E.iso)], [0, 5000, [], 24600, ['2027-01-17']]);
  assert.deepEqual([a, b, c].map(x => x.bills.map(b => b.id)), [['rent', 'tv', 'power', 'net'], ['phone', 'ins'], ['rent', 'tv', 'power']]);
  assert.equal(car(E.plan(finish(s, a, 5000), 1).checks[0]).min, 24600, 'also once the first one is finished');
});

test('minimums due before the first check come off the balance once their day has passed', () => {
  const s = day => edit(s => { s.today = d(day); s.checks = {}; Object.assign(s.settings, { start: '2026-12-31', held: 61200, heldAt: 5 }); s.loans.forEach(l => { l.asOf = '2026-12-24'; }); });
  assert.deepEqual([bal(s('2026-12-24'), 'card'), bal(s('2026-12-25'), 'card'), bal(s('2026-12-30'), 'card')], [190000, 190000 - 6000 + 119, 190000 - 6000 + 119]);
  assert.deepEqual([bal(s('2026-12-30'), 'edu'), bal(s('2026-12-30'), 'car')], [1420000, 835000], 'due on the 21st and the 10th: in what was typed, or not yet');
  const t = finish(s('2027-01-02'), E.plan(s('2027-01-02'), 1).checks[0], 5000);
  assert.ok(Math.abs(bal(t, 'card') - (190000 - 6000 - 12500)) < 1200, `${bal(t, 'card')}`);
});

/* ---------- which bill the kept money is for ---------- */

const named = (s, n) => { const k = E.plan(s, n + 1).checks[n].keepFor; return k && [k, k.also].filter(Boolean).map(x => x.name + ' ' + E.iso(x.due)); }, tax = (amount, day, month, every = 12) => edit(s => { s.bills.push({ id: 'tax', name: 'Property tax', amount, day, month, every }); });

test('kept money names the next rent when a real part of it goes there, however far off the big bill is', () => {
  assert.deepEqual(named(tax(280000, 15, 5), 3), ['Rent 2027-03-01', 'Property tax 2027-05-15']);
  assert.deepEqual(named(tax(240000, 10, 6), 5), ['Rent 2027-04-01', 'Property tax 2027-06-10']);
});
test('a yearly bill larger than the rent does not hide the rent that is due the same day', () => {
  assert.deepEqual(named(tax(120000, 1, 3), 2), ['Property tax 2027-03-01', 'Rent 2027-03-01']);
  assert.deepEqual(named(tax(110000, 1, 3), 2), ['Rent 2027-03-01', 'Property tax 2027-03-01']);
});
test('money kept because the next check is smaller just this once is not said to be for a small loan payment', () => {
  const s = edit(s => { s.checks['2027-01-15'] = { amount: 100000 }; }), [a] = E.plan(s, 1).checks;
  assert.ok(a.keep > 0); assert.equal(a.keepFor, null);
});
test('a bill twice a year is named, not a rent months away that is due every month anyway', () => {
  const pay = [{ day: 1, amount: 290000 }, { day: 15, amount: 170000 }], bill = (id, amount, day, every = 1, month = 1) => ({ id, name: id, amount, day, every, month });
  const s = { today: d('2027-08-13'), checks: {}, trips: [], settings: { pay, weekend: true, start: '2027-08-15', minSpend: 45000, save: 0, invest: 0, held: 0, heldAt: 0 }, loans: [{ id: 'mom', name: 'Mom', balance: 240000, rate: 0, min: 10000, day: 5, extra: 0, asOf: '2027-08-13', at: 1 }],
    bills: [bill('Rent', 145000, 3), bill('Electric', 11000, 17), bill('Internet', 7000, 9), bill('Phone', 8500, 22), bill('Car insurance', 114000, 20, 12, 3), bill('Condo fee', 39000, 10, 6, 2)] };
  for (const n of [0, 1, 2]) { const k = named(s, n); assert.ok(!k || !k.some(x => x.startsWith('Rent 2028')), String(k)); }
  assert.deepEqual(named(s, 0), ['Condo fee 2028-02-10', 'Car insurance 2028-03-20']);
});

/* ---------- loans ---------- */

test('a payment just above the interest does pay a loan off, in the end', () => {
  const s = { today: d('2026-12-24'), checks: {}, trips: [], bills: [], settings: { pay: [{ day: 5, amount: 214000 }, { day: 20, amount: 214000 }], weekend: true, start: '2027-01-05', minSpend: 50000, save: 0, invest: 0, held: 0, heldAt: 0 }, loans: [{ id: 'card', name: 'Card', balance: 800000, rate: 22.9, min: 15500, day: 3, extra: 0, asOf: '2026-12-24', at: 1 }] };
  const p = E.plan(s, 12, { untilLoansEnd: true });
  assert.equal(p.ends.card, E.payoff(s, s.loans[0], 0).date);
  assert.equal(E.iso(p.ends.card).slice(0, 4), '2044');
  const less = { ...s, loans: [{ ...s.loans[0], min: 15000 }] };                                          // $152.67 of interest a month
  assert.equal(E.plan(less, 12, { untilLoansEnd: true }).ends.card, undefined);
});

/* ---------- opening a finished check again ---------- */

test('opened again weeks later, a loan typed since then still gets the minimum that has fallen due in between', () => {
  let s = after(sample(), 1);
  s = change({ ...s, today: d('2027-01-02') }, 'loans', 'card', { balance: 179000, asOf: '2027-01-02', at: 2000 });
  const end = s => { const [a] = E.plan(s, 1).checks; return bal(finish(s, a, 9000), 'card'); }, straight = end(s);
  let t = reopen({ ...s, today: d('2027-01-26') }, '2026-12-31', 3000);
  t = finish(t, E.plan(t, 1).checks[0], 4000);
  assert.equal(bal(t, 'card'), 179000);
  assert.ok(Math.abs(end(t) - straight) < 100, `${end(t)} and ${straight}`);
});

test('unpaid interest is still there after a check is opened again and finished again', () => {
  let s = edit(s => { s.loans = [{ id: 'big', name: 'Student loan', balance: 6000000, asOf: '2026-12-15', at: 100, rate: 6.8, min: 15000, day: 21, extra: 0 }]; });
  s = after(s, 8); s = { ...s, today: d('2027-04-20') };
  const now = E.balances(s).loans.big, { id } = E.records(s).at(-1);
  assert.ok(now.acc > 50000);
  s = change(s, 'loans', 'big', { rate: 6.7, balance: now.bal, acc: now.acc, asOf: E.iso(now.at), at: 2000 });      // what the sheet writes when only the rate changes
  let t = reopen(s, id, 3000);
  t = finish(t, E.plan(t, 1).checks[0], 4000);
  assert.equal(E.balances(t).loans.big.bal, now.bal);
  assert.ok(Math.abs(E.balances(t).loans.big.acc - now.acc) < 200, `${E.balances(t).loans.big.acc} and ${now.acc}`);
});

test('trip money is counted once after opening a check again: when part of the fund was spent since, and when there is more than the trip needs', () => {
  const s = after(sample(), 1), give = s.checks['2026-12-31'].done.trips[0].amount, twice = t => finish(t, E.plan(t, 1).checks[0], 4000);
  assert.equal(give, 31000);
  const typed = change(s, 'trips', 'dis', { saved: 84000 + 60000, fund: 60000, savedAt: 2000 }), spent = change(typed, 'trips', 'dis', { spends: { ...typed.trips[0].spends, z: { item: 'b', amount: 50000 } } });
  assert.equal(E.balances(twice(reopen(spent, '2026-12-31', 3000))).trips.dis, 144000, '$600 typed, $500 of it spent on the hotel');
  const rich = change(s, 'trips', 'dis', { saved: 300000, fund: 216000, savedAt: 2000 }), open = reopen(rich, '2026-12-31', 3000);
  assert.equal(E.standing(open, E.plan(open, 1)).trips.dis, 300000);
  assert.equal(E.balances(twice(open)).trips.dis, 300000);
  const poor = change(s, 'trips', 'dis', { saved: 84000 + 10000, fund: 10000, savedAt: 2000 });
  assert.equal(E.balances(reopen(poor, '2026-12-31', 3000)).trips.dis, 94000, 'less in it than this check gave: it cannot have been in there');
});

test('a finished check opened again is the check it was, whatever the pay is now', () => {
  const s = after(sample(), 4), pick = c => [c.id, E.iso(c.date), c.amount, c.bills.map(b => b.id), c.spend], was = pick(E.plan(after(sample(), 3), 1).checks[0]);       // Feb 12: the 15th is a holiday
  assert.equal(was[1], '2027-02-12');
  for (const x of [{ pay: s.settings.pay.map(p => ({ ...p, amount: 250000 })) }, { weekend: false }]) assert.deepEqual(pick(E.plan(reopen({ ...s, settings: { ...s.settings, ...x } }, '2027-02-15', 3000), 1).checks[0]).slice(0, 4), was.slice(0, 4));
});

/* ---------- trips ---------- */

test('a trip fund corrected on the evening they leave does not take the open check’s money for the trip away, on any clock', () => {
  let s = edit(s => { s.trips[0].date = '2027-01-30'; });
  s = after(s, 2);
  const ask = savedAt => E.plan({ ...change(s, 'trips', 'dis', { saved: 204000, savedAt }), today: d('2027-01-31') }, 1).checks[0].trips.length;
  const typed = (...a) => ask(new Date(2027, ...a).getTime());                                            // on the clock of the phone
  assert.deepEqual([typed(0, 30, 9), typed(0, 30, 23), typed(0, 31, 1), typed(0, 31, 23, 59)], [1, 1, 1, 1]);
  assert.equal(typed(1, 1, 0, 1), 0, 'more than a day after they left: judged by what was really spent');
});
