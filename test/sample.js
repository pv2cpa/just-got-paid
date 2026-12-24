// The worked example from the plan rules, as of Thu 2026-12-24.
export const sample = () => ({
  today: 20811,          // 2026-12-24
  settings: {
    pay: [{ day: 15, amount: 214000 }, { day: 31, amount: 214000 }], weekend: true, start: '2026-12-15',
    minSpend: 50000, save: 12500, invest: 5000, held: 0, heldAt: 0,
  },
  bills: [
    { id: 'rent', name: 'Rent', amount: 118000, day: 1 }, { id: 'tv', name: 'Streaming', amount: 2800, day: 5 },
    { id: 'power', name: 'Electric', amount: 9500, day: 8 }, { id: 'net', name: 'Internet', amount: 6000, day: 12 },
    { id: 'phone', name: 'Phone', amount: 4500, day: 18 }, { id: 'ins', name: 'Car insurance', amount: 11200, day: 20 },
  ],
  loans: [
    { id: 'car', name: 'Car loan', balance: 835000, asOf: '2026-12-15', at: 100, rate: 7.2, min: 24600, day: 10, extra: 0 },
    { id: 'edu', name: 'Student loan', balance: 1420000, asOf: '2026-12-15', at: 100, rate: 5.5, min: 16800, day: 21, extra: 0 },
    { id: 'card', name: 'Credit card', balance: 190000, asOf: '2026-12-15', at: 100, rate: 22.9, min: 6000, day: 25, extra: 12500 },
  ],
  trips: [{
    id: 'dis', name: 'Disney World', date: '2027-03-13', saved: 110000, savedAt: 100,
    items: { a: { name: 'Flights', planned: 64000, paid: true, order: 1 }, b: { name: 'Hotel', planned: 98000, order: 2 }, c: { name: 'Park tickets', planned: 62000, order: 3 }, d: { name: 'Food and extras', planned: 41000, order: 4 } },
    spends: { x: { item: 'a', amount: 64000, date: '2026-11-20' }, y: { item: 'b', amount: 20000, date: '2026-12-02' } },
  }],
  checks: { '2026-12-15': { done: { at: 50, date: '2026-12-15', until: '2026-12-31', amount: 214000, held: 61200, bills: [], trips: [], save: 0, invest: 0,
    loans: [{ id: 'edu', name: 'Student loan', dues: ['2026-12-21'], min: 16800, extra: 0 }, { id: 'card', name: 'Credit card', dues: ['2026-12-25'], min: 6000, extra: 12500 }] } } },
});
