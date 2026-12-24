import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { randomState, sum } from './random.js';

const d = E.dn;

test('1,000 random plans: no check comes up short if keeping money back could have prevented it', () => {
  let could = 0, not = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const s = randomState(seed); for (const c of Object.values(s.checks)) { c.set = {}; c.ticks = {}; }
    const p = E.plan(s, 20).checks, only = E.plan({ ...s, trips: [], loans: s.loans.map(l => ({ ...l, extra: 0 })), settings: { ...s.settings, save: 0, invest: 0, minSpend: 0 } }, 44).checks;
    let running = only[0].kept, ok = E.plan(s, 1).typical > 0;      // when bills outrun pay on average, running short is only a matter of time
    for (const c of only) { running += Math.min(c.amount, c.usual) - c.billsTotal - sum(c.loans, l => l.min); if (running < 0) ok = false; }
    if (!ok) { not++; continue; }
    could++;
    const bad = p.find(c => c.short > 0);
    assert.ok(!bad, `seed ${seed}: ${bad && E.iso(bad.date)} is ${bad?.short} short`);
  }
  assert.ok(could > 300 && not > 25, `${could} could be covered, ${not} could not`);
});
