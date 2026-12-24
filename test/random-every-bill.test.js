import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { rng, randomState, finish } from './random.js';

const d = E.dn;

test('1,000 random stories of moved paydays, finished checks and new schedules: every bill is covered once', () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const R = rng(seed), int = (a, b) => a + Math.floor(R() * (b - a + 1));
    let s = { ...randomState(seed), trips: [], loans: [] }, clock = 1000;
    s.bills = [{ id: 'm', name: 'M', amount: 100, day: int(1, 31) }, { id: 'q', name: 'Q', amount: 100, day: int(1, 31), every: 3, month: int(1, 12) }, { id: 'n', name: 'N', amount: 100, day: int(1, 31) }];
    s.checks = Object.fromEntries(Object.entries(s.checks).map(([id, c]) => [id, { date: c.date }]));
    let begins = null;
    for (let step = 0; step < 14; step++) {
      const [c, next] = E.openSlots(s, 2);
      if (R() < .3) s = { ...s, checks: { ...s.checks, [c.id]: { ...s.checks[c.id], date: E.iso(c.date + int(-8, 12)) } } };
      if (R() < .1) {
        const before = s;
        const a = int(1, 20), pay = [{ day: a, amount: 100000 }, { day: int(a + 1, 31), amount: 100000 }], t = { ...s, settings: { ...s.settings, pay } }, near = E.slotsNear(t, c.date, 3, 4).filter(x => !s.checks[x.id]?.done);
        s = { ...t, settings: { ...t.settings, start: near.sort((x, y) => Math.abs(x.date - next.date) - Math.abs(y.date - next.date))[0].id } };
        const now = E.openSlots(before, 1)[0];
        if (R() < .5 && !E.onSchedule(s, now.id) && !s.checks[now.id]?.own) s.checks = { ...s.checks, [now.id]: { ...s.checks[now.id], own: { date: E.iso(now.usualDate), amount: now.usual } } };       // it had ticks, so it stays
      }
      const [now] = E.plan(s, 1).checks;
      begins ??= now.from;
      s = finish(s, now, clock++);
    }
    const recs = E.records(s), ends = d(recs.at(-1).until), got = recs.flatMap(r => r.bills.map(b => b.id + ' ' + b.due)).sort(), want = s.bills.flatMap(b => E.dueDates(b, begins, ends).map(n => b.id + ' ' + E.iso(n))).sort();
    assert.deepEqual(got, want, `seed ${seed}`);
  }
});
