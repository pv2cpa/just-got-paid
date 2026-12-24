// What the sheets write, and that what someone types is what they see afterwards.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { forms, standing } from '../forms.js';
import { merge } from '../store.js';
import { parseMoney } from '../ui.js';
import { sample } from './sample.js';
import { finish } from './random.js';

const noon = day => new Date(day + 'T12:00:00').getTime();
mock.timers.enable({ apis: ['Date'], now: noon('2026-12-24') });
const onDay = (day, f) => { mock.timers.setTime(noon(day)); try { f(); } finally { mock.timers.setTime(noon('2026-12-24')); } };
const later = () => mock.timers.tick(60000), edit = f => { const s = sample(); f(s); return s; };

// A state with changes written into it, the way the page does it: null takes a field away, null for a document removes it.
const clean = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== null && v !== undefined));
function apply(s, changes) {
  const out = { ...s, bills: [...s.bills], loans: [...s.loans], trips: [...s.trips], checks: { ...s.checks } };
  for (const [id, c] of Object.entries(changes)) {
    const [kind, key] = [id.split(':')[0], id.slice(id.indexOf(':') + 1)];
    if (kind === 'settings') { out.settings = clean(merge(s.settings, c)); continue; }
    if (kind === 'check') { const d = merge(s.checks[key] || {}, c); out.checks[key] = { ...clean(d), set: clean(d.set), ticks: clean(d.ticks) }; continue; }
    const list = out[kind + 's'], i = list.findIndex(x => x.id === key), had = i < 0 ? {} : list[i];
    if (c === null) list.splice(i, 1); else if (i < 0) list.push({ id: key, ...clean(c) }); else list[i] = clean(merge(had, c));
  }
  return out;
}
const save = (s, form, arg, typed) => { const f = forms[form]; return f.save(s, { ...f.start(s, arg), ...typed }, arg); };
const saved = (s, form, arg, typed) => { const out = save(s, form, arg, typed); assert.ok(out.changes, JSON.stringify(out.errors)); later(); return apply(s, out.changes); };
const page = (s, form, arg, typed) => { const f = forms[form]; return f.view(s, { ...f.start(s, arg), ...typed }, arg).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
const next = s => E.plan(s, 1).checks[0], DEC = '2026-12-31', JAN = '2027-01-15';
const ticked = ticks => edit(s => { s.checks[DEC] = { ticks }; });

/* ---------- typing ---------- */

test('amounts: dollars, cents and commas before three digits; anything else is a mistake, not a guess', () => {
  assert.deepEqual(['$1,234.5', ' 45 ', '1,234,567', '0', '.5', ''].map(parseMoney), [123450, 4500, 123456700, 0, 50, null]);
  for (const t of ['45,50', '1,23', '-5', '1.234', '5 dollars', '1e3', '.', '123456789']) assert.ok(Number.isNaN(parseMoney(t)), t);
});

/* ---------- one line of a check ---------- */

test('an amount for every check, for just this one, and one that does not fit', () => {
  const s = sample();
  assert.deepEqual(save(s, 'goal', { key: 'save', id: DEC }, { amount: '150' }).changes, { settings: { save: 15000 } });
  assert.deepEqual(save(s, 'goal', { key: 'save', id: DEC }, { amount: '150', scope: 'one' }).changes, { ['check:' + DEC]: { set: { save: 15000 } } });
  assert.match(save(s, 'goal', { key: 'save', id: DEC }, { amount: '5000', scope: 'one' }).errors.amount, /only has room for/);
  const one = saved(s, 'goal', { key: 'save', id: DEC }, { amount: '150', scope: 'one' });
  assert.equal(next(one).save, 15000);
  assert.deepEqual(forms.goal.start(one, { key: 'save', id: DEC }), { amount: '150', scope: 'one' });
  const all = saved(one, 'goal', { key: 'save', id: DEC }, { amount: '100', scope: 'all' });
  assert.deepEqual([next(all).save, all.checks[DEC].set.save, all.settings.save], [10000, undefined, 10000]);       // the one-off is gone
});

test('a line that is ticked keeps its amount: a change starts with the next check', () => {
  const s = ticked({ save: 12500, 'loan:card': 12500 });
  assert.match(page(s, 'goal', { key: 'save', id: DEC }, { amount: '200' }), /Already marked as moved on this check.*On the Jan.15 check/);
  assert.deepEqual(save(s, 'goal', { key: 'save', id: DEC }, { amount: '200', scope: 'one' }).changes, { settings: { save: 20000 } });
  const t = saved(s, 'goal', { key: 'save', id: DEC }, { amount: '200' }), [a, b] = E.plan(t, 2).checks;
  assert.deepEqual([a.save, b.save], [12500, 20000]);
  const u = saved(s, 'extra', { loan: 'card', id: DEC }, { amount: '50' }), [c, d] = E.plan(u, 2).checks, extra = x => x.loans.find(l => l.id === 'card').extra;
  assert.deepEqual([extra(c), extra(d)], [12500, 5000]);
});

test('bills: this month’s real amount, back to usual, and one that comes twice between two checks', () => {
  const s = sample(), t = saved(s, 'dues', DEC, { b_power: '140' });
  assert.deepEqual([next(s).billsTotal, next(t).billsTotal], [136300, 140800]);
  assert.deepEqual(save(t, 'dues', DEC, { b_power: '95' }).changes['check:' + DEC].set, { 'bill:rent': null, 'bill:tv': null, 'bill:power': null, 'bill:net': null });
  const long = edit(s => { s.checks[JAN] = { date: '2027-02-03' }; s.checks['2027-01-31'] = { date: '2027-02-04' }; });       // both January checks come late: Rent is due twice before them
  assert.equal((forms.dues.view(long, forms.dues.start(long, DEC), DEC).match(/id="b_rent"/g) || []).length, 1);
  assert.match(page(long, 'dues', DEC), /Rent, due Jan.1 and Feb.1, each time/);
});

/* ---------- money already there ---------- */

test('what is already there: up to what is due, or up to what the plan itself has kept', () => {
  const s = sample();
  assert.match(save(s, 'kept', DEC, { held: '5000' }).errors.held, /Only \$1,609 is due/);
  assert.equal(next(saved(s, 'kept', DEC, { held: '700' })).kept, 70000);
  const done = finish(finish(s, next(s), Date.now()), E.plan(finish(s, next(s), Date.now()), 1).checks[0], Date.now() + 1), big = { ...done, settings: { ...done.settings, held: 200000, heldAt: Date.now() + 5 } };
  assert.ok(next(big).kept > next(big).billsTotal + next(big).loans.reduce((t, l) => t + l.min, 0));
  assert.ok(save(big, 'kept', next(big).id, { held: '2000' }).changes);                                 // the number it shows can be saved
  assert.match(save(big, 'kept', next(big).id, { held: '2001' }).errors.held, /The plan has kept \$2,000/);
});

test('what is already there can be put right after a slip, up to what the last check really kept', () => {
  const due = c => c.billsTotal + c.loans.reduce((t, l) => t + l.min, 0);
  let s = edit(s => { s.bills.push({ id: 'tax', name: 'Tax', amount: 240000, day: 10, every: 6, month: 4 }); });
  for (let i = 0; i < 8 && next(s).kept <= due(next(s)); i++) { s = finish(s, next(s), Date.now()); later(); }
  const { kept } = next(s);
  assert.ok(kept > due(next(s)), 'more is kept than is due before the check after it');
  const slip = saved(s, 'kept', next(s).id, { held: '50' });
  assert.equal(next(slip).kept, 5000);
  assert.equal(next(saved(slip, 'kept', next(s).id, { held: String(kept / 100) })).kept, kept);
});

test('after a check that came up short it asks how much of the gap was covered another way', () => {
  let s = edit(s => { s.checks[DEC] = { amount: 100000 }; s.checks['2026-12-15'].done.held = 0; });
  assert.ok(next(s).short > 0);
  s = finish(s, next(s), Date.now()); later();
  const gap = -next(s).kept, id = next(s).id;
  assert.ok(gap > 0);
  assert.equal(forms.kept.start(s, id).held, '');
  assert.match(page(s, 'kept', id), /Your last check came up \$[\d,]+ short, so it comes out of this one\. How much of the \$[\d,]+ did you cover another way\?/);
  assert.equal(next(saved(s, 'kept', id, { held: String((gap - 10000) / 100) })).kept, -10000);
  assert.equal(next(saved(s, 'kept', id, { held: String(gap / 100) })).kept, 0);
  assert.match(save(s, 'kept', id, { held: String((gap + 100) / 100) }).errors.held, /It was only \$[\d,]+ short/);
});

test('what a change does to the check includes the money kept for later bills', () => {
  const s = edit(s => { s.bills.push({ id: 'tax', name: 'Tax', amount: 240000, day: 10, every: 12, month: 6 }); });
  assert.match(page(s, 'dues', DEC, { b_rent: '1100' }), /Different this time/);
  const more = next(s).keep, less = next(saved(s, 'kept', DEC, { held: '900' })).keep;
  assert.notEqual(more, less);
  assert.match(page(s, 'kept', DEC, { held: '900' }), /Keep for later bills \$[\d,]+ to \$[\d,]+/);
});

/* ---------- loans ---------- */

const shown = (s, id) => standing(s).loans[id];

test('a balance typed is the balance shown: with the payment ticked, and after the check is finished', () => {
  for (const ticks of [{}, { 'loan:card': 12500 }, { 'loan:card': 0 }]) {
    let s = saved(ticked(ticks), 'loan', 'card', { balance: '1700.55' });
    assert.equal(shown(s, 'card'), 170055);
    const paid = ticks['loan:card'] == null ? 12500 : 0;
    s = finish(s, next(s), Date.now());
    assert.equal(shown(s, 'card') <= 170055 - paid + 1000 && shown(s, 'card') >= 170055 - paid, true, `${JSON.stringify(ticks)}: ${shown(s, 'card')}`);
  }
});

test('saving a loan without touching the balance leaves the balance alone, also with a new rate', () => {
  const s = finish(sample(), next(sample()), 500), was = shown(s, 'car');
  assert.deepEqual(Object.keys(save(s, 'loan', 'car', { name: 'Car' }).changes['loan:car']).sort(), ['day', 'min', 'name', 'rate']);
  const t = saved(s, 'loan', 'car', { rate: '9.9' });
  assert.equal(shown(t, 'car'), was);
  assert.equal(t.loans.find(l => l.id === 'car').rate, 9.9);
  assert.match(save(s, 'loan', 'car', { rate: '7,2' }).errors.rate, /like 6\.8/);
});

test('unpaid interest stays beside the balance when only the rate changes', () => {
  let s = edit(s => { s.loans = [{ id: 'big', name: 'Student loan', balance: 6000000, asOf: '2026-12-15', at: 100, rate: 6.8, min: 15000, day: 21, extra: 0 }]; s.checks['2026-12-15'].done.loans = [{ id: 'big', dues: ['2026-12-21'], min: 15000, extra: 0 }]; });       // $150 a month does not cover the interest
  for (let i = 0; i < 6; i++) { s = finish(s, next(s), Date.now()); later(); }
  const ends = x => E.payoff(x, x.loans[0], 40000).date, was = [shown(s, 'big'), ends(s)], t = saved(s, 'loan', 'big', { rate: '6.79' });
  assert.equal(was[0], 6000000);
  assert.equal(shown(t, 'big'), 6000000);
  assert.ok(E.balances(t).loans.big.acc > 50000);
  assert.ok(Math.abs(ends(t) - was[1]) < 40);
  assert.equal(E.balances(saved(t, 'loan', 'big', { balance: '59000' })).loans.big.acc, 0, 'a balance that is typed is all that is owed');
});

test('an emptied balance is asked for, not taken for zero', () => {
  assert.match(save(sample(), 'loan', 'car', { balance: ' ' }).errors.balance, /or 0 if it’s paid off/);
  assert.equal(shown(saved(sample(), 'loan', 'car', { balance: '0' }), 'car'), 0);
});

test('a loan or trip whose money is marked as moved on this check can be removed once the check is finished', () => {
  const s = ticked({ 'loan:car': 24600, 'trip:dis': 31000 }), done = finish(s, next(s), Date.now());
  assert.deepEqual([forms.loan.stays(s, 'car'), forms.loan.stays(s, 'card'), forms.loan.stays(s, undefined), forms.trip.stays(s, 'dis')], [true, false, false, true]);
  assert.match(page(s, 'loan', 'car'), /as moved on your Dec.31 check\. Once that check is finished, or you take that mark back, you can remove this loan here/);
  assert.match(page(s, 'trip', 'dis'), /you can remove this trip here/);
  assert.deepEqual([forms.loan.stays(done, 'car'), forms.trip.stays(done, 'dis')], [false, false]);
});

test('a bill or loan moved to another day says so when no check pays it this time', () => onDay('2027-01-02', () => {
  const say = (s, form, id, typed) => save(s, form, id, typed).say, after = n => { let s = { ...sample(), today: E.dn('2027-01-02') }; for (let i = 0; i < n; i++) { s = finish(s, next(s), Date.now()); later(); } return s; }, s = after(1);
  assert.match(say(s, 'bill', 'phone', { day: 10 }), /due Jan.10 isn’t in the plan\. Pay it from what’s left of your Dec.31 check/);
  assert.match(say(s, 'loan', 'edu', { day: 10 }), /due Jan.10 isn’t in the plan/);
  assert.equal(say(s, 'bill', 'phone', { amount: '50' }), '', 'only the amount changed');
  assert.match(say(s, 'bill', 'net', { day: 14 }), /Your Dec.31 check already covers the one due Jan.14\. The next is Feb.14\./, 'it was paid under its old day');
  assert.equal(say(s, 'loan', 'edu', { day: 10, balance: '0' }), '', 'nothing is owed any more');
  assert.match(say(after(2), 'bill', undefined, { name: 'Water', amount: '80', day: 10, every: 1, month: 1 }), /your Dec.31 check/, 'the check that lands before it is due');
}));

/* ---------- opening a finished check again ---------- */

const reopen = (s, id) => { const t = apply(s, E.reopened(s, id, Date.now())); later(); return t; };

test('numbers corrected after a check was finished survive opening it again and finishing it again', () => {
  const fund = s => Number(forms.trip.start(s, 'dis').saved);
  for (const ticks of [{}, { 'loan:car': 24600, 'loan:card': 12500, 'trip:dis': 31000 }]) {
    let s = ticked(ticks);
    s = finish(s, next(s), Date.now()); later();
    s = saved(saved(s, 'loan', 'car', { balance: '8115' }), 'trip', 'dis', { saved: '600' });
    const open = reopen(s, DEC), again = finish(open, next(open), Date.now());
    assert.equal(next(open).id, DEC);
    assert.deepEqual([shown(open, 'car') - 811500 > 20000, fund(open)], ticks['loan:car'] ? [false, 600] : [true, 290], 'what is still ticked is in the number, the rest has not moved');
    assert.deepEqual([shown(again, 'car'), fund(again)], [811500, 600]);
    assert.equal(shown(open, 'edu'), shown(ticked({}), 'edu'));
  }
  let s = finish(sample(), next(sample()), Date.now()); later();
  s = saved(s, 'trip', 'dis', { saved: '100' });
  assert.equal(fund(reopen(s, DEC)), 100, 'less in the fund than this check put there: it cannot have been in the number');
});

test('what was typed as kept from a check goes when that check is opened again', () => {
  let s = finish(sample(), next(sample()), Date.now()); later();
  const before = next(s);
  s = finish(s, before, Date.now()); later();
  s = reopen(saved(s, 'kept', next(s).id, { held: '500' }), JAN);
  assert.deepEqual([next(s).id, next(s).kept, next(s).spend], [JAN, before.kept, before.spend]);
  let t = saved(edit(s => { s.checks = {}; s.settings.start = DEC; }), 'kept', DEC, { held: '200' });
  t = finish(t, next(t), Date.now()); later();
  assert.equal(next(reopen(saved(t, 'kept', next(t).id, { held: '300' }), DEC)).kept, 20000, 'back to what it started with');
});

test('a finished check from before the paydays changed is the same check when it is opened again', () => {
  let s = edit(s => { s.checks = {}; s.settings.start = DEC; s.settings.held = 61200; s.settings.heldAt = 5; });
  s = saved(s, 'check', DEC, { amount: '3000', date: '2027-01-04' });                                    // it landed after the rent was due, and was larger
  const before = next(s);
  s = finish(s, before, Date.now()); later();
  s = reopen(saved(s, 'pay', undefined, { day1: 10, day2: 25 }), DEC);
  const after = next(s);
  assert.deepEqual([after.id, E.iso(after.date), after.amount, after.usual, E.iso(after.usualDate)], [DEC, '2027-01-04', 300000, 214000, DEC]);
  assert.deepEqual(after.bills.map(b => b.id).filter(id => id === 'rent'), ['rent']);
  assert.equal(after.kept, before.kept);
});

test('a new loan or bill due before the next check says so when the finished check was the one to pay it', () => {
  const add = { name: 'Gym', amount: '30', day: 27, every: 1, month: 12 };
  assert.match(save(sample(), 'bill', undefined, add).say, /due Dec.27 isn’t in the plan\. Pay it from what’s left of your Dec.15 check/);
  assert.equal(save(sample(), 'bill', undefined, { ...add, day: 3 }).say, '');
  assert.equal(save(edit(s => { s.checks = {}; }), 'bill', undefined, add).say, '');
});

/* ---------- trips ---------- */

test('the trip fund typed is the fund shown: with the money ticked, and after the check is finished', () => {
  const fund = s => forms.trip.start(s, 'dis').saved;
  for (const ticks of [{}, { 'trip:dis': 31000 }]) {
    let s = ticked(ticks);
    assert.equal(fund(s), ticks['trip:dis'] ? '570' : '260');
    assert.equal('saved' in save(s, 'trip', 'dis', { name: 'Disney' }).changes['trip:dis'], false);     // not touched, not written
    s = saved(s, 'trip', 'dis', { saved: '700' });
    assert.equal(fund(s), '700');
    const add = next(s).trips[0].amount;
    s = finish(s, next(s), Date.now());
    assert.equal(fund(s), String(700 + (ticks['trip:dis'] ? 0 : add / 100)));
  }
});

test('logging what was spent: under, over, all paid, and correcting it later', () => {
  const more = (s, arg, typed) => { const out = save(s, 'spend', arg, typed); return [E.tripCost(apply(s, out.changes).trips[0], s.today).expected - E.tripCost(s.trips[0], s.today).expected, out.say.replace(/^\S+ logged\.\s?/, '')]; };
  const s = sample(), over = saved(s, 'spend', { trip: 'dis' }, { item: 'c', amount: '700' }), id = Object.keys(over.trips[0].spends).find(k => !['x', 'y'].includes(k));
  assert.deepEqual(more(s, { trip: 'dis' }, { item: 'b', amount: '100' }), [0, '']);
  assert.deepEqual(more(s, { trip: 'dis' }, { item: 'c', amount: '700' }), [8000, 'Disney World now costs $80 more.']);
  assert.deepEqual(more(s, { trip: 'dis' }, { item: 'b', amount: '100', paid: true }), [-68000, 'Disney World now costs $680 less.']);
  assert.deepEqual(more(over, { trip: 'dis', id }, { amount: '650' }), [-5000, 'Disney World now costs $50 less.']);
  assert.deepEqual(more(over, { trip: 'dis', id }, { amount: '600' }), [-8000, 'Disney World now costs $80 less.']);
});

test('an amount for one check from trip money: at most what is needed, and only what fits', () => {
  const s = sample(), a = { trip: 'dis', id: DEC };
  assert.match(save(s, 'fund', a, { amount: '1600' }).errors.amount, /Only \$1,550 is still needed/);
  assert.match(save(s, 'fund', a, { amount: '1500' }).errors.amount, /only has room for/);
  assert.deepEqual(next(saved(s, 'fund', a, { amount: '400' })).trips[0].amount, 40000);
  assert.ok(forms.fund.fixed(ticked({ 'trip:dis': 31000 }), a));
});

test('once they have left, spending does not change what the trip costs, and says so', () => {
  const s = { ...sample(), today: E.dn('2027-03-20') };
  assert.match(save(s, 'spend', { trip: 'dis' }, { item: 'c', amount: '700' }).say, /^\$700 logged\.$/);
  assert.match(save(sample(), 'spend', { trip: 'dis' }, { item: 'c', amount: '700' }).say, /now costs \$80 more/);
});

test('a slip in a cost says so under its line', () => {
  const v = { ...forms.trip.start(sample(), 'dis'), p_b: '9x' }, { errors } = forms.trip.save(sample(), v, 'dis');
  assert.match(forms.trip.view(sample(), { ...v, $errors: errors }, 'dis').split('data-k="b"')[1].split('</div>')[0], /Enter an amount like 45/);
});

/* ---------- paydays ---------- */

test('changing a pay amount only changes the amount', () => {
  const out = save(sample(), 'pay', undefined, { amount1: '2300' });
  assert.deepEqual(out.changes, { settings: { pay: [{ day: 15, amount: 230000 }, { day: 31, amount: 214000 }], weekend: true } });
});

test('new paydays start with the check closest to the one that was next, after the finished ones', () => {
  const s = saved(sample(), 'pay', undefined, { day1: 1, day2: 16 }), list = E.openSlots(s, 3).map(c => E.iso(c.date));
  assert.deepEqual(list, ['2026-12-31', '2027-01-15', '2027-02-01']);                                   // Jan 1 is a holiday, Jan 16 a Saturday
  assert.equal(E.records(s).length, 1);
  assert.equal(next(s).kept, 61200);
});

test('new paydays with a check already started: that one stays as it was, and the new ones come after it', () => {
  const s = saved(ticked({ save: 12500 }), 'pay', undefined, { day1: 10, day2: 25 }), [a, b, c] = E.openSlots(s, 3);
  assert.deepEqual([a, b, c].map(x => E.iso(x.date)), ['2026-12-31', '2027-01-08', '2027-01-25']);                       // Jan 10 is a Sunday
  assert.deepEqual([a.ticks, a.amount, s.checks[DEC].own], [{ save: 12500 }, 214000, { date: '2026-12-31', amount: 214000 }]);
  const t = finish(s, next(s), Date.now());
  assert.deepEqual(E.openSlots(t, 2).map(x => E.iso(x.date)), ['2027-01-08', '2027-01-25']);
});

test('new paydays after finishing ahead: nothing already finished comes back', () => {
  let s = sample();
  for (let i = 0; i < 3; i++) s = finish(s, next(s), Date.now() + i);                                    // Dec 31, Jan 15 and Jan 29 are done
  const t = saved(s, 'pay', undefined, { day1: 5, day2: 20 }), last = E.records(t).at(-1);
  assert.ok(next(t).date > E.dn(last.date), E.iso(next(t).date));
  assert.equal(E.iso(next(t).date), '2027-02-05');
  assert.equal(E.iso(next(t).from), last.until);                                                       // no bill is lost in between
});

test('a first check that is skipped takes what was there for its bills with it', () => {
  const s = edit(s => { s.checks = {}; Object.assign(s.settings, { start: DEC, held: 61200, heldAt: 5 }); }), near = forms.pay.choose(s, { ...forms.pay.start(s), day1: 5, day2: 20 });
  const t = saved(s, 'pay', undefined, { day1: 5, day2: 20, begin: near.near.at(-1).id });
  assert.ok(next(t).date > E.dn(DEC));
  assert.deepEqual([t.settings.held, t.settings.heldAt], [0, 0]);
});

test('what was typed as already there stays when the first check moves by a day with nothing due in between', () => onDay('2026-12-22', () => {
  const s = edit(s => { s.checks = {}; s.today = E.dn('2026-12-22'); Object.assign(s.settings, { start: '2026-12-22', held: 61200, heldAt: 5, pay: [{ day: 7, amount: 200000 }, { day: 22, amount: 200000 }] }); });
  assert.deepEqual([23, 28].map(day2 => saved(s, 'pay', undefined, { day2 }).settings.held), [61200, 0], 'the card is due on the 25th');
}));

test('paydays changed twice: a check from before the first change is still there, and no other lands beside it', () => {
  let s = saved(ticked({ save: 12500 }), 'pay', undefined, { day1: 10, day2: 25 });
  s = apply(s, { ['check:' + DEC]: { ticks: { save: null } } });
  assert.match(page(s, 'pay', undefined, { day1: 14, day2: 30 }), /The Dec.31 check stays as it is\./);
  s = saved(s, 'pay', undefined, { day1: 14, day2: 30 });
  assert.deepEqual(E.openSlots(s, 3).map(c => E.iso(c.date)), ['2026-12-31', '2027-01-14', '2027-01-29']);
});

test('one check: its real amount and day, back to usual, and not a month away', () => {
  const s = saved(sample(), 'check', DEC, { amount: '2500', date: '2026-12-30' });
  assert.deepEqual([next(s).amount, E.iso(next(s).date), next(s).edited], [250000, '2026-12-30', true]);
  assert.deepEqual(save(s, 'check', DEC, { amount: '2140', date: '2026-12-31' }).changes, { ['check:' + DEC]: { amount: null, date: null } });
  assert.match(save(sample(), 'check', DEC, { date: '2027-01-31' }).errors.date, /far from this payday/);
});

/* ---------- starting with your own numbers ---------- */

test('own numbers: half-filled loans and missing pay are asked for, empty rows are skipped, the same pay need not be typed twice', () => {
  const v = forms.fresh.start(), [rent, power] = v.bills, [loan] = v.loans, typed = { amount1: '1800', minSpend: '400', ['a_' + rent]: '900', ['a_' + power]: '80', ['d_' + power]: '12' };
  const { fresh } = forms.fresh.save(null, { ...v, ...typed });
  assert.deepEqual(fresh.settings.pay, [{ day: 15, amount: 180000 }, { day: 31, amount: 180000 }]);
  assert.equal(Object.keys(fresh).filter(k => k.startsWith('bill:')).length, 2);
  assert.equal(Object.keys(fresh).filter(k => k.startsWith('loan:')).length, 0);
  assert.equal(fresh.settings.start, DEC);
  assert.deepEqual(Object.keys(forms.fresh.save(null, { ...v, ['ln_' + loan]: 'Card' }).errors).sort(), ['amount1', 'lb_' + loan, 'lm_' + loan, 'lr_' + loan, 'minSpend'].sort());
});

test('own numbers: the check that was chosen stays chosen when its payday is moved a little', () => {
  const v = { ...forms.fresh.start(), amount1: '1800', minSpend: '400', day1: 10, day2: 23 }, near = forms.fresh.near(v), start = more => forms.fresh.save(null, { ...v, ...more }).fresh.settings.start;
  assert.deepEqual(near.map(c => c.id), ['2026-12-23', '2027-01-10']);
  assert.deepEqual([start({}), start({ begin: '2027-01-10' }), start({ begin: '2027-01-10', day1: 8 }), start({ begin: '2026-12-23', day2: 22 })], ['2026-12-23', '2027-01-10', '2027-01-08', '2026-12-22']);
});

/* ---------- mistakes found later ---------- */

test('how much of a gap was covered can be corrected, up and down, and the gap keeps its size', () => {
  let s = edit(s => { s.checks[DEC] = { amount: 100000 }; s.checks['2026-12-15'].done.held = 0; });
  s = finish(s, next(s), Date.now()); later();
  const gap = -next(s).kept, id = next(s).id, say = new RegExp(`came up \\$${(gap / 100).toLocaleString('en-US')} short`);
  s = saved(s, 'kept', id, { held: String((gap - 10000) / 100) });
  assert.deepEqual([forms.kept.start(s, id).held, say.test(page(s, 'kept', id))], [String((gap - 10000) / 100), true]);
  s = saved(s, 'kept', id, { held: String(gap / 100) });
  assert.deepEqual([next(s).kept, forms.kept.start(s, id).held, say.test(page(s, 'kept', id))], [0, String(gap / 100), true]);
  s = saved(s, 'kept', id, { held: String((gap - 20000) / 100) });
  assert.equal(next(s).kept, -20000);
});

test('money owed with no monthly minimum: a typed 0 is an answer, an empty box is not', () => {
  const mom = { name: 'Mom', balance: '2400', rate: '0', day: 5 };
  assert.match(save(sample(), 'loan', undefined, mom).errors.min, /or 0 if there is none/);
  const s = saved(sample(), 'loan', undefined, { ...mom, min: '0' }), l = s.loans.at(-1);
  assert.deepEqual([l.name, l.min, E.payoff(s, l, 0).never], ['Mom', 0, true]);
  assert.ok(E.payoff(s, l, 10000).date);
  const v = forms.fresh.start(), [loan] = v.loans, typed = { amount1: '1800', minSpend: '400', ['ln_' + loan]: 'Mom', ['lb_' + loan]: '2400', ['lr_' + loan]: '0' };
  assert.deepEqual(Object.keys(forms.fresh.save(null, { ...v, ...typed }).errors), ['lm_' + loan]);
  assert.equal(forms.fresh.save(null, { ...v, ...typed, ['lm_' + loan]: '0' }).fresh['loan:' + loan].min, 0);
});

test('a due day moved after it was paid says when the next one is due', () => onDay('2027-01-20', () => {
  let s = { ...sample(), today: E.dn('2027-01-20') };
  for (let i = 0; i < 2; i++) { s = finish(s, next(s), Date.now()); later(); }
  const say = (form, id, typed) => save(s, form, id, typed).say.replaceAll('\u00a0', ' ');
  assert.equal(say('bill', 'phone', { day: 25 }), 'Your Jan 15 check already covers the one due Jan 25. The next is Feb 25.');
  assert.equal(say('loan', 'edu', { day: 28 }), 'Your Jan 15 check already covers the one due Jan 28. The next is Feb 28.');
  assert.equal(say('bill', 'rent', { day: 3 }), '', 'nothing to say: the next one is asked for as always');
}));

test('a new minimum or due day leaves the balance and its unpaid interest as they were', () => onDay('2026-12-30', () => {
  const s = edit(s => { s.today = E.dn('2026-12-30'); s.checks = {}; s.settings.start = DEC; s.loans.forEach(l => { l.asOf = '2026-12-24'; }); }), was = shown(s, 'card');       // $60 was due on the 25th, before the first check
  assert.equal(was, 190000 - 6000 + 119);
  assert.equal(shown(saved(s, 'loan', 'card', { min: '75' }), 'card'), was);
  assert.equal(shown(saved(s, 'loan', 'card', { day: 20 }), 'card'), was);
}));

test('spending starts on a cost that is still open, and a cost that is gone is not chosen', () => {
  const s = edit(s => { s.trips[0].items.a.paid = false; });                                               // Flights: all of it is spent, but nobody said so
  assert.equal(forms.spend.start(s, { trip: 'dis' }).item, 'b');
  assert.equal(forms.spend.start(s, { trip: 'dis', item: 'gone' }).item, 'b');
  assert.equal(forms.spend.start(s, { trip: 'dis', item: 'c' }).item, 'c');
  assert.equal(forms.more.start(s, { trip: 'dis', more: 30000 }).item, 'b');
});

test('names keep sixty letters wherever they are typed', () => {
  const name = 'Three nights at the lodge with breakfast, parking and a boat', out = [save(sample(), 'trip', 'dis', { n_b: name }).changes['trip:dis'].items.b.name, Object.values(save(sample(), 'spend', { trip: 'dis' }, { item: 'new', amount: '5', note: name }).changes['trip:dis'].items)[0].name, Object.values(save(sample(), 'more', { trip: 'dis', more: 5000 }, { item: 'new', name }).changes['trip:dis'].items)[0].name];
  assert.deepEqual(out, [name, name, name]);
});
