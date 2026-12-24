import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { randomState, sum, lines } from './random.js';

const GIVES = ['invest', 'extra', 'save', 'trips'];

test('4,000 random plans: every check adds up, nothing is negative, and cuts follow the order', () => {
  let shorts = 0, cuts = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const s = randomState(seed), p = E.plan(s, 8), min = s.settings.minSpend, why = m => `seed ${seed}: ${m}`;
    for (const [i, c] of p.checks.entries()) {
      assert.equal(lines(c), c.amount + c.kept + c.short, why(`check ${i} adds up`));
      assert.ok([c.keep, c.spend, c.short, c.save, c.invest, ...c.loans.flatMap(l => [l.min, l.extra]), ...c.trips.map(t => t.amount), ...Object.values(c.after.loans)].every(x => x >= 0 && Number.isInteger(x)), why('no negative or fractional lines'));
      assert.ok(!(c.short && (c.spend || c.keep && !Object.keys(c.ticks).length)), why('short means nothing to spend or keep'));
      if (i) assert.equal(c.kept, p.checks[i - 1].keep - p.checks[i - 1].short, why('kept money carries over'));
      const asks = [['save', c.save, c.saveAsk, 'save' in c.set || 'save' in c.ticks], ['invest', c.invest, c.investAsk, false], ...c.loans.map(l => ['extra', l.extra, l.ask, l.fixed]), ...c.trips.map(t => ['trips', t.amount, t.ask, t.fixed])], open = asks.filter(a => !a[3]);
      const left = g => sum(open.filter(a => a[0] === g), a => a[1]), cut = g => sum(open.filter(a => a[0] === g), a => a[2] - a[1]);
      assert.ok(asks.every(a => a[1] <= a[2]), why('never more than asked'));
      if (open.some(a => a[1] < a[2])) { cuts++; assert.ok(c.spend < min + 100 + 500, why('no cutting while there is room')); }
      if (c.spend < min) for (const g of GIVES) assert.equal(left(g), 0, why(`${g} gives before spending does`));
      GIVES.forEach((g, k) => { if (cut(g) > 0) for (const h of GIVES.slice(0, k)) assert.equal(left(h), 0, why(`${h} gives before ${g}`)); });
      if (c.short) shorts++;
    }
  }
  assert.ok(shorts > 200 && cuts > 2000, 'both kinds were tested');
});
