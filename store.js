// Where the plan is kept: in this browser, on this device. Nothing is sent anywhere.
//
// One small document per thing: "settings", "bill:x", "loan:x", "trip:x", "check:2027-01-15". Every one carries `p`, the plan it
// belongs to; settings.p says which plan is in use, so starting over is a single write.

const KEY = 'just-got-paid';
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

// Fields merge into what is there, nested objects included; anything else replaces the field.
export function merge(old, patch) {
  const out = { ...old };
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  return out;
}

export async function openStore({ onDocs, onStatus }) {
  let docs = new Map(), text = null, unreadable = false, asked = false;       // text: what is stored, as far as this tab knows

  // The app can be open in another tab as well, so what is stored may be newer than what is shown here.
  function read() {
    const now = localStorage.getItem(KEY);
    if (now === text) return false;
    const list = JSON.parse(now || '[]');
    if (!Array.isArray(list) || !list.every(x => typeof x?.[0] === 'string' && isObj(x[1]))) throw new Error('not a plan');
    docs = new Map(list); text = now;
    return true;
  }
  const refresh = () => { try { if (!unreadable && read()) onDocs(docs, true); } catch {} };      // true: this came from another tab

  function change(changes, whole) {
    const had = docs;
    if (!Object.keys(changes).length) return;
    try { if (!unreadable) read(); } catch {}
    docs = new Map(docs);
    for (const [id, c] of Object.entries(changes)) {
      if (c === null) docs.delete(id);
      else if (whole) docs.set(id, c);
      else if (docs.has(id) || !had.has(id)) docs.set(id, merge(docs.get(id) || {}, c));       // otherwise it was removed in the other tab: let it go
    }
    onDocs(docs);
    try {
      if (unreadable) throw 0;                                                 // what is there already is not written over
      const now = JSON.stringify([...docs]);
      localStorage.setItem(KEY, now); text = now;
      onStatus('saved');
      if (!asked) { asked = true; globalThis.navigator?.storage?.persist?.()?.catch?.(() => {}); }       // ask the browser not to clear this when it runs low on space
    } catch { onStatus('nowhere'); }
  }

  let where = 'saved';
  try { read(); } catch { where = 'nowhere'; try { unreadable = localStorage.getItem(KEY) !== null; } catch {} }
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) refresh(); });
  for (const e of ['pageshow', 'visibilitychange']) addEventListener(e, refresh);
  onDocs(docs); onStatus(where);

  return {
    get: id => docs.get(id),
    write: changes => change(changes, false),      // { id: some fields | null to remove it }; an id that is not there yet is made
    replace: changes => change(changes, true),     // the same, but each document is replaced whole
  };
}
