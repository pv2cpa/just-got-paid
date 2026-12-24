// Mistakes found on the screens: each of these was wrong once.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';
import { screens, movable } from '../screens.js';
import { sample } from './sample.js';
import { finish } from './random.js';

mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-24T12:00:00').getTime() });                          // a date far from today is shown with its year

const d = E.dn, DEC = '2026-12-31', JAN = '2027-01-15', edit = f => { const s = sample(); f(s); return s; }, next = s => E.plan(s, 1).checks[0];
const html = (tab, s, ui = {}) => screens[tab]({ s, status: 'saved', now: s.today, ui: { pick: null, play: {}, more: {}, rip: null, ...ui } });
const text = h => h.replace(/<[^>]+>/g, ' ').replaceAll('\u00a0', ' ').replace(/\s+/g, ' ').trim(), page = (...a) => text(html(...a));
const shut = s => finish({ ...s, today: Math.max(s.today, next(s).date) }, next(s), 1000 + E.records(s).length);

test('ticking a line keeps the note on it, so that nothing below it moves up', () => {
  const note = (s, key) => text(html('next', s).split(`data-k="${key}"`)[1].split('class="paper slip"')[1].split('</li>')[0].replace(/^[^>]*>/, ''));
  for (const amount of [180000, 195000, 200000, 205000]) {
    let s = edit(s => { s.checks[DEC] = { amount }; });
    for (const r of movable(s, next(s)).slice(0, -1)) {
      const c = next(s), was = note(s, r.key);
      s = { ...s, checks: { ...s.checks, [DEC]: { ...s.checks[DEC], ticks: { ...c.ticks, [r.key]: r.amount }, till: E.iso(c.until) } } };
      assert.equal(note(s, r.key), was, `${r.key} of a check of ${amount / 100}`);
    }
  }
});

test('a bill a finished check keeps the money for is still next on the day it is due', () => {
  const s = every => shut(shut(edit(s => { s.bills.push({ id: 'home', name: 'Home insurance', amount: 67200, day: 20, every, month: 1 }); })));        // the Jan 15 check keeps it
  const on = (every, day) => page('bills', { ...s(every), today: d(day) }).match(/Home insurance (?:Every 6 months|Once a year), next (\w+ \d+(?:, \d+)?)/)[1];
  assert.deepEqual([on(6, '2027-01-15'), on(6, '2027-01-20'), on(6, '2027-01-21')], ['Jan 20', 'Jan 20', 'Jul 20']);
  assert.deepEqual([on(12, '2027-01-15'), on(12, '2027-01-20'), on(12, '2027-01-21')], ['Jan 20', 'Jan 20', 'Jan 20, 2028']);
});

test('a loan that is done frees what it really got in a month, not more', () => {
  const said = extra => {
    let s = edit(s => { s.loans[2].extra = extra; }); const got = [];
    for (let i = 0; i < 30; i++) { const m = page('next', s).match(/Credit card is done, so \$([\d,.]+) a month is free again/); if (m) return { said: Number(m[1].replace(',', '')) * 100, got }; got.push(next(s).loans.find(l => l.id === 'card').extra); s = shut(s); }
  };
  assert.equal(said(12500).said, 6000 + 2 * 12500, 'all of it fitted');
  const { said: much, got } = said(90000), months = got.map((x, i) => x + (got[i + 1] || 0));
  assert.ok(Math.max(...got) < 90000, 'not all of it fits'); assert.ok(much <= 6000 + Math.max(...months), `${much} said, ${got} given`); assert.ok(much > 6000);
});

test('what comes after a trip that costs more counts what another trip gave for it', () => {
  const s = minSpend => edit(s => { s.settings.minSpend = minSpend; s.trips.push({ id: 'lake', name: 'Lake house', date: '2027-06-19', saved: 0, savedAt: 100, items: { a: { name: 'Hotel', planned: 120000, order: 1 } }, spends: {} }); });
  const after = s => page('trips', s, { more: { dis: 30000 } }).match(/It’s covered by your [^.]*\. After that, ([^.]*)\./)[1];
  assert.equal(after(s(75000)), 'Lake house still needs the $300 it gave');
  assert.equal(after(s(50000)), 'everything goes back to normal');
});

test('"none of it fits on any of your checks" is not said while the next check does pay it', () => {
  const s = more => edit(s => { s.trips = []; s.settings.save = 80000; s.loans[2].extra = 30000; if (more) s.checks[DEC] = more; }), extra = s => E.plan(s, 8).checks.map(c => c.loans.find(l => l.id === 'card')?.extra || 0);
  assert.deepEqual(extra(s({ amount: 265000 })), [30000, 0, 0, 0, 0, 0, 0, 0]); assert.deepEqual(extra(s()), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.match(page('loans', s({ amount: 265000 })), /None of it fits on the Jan 15 check or any after it\./);
  assert.match(page('loans', s({ amount: 265000, ticks: { 'loan:card': 30000 }, till: JAN })), /None of it fits on the Jan 15 check or any after it\./, 'nor once it is ticked');
  assert.match(page('loans', s()), /None of it fits on any of your checks\./);
});
