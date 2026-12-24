import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { sample } from './sample.js';
import { finish } from './random.js';

const d = E.dn;


const edit = f => { const s = sample(); f(s); return s; };

/* ---------- the worked example ---------- */

test('the worked example comes out as worked by hand', () => {
  const [a, b] = E.plan(sample(), 2).checks;
  assert.deepEqual([E.iso(a.date), a.kept, a.billsTotal, a.loans.map(l => [l.id, l.min, l.extra]), a.trips[0].amount, a.trips[0].checks, a.save, a.invest, a.keep, a.spend, a.short],
    ['2026-12-31', 61200, 136300, [['car', 24600, 0], ['edu', 0, 0], ['card', 0, 12500]], 31000, 5, 12500, 5000, 0, 53300, 0]);
  assert.deepEqual([E.iso(b.date), b.kept, b.billsTotal, b.loans.map(l => [l.id, l.min, l.extra]), b.trips[0].amount, b.save, b.invest, b.keep, b.keepFor.name, E.iso(b.keepFor.due), b.spend],
    ['2027-01-15', 0, 15700, [['car', 0, 0], ['edu', 16800, 0], ['card', 6000, 12500]], 31000, 12500, 5000, 61200, 'Rent', '2027-02-01', 53300]);
});

test('Disney costing $300 more takes spending to its minimum, then trims investing, and the parts add up to $300', () => {
  const w = E.whatIf(sample(), 'dis', 30000), moved = Object.fromEntries(w.lines.filter(l => l.from !== l.to || l.total).map(l => [l.key, [l.from, l.to, l.total]]));
  assert.deepEqual(moved, { spend: [53300, 50000, -16500], 'trip:dis': [31000, 37000, 30000], invest: [5000, 2300, -13500] });
  assert.deepEqual([w.until, E.iso(w.by), w.shortFrom, w.shortTo], [5, '2027-02-26', 0, 0]);
  assert.ok(w.ends.every(e => e.from === e.to));
});

test('the same question after the last check before the trip: the next one pays', () => {
  let s = sample();
  for (let i = 0; i < 5; i++) s = finish(s, E.plan(s, 1).checks[0], 1000 + i);
  s.today = d('2027-03-01');
  const w = E.whatIf(s, 'dis', 30000), of = k => w.lines.find(l => l.key === k);
  assert.equal(E.iso(w.by), '2027-03-15');
  assert.deepEqual([of('trip:dis').from, of('trip:dis').to, of('spend').from - of('spend').to], [0, 30000, 30000]);
});

test('the question shows the first check that changes: what is already moved on this one stays', () => {
  const s = edit(s => { s.checks['2026-12-31'] = { ticks: { 'trip:dis': 31000, 'loan:card': 12500, 'loan:car': 24600, save: 12500, invest: 5000 } }; }), w = E.whatIf(s, 'dis', 30000);
  assert.equal(E.iso(w.on), '2027-01-15');
  assert.deepEqual(w.lines.filter(l => l.from !== l.to).map(l => [l.key, l.from, l.to]), [['spend', 53300, 50000], ['trip:dis', 31000, 38500], ['invest', 5000, 800]]);
  assert.equal(E.iso(E.whatIf(sample(), 'dis', 30000).on), '2026-12-31');
});

/* ---------- dates ---------- */

test('paydays: last day of the month, leap years, weekends, bank holidays', () => {
  const s = edit(s => { s.checks = {}; s.settings.start = '2028-01-15'; }), days = n => E.openSlots(s, n).map(c => E.iso(c.date));
  assert.deepEqual(days(6), ['2028-01-14', '2028-01-31', '2028-02-15', '2028-02-29', '2028-03-15', '2028-03-31']);
  s.settings.weekend = false;
  assert.equal(days(1)[0], '2028-01-15');
  const closed = y => { const out = []; for (let n = d(`${y}-01-01`); n <= d(`${y}-12-31`); n++) if (E.bankClosed(n) && ![0, 6].includes(new Date(n * 864e5).getUTCDay())) out.push(E.iso(n).slice(5)); return out; };
  assert.deepEqual(closed(2026), ['01-01', '01-19', '02-16', '05-25', '06-19', '09-07', '10-12', '11-11', '11-26', '12-25']);        // Jul 4 is a Saturday: banks open that Friday
  assert.deepEqual(closed(2027), ['01-01', '01-18', '02-15', '05-31', '07-05', '09-06', '10-11', '11-11', '11-25']);                  // Jun 19 and Dec 25 are Saturdays
});

test('a payday on the 1st that is a Sunday is paid the Friday before, in the month before', () => {
  const s = edit(s => { s.checks = {}; s.settings.pay = [{ day: 16, amount: 100 }, { day: 1, amount: 100 }]; s.settings.start = '2027-08-01'; });
  assert.deepEqual(E.openSlots(s, 3).map(c => [c.id, E.iso(c.date)]), [['2027-08-01', '2027-07-30'], ['2027-08-16', '2027-08-16'], ['2027-09-01', '2027-09-01']]);
});

test('due dates clamp to the month and follow quarterly and yearly bills', () => {
  const f = (item, a, b) => E.dueDates(item, d(a), d(b)).map(E.iso);
  assert.deepEqual(f({ day: 31 }, '2027-01-31', '2027-03-31'), ['2027-01-31', '2027-02-28']);
  assert.deepEqual(f({ day: 15 }, '2027-01-15', '2027-02-15'), ['2027-01-15']);
  assert.deepEqual(f({ day: 10, every: 3, month: 11 }, '2027-01-01', '2028-01-01'), ['2027-02-10', '2027-05-10', '2027-08-10', '2027-11-10']);
  assert.deepEqual(f({ day: 29, every: 12, month: 2 }, '2027-01-01', '2029-01-01'), ['2027-02-28', '2028-02-29']);
  assert.deepEqual(f({ day: 1 }, '2027-01-05', '2027-01-05'), []);
});

test('moving a check past the day rent is due does not lose the rent, with or without finished checks', () => {
  for (const s of [edit(s => { s.checks['2026-12-31'] = { date: '2027-01-04' }; }), edit(s => { s.checks = { '2026-12-31': { date: '2027-01-04' } }; s.settings.start = '2026-12-31'; })]) {
    const [a] = E.plan(s, 1).checks;
    assert.equal(E.iso(a.date), '2027-01-04');
    assert.equal(a.billsTotal, 136300);
  }
});

test('a payment ticked on this check is not asked for again when the next check lands before it is due', () => {
  const make = first => edit(s => { s.checks['2026-12-31'] = first; s.checks['2027-01-15'] = { date: '2027-01-07' }; });
  const due = s => E.plan(s, 2).checks.map(c => [c.loans.find(l => l.id === 'car').dues.map(E.iso), c.bills.map(b => b.id)]);
  assert.deepEqual(due(make({ ticks: { 'loan:car': 24600 }, till: '2027-01-15' })), [[['2027-01-10'], ['rent', 'tv', 'power', 'net']], [[], ['phone', 'ins']]]);
  assert.deepEqual(due(make({})), [[[], ['rent', 'tv']], [['2027-01-10'], ['power', 'net', 'phone', 'ins']]], 'with nothing moved yet, the check that lands first pays');
  assert.deepEqual(due(make({ ticks: {}, till: '2027-01-15' })), due(make({})), 'also after the tick was taken back');
});

test('a check that was being split when the paydays changed keeps its date, its amount and what was ticked', () => {
  const s = edit(s => { s.checks['2026-12-31'] = { ticks: { 'trip:dis': 31000 }, own: { date: '2026-12-31', amount: 214000 } }; s.settings.pay = [{ day: 5, amount: 200000 }, { day: 20, amount: 200000 }]; s.settings.start = '2027-01-05'; }), [a, b, c] = E.plan(s, 3).checks;
  assert.deepEqual([a, b, c].map(x => [x.id, E.iso(x.date), x.amount]), [['2026-12-31', '2026-12-31', 214000], ['2027-01-05', '2027-01-05', 200000], ['2027-01-20', '2027-01-20', 200000]]);
  assert.deepEqual([a.trips[0].amount, a.bills.map(x => x.name), b.bills.map(x => x.name)], [31000, ['Rent'], ['Streaming', 'Electric', 'Internet', 'Phone']]);
  assert.deepEqual([E.onSchedule(s, '2026-12-31'), E.onSchedule(s, '2027-01-05'), E.onSchedule(s, '2026-12-05')], [false, true, false]);
  const t = finish(s, a, 5000);
  assert.deepEqual(E.openSlots(t, 2).map(x => x.id), ['2027-01-05', '2027-01-20']);
});

/* ---------- keeping money back ---------- */

test('a bonus is free on the check it lands on, not parked for bills', () => {
  for (const id of ['2027-01-15', '2027-01-31']) {
    const s = edit(s => { s.checks[id] = { amount: 514000 }; }), before = E.plan(sample(), 4).checks, after = E.plan(s, 4).checks;
    after.forEach((c, i) => { assert.equal(c.keep, before[i].keep); assert.equal(c.spend - before[i].spend, c.id === id ? 300000 : 0); });
  }
});

test('money already there for bills is used, and what is more than enough is free now', () => {
  const [a, b] = E.plan(edit(s => { s.settings.held = 150000; s.settings.heldAt = 99; }), 2).checks;
  assert.deepEqual([a.kept, a.keep, a.spend, b.spend], [150000, 0, 142100, 53300]);
});

test('a short check carries what is owed to the next one', () => {
  const s = edit(s => { s.checks = {}; s.trips = []; s.settings = { ...s.settings, start: '2026-12-31', pay: s.settings.pay.map(p => ({ ...p, amount: 138000 })) }; }), [a, b] = E.plan(s, 2).checks;
  assert.deepEqual([a.short, a.spend, a.save, a.invest, b.kept], [22900, 0, 0, 0, -22900]);
});

test('a bill that does not come every month is named among what the money is kept for', () => {
  const s = edit(s => { s.bills.push({ id: 'home', name: 'Home insurance', amount: 64000, day: 10, every: 12, month: 3 }); }), named = E.plan(s, 8).checks.map(c => c.keepFor && [c.keepFor.name, c.keepFor.also?.name].join());
  assert.deepEqual(named.slice(0, 4), ['Rent,Home insurance', 'Rent,Home insurance', 'Rent,Home insurance', 'Rent,Home insurance']);
  assert.deepEqual(JSON.parse(JSON.stringify(E.recordOf(E.plan(s, 1).checks[0], 1).keepFor)), { name: 'Rent', due: '2027-02-01', also: { name: 'Home insurance', due: '2027-03-10' } });
  assert.ok(E.plan(sample(), 8).checks.every(c => !c.keepFor?.also));
});

test('money kept is for the first check that needs it, with a big bill of the year named beside it, also on the same day', () => {
  const named = (bill, i) => { const k = E.plan(edit(s => s.bills.push({ id: 'tax', name: 'Property tax', every: 12, ...bill })), 6).checks[i].keepFor; return [k, k.also].map(x => x && x.name + ' ' + E.iso(x.due)); };
  assert.deepEqual(named({ amount: 240000, day: 10, month: 6 }, 1), ['Rent 2027-02-01', 'Property tax 2027-06-10']);
  assert.deepEqual(named({ amount: 90000, day: 1, month: 3 }, 3), ['Rent 2027-03-01', 'Property tax 2027-03-01']);
});

test('a far-off bill nothing can cover leaves everyday money alone and is announced', () => {
  const s = edit(s => { s.trips = []; s.settings.minSpend = 10000; s.settings.pay.forEach(p => { p.amount = 110000; }); s.bills.push({ id: 'tax', name: 'Property tax', amount: 340000, day: 1, every: 12, month: 11 }); }), p = E.plan(s, 26);
  assert.ok(p.checks.slice(0, 5).every(c => c.spend === 10000));
  const t = E.trouble(s, p);
  assert.deepEqual([E.iso(t.date), t.amount], ['2027-10-29', 323700]);
});

/* ---------- loans ---------- */

test('a loan in its last months: smaller final payment, and no extra past zero', () => {
  const s = edit(s => { s.loans = [{ id: 'l', name: 'L', balance: 30000, asOf: '2026-12-24', at: 100, rate: 0, min: 20000, day: 21, extra: 50000 }]; s.trips = []; });
  assert.deepEqual(E.plan(s, 4).checks.map(c => c.loans.map(l => [l.min, l.extra])), [[[0, 30000]], [], [], []]);
});

test('payoff: 0% is plain division, and a payment below the interest never ends', () => {
  const s = sample(), l = { id: 'q', name: 'Q', balance: 120000, asOf: '2026-12-24', at: 0, rate: 0, min: 10000, day: 21, extra: 0 };
  assert.deepEqual([E.iso(E.payoff(s, l, 0).date), E.payoff(s, l, 0).interest], ['2027-12-15', 0]);
  assert.ok(E.payoff(s, { ...l, rate: 29.99, balance: 1000000 }, 0).never);
  assert.ok(!E.payoff(s, { ...l, rate: 29.99, balance: 1000000 }, 20000).never);
});

test('payoff agrees with the textbook formula to within a month and a few dollars', () => {
  const s = sample();
  for (const [B, rate, m] of [[1500000, 6, 30000], [835000, 7.2, 24600], [190000, 22.9, 6000], [1420000, 5.5, 16800], [250000, 18, 9000]]) {
    const r = rate / 1200, months = -Math.log(1 - B * r / m) / Math.log(1 + r), p = E.payoff(s, { id: 'q', name: 'Q', balance: B, asOf: '2026-12-21', at: 0, rate, min: m, day: 20, extra: 0 }, 0);
    assert.ok(Math.abs(E.monthsBetween(d('2026-12-21'), p.date) - Math.ceil(months)) <= 1, `${rate}%`);
    assert.ok(Math.abs(p.interest - (months * m - B)) < 1500 + B * .002, `${rate}%: ${p.interest} vs ${months * m - B}`);
  }
});

const bal = (s, id) => E.balances(s).loans[id].bal, retype = (s, id, x) => ({ ...s, loans: s.loans.map(l => l.id === id ? { ...l, ...x } : l) });

test('a typed balance is the balance shown, whatever was finished before, and later payments come off it', () => {
  const done = finish(sample(), E.plan(sample(), 1).checks[0], 5000), typed = retype({ ...done, today: d('2027-01-03') }, 'car', { balance: 812000, asOf: '2027-01-03', at: 6000 });
  assert.equal(bal(typed, 'car'), 812000);
  assert.ok(bal(finish(typed, E.plan(typed, 1).checks[0], 7000), 'edu') < 1420000);
  let s = typed;
  for (let i = 0; i < 2; i++) s = finish(s, E.plan(s, 1).checks[0], 7000 + i);       // Jan 15 has no car payment, Jan 29 pays the one due Feb 10
  assert.ok(bal(s, 'car') < 812000 - 24600 + 6000 && bal(s, 'car') > 812000 - 24600);
});

test('a balance typed today already has the minimum that was due before today in it', () => {
  const s = edit(s => { s.checks = {}; s.loans.forEach(l => { l.asOf = '2026-12-24'; }); }), t = finish(s, E.plan(s, 1).checks[0], 9000);
  assert.equal(bal(t, 'edu'), 1420000);      // due Dec 21
  assert.ok(bal(t, 'card') < 190000);        // due Dec 25
});

test('a payment ticked on the check in hand shows in the balance at once, and a balance typed after that holds before and after finishing', () => {
  const ticked = edit(s => { s.checks['2026-12-31'] = { ticks: { 'loan:card': 12500, 'loan:car': 24600, 'trip:dis': 31000 } }; }), shows = s => E.standing(s, E.plan(s, 1));
  assert.deepEqual([shows(ticked).loans.card, shows(ticked).loans.edu, shows(ticked).trips.dis], [bal(finish(ticked, E.plan(ticked, 1).checks[0], 5000), 'card'), 1420000, 141000]);
  for (const today of ['2026-12-29', '2026-12-31', '2027-01-04']) for (const shown of [171500, 171523, 40, 0]) {
    const now = { ...ticked, today: d(today) }, s = retype(now, 'card', E.typedBalance(now, now.loans[2], shown, 6000)), [c] = E.plan(s, 1).checks;
    assert.deepEqual([shows(s).loans.card, bal(finish(s, c, 7000), 'card')], [shown, shown], `${shown} typed on ${today}`);
    assert.equal(c.loans.find(l => l.id === 'card').min + c.loans.find(l => l.id === 'card').extra, 12500);
    assert.equal(shows({ ...s, checks: { ...s.checks, '2026-12-31': {} } }).loans.card, shown + 12500, 'unticked, the payment is still owed');
  }
});

test('the last payment to a loan stays on the check after its balance is set to zero', () => {
  const s = edit(s => { s.loans[2] = { ...s.loans[2], balance: 0, extra: 12500 }; s.checks['2026-12-31'] = { ticks: { 'loan:card': 12120 } }; }), [a, b] = E.plan(s, 2).checks;
  assert.deepEqual([a.loans.map(l => [l.id, l.min + l.extra]), a.spend, b.loans.map(l => l.id)], [[['car', 24600], ['edu', 0], ['card', 12120]], 53680, ['car', 'edu']]);
});

test('playing with a loan leaves what is already ticked alone', () => {
  const s = edit(s => { s.checks['2026-12-31'] = { ticks: { 'loan:card': 1000 } }; s.loans[2].balance = 30000; }), l = s.loans[2];
  assert.equal(E.iso(E.payoff(s, l, 100000).date), '2027-01-15');
  assert.equal(E.iso(E.payoff(sample(), { ...l, balance: 30000 }, 400000).date), '2026-12-31');
});

test('a last payment smaller than the minimum does not turn into interest nobody charged', () => {
  // The card's last $50 is ticked. Then it is used again, and $110 is typed after the day it was due, before the check is finished.
  let s = edit(s => { s.today = d('2027-01-08'); s.loans.push({ id: 'store', name: 'Store card', balance: 11000, asOf: '2027-01-08', at: 200, rate: 24, min: 12000, day: 5, extra: 0 }); s.checks['2026-12-31'] = { ticks: { 'loan:store': 5000 } }; });
  s = finish(s, E.plan(s, 1).checks[0], 1000);
  const p = E.plan(s, 4, { untilLoansEnd: true });
  assert.equal(p.now.loans.store.bal, 11000);
  assert.ok(p.interest.store < 300, `${p.interest.store}`);
});

test('a loan that only starts to shrink once another one ends is followed until then', () => {
  const s = {
    today: d('2026-12-24'), checks: {}, trips: [], settings: { pay: [{ day: 15, amount: 100000 }, { day: 31, amount: 100000 }], weekend: true, start: '2026-12-31', minSpend: 25000, save: 0, invest: 0, held: 0, heldAt: 0 },
    bills: [{ id: 'rent', name: 'Rent', amount: 75000, day: 1 }, { id: 'care', name: 'Child care', amount: 47000, day: 16 }],
    loans: [{ id: 'card', name: 'Card', balance: 300000, asOf: '2026-12-24', at: 1, rate: 25, min: 5000, day: 5, extra: 15000 }, { id: 'car', name: 'Car', balance: 1500000, asOf: '2026-12-24', at: 1, rate: 4, min: 23000, day: 20, extra: 0 }],
  };
  const all = E.plan(s, 12, { untilLoansEnd: true }), one = E.plan(s, 12, { untilLoansEnd: 'card' });
  assert.ok(all.ends.car && all.ends.card > all.ends.car, 'the card ends, after the car loan');
  assert.equal(one.ends.card, all.ends.card, 'the same answer when only the card is asked about');
  const never = E.plan({ ...s, loans: [s.loans[0]], bills: [...s.bills, { id: 'x', name: 'X', amount: 23000, day: 20 }] }, 12, { untilLoansEnd: true });
  assert.deepEqual([never.ends.card, never.checks.length < 200], [undefined, true], 'and one that never ends is not followed for ever');
});

test('the plan knows when each loan ends and what interest it takes, with the extra that really fits', () => {
  const p = E.plan(sample(), 1, { untilLoansEnd: true }), alone = l => E.payoff(sample(), l, l.extra);
  for (const l of sample().loans) assert.deepEqual([p.ends[l.id], p.interest[l.id]], [alone(l).date, alone(l).interest], l.id);
  const big = edit(s => { s.loans[2].extra = 60000; }), q = E.plan(big, 1, { untilLoansEnd: true });
  assert.ok(q.ends.card > E.payoff(big, big.loans[2], 60000).date && q.interest.card > E.payoff(big, big.loans[2], 60000).interest);
});

/* ---------- trips ---------- */

test('trip costs: open lines count the larger of planned and spent, finished ones what was spent, and after the trip only spending counts', () => {
  const t = sample().trips[0], now = d('2026-12-24');
  assert.equal(E.tripCost(t, now).expected, 265000);
  t.spends.z = { item: 'b', amount: 90000 }; assert.equal(E.tripCost(t, now).expected, 265000 + 12000);
  t.items.b.paid = true; t.spends.z = null; assert.equal(E.tripCost(t, now).expected, 265000 - 78000);
  assert.equal(E.tripCost(t, d('2027-03-13')).expected, 265000 - 78000);
  assert.equal(E.tripCost(t, d('2027-03-14')).expected, 84000);
});

test('money needed before leaving is saved by then; once that day has passed, by the day they leave', () => {
  const s = edit(s => { s.trips[0].by = '2027-02-11'; }), n = E.plan(s, 1).checks[0].trips[0];
  assert.deepEqual([n.checks, n.ask], [3, Math.ceil(155000 / 3 / 100) * 100]);
  assert.equal(E.deadline(s.trips[0], d('2027-02-12')), d('2027-03-13'));
});

test('a trip that cannot be saved for in time is announced on the first screen', () => {
  const s = edit(s => { s.trips[0].date = '2026-12-28'; }), t = E.trouble(s, E.plan(s, 26));
  assert.deepEqual([E.iso(t.date), t.amount, t.trip], ['2026-12-28', 155000, 'Disney World']);
  assert.equal(E.trouble(sample(), E.plan(sample(), 26)), null);
});

test('money needed before the next check is announced for that day, unless it is already there', () => {
  const s = edit(s => { s.trips = [{ id: 'lake', name: 'Lake', date: '2027-04-30', by: '2026-12-28', saved: 0, savedAt: 0, items: { a: { name: 'Cabin', planned: 80000 } }, spends: {} }]; }), t = E.trouble(s, E.plan(s, 26));
  assert.deepEqual([E.iso(t.date), t.amount, t.trip], ['2026-12-28', 80000, 'Lake']);
  const moved = { ...s, checks: { ...s.checks, '2026-12-31': { ticks: { 'trip:lake': 80000 } } } };
  assert.equal(E.trouble(moved, E.plan(moved, 26)), null);
});

test('a check from before they left asks for the trip what it asked then, however late it is finished', () => {
  let s = sample();
  for (let i = 0; i < 4; i++) s = finish(s, E.plan(s, 1).checks[0], 1000 + i);
  const ask = today => { const c = E.plan({ ...s, today: d(today) }, 1).checks[0]; return [E.iso(c.date), c.trips[0]?.amount, c.spend]; };
  assert.deepEqual(ask('2027-02-26'), ['2027-02-26', 31000, 53300]);
  assert.deepEqual(ask('2027-03-15'), ask('2027-02-26'));
  const typed = { ...s, today: d('2027-03-15'), trips: [{ ...s.trips[0], spends: { ...s.trips[0].spends, z: { item: 'b', amount: 50000, date: '2027-03-14' } }, saved: 134000, savedAt: Date.UTC(2027, 2, 15, 17) }] };
  assert.equal(E.plan(typed, 1).checks[0].trips.length, 0, 'nothing, once what is in the fund was typed after the trip');
  s = finish({ ...s, today: d('2027-03-15') }, E.plan({ ...s, today: d('2027-03-15') }, 1).checks[0], 2000);
  assert.equal(E.balances(s).trips.dis, 265000);
});

test('a trip years away is followed to the day it leaves', () => {
  const s = edit(s => { s.trips = [{ id: 'jp', name: 'Japan', date: '2030-07-01', saved: 0, savedAt: 1, items: { a: { name: 'All of it', planned: 500000 } }, spends: {} }]; }), p = E.plan(s, E.reach(s));
  assert.equal(E.tripShort(s, p, s.trips[0]), 0); assert.equal(E.trouble(s, p), null);
  assert.ok(p.checks.filter(c => c.date <= d('2030-07-01')).length === p.checks[0].trips[0].checks);
});

test('raising one planned cost and then logging it there does not count it twice', () => {
  const s = sample(); s.trips = [E.costMore(s.trips[0], 30000, 'd')];
  assert.equal(E.tripCost(s.trips[0], s.today).expected, 295000);
  s.trips[0].spends = { ...s.trips[0].spends, z: { item: 'd', amount: 71000 } };
  assert.equal(E.tripCost(s.trips[0], s.today).expected, 295000);
});

/* ---------- ticks, overrides, and checks that were not finished ---------- */

test('a ticked line stays what it was, whatever changes afterwards', () => {
  const s = edit(s => { s.checks['2026-12-31'] = { ticks: { 'trip:dis': 31000, 'loan:card': 12500, 'loan:car': 24600 } }; s.trips[0].items.d.planned = 90000; s.loans[2].extra = 0; }), [c] = E.plan(s, 1).checks;
  assert.deepEqual([c.trips[0].amount, c.loans[2].extra, c.loans[0].min, c.loans[0].extra], [31000, 12500, 24600, 0]);
});

test('an amount typed for one check cannot take more than there is', () => {
  const one = set => E.plan(edit(s => { s.checks['2026-12-31'] = { set }; }), 1).checks[0];
  assert.deepEqual([one({ 'extra:card': 150000 }).spend, one({ 'extra:card': 150000 }).short, one({ 'extra:card': 150000 }).loans[2].extra], [0, 0, 114300]);
  assert.ok(one({ 'extra:card': 900000 }).after.loans.card >= 0);
  const two = one({ 'extra:card': 70000, 'trip:dis': 70000 });
  assert.deepEqual([two.spend, two.trips[0].amount, two.loans[2].extra], [0, 70000, 44300]);
});

test('"no, I did not finish that one": ticked lines count, bills and minimums were paid, and what was kept is unknown', () => {
  const s = edit(s => { s.checks['2026-12-31'] = { ticks: { 'trip:dis': 31000 } }; }), t = finish(s, E.plan(s, 1).checks[0], 5000, false), b = E.balances(t);
  assert.deepEqual([b.trips.dis, b.known, b.held, E.iso(b.until)], [141000, false, 0, '2027-01-15']);
  assert.ok(b.loans.car.bal < 835000 - 19000);
  assert.ok(b.loans.card.bal === 190000);
  const told = { ...t, settings: { ...t.settings, held: 40000, heldAt: 6000 } };
  assert.deepEqual([E.balances(told).known, E.plan(told, 1).checks[0].kept], [true, 40000]);
});

test('when a trip is over, the plan says what it frees', () => {
  let s = sample();
  for (let i = 0; i < 5; i++) s = finish(s, E.plan(s, 1).checks[0], 1000 + i);
  assert.deepEqual(E.freed(s, E.plan(s, 1).checks[0]), [{ name: 'Disney World', amount: 31000, per: 'check' }]);
  s = finish(s, E.plan(s, 1).checks[0], 2000);
  assert.deepEqual(E.freed(s, E.plan(s, 1).checks[0]), []);
});

test('starting split: half stays to live on, a dear loan comes before investing, and nothing is suggested when nothing is left', () => {
  assert.deepEqual(E.suggest(sample()), { save: 11500, invest: 0, extra: { card: 14000 }, dear: 'card' });
  const cheap = E.suggest(edit(s => { s.loans.pop(); }));
  assert.ok(cheap.save > 0 && cheap.invest > cheap.extra.car && cheap.dear === null);
  assert.deepEqual(E.suggest(edit(s => { s.settings.minSpend = 120000; })), { save: 0, invest: 0, extra: { card: 0 }, dear: 'card' });
});
