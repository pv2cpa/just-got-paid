// Mistakes found in the sheets: each of these was wrong once.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { forms, standing } from '../forms.js';
import { screens } from '../screens.js';
import { merge } from '../store.js';
import { example } from '../example.js';

const noon = day => new Date(day + 'T12:00:00').getTime(), real = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== null && v !== undefined));
mock.timers.enable({ apis: ['Date'], now: noon('2026-12-24') });

// The example as the page keeps it, one document per thing: null takes a field away, null for a document removes it.
class Plan {
  constructor(day = '2026-12-24') { this.on(day); this.docs = example(E.dn(day), Date.now()); }
  on(day) { this.day = E.dn(day); mock.timers.setTime(noon(day)); return this; }
  get s() {
    const all = kind => Object.entries(this.docs).filter(([id]) => id.startsWith(kind + ':')).map(([id, d]) => ({ ...real(d), id: id.slice(kind.length + 1) })), { settings } = this.docs;
    return { today: this.day, settings: real(settings), bills: all('bill'), loans: all('loan').sort((a, b) => a.order - b.order), trips: all('trip'), checks: Object.fromEntries(all('check').map(c => [c.id, { ...c, set: real(c.set), ticks: real(c.ticks) }])) };
  }
  write(changes) { for (const [id, c] of Object.entries(changes)) if (c) this.docs[id] = merge(this.docs[id] || {}, structuredClone(c)); else delete this.docs[id]; mock.timers.tick(60000); return this; }
  try(form, arg, typed) { return forms[form].save(this.s, { ...forms[form].start(this.s, arg), ...typed }, arg); }
  save(form, arg, typed) { const out = this.try(form, arg, typed); assert.ok(out.changes, JSON.stringify(out.errors)); this.write(out.changes); return out.say || ''; }
  get next() { return E.plan(this.s, 1).checks[0]; }
  tick(key, amount) { return this.write({ ['check:' + this.next.id]: { ticks: { [key]: amount }, till: E.iso(this.next.until) } }); }
  finish() { return this.write({ ['check:' + this.next.id]: { done: E.recordOf(this.next, Date.now()) } }); }
  reopen(id) { return this.write(E.reopened(this.s, id, Date.now())); }
  shown(id) { return standing(this.s).loans[id]; }
  page(tab) { return screens[tab]({ s: this.s, status: 'saved', now: this.day, ui: { pick: null, play: {}, more: {}, rip: null } }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); }
  get trip() { const [t] = this.next.trips; return [t.need, t.amount]; }                                  // still to set aside, and from the next check
}
const HOTEL = { trip: 'disney', item: 'stay' }, added = p => Object.entries(p.docs['trip:disney'].spends).find(([k, x]) => x && !/^a[12]$/.test(k))[0], DEC = '2026-12-31', JAN = '2027-01-15';

/* ---------- the example kept as one’s own plan ---------- */

test('the example kept as one’s own: its made-up checks have paid nothing', () => {
  for (const tried of [false, true]) {
    const p = new Plan(), before = [standing(p.s), p.trip[0]];
    if (tried) p.finish();                                                                               // only to see what happens, a week before that check lands
    p.write(forms.fresh.adopt(p.s));
    assert.deepEqual([E.records(p.s).length, p.next.id, p.next.kept, E.balances(p.s).known, p.s.settings.example], [0, DEC, 0, false, undefined]);
    assert.deepEqual([standing(p.s), p.trip[0]], before, 'loans and trip money stay as they are shown');
    assert.equal(p.save('loan', 'card', { name: 'Visa', balance: '2400', rate: '21.5', min: '75', day: 8 }), '');
    assert.equal(p.save('bill', 'rent', { amount: '1250', day: 28 }), '');
    const card = p.next.loans.find(l => l.id === 'card');
    assert.deepEqual([card.min, card.dues.map(E.iso)], [7500, ['2027-01-08']]);
    assert.match(p.page('next'), /Rent \$1,250 on Dec.28/);
  }
  const own = new Plan().on(DEC).finish().on('2027-01-04'), kept = own.next.kept;
  own.write(forms.fresh.adopt(own.s));
  assert.deepEqual([E.records(own.s).length, own.next.id, own.next.kept, own.s.settings.example], [3, JAN, kept, undefined], 'one of their own is finished: everything stays');
});

/* ---------- a minimum that is paid outside the plan ---------- */

test('a loan payment the app says to make outside the plan comes off the balance on its day, once', () => {
  const p = new Plan().on(DEC).finish().on('2027-01-02');
  assert.match(p.save('loan', undefined, { name: 'Store card', balance: '600', rate: '12', min: '50', day: 8 }), /due Jan.8 isn’t in the plan/);
  assert.match(p.save('loan', 'student', { day: 8 }), /due Jan.8 isn’t in the plan/);
  const store = p.s.loans.at(-1).id, both = day => (p.on(day), [p.shown(store), p.shown('student')]);
  assert.deepEqual([both('2027-01-07'), both('2027-01-08'), both('2027-01-15')], [[60000, 1420000], [55118, 1408335], [55118, 1408335]]);
  assert.deepEqual([p.finish().shown(store), p.shown('student')], [55118, 1408335], 'and the next check does not take it off again');
  // Opened again, the finished check pays that one itself.
  p.reopen(JAN).reopen(DEC);
  assert.deepEqual([p.shown(store), p.next.loans.find(l => l.id === store).min], [60000, 5000]);
  assert.equal(p.finish().shown(store), 55000);
});

test('a loan that got extra money from the finished check, moved to a day before the next one: the same after opening it again', () => {
  const p = new Plan().write({ 'loan:student': { extra: 5000 } }).on(DEC).finish().on('2027-01-02');
  assert.match(p.save('loan', 'student', { day: 8 }), /due Jan.8 isn’t in the plan/);
  const was = p.on('2027-01-09').shown('student'), open = p.reopen(DEC).next.loans.find(l => l.id === 'student');
  assert.deepEqual([open.min, open.extra], [16800, 5000]);
  assert.ok(Math.abs(p.finish().shown('student') - was) < 2500, `${p.shown('student')} and not about ${was}: at most some days of interest apart`);
});

/* ---------- a due day changed while the line is ticked ---------- */

test('a loan marked as moved is not asked for twice when its due day is corrected', () => {
  const p = new Plan().on(DEC).tick('loan:car', 24600);
  assert.match(p.try('loan', 'car', { day: 21 }).errors.day, /due Jan.10 as moved on your Dec.31 check/);
  assert.equal(p.try('loan', 'car', { day: 12 }).errors, undefined, 'still paid by this check');
  assert.equal(p.try('loan', 'car', { name: 'Car', rate: '7' }).errors, undefined);
  assert.match(p.finish().save('loan', 'car', { day: 21 }), /already covers the one due Jan.21/);
  assert.equal(p.next.loans.some(l => l.id === 'car' && l.min), false);
});

/* ---------- what a trip still needs ---------- */

test('a payment taken back takes its “that’s everything” with it', () => {
  const p = new Plan(), logged = () => (p.save('spend', HOTEL, { amount: '700', paid: true }), { trip: 'disney', id: added(p) });
  let a = logged();
  assert.deepEqual(p.trip, [147000, 29400]);
  p.write(forms.spend.remove(p.s, a).changes);
  assert.deepEqual(p.trip, [155000, 31000]);
  a = logged();
  assert.match(p.save('spend', a, { item: 'park' }), /now costs \$160 more/);
  assert.deepEqual(p.trip, [163000, 32600]);
  // Marked on purpose, on the cost itself: that stays when one of its payments was a slip.
  const q = new Plan();
  q.save('spend', HOTEL, { amount: '700' }); q.save('cost', { trip: 'disney', id: 'stay' }, { paid: true });
  q.write(forms.spend.remove(q.s, { trip: 'disney', id: added(q) }).changes);
  assert.deepEqual(q.trip, [77000, 15400]);
});

test('an amount planned for a cost that was only logged is saved for', () => {
  const p = new Plan();
  p.save('spend', { trip: 'disney' }, { item: 'new', amount: '35', note: 'Souvenirs' });
  const id = p.docs['trip:disney'].spends[added(p)].item, was = p.trip;
  p.save('trip', 'disney', { name: 'Disney' });
  assert.deepEqual(p.trip, was, 'nothing planned for it: nothing changes');
  p.save('trip', 'disney', { ['p_' + id]: '135' });
  assert.deepEqual(p.trip, [168500, 33700]);
  // The hotel was done for $900, and now it is planned for more after all. Planned for less, or left alone, it stays done.
  const q = new Plan();
  q.save('spend', HOTEL, { amount: '700', paid: true });
  for (const [planned, need] of [['980', 147000], ['950', 147000], ['1100', 167000]]) { q.save('trip', 'disney', { p_stay: planned }); assert.equal(q.trip[0], need, planned); }
});

/* ---------- a name without its amount ---------- */

test('a bill or cost typed by name, with its amount forgotten, is asked for', () => {
  const p = new Plan(), v = forms.fresh.start(), ask = 'Enter an amount, or clear the name.';
  const fresh = more => forms.fresh.save(null, { ...v, amount1: '2000', minSpend: '400', ['a_' + v.bills[0]]: '1000', bills: [...v.bills, 'x'], a_x: '', d_x: 5, ...more });
  assert.deepEqual(fresh({ n_x: 'Daycare' }).errors, { a_x: ask });
  assert.deepEqual([fresh({ n_x: '' }), fresh({ n_x: 'Daycare', a_x: '900' })].map(x => Object.keys(x.fresh).filter(k => k.startsWith('bill:')).length), [1, 2], 'the ones already listed can be left empty');
  const t = forms.trip.start(p.s), oslo = more => forms.trip.save(p.s, { ...t, name: 'Oslo', date: '2027-06-12', saved: '', ['p_' + t.rows[0]]: '700', rows: [...t.rows, 'x'], p_x: '', ...more });
  assert.deepEqual(oslo({ n_x: 'Fjord cruise' }).errors, { p_x: ask });
  assert.ok(oslo({ n_x: '' }).changes);
  assert.deepEqual(p.try('trip', 'disney', { rows: ['fly', 'stay', 'park', 'food', 'x'], n_x: 'Souvenirs', p_x: '' }).errors, { p_x: ask });
});

/* ---------- looking at a line ---------- */

test('a look at the trip’s line, saved as it is, does not fix its amount', () => {
  const p = new Plan(), a = { trip: 'disney', id: DEC };
  p.save('fund', a, {});
  assert.deepEqual(p.s.checks[DEC].set, {});
  p.save('more', { trip: 'disney', more: 30000 }, {});
  assert.deepEqual(p.trip, [185000, 37000]);
  p.save('fund', a, { amount: '400' });
  assert.deepEqual([p.trip[1], p.s.checks[DEC].set], [40000, { 'trip:disney': 40000 }], 'an amount that differs is a choice');
  p.save('fund', a, {});
  assert.equal(p.trip[1], 40000);
});

/* ---------- what is paid outside the plan: said and counted by the same rule ---------- */

test('a loan without a minimum has no payment to make outside the plan; one that gets its first minimum has', () => {
  const p = new Plan().on(DEC).finish().on('2027-01-02');
  assert.equal(p.save('loan', undefined, { name: 'Family', balance: '600', rate: '0', min: '0', day: 8 }), '');
  assert.equal(p.on('2027-01-09').shown(p.s.loans.at(-1).id), 60000);
  for (const extra of [0, 5000]) {                                                                       // also when the finished check did give it something extra
    const q = new Plan(); q.save('loan', 'student', { min: '0', day: 8 }); q.write({ 'loan:student': { extra } }).on(DEC).finish().on('2027-01-02');
    const was = q.shown('student');
    assert.match(q.save('loan', 'student', { min: '168' }), /due Jan.8 isn’t in the plan/);
    assert.equal(q.save('loan', 'student', { rate: '5.4' }), '', 'said once');
    assert.deepEqual([q.on('2027-01-07').shown('student'), q.on('2027-01-08').shown('student') < was - 10000], [was, true]);
  }
});

test('a loan that was paid off and is owed on again says so when no check pays its next minimum', () => {
  const p = new Plan(); p.save('loan', 'car', { balance: '0' }); p.on(DEC).finish().on('2027-01-02');
  assert.match(p.save('loan', 'car', { balance: '500' }), /due Jan.10 isn’t in the plan/);
  assert.equal(p.save('loan', 'car', { balance: '510' }), '', 'said once');
  assert.deepEqual([p.shown('car'), p.on('2027-01-09').shown('car'), p.on('2027-01-10').shown('car')], [51000, 51000, 26480]);
  const q = new Plan(); q.save('loan', 'student', { balance: '0' }); q.on(DEC).finish().on('2027-01-02');
  assert.equal(q.save('loan', 'student', { balance: '500' }), '', 'due Jan 21: the next check pays it');
});

test('a due day corrected after it has passed takes nothing off the balance by itself', () => {
  const p = new Plan().on(DEC).finish().on('2027-01-10'), was = p.shown('student');
  p.save('loan', 'student', { day: 8 });
  assert.deepEqual([p.shown('student'), p.on('2027-01-14').shown('student')], [was, was]);
});

test('what is due before the first check lands is not said to come out of it, also when that check was finished early', () => {
  const p = new Plan(); p.docs = { ...p.docs, 'check:2026-11-31': undefined, 'check:2026-12-15': undefined }; for (const k of Object.keys(p.docs)) if (!p.docs[k]) delete p.docs[k];
  p.write({ settings: { start: DEC } }); p.write({ 'loan:card': { day: 28 } }).finish();                  // Dec 24: the card is due on Dec 28, the first check lands on Dec 31
  assert.equal(p.save('loan', 'card', { rate: '20' }), '', 'nothing new about it');
  assert.equal(p.save('loan', undefined, { name: 'Store card', balance: '600', rate: '12', min: '50', day: 29 }), 'The one due Dec\u00a029 isn’t in the plan. Pay it from money you already have.');
  assert.match(p.save('bill', undefined, { name: 'Gym', amount: '40', day: 2 }), /due Jan.2 isn’t in the plan\. Pay it from what’s left of your Dec.31 check\./);
  assert.equal(p.on('2026-12-30').shown(p.s.loans.at(-1).id) < 60000, true);
});

test('the check that already covers a payment is the one that paid it, not a later one that only gave something extra', () => {
  const p = new Plan(); p.write({ 'loan:student': { extra: 5000 } }).on(DEC).finish().on('2027-01-02');
  assert.match(p.save('loan', 'student', { day: 5 }), /^Your Dec.15 check already covers the one due Jan.5\. The next is Feb.5\.$/);
});

test('the example never has a payment that no check was asked for', () => {
  for (let i = 0; i < 800; i++) {
    const day = E.dn('2026-12-24') + i, docs = example(day, noon(E.iso(day))), all = kind => Object.entries(docs).filter(([id]) => id.startsWith(kind + ':')).map(([id, x]) => ({ ...x, id: id.slice(kind.length + 1) }));
    const s = { today: day, settings: docs.settings, bills: all('bill'), loans: all('loan'), trips: all('trip'), checks: Object.fromEntries(all('check').map(c => [c.id, c])) };
    for (const l of s.loans) assert.deepEqual([E.unasked(s, l), E.balances(s).loans[l.id].bal], [[], l.balance], `${l.name} on ${E.iso(day)}`);
  }
});

test('the cost’s own sheet, saved as it is, keeps a mark that belongs to a payment', () => {
  const p = new Plan();
  p.save('spend', HOTEL, { amount: '700', paid: true }); p.save('cost', { trip: 'disney', id: 'stay' }, {});
  assert.deepEqual(p.trip, [147000, 29400]);
  p.write(forms.spend.remove(p.s, { trip: 'disney', id: added(p) }).changes);
  assert.deepEqual(p.trip, [155000, 31000]);
});
/* ---------- found by the last check ---------- */

test('the example kept as one’s own: nothing that was only tried out in it counts as moved', () => {
  const own = (day, ...tries) => { const p = new Plan(); for (const f of tries) f(p); p.on(day); return p.write(forms.fresh.adopt(p.s)); };
  const ring = (key, amount) => p => p.tick(key, amount), untouched = own('2026-12-24');
  // Rings, a check finished a week early, and rings on the one after it.
  for (const tries of [[ring('loan:car', 24600), ring('trip:disney', 31000)], [p => p.finish(), ring('loan:student', 16800), ring('save', 12500)]]) {
    const p = own('2026-12-24', ...tries);
    assert.deepEqual([p.next.id, p.next.ticks, standing(p.s), E.balances(p.s).trips, Object.keys(p.s.checks)], [DEC, {}, standing(untouched.s), E.balances(untouched.s).trips, []]);
    assert.equal(p.save('loan', 'car', { name: 'Honda loan', balance: '11240', rate: '6.4', min: '289', day: 20 }), '');
    assert.equal(p.shown('car'), 1124000);
    const [a, b] = E.plan(p.s, 2).checks.map(c => c.loans.find(l => l.id === 'car'));
    assert.deepEqual([a.min, b.min, b.dues.map(E.iso)], [0, 28900, ['2027-01-20']], 'their own payment is on the check that has to pay it');
    assert.deepEqual(p.on(DEC).finish().on(JAN).next.ticks, {}, 'and nothing comes back as moved on the next payday');
  }
  // Finished to try it out before its payday, and kept on that payday or later: still only tried out.
  for (const day of [DEC, '2027-01-02']) {
    const p = own(day, p => p.finish());
    assert.deepEqual([E.records(p.s).length, p.next.id, E.balances(p.s).known], [0, DEC, false]);
    assert.equal(p.save('loan', 'card', { name: 'Visa', balance: '2400', min: '75', day: 8 }), ''); assert.equal(p.save('bill', 'rent', { amount: '1250', day: 5 }), '');
    assert.deepEqual([p.next.loans.find(l => l.id === 'card').min, p.next.bills.find(b => b.id === 'rent').amount], [7500, 125000]);
  }
});

test('the example kept weeks later starts at the check that has landed, and asks for nothing from before it', () => {
  const caught = all => p => { p.on('2027-01-16'); const c = E.plan(p.s, 1).checks[0]; p.write({ ['check:' + c.id]: { done: E.recordOf(c, Date.now(), all) } }); };
  for (const tries of [[], [caught(false)]]) {                                                             // also after "Did you finish the Dec 31 split?" and "No"
    const p = new Plan(); for (const f of tries) f(p); p.on('2027-01-16'); p.write(forms.fresh.adopt(p.s));
    assert.deepEqual([p.next.id, E.records(p.s).length, p.shown('car')], [JAN, 0, 835000]);
    assert.doesNotMatch(p.page('next'), /Did you finish/);
    assert.equal(p.save('bill', 'rent', { amount: '1250', day: 28 }), ''); assert.equal(p.save('loan', 'car', { balance: '9100', min: '289', day: 26 }), '');
    assert.deepEqual([p.next.bills.find(b => b.id === 'rent').amount, p.next.loans.find(l => l.id === 'car').min], [125000, 28900]);
  }
  const april = new Plan().on('2027-04-20'); april.write(forms.fresh.adopt(april.s));
  assert.equal(april.next.id, '2027-04-15', 'also after many paydays');
});

test('the example kept as one’s own keeps what was changed on a check, but not one that only stayed because of its rings', () => {
  const p = new Plan(); p.write({ ['check:' + JAN]: { amount: 264000, set: { save: 4000 } } }).tick('save', 12500).write({ ['check:' + DEC]: { amount: 230000 } });
  p.write(forms.fresh.adopt(p.s));
  assert.deepEqual([p.next.id, p.next.amount, p.next.ticks], [DEC, 230000, {}]);
  const jan = E.plan(p.s, 2).checks[1]; assert.deepEqual([jan.amount, jan.save], [264000, 4000]);
  const q = new Plan().tick('save', 12500); q.save('pay', undefined, { day1: 5, day2: 20 }); assert.ok(q.s.checks[DEC].own, 'its ring kept it in the plan next to the new paydays');
  q.write(forms.fresh.adopt(q.s));
  assert.equal(q.s.checks[DEC], undefined); assert.ok(E.openSlots(q.s, 6).every(c => [5, 20].includes(+c.id.slice(8))), E.openSlots(q.s, 6).map(c => c.id).join());
});

test('a loan saved with no minimum first, or with nothing owed, and put right later: the payment no check makes is still said', () => {
  const p = new Plan().on(DEC).finish().on('2027-01-02'); p.save('loan', undefined, { name: 'Store card', balance: '600', rate: '12', min: '0', day: 8 });
  const store = p.s.loans.at(-1).id, said = /due Jan.(8|12) isn’t in the plan\. Pay it from what’s left of your Dec.31 check/;
  assert.equal(p.save('loan', 'card', { balance: '0', day: 12 }), '');
  p.on('2027-01-04');
  assert.match(p.save('loan', store, { min: '50' }), said); assert.match(p.save('loan', 'card', { balance: '600' }), said);
  assert.deepEqual([p.save('loan', store, { name: 'Store Visa' }), p.save('loan', 'card', { name: 'Visa' })], ['', ''], 'and only once');
  p.on('2027-01-12'); assert.deepEqual([p.shown(store) < 56000, p.shown('card') < 56000], [true, true], 'it comes off the balance on its day, as was said');
});

test('a loan’s due day that can’t be changed while it is marked as moved: both ways out are named', () => {
  const p = new Plan().tick('loan:car', 24600);
  assert.match(p.try('loan', 'car', { day: 20 }).errors.day, /You marked the one due Jan.10 as moved on your Dec.31 check\. Once that check is finished, or you take that mark back, you can change the day\./);
  p.write({ ['check:' + DEC]: { ticks: { 'loan:car': null } } }); assert.ok(p.try('loan', 'car', { day: 20 }).changes);
});

test('a due day is not moved into the check a loan’s extra payment is already marked on: most of that minimum would be asked for by nobody', () => {
  const p = new Plan().write({ 'loan:student': { extra: 5000 } }).tick('loan:student', 5000);
  assert.match(p.try('loan', 'student', { day: 8 }).errors.day, /You marked its extra payment as moved on your Dec.31 check\. Once that check is finished, or you take that mark back, you can change the day\./);
  assert.ok(p.try('loan', 'student', { day: 25 }).changes, 'another day in the next check’s time is fine');
  assert.match(p.on(DEC).finish().save('loan', 'student', { day: 8 }), /The one due Jan.8 isn’t in the plan/, 'and once it is finished, it is said');
});

test('a minimum the app said to pay by hand is not asked for again when the loan is changed after its day', () => {
  const store = (more = {}) => { const p = new Plan().on(DEC).finish().on('2027-01-02'); p.save('loan', undefined, { name: 'Store card', balance: '600', rate: '12', min: '50', day: 8, ...more }); return [p, p.s.loans.at(-1).id]; };
  const january = (p, id) => p.on(JAN).next.loans.find(l => l.id === id).min;
  for (const [day, next] of [[20, /Feb.20/], [12, /Feb.12/]]) for (const first of [null, { rate: '13' }, { balance: '551' }, { min: '50', name: 'Store Visa' }]) {
    const [p, id] = store(); if (first) p.on('2027-01-09').save('loan', id, first);
    p.on('2027-01-10'); const was = p.shown(id); assert.ok(was < 55200, 'it came off on its day');
    const say = p.save('loan', id, { day }); assert.match(say, /The one due Jan.8 counts as paid\. The next is /); assert.match(say, next);
    assert.equal(january(p, id), 0); assert.ok(p.shown(id) >= was, 'and it came off once');
    assert.equal(E.plan(p.s, 4).checks.flatMap(c => c.loans.find(l => l.id === id).dues.map(E.iso))[0], `2027-02-${day}`);
  }
  // The same for one due before the first check, which the page says to pay from money already there.
  const q = new Plan(); q.write(forms.fresh.adopt(q.s)); q.save('loan', 'car', { name: 'Honda loan', balance: '11240', min: '289', day: 28 });
  assert.match(q.page('next'), /Before this check lands: .*Honda loan.*That comes from money you already have\./);
  assert.match(q.on('2026-12-29').save('loan', 'car', { day: 5 }), /The one due Dec.28 counts as paid\. The next is Feb.5\./); assert.equal(q.next.loans.find(l => l.id === 'car').min, 0);
  // Nothing was paid by hand: corrected before its day, or nothing was due.
  let [p, id] = store(); p.on('2027-01-05'); assert.equal(p.save('loan', id, { day: 20 }), ''); assert.equal(january(p, id), 5000);
  [p, id] = store({ min: '0' }); p.on('2027-01-10'); assert.equal(p.save('loan', id, { min: '50', day: 20 }), ''); assert.equal(january(p, id), 5000);
  [p] = store(); p.save('loan', 'card', { balance: '0', day: 12 }); p.on('2027-01-14'); assert.equal(p.save('loan', 'card', { balance: '600', day: 25 }), ''); assert.equal(january(p, 'card'), 6000);
});

test('a check opened again does not ask for a minimum that is already in the balance typed since', () => {
  for (const typed of [{ balance: '1650' }, { rate: '21.9' }]) {
    const p = new Plan().on(DEC).finish().on('2027-01-02'); assert.match(p.save('loan', 'card', { day: 12 }), /due Jan.12 isn’t in the plan/);
    p.on('2027-01-13').save('loan', 'card', typed); p.on('2027-01-14'); const was = p.shown('card'); if (typed.balance) assert.equal(was, 165000);
    p.reopen(DEC); const line = p.next.loans.find(l => l.id === 'card'); assert.deepEqual([line.min, line.extra], [0, 12500]);
    assert.equal(p.finish().shown('card'), was);
  }
});

test('a balance typed on the very day its minimum is due can have it in it already: the app says what to do if not', () => {
  const said = /The one due Jan.(8|10) isn’t in the plan\. If you haven’t paid it yet, pay it from what’s left of your Dec.31 check and type the new balance\./;
  const p = new Plan().on(DEC); p.save('loan', 'car', { balance: '0' }); p.finish().on('2027-01-08');
  assert.match(p.save('loan', undefined, { name: 'Store card', balance: '600', rate: '12', min: '50', day: 8 }), said); const id = p.s.loans.at(-1).id;
  assert.equal(p.save('loan', id, { balance: '550' }), '', 'typed after paying: that is all'); assert.equal(p.shown(id), 55000);
  assert.match(p.on('2027-01-10').save('loan', 'car', { balance: '500' }), said, 'also for one that is owed on again');
  // A balance typed before that day does not have it in it, so it comes off.
  const q = new Plan().on(DEC).finish().on('2027-01-02'); q.save('loan', undefined, { name: 'Store card', balance: '600', rate: '0', min: '50', day: 20 }); const other = q.s.loans.at(-1).id;
  assert.match(q.on('2027-01-08').save('loan', other, { day: 8 }), /isn’t in the plan\. Pay it from what’s left of your Dec.31 check\.$/); assert.equal(q.shown(other), 55000);
});

test('a due day changed to one that passed before the first check takes nothing off the balance', () => {
  const p = new Plan(); p.write(forms.fresh.adopt(p.s)); p.save('loan', 'car', { balance: '11240', rate: '0', min: '289', day: 18 });
  p.on(DEC).finish().on('2027-01-02'); assert.equal(p.shown('car'), 1124000);
  p.save('loan', 'car', { day: 28 }); assert.equal(p.shown('car'), 1124000);
});

test('a check opened again after the next one was moved can ask for one more minimum: finished again, the balance is the one typed since', () => {
  const p = new Plan(); p.save('loan', 'card', { day: 30 }); p.on(DEC).finish().on(JAN).finish().on('2027-01-28'); p.save('check', p.next.id, { date: '2027-02-01' });
  p.on('2027-02-01').save('loan', 'card', { balance: '1500' });
  p.reopen(JAN); const line = p.next.loans.find(l => l.id === 'card'); assert.deepEqual([line.min, line.extra, line.dues.map(E.iso)], [6000, 12500, ['2027-01-30']]);
  assert.equal(p.finish().shown('card'), 150000);
});

test('a loan without a minimum that gets one later: when the old check is opened again, all it asks for comes off', () => {
  const p = new Plan().on(DEC).finish().on('2027-01-06'); p.save('loan', undefined, { name: 'Family loan', balance: '3200', rate: '0', min: '0', day: 8 }); const id = p.s.loans.at(-1).id;
  p.on('2027-01-13').save('loan', id, { min: '150' }); assert.equal(p.shown(id), 320000);
  p.reopen(DEC); const line = p.next.loans.find(l => l.id === id); assert.equal(line.min, 15000);
  assert.equal(p.finish().shown(id), 320000 - line.min - line.extra);
});
