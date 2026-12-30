// What Insights shows, worked out from the entries: comparisons with your own usual, findings, money flow, places, times of
// day, and "what if". Plain arithmetic on this phone: no screen code here, and nothing is saved or sent.
import { toISODate } from './store.js';
import { fmtMoney, fmtRound, fmtDay, fmtPct, WEEKDAYS, MONTHS_SHORT, keyOf, keyStr, keyEq, prevKey, daysInMonth, inMonth, fullMonths, median, payeeKey, pace, trend, goalPlans } from './analytics.js';

const sum = (list, f = (x) => x) => list.reduce((a, x) => a + f(x), 0);
const mean = (list) => (list.length ? sum(list) / list.length : 0);
const dayOf = (t) => +t.date.slice(8, 10);
// Up to which day a month is counted: today for the running month (so the same days are compared), otherwise all of it.
const cutOff = (key, now) => (keyEq(key, keyOf(toISODate(now))) && now.getDate() < daysInMonth(key) ? now.getDate() : 31);
const add = (map, k, v) => map.set(k, (map.get(k) || 0) + v);

// Every spending category this month next to its own usual: the average, lowest and highest of the earlier months, counted
// up to the same day. `spark` is the last six months, this one included.
export function categoryUsual(items, key, now = new Date()) {
  const upTo = cutOff(key, now), months = fullMonths(items, key), keys = months.map(keyStr), here = keyStr(key);
  const by = new Map();
  for (const t of items) {
    if (t.type !== 'Expense' || dayOf(t) > upTo) continue;
    const ks = t.date.slice(0, 7);
    if (ks !== here && !keys.includes(ks)) continue;
    if (!by.has(t.category)) by.set(t.category, { m: new Map(), count: 0 });
    const c = by.get(t.category);
    add(c.m, ks, t.amount);
    if (ks === here) c.count += 1;
  }
  const rows = [...by.entries()].map(([name, c]) => {
    const past = keys.map((k) => c.m.get(k) || 0), total = c.m.get(here) || 0;
    const known = past.length >= 2;
    return { name, total, count: c.count, months: past.length, usual: known ? mean(past) : null, lo: known ? Math.min(...past) : null, hi: known ? Math.max(...past) : null, spark: [...past.slice(0, 5).reverse(), total] };
  });
  const all = sum(rows, (r) => r.total);
  return rows.map((r) => ({ ...r, share: all > 0 ? r.total / all : 0, diff: r.usual === null ? null : r.total - r.usual })).sort((a, b) => b.total - a.total || (b.usual || 0) - (a.usual || 0));
}

// Where the money went by name: how often, how much altogether.
export function places(items, inScope) {
  const by = new Map();
  for (const t of items) {
    if (t.type !== 'Expense' || !t.desc || !inScope(t)) continue;
    const k = payeeKey(t);
    let p = by.get(k);
    if (!p) { p = { key: k, name: t.desc, category: t.category, total: 0, count: 0, last: '' }; by.set(k, p); }
    p.total += t.amount; p.count += 1;
    if (t.date >= p.last) { p.last = t.date; p.name = t.desc; p.category = t.category; }
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

// Names of payments that are settled before the month begins: the repeating ones, and what the recurring rules add.
export function fixedKeys(subs, rules) {
  return new Set([...subs.map((x) => x.key), ...rules.filter((r) => r.type === 'Expense').map(payeeKey)]);
}

// Money in on the left, where it went on the right. What came in and what went out always add up to the same height:
// money that was not spent is "Kept", and spending above the income came "From savings".
export function flow(summary, { top = 5, sources = 3 } = {}) {
  const fold = (list, n, rest) => (list.length <= n + 1 ? list : [...list.slice(0, n), { name: rest, total: sum(list.slice(n), (x) => x.total), rest: true }]);
  const left = fold(summary.incomeByCategory.filter((x) => x.total > 0), sources, 'Other sources');
  const right = fold(summary.expenseByCategory.filter((x) => x.total > 0), top, 'Everything else');
  const gap = summary.income - summary.expense;
  if (gap > 0.004) right.push({ name: 'Kept', total: gap, kept: true });
  else if (gap < -0.004 && summary.income > 0) left.push({ name: 'From savings', total: -gap, savings: true });
  return { left, right, total: Math.max(summary.income, summary.expense) };
}

// Which part of which weekday costs the most: this month and the two before it, without the fixed payments (rent would
// drown everything else). Each cell is what such a part of the day costs on average.
export const DAY_PARTS = [['Morning', 5, 11], ['Midday', 11, 16], ['Evening', 16, 20], ['Night', 20, 29]];
export function timeGrid(items, key, fixed, now = new Date()) {
  const keys = [key, ...fullMonths(items, key, 2)], ks = keys.map(keyStr), today = toISODate(now);
  const pool = items.filter((t) => t.type === 'Expense' && ks.includes(t.date.slice(0, 7)) && t.date <= today && !fixed.has(payeeKey(t)));
  const timed = pool.filter((t) => /^\d\d:/.test(t.time || ''));
  if (timed.length < 20 || timed.length < pool.length * 0.6) return null;
  const often = new Array(7).fill(0);
  for (const k of keys) for (let d = 1; d <= daysInMonth(k); d++) if (`${keyStr(k)}-${String(d).padStart(2, '0')}` <= today) often[new Date(k.year, k.month - 1, d).getDay()] += 1;
  const cells = DAY_PARTS.map(() => [1, 2, 3, 4, 5, 6, 0].map((w) => ({ weekday: w, total: 0, count: 0 })));
  for (const t of timed) {
    const h = +t.time.slice(0, 2), part = DAY_PARTS.findIndex(([, a, b]) => (h >= a && h < b) || (h < 5 && b > 24));
    const [y, m, d] = t.date.split('-').map(Number), col = (new Date(y, m - 1, d).getDay() + 6) % 7; // an hour past midnight stays with its own date
    const c = cells[part][col]; c.total += t.amount; c.count += 1;
  }
  let best = null;
  cells.forEach((row, p) => row.forEach((c) => { c.average = c.total / Math.max(often[c.weekday], 1); c.label = `${WEEKDAYS[c.weekday]} ${DAY_PARTS[p][0].toLowerCase()}`; if (!best || c.average > best.average) best = c; }));
  return { cells, best, months: keys.length };
}

// Things worth knowing, most money first. Each has a title that says it, one line that shows why, and where to look.
export function findings(items, key, currency, { subs = [], fixed = new Set(), usual = [], summary, streak = 0, now = new Date(), limit = 4 } = {}) {
  const m = (v) => fmtRound(v, currency), exact = (v) => fmtMoney(v, currency), upTo = cutOff(key, now), partial = upTo < 31, by = partial ? ' by now' : '';
  const spent = summary.expense, out = [];
  if (!summary.count) return out;
  for (const c of usual) {
    if (c.usual === null || Math.abs(c.diff) < Math.max(spent * 0.02, 1) || Math.abs(c.diff) < Math.max(c.usual, 1) * 0.25) continue;
    const up = c.diff > 0;
    out.push({ kind: up ? 'up' : 'down', tone: up ? 'bad' : 'good', category: c.name, spark: c.spark, impact: Math.abs(c.diff) * (up ? 1 : 0.7),
      title: c.usual > 0 && c.total > 0 ? `${c.name} is ${fmtPct(Math.abs(c.diff) / c.usual)} ${up ? 'above' : 'below'} usual` : up ? `${c.name} is new` : `Nothing on ${c.name}${partial ? ' yet' : ''}`,
      detail: `${m(c.total)}, usually about ${m(c.usual)}${by}` });
  }
  // one payment at least three times what is normal for its category
  const sizes = new Map();
  for (const t of items) if (t.type === 'Expense' && !inMonth(t, key)) { if (!sizes.has(t.category)) sizes.set(t.category, []); sizes.get(t.category).push(t.amount); }
  for (const t of items) {
    const s = sizes.get(t.category);
    if (t.type !== 'Expense' || !inMonth(t, key) || !s || s.length < 5 || fixed.has(payeeKey(t))) continue;
    const normal = median(s);
    if (t.amount >= normal * 3 && t.amount >= spent * 0.04) out.push({ kind: 'large', tone: 'info', category: t.category, tx: t.id, impact: (t.amount - normal) * 0.8, title: `${t.desc || t.category} was a large payment`, detail: `${exact(t.amount)} on ${fmtDay(t.date)}. ${t.category} is usually about ${m(normal)} each` });
  }
  for (const x of subs) if (x.was && !x.stopped && x.lastDate.slice(0, 7) >= keyStr(prevKey(key))) {
    const year = (x.monthly * 12 * (x.amount - x.was)) / x.amount, up = year > 0;
    out.push({ kind: 'price', tone: up ? 'bad' : 'good', category: x.category, impact: Math.abs(year), title: `${x.desc} costs ${up ? 'more' : 'less'} now`, detail: `${exact(x.amount)}, was ${exact(x.was)}. That is ${m(Math.abs(year))} ${up ? 'more' : 'less'} a year` });
  }
  const earned = fullMonths(items, key).map((k) => sum(items, (t) => (t.type === 'Income' && inMonth(t, k) && dayOf(t) <= upTo ? t.amount : 0)));
  if (earned.length >= 2) {
    const usualIn = mean(earned), diff = summary.income - usualIn;
    if (usualIn > 0 && Math.abs(diff) >= usualIn * 0.1) out.push({ kind: 'income', tone: diff > 0 ? 'good' : 'bad', icon: 'wallet', action: 'show-income-all', spark: [...earned.slice(0, 5).reverse(), summary.income], impact: Math.abs(diff) * 0.6, title: `You earned ${fmtPct(Math.abs(diff) / usualIn)} ${diff > 0 ? 'more' : 'less'} than usual`, detail: `${m(summary.income)}, usually about ${m(usualIn)}${by}` });
  }
  const often = places(items, (t) => inMonth(t, key) && !fixed.has(payeeKey(t))).filter((p) => p.count >= 5).sort((a, b) => b.count - a.count)[0];
  if (often) out.push({ kind: 'often', tone: 'info', category: often.category, place: often.name, impact: often.total * 0.3, title: `${often.name}, ${often.count} times`, detail: `${m(often.total)} in all, about ${m(often.total / often.count)} each` });
  if (streak >= 3) out.push({ kind: 'streak', tone: 'good', icon: 'flame', impact: spent * 0.02, title: `Money left over ${streak} months in a row`, detail: `${m(Math.max(summary.balance, 0))} ${partial ? 'so far this month' : `in ${MONTHS_SHORT[key.month - 1]}`}` });
  // no more than two of a kind, so the list is not all categories
  const seen = {};
  return out.sort((a, b) => b.impact - a.impact).filter((f) => { seen[f.kind] = (seen[f.kind] || 0) + 1; return seen[f.kind] <= (f.kind === 'up' ? 2 : 1); }).slice(0, limit);
}

// Money in and out for the last n months, with where the running month is likely to end.
export function months(items, key, n, now = new Date()) {
  const list = trend(items, key, n), first = items.reduce((a, t) => (t.date < a ? t.date : a), '9999-99').slice(0, 7);
  const shown = list.filter((p) => keyStr(p.key) >= first);
  const last = shown[shown.length - 1];
  if (last && cutOff(last.key, now) < 31) { last.partial = true; last.expected = pace(items, last.key, now).end.mid; }
  return shown;
}

// The categories you could cut: what you spend on average in a month, without the payments that are fixed anyway.
export function flexible(items, key, fixed, n = 3) {
  const keys = fullMonths(items, key, 3).map(keyStr), by = new Map();
  if (!keys.length) return [];
  for (const t of items) if (t.type === 'Expense' && keys.includes(t.date.slice(0, 7)) && !fixed.has(payeeKey(t))) add(by, t.category, t.amount / keys.length);
  return [...by.entries()].map(([name, average]) => ({ name, average })).sort((a, b) => b.average - a.average).slice(0, n);
}
// What cutting by `extra` a month would do for a goal: months to go now, and with the cut.
export function goalSooner(goals, transactions, extra, now = new Date()) {
  const before = goalPlans(goals, transactions, now), after = goalPlans(goals, transactions, now, extra);
  return goals.map((g) => ({ name: g.name, before: before.get(g.id).finishMonths, after: after.get(g.id).finishMonths, left: before.get(g.id).remaining })).filter((x) => x.left > 0 && x.after && x.after !== x.before)[0] || null;
}

// Everything about one category, for its own page.
export function categoryDetail(items, name, key, now = new Date(), n = 12) {
  const mine = items.filter((t) => t.type === 'Expense' && t.category === name), here = mine.filter((t) => inMonth(t, key));
  const first = mine.reduce((a, t) => (t.date < a ? t.date : a), '9999-99').slice(0, 7), points = [];
  let cursor = key;
  for (let i = 0; i < n && keyStr(cursor) >= first; i++, cursor = prevKey(cursor)) {
    const list = mine.filter((t) => inMonth(t, cursor));
    points.unshift({ key: cursor, label: MONTHS_SHORT[cursor.month - 1], total: sum(list, (t) => t.amount), count: list.length, partial: cutOff(cursor, now) < 31 });
  }
  const u = categoryUsual(items, key, now).find((c) => c.name === name) || null;
  const past = fullMonths(items, key).map((k) => sum(mine, (t) => (inMonth(t, k) ? t.amount : 0)));
  return { name, points, total: sum(here, (t) => t.amount), count: here.length, usual: past.length >= 2 ? mean(past) : null, months: past.length, usualRow: u, share: u ? u.share : 0,
    places: places(here, () => true), largest: [...here].sort((a, b) => b.amount - a.amount).slice(0, 5) };
}
