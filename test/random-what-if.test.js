import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { randomState, sum, lines } from './random.js';

const d = E.dn;

test('250 random plans: what a dearer trip takes from each line adds up to what it costs', () => {
  let n = 0;
  for (let seed = 1; seed <= 250; seed++) {
    const s = randomState(seed), t = s.trips.find(t => d(t.date) >= s.today); if (!t) continue;
    const w = E.whatIf(s, t.id, 30000); if (w.by == null) continue;
    const at = (more, i) => { const x = { ...s, trips: s.trips.map(y => y.id === t.id ? E.costMore(y, more, 'whatif') : y) }; return E.plan(x, i).checks[i - 1]; }, a = at(0, w.until), b = at(30000, w.until);
    const need = Math.max(0, E.tripCost(E.costMore(t, 30000, 'whatif'), s.today).expected - E.balances(s).trips[t.id]) - Math.max(0, E.tripCost(t, s.today).expected - E.balances(s).trips[t.id]);
    const mins = () => sum(w.lines.filter(l => l.key !== 'trip:' + t.id), l => l.total);
    assert.equal(0 - mins(), need + (b.keep - b.short) - (a.keep - a.short), `seed ${seed}`);
    n++;
  }
  assert.ok(n > 75, `${n} tested`);
});
