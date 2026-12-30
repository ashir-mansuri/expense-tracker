// Answers questions typed into the box on Month: "food in November", "biggest payment last week", "who owes me", "can I spend
// 2,000?". Plain rules on this phone: the words are matched with your own categories, places, accounts, goals and dates.
// Nothing is sent anywhere, and nothing is changed by asking.
import { toISODate, parseISODate } from './store.js';
import { takeDate, matchCategory, matchAccount } from './quick.js';
import { MONTHS, MONTHS_SHORT, fmtRound, fmtMoney, fmtDay, fmtPct, daysInMonth, median } from './analytics.js';
import { normalise } from './categorize.js';
import { firstName, owes } from './owed.js';

const iso = toISODate, add = (s, n) => { const d = parseISODate(s); d.setDate(d.getDate() + n); return iso(d); };
const first = (y, m) => iso(new Date(y, m, 1, 12)), last = (y, m) => iso(new Date(y, m + 1, 0, 12));
const span = (a, b) => Math.round((parseISODate(b) - parseISODate(a)) / 86400000) + 1;
const sum = (list) => list.reduce((a, t) => a + t.amount, 0);
const MON = MONTHS.map((n, i) => `${n.toLowerCase()}|${n.slice(0, 3).toLowerCase()}${i === 8 ? '|sept' : ''}`).join('|');
const monthOf = (w) => MONTHS_SHORT.findIndex((s) => s.toLowerCase() === w.slice(0, 3).toLowerCase());

// ------------------------------------------------------------------ which days
// { from, to, say, before: { from, to, say }, kind } and the words without it. `before` is what it is fair to compare with:
// part of a month with the same days of the month before.
function period(text, today) {
  const now = parseISODate(today), y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const month = (yy, mm, say) => {
    const s = new Date(yy, mm, 1), Y = s.getFullYear(), M = s.getMonth(), here = Y === y && M === m, P = new Date(Y, M - 1, 1), py = P.getFullYear(), pm = P.getMonth();
    const to = here ? today : last(Y, M), prevTo = here && d < daysInMonth({ year: Y, month: M + 1 }) ? iso(new Date(py, pm, Math.min(d, daysInMonth({ year: py, month: pm + 1 })), 12)) : last(py, pm);
    return { kind: 'month', y: Y, m: M, from: first(Y, M), to, say: say || (here ? 'this month' : `in ${MONTHS[M]}${Y === y ? '' : ' ' + Y}`), before: { from: first(py, pm), to: prevTo, say: here && prevTo !== last(py, pm) ? `by the same day in ${MONTHS[pm]}` : `in ${MONTHS[pm]}` } };
  };
  const year = (Y) => ({ kind: 'year', y: Y, from: `${Y}-01-01`, to: Y === y ? today : `${Y}-12-31`, say: Y === y ? 'this year' : `in ${Y}`, before: { from: `${Y - 1}-01-01`, to: Y === y ? `${Y - 1}${today.slice(4) === '-02-29' ? '-02-28' : today.slice(4)}` : `${Y - 1}-12-31`, say: Y === y ? `by the same day in ${Y - 1}` : `in ${Y - 1}` } });
  const days = (from, to, say) => { const n = span(from, to); return { kind: 'days', from, to, say, before: { from: add(from, -n), to: add(from, -1), say: n === 1 ? 'the day before' : `in the ${n} days before` } }; };
  const week = (back, say) => { const mon = add(today, -((now.getDay() + 6) % 7) - 7 * back), n = back ? 7 : span(mon, today); return { kind: 'days', from: mon, to: add(mon, n - 1), say, before: { from: add(mon, -7), to: add(mon, -7 + n - 1), say: back ? 'the week before' : 'by the same day last week' } }; };
  let t = ` ${text} `, r;
  const cut = (re, make) => { const x = t.match(re); if (!x) return null; const v = make(x); if (!v) return null; t = t.replace(x[0], ' '); return { ...v, given: true }; };
  const one = (s) => takeDate(s, { today }).date;
  r = cut(/\b(?:between|from)\s+(.+?)\s+(?:and|to|till|until)\s+(\d.*?|[a-z]{3,9}\s+\d.*?|today|yesterday)(?=\s+(?:vs|on|for)\b|\s*$)/i, (x) => { const a = one(x[1]), b = one(x[2]); return a && b && a <= b ? days(a, b, `from ${fmtDay(a)} to ${fmtDay(b)}`) : null; })
    || cut(/\bsince\s+(\d{1,2}\s+[a-z]+(?:\s+\d{4})?|[a-z]+\s+\d{1,2}|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i, (x) => { const a = one(x[1]); return a && a <= today ? days(a, today, `since ${fmtDay(a)}`) : null; })
    || cut(new RegExp(`\\bsince\\s+(${MON})\\b(?:\\s+(\\d{4}))?`, 'i'), (x) => { const M = monthOf(x[1]), Y = x[2] ? +x[2] : M > m ? y - 1 : y; return { ...days(first(Y, M), today, `since ${MONTHS[M]}`), kind: 'long' }; })
    || cut(/\b(?:in\s+)?(?:the\s+)?(?:last|past)\s+(\d{1,3})\s+(days?|weeks?|months?)\b/i, (x) => { const n = +x[1]; if (!n) return null; if (/^m/i.test(x[2])) { const s = new Date(y, m - n + 1, 1); return { ...days(first(s.getFullYear(), s.getMonth()), today, `in the last ${n} months`), kind: 'long' }; } const q = /^w/i.test(x[2]) ? n * 7 : n; return days(add(today, -q + 1), today, `in the last ${x[1]} ${x[2]}`); })
    || cut(/\b(?:the\s+)?day\s+before\s+yesterday\b/i, () => days(add(today, -2), add(today, -2), 'the day before yesterday'))
    || cut(/\byesterday\b/i, () => days(add(today, -1), add(today, -1), 'yesterday')) || cut(/\btoday\b/i, () => days(today, today, 'today'))
    || cut(/\b(?:this|the)\s+week\b/i, () => week(0, 'this week')) || cut(/\blast\s+week\b/i, () => week(1, 'last week'))
    || cut(/\b(this|last)\s+weekend\b/i, (x) => { const sat = add(today, -((now.getDay() + 1) % 7) - (x[1].toLowerCase() === 'last' && [0, 6].includes(now.getDay()) ? 7 : 0)); return { ...days(sat, add(sat, 1), `${x[1].toLowerCase()} weekend`), before: { from: add(sat, -7), to: add(sat, -6), say: 'the weekend before' } }; })
    || cut(/\b(?:this|the)\s+month\b/i, () => month(y, m)) || cut(/\blast\s+month\b/i, () => month(y, m - 1, 'last month'))
    || cut(/\bthis\s+year\b/i, () => year(y)) || cut(/\blast\s+year\b/i, () => year(y - 1))
    || cut(/\b(?:ever|all\s+time|in\s+total|altogether|overall)\b/i, () => ({ kind: 'all', from: '0000-01-01', to: '9999-12-31', say: 'in all', before: null }))
    || cut(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MON})\\b(?:\\s+\\d{4})?|\\b(?:${MON})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\d)`, 'i'), (x) => { const a = one(x[0]); return a ? days(a, a, `on ${fmtDay(a)}`) : null; })
    || cut(new RegExp(`\\b(?:(?:in|for|during|of)\\s+)?(${MON})\\b(?:\\s+(20\\d\\d))?`, 'i'), (x) => { const M = monthOf(x[1]); return month(x[2] ? +x[2] : M > m ? y - 1 : y, M); })
    || cut(/\b(?:in|for|during)?\s*(20\d\d)\b/i, (x) => (+x[1] <= y ? year(+x[1]) : null))
    || cut(/\bon\s+(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/i, (x) => { const a = one(x[0]); return a ? days(a, a, `on ${fmtDay(a)}`) : null; });
  return { p: r || { ...month(y, m), given: false }, text: t.replace(/\s+/g, ' ').trim() };
}

// ------------------------------------------------------------------ about what
const SKIP = /\b(?:how|much|many|what|whats|what's|where|when|which|who|show|find|list|tell|give|see|me|my|i|we|did|do|does|have|has|had|was|were|is|are|am|be|been|the|a|an|on|in|at|for|of|to|from|by|with|and|or|it|all|any|so|far|now|money|total|spend|spent|spending|spends|cost|costs|expense|expenses|payment|payments|pay|paid|transactions?|entries|go|goes|went|get|got|there|that|this|please|per|each|average|avg|usually|normally|often|times?|count|number|biggest|largest|highest|most|expensive|top|compare|compared|than|more|less|about|over|above|under|below|amount|buy|bought|out|days?|weeks?|months?|years?|daily|weekly|monthly|yearly|used?|using|orders?|ordered|visit(?:ed|s)?|budgets?|ok|okay|doing|going|status|remaining|limit|earn(?:ed|ings?|s)?|incomes?|came|come|in|received|receive|made|make|saved?|saves|saving|kept|keep|left|over|lot|much|usual|typical(?:ly)?|vs|versus|money|rupees?|dollars?|if|can|could|afford|today|yesterday)\b/gi;
// A shop or a name from your own entries, written out in full. It is found first, so that the words inside it ("Metro top-up",
// "7-Eleven", "May Cafe") are not taken for a question, a date or an amount.
function nameIn(text, ctx) {
  const low = ` ${text.toLowerCase()} `; let best = '';
  for (const t of ctx.items) {
    const n = (t.desc || '').toLowerCase().trim();
    if (n.length < 3 || n.length <= best.length || !low.includes(n)) continue;
    const at = low.indexOf(n), edge = (c) => !/[\p{L}\p{N}]/u.test(c || ' ');
    if (edge(low[at - 1]) && edge(low[at + n.length]) && n.replace(SKIP, '').trim() && !matchCategory(n, ctx.categories, { direct: true })) best = n;
  }
  return best;
}
function subject(text, ctx) {
  const tag = text.match(/#([\p{L}\p{N}_-]+)/u);
  if (tag) return { say: '#' + tag[1], tag: tag[1].toLowerCase(), test: (t) => (t.tags || []).some((x) => x.toLowerCase() === tag[1].toLowerCase()), filter: { search: '#' + tag[1] } };
  const words = text.replace(SKIP, ' ').replace(/[^\p{L}\p{N}&' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!words || /^[\d ]+$/.test(words)) return null;
  const cat = (c) => ({ say: c.name, category: c.name, type: c.type, test: (t) => t.category === c.name && t.type === c.type, filter: { category: c.name } });
  const exact = matchCategory(words, ctx.categories, { direct: true });
  if (exact) return cat(exact);
  // a shop or a name from your own entries, before the general word list: "netflix" is Netflix, not all subscriptions
  const shop = place(words, ctx);
  if (shop) return shop;
  const near = matchCategory(words, ctx.categories);
  return near ? cat(near) : { unknown: words };
}
function place(words, ctx) {
  const want = words.toLowerCase().split(' ').filter((w) => w.length > 1), hit = (t) => { const d = ` ${(t.desc || '').toLowerCase()}`; return want.every((w) => d.includes(' ' + w)); };
  const found = ctx.items.filter(hit);
  if (!found.length) return null;
  { const names = new Map(); for (const t of found) names.set(t.desc, (names.get(t.desc) || 0) + 1); const list = [...names].sort((a, b) => b[1] - a[1]); return { say: list.length === 1 || normalise(list[0][0]) === normalise(words) ? list[0][0] : words[0].toUpperCase() + words.slice(1), place: true, test: hit, filter: { search: words } }; }
}

// ------------------------------------------------------------------ the answer
const START = /^\s*(?:how|what|whats|what's|where|when|who|which|show|find|list|compare|can\s+i|could\s+i|did\s+i|do\s+i|am\s+i|have\s+i|is\s+there)\b/i;
const SOFT = /^\s*(?:spending|spent|expenses|payments|transactions|total|average|avg|top|biggest|largest|highest|most|balance|upcoming|bills?|safe\s+to\s+spend|left|kept|saved|earned|income)\b/i;

export function ask(raw, ctx) {
  const q = String(raw || '').trim();
  if (q.length < 3 || /\n/.test(q)) return null;
  const mark = /\?\s*$/.test(q), asked = mark || START.test(q);
  let text = q.replace(/[?!.]+\s*$/, '').replace(/[“”"]/g, ' ');
  const named = nameIn(text, ctx), without = (s) => (named ? s.replace(new RegExp(named.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ') : s), said = without(q);
  text = without(text);
  // "over 5,000": only payments of that size
  let min = 0, max = 0;
  text = text.replace(/\b(over|above|more than|bigger than|under|below|less than)\s+(?:₹|rs\.?|\$|€|£)?\s*(\d[\d,]*(?:\.\d+)?)(k)?\b/i, (_, w, n, k) => { const v = parseFloat(n.replace(/,/g, '')) * (k ? 1000 : 1); if (/^(under|below|less)/i.test(w)) max = v; else min = v; return ' '; });
  const vs = text.match(/^(.*?)\s+(?:vs\.?|versus|compared\s+(?:to|with)|against)\s+(.+)$/i);
  const sure = asked || !!vs;
  const { p, text: rest } = period(vs ? vs[1] : text, ctx.today), other = vs ? period(vs[2], ctx.today).p : null;
  const left = rest.replace(/\btop\s+\d+\b|\b\d+\s+(?:biggest|largest|highest)\b/i, ' ');
  const spendable = /\bcan\s+i\s+(?:spend|afford|buy)\b|\bafford\b/i.test(q) ? (left.match(/\d[\d,]*(?:\.\d+)?/) || [])[0] : null;
  if (/\d/.test(left) && !sure) return null; // an amount and no question: something to add
  const has = (re) => re.test(said), money = (v) => fmtMoney(v, ctx.currency), round = (v) => fmtRound(v, ctx.currency);
  const known = sure || SOFT.test(said);
  const out = (a) => ({ sure: true, bars: [], rows: [], next: [], ...a });

  // ---- things that are not about entries
  if (has(/\bowes?\s+me\b|\bwho\s+owes\b|\bowed\s+to\s+me\b|\bdoes\s+\S+(?:\s+\S+)?\s+owe\b/i)) {
    const people = ctx.people(), who = people.filter((g) => new RegExp(`\\b${firstName(g.name).replace(/[^\p{L}\p{N} ]/gu, '')}\\b`, 'iu').test(q)), list = who.length ? who : people;
    if (!list.length) return out({ title: 'Who owes me', words: 'Nobody owes you anything' });
    const tot = {}; for (const g of list) for (const [c, v] of Object.entries(g.totals)) tot[c] = (tot[c] || 0) + v;
    return out({ title: who.length ? `${firstName(list[0].name)} ${owes(list[0].name)} you` : 'Owed to you', words: Object.entries(tot).map(([c, v]) => fmtMoney(v, c)).join(' + '), note: who.length ? list[0].open.map((d) => d.note).filter(Boolean).join(', ') : `by ${list.length} ${list.length === 1 ? 'person' : 'people'}`, rows: who.length ? [] : list.slice(0, 4).map((g) => ({ name: g.name, amount: Object.entries(g.totals).map(([c, v]) => fmtMoney(v, c)).join(' + ') })), more: { label: 'Open Who owes me', go: 'owed' } });
  }
  const all = `${left} ${named}`;
  if (has(/\bbalances?\b|\bdo\s+i\s+have\b|\bhow\s+much\s+(?:is\s+)?(?:there\s+)?in\b.*\b(?:account|bank|cash|wallet|card)\b/i) || (known && !p.given && !has(/\b(?:spen[dt]|spending|paid|pay)\b/i) && matchAccount(all.replace(SKIP, ' '), ctx.accounts, { whole: true }))) {
    const acc = matchAccount(all.replace(SKIP, ' '), ctx.accounts), list = acc ? [acc] : ctx.accounts;
    if (!list.length) return out({ title: 'Balance', words: 'No accounts yet', note: 'Add your accounts in Plan and I keep their balances.', more: { label: 'Open Plan', go: 'plan' } });
    const same = list.every((a) => a.currency === list[0].currency);
    return out({ title: acc ? `In ${acc.name}` : 'In your accounts', ...(same ? { figure: sum(list.map((a) => ({ amount: a.balance }))), currency: list[0].currency } : { words: `${list.length} accounts` }), rows: acc ? [] : list.map((a) => ({ name: a.name, amount: fmtMoney(a.balance, a.currency) })), more: { label: 'Open Plan', go: 'plan' } });
  }
  if (has(/\b(?:bills?|due|upcoming|coming\s+up)\b/i) && !has(/\bbills?\b.*\b(?:last|in|spent|spend|paid)\b/i)) {
    const list = ctx.upcoming(), total = list.filter((b) => b.type === 'Expense').reduce((a, b) => a + b.amount, 0);
    return out({ title: 'Due in the next 14 days', ...(list.length ? { figure: total } : { words: 'Nothing is due' }), note: list.length ? `${list.filter((b) => b.type === 'Expense').length} payments` : 'Payments you set to repeat show up here.', rows: list.slice(0, 5).map((b) => ({ name: b.name, sub: fmtDay(b.due), amount: `${b.type === 'Income' ? '+' : ''}${money(b.amount)}`, category: b.category })), more: { label: 'Open Plan', go: 'plan' } });
  }
  const goal = ctx.goals.find((g) => all.toLowerCase().includes(g.name.toLowerCase()) || g.name.toLowerCase().split(/\s+/).some((w) => w.length > 3 && new RegExp(`\\b${w.replace(/[^\p{L}\p{N}]/gu, '')}\\b`, 'iu').test(all)));
  if ((goal && (known || has(/\bgoal\b/i))) || has(/\bgoals?\b/i)) {
    const g = goal || ctx.goals[0];
    if (!g) return out({ title: 'Savings goals', words: 'No goals yet', note: 'Write “save 50,000 for a trip by June” to start one.' });
    return out({ title: g.name, words: fmtPct(g.progress), note: `${fmtMoney(g.saved, g.currency)} of ${fmtMoney(g.target, g.currency)}. ${g.detail}`, bar: g.progress, more: { label: 'Open Plan', go: 'plan' } });
  }
  const sub = named ? place(named, ctx) : subject(left, ctx);
  if (has(/^\s*(?:remove|delete|clear|set|change|raise|lower|increase|reduce|update|no|stop)\b/i) && !asked) return null; // something to do, not a question
  if (has(/\bbudgets?\b/i) && !sub?.place) {
    const list = ctx.budgets(), b = sub?.category ? list.find((x) => x.name === sub.category) : null;
    if (sub?.category && !b) return out({ title: `${sub.category} budget`, words: 'No budget set', note: `Write “${sub.category.toLowerCase()} budget 5,000” to set one.` });
    if (!list.length) return out({ title: 'Budgets', words: 'No budgets yet', note: 'Write “groceries budget 10,000” to set one.' });
    const lim = b ? b.limit : list.reduce((a, x) => a + x.limit, 0), used = b ? b.spent : list.reduce((a, x) => a + x.spent, 0), l = lim - used;
    return out({ title: `${b ? b.name + ' budget' : 'Your budgets'}, ${l >= 0 ? 'left' : 'over by'}`, figure: Math.abs(l), tone: l < 0 ? 'bad' : '', note: `${money(used)} of ${money(lim)} used`, bar: lim > 0 ? used / lim : 0, rows: b ? [] : list.slice(0, 4).map((x) => ({ name: x.name, category: x.name, amount: x.remaining >= 0 ? `${round(x.remaining)} left` : `${round(-x.remaining)} over` })), more: { label: 'Open Plan', go: 'plan' } });
  }
  if (spendable || has(/\bcan\s+i\s+spend\b|\bsafe\s+to\s+spend\b|\bleft\s+to\s+spend\b/i)) {
    const s = ctx.safe();
    if (s.perDay === null) return out({ title: 'Safe to spend', words: 'Not known yet', note: 'Set a budget, or record two full months, and I can work it out.' });
    const want = spendable ? parseFloat(spendable.replace(/,/g, '')) : 0;
    if (want) { const ok = want <= s.left + 0.004; return out({ title: `${money(want)} ${ok ? 'fits' : 'is too much'}`, tone: ok ? 'good' : 'bad', words: ok ? 'Yes' : 'Not this month', note: ok ? `${money(s.left - want)} would be left ${s.basis} until the end of the month` : `Only ${money(s.left)} is left ${s.basis}, so it would be ${money(want - s.left)} over` }); }
    return out({ title: 'Safe to spend a day', figure: s.perDay, note: `${money(s.left)} left ${s.basis}, for ${s.days} ${s.days === 1 ? 'day' : 'days'}` });
  }

  // ---- questions about entries
  if (sub?.unknown) { if (!sure) return null; return out({ title: `Nothing found for “${sub.unknown}”`, words: 'No match', note: 'Try a category, a shop, a person, an account or a goal.' }); }
  const wantsIn = has(/\b(?:earn(?:ed|ings?)?|income|came\s+in|received|make|made)\b/i) || sub?.type === 'Income', wantsKept = has(/\b(?:sav(?:e|ed|ing)|kept|keep|left\s*over|left)\b/i) && !sub;
  if (!known && !p.given) return null;                     // "Swiggy" alone may become "Swiggy 250"
  if (!known && !sub && !wantsIn && !wantsKept) return null; // a date alone says nothing
  const type = wantsIn ? 'Income' : 'Expense', fit = (t) => (!min || t.amount > min) && (!max || t.amount < max) && (!sub || sub.test(t));
  const pick = (r, ty = type) => ctx.items.filter((t) => t.type === ty && t.date >= r.from && t.date <= r.to && fit(t));
  const name = sub ? sub.say : type === 'Income' ? 'Money in' : 'Spending', size = min ? ` over ${round(min)}` : max ? ` under ${round(max)}` : '';
  const range = p.kind === 'all' ? {} : { from: p.from, to: p.to };
  const list = pick(p), total = sum(list), more = list.length ? { label: list.length === 1 ? 'See the payment' : `See all ${list.length}`, filter: { ...(sub ? sub.filter : {}), type, ...range, ...(min ? { min } : {}), ...(max ? { max } : {}) } } : null;
  const top = (n) => { // the same payment coming back (rent) takes one line, not all of them
    const seen = new Map();
    for (const t of [...list].sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : -1))) { const k = `${t.desc || t.category}|${Math.round(t.amount * 100)}`; if (seen.has(k)) seen.get(k).n += 1; else seen.set(k, { t, n: 1 }); }
    return [...seen.values()].slice(0, n).map(({ t, n: k }) => ({ name: t.desc || t.category, sub: k > 1 ? `${k} times, last on ${fmtDay(t.date)}` : fmtDay(t.date), amount: money(t.amount), category: t.category, tx: t.id }));
  };
  const against = (v, r, l) => { if (!r) return ''; const b = sum(l), d = v - b; if (!l.length || b < 0.005) return ''; return Math.abs(d) < Math.max(b * 0.02, 1) ? `about the same as ${r.say}` : `${round(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than ${r.say}`; };
  // six months for a month, twelve for a year, days for a short stretch
  const bars = () => {
    const one = (from, to, label, on) => ({ label, value: sum(pick({ from, to })), on });
    if (p.kind === 'month') return Array.from({ length: 6 }, (_, i) => { const s = new Date(p.y, p.m - 5 + i, 1); return one(first(s.getFullYear(), s.getMonth()), last(s.getFullYear(), s.getMonth()), MONTHS_SHORT[s.getMonth()], i === 5); });
    if (p.kind === 'year') return Array.from({ length: 12 }, (_, i) => one(first(p.y, i), last(p.y, i), MONTHS_SHORT[i][0], true));
    if (p.kind === 'long' || p.kind === 'all') { const s = parseISODate(ctx.items.length && p.kind === 'all' ? ctx.items.reduce((a, t) => (t.date < a ? t.date : a), ctx.today) : p.from), e = parseISODate(ctx.today), n = Math.min(12, (e.getFullYear() - s.getFullYear()) * 12 + e.getMonth() - s.getMonth() + 1); return n < 2 ? [] : Array.from({ length: n }, (_, i) => { const x = new Date(e.getFullYear(), e.getMonth() - n + 1 + i, 1); return one(first(x.getFullYear(), x.getMonth()), last(x.getFullYear(), x.getMonth()), n > 7 ? MONTHS_SHORT[x.getMonth()][0] : MONTHS_SHORT[x.getMonth()], true); }); }
    const n = span(p.from, p.to); if (n < 2 || n > 31) return [];
    return Array.from({ length: n }, (_, i) => { const x = add(p.from, i), dt = parseISODate(x); return one(x, x, n <= 7 ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'][dt.getDay()] : i % 5 === 0 ? String(dt.getDate()) : '', true); });
  };
  const thing = sub ? sub.say : '', next = [];
  if (sub && p.kind === 'month') next.push({ label: 'The month before', q: `${thing} in ${MONTHS[(p.m + 11) % 12]}${p.m === 0 ? ' ' + (p.y - 1) : ''}` }, { label: 'This year', q: `${thing} this year` });
  else if (sub) next.push({ label: 'This month', q: `${thing} this month` });

  if (wantsKept) {
    const kept = (r) => sum(pick(r, 'Income')) - sum(pick(r, 'Expense')), v = kept(p), b = p.before ? kept(p.before) : 0;
    return out({ title: `${v >= 0 ? 'Kept' : 'Overspent'} ${p.say}`, figure: Math.abs(v), tone: v >= 0 ? 'good' : 'bad', note: `${money(sum(pick(p, 'Income')))} in, ${money(sum(pick(p, 'Expense')))} out${p.before && b ? `. ${round(Math.abs(v - b))} ${v >= b ? 'more' : 'less'} than ${p.before.say}` : ''}`, next: [{ label: 'Where did it go?', q: `where did my money go ${p.say}` }] });
  }
  if (other) {
    const l2 = pick(other), t2 = sum(l2), cap = (s) => s.replace(/^in /, '').replace(/^./, (c) => c.toUpperCase());
    return out({ title: `${name}${size}, ${p.say}`, figure: total, note: t2 || total ? `${Math.abs(total - t2) < 1 ? 'The same as' : `${round(Math.abs(total - t2))} ${total > t2 ? 'more' : 'less'} than`} ${other.say} (${money(t2)})` : 'Nothing in either', bars: [{ label: cap(other.say), value: t2, on: false }, { label: cap(p.say), value: total, on: true }], more, next });
  }
  if (has(/\bwhere\b|\bmost\s+on\b|\btop\s+(?:\d+\s+)?(?:categor|spend)|\bspend\s+(?:the\s+)?most\b/i) && !sub) {
    const by = new Map(); for (const t of list) by.set(t.category, (by.get(t.category) || 0) + t.amount);
    const cats = [...by].sort((a, b) => b[1] - a[1]);
    return out({ title: `Where your money went ${p.say}`, ...(cats.length ? { figure: total } : { words: 'Nothing recorded' }), rows: cats.slice(0, 5).map(([n, v]) => ({ name: n, category: n, amount: money(v), share: total ? v / total : 0, ask: `${n} ${p.say}` })), more });
  }
  if (has(/\b(?:biggest|largest|highest|most\s+expensive|top)\b/i)) {
    const n = +(q.match(/\btop\s+(\d+)\b/i) || q.match(/\b(\d+)\s+(?:biggest|largest|highest)\b/i) || [0, 3])[1] || 3, best = top(Math.min(n, 8));
    return out({ title: `Biggest ${type === 'Income' ? 'money in' : sub ? 'on ' + name : 'payments'} ${p.say}`, ...(best.length ? { figure: Math.max(...list.map((t) => t.amount)) } : { words: 'Nothing recorded' }), rows: best, more, next });
  }
  if (has(/\bhow\s+(?:many|often)\b|\btimes\b|\bcount\b/i)) return out({ title: `${name}${size}, ${p.say}`, words: `${list.length} ${list.length === 1 ? 'time' : 'times'}`, note: list.length ? `${money(total)} in all, about ${round(total / list.length)} each` : '', bars: list.length ? bars().map((b) => b) : [], more, next });
  if (has(/\b(?:average|avg|usually|normally|typical(?:ly)?|per\s+(?:day|month|week)|a\s+(?:day|month|week)|daily|monthly|weekly)\b/i)) {
    const daily = has(/\b(?:per\s+day|a\s+day|daily)\b/i) || p.given;
    if (daily) { const from = p.kind === 'all' && list.length ? list.reduce((a, t) => (t.date < a ? t.date : a), ctx.today) : p.from, n = span(from, p.to > ctx.today ? ctx.today : p.to); return out({ title: `${name}, a day ${p.say}`, figure: total / Math.max(n, 1), note: `${money(total)} over ${n} ${n === 1 ? 'day' : 'days'}`, bars: bars(), more, next }); }
    const now = parseISODate(ctx.today), start = ctx.items.reduce((a, t) => (t.date < a ? t.date : a), ctx.today).slice(0, 7), ms = [];
    for (let i = 1; i <= 6; i++) { const s = new Date(now.getFullYear(), now.getMonth() - i, 1), f0 = first(s.getFullYear(), s.getMonth()); if (f0.slice(0, 7) < start) break; ms.unshift({ label: MONTHS_SHORT[s.getMonth()], value: sum(pick({ from: f0, to: last(s.getFullYear(), s.getMonth()) })), on: true }); }
    const v = ms.length ? ms.reduce((a, x) => a + x.value, 0) / ms.length : 0;
    return out({ title: `${name}, an average month`, ...(ms.length ? { figure: v, note: `over your last ${ms.length} full ${ms.length === 1 ? 'month' : 'months'}`, bars: ms } : { words: 'Not known yet', note: 'This needs one full month of entries.' }), next: sub ? [{ label: 'This month', q: `${thing} this month` }] : [] });
  }
  const cmp = p.before ? against(total, p.before, pick(p.before)) : '';
  return out({ sure: known || p.given, title: `${name}${size}, ${p.say}`, ...(list.length ? { figure: total } : { words: 'Nothing recorded' }), note: list.length ? [`${list.length} ${list.length === 1 ? 'payment' : 'payments'}`, cmp].filter(Boolean).join(', ') : '', bars: list.length || p.kind === 'month' ? bars() : [], rows: list.length > 1 ? top(3) : [], more, next });
}

// Questions worth asking, made from what is in the list, for when the box is empty.
export function ideas(ctx) {
  const month = ctx.today.slice(0, 7), by = new Map(), out = [];
  for (const t of ctx.items) if (t.type === 'Expense' && t.date.startsWith(month)) by.set(t.category, (by.get(t.category) || 0) + t.amount);
  // the biggest one that moves: rent is the same every month
  const usual = [...by].map(([n, v]) => { const past = [1, 2, 3].map((i) => { const s = parseISODate(ctx.today); s.setDate(1); s.setMonth(s.getMonth() - i); const k = iso(s).slice(0, 7); return sum(ctx.items.filter((t) => t.category === n && t.type === 'Expense' && t.date.startsWith(k))); }); return { n, v, flat: Math.abs(v - median(past)) < v * 0.02 }; }).filter((x) => !x.flat).sort((a, b) => b.v - a.v);
  if (usual[0]) out.push(`How much on ${usual[0].n} this month?`);
  if (ctx.items.length) out.push('Where did my money go last month?');
  if (ctx.safe().perDay !== null) out.push('How much can I spend a day?');
  if (ctx.people().length) out.push('Who owes me?');
  if (ctx.goals.length) out.push(`How far is ${ctx.goals[0].name}?`);
  return out.slice(0, 4);
}
