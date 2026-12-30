// Answers questions typed into the box on Month: "food in November", "biggest payment last week", "who owes me", "can I spend
// 2,000?". Plain rules on this phone: the words are matched with your own categories, places, accounts, goals and dates.
// Nothing is sent anywhere, and nothing is changed by asking. With ctx.gu the answer is worded in Gujarati, in English letters.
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
function period(text, today, gu = false) {
  const L = (en, g) => (gu ? g : en);
  const now = parseISODate(today), y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const month = (yy, mm, say) => {
    const s = new Date(yy, mm, 1), Y = s.getFullYear(), M = s.getMonth(), here = Y === y && M === m, P = new Date(Y, M - 1, 1), py = P.getFullYear(), pm = P.getMonth();
    const to = here ? today : last(Y, M), prevTo = here && d < daysInMonth({ year: Y, month: M + 1 }) ? iso(new Date(py, pm, Math.min(d, daysInMonth({ year: py, month: pm + 1 })), 12)) : last(py, pm);
    return { kind: 'month', y: Y, m: M, from: first(Y, M), to, say: gu ? (say ? 'gaya mahine' : here ? 'aa mahine' : `${MONTHS[M]}${Y === y ? '' : ' ' + Y} ma`) : say || (here ? 'this month' : `in ${MONTHS[M]}${Y === y ? '' : ' ' + Y}`), before: { from: first(py, pm), to: prevTo, say: here && prevTo !== last(py, pm) ? L(`by the same day in ${MONTHS[pm]}`, `${MONTHS[pm]} ma aa j tarikh sudhi`) : L(`in ${MONTHS[pm]}`, MONTHS[pm]) } };
  };
  const year = (Y) => ({ kind: 'year', y: Y, from: `${Y}-01-01`, to: Y === y ? today : `${Y}-12-31`, say: Y === y ? L('this year', 'aa varse') : L(`in ${Y}`, `${Y} ma`), before: { from: `${Y - 1}-01-01`, to: Y === y ? `${Y - 1}${today.slice(4) === '-02-29' ? '-02-28' : today.slice(4)}` : `${Y - 1}-12-31`, say: Y === y ? L(`by the same day in ${Y - 1}`, `${Y - 1} ma aa j tarikh sudhi`) : L(`in ${Y - 1}`, `${Y - 1}`) } });
  const days = (from, to, say) => { const n = span(from, to); return { kind: 'days', from, to, say, before: { from: add(from, -n), to: add(from, -1), say: n === 1 ? L('the day before', 'aagla divas') : L(`in the ${n} days before`, `aagla ${n} divas`) } }; };
  const week = (back, say) => { const mon = add(today, -((now.getDay() + 6) % 7) - 7 * back), n = back ? 7 : span(mon, today); return { kind: 'days', from: mon, to: add(mon, n - 1), say, before: { from: add(mon, -7), to: add(mon, -7 + n - 1), say: back ? L('the week before', 'aagla athvadiya') : L('by the same day last week', 'gaya athvadiye aa j divas sudhi') } }; };
  let t = ` ${text} `, r;
  const cut = (re, make) => { const x = t.match(re); if (!x) return null; const v = make(x); if (!v) return null; t = t.replace(x[0], ' '); return { ...v, given: true }; };
  const one = (s) => takeDate(s, { today }).date;
  r = cut(/\b(?:between|from)\s+(.+?)\s+(?:and|to|till|until)\s+(\d.*?|[a-z]{3,9}\s+\d.*?|today|yesterday)(?=\s+(?:vs|on|for)\b|\s*$)/i, (x) => { const a = one(x[1]), b = one(x[2]); return a && b && a <= b ? days(a, b, L(`from ${fmtDay(a)} to ${fmtDay(b)}`, `${fmtDay(a)} thi ${fmtDay(b)} sudhi`)) : null; })
    || cut(/\bsince\s+(\d{1,2}\s+[a-z]+(?:\s+\d{4})?|[a-z]+\s+\d{1,2}|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i, (x) => { const a = one(x[1]); return a && a <= today ? days(a, today, L(`since ${fmtDay(a)}`, `${fmtDay(a)} thi`)) : null; })
    || cut(new RegExp(`\\bsince\\s+(${MON})\\b(?:\\s+(\\d{4}))?`, 'i'), (x) => { const M = monthOf(x[1]), Y = x[2] ? +x[2] : M > m ? y - 1 : y; return { ...days(first(Y, M), today, L(`since ${MONTHS[M]}`, `${MONTHS[M]} thi`)), kind: 'long' }; })
    || cut(/\b(?:in\s+)?(?:the\s+)?(?:last|past)\s+(\d{1,3})\s+(days?|weeks?|months?)\b/i, (x) => { const n = +x[1]; if (!n) return null; if (/^m/i.test(x[2])) { const s = new Date(y, m - n + 1, 1); return { ...days(first(s.getFullYear(), s.getMonth()), today, L(`in the last ${n} months`, `chhella ${n} mahina ma`)), kind: 'long' }; } const q = /^w/i.test(x[2]) ? n * 7 : n; return days(add(today, -q + 1), today, L(`in the last ${x[1]} ${x[2]}`, `chhella ${x[1]} ${/^w/i.test(x[2]) ? 'athvadiya' : 'divas'} ma`)); })
    || cut(/\b(?:the\s+)?day\s+before\s+yesterday\b/i, () => days(add(today, -2), add(today, -2), L('the day before yesterday', 'parmdivase')))
    || cut(/\byesterday\b/i, () => days(add(today, -1), add(today, -1), L('yesterday', 'gaikale'))) || cut(/\btoday\b/i, () => days(today, today, L('today', 'aaje')))
    || cut(/\b(?:this|the)\s+week\b/i, () => week(0, L('this week', 'aa athvadiye'))) || cut(/\blast\s+week\b/i, () => week(1, L('last week', 'gaya athvadiye')))
    || cut(/\b(this|last)\s+weekend\b/i, (x) => { const sat = add(today, -((now.getDay() + 1) % 7) - (x[1].toLowerCase() === 'last' && [0, 6].includes(now.getDay()) ? 7 : 0)); return { ...days(sat, add(sat, 1), L(`${x[1].toLowerCase()} weekend`, x[1].toLowerCase() === 'last' ? 'gaya weekend ma' : 'aa weekend ma')), before: { from: add(sat, -7), to: add(sat, -6), say: L('the weekend before', 'aagla weekend') } }; })
    || cut(/\b(?:this|the)\s+month\b/i, () => month(y, m)) || cut(/\blast\s+month\b/i, () => month(y, m - 1, 'last month'))
    || cut(/\bthis\s+year\b/i, () => year(y)) || cut(/\blast\s+year\b/i, () => year(y - 1))
    || cut(/\b(?:ever|all\s+time|in\s+total|altogether|overall)\b/i, () => ({ kind: 'all', from: '0000-01-01', to: '9999-12-31', say: L('in all', 'atyar sudhi'), before: null }))
    || cut(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MON})\\b(?:\\s+\\d{4})?|\\b(?:${MON})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\d)`, 'i'), (x) => { const a = one(x[0]); return a ? days(a, a, L(`on ${fmtDay(a)}`, `${fmtDay(a)} na roj`)) : null; })
    || cut(new RegExp(`\\b(?:(?:in|for|during|of)\\s+)?(${MON})\\b(?:\\s+(20\\d\\d))?`, 'i'), (x) => { const M = monthOf(x[1]); return month(x[2] ? +x[2] : M > m ? y - 1 : y, M); })
    || cut(/\b(?:in|for|during)?\s*(20\d\d)\b/i, (x) => (+x[1] <= y ? year(+x[1]) : null))
    || cut(/\bon\s+(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/i, (x) => { const a = one(x[0]); return a ? days(a, a, L(`on ${fmtDay(a)}`, `${fmtDay(a)} na roj`)) : null; });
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
// The state of a goal in Gujarati, from the same plan the English line is made of.
export function goalLine(g) {
  const p = g.plan, f = (v) => fmtMoney(v, g.currency);
  if (!p) return '';
  if (p.status === 'done') return 'Goal puro thayo.';
  if (p.passed) return `Tarikh jati rahi, ${f(p.remaining)} baki che.`;
  if (p.hasDeadline && p.needSave) return `Mahine ${f(p.needSave)} joiye${p.hasHistory ? `, ane hamna ${f(Math.max(p.projectedSave, 0))} bache che. ${p.enough ? 'Barabar chale che.' : 'Thodu pachal che.'}` : '.'}`;
  if (p.finishMonths) return `Hamna ni jhadape lagbhag ${p.finishMonths} mahina lagse.`;
  return p.hasHistory ? 'Haju dar mahine kai bachtu nathi.' : 'Aavak ane kharcha ni entry karo, pachi hu kahi shakish.';
}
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
  // "can I spend 2,000?": an amount, not the year
  let spendable = null;
  if (/\bcan\s+i\s+(?:spend|afford|buy)\b|\bafford\b/i.test(q)) text = text.replace(/\d[\d,]*(?:\.\d+)?/, (n) => { spendable = n; return ' '; });
  const vs = text.match(/^(.*?)\s+(?:vs\.?|versus|compared\s+(?:to|with)|against)\s+(.+)$/i);
  const sure = asked || !!vs;
  const gu = !!ctx.gu, L = (en, g) => (gu ? g : en);
  const { p, text: rest } = period(vs ? vs[1] : text, ctx.today, gu), other = vs ? period(vs[2], ctx.today, gu).p : null;
  const left = rest.replace(/\btop\s+\d+\b|\b\d+\s+(?:biggest|largest|highest)\b/i, ' ');
  if (/\d/.test(left) && !sure) return null; // an amount and no question: something to add
  const has = (re) => re.test(said), money = (v) => fmtMoney(v, ctx.currency), round = (v) => fmtRound(v, ctx.currency);
  const known = sure || SOFT.test(said);
  const out = (a) => ({ sure: true, bars: [], rows: [], next: [], ...a });

  // ---- things that are not about entries
  if (has(/\bowes?\s+me\b|\bwho\s+owes\b|\bowed\s+to\s+me\b|\bdoes\s+\S+(?:\s+\S+)?\s+owe\b/i)) {
    const people = ctx.people(), who = people.filter((g) => new RegExp(`\\b${firstName(g.name).replace(/[^\p{L}\p{N} ]/gu, '')}\\b`, 'iu').test(q)), list = who.length ? who : people;
    if (!list.length) return out({ title: L('Who owes me', 'Kona pase thi levana'), words: L('Nobody owes you anything', 'Koi pase thi levana nathi') });
    const tot = {}; for (const g of list) for (const [c, v] of Object.entries(g.totals)) tot[c] = (tot[c] || 0) + v;
    return out({ title: who.length ? L(`${firstName(list[0].name)} ${owes(list[0].name)} you`, `${firstName(list[0].name)} pase thi levana`) : L('Owed to you', 'Tamare levana'), words: Object.entries(tot).map(([c, v]) => fmtMoney(v, c)).join(' + '), note: who.length ? list[0].open.map((d) => d.note).filter(Boolean).join(', ') : L(`by ${list.length} ${list.length === 1 ? 'person' : 'people'}`, `${list.length} jana pase thi`), rows: who.length ? [] : list.slice(0, 4).map((g) => ({ name: g.name, amount: Object.entries(g.totals).map(([c, v]) => fmtMoney(v, c)).join(' + ') })), more: { label: L('Open Who owes me', 'List kholo'), go: 'owed' } });
  }
  const all = `${left} ${named}`;
  if (has(/\bbalances?\b|\bdo\s+i\s+have\b|\bhow\s+much\s+(?:is\s+)?(?:there\s+)?in\b.*\b(?:account|bank|cash|wallet|card)\b/i) || (known && !p.given && !has(/\b(?:spen[dt]|spending|paid|pay)\b/i) && matchAccount(all.replace(SKIP, ' '), ctx.accounts, { whole: true }))) {
    const acc = matchAccount(all.replace(SKIP, ' '), ctx.accounts), list = acc ? [acc] : ctx.accounts;
    if (!list.length) return out({ title: 'Balance', words: L('No accounts yet', 'Haju koi account nathi'), note: L('Add your accounts in Plan and I keep their balances.', 'Plan ma tamara account umero, pachi balance hu ganish.'), more: { label: L('Open Plan', 'Plan kholo'), go: 'plan' } });
    const same = list.every((a) => a.currency === list[0].currency);
    return out({ title: acc ? L(`In ${acc.name}`, `${acc.name} ma`) : L('In your accounts', 'Tamara account ma'), ...(same ? { figure: sum(list.map((a) => ({ amount: a.balance }))), currency: list[0].currency } : { words: L(`${list.length} accounts`, `${list.length} account`) }), rows: acc ? [] : list.map((a) => ({ name: a.name, amount: fmtMoney(a.balance, a.currency) })), more: { label: L('Open Plan', 'Plan kholo'), go: 'plan' } });
  }
  if (has(/\b(?:bills?|due|upcoming|coming\s+up)\b/i) && !has(/\bbills?\b.*\b(?:last|in|spent|spend|paid)\b/i)) {
    const list = ctx.upcoming(), total = list.filter((b) => b.type === 'Expense').reduce((a, b) => a + b.amount, 0);
    return out({ title: L('Due in the next 14 days', 'Aavta 14 divas ma bharvana'), ...(list.length ? { figure: total } : { words: L('Nothing is due', 'Kai bharvanu nathi') }), note: list.length ? L(`${list.filter((b) => b.type === 'Expense').length} payments`, `${list.filter((b) => b.type === 'Expense').length} payment`) : L('Payments you set to repeat show up here.', 'Je payment repeat par hoy te ahi dekhay che.'), rows: list.slice(0, 5).map((b) => ({ name: b.name, sub: fmtDay(b.due), amount: `${b.type === 'Income' ? '+' : ''}${money(b.amount)}`, category: b.category })), more: { label: L('Open Plan', 'Plan kholo'), go: 'plan' } });
  }
  const goal = ctx.goals.find((g) => all.toLowerCase().includes(g.name.toLowerCase()) || g.name.toLowerCase().split(/\s+/).some((w) => w.length > 3 && new RegExp(`\\b${w.replace(/[^\p{L}\p{N}]/gu, '')}\\b`, 'iu').test(all)));
  if ((goal && (known || has(/\bgoal\b/i))) || has(/\bgoals?\b/i)) {
    if (!goal && ctx.goals.length > 1) return out({ title: L('Savings goals', 'Bachat na goal'), words: L(`${ctx.goals.length} goals`, `${ctx.goals.length} goal`), rows: ctx.goals.slice(0, 5).map((x) => ({ name: x.name, sub: L(x.detail, goalLine(x)), amount: fmtPct(x.progress) })), more: { label: L('Open Plan', 'Plan kholo'), go: 'plan' } });
    const g = goal || ctx.goals[0];
    if (!g) return out({ title: L('Savings goals', 'Bachat na goal'), words: L('No goals yet', 'Haju koi goal nathi'), note: L('Write “save 50,000 for a trip by June” to start one.', 'Sharu karva lakho: “June sudhi trip mate 50,000 bachavva che”.') });
    return out({ title: g.name, words: fmtPct(g.progress), note: L(`${fmtMoney(g.saved, g.currency)} of ${fmtMoney(g.target, g.currency)}. ${g.detail}`, `${fmtMoney(g.target, g.currency)} mathi ${fmtMoney(g.saved, g.currency)} thaya. ${goalLine(g)}`), bar: g.progress, more: { label: L('Open Plan', 'Plan kholo'), go: 'plan' } });
  }
  const sub = named ? place(named, ctx) : subject(left, ctx);
  if (has(/^\s*(?:remove|delete|clear|set|change|raise|lower|increase|reduce|update|no|stop)\b/i) && !asked) return null; // something to do, not a question
  if (has(/\bbudgets?\b/i) && !sub?.place) {
    const list = ctx.budgets(), b = sub?.category ? list.find((x) => x.name === sub.category) : null;
    if (sub?.category && !b) return out({ title: L(`${sub.category} budget`, `${sub.category} nu budget`), words: L('No budget set', 'Budget nathi rakhyu'), note: L(`Write “${sub.category.toLowerCase()} budget 5,000” to set one.`, `Rakhva lakho: “${sub.category.toLowerCase()} nu budget 5,000”.`) });
    if (!list.length) return out({ title: 'Budget', words: L('No budgets yet', 'Haju koi budget nathi'), note: L('Write “groceries budget 10,000” to set one.', 'Rakhva lakho: “kariyana nu budget 10,000”.') });
    const lim = b ? b.limit : list.reduce((a, x) => a + x.limit, 0), used = b ? b.spent : list.reduce((a, x) => a + x.spent, 0), l = lim - used;
    return out({ title: L(`${b ? b.name + ' budget' : 'Your budgets'}, ${l >= 0 ? 'left' : 'over by'}`, `${b ? b.name + ' nu budget' : 'Tamara budget'}, ${l >= 0 ? 'baki' : 'vadhare gaya'}`), figure: Math.abs(l), tone: l < 0 ? 'bad' : '', note: L(`${money(used)} of ${money(lim)} used`, `${money(lim)} mathi ${money(used)} vapraya`), bar: lim > 0 ? used / lim : 0, rows: b ? [] : list.slice(0, 4).map((x) => ({ name: x.name, category: x.name, amount: x.remaining >= 0 ? L(`${round(x.remaining)} left`, `${round(x.remaining)} baki`) : L(`${round(-x.remaining)} over`, `${round(-x.remaining)} vadhare`) })), more: { label: L('Open Plan', 'Plan kholo'), go: 'plan' } });
  }
  if (spendable || has(/\bcan\s+i\s+spend\b|\bsafe\s+to\s+spend\b|\bleft\s+to\s+spend\b/i)) {
    const s = ctx.safe();
    if (s.perDay === null) return out({ title: L('Safe to spend', 'Ketla vapri shakay'), words: L('Not known yet', 'Haju khabar nathi'), note: L('Set a budget, or record two full months, and I can work it out.', 'Budget rakho, athva be pura mahina ni entry karo, pachi hu gani shakish.') });
    const want = spendable ? parseFloat(spendable.replace(/,/g, '')) : 0;
    if (want) { const ok = want <= s.left + 0.004; return out({ title: L(`${money(want)} ${ok ? 'fits' : 'is too much'}`, `${money(want)} ${ok ? 'chalse' : 'vadhare che'}`), tone: ok ? 'good' : 'bad', words: ok ? L('Yes', 'Ha') : L('Not this month', 'Aa mahine nahi'), note: ok ? L(`${money(s.left - want)} would be left ${s.basis} until the end of the month`, `Pachi mahina na ant sudhi ${money(s.left - want)} baki rahese (${s.basisGu || s.basis})`) : L(`Only ${money(s.left)} is left ${s.basis}, so it would be ${money(want - s.left)} over`, `${money(s.left)} j baki che (${s.basisGu || s.basis}), etle ${money(want - s.left)} vadhare thase`) }); }
    return out({ title: L('Safe to spend a day', 'Roj na atla vapri shako'), figure: s.perDay, note: L(`${money(s.left)} left ${s.basis}, for ${s.days} ${s.days === 1 ? 'day' : 'days'}`, `${s.days} divas mate ${money(s.left)} baki che (${s.basisGu || s.basis})`) });
  }

  // ---- questions about entries
  if (sub?.unknown) { if (!sure) return null; return out({ miss: sub.unknown, title: L(`Nothing found for “${sub.unknown}”`, `“${sub.unknown}” mate kai malyu nahi`), words: L('No match', 'Nathi malyu'), note: L('Try a category, a shop, a person, an account or a goal.', 'Category, dukan, vyakti, account ke goal nu naam lakhi juo.') }); }
  const wantsIn = has(/\b(?:earn(?:ed|ings?)?|income|came\s+in|received|make|made)\b/i) || sub?.type === 'Income', wantsKept = has(/\b(?:sav(?:e|ed|ing)|kept|keep|left\s*over|left)\b/i) && !sub;
  if (!known && !p.given) return null;                     // "Swiggy" alone may become "Swiggy 250"
  if (!known && !sub && !wantsIn && !wantsKept) return null; // a date alone says nothing
  const type = wantsIn ? 'Income' : 'Expense', fit = (t) => (!min || t.amount > min) && (!max || t.amount < max) && (!sub || sub.test(t));
  const pick = (r, ty = type) => ctx.items.filter((t) => t.type === ty && t.date >= r.from && t.date <= r.to && fit(t));
  const name = sub ? sub.say : type === 'Income' ? L('Money in', 'Aavak') : L('Spending', 'Kharcho'), size = min ? L(` over ${round(min)}`, ` (${round(min)} thi vadhare)`) : max ? L(` under ${round(max)}`, ` (${round(max)} thi ochha)`) : '';
  const range = p.kind === 'all' ? {} : { from: p.from, to: p.to };
  const list = pick(p), total = sum(list), more = list.length ? { label: list.length === 1 ? L('See the payment', 'Payment juo') : L(`See all ${list.length}`, `Badha ${list.length} juo`), filter: { ...(sub ? sub.filter : {}), type, ...range, ...(min ? { min } : {}), ...(max ? { max } : {}) } } : null;
  const top = (n) => { // the same payment coming back (rent) takes one line, not all of them
    const seen = new Map();
    for (const t of [...list].sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : -1))) { const k = `${t.desc || t.category}|${Math.round(t.amount * 100)}`; if (seen.has(k)) seen.get(k).n += 1; else seen.set(k, { t, n: 1 }); }
    return [...seen.values()].slice(0, n).map(({ t, n: k }) => ({ name: t.desc || t.category, sub: k > 1 ? L(`${k} times, last on ${fmtDay(t.date)}`, `${k} vaar, chhelle ${fmtDay(t.date)}`) : fmtDay(t.date), amount: money(t.amount), category: t.category, tx: t.id }));
  };
  const against = (v, r, l) => { if (!r) return ''; const b = sum(l), d = v - b; if (!l.length || b < 0.005) return ''; return Math.abs(d) < Math.max(b * 0.02, 1) ? L(`about the same as ${r.say}`, `${r.say} jetlu j`) : L(`${round(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than ${r.say}`, `${r.say} karta ${round(Math.abs(d))} ${d > 0 ? 'vadhare' : 'ochha'}`); };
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
  if (sub && p.kind === 'month') next.push({ label: L('The month before', 'Aagla mahine'), q: `${thing} ${L('in ', '')}${MONTHS[(p.m + 11) % 12]}${p.m === 0 ? ' ' + (p.y - 1) : ''}${L('', ' ma ketla gaya?')}` }, { label: L('This year', 'Aa varse'), q: L(`${thing} this year`, `${thing} ma aa varse ketla gaya?`) });
  else if (sub) next.push({ label: L('This month', 'Aa mahine'), q: L(`${thing} this month`, `${thing} ma aa mahine ketla gaya?`) });

  if (wantsKept) {
    const kept = (r) => sum(pick(r, 'Income')) - sum(pick(r, 'Expense')), v = kept(p), b = p.before ? kept(p.before) : 0;
    return out({ title: L(`${v >= 0 ? 'Kept' : 'Overspent'} ${p.say}`, `${p.say.replace(/^./, (c) => c.toUpperCase())} ${v >= 0 ? 'bachya' : 'aavak karta vadhare vapraya'}`), figure: Math.abs(v), tone: v >= 0 ? 'good' : 'bad', note: L(`${money(sum(pick(p, 'Income')))} in, ${money(sum(pick(p, 'Expense')))} out${p.before && b ? `. ${round(Math.abs(v - b))} ${v >= b ? 'more' : 'less'} than ${p.before.say}` : ''}`, `${money(sum(pick(p, 'Income')))} aavya, ${money(sum(pick(p, 'Expense')))} gaya${p.before && b ? `. ${p.before.say} karta ${round(Math.abs(v - b))} ${v >= b ? 'vadhare' : 'ochha'} bachya` : ''}`), next: [{ label: L('Where did it go?', 'Kya gaya?'), q: L(`where did my money go ${p.say}`, `${p.say} paisa kya gaya?`) }] });
  }
  if (other) {
    const l2 = pick(other), t2 = sum(l2), cap = (s) => s.replace(/^in | ma$/g, '').replace(/^./, (c) => c.toUpperCase());
    return out({ title: `${name}${size}, ${p.say}`, figure: total, note: t2 || total ? L(`${Math.abs(total - t2) < 1 ? 'The same as' : `${round(Math.abs(total - t2))} ${total > t2 ? 'more' : 'less'} than`} ${other.say} (${money(t2)})`, `${other.say} (${money(t2)}) ${Math.abs(total - t2) < 1 ? 'jetlu j' : `karta ${round(Math.abs(total - t2))} ${total > t2 ? 'vadhare' : 'ochha'}`}`) : L('Nothing in either', 'Banne ma kai nathi'), bars: [{ label: cap(other.say), value: t2, on: false }, { label: cap(p.say), value: total, on: true }], more, next });
  }
  if (has(/\bwhere\b|\bmost\s+on\b|\btop\s+(?:\d+\s+)?(?:categor|spend)|\bspend\s+(?:the\s+)?most\b/i) && !sub) {
    const by = new Map(); for (const t of list) by.set(t.category, (by.get(t.category) || 0) + t.amount);
    const cats = [...by].sort((a, b) => b[1] - a[1]);
    return out({ title: L(`Where your money went ${p.say}`, `${p.say.replace(/^./, (c) => c.toUpperCase())} paisa kya gaya`), ...(cats.length ? { figure: total } : { words: L('Nothing recorded', 'Koi entry nathi') }), rows: cats.slice(0, 5).map(([n, v]) => ({ name: n, category: n, amount: money(v), share: total ? v / total : 0, ask: L(`${n} ${p.say}`, `${n} ma ${p.say} ketla gaya?`) })), more });
  }
  if (has(/\b(?:biggest|largest|highest|most\s+expensive|top)\b/i)) {
    const n = +(q.match(/\btop\s+(\d+)\b/i) || q.match(/\b(\d+)\s+(?:biggest|largest|highest)\b/i) || [0, 3])[1] || 3, best = top(Math.min(n, 8));
    return out({ title: L(`Biggest ${type === 'Income' ? 'money in' : sub ? 'on ' + name : 'payments'} ${p.say}`, `Sauthi mota ${type === 'Income' ? 'aavela paisa' : 'kharcha'}${sub ? ` (${name})` : ''}, ${p.say}`), ...(best.length ? { figure: Math.max(...list.map((t) => t.amount)) } : { words: L('Nothing recorded', 'Koi entry nathi') }), rows: best, more, next });
  }
  if (has(/\bhow\s+(?:many|often)\b|\btimes\b|\bcount\b/i)) return out({ title: `${name}${size}, ${p.say}`, words: L(`${list.length} ${list.length === 1 ? 'time' : 'times'}`, `${list.length} vaar`), note: list.length ? L(`${money(total)} in all, about ${round(total / list.length)} each`, `Kul ${money(total)}, ek vaar na sarerash ${round(total / list.length)}`) : '', bars: list.length ? bars().map((b) => b) : [], more, next });
  if (has(/\b(?:average|avg|usually|normally|typical(?:ly)?|per\s+(?:day|month|week)|a\s+(?:day|month|week)|daily|monthly|weekly)\b/i)) {
    const daily = has(/\b(?:per\s+day|a\s+day|daily)\b/i) || p.given;
    if (daily) { const from = p.kind === 'all' && list.length ? list.reduce((a, t) => (t.date < a ? t.date : a), ctx.today) : p.from, n = span(from, p.to > ctx.today ? ctx.today : p.to); return out({ title: L(`${name}, a day ${p.say}`, `${name}, roj na (${p.say})`), figure: total / Math.max(n, 1), note: L(`${money(total)} over ${n} ${n === 1 ? 'day' : 'days'}`, `${n} divas ma ${money(total)}`), bars: bars(), more, next }); }
    const now = parseISODate(ctx.today), start = ctx.items.reduce((a, t) => (t.date < a ? t.date : a), ctx.today).slice(0, 7), ms = [];
    for (let i = 1; i <= 6; i++) { const s = new Date(now.getFullYear(), now.getMonth() - i, 1), f0 = first(s.getFullYear(), s.getMonth()); if (f0.slice(0, 7) < start) break; ms.unshift({ label: MONTHS_SHORT[s.getMonth()], value: sum(pick({ from: f0, to: last(s.getFullYear(), s.getMonth()) })), on: true }); }
    const v = ms.length ? ms.reduce((a, x) => a + x.value, 0) / ms.length : 0;
    return out({ title: L(`${name}, an average month`, `${name}, mahine sarerash`), ...(ms.length ? { figure: v, note: L(`over your last ${ms.length} full ${ms.length === 1 ? 'month' : 'months'}`, `chhella ${ms.length} pura mahina parthi`), bars: ms } : { words: L('Not known yet', 'Haju khabar nathi'), note: L('This needs one full month of entries.', 'Aa mate ek pura mahina ni entry joiye.') }), next: sub ? [{ label: L('This month', 'Aa mahine'), q: L(`${thing} this month`, `${thing} ma aa mahine ketla gaya?`) }] : [] });
  }
  const cmp = p.before ? against(total, p.before, pick(p.before)) : '';
  return out({ sure: known || p.given, title: `${name}${size}, ${p.say}`, ...(list.length ? { figure: total } : { words: L('Nothing recorded', 'Koi entry nathi') }), note: list.length ? [L(`${list.length} ${list.length === 1 ? 'payment' : 'payments'}`, `${list.length} payment`), cmp].filter(Boolean).join(', ') : '', bars: list.length || p.kind === 'month' ? bars() : [], rows: list.length > 1 ? top(3) : [], more, next });
}

// Questions worth asking, made from what is in the list, for when the box is empty.
export function ideas(ctx) {
  const month = ctx.today.slice(0, 7), by = new Map(), out = [];
  for (const t of ctx.items) if (t.type === 'Expense' && t.date.startsWith(month)) by.set(t.category, (by.get(t.category) || 0) + t.amount);
  // the biggest one that moves: rent is the same every month
  const usual = [...by].map(([n, v]) => { const past = [1, 2, 3].map((i) => { const s = parseISODate(ctx.today); s.setDate(1); s.setMonth(s.getMonth() - i); const k = iso(s).slice(0, 7); return sum(ctx.items.filter((t) => t.category === n && t.type === 'Expense' && t.date.startsWith(k))); }); return { n, v, flat: Math.abs(v - median(past)) < v * 0.02 }; }).filter((x) => !x.flat).sort((a, b) => b.v - a.v);
  const L = (en, g) => (ctx.gu ? g : en);
  if (usual[0]) out.push(L(`How much on ${usual[0].n} this month?`, `${usual[0].n} ma aa mahine ketla gaya?`));
  if (ctx.items.length) out.push(L('How am I doing this month?', 'Aa mahine hisab kevo che?'));
  if (ctx.safe().perDay !== null) out.push(L('How much can I spend a day?', 'Roj na ketla vapri saku?'));
  if (ctx.people().length) out.push(L('Who owes me?', 'Kona pase thi paisa levana che?'));
  if (ctx.goals.length) out.push(L(`How far is ${ctx.goals[0].name}?`, `${ctx.goals[0].name} goal ketle pahochyo?`));
  return out.slice(0, 4);
}
