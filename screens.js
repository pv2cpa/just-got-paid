// What each tab looks like. Every function takes the current view and returns HTML; app.js puts it on the page.
import * as E from './engine.js';
import { forms, arg, effect, standing, keptFor } from './forms.js';
import { esc, usd, about, plain, words, day, monthDay, longDay, weekday, month, nth, many, list } from './ui.js';

const opens = (form, a, more = '') => `type="button" data-do="open" data-form="${form}"${a === undefined ? '' : ` data-arg="${arg(a)}"`} ${more}`;
const svg = (size, body, cls) => `<svg class="${cls}" viewBox="0 0 ${size}" aria-hidden="true">${body}</svg>`;
const chev = svg('8 14', '<path d="M1 1l6 6-6 6"/>', 'chev'), ring = svg('26 26', '<circle cx="13" cy="13" r="12"/><path d="M7.5 13.4l3.8 3.9 7.2-8.2"/>', 'ring');
const plus = svg('16 16', '<path d="M2 8h12M8 2v12"/>', 'sign'), minus = svg('16 16', '<path d="M2 8h12"/>', 'sign'), cross = svg('16 16', '<path d="M2.5 2.5l11 11M13.5 2.5l-11 11"/>', 'sign'), tick = svg('14 12', '<path d="M1.5 6.5l3.5 3.5 7-8"/>', 'tick');
const lace = '<i class="engrave" aria-hidden="true"></i>';
const hero = (text, tag = 'strong') => `<${tag} class="money hero" style="--n:${text.length}">${text}</${tag}>`;       // shrinks to fit its length
const dn = E.dn;

// Plans are worked out once per change, not once per drawing.
const cache = new WeakMap();
const memo = (s, k, make) => { const m = cache.get(s) || cache.set(s, {}).get(s); return k in m ? m[k] : m[k] = make(); };
const planned = s => memo(s, 'plan', () => E.plan(s, E.reach(s)));
const whole = s => memo(s, 'whole', () => E.plan(s, E.reach(s), { untilLoansEnd: true }));                     // the same, followed until the last loan is gone
const current = s => memo(s, 'current', () => standing(s));

// Each loan keeps its own paper, whatever order they are shown in.
const PAPERS = ['canary', 'lilac', 'pink', 'peach'];
const paperOf = (s, id) => PAPERS[Math.max(0, s.loans.findIndex(l => l.id === id)) % PAPERS.length];

export const screens = {};

/* ---------- next check ---------- */

// A finished check, read back from its record in the same shape as a planned one.
const bill = b => b && { ...b, due: dn(b.due), ...(b.also && { also: bill(b.also) }) };
const fromRecord = r => ({ ...r, date: dn(r.date), until: dn(r.until), billsTotal: r.bills.reduce((t, b) => t + b.amount, 0), bills: r.bills.map(bill), loans: r.loans.map(l => ({ ...l, dues: l.dues.map(dn) })), keepFor: bill(r.keepFor), ticks: {} });

// The check in hand as it would be with nothing ticked.
const unticked = (s, c) => Object.keys(c.ticks).length ? memo(s, 'bare' + c.id, () => E.plan({ ...s, checks: { ...s.checks, [c.id]: { ...s.checks[c.id], ticks: {} } } }, 1).checks[0]) : c;

// The lines of a check that mean moving money: what to put toward each loan, trip, savings and investing.
export function lines(s, c, mode = 'now') {
  if (mode === 'now') {                                                                                        // a ticked line still says it gets less than usual: shorter, it would move the lines below it under the thumb
    const was = unticked(s, c), asked = kind => c[kind].map(x => ({ ...x, ask: was[kind].find(y => y.id === x.id)?.ask ?? x.ask }));
    c = { ...c, loans: asked('loans'), trips: asked('trips'), saveAsk: was.saveAsk, investAsk: was.investAsk };
  }
  const rows = [], add = (key, paper, name, amount, notes) => rows.push({ key, paper, name, amount, note: notes.filter(Boolean).join(', ') });
  const cut = (got, ask, than = 'usual') => mode === 'done' || got >= ask ? '' : got ? `${usd(ask - got)} less than ${than}` : 'Paused this time';
  // Why a trip gets this: the day its money is needed, or what is still to be made up once they have left.
  const leaves = t => {
    const trip = s.trips.find(x => x.id === t.id), on = trip && dn(trip.date), by = trip && E.deadline(trip, c.date);
    return !trip ? '' : s.today > on ? c.date > on ? 'Covers what wasn’t set aside' : `Left ${day(on)}` : `${by < on ? 'Needed by' : 'Leaves'} ${day(by)}${t.checks ? `, ${many(t.checks, 'check')} to go` : t.checks === 0 ? ', before this check lands' : ''}`;
  };
  for (const l of c.loans) {
    if (!l.min && !l.extra && !l.ask) continue;
    const due = l.dues.length ? `due ${list(l.dues.map(day))}` : '', gone = c.after?.loans[l.id] === 0, less = mode !== 'done' && !gone && l.extra < l.ask;
    add('loan:' + l.id, paperOf(s, l.id), l.name, l.min + l.extra, !l.min ? [l.extra && 'extra payment', gone ? 'pays it off' : cut(l.extra, l.ask)]
      : [l.extra ? `${usd(l.min)} ${due} + ${usd(l.extra)} extra${less ? ` (${usd(l.ask - l.extra)} less than usual)` : ''}` : due, gone ? 'pays it off' : less && !l.extra && 'no extra on this check']);
  }
  for (const t of c.trips) add('trip:' + t.id, 'gold', t.name, t.amount, [cut(t.amount, t.ask, 'it needs') || leaves(t)]);
  add('save', 'green', 'Savings', c.save, [cut(c.save, c.saveAsk)]);
  const dear = mode !== 'done' && !c.investAsk && !s.settings.invest && s.loans.find(l => l.id === memo(s, 'dear', () => E.suggest(s).dear) && c.after.loans[l.id] > 0);
  add('invest', 'leaf', 'Investing', c.invest, [cut(c.invest, c.investAsk), dear && `waits until ${dear.name} is paid off`]);
  return rows;
}
export const movable = (s, c) => lines(s, c).filter(r => r.amount > 0);

const formOf = (key, id) => { const [kind, x] = key.split(':'); return kind === 'loan' ? opens('extra', { loan: x, id }) : kind === 'trip' ? opens('fund', { trip: x, id }) : opens('goal', { key, id }); };

// One tear-off coupon: a stub to tick, and a slip that tears away once the money has moved.
function coupon(r, i, { c, mode, rip }) {
  const torn = mode === 'done' ? r.amount > 0 : mode === 'now' && c.ticks[r.key] != null, now = torn && rip?.id === c.id && rip.keys.includes(r.key), can = mode === 'now' && r.amount > 0;
  const sum = `<span class="money">${usd(r.amount)}</span>`, what = `<span class="what">${esc(r.name)}${r.note ? ` <small${r.note.length < 15 ? ' class="in"' : ''}>${esc(r.note)}</small>` : ''}</span>`, open = mode === 'now' ? formOf(r.key, c.id) : '', tag = open ? 'button' : 'div', stub = can ? 'button' : 'span';
  return `<li class="coupon ${r.paper}${torn ? ' torn' : ''}${torn && !now ? ' still' : ''}${can ? ' can' : ''}" data-k="${esc(r.key)}"${can ? ` data-key="${esc(r.key)}" data-id="${c.id}"` : ''} style="--i:${now ? rip.keys.indexOf(r.key) : 0}${now && rip.from ? `;--from:${rip.from}` : ''}">
    ${can || torn ? `<${tag} class="gap" ${open}${torn ? '' : ' inert'}><i class="side"></i><span class="what">${esc(r.name)} <small class="in">moved</small></span>${sum}${open ? chev : ''}</${tag}>` : ''}
    <${stub} class="paper stub"${can ? ` type="button" data-do="tick" data-id="${c.id}" data-key="${esc(r.key)}" aria-pressed="${torn}" aria-label="${esc(r.name)}, ${usd(r.amount)}, moved"` : ''}>${can || torn ? ring : ''}</${stub}>
    <${tag} class="paper slip" ${open}${torn ? ' inert' : ''}>${what}${sum}${open ? chev : ''}</${tag}>
  </li>`;
}

// What stays in checking: this check's bills, and what a heavier check will need.
function stays(c, mode) {
  const bills = c.bills.filter(b => b.amount > 0), big = [...bills].sort((a, b) => b.amount - a.amount)[0], rows = [];
  rows.push([bills.length ? `Bills before ${day(c.until)}` : `No bills before ${day(c.until)}`, big ? `${esc(big.name)}${bills.length > 1 ? ` + ${bills.length - 1} more` : ''}. Stays in checking.` : '', c.billsTotal, 'dues']);
  const f = keptFor(c);
  if (c.keep) rows.push([f.length ? `Keep for ${list(f.map(x => esc(x.name)))}` : 'Keep for later bills', `${f.length ? `Due ${list([...new Set(f.map(x => day(x.due)))])}. ` : ''}Stays in checking.`, c.keep, 'keep']);
  return `<ul class="stays">${rows.map(([name, note, amount, form]) => { const tag = mode === 'now' ? 'button' : 'div'; return `<li data-k="${form}"><${tag} class="paper white stay" ${mode === 'now' ? opens(form, c.id) : ''}><span class="what">${name}${note ? ` <small>${note}</small>` : ''}</span><span class="money">${usd(amount)}</span>${mode === 'now' ? chev : ''}</${tag}></li>`; }).join('')}</ul>`;
}

const landing = (d, now) => d === now ? 'Lands today' : d === now - 1 ? 'Landed yesterday' : d < now ? now - d < 7 ? `Landed ${weekday(d)}` : `Landed ${many(now - d, 'day')} ago` : d === now + 1 ? 'Lands tomorrow' : d - now > 330 ? `Lands ${longDay(d)}` : `Lands ${weekday(d)}, in ${many(d - now, 'day')}`;
const note = (key, text, ...buttons) => `<div class="note-bar" data-k="${key}"><p>${text}</p>${buttons.length ? `<div>${buttons.map(([label, more]) => `<button ${more}>${label}</button>`).join('')}</div>` : ''}</div>`;
const act = (name, more = '') => `type="button" data-do="${name}" ${more}`;

// Where the extra of a bigger check goes: its lines next to those it would have at the usual amount, with nothing chosen or ticked just for it.
const bigger = (s, c) => memo(s, 'bigger' + c.id, () => {
  const mine = s.checks[c.id] || {}, set = Object.fromEntries(Object.entries(mine.set || {}).filter(([key]) => key.startsWith('bill:')));
  const was = E.plan({ ...s, checks: { ...s.checks, [c.id]: { ...mine, amount: null, set, ticks: {} } } }, 1).checks[0], more = E.lineDiff(s, was, c).filter(l => l.to > l.from && l.to > 0), names = more.filter(l => l.key !== 'spend').map(l => esc(l.name));
  return { spare: c.spend - was.spend >= c.amount - c.usual - 100, to: [was.short && 'what’s due', c.keep > was.keep && `what’s kept for ${list(keptFor(c).map(x => esc(x.name))) || 'later bills'}`, ...names, more.length > names.length && 'Left to spend'].filter(Boolean) };
});

// At most two short notes, the most pressing first.
function notes({ s, now }, p, c, mode, landed) {
  const out = [], S = s.settings, at = p.checks.indexOf(c), older = landed.slice(0, -1);
  if (older.length && c === landed.at(-1)) out.push(note('older', `Did you finish the ${older.length > 3 ? `splits from ${day(older[0].date)} to ${day(older.at(-1).date)}` : `${list(older.map(x => day(x.date)))} split${older.length > 1 ? 's' : ''}`}?`, ['Yes, all of it', act('caught', 'data-all="1"')], ['No', act('caught')]));
  if (mode !== 'now') return out.join('');
  const due = c.billsTotal + c.loans.reduce((t, l) => t + l.min, 0), size = c.amount - c.usual, t = E.trouble(s, p);
  if (!p.now.known && p.evenKept > 0) out.push(note('kept', `${usd(due)} is due before ${day(c.until)}. Do you already have some of that?`, ['Yes, some', opens('kept', c.id)], ['No', act('none')]));
  if (p.typical < S.minSpend) {
    const far = memo(s, 'far', () => E.plan(s, E.reach(s) + 26)).checks, eases = p.checks.find((x, i) => i && far.slice(i).every(y => y.spend >= S.minSpend));             // a loan that ends can close the gap by itself
    out.push(note('gap', `${p.typical > 0 ? `After bills and loan minimums, a usual check has ${about(p.typical)} left. You said everyday things take ${usd(S.minSpend)}.` : `Bills and loan minimums come to more than your pay, by about ${about(-p.typical)} a check.`} ${eases ? `From ${day(eases.date)} on there’s enough.` : `No split closes that gap: a bill, ${p.typical > 0 ? 'the everyday amount ' : ''}or your pay has to change.`}`));
  }
  else if (t) out.push(t.trip ? note('trouble', `At this pace ${esc(t.trip)} will be ${usd(t.amount)} short on ${day(t.date)}.`, ['See the trip', act('go', 'data-tab="trips"')]) : note('trouble', `Heads up: the ${day(t.date)} check won’t cover everything due. It’s ${usd(t.amount)} short.`, ['See that check', act('pick', `data-id="${p.checks.find(x => x.date === t.date && x.short)?.id}"`)]));
  // Lines that get less than they ask for. Judged as they were before anything was ticked, so that a tick does not take the note away and move the lines under the thumb.
  const asks = x => new Map([['save', x.save, x.saveAsk], ['invest', x.invest, x.investAsk], ...x.loans.map(l => [l.id, l.extra, l.ask]), ...x.trips.map(t => [t.id, t.amount, t.ask])].map(([key, got, ask]) => [key, { got, ask }]));
  const bare = unticked(s, c), gets = asks(c);
  const cut = [...asks(bare)].some(([key, x]) => x.got < x.ask && gets.get(key)?.got < x.ask), lives = c.spend ? ` That leaves ${usd(c.spend)} to live on.` : '';
  const f = E.freed(s, c), loose = c.spend - S.minSpend;                                                      // what is left over once everyday money is covered
  if (c.short) out.push(note('cut', `This check is ${usd(c.short)} short of what’s due, so nothing else gets any of it.`));
  else if (size > 0) { const { spare, to } = bigger(s, c); out.push(note('size', `${usd(size)} more than usual. ${spare ? 'It’s in Left to spend. Tap a line to send some there.' : `It goes to ${list(to)}.${lives}`}`)); }
  else if (cut && p.typical >= S.minSpend) out.push(note('cut', `${size ? `${usd(-size)} less than usual, so some lines are smaller this time.` : 'There isn’t room for every line in full, so some get less for now.'}${lives}`));
  else if (size < 0) out.push(note('size', `${usd(-size)} less than usual.`));
  if (f.length) out.push(note('freed', `${f.map(x => `${esc(x.name)} ${x.loan ? 'is done' : 'needs nothing more'}, so ${x.loan ? `${usd(x.amount)} a month` : `the ${usd(x.amount)} it got last time`} is free again.`).join(' ')}${loose >= f.reduce((t, x) => t + (x.per === 'check' ? x.amount : x.amount / 2), 0) ? ' It’s in Left to spend for now.' : ''}`, ['See a new split', opens('suggest')]));
  if (S.isNew && !out.length) out.push(note('new', 'This is a place to start. Tap any line to change it.', ['OK', act('settle')]));
  return out.slice(0, 2).join('');
}

screens.next = view => {
  const { s, ui, now } = view, S = s.settings, p = planned(s), open = p.checks, past = E.records(s).at(-1), landed = open.filter(x => x.date <= now);
  const done = past && ui.pick === past.id ? fromRecord(past) : null, c = done || open.find(x => x.id === ui.pick) || landed.at(-1) || open[0], at = open.indexOf(c), mode = done ? 'done' : at === 0 ? 'now' : 'later';
  const room = past ? 4 : 5, from = at < room ? 0 : at - room + 2, before = done ? null : at > 0 ? open[at - 1].date : past ? dn(past.date) : null;
  const pill = (x, tag = '') => `<button type="button" data-k="p${x.id}" data-do="pick" data-id="${x.id}"${x.id === c.id ? ' aria-current="true"' : ''}>${tag}${monthDay(x.date)}${tag ? '<span class="sr"> done</span>' : ''}</button>`;
  const rows = lines(s, c, mode).filter(r => !done || r.amount), extra = c.amount - c.usual, left = rows.filter(r => r.amount > 0 && c.ticks[r.key] == null), any = rows.some(r => c.ticks[r.key] != null), days = c.until - c.date;
  const idle = mode === 'done' ? [] : s.loans.filter(l => p.now.loans[l.id].bal > 0 && !c.loans.some(x => x.id === l.id && x.min + x.extra + x.ask > 0)).map(l => { const n = open.slice(at + 1).find(x => x.loans.some(y => y.id === l.id && y.min > 0)); return n ? `${esc(l.name)}: nothing from this check. Its ${usd(n.loans.find(y => y.id === l.id).min)} comes out of ${day(n.date)}.` : ''; });
  const early = mode === 'now' && !past ? [...s.bills, ...s.loans.map(l => ({ ...l, amount: Math.min(l.min, p.now.loans[l.id].bal) })).filter(l => l.amount > 0)].flatMap(b => E.dueDates(b, now, c.from).map(d => ({ d, b }))).sort((a, b) => a.d - b.d).map(({ d, b }) => `${esc(b.name)} ${usd(b.amount)} on ${day(d)}`) : [];
  const late = mode !== 'now' ? [] : [...c.bills.filter(b => b.amount > 0).map(b => [b.due, b.name, b.amount]), ...c.loans.filter(l => l.min).flatMap(l => l.dues.map(d => [d, l.name, l.min / l.dues.length]))].filter(([d]) => d >= now && d < c.date).sort((a, b) => a[0] - b[0]).map(([d, name, amount]) => `${esc(name)} ${usd(Math.round(amount))} on ${day(d)}`);
  // Said to be nothing: it still shows, to tap in case that was a slip.
  const kept = c.kept < 0 ? `minus ${usd(-c.kept)} still owed from ${before == null ? 'before' : day(before)}` : c.kept || mode === 'now' && S.heldAt > (past?.at || 0) ? `plus ${usd(c.kept)} ${before == null ? 'already there for bills' : `kept from ${day(before)}`}` : '';
  const gone = done ? [...done.loans.map(l => [s.loans, l, l.min + l.extra]), ...done.trips.map(t => [s.trips, t, t.amount])].filter(([all, x, cents]) => cents > 0 && !all.some(y => y.id === x.id)).map(([, x]) => esc(x.name)) : [];
  const Prize = mode === 'now' && !c.short ? 'button' : 'div', next = open[0];
  return `<div class="own first">${lace}
    <nav class="dates" aria-label="Paychecks">${past && !from ? pill({ id: past.id, date: dn(past.date) }, tick) : ''}${open.slice(from, from + room).map(x => pill(x)).join('')}</nav>
    <header class="face">
      <div class="row"><p>${done ? done.ask ? 'Not all moved' : 'All done' : landing(c.date, now)}</p>${S.example ? '<p class="print">Example check</p>' : ''}</div>
      <div class="row"><h1>${done ? `<span>${monthDay(c.date)}</span>` : `<button ${opens('check', c.id)} aria-label="${day(c.date)}, ${usd(c.amount)}. Change this check">${monthDay(c.date)}${chev}</button>`}</h1>${hero(usd(c.amount))}</div>
      <p class="words"><span>${words(c.amount)}</span><i></i><span>dollars</span></p>
      ${kept ? mode === 'now' ? `<button class="kept" ${opens('kept', c.id)}>${kept}${chev}</button>` : `<p class="kept">${kept}</p>` : ''}
    </header></div>
  ${notes(view, p, c, mode, landed)}
  <ul class="coupons">${rows.map((r, i) => coupon(r, i, { c, mode, rip: ui.rip })).join('')}
    ${mode === 'now' && !s.trips.some(t => dn(t.date) >= now) ? `<li data-k="travel"><button class="paper gold stay" ${opens('trip')}><span class="what">Travel<small>Plan a trip and each check sets some aside</small></span>${plus}</button></li>` : ''}</ul>
  ${stays(c, mode)}
  <div class="own last">${lace}${done?.ask ? '' : '<i class="engrave medal" aria-hidden="true"></i>'}
    ${c.short ? `<div class="prize short"><span><b>Short by</b>This check doesn’t cover all its bills and minimums. The rest comes out of the next one.</span>${hero(usd(c.short))}</div>`
      : done?.ask ? '' : `<${Prize} class="prize" ${Prize === 'button' ? opens('min') : ''}><span><b>Left to spend${Prize === 'button' ? chev : ''}</b>${mode === 'now' && extra > 0 && bigger(s, c).spare ? `Everyday things until ${day(c.until)}, and the extra ${usd(extra)}` : `${days > 0 ? `About ${usd(Math.floor(c.spend / days / 100) * 100)} a day for everyday things` : 'For everyday things'} until ${day(c.until)}`}</span>${hero(usd(c.spend))}</${Prize}>`}
    ${mode === 'now' ? `<button class="go" ${act('finish', `data-id="${c.id}"`)}>${!left.length ? 'Done with this check' : any ? 'I’ve moved the rest' : 'I’ve moved the money'}</button>`
      : mode === 'done' ? `<button class="go" ${act('pick', `data-id="${next.id}"`)}>See the ${day(next.date)} check</button>${gone.length ? '' : `<button class="go plain" ${act('reopen', `data-id="${c.id}"`)}>${done?.ask ? 'Open it again' : 'Undo, I haven’t moved it all'}</button>`}`
      : `<button class="go plain" ${act('pick', `data-id="${next.id}"`)}>Back to ${day(next.date)}</button>`}
    <div class="memo">
      ${S.example ? `<p class="with"><span>Example numbers</span><button ${opens('fresh')}>Use my own numbers</button></p>` : ''}
      ${mode === 'now' && left.length ? '<p>This app can’t move money. Do it in your bank app, then tap each one here.</p>' : ''}
      ${mode === 'later' ? `<p>${c.date > now ? 'Looking ahead. You can change these lines once this check is next.' : 'You can tick these lines once everything before this check is finished.'}</p>` : ''}
      ${gone.length ? `<p>${list(gone)} got money from this check and ${gone.length > 1 ? 'have' : 'has'} been removed since, so this check can’t be opened again.</p>` : ''}
      ${done?.ask ? '<p>Only what you had ticked counts here, with the bills and loan minimums.</p>' : ''}
      ${c.short && done ? `<p>That leaves ${usd(Math.max(0, c.billsTotal + c.keep - c.short))} in checking for ${usd(c.billsTotal)} of bills.</p>` : done && !done.ask ? `<p>That leaves ${usd(c.billsTotal + c.keep + c.spend)} in checking: ${list([c.billsTotal && `${usd(c.billsTotal)} for bills`, c.keep && `${usd(c.keep)} to keep`, `${usd(c.spend)} to spend`].filter(Boolean))}.</p>` : ''}
      ${late.length ? `<p>Due before this check lands: ${list(late)}. Pay that from money you already have.</p>` : ''}
      ${early.length ? `<p>Before this check lands: ${list(early)}. That comes from money you already have.</p>` : ''}
      ${idle.filter(Boolean).map(x => `<p>${x}</p>`).join('')}
    </div>
  </div>`;
};

/* ---------- loans ---------- */

const head = (title, add, form, first = true) => `<div class="own head${first ? ' first' : ''}">${lace}<h1>${title}</h1>${add ? `<button class="add" ${opens(form)}>${plus}${add}</button>` : ''}</div>`;
const span = n => n < 24 ? many(n, 'month') : `${Math.floor(n / 12)} yr${n % 12 ? ` ${n % 12} mo` : ''}`;

// The payments that are left as a strip of years, with the ones paying extra saves torn off the end.
function years(now, till, without) {
  const total = E.monthsBetween(now, without) || 1, keep = Math.min(total, Math.max(1, E.monthsBetween(now, till))), step = total > 108 ? 5 : 1, [y0, m0] = E.ymd(now);
  const part = (from, to) => {
    const out = [];
    for (let a = from; a < to;) { const y = y0 + Math.floor((m0 - 1 + a) / 12), end = Math.min(to, ((Math.floor(y / step) + 1) * step - y0) * 12 - m0 + 1), n = end - a, wide = n / total; out.push(`<i${a > from ? ' class="perf"' : ''} style="--n:${n}">${wide > .125 ? y : wide > .085 ? '’' + String(y).slice(2) : ''}</i>`); a = end; }
    return out.join('');
  };
  return `<div class="roll" role="img" aria-label="${span(keep)} of payments left${total > keep ? `, ${span(total - keep)} torn off` : ''}"><span class="keep" style="--n:${keep}">${part(0, keep)}</span>${total > keep ? `<span class="off" style="--n:${total - keep}">${part(keep, total)}</span>` : ''}</div>`;
}

function loanCard({ s, ui, now }, l) {
  const p = planned(s), bal = current(s).loans[l.id], extra = ui.play[l.id] ?? l.extra, c = p.checks[0], S = s.settings;
  if (bal <= 0) return `<section class="paper ${paperOf(s, l.id)} sheet" data-k="${l.id}"><div class="top"><h2>${esc(l.name)}</h2><button ${opens('loan', l.id)}>Edit</button></div><p class="big">Paid off. Nothing left to pay.</p></section>`;
  // The date comes from the whole plan, with what really fits on each check. An amount being tried is the plan as saving it would make it.
  const after = extra === l.extra ? null : memo(s, `a${l.id}:${extra}`, () => forms.extra.after(s, { amount: plain(extra), scope: 'all' }, { loan: l.id, id: c.id })), tried = after ? memo(s, `p${l.id}:${extra}`, () => E.plan(after, 12, { untilLoansEnd: l.id })) : whole(s);
  const bare = memo(s, 'm' + l.id, () => E.payoff(s, l, 0)), then = tried.ends[l.id] ? { date: tried.ends[l.id], interest: tried.interest[l.id] } : { never: true };
  const max = Math.max(100, l.extra / 100, extra / 100, Math.min(Math.ceil(bal / 100), Math.max(200, (p.typical - S.minSpend) / 100))), top = Math.ceil(max / 25) * 25, ticks = [25, 50, 100, 250, 500, 1000].find(x => top / x <= 14) || top / 10;
  // What fits: the first of the next six checks (after this one, if it is already ticked) that cannot give all of it, from when on they all can, and the most any has room for.
  const fits = x => x.loans.find(y => y.id === l.id), ahead = tried.checks.slice(c.ticks['loan:' + l.id] == null ? 0 : 1), lean = ahead.slice(0, 6).find(x => { const r = fits(x); return r && !r.fixed && r.extra < r.ask; }), row = lean && fits(lean), tight = extra > 0 && !!row;
  const paying = ahead.slice(ahead.indexOf(lean)).filter(fits), clear = tight && paying.slice(paying.map(x => fits(x).extra < fits(x).ask).lastIndexOf(true) + 1).find(x => fits(x).extra >= extra), room = Math.max(0, ...paying.map(x => fits(x).extra));
  const fit = !tight ? '' : !room ? `None of it fits on ${tried.checks.slice(0, tried.checks.indexOf(lean)).some(x => fits(x)?.extra > 0) ? `the ${day(lean.date)} check or any after it` : 'any of your checks'}.` : `${row.extra ? `Only ${usd(row.extra)} of it fits` : 'None of it fits'} on the ${day(lean.date)} check${lean.short ? `, which is ${usd(lean.short)} short` : lean.spend >= S.minSpend ? `, so ${usd(lean.spend)} is left to live on` : ''}. ${clear ? `From ${day(clear.date)} on, all of it does.` : room > row.extra ? `Later checks have room for ${usd(room)} at most.` : 'Later checks have no more room than that.'}`;
  const sooner = !bare.never && !then.never ? E.monthsBetween(then.date, bare.date) : 0, saved = Math.max(0, bare.interest - then.interest);
  return `<section class="paper ${paperOf(s, l.id)} sheet" data-k="${l.id}" aria-label="${esc(l.name)}">
    <div class="top"><h2>${esc(l.name)}</h2><button ${opens('loan', l.id)}>Edit</button></div>
    <div class="fields" style="--n:${usd(Math.round(bal / 100) * 100).length + String(l.rate).length + 1 + Math.max(7, usd(l.min).length)}">${[['balance', 'Balance', usd(Math.round(bal / 100) * 100), 'today'], ['rate', 'Interest', l.rate + '%', 'a year'], ['min', 'Minimum', usd(l.min), `due the ${nth(l.day)}`]].map(([f, a, b, d]) => `<button ${opens('loan', l.id, `data-focus="${f}"`)}><span>${a}</span> <b class="money">${b}</b> <span>${d}</span></button>`).join('')}</div>
    <div class="extra"><label for="x-${l.id}">${after ? `Trying. Now it’s ${usd(l.extra)}` : 'Extra from each check'}</label><button class="money out" ${opens('extra', { loan: l.id, id: c.id })} aria-label="${usd(extra)} extra. Type an exact amount">${usd(extra)}</button>
      <input type="range" id="x-${l.id}" data-play="${l.id}" aria-label="Extra on ${esc(l.name)} from each check" min="0" max="${top}" step="25" value="${extra / 100}" style="--at:${extra / 100 / top};--ticks:${Math.round(top / ticks)}" aria-valuetext="${usd(extra)} a check">
      <span class="ends"><span>$0</span><span>${usd(top * 100)}</span></span></div>
    ${then.never ? `<div class="done"><span>At this rate</span><strong class="money" style="--n:14">Never paid off</strong><span>${extra && !E.payoff(s, l, extra).never ? 'What fits on your checks doesn’t cover the interest.' : `${l.min || extra ? `${usd(l.min)} a month${extra ? ` and ${usd(extra)} a check don’t` : ' doesn’t'} cover the interest.` : 'Nothing is set to go to it.'} Slide to see what paying extra does.`}</span></div>`
      : `<div class="done"><span class="with">Paid off about${S.example ? '<em class="print">Example figures</em>' : ''}</span><strong class="money" style="--n:8">${month(then.date)}</strong><span>${extra ? bare.never ? `instead of never, with just the ${usd(l.min)} minimum` : sooner ? `instead of ${month(bare.date)} with just the ${usd(l.min)} minimum` : `the same month as with just the ${usd(l.min)} minimum${saved >= 100 ? `, with ${about(saved)} less interest` : ''}` : `${about(then.interest)} in interest still to pay`}</span></div>
      ${years(now, then.date, bare.never ? then.date : bare.date)}
      ${extra && sooner ? `<div class="facts"><p><b>${span(sooner)}</b>sooner</p><p><b>${about(saved)}</b>less interest</p></div>` : extra ? '' : '<p class="hint">Slide the dot to see what paying extra does.</p>'}`}
    ${fit ? `<p class="fits">${fit}</p>` : ''}
    ${after ? `${effect(s, after, ahead[0].id, 'loan:' + l.id)}<button class="go" ${act('extra', `data-id="${l.id}"`)}>${extra ? `Pay ${usd(extra)} extra each check` : 'Stop paying extra'}</button><button class="go plain" ${act('unplay', `data-id="${l.id}"`)}>Back to ${usd(l.extra)}</button>` : ''}
    ${l.rate >= 8 ? `<p class="hint">Every $100 off this balance saves about ${about(l.rate * 100)} a year in interest.</p>` : ''}
  </section>`;
}

screens.loans = view => {
  const { s } = view, all = [...s.loans].sort((a, b) => b.rate - a.rate);
  return head('Loans', 'Add a loan', 'loan') + (all.length ? all.map(l => loanCard(view, l)).join('') : `<section class="paper white sheet"><p class="big">No loans here.</p><p class="sub">Add one to see when it’s paid off and what a little extra does.</p></section>`)
    + `<div class="own last end">${lace}<div class="memo"><p>Dates assume the rate stays the same and you don’t add new charges.</p><p>When you pay extra, ask the lender to put it toward the balance, not your next payment.</p></div></div>`;
};

/* ---------- trips ---------- */

function whatIf({ s, now }, t, more) {
  // A line changes if it does on the check that is shown, or by a dollar or more on the ones after it.
  const w = memo(s, `w${t.id}:${more}`, () => E.whatIf(s, t.id, more, whole(s))), next = planned(s).checks[0].date, mine = 'trip:' + t.id, gives = l => l.from !== l.to || Math.abs(l.total) >= 100, moved = w.lines.filter(gives).sort((a, b) => (b.key === mine) - (a.key === mine)), left = dn(t.date), by = E.deadline(t, now);
  const change = l => { const all = `${usd(Math.abs(l.total))} ${l.total > 0 ? 'more' : 'less'} in all`; return l.from === l.to ? `${all}, on later checks` : `${usd(Math.abs(l.to - l.from))} ${l.to > l.from ? 'more' : 'less'}${w.until > 1 && l.total && l.key !== mine ? `, ${l.total > 0 === l.to > l.from ? all.replace(' less', '') : all}` : ''}`; };
  const paper = k => k === 'spend' ? 'sky' : k === 'save' ? 'green' : k === 'invest' ? 'leaf' : k.startsWith('trip:') ? 'gold' : paperOf(s, k.slice(5));
  const rest = w.lines.filter(l => !gives(l) && !l.key.startsWith('trip:') && (l.from || l.key === 'save' || l.key === 'invest')), loans = rest.filter(l => l.key.startsWith('loan:')), names = [...rest.filter(l => !l.key.startsWith('loan:')).map(l => l.name === 'Left to spend' ? 'what’s left to spend' : l.name.toLowerCase()), ...(loans.length > 1 ? ['your loans'] : loans.map(l => esc(l.name)))];
  const gave = w.lines.filter(l => l.key.startsWith('trip:') && l.key !== mine && l.total <= -100);                    // another trip has to get back what it gave
  const same = list(names), later = w.ends.filter(e => e.from !== e.to && (e.from == null || e.to == null || month(e.from) !== month(e.to)));
  return `<section class="own whatif" data-k="w${t.id}" aria-label="What if ${esc(t.name)} costs more?">${lace}
    <h2>What if it costs more?</h2>
    <div class="step"><button ${act('more', `data-id="${t.id}" data-by="-5000"`)} aria-label="$50 less"${more <= 5000 ? ' aria-disabled="true"' : ''}>${minus}</button><output class="money">${usd(more)} more</output><button ${act('more', `data-id="${t.id}" data-by="5000"`)} aria-label="$50 more">${plus}</button></div>
    ${moved.length ? `${w.on === next ? '' : `<p class="sub">${w.on > by ? `No check up to ${day(by)} gives more. The first one that changes comes after that:` : `Your ${day(next)} check doesn’t change. The first one that does:`}</p>`}<div class="cols" aria-hidden="true"><span>Your ${day(w.on)} check</span><span>Now</span><span>After</span></div>
    <ul class="ba">${moved.map(l => `<li class="paper ${paper(l.key)}" data-k="${esc(l.key)}"><span class="what">${esc(l.name)} <small>${change(l)}</small></span><span class="money">${usd(l.from)}</span><b class="money">${usd(l.to)}</b></li>`).join('')}
      ${same ? `<li class="paper white same" data-k="same"><span class="what">${same[0].toUpperCase() + same.slice(1)} ${names.length > 1 || loans.length > 1 ? 'stay' : 'stays'} the same</span></li>` : ''}</ul>` : '<p class="sub">Your checks don’t change.</p>'}
    <div class="sub">${w.shortTo > w.shortFrom ? `<p>It doesn’t all fit. You’d still be ${usd(w.shortTo)} short on ${day(by)}.${w.by == null ? '' : ` Your checks after that, up to ${day(w.by)}, make up the rest.`}</p>` : !moved.length ? '<p>The trip fund already covers it.</p>' : w.by != null ? `<p>${w.until > 1 ? `It’s covered by your ${day(w.by)} check${w.by < left ? `, ${many(left - w.by, 'day')} before you leave` : w.by === left ? ', the day you leave' : ''}. After that, ${gave.length ? `${list(gave.map(l => esc(l.name)))} still ${gave.length > 1 ? 'need' : 'needs'} the ${usd(-gave.reduce((t, l) => t + l.total, 0))} ${gave.length > 1 ? 'they' : 'it'} gave` : 'everything goes back to normal'}.` : `Your ${day(w.by)} check covers all of it.`}</p>` : ''}
      ${later.map(e => `<p>${esc(e.name)} would be paid off ${e.to == null ? 'much later' : `about ${month(e.to)}`}${e.from == null ? '' : `, not ${month(e.from)}`}.</p>`).join('')}${moved.length && !later.length && s.loans.some(l => planned(s).now.loans[l.id].bal > 0) ? '<p>No loan’s payoff month changes.</p>' : ''}</div>
    <button class="go plain" ${opens('more', { trip: t.id, more })}>Add ${usd(more)} to ${esc(t.name)}</button>
  </section>`;
}

function tripCard(view, t, i) {
  const { s, ui, now } = view, p = planned(s), cost = E.tripCost(t, now), aside = current(s).trips[t.id], need = Math.max(0, cost.expected - aside), fund = aside - cost.spent, S = s.settings, by = E.deadline(t, now), away = cost.over && now - dn(t.date) <= 14;      // still there, or just back: not everything is logged yet
  const row = (x, cls, name, small, open) => `<button class="cost${cls}" ${open}><span class="what">${name}${small ? ` <small>${small}</small>` : ''}</span> <span class="money">${usd(x.planned)}</span><b class="money">${usd(x.spent)}</b></button>`;
  const state = x => x.spent > x.planned ? x.planned ? `${usd(x.spent - x.planned)} over` : 'Not planned' : x.spent === x.planned && x.spent ? 'All paid' : x.paid || cost.over && !away ? x.spent < x.planned ? `${usd(x.planned - x.spent)} under` : 'All paid' : x.spent ? `${usd(x.planned - x.spent)} to go` : '';
  const pocket = fund >= 0 ? `${usd(fund)} left in the trip fund` : `${usd(-fund)} paid from other money`;
  const table = `<div class="costs"><div class="cols" aria-hidden="true"><span>What it costs</span><span>Planned</span><span>Spent</span></div>
    ${cost.items.map(x => row(x, '', esc(x.name), state(x), opens('cost', { trip: t.id, id: x.id }))).join('')}
    ${row(cost, ' total', 'Total', !cost.over && cost.expected !== cost.planned ? `Now looks like ${usd(cost.expected)}` : '', opens('trip', t.id))}
    <button class="cost fund" ${opens('trip', t.id, 'data-focus="saved"')}><span class="what">${pocket}</span>${chev}</button></div>
    <button class="go" ${opens('spend', { trip: t.id })}>Log spending</button>`;
  // The checks that still give something, and what is said about them.
  const ticked = c => c.ticks['trip:' + t.id] != null, gives = p.checks.filter(c => !ticked(c)).map(c => ({ c, x: c.trips.find(x => x.id === t.id) })).filter(y => y.x?.amount);
  const makesUp = () => gives.reduce((sum, y) => sum + y.x.amount, 0) < need ? 'Your checks don’t have room for all of that yet.' : gives.length > 1 ? `Your checks up to ${day(gives.at(-1).c.date)} cover that.` : `Your ${day(gives[0].c.date)} check covers that.`;
  if (cost.over) return `<section class="paper gold sheet" data-k="${t.id}"><div class="top"><h2>${esc(t.name)}</h2><button ${opens('trip', t.id)}>Edit</button></div><p class="sub">Left ${longDay(dn(t.date))}</p>
    <div class="need"><span>${away ? 'Spent so far' : 'It cost'}</span>${hero(usd(cost.spent))}<span>${away && cost.spent < cost.planned ? `of ${usd(cost.planned)} planned` : cost.spent === cost.planned ? 'right on plan' : `${usd(Math.abs(cost.spent - cost.planned))} ${cost.spent > cost.planned ? 'more' : 'less'} than planned`}</span></div>
    ${need ? `<p class="fits">${usd(need)} of it wasn’t set aside. ${makesUp()}</p>` : fund > 0 && !away ? `<p class="fits">If everything is logged, ${usd(fund)} of the fund is yours again. Move it, then set the fund to $0.</p>` : ''}${table}</section>`;
  const pays = gives.filter(y => y.c.date <= by), first = pays.slice(0, 5), each = first[0]?.x.amount, off = Math.max(0, ...pays.map(y => Math.abs(y.x.amount - each))), before = p.checks.filter(c => c.date <= by), short = E.tripShort(s, p, t);
  const open = before.filter(c => !ticked(c)), which = pays.every((y, k) => y.c === open[k]) ? `the next ${pays.length} checks` : `${pays.length} checks, starting ${day(first[0].c.date)}`;
  const from = pays.length > 1 ? off > 500 ? `from ${which}` : `${off ? 'about ' : ''}${usd(each)} from each of ${which}` : pays.length ? `from your ${day(first[0].c.date)} check` : before.some(c => !ticked(c)) ? 'and no check before then gives any of it' : `and no ${before.length ? 'other ' : ''}check lands before then`;
  const more = ui.more[t.id] ?? (i === 0 ? 30000 : 0);
  return `<section class="paper gold sheet" data-k="${t.id}"><div class="top"><h2>${esc(t.name)}</h2><button ${opens('trip', t.id)}>Edit</button></div>
    <p class="sub">Leaves ${longDay(dn(t.date))}${by < dn(t.date) ? `. Money needed by ${day(by)}` : ''}</p>
    <div class="need"><span class="with">Still to set aside${S.example ? '<em class="print">Example trip</em>' : ''}</span>${hero(usd(need))}<span>${!need ? cost.expected < aside ? `All set, with ${usd(aside - cost.expected)} to spare` : 'All set' : from}</span></div>
    ${need && fund < 0 ? `<p class="hint">That includes ${usd(Math.min(need, -fund))} to pay yourself back.</p>` : ''}
    ${first.length > 1 ? `<ol class="five" style="--n:${first.length};--c:${Math.max(...first.map(y => about(y.x.amount).length))}">${first.map((y, k) => `<li${k ? ' class="perf"' : ''}>${day(y.c.date)} <b class="money">${about(y.x.amount)}</b></li>`).join('')}</ol>${pays.length > 5 ? `<p class="hint">and ${pays.length - 5} more after that</p>` : ''}` : ''}
    ${short ? `<p class="fits">That leaves it ${usd(short)} short. Pushing the date back${before.some(c => !ticked(c)) ? ', trimming a cost or setting less for everyday money' : ' or trimming a cost'} would help.</p>` : ''}
    ${table}</section>${more ? whatIf(view, t, more) : `<section class="own ask" data-k="w${t.id}">${lace}<button class="go plain" data-k="ask" ${act('more', `data-id="${t.id}" data-by="30000"`)}>What if ${esc(t.name)} costs more?</button></section>`}`;
}

screens.trips = view => {
  const { s, now } = view, soon = s.trips.filter(t => dn(t.date) >= now), over = s.trips.filter(t => dn(t.date) < now).reverse();
  return head('Trips', 'Add a trip', 'trip') + soon.map((t, i) => tripCard(view, t, i)).join('') + over.map((t, i) => tripCard(view, t, i)).join('')
    + (s.trips.length ? '' : '<section class="paper gold sheet"><p class="big">Where to next?</p><p class="sub">Add a trip and what it should cost. Each check until you leave sets an even share aside, and you can log what you really spend.</p></section>') + '<div class="own last end" data-k="end"></div>';
};

/* ---------- pay and bills ---------- */

const SAVED = { saved: 'Saved in this browser, on this device only. They’re never sent anywhere.', nowhere: 'This page can’t save here. Your numbers will be gone when you close it.' };
// home: true when the page was opened from the Home Screen, false in a tab of a browser that could put it there (Safari), and not there in others.
// What is typed in the tab does not move along to the Home Screen, and may be deleted.
const HOME = 'On an iPhone or iPad, first add this page to your Home Screen: tap Share (if you don’t see it, it’s in the menu next to the address), then Add to Home Screen. Open it from there and type your numbers in that one. The browser can delete what you type here if you don’t come back for a week.';
const ICON = 'Saved in this app, on this device only. They’re never sent anywhere. If you delete the app, they go with it.';

screens.bills = ({ s, status, now, home }) => {
  const S = s.settings, p = planned(s), item = (open, name, small, amount) => `<li><button ${open}><span class="what">${name}${small ? ` <small>${small}</small>` : ''}</span>${amount == null ? '' : `<span class="money">${usd(amount)}</span>`}${chev}</button></li>`;
  const again = E.paidUpTo(s), held = new Set(E.records(s).flatMap(r => (r.bills || []).filter(b => b.amount > 0).map(b => b.id + b.due)));             // a finished check keeps the money for a bill, but it is only paid on its day
  const nextDue = b => { const d = E.dueDates(b, now, now + 800).find(d => held.has(b.id + E.iso(d)) || again('bill', b)(d)); return b.every > 1 && d ? `${{ 3: 'Every 3 months', 6: 'Every 6 months', 12: 'Once a year' }[b.every]}, next ${day(d)}` : `Due the ${nth(b.day)}`; }, monthly = Math.round(s.bills.reduce((t, b) => t + b.amount / (b.every || 1), 0) / 100) * 100;
  return `${head('Pay &amp; bills')}
  <section class="paper white sheet" data-k="pay"><div class="top"><h2>Paydays</h2><button ${opens('pay')}>Change</button></div>
    <p class="sub">${S.pay.map(x => `${usd(x.amount)} on ${x.day === 31 ? 'the last day of the month' : `the ${nth(x.day)}`}`).join(' and ')}.</p>
    <h3>Coming up</h3><ul class="rows-list">${p.checks.filter(c => c.date >= now).slice(0, 4).map(c => item(opens('check', c.id), longDay(c.date), c.edited ? 'Changed just this once' : '', c.amount)).join('')}</ul></section>
  <section class="paper canary sheet" data-k="bills"><div class="top"><h2>Bills</h2><button ${opens('bill')}>Add a bill</button></div>
    ${s.bills.length ? `<ul class="rows-list">${s.bills.map(b => item(opens('bill', b.id), esc(b.name), nextDue(b), b.amount)).join('')}</ul><p class="sum">About <b>${usd(monthly)}</b> a month</p>` : '<p class="sub">None yet. Add rent, phone, insurance and anything else that comes every month.</p>'}</section>
  <section class="paper green sheet" data-k="each"><h2>Each check</h2>
    <p class="sub">${p.typical > 0 ? `After bills and loan minimums, a usual check has about ${about(p.typical)} left to split.` : 'Bills and loan minimums take all of a usual check.'}</p>
    <ul class="rows-list">${item(opens('min'), 'Everyday money', 'The least to leave for groceries, gas and the like', S.minSpend)}${item(opens('goal', { key: 'save', id: p.checks[0].id }), 'Savings', '', S.save)}${item(opens('goal', { key: 'invest', id: p.checks[0].id }), 'Investing', '', S.invest)}${item(opens('suggest'), 'Suggest a split', 'See one worked out from your numbers')}</ul>
    <p class="hint">If a check is tight, investing gives first, then extra loan payments, then savings, then trips. Bills and minimum payments never do.</p></section>
  <div class="own last end" data-k="end">${lace}<h2>Your numbers</h2><div class="memo"><p>${home && status === 'saved' ? ICON : SAVED[status]}</p>${home === false ? `<p>${HOME}</p>` : ''}${S.example ? '<p>Everything here is an example right now.</p>' : ''}</div>
    <button class="go plain" ${opens('fresh')}>${S.example ? 'Use my own numbers' : 'Start over'}</button>
    <div class="memo"><p>This is arithmetic on the numbers you type, not financial advice.</p></div></div>`;
};

/* ---------- before there is a plan ---------- */

screens.hello = ({ status, home }) => `<div class="own first last hello">${lace}<h1>You just got paid. Where should it go?</h1>
  <p>Type in your pay, bills and loans once. Each payday you’ll see what to put toward each loan, trips, savings and investing, and what’s left to spend.</p>
  ${home === false ? `<p class="fits">${HOME}</p>` : ''}<button class="go" ${opens('fresh')}>Start with my numbers</button><button class="go plain" ${act('example')}>Look around with example numbers</button>
  <div class="memo"><p>${status === 'nowhere' ? SAVED.nowhere : `Your numbers are saved in this ${home ? 'app' : 'browser'}, on this device only. They’re never sent anywhere.`}</p></div></div>`;

// Something that cannot wait for the last tab: nothing is being saved.
export const alarm = status => status === 'nowhere' ? `<p class="alarm" role="alert">${SAVED.nowhere}</p>` : '';

/* ---------- sheets ---------- */

export function sheet({ s }, { form, arg: a, v }) {
  const f = forms[form], asks = f.save && !f.fixed?.(s, a), old = f.remove && (typeof a === 'string' || a?.id) && !f.stays?.(s, a), other = f.other?.(s);
  return `<form novalidate><header><h2 id="sheet-title" tabindex="-1">${esc(f.title(s, a))}</h2><button class="x" ${act('cancel')} aria-label="Close">${cross}</button></header>
    <div class="body">${f.view(s, v, a)}</div>
    <footer>${asks ? `<button type="submit" class="go">${f.go || 'Save'}</button>` : `<button class="go" ${act('cancel')}>OK</button>`}${other ? `<button class="quiet" ${act(other[0])}>${other[1]}</button>` : ''}${old ? `<button class="quiet remove" ${act('remove')}>Remove</button>` : ''}</footer></form>`;
}
