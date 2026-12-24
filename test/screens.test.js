// What the screens say and offer, read from their HTML: no page needed.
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
const count = (h, what) => h.split(what).length - 1, notes = h => [...h.matchAll(/<div class="note-bar"[^>]*><p>(.*?)<\/p>/g)].map(m => text(m[1])), memos = h => count(h.slice(h.lastIndexOf('<div class="memo">')), '<p');
const shut = s => finish({ ...s, today: Math.max(s.today, next(s).date) }, next(s), 1000 + E.records(s).length);

/* ---------- next check ---------- */

test('ticking lines one by one moves nothing: every note stays until the last one', () => {
  for (const make of [s => s, s => { s.settings.invest = 90000; }, s => { s.checks[DEC] = { amount: 180000 }; }, s => { s.settings.minSpend = 80000; }]) {
    let s = edit(make);
    const all = movable(s, next(s)), was = html('next', s);
    for (const r of all.slice(0, -1)) {
      const c = next(s);
      s = { ...s, checks: { ...s.checks, [DEC]: { ...s.checks[DEC], ticks: { ...c.ticks, [r.key]: r.amount }, till: E.iso(c.until) } } };
      const h = html('next', s);
      assert.deepEqual([notes(h), memos(h), count(h, 'class="coupon')], [notes(was), memos(was), count(was, 'class="coupon')], r.key);
    }
  }
});

test('a line that gets less is said once, and only while it is true', () => {
  const tight = edit(s => { s.settings.invest = 90000; });
  assert.match(notes(html('next', tight)).join(), /There isn’t room for every line in full, so some get less for now\. That leaves \$500 to live on\./);
  assert.deepEqual(notes(html('next', sample())), []);
  // Ticked when all of it fitted. Then the next check is moved, and without the tick a minimum would have come out of this one.
  const moved = edit(s => { s.loans[0].day = 17; s.loans[0].extra = 5000; s.checks[DEC] = { ticks: { 'loan:car': 5000 }, till: JAN }; s.checks[JAN] = { date: '2027-01-19' }; });
  assert.deepEqual(notes(html('next', moved)), []);
  const more = edit(s => { s.checks[DEC] = { ticks: { save: 12500 }, till: JAN }; s.settings.save = 15000; });
  assert.deepEqual(notes(html('next', more)), [], 'a larger amount from the next check on is not a lack of room now');
});

test('what is due before a late check lands is said', () => {
  assert.doesNotMatch(page('next', sample()), /Due before this check lands/);
  const s = edit(s => { s.checks[DEC] = { date: '2027-01-04' }; });
  assert.match(page('next', s), /Due before this check lands: Rent \$1,180 on Jan 1\. Pay that from money you already have\./);
  assert.doesNotMatch(page('next', { ...s, today: d('2027-01-02') }), /Due before this check lands/, 'not once that day has passed');
});

test('a finished check cannot be opened again once a loan or trip it paid is gone, and says why', () => {
  const s = shut(sample()), at = { pick: DEC };
  assert.match(html('next', s, at), /data-do="reopen"/);
  const gone = { ...s, loans: s.loans.filter(l => l.id !== 'card') };
  assert.doesNotMatch(html('next', gone, at), /data-do="reopen"/);
  assert.match(page('next', gone, at), /Credit card got money from this check and has been removed since, so this check can’t be opened again\./);
  assert.match(page('next', { ...gone, trips: [] }, at), /Credit card and Disney World got money from this check and have been removed since/);
  assert.match(html('next', { ...s, loans: s.loans.filter(l => l.id !== 'edu') }, at), /data-do="reopen"/, 'the student loan got nothing from it');
});

test('a trip that is fully set aside needs nothing more: it is not over', () => {
  let s = sample();
  for (let i = 0; i < 5; i++) s = shut(s);
  assert.match(page('next', s), /Disney World needs nothing more, so the \$310 it got last time is free again\./);
});

test('a check that has landed while the one before it is open is not called looking ahead', () => {
  const s = { ...sample(), today: d('2027-01-16') };
  assert.match(page('next', s, { pick: JAN }), /You can tick these lines once everything before this check is finished\./);
  assert.match(page('next', sample(), { pick: JAN }), /Looking ahead\./);
});

/* ---------- loans, trips, pay and bills ---------- */

test('Loans says on which check an extra stops fitting, also when the next one has room', () => {
  const s = edit(s => { s.checks[DEC] = { amount: 300000 }; s.loans[2].extra = 30000; }), h = page('loans', s);
  assert.match(h, /(Only \$[\d.,]+ of it fits|None of it fits) on the Jan 15 check/);
  assert.doesNotMatch(page('loans', sample()), /of it fits/);
});

test('a loan nothing goes to, or too little, is never paid off, and the slider is said to show what extra does', () => {
  assert.match(page('loans', edit(s => { s.loans[2].min = 0; s.loans[2].extra = 0; })), /Never paid off Nothing is set to go to it\. Slide to see what paying extra does\./);
  assert.match(page('loans', edit(s => { s.loans[2].min = 1000; s.loans[2].extra = 0; })), /\$10 a month doesn’t cover the interest\. Slide to see what paying extra does\./);
});

test('what a dearer trip takes after they have left is said to come after', () => {
  const s = edit(s => { s.trips[0].date = '2027-01-10'; });
  assert.match(page('trips', s), /It doesn’t all fit\. You’d still be \$[\d,]+ short on Jan 10\. Your checks after that, up to [A-Z][a-z]+ \d+, make up the rest\./);
});

test('Trips counts the checks that really give something, and from when', () => {
  assert.match(page('trips', sample()), /\$310 from each of the next 5 checks/);
  const later = edit(s => { s.checks[DEC] = { set: { 'trip:dis': 0 } }; });
  assert.match(page('trips', later), /from each of 4 checks, starting Jan 15/);
});

test('Coming up starts today, and a bill moved after it was paid shows when it is next due', () => {
  const late = page('bills', { ...sample(), today: d('2027-01-05') });
  assert.match(late, /Coming up Friday, Jan 15/);
  const s = shut(edit(s => { s.bills.push({ id: 'tax', name: 'Tax', amount: 20000, day: 10, every: 6, month: 1 }); })), moved = { ...s, bills: s.bills.map(b => b.id === 'tax' ? { ...b, day: 28 } : b) };
  assert.match(page('bills', moved), /Tax Every 6 months, next Jul 28/);
});
