import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { randomState, finish } from './random.js';

test('2,000 random plans: finishing a check gives exactly the plan that was shown', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    let s = randomState(seed);
    const shown = E.plan(s, 7).checks;
    for (let i = 0; i < 3; i++) s = finish(s, E.plan(s, 1).checks[0], 1000 + i);
    const later = E.plan(s, 4).checks, pick = c => [c.id, c.kept, c.billsTotal, c.loans.map(l => [l.id, l.min, l.extra]), c.trips.filter(t => t.amount).map(t => [t.id, t.amount]), c.save, c.invest, c.keep, c.spend, c.short];
    for (let i = 0; i < 4; i++) assert.deepEqual(pick(later[i]), pick(shown[i + 3]), `seed ${seed}, check ${i + 3}`);
  }
});
