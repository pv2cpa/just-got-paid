import { test } from 'node:test';
import assert from 'node:assert/strict';

// A browser with one storage and any number of tabs. A change is announced to every tab but the one that made it.
const heard = new Set();
let memory = new Map(), trouble = null, inside = null;
globalThis.addEventListener = (type, f) => heard.add({ tab: inside, type, f });
globalThis.localStorage = {
  getItem: k => { if (trouble === 'blocked') throw new Error('blocked'); return memory.get(k) ?? null; },
  setItem: (k, v) => { if (trouble) throw new Error(trouble); memory.set(k, String(v)); tell('storage', { key: k }); },
  clear: () => { memory = new Map(); tell('storage', { key: null }); },
};
let asked = 0;
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { persist: async () => { asked++; return true; } } } });
const tell = (type, e = {}, only) => { for (const h of heard) if (h.type === type && h.tab !== inside && (!only || h.tab === only)) h.f(e); };
const { openStore, merge } = await import('../store.js');
const KEY = 'just-got-paid', stored = () => new Map(JSON.parse(memory.get(KEY) || '[]'));

async function tab({ asleep = false } = {}) {
  const t = { shows: 0, elsewhere: 0, status: [] };
  inside = t;
  const s = await openStore({ onDocs: (d, elsewhere) => { t.docs = d; t.shows++; if (elsewhere) t.elsewhere++; }, onStatus: x => t.status.push(x) });
  inside = null;
  if (asleep) for (const h of heard) if (h.tab === t && h.type === 'storage') heard.delete(h);
  for (const k of ['write', 'replace']) t[k] = c => { inside = t; try { s[k](c); } finally { inside = null; } };
  t.get = s.get;
  return t;
}
const fresh = () => { memory = new Map(); heard.clear(); trouble = null; };

test('starts with nothing, says it can save, and writes nothing by itself', async () => {
  fresh(); const t = await tab();
  assert.deepEqual([t.docs.size, t.status, memory.size], [0, ['saved'], 0]);
});

test('what is written is there the next time', async () => {
  fresh(); const t = await tab();
  t.write({ settings: { p: 'a', save: 1 }, 'check:x': { p: 'a', ticks: { car: 5 } } });
  t.write({ settings: { save: 2 }, 'check:x': { ticks: { card: 7 } } });
  assert.deepEqual(t.docs.get('check:x'), { p: 'a', ticks: { car: 5, card: 7 } });
  const later = await tab();
  assert.deepEqual([...later.docs], [['settings', { p: 'a', save: 2 }], ['check:x', { p: 'a', ticks: { car: 5, card: 7 } }]]);
  assert.equal(later.shows, 1);
});

test('null removes, replace replaces the whole document, and neither changes what was handed out before', async () => {
  fresh(); const t = await tab();
  t.write({ a: { x: 1, y: 2 }, b: { x: 1 } }); const before = t.docs;
  t.replace({ a: { z: 3 } }); t.write({ b: null });
  assert.deepEqual([...t.docs], [['a', { z: 3 }]]); assert.deepEqual(t.get('a'), { z: 3 }); assert.deepEqual([...stored()], [['a', { z: 3 }]]);
  assert.deepEqual([...before], [['a', { x: 1, y: 2 }], ['b', { x: 1 }]]);
  const shows = t.shows; t.write({}); assert.equal(t.shows, shows, 'nothing to do');
});

test('two tabs: a change in one shows in the other, and neither writes over the other', async () => {
  fresh(); const one = await tab(), two = await tab();
  one.write({ 'bill:rent': { amount: 100 } });
  assert.equal(two.docs.get('bill:rent').amount, 100);
  two.write({ 'bill:gym': { amount: 30 } }); one.write({ 'bill:rent': { amount: 120 } });
  for (const t of [one, two]) assert.deepEqual([...t.docs], [['bill:rent', { amount: 120 }], ['bill:gym', { amount: 30 }]]);
});

test('a tab that was asleep adds its change to what the other one stored, and catches up when it is looked at again', async () => {
  fresh(); const one = await tab({ asleep: true }), two = await tab();
  one.write({ 'bill:rent': { amount: 100 }, 'bill:old': { amount: 1 } }); two.write({ 'bill:gym': { amount: 30 }, 'bill:old': null });
  assert.equal(one.docs.has('bill:gym'), false);
  one.write({ 'bill:rent': { amount: 120 }, 'bill:old': { amount: 2 } });
  assert.deepEqual([...stored()], [['bill:rent', { amount: 120 }], ['bill:gym', { amount: 30 }]], 'what the other tab removed does not come back in part');
  two.write({ 'bill:gym': { amount: 35 } }); tell('visibilitychange', {}, one);
  assert.equal(one.docs.get('bill:gym').amount, 35);
});

test('a change that came from another tab is marked as such, so the page can take its Undo away', async () => {
  fresh(); const one = await tab(), two = await tab();
  one.write({ 'trip:x': { spends: { a: 5000 } } }); assert.deepEqual([one.elsewhere, two.elsewhere], [0, 1]);
  two.write({ 'trip:x': { spends: { b: 3000 } } }); assert.deepEqual([one.elsewhere, two.elsewhere], [1, 1]);
  assert.deepEqual(one.docs.get('trip:x'), { spends: { a: 5000, b: 3000 } });
  tell('pageshow'); tell('visibilitychange'); assert.deepEqual([one.shows, one.elsewhere], [3, 1], 'nothing new, nothing to draw');
});

test('a page that comes back from the browser’s memory catches up', async () => {
  fresh(); const one = await tab({ asleep: true }), two = await tab();
  two.write({ 'bill:gym': { amount: 30 } }); assert.equal(one.docs.size, 0);
  tell('pageshow', {}, one); assert.deepEqual([one.docs.get('bill:gym').amount, one.elsewhere], [30, 1]);
});

test('everything cleared in one tab is gone from the other as well', async () => {
  fresh(); const one = await tab(), two = await tab(); one.write({ settings: { save: 1 } });
  inside = one; localStorage.clear(); inside = null;
  assert.equal(two.docs.size, 0);
});

test('the browser is asked once to keep the plan, after the first time something was saved', async () => {
  fresh(); asked = 0; const t = await tab(); assert.equal(asked, 0);
  t.write({ settings: { save: 1 } }); t.write({ settings: { save: 2 } }); assert.equal(asked, 1);
});

test('without storage it still works, and says that nothing is kept', async () => {
  fresh(); trouble = 'blocked'; const t = await tab();
  assert.equal(t.status.at(-1), 'nowhere');
  t.write({ settings: { save: 1 } }); t.write({ settings: { invest: 2 } });
  assert.deepEqual(t.docs.get('settings'), { save: 1, invest: 2 }); assert.equal(t.status.at(-1), 'nowhere');
});

test('when storage is full nothing is lost from the page, and it is all stored once there is room', async () => {
  fresh(); const t = await tab();
  t.write({ a: { x: 1 } }); trouble = 'full'; t.write({ a: { x: 2 }, b: { y: 1 } });
  assert.equal(t.status.at(-1), 'nowhere'); assert.deepEqual(t.docs.get('a'), { x: 2 });
  trouble = null; t.write({ c: { z: 1 } });
  assert.equal(t.status.at(-1), 'saved'); assert.deepEqual([...stored()], [['a', { x: 2 }], ['b', { y: 1 }], ['c', { z: 1 }]]);
});

test('something stored that cannot be read, or is no plan, is not written over', async () => {
  for (const what of ['[["settings",{"sa', '{"a":1}', '[[]]', '[{"id":1,"name":"x"}]', '[["bill:x",null]]', '[["bill:x",[1]]]', '7']) {
    fresh(); memory.set(KEY, what); const t = await tab(); assert.equal(t.docs.size, 0, what);
    t.write({ settings: { save: 1 } });
    assert.equal(memory.get(KEY), what); assert.equal(t.status.at(-1), 'nowhere'); assert.equal(t.docs.get('settings').save, 1);
  }
  for (const what of ['', '[]']) { fresh(); memory.set(KEY, what); const t = await tab(); t.write({ settings: { save: 1 } }); assert.equal(t.status.at(-1), 'saved'); assert.equal(stored().size, 1); }
});

test('merging keeps what is not mentioned, and leaves the old one alone', () => {
  const old = { a: 1, n: { x: 1, l: [1, 2] } }, now = merge(old, { n: { y: 2, l: [3] }, a: null });
  assert.deepEqual(now, { a: null, n: { x: 1, y: 2, l: [3] } }); assert.deepEqual(old, { a: 1, n: { x: 1, l: [1, 2] } });
});
