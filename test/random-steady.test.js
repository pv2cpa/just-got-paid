import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { household } from './random.js';

test('600 ordinary households: spending money does not leap up on one check and back down on the next', () => {
  let n = 0, leaps = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const s = household(seed), p = E.plan(s, 26), c = p.checks;
    if (p.typical < s.settings.minSpend || c.some(x => x.short)) continue;      // a bill nothing can cover is another story
    n++;
    for (let i = 1; i < 25; i++) {
      const same = c[i].loans.length === c[i - 1].loans.length && c[i].loans.length === c[i + 1].loans.length, leap = c[i].free - Math.max(c[i - 1].free, c[i + 1].free);
      if (!same || leap <= 3000) continue;
      leaps++;
      assert.ok(leap < 25000, `seed ${seed}, check ${i}: ${leap / 100} more than the ones around it`);
    }
  }
  assert.ok(n > 500 && leaps < n * .05, `${leaps} leaps in ${n} households`);
});
