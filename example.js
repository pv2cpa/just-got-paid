// Made-up numbers to look around with, dated around today. Loaded only when someone asks for them.
import * as E from './engine.js';

export function example(today, now) {
  const settings = { example: true, pay: [{ day: 15, amount: 214000 }, { day: 31, amount: 214000 }], weekend: true, minSpend: 50000, save: 12500, invest: 5000, held: 0, heldAt: 0 };
  const bill = (name, amount, day) => ({ name, amount, day, every: 1, month: 1 });
  const docs = {
    'bill:rent': bill('Rent', 118000, 1), 'bill:streaming': bill('Streaming', 2800, 5), 'bill:electric': bill('Electric', 9500, 8),
    'bill:internet': bill('Internet', 6000, 12), 'bill:phone': bill('Phone', 4500, 18), 'bill:insurance': bill('Car insurance', 11200, 20),
  };

  // Two checks are already finished, with the real rules, so the next one starts with the right money kept for rent and set aside for the trip.
  const [before, last, ...next] = E.slotsNear({ settings, checks: {} }, today - 1, 2, 6);
  settings.start = before.id;
  const loan = (name, balance, rate, min, day, extra, order) => ({ name, balance, asOf: E.iso(last.date), at: now, rate, min, day, extra, order });
  Object.assign(docs, { 'loan:car': loan('Car loan', 835000, 7.2, 24600, 10, 0, 1), 'loan:student': loan('Student loan', 1420000, 5.5, 16800, 21, 0, 2), 'loan:card': loan('Credit card', 190000, 22.9, 6000, 25, 12500, 3) });

  // The trip leaves on the Saturday after five more checks.
  let leave = next[5].date - 1;
  while ((leave + 4) % 7 !== 6) leave--;
  const back = days => E.iso(today - days);
  docs['trip:disney'] = {
    name: 'Disney World', date: E.iso(leave), saved: 79000, savedAt: now - 5000,
    items: { fly: { name: 'Flights', planned: 64000, paid: true, order: 0 }, stay: { name: 'Hotel', planned: 98000, order: 1 }, park: { name: 'Park tickets', planned: 62000, order: 2 }, food: { name: 'Food and extras', planned: 41000, order: 3 } },
    spends: { a1: { item: 'fly', amount: 64000, note: 'Two round trips', date: back(34) }, a2: { item: 'stay', amount: 20000, note: 'Deposit, rest at check-in', date: back(22) } },
  };

  const list = kind => Object.entries(docs).filter(([id]) => id.startsWith(kind + ':')).map(([id, d]) => ({ ...d, id: id.slice(kind.length + 1) }));
  let state = { today, settings, bills: list('bill'), loans: list('loan'), trips: [], checks: {} };
  for (const c of [before, last]) {
    if (c === last) state = { ...state, trips: list('trip') };
    const done = E.recordOf(E.plan(state, 1).checks[0], now - 5000 + (c === last ? 1 : 0));
    state = { ...state, checks: { ...state.checks, [c.id]: { done } } };
    docs['check:' + c.id] = { done };
  }
  return { ...docs, settings };          // settings last: it switches the plan over once everything else is in place
}
