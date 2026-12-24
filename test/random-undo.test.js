import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { household, rng, finish, reopen } from './random.js';

test('1,000 ordinary households: numbers typed after a check was finished are still there when it is opened again and finished again', () => {
  let n = 0, rich = 0, poor = 0, more = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const R = rng(seed);
    let s = household(seed), at = 1000;
    for (let i = 0; i < 1 + seed % 3; i++) s = finish(s, E.plan(s, 1).checks[0], at += 10);
    const last = E.records(s).at(-1), now = E.balances(s), typed = {}, funds = {};
    s = {
      ...s,
      loans: s.loans.map(l => { typed[l.id] = Math.round(now.loans[l.id].bal * (.8 + R() * .4)); return { ...l, ...E.typedBalance(s, l, typed[l.id], at + 5) }; }),
      trips: s.trips.map(t => { const fund = funds[t.id] = Math.floor(R() * 300000); typed[t.id] = fund + E.tripCost(t, s.today).spent; return { ...t, saved: typed[t.id], fund, savedAt: at + 5 }; }),       // from nothing to far more than it costs
    };
    for (const l of s.loans) assert.equal(E.balances(s).loans[l.id].bal, typed[l.id], `seed ${seed}: typed is shown`);
    // What else can change before it is opened again: what they earn, whether paydays move for weekends, and money spent on the trip.
    if (R() < .3) s = { ...s, settings: { ...s.settings, pay: s.settings.pay.map((p, i) => i ? p : { ...p, amount: 100000 + Math.floor(R() * 300000) }) } };
    if (R() < .3) s = { ...s, settings: { ...s.settings, weekend: !s.settings.weekend } };
    if (R() < .3) s = { ...s, trips: s.trips.map(t => ({ ...t, spends: { ...t.spends, later: { item: Object.keys(t.items)[0], amount: Math.floor(R() * 60000) } } })) };
    s = reopen(s, last.id, at + 10);
    const again = E.plan(s, 1).checks[0];
    assert.deepEqual([again.id, E.iso(again.date), again.amount], [last.id, last.date, last.amount], `seed ${seed}: the check it was`);
    s = finish(s, again, at + 20);
    const end = E.balances(s);
    for (const [id, x] of Object.entries(typed)) {
      const trip = s.trips.find(t => t.id === id), of = c => c.trips.find(t => t.id === id)?.amount || 0, gave = trip ? of(last) : 0;
      // When paydays stop moving for weekends the next check can land later, so this one now covers a minimum it did not have.
      const paid = last.loans.find(l => l.id === id), pays = again.loans.find(l => l.id === id);
      if (pays && pays.min + pays.extra > 0 && (!paid || paid.dues.join() !== pays.dues.map(E.iso).join())) { more++; continue; }
      // A fund smaller than what that check gave cannot have had it in there: then it comes on top. So does a line that check did not have.
      const top = trip && (!gave || funds[id] < gave) ? of(again) : 0;
      if (gave && funds[id] < gave) poor++; else if (trip && x > E.tripCost(trip, s.today).expected) rich++;
      assert.equal(end.loans[id]?.bal ?? end.trips[id], x + top, `seed ${seed}: ${id}`);
      n++;
    }
  }
  assert.ok(n > 1000 && rich > 50 && poor > 10 && more < 10, `${n} numbers, ${rich} funds with more than the trip needs, ${poor} with less than that check gave, ${more} checks with a payment more`);
});
