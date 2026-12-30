// Pure calculations over the ledger: month summaries, insights, sentences.
import { parseISODate, nextDue, toISODate, stepDate } from './store.js';
import { normalise } from './categorize.js';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const COLOURED_LIMIT = 8;

export const keyOf = (iso) => ({ year: +iso.slice(0, 4), month: +iso.slice(5, 7) });
export const keyEq = (a, b) => a.year === b.year && a.month === b.month;
export const keyStr = (k) => `${k.year}-${String(k.month).padStart(2, '0')}`;
export const keyTitle = (k) => `${MONTHS[k.month - 1]} ${k.year}`;
export const keyShort = (k) => MONTHS_SHORT[k.month - 1];
export const prevKey = (k) => (k.month === 1 ? { year: k.year - 1, month: 12 } : { year: k.year, month: k.month - 1 });
export const nextKey = (k) => (k.month === 12 ? { year: k.year + 1, month: 1 } : { year: k.year, month: k.month + 1 });
export const currentKey = () => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() + 1 }; };
export const daysInMonth = (k) => new Date(k.year, k.month, 0).getDate();
export const inMonth = (t, k) => t.date.startsWith(keyStr(k));

export function fmtMoney(amount, code) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}
// For averages, comparisons and expectations: from a thousand up, the small change says nothing.
export function fmtRound(amount, code) {
  if (Math.abs(amount) < 1000) return fmtMoney(amount, code);
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(amount); } catch { return fmtMoney(amount, code); }
}
export function fmtSigned(amount, code) {
  const text = fmtMoney(Math.abs(amount), code);
  if (amount > 0.004) return '+' + text;
  if (amount < -0.004) return '−' + text;
  return text;
}
export const fmtPct = (x) => `${Math.round(x * 100)}%`;
export const fmtDay = (iso) => parseISODate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const fmtDayFull = (iso) => parseISODate(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function sortedNames(map) {
  return [...map.entries()].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : b[1] - a[1])).map((e) => e[0]);
}

export function rank(monthMap, allTimeMap, total) {
  const slots = new Map();
  sortedNames(allTimeMap).slice(0, COLOURED_LIMIT).forEach((n, i) => slots.set(n, i));
  return sortedNames(monthMap).map((name) => {
    const amount = monthMap.get(name);
    return { name, total: amount, share: total > 0 ? amount / total : 0, slot: slots.has(name) ? slots.get(name) : null };
  });
}

export function slices(totals) {
  const out = [];
  let rest = 0;
  for (const t of totals) {
    if (t.slot !== null) out.push({ name: t.name, total: t.total, slot: t.slot });
    else rest += t.total;
  }
  if (rest > 0) out.push({ name: 'Other categories', total: rest, slot: null });
  return out;
}

export function summary(items, key) {
  const prev = prevKey(key);
  const incomeAll = new Map(), expenseAll = new Map(), incomeMonth = new Map(), expenseMonth = new Map();
  const s = { income: 0, expense: 0, count: 0, previousIncome: 0, previousExpense: 0, largestExpense: null };
  for (const t of items) {
    const isIncome = t.type === 'Income';
    const all = isIncome ? incomeAll : expenseAll;
    all.set(t.category, (all.get(t.category) || 0) + t.amount);
    if (inMonth(t, prev)) { if (isIncome) s.previousIncome += t.amount; else s.previousExpense += t.amount; }
    if (!inMonth(t, key)) continue;
    s.count += 1;
    if (isIncome) { s.income += t.amount; incomeMonth.set(t.category, (incomeMonth.get(t.category) || 0) + t.amount); }
    else {
      s.expense += t.amount; expenseMonth.set(t.category, (expenseMonth.get(t.category) || 0) + t.amount);
      if (!s.largestExpense || t.amount > s.largestExpense.amount) s.largestExpense = t;
    }
  }
  s.balance = s.income - s.expense;
  s.incomeByCategory = rank(incomeMonth, incomeAll, s.income);
  s.expenseByCategory = rank(expenseMonth, expenseAll, s.expense);
  return s;
}

export function totalsByMonth(items) {
  const map = new Map();
  for (const t of items) {
    const k = keyStr(keyOf(t.date));
    const v = map.get(k) || { income: 0, expense: 0 };
    if (t.type === 'Income') v.income += t.amount; else v.expense += t.amount;
    map.set(k, v);
  }
  return map;
}

export function trend(items, key, months = 6) {
  const totals = totalsByMonth(items);
  const keys = [];
  let cursor = key;
  for (let i = 0; i < months; i++) { keys.unshift(cursor); cursor = prevKey(cursor); }
  return keys.map((k) => { const v = totals.get(keyStr(k)) || { income: 0, expense: 0 }; return { key: k, label: keyShort(k), income: v.income, expense: v.expense, balance: v.income - v.expense }; });
}

export function positiveStreak(items, key) {
  const totals = totalsByMonth(items);
  let count = 0, cursor = key;
  for (;;) {
    const v = totals.get(keyStr(cursor));
    if (!v || (v.income === 0 && v.expense === 0)) break;
    if (v.income - v.expense >= 0) { count += 1; cursor = prevKey(cursor); } else break;
  }
  return count;
}

// prevSpent: Map of category → last month's spending, used when unspent budget rolls over.
export function budgets(categories, expenses, currency, prevSpent = null) {
  const spent = new Map(expenses.map((e) => [e.name, e.total]));
  return categories
    .filter((c) => c.type === 'Expense' && c.budget > 0 && c.budgetCurrency === currency)
    .map((c) => {
      const s = spent.get(c.name) || 0;
      const carried = prevSpent ? Math.max(0, c.budget - (prevSpent.get(c.name) || 0)) : 0;
      const limit = c.budget + carried;
      return { name: c.name, limit, base: c.budget, carried, spent: s, ratio: s / limit, remaining: limit - s };
    })
    .sort((a, b) => (a.ratio === b.ratio ? a.name.localeCompare(b.name) : b.ratio - a.ratio));
}

function spentByCategory(items, key) {
  const m = new Map();
  for (const t of items) if (t.type === 'Expense' && inMonth(t, key)) m.set(t.category, (m.get(t.category) || 0) + t.amount);
  return m;
}

export const median = (list) => { const a = [...list].sort((x, y) => x - y), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : 0; };

// Earlier months to compare with, newest first. The very first month is left out when recording began part-way through it.
export function fullMonths(items, key, n = 6) {
  const have = new Set(items.map((t) => t.date.slice(0, 7)));
  const first = items.reduce((m, t) => (t.date < m ? t.date : m), '9999-99-99');
  const out = [];
  let cursor = prevKey(key);
  for (let i = 0; i < n; i++, cursor = prevKey(cursor)) {
    const ks = keyStr(cursor);
    if (ks < first.slice(0, 7)) break;
    if (have.has(ks) && !(ks === first.slice(0, 7) && +first.slice(8, 10) > 5)) out.push(cursor);
  }
  return out;
}

// The month as a running total, next to how earlier months ran, and from today on where it is likely to end.
//  run      what was spent up to each day         typical  lowest, middle and highest of the earlier months by each day
//  ahead    the same three for the days to come: today's total plus what earlier months still spent from this day on
export function pace(items, key, now = new Date()) {
  const dim = daysInMonth(key), isNow = keyEq(key, keyOf(toISODate(now))), day = isNow ? now.getDate() : dim;
  const running = (k) => { let sum = 0; return dailyTotals(items, k).map((d) => (sum += d.total)); };
  const at = (r, d) => r[(d >= dim ? r.length : Math.min(d, r.length)) - 1]; // the last day lines up with their last day
  const run = running(key), months = fullMonths(items, key), past = months.map(running);
  const spread = (v) => ({ lo: Math.min(...v), mid: median(v), hi: Math.max(...v) });
  const typical = past.length >= 2 ? run.map((_, i) => spread(past.map((r) => at(r, i + 1)))) : null;
  const spent = run[day - 1], ahead = [];
  for (let d = day + 1; d <= dim; d++) {
    const known = run[d - 1] - spent; // entries already dated later this month
    const rest = past.length ? spread(past.map((r) => at(r, d) - at(r, day))) : day >= 5 ? spread([(spent / day) * (d - day)]) : null;
    if (!rest) break;
    ahead.push({ lo: spent + Math.max(known, rest.lo), mid: spent + Math.max(known, rest.mid), hi: spent + Math.max(known, rest.hi) });
  }
  const end = ahead.length ? ahead[ahead.length - 1] : { lo: spent, mid: spent, hi: spent };
  return { dim, day, isNow, run, spent, months: past.length, typical, ahead, end, usualNow: past.length ? median(past.map((r) => at(r, day))) : null, usualTotal: past.length ? median(past.map((r) => r[r.length - 1])) : null };
}

// Where the month is heading, and what is safe to spend a day until it ends. Today counts as one of the days, and it is
// never more than the money that is left (`balance`, when there was income).
export function forecast(items, key, budgetList, now = new Date(), balance = null) {
  if (!keyEq(key, currentKey())) return null;
  const p = pace(items, key, now), daysLeft = p.dim - p.day;
  let reference = null, basis = null, left = null;
  if (budgetList.length) { basis = 'budgets'; reference = budgetList.reduce((a, b) => a + b.limit, 0); left = reference - budgetList.reduce((a, b) => a + b.spent, 0); }
  else if (p.usualTotal !== null) { basis = 'average'; reference = p.usualTotal; left = reference - p.spent; }
  if (left !== null && balance !== null) left = Math.min(left, balance);
  return { spent: p.spent, projected: p.end.mid, low: p.end.lo, high: p.end.hi, months: p.months, daysLeft, reference, basis, safePerDay: left === null ? null : Math.max(0, left / (daysLeft + 1)) };
}

// Things worth a second look this month: a category far above its usual level, or one very large payment.
export function alerts(items, key, limit = 3) {
  const out = [];
  const now = spentByCategory(items, key);
  const monthTotal = [...now.values()].reduce((a, b) => a + b, 0);
  // baseline per category = mean over the previous 3 months that had spending in that category
  const base = new Map();
  let cursor = prevKey(key);
  for (let i = 0; i < 3; i++) {
    for (const [name, v] of spentByCategory(items, cursor)) { const b = base.get(name) || { sum: 0, n: 0 }; b.sum += v; b.n += 1; base.set(name, b); }
    cursor = prevKey(cursor);
  }
  for (const [name, v] of now) {
    const b = base.get(name);
    if (!b || b.n < 2) continue;
    const mean = b.sum / b.n;
    if (v >= mean * 1.5 && v - mean >= Math.max(monthTotal * 0.04, 1)) out.push({ kind: 'category', name, now: v, usual: mean, impact: v - mean });
  }
  // a single payment ≥ 3× the usual size for its category (needs some history)
  const samples = new Map();
  for (const t of items) if (t.type === 'Expense' && !inMonth(t, key)) { if (!samples.has(t.category)) samples.set(t.category, []); samples.get(t.category).push(t.amount); }
  for (const t of items) {
    if (t.type !== 'Expense' || !inMonth(t, key)) continue;
    const arr = samples.get(t.category);
    if (!arr || arr.length < 5) continue;
    const sorted = [...arr].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
    if (t.amount >= median * 3 && t.amount >= Math.max(monthTotal * 0.05, 1)) out.push({ kind: 'large', tx: t, usual: median, impact: t.amount - median });
  }
  return out.sort((a, b) => b.impact - a.impact).slice(0, limit);
}

// Payments that repeat at a steady interval. A new price is followed (`was` is the old one), and a payment that has not come
// for one and a half periods counts as stopped, so it is not added up any more.
const PERIOD = { Weekly: 7, Monthly: 30.44, Yearly: 365.25 };
export const payeeKey = (t) => normalise(t.desc) || '#' + t.category.toLowerCase();
export function subscriptions(items, rules, now = new Date()) {
  const groups = new Map();
  for (const t of items) {
    if (t.type !== 'Expense') continue;
    const k = payeeKey(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const near = (a, b) => Math.abs(a - b) <= Math.max(b * 0.03, 0.5);
  const today = parseISODate(toISODate(now)), out = [];
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    const sorted = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const alike = (amount) => sorted.filter((t) => near(t.amount, amount));
    let steady = alike(sorted[sorted.length - 1].amount), was = null;
    const before = sorted.filter((t) => t.date < steady[0].date);
    if (before.length >= 2) {
      const old = median(before.map((t) => t.amount)), same = before.filter((t) => near(t.amount, old)), next = steady[0].amount;
      if (same.length >= 2 && same.length >= before.length * 0.7 && next / old > 0.5 && next / old < 2) { was = old; steady = [...same, ...steady]; }
    }
    if (steady.length < 3) { was = null; steady = alike(median(sorted.map((t) => t.amount))); }
    if (steady.length < 3) continue;
    const gaps = steady.slice(1).map((t, i) => (parseISODate(t.date) - parseISODate(steady[i].date)) / 86400000), gap = median(gaps);
    const frequency = gap >= 26 && gap <= 35 ? 'Monthly' : gap >= 6 && gap <= 8 ? 'Weekly' : gap >= 355 && gap <= 375 ? 'Yearly' : null;
    if (!frequency || gaps.filter((g) => Math.abs(g - gap) <= gap * 0.25).length < gaps.length * 0.6) continue;
    const last = steady[steady.length - 1], amount = last.amount;
    const monthly = frequency === 'Monthly' ? amount : frequency === 'Weekly' ? (amount * 52) / 12 : amount / 12;
    out.push({
      key, desc: last.desc || last.category, category: last.category, amount, was, currency: last.currency, frequency, count: steady.length, lastDate: last.date, monthly,
      stopped: (today - parseISODate(last.date)) / 86400000 > PERIOD[frequency] * 1.5,
      next: frequency === 'Yearly' ? stepDate(last.date, 'Monthly', 12) : stepDate(last.date, frequency, 1),
      hasRule: rules.some((r) => r.active && r.type === 'Expense' && r.category === last.category && near(r.amount, amount) && r.currency === last.currency),
    });
  }
  return out.sort((a, b) => a.stopped - b.stopped || b.monthly - a.monthly);
}

// ---- Goal planner: how much to save and earn each month, whether income is enough, and when the goal is likely to be reached.
const DAY_MS = 86400000, MONTH_DAYS = 30.44;
const addDaysISO = (iso, n) => { const d = parseISODate(iso); d.setDate(d.getDate() + n); return toISODate(d); };
export const fmtMonthYear = (iso) => parseISODate(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

// When expected extra income arrives, from one day to another (each line is once or monthly).
export function expectedEvents(lines, fromISO, toISO) {
  const out = [];
  for (const l of Array.isArray(lines) ? lines : []) {
    const amount = Number(l && l.amount);
    if (!(amount > 0) || typeof l.date !== 'string') continue;
    const steps = l.repeat === 'Monthly' ? 130 : 1;
    for (let i = 0; i < steps; i++) {
      const date = i === 0 ? l.date : stepDate(l.date, 'Monthly', i);
      if (date > toISO) break;
      if (date >= fromISO) out.push({ date, amount, name: l.name || 'Expected income' });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// `used` is money already counted for another goal, `reserved` what other goals need from each month, `wait` the months until
// this one gets its turn (see goalPlans). `extra` is a what-if: that much more saved each month.
export function goalPlan(g, transactions, now = new Date(), { used = 0, reserved = 0, wait = 0, extra = 0 } = {}) {
  const today = toISODate(now);
  const mine = transactions.filter((t) => t.currency === g.currency);
  const opening = Number(g.opening) > 0 ? Number(g.opening) : 0;
  const recorded = mine.filter((t) => t.date >= (g.startDate || '')).reduce((a, t) => a + (t.type === 'Income' ? t.amount : -t.amount), 0);
  const raw = opening + recorded - used;
  const saved = Math.max(raw, 0);
  const remaining = Math.max(g.target - raw, 0);
  // What you usually earn and spend: the last 3 full months that have entries.
  const totals = totalsByMonth(mine);
  let cursor = prevKey(keyOf(today)), n = 0, inc = 0, exp = 0;
  const keys = [];
  for (let i = 0; i < 3; i++) {
    const k = keyStr(cursor), v = totals.get(k);
    if (v && (v.income || v.expense)) { inc += v.income; exp += v.expense; n += 1; keys.push(k); }
    cursor = prevKey(cursor);
  }
  const hasHistory = n > 0;
  const usualIncome = n ? inc / n : 0, usualExpense = n ? exp / n : 0, keeps = usualIncome - usualExpense + extra, usualSave = keeps > 0 ? Math.max(keeps - reserved, 0) : keeps;
  const bySource = new Map();
  for (const t of mine) if (t.type === 'Income' && keys.includes(t.date.slice(0, 7))) bySource.set(t.category, (bySource.get(t.category) || 0) + t.amount);
  const sources = [...bySource.entries()].map(([name, total]) => ({ name, perMonth: total / n })).sort((a, b) => b.perMonth - a.perMonth).slice(0, 3);
  // Expected extra income, counted only from today on.
  const hasDeadline = !!g.deadline;
  const passed = hasDeadline && g.deadline < today;
  const monthsLeft = hasDeadline ? Math.max((parseISODate(g.deadline) - now) / (MONTH_DAYS * DAY_MS), 0) : null;
  const per = hasDeadline ? Math.max(monthsLeft, 1) : 1; // with less than a month to go, everything is counted for that time, not blown up to a month
  const events = expectedEvents(g.income, today, addDaysISO(today, 3650));
  const inPeriod = hasDeadline ? events.filter((e) => e.date <= g.deadline) : events;
  const expectedInPeriod = inPeriod.reduce((a, e) => a + e.amount, 0);
  // Month by month at the usual pace plus the expected income: the first month in which the target is reached.
  let finishISO = null, finishMonths = null;
  if (remaining > 0 && (usualSave > 0 || events.length)) {
    let k = 0, lump = 0;
    for (let m = 1; m <= 120; m++) {
      const iso = addDaysISO(today, Math.round(m * MONTH_DAYS));
      while (k < events.length && events[k].date <= iso) { lump += events[k].amount; k++; }
      if (usualSave * Math.max(m - wait, 0) + lump >= remaining - 0.005) { finishISO = iso; finishMonths = m; break; }
    }
  }
  let needSave = null, needEarn = null, expectedPerMonth = 0, projectedSave = usualSave, gap = null, enough = null;
  if (hasDeadline && !passed && remaining > 0) {
    needSave = remaining / per;
    expectedPerMonth = expectedInPeriod / per;
    projectedSave = (usualSave * monthsLeft) / per + expectedPerMonth;
    needEarn = needSave + usualExpense;
    gap = needSave - projectedSave;
    enough = gap <= 0.5;
  }
  const f = (x) => fmtMoney(x, g.currency);
  let status = 'started', detail = '';
  if (remaining === 0) { status = 'done'; detail = 'Goal reached'; }
  else if (passed) { status = 'behind'; detail = `The deadline has passed, ${f(remaining)} to go`; }
  else if (hasDeadline && monthsLeft < 1) { status = !hasHistory && !expectedInPeriod ? 'started' : enough ? 'on-track' : 'behind'; detail = `${enough ? 'On track' : 'Needs'}${enough ? ', ' : ' '}${f(remaining)}${enough ? ' to go' : ''} by ${fmtDay(g.deadline)}`; }
  else if (hasDeadline) {
    if (!hasHistory && !expectedInPeriod) detail = `Needs ${f(needSave)}/month`;
    else { status = enough ? 'on-track' : 'behind'; detail = `${enough ? 'On track' : 'Behind'} · needs ${f(needSave)}/month, saving ${f(Math.max(projectedSave, 0))}/month`; }
  } else if (finishISO) {
    status = 'on-track'; detail = `Around ${fmtMonthYear(finishISO)} · about ${finishMonths} ${finishMonths === 1 ? 'month' : 'months'} to go`;
  } else if (hasHistory && keeps > 0 && (reserved > 0 || wait > 0)) detail = 'Your other goals come first';
  else if (hasHistory) { status = 'behind'; detail = 'Not saving each month yet'; }
  else detail = 'Add income and expenses to see a forecast';
  return { today, raw, saved, used, passed, remaining, hasHistory, months: n, usualIncome, usualExpense, usualSave, sources, hasDeadline, monthsLeft,
    expectedInPeriod, expectedCount: inPeriod.length, expectedPerMonth, needSave, needEarn, projectedSave, gap, enough, finishISO, finishMonths, status, detail };
}

// Several goals share the same money, so none of it is counted twice: the nearest deadline is filled first, then the next, and
// goals without a deadline come last, oldest first. The same order holds for what you save from now on.
export function goalPlans(goals, transactions, now = new Date(), extra = 0) {
  const out = new Map(), groups = new Map();
  for (const g of goals) { if (!groups.has(g.currency)) groups.set(g.currency, []); groups.get(g.currency).push(g); }
  for (const [currency, list] of groups) {
    const mine = transactions.filter((t) => t.currency === currency);
    const kept = (from) => mine.reduce((a, t) => (t.date >= (from || '') ? a + (t.type === 'Income' ? t.amount : -t.amount) : a), 0);
    // what you kept in each stretch between two goals' starting days; a goal draws on the stretches since its own start
    const starts = [...new Set(list.map((g) => g.startDate || ''))].sort(), left = starts.map((s, i) => kept(s) - (i + 1 < starts.length ? kept(starts[i + 1]) : 0));
    left.forEach((x, i) => { for (let j = i - 1; j >= 0 && left[i] < 0; j--) if (left[j] > 0) { const y = Math.min(left[j], -left[i]); left[j] -= y; left[i] += y; } }); // overspending later on ate into what was kept before
    let reserved = 0, wait = 0;
    list.sort((a, b) => ((a.deadline || '9999') < (b.deadline || '9999') ? -1 : (a.deadline || '9999') > (b.deadline || '9999') ? 1 : (a.createdAt || 0) - (b.createdAt || 0)));
    for (const g of list) {
      const from = starts.indexOf(g.startDate || ''), free = Math.min(kept(g.startDate), left.slice(from).reduce((a, x) => a + x, 0)), used = Math.max(0, kept(g.startDate) - free);
      const p = goalPlan(g, transactions, now, { used, reserved, wait: g.deadline ? 0 : wait, extra });
      out.set(g.id, p);
      let take = Math.max(0, Math.min(free, g.target - Math.max(Number(g.opening) || 0, 0)));
      for (let i = from; i < left.length && take > 0; i++) { const x = Math.min(Math.max(left[i], 0), take); left[i] -= x; take -= x; }
      if (p.remaining > 0 && g.deadline && !p.passed) reserved += Math.min(Math.max(p.needSave - p.expectedPerMonth, 0), Math.max(p.usualSave, 0));
      else if (p.remaining > 0 && !g.deadline) wait = p.finishMonths || Infinity;
    }
  }
  return out;
}

// Progress of each savings goal, for the Home card and the list in More.
export function goalProgress(goals, transactions, now = new Date()) {
  const plans = goalPlans(goals, transactions, now);
  return goals.map((g) => {
    const p = plans.get(g.id);
    return { ...g, saved: Math.min(p.saved, g.target), progress: Math.max(0, Math.min(p.raw / g.target, 1)), remaining: p.remaining, perMonth: p.usualSave, status: p.status, detail: p.detail, plan: p };
  });
}

// Recurring payments due in the next `days` days.
export function upcomingBills(rules, days = 14) {
  const today = toISODate(new Date());
  const limit = toISODate(new Date(Date.now() + days * 86400000));
  const out = [];
  for (const r of rules) {
    if (!r.active) continue;
    for (let n = r.occurrences + 1, i = 0; i < 40; n++, i++) { // a weekly payment falls due more than once
      const due = stepDate(r.startDate, r.frequency, n);
      if (due > limit) break;
      if (due >= today) out.push({ rule: r, due, inDays: Math.round((parseISODate(due) - parseISODate(today)) / 86400000) });
    }
  }
  return out.sort((a, b) => (a.due < b.due ? -1 : 1));
}

// A whole year at a glance.
export function yearReview(items, year, categories) {
  const months = Array.from({ length: 12 }, (_, i) => ({ key: { year, month: i + 1 }, label: MONTHS_SHORT[i], income: 0, expense: 0, balance: 0, count: 0 }));
  const cats = new Map(), catsAll = new Map(), prev = { income: 0, expense: 0, count: 0 };
  let largest = null;
  for (const t of items) {
    const y = +t.date.slice(0, 4);
    if (t.type === 'Expense') catsAll.set(t.category, (catsAll.get(t.category) || 0) + t.amount);
    if (y === year - 1) { prev.count += 1; if (t.type === 'Income') prev.income += t.amount; else prev.expense += t.amount; }
    if (y !== year) continue;
    const m = months[+t.date.slice(5, 7) - 1];
    m.count += 1;
    if (t.type === 'Income') m.income += t.amount;
    else { m.expense += t.amount; cats.set(t.category, (cats.get(t.category) || 0) + t.amount); if (!largest || t.amount > largest.amount) largest = t; }
  }
  for (const m of months) m.balance = m.income - m.expense;
  const income = months.reduce((a, m) => a + m.income, 0), expense = months.reduce((a, m) => a + m.expense, 0), count = months.reduce((a, m) => a + m.count, 0);
  const active = months.filter((m) => m.count > 0);
  const best = active.length ? active.reduce((a, m) => (m.balance > a.balance ? m : a), active[0]) : null;
  const worst = active.length ? active.reduce((a, m) => (m.balance < a.balance ? m : a), active[0]) : null;
  const top = rank(cats, catsAll, expense).slice(0, 8);
  return {
    year, months, income, expense, balance: income - expense, count, activeMonths: active.length,
    savingsRate: income > 0 ? (income - expense) / income : 0, averageExpense: active.length ? expense / active.length : 0,
    best, worst, top, largest, positiveMonths: active.filter((m) => m.balance >= 0).length,
    previous: prev.count ? { ...prev, balance: prev.income - prev.expense } : null,
  };
}

export function yearsWithData(items) {
  return [...new Set(items.map((t) => +t.date.slice(0, 4)))].sort((a, b) => b - a);
}

export function quickAddItems(items, limit = 6) {
  const recent = [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 200);
  const counts = new Map(), samples = new Map(), latest = new Map();
  for (const t of recent) {
    const k = [t.type, t.category.toLowerCase(), (t.desc || '').toLowerCase(), Math.round(t.amount * 100), t.currency].join('|');
    counts.set(k, (counts.get(k) || 0) + 1);
    if (!samples.has(k)) { samples.set(k, t); latest.set(k, t.date); }
  }
  return [...counts.entries()].filter(([, c]) => c >= 2)
    .sort((a, b) => (a[1] === b[1] ? (latest.get(a[0]) < latest.get(b[0]) ? 1 : -1) : b[1] - a[1]))
    .slice(0, limit).map(([k]) => samples.get(k));
}

export function weekdayAverages(items, key, daysCounted) {
  const totals = new Array(7).fill(0), occurrences = new Array(7).fill(0);
  for (const t of items) if (t.type === 'Expense' && inMonth(t, key)) totals[parseISODate(t.date).getDay()] += t.amount;
  for (let d = 1; d <= Math.max(daysCounted, 1); d++) occurrences[new Date(key.year, key.month - 1, d).getDay()] += 1;
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order.map((w) => ({ weekday: w, name: WEEKDAYS_SHORT[w], average: totals[w] / Math.max(occurrences[w], 1) }));
}

export function dailyTotals(items, key) {
  const n = daysInMonth(key);
  const totals = new Array(n + 1).fill(0);
  for (const t of items) if (t.type === 'Expense' && inMonth(t, key)) totals[+t.date.slice(8, 10)] += t.amount;
  return Array.from({ length: n }, (_, i) => ({ day: i + 1, total: totals[i + 1] }));
}

export function movers(current, items, prev, limit = 5, upTo = 31) {
  const before = new Map();
  for (const t of items) if (t.type === 'Expense' && inMonth(t, prev) && +t.date.slice(8, 10) <= upTo) before.set(t.category, (before.get(t.category) || 0) + t.amount);
  const now = new Map(current.map((c) => [c.name, c.total]));
  const names = new Set([...before.keys(), ...now.keys()]);
  return [...names].map((name) => ({ name, now: now.get(name) || 0, before: before.get(name) || 0 }))
    .map((m) => ({ ...m, change: m.now - m.before }))
    .filter((m) => Math.abs(m.change) >= 0.005)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, limit);
}

export function insights(items, categories, key, currency, now = new Date(), { rollover = false } = {}) {
  const s = summary(items, key);
  // unspent budget carries over only from a month that was actually tracked
  const prevSpent = rollover ? spentByCategory(items, prevKey(key)) : null;
  const budgetList = budgets(categories, s.expenseByCategory, currency, prevSpent && prevSpent.size ? prevSpent : null);
  const isCurrent = keyEq(key, currentKey());
  const dim = daysInMonth(key);
  const daysCounted = isCurrent ? Math.max(now.getDate(), 1) : dim;
  const partial = isCurrent && daysCounted < dim, upTo = partial ? daysCounted : 31; // part of a month is compared with the same days of the last one
  s.previousSame = partial ? items.reduce((a, t) => (t.type === 'Expense' && inMonth(t, prevKey(key)) && +t.date.slice(8, 10) <= upTo ? a + t.amount : a), 0) : s.previousExpense;
  const result = {
    key, summary: s, isCurrentMonth: isCurrent, partial, daysCounted, daysInMonth: dim,
    perDay: daysCounted > 0 ? s.expense / daysCounted : 0,
    savingsRate: s.income > 0 ? Math.max(Math.min(s.balance / s.income, 1), -1) : 0,
    weekdays: weekdayAverages(items, key, daysCounted),
    daily: dailyTotals(items, key),
    movers: movers(s.expenseByCategory, items, prevKey(key), 5, upTo),
    balanceTrend: trend(items, key),
    streak: positiveStreak(items, key),
    budgets: budgetList,
    forecast: forecast(items, key, budgetList, now, s.income > 0 ? s.balance : null),
    alerts: alerts(items, key),
  };
  result.sentences = sentences(result, currency);
  return result;
}

export function sentences(ins, currency) {
  const s = ins.summary;
  const money = (v) => fmtMoney(v, currency);
  const pct = (v) => fmtPct(Math.abs(v));
  const title = keyTitle(ins.key);
  const lines = [];
  if (s.count === 0) return [`Nothing was recorded in ${title}.`];

  if (s.income > 0 && s.balance >= 0) lines.push(`In ${title} you earned ${money(s.income)} and spent ${money(s.expense)}, keeping ${money(s.balance)} (${pct(ins.savingsRate)} of income).`);
  else if (s.income > 0) lines.push(`In ${title} you spent ${money(s.expense)} against ${money(s.income)} of income, overspending by ${money(-s.balance)}.`);
  else lines.push(`In ${title} you spent ${money(s.expense)} with no income recorded.`);

  const prevShort = keyShort(prevKey(ins.key));
  if (s.previousSame > 0) {
    const change = (s.expense - s.previousSame) / s.previousSame, then = ins.partial ? `by the same day in ${prevShort}` : `in ${prevShort}`;
    if (Math.abs(change) < 0.03) lines.push(ins.partial ? `Spending is about where it was on the same day in ${prevShort}.` : `Spending was about the same as in ${prevShort}.`);
    else lines.push(`That is ${pct(change)} ${change > 0 ? 'more' : 'less'} than ${then} (${money(s.previousSame)}).`);
  }

  const top = s.expenseByCategory.slice(0, 2);
  if (top[0]) {
    let line = `${top[0].name} was the biggest category at ${pct(top[0].share)} (${money(top[0].total)})`;
    if (top[1]) line += `, followed by ${top[1].name} at ${pct(top[1].share)}`;
    lines.push(line + '.');
  }

  if (s.largestExpense) {
    const l = s.largestExpense;
    lines.push(`The largest single expense was ${l.desc || l.category}, ${money(l.amount)} on ${fmtDay(l.date)}.`);
  }

  const f = ins.partial ? ins.forecast : null;
  if (f) {
    let line = `The month is heading for about ${money(f.projected)}`;
    if (f.safePerDay !== null) line += f.safePerDay > 0 ? `. ${money(f.safePerDay)} a day is safe to spend ${f.basis === 'budgets' ? 'within your budgets' : 'to match your usual month'}` : `, with ${f.basis === 'budgets' ? 'your budgets' : 'a usual month'} (${money(f.reference)}) already used up`;
    lines.push(line + '.');
  } else {
    const busiest = ins.weekdays.reduce((a, b) => (b.average > a.average ? b : a), ins.weekdays[0]);
    if (busiest && busiest.average > 0) lines.push(`You spent about ${money(ins.perDay)} a day. ${WEEKDAYS[busiest.weekday]}s cost the most, about ${money(busiest.average)} each.`);
  }

  if (ins.budgets.length) {
    const over = ins.budgets.filter((b) => b.remaining < -0.004);
    if (!over.length) lines.push(ins.budgets.length === 1 ? `Your ${ins.budgets[0].name} budget is within its limit.` : `All ${ins.budgets.length} budgets are within their limits.`);
    else lines.push(`Over budget: ${over.slice(0, 2).map((b) => b.name).join(' and ')}${over.length > 2 ? ` and ${over.length - 2} more` : ''}.`);
  }

  if (ins.streak >= 2) lines.push(`This is month ${ins.streak} in a row with money left over.`);

  const mover = ins.movers[0];
  if (mover && Math.abs(mover.change) >= Math.max(s.expense * 0.05, 1)) {
    lines.push(mover.change > 0 ? `${mover.name} rose the most, up ${money(mover.change)} from ${ins.partial ? 'the same days ' : ''}last month.` : `${mover.name} fell the most, down ${money(-mover.change)} from ${ins.partial ? 'the same days ' : ''}last month.`);
  }
  return lines;
}

// Icon name for a category from words in its name (mirrors the iOS version).
const ICON_TABLE = [
  ['paid back', 'people'], ['lent', 'people'],
  ['rent', 'home'], ['mortgage', 'home'], ['insurance', 'shield'], ['radio', 'radio'], ['tele', 'phone'],
  ['phone', 'phone'], ['internet', 'phone'], ['grocer', 'cart'], ['vending', 'cup'], ['coffee', 'cup'],
  ['food', 'food'], ['dining', 'food'], ['restaurant', 'food'], ['entertain', 'game'], ['subscription', 'play'],
  ['international', 'globe'], ['transfer', 'swap'], ['instal', 'card'], ['fees', 'card'], ['charges', 'card'],
  ['utilit', 'bolt'], ['electric', 'bolt'], ['airplane', 'plane'], ['flight', 'plane'], ['travel', 'plane'],
  ['ticket', 'train'], ['transport', 'car'], ['taxi', 'car'], ['fuel', 'fuel'], ['petrol', 'fuel'],
  ['withdraw', 'cash'], ['cash', 'cash'], ['purchase', 'bag'], ['shopping', 'bag'], ['charity', 'heart'],
  ['donation', 'heart'], ['gift', 'gift'], ['office', 'briefcase'], ['salary', 'briefcase'], ['freelance', 'briefcase'],
  ['business', 'briefcase'], ['invest', 'up'], ['family', 'people'], ['paid back', 'undo'], ['refund', 'undo'],
  ['health', 'shield'], ['medical', 'shield'], ['education', 'book'], ['school', 'book'], ['course', 'book'],
  ['other', 'dots'],
];
export function iconFor(name) {
  const n = (name || '').toLowerCase();
  for (const [k, v] of ICON_TABLE) if (n.includes(k)) return v;
  return 'tag';
}
