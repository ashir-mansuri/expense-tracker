// Turns what is typed or pasted into the box on Month into something to add: payments ("paid 1,200 electricity yesterday",
// "rent 24000 every month", "120+45 lunch from cash #trip"), a transfer, a budget, a savings goal, or a bank SMS.
// Questions are answered in ask.js.
// Plain rules only: nothing is sent anywhere, no AI service, no key needed.
import { parseTime, todayISO, CURRENCY_CODES } from './store.js';
import { categorise, normalise, suggest } from './categorize.js';
import { titleCase } from './statement.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MON_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*\\.?';
const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const DOLLAR_FAMILY = ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN'];

const monthNum = (w) => MONTHS[w.toLowerCase().slice(0, 4)] ?? MONTHS[w.toLowerCase().slice(0, 3)];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = fromISO(s); d.setDate(d.getDate() + n); return iso(d); };
const validDate = (y, m, d) => { const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d; };
const cleanSpaces = (s) => s.replace(/\s+/g, ' ').replace(/^[\s,.;:\-–—]+|[\s,.;:\-–—]+$/g, '').trim();
const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function dollarCurrency(ctx) { return DOLLAR_FAMILY.includes(ctx.currency) ? ctx.currency : 'USD'; }
function currencyFromWord(w, ctx) {
  const t = String(w || '').toLowerCase().replace(/\.$/, '');
  if (!t) return null;
  if (['₹', 'rs', 'inr', 'rupee', 'rupees'].includes(t)) return 'INR';
  if (['€', 'eur', 'euro', 'euros'].includes(t)) return 'EUR';
  if (t === '£') return 'GBP';
  if (['$', 'dollar', 'dollars', 'bucks'].includes(t)) return dollarCurrency(ctx);
  const up = t.toUpperCase();
  return CURRENCY_CODES.includes(up) ? up : null;
}

// what a number counts when it is not money
const UNITS = 'ml|l|ltrs?|litres?|liters?|kgs?|kilos?|g|gms?|grams?|km|kms|kilomet(?:er|re)s?|pcs?|pieces?|packs?|packets?|plates?|cups?|glasses?|bottles?|boxes|x|dozens?|mins?|minutes?|hrs?|hours?|days?|nights?|weeks?|months?|people|persons?|friends?|members|guests|tickets?|%';

// ------------------------------------------------------------------ dates in a sentence

// Finds "yesterday", "on Friday", "12 Nov", "12/11" … returns the date and the text without it.
export function takeDate(text, ctx) {
  const today = ctx.today || todayISO();
  let t = text, m;
  const cut = (re) => { t = t.replace(re, ' '); };
  if ((m = t.match(/\bday before yesterday\b/i))) { cut(/\bday before yesterday\b/i); return { date: addDays(today, -2), text: t }; }
  if ((m = t.match(/\b(\d{1,2})\s+days?\s+ago\b/i)) && +m[1] <= 366) { t = t.replace(m[0], ' '); return { date: addDays(today, -+m[1]), text: t }; }
  if ((m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)) && validDate(+m[1], +m[2], +m[3])) { t = t.replace(m[0], ' '); return { date: `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, text: t }; }
  if ((m = t.match(/\b(yesterday|yday|last night)\b/i))) { cut(/\b(yesterday|yday|last night)\b/i); return { date: addDays(today, -1), text: t }; }
  if ((m = t.match(/\b(today|tonight|this morning|this evening|this afternoon)\b/i))) { cut(/\b(today|tonight|this morning|this evening|this afternoon)\b/i); return { date: today, text: t }; }
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON_RE}(?:,?\\s+(\\d{4}))?\\b`, 'i');
  const md = new RegExp(`\\b${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i');
  const build = (day, mon, year) => {
    const ty = fromISO(today).getFullYear();
    let y = year ? +year : ty;
    if (!validDate(y, mon, day)) return null;
    let s = `${y}-${pad(mon)}-${pad(day)}`;
    if (!year && s > addDays(today, 7)) { y -= 1; if (!validDate(y, mon, day)) return null; s = `${y}-${pad(mon)}-${pad(day)}`; }
    return s;
  };
  if ((m = t.match(dm))) { const d = build(+m[1], monthNum(m[2]), m[3]); if (d) { t = t.replace(dm, ' '); return { date: d, text: t }; } }
  if ((m = t.match(md))) { const d = build(+m[2], monthNum(m[1]), m[3]); if (d) { t = t.replace(md, ' '); return { date: d, text: t }; } }
  // not "2nd hand book" or "1st class ticket"
  const nth = /\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?!\s*-?\s*(?:hand|class|aid|floor|party|prize|place|round|sem|semester|year|yr|standard|std|grade|half|copy|time|ac|sleeper|birthday|anniversary|instal\w*|emi)\b)/i;
  if ((m = t.match(nth))) {
    // "on the 25th": the latest such day that is not in the future
    const now = fromISO(today); let y = now.getFullYear(), mo = now.getMonth() + 1; const day = +m[1];
    if (day > now.getDate()) { mo -= 1; if (mo < 1) { mo = 12; y -= 1; } }
    if (validDate(y, mo, day)) { t = t.replace(nth, ' '); return { date: `${y}-${pad(mo)}-${pad(day)}`, text: t }; }
  }
  // not "1/2 kg paneer", "3/4 plate" or "24/7 store"
  const slash = new RegExp(`\\b(?!24/7\\b)(\\d{1,2})[/\\-](\\d{1,2})(?:[/\\-](\\d{2,4}))?\\b(?!\\s*(?:${UNITS}|portion|share|price|off|hour|half)\\b)`, 'i');
  if ((m = t.match(slash))) {
    let a = +m[1], b = +m[2], y = m[3] ? +m[3] : null;
    if (y !== null && y < 100) y += 2000;
    const dayFirst = ctx.dayFirst !== false;
    let day = dayFirst ? a : b, mon = dayFirst ? b : a;
    if (mon > 12 && day <= 12) [day, mon] = [mon, day];
    const d = (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) ? build(day, mon, y) : null;
    if (d) { t = t.replace(slash, ' '); return { date: d, text: t }; }
  }
  const dow = /\b(?:(last|on|this)\s+(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?|(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/i;
  if ((m = t.match(dow))) {
    const target = DOW[(m[2] || m[3]).toLowerCase().slice(0, 3)];
    const now = fromISO(today).getDay();
    let diff = (now - target + 7) % 7;
    if (diff === 0 && m[1] && m[1].toLowerCase() === 'last') diff = 7;
    t = t.replace(dow, ' ');
    return { date: addDays(today, -diff), text: t };
  }
  return { date: null, text: t };
}

// ------------------------------------------------------------------ your own categories and accounts, by the words for them
const stem = (w) => w.replace(/(?<=..)(?:ies)$/, 'y').replace(/(?<=...)s$/, '');
const parts = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem);
const NO_HISTORY = { exact: new Map(), byToken: new Map() };
// "food" → Food & Dining, "petrol" → Fuel. direct: only by the category's own name, not by the general word list.
export function matchCategory(text, categories, { direct = false, type = null } = {}) {
  const want = parts(text), pool = categories.filter((c) => !type || c.type === type);
  if (!want.length) return null;
  const all = pool.filter((c) => { const have = parts(c.name); return want.every((w) => have.includes(w)); });
  const hit = all.find((c) => parts(c.name).length === want.length) || all.find((c) => c.type === 'Expense') || all[0];
  if (hit || direct) return hit || null;
  for (const ty of type ? [type] : ['Expense', 'Income']) { const s = suggest(text, NO_HISTORY, categories, { type: ty }), c = s && categories.find((x) => x.type === ty && x.name === s.category); if (c) return c; }
  return null;
}
// "hdfc" → HDFC savings. A word that two accounts share says nothing. whole: every word must belong to the account.
const PLAIN = new Set(['my', 'the', 'account', 'acct', 'bank', 'card', 'wallet', 'savings', 'saving']);
export function matchAccount(text, accounts, { whole = false } = {}) {
  const want = parts(text);
  if (!want.length || !accounts?.length) return null;
  const names = accounts.map((a) => ({ a, have: parts(a.name) }));
  const full = names.find((n) => n.have.length && n.have.every((w) => want.includes(w)));
  const hit = full || names.find((n) => want.some((w) => w.length >= 3 && n.have.includes(w) && names.filter((o) => o.have.includes(w)).length === 1));
  return hit && (!whole || want.every((w) => PLAIN.has(w) || hit.have.includes(w))) ? hit.a : null;
}

// ------------------------------------------------------------------ small words with a meaning

// "120+45+30 lunch", "3 x 120 coffee", "1200/3 dinner": worked out first. Returns the text with the results in place.
export function sums(text) {
  const done = [], N = '\\d[\\d,]*(?:\\.\\d+)?';
  const work = (expr) => { let v = 0; for (const add of expr.replace(/,/g, '').split('+')) { const f = add.split(/([x×*÷/])/i); let p = parseFloat(f[0]); for (let i = 1; i < f.length; i += 2) p = /[÷/]/.test(f[i]) ? p / parseFloat(f[i + 1]) : p * parseFloat(f[i + 1]); v += p; } return Math.round(v * 100) / 100; };
  const out = text.replace(new RegExp(`(^|[\\s₹$€£])(${N}(?:\\s*(?:[+×*÷]|x(?=\\s*\\d))\\s*${N})+|\\d{3,}(?:\\.\\d+)?\\s*/\\s*\\d{1,3}(?![\\d/]))(?=$|[\\s,.])`, 'gi'), (all, lead, expr) => { const v = work(expr); if (!Number.isFinite(v) || v <= 0) return all; done.push({ expr: expr.replace(/\s*([+x×*÷/])\s*/gi, (_, o) => ` ${/x|\*/i.test(o) ? '×' : o === '/' ? '÷' : o} `), value: v }); return `${lead}${v}`; });
  return { text: out, done };
}

// "every month", "every Monday", "each 5th", "649 a month" → how it repeats, and from which day
function takeRepeat(text, ctx) {
  let t = text, m;
  const cut = (s) => { t = t.replace(s, ' '); };
  if ((m = t.match(/\b(?:every|each)\s+(\d{1,2})(?:st|nd|rd|th)\b(?:\s+of\s+(?:the\s+|every\s+)?month)?/i))) { cut(m[0]); return { repeat: 'Monthly', date: takeDate(`on the ${m[1]}th`, ctx).date, text: t }; }
  if ((m = t.match(/\b(?:every|each)\s+(sun|mon|tues|wednes|thurs|fri|satur)day\b/i))) { cut(m[0]); return { repeat: 'Weekly', date: takeDate(`on ${m[1]}day`, ctx).date, text: t }; }
  if ((m = t.match(/\b(?:every|each)\s+(month|week)\b|\b(month|week)ly\s*$|(?<=\d\s+)(?:a|per)\s+(month|week)\b/i))) { cut(m[0]); return { repeat: /month/i.test(m[0]) ? 'Monthly' : 'Weekly', date: null, text: t }; }
  if ((m = t.match(/\b(?:every|each)\s+(?:day|year|\d+\s+(?:days|weeks|months)|other\s+\w+|quarter)\b|\b(?:daily|yearly|annually)\s*$/i))) { cut(m[0]); return { repeat: null, date: null, text: t, tip: 'I can repeat a payment every week or every month. This one is added once.' }; }
  return { repeat: null, date: null, text: t };
}

const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "from cash", "by HDFC card", or the account's full name at the end
function takeAccount(text, ctx) {
  const list = ctx.accounts || [];
  if (!list.length) return { account: null, text };
  const people = /\b(?:split|lent|loan|owes?|borrowed|back)\b/i.test(text), lead = `(?:from|by|via|using|through|on|into${people ? '' : '|with|in'})`;
  for (const a of list) {
    const own = a.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && matchAccount(w, list) === a);
    const alts = [a.name, ...own].map(quote).join('|');
    const m = text.match(new RegExp(`(?<![\\p{L}\\p{N}])${lead}\\s+(?:my\\s+)?(?:${alts})(?:\\s+(?:account|card|bank|wallet|savings))?(?![\\p{L}\\p{N}])`, 'iu')) || text.match(new RegExp(`\\s${quote(a.name)}\\s*$`, 'i'));
    if (m) return { account: a.id, text: text.replace(m[0], ' ') };
  }
  return { account: null, text };
}

// ------------------------------------------------------------------ things that are not payments

const lastOf = (y, m) => iso(new Date(y, m + 1, 0));
// "by June", "by 15 March 2027", "in 6 months", "by next month" → the day
function takeDeadline(text, ctx) {
  const today = ctx.today || todayISO(), now = fromISO(today), y = now.getFullYear(), m = now.getMonth();
  let x;
  if ((x = text.match(/\b(?:in|within)\s+(\d{1,3})\s+(weeks?|months?|years?)\b/i))) { const n = +x[1], d = fromISO(today); if (/^w/i.test(x[2])) d.setDate(d.getDate() + 7 * n); else { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + (/^y/i.test(x[2]) ? 12 * n : n)); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); } return { date: iso(d), text: text.replace(x[0], ' ') }; }
  if ((x = text.match(/\b(?:by|before|until|till)\s+(?:the\s+)?(?:end\s+of\s+)?(next\s+month|(?:this|the)\s+year|next\s+year)\b/i))) return { date: /month/i.test(x[1]) ? lastOf(y, m + 1) : `${/next/i.test(x[1]) ? y + 1 : y}-12-31`, text: text.replace(x[0], ' ') };
  if ((x = text.match(new RegExp(`\\b(?:by|before|until|till)\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON_RE}(?:\\s+(\\d{4}))?\\b`, 'i')))) { const M = monthNum(x[2]), Y = x[3] ? +x[3] : `${y}-${pad(M)}-${pad(+x[1])}` > today ? y : y + 1; return validDate(Y, M, +x[1]) ? { date: `${Y}-${pad(M)}-${pad(+x[1])}`, text: text.replace(x[0], ' ') } : null; }
  if ((x = text.match(new RegExp(`\\b(?:by|before|until|till)\\s+(?:the\\s+end\\s+of\\s+)?${MON_RE}(?:\\s+(\\d{4}))?\\b`, 'i')))) { const M = monthNum(x[1]) - 1, Y = x[2] ? +x[2] : M >= m ? y : y + 1; return { date: lastOf(Y, M), text: text.replace(x[0], ' ') }; }
  return null;
}

// One whole line that moves money between accounts, sets a budget or starts a goal; null when it is something else.
function command(line, ctx) {
  const base = { source: 'sentence', currency: ctx.currency, date: ctx.today || todayISO(), name: '', owe: [], repay: null, lentTo: null };
  let m;
  // a budget: "groceries budget 12,000", "set budget for food to 6000", "remove travel budget"
  if (/\bbudget\b/i.test(line)) {
    const off = /^\s*(?:remove|delete|clear|no|stop)\b/i.test(line), amt = off ? null : findAmount(line, ctx);
    const told = off || /^\s*(?:set|change|make|update|raise|lower|increase|reduce)\b/i.test(line) || /\bbudget\b\s*(?:for|of|to|is|=|:)?\s*(?:₹|rs\.?|inr|\$|€|£)?\s*\d/i.test(line) || /^\s*(?:monthly\s+)?budget\s+(?:for|of)\b/i.test(line);
    if (told && (off || amt)) {
      const words = cleanSpaces((off ? line : line.slice(0, amt.start) + ' ' + line.slice(amt.end)).replace(/\b(?:remove|delete|clear|no|stop|set|change|make|update|raise|lower|increase|reduce|budget|monthly|month|per|for|of|to|the|a|my|is|on)\b|[=:]/gi, ' '));
      const cat = matchCategory(words, ctx.categories, { direct: true, type: 'Expense' }) || matchCategory(words, ctx.categories, { type: 'Expense' });
      return cat ? { ...base, kind: 'budget', category: cat.name, amount: off ? 0 : amt.value, currency: amt?.currency || ctx.currency, off } : { ...base, kind: 'skip', why: words ? 'category' : 'which', words };
    }
  }
  // a goal: "save 60,000 for a laptop by June"
  if ((m = line.match(/^\s*(?:i\s+(?:want|need|have)\s+to\s+|i\s+will\s+|let\s+me\s+|goal:?\s+)?(?:save|saving|goal)\b(.*)$/i))) {
    const when = takeDeadline(m[1], ctx), body = when ? when.text : m[1], amt = findAmount(body, ctx), name = amt ? cleanSpaces((body.slice(0, amt.start) + ' ' + body.slice(amt.end)).replace(/^\s*(?:up|money)\b/i, ' ').replace(/\b(?:for|towards|to|my|an?|the)\b/gi, ' ')) : '';
    if (amt && name && (when || /\b(?:for|towards|goal)\b/i.test(line))) return { ...base, kind: 'goal', name: capFirst(name), amount: amt.value, currency: amt.currency || ctx.currency, deadline: when?.date || null };
  }
  // between two of your own accounts: "move 5,000 from HDFC to cash", "withdrew 2,000 from HDFC"
  const list = ctx.accounts || [];
  if (list.length >= 2) {
    const d = takeDate(line, ctx), amt = findAmount(d.text, ctx);
    if (amt) {
      const rest = cleanSpaces(d.text.slice(0, amt.start) + ' ' + d.text.slice(amt.end)).replace(/^(?:i\s+)?(?:transfer(?:red)?|moved?|shift(?:ed)?|sent|send|put|added|add)\b\s*/i, ''), acc = (s) => matchAccount(s, list, { whole: true });
      let from = null, to = null;
      if ((m = rest.match(/^(?:from\s+)?(.+?)\s+(?:in)?to\s+(.+?)$/i))) { from = acc(m[1]); to = acc(m[2]); }
      if (!(from && to) && (m = rest.match(/^(?:in)?to\s+(.+?)\s+from\s+(.+?)$/i))) { to = acc(m[1]); from = acc(m[2]); }
      if (!(from && to) && (m = rest.match(/^(?:i\s+)?(?:withdrew|withdraw|took\s+out)\b.*?\bfrom\s+(.+?)$/i))) { from = acc(m[1]); to = list.find((a) => /cash/i.test(a.name)) || null; }
      if (from && to && from !== to) return { ...base, kind: 'transfer', from: from.id, to: to.id, amount: amt.value, currency: from.currency, date: d.date || base.date };
      if (/^\s*(?:i\s+)?(?:move|moved)\b/i.test(line)) return { ...base, kind: 'skip', why: 'accounts' };
    }
  }
  return null;
}

// ------------------------------------------------------------------ a typed sentence

const AMOUNT_RE = /(^|[^A-Za-z0-9.,])(?:(₹|rs\.?|inr|€|eur|\$|usd|cad|gbp|£|aud|nzd|chf|aed|sgd)\s*)?(\+?)(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s*(k|lakhs?|lacs?)\b)?(?:\s*(rs\.?|rupees?|inr|euros?|eur|usd|cad|gbp|aud|dollars?|bucks)\b)?/gi;

function findAmount(text, ctx) {
  const found = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    let v = parseFloat(m[4].replace(/,/g, ''));
    if (!Number.isFinite(v) || v <= 0) continue;
    const mult = m[5] ? (m[5].toLowerCase() === 'k' ? 1000 : 100000) : 1;
    v = Math.round(v * mult * 100) / 100;
    const word = m[2] || m[6] || '';
    const lead = m[1].length;
    found.push({ value: v, currency: currencyFromWord(word, ctx), marked: !!word, plus: m[3] === '+', start: m.index + lead, end: m.index + m[0].length, whole: m[0].slice(lead) });
  }
  if (!found.length) return null;
  const marked = found.find((f) => f.marked);
  if (marked) return marked;
  // "5 litres", "3 friends", a year or a phone number is not the amount, as long as something else can be
  const counts = new RegExp(`^\\s*-?\\s*(?:${UNITS})(?![a-z])`, 'i');
  const money = found.filter((f) => !counts.test(text.slice(f.end)) && !/^\/\d/.test(text.slice(f.end)) && !/\d\/$/.test(text.slice(0, f.start)) && !/^(?:19|20)\d\d$/.test(f.whole.trim()) && f.value < 1e7);
  const list = money.length ? money : found, first = list[0], later = list.slice(1).find((f) => f.value > first.value);
  // "12 eggs 84", "2 tea 40": a sentence that opens with a small whole number followed by a word is counting
  const opens = !/[a-z]/i.test(text.slice(0, first.start).replace(FILLER, ' ')) && /^\s*[a-z]/i.test(text.slice(first.end));
  return later && opens && Number.isInteger(first.value) && first.value <= 100 ? later : first;
}

// Did the money come in? Paying words win over words like "salary" or "interest", which can be either: "salary 50000" came in,
// "maid salary 3000", "paid driver salary" and "credit card interest" went out.
const STAFF = /\b(?:maid|driver|cook|nanny|helper|cleaner|sweeper|watchman|guard|gardener|mali|servant|staff|employees?|workers?|labou?r|tutor|teacher|peon|babysitter|caretaker|bai|didi|dhobi|nurse|\w+['’]s)\s+(?:monthly\s+)?(?:salary|bonus|stipend)\b|\bsalary\s+(?:to|for|of)\b/i;
function cameIn(rest, before, after) {
  if (/\b(received|recieved|credited|earned|reimbursed|reimbursement|paid me|gave me|sent me|(?:got|was|been) paid)\b/i.test(rest)) return true;
  if (/\b(paid|pay|paying|gave|give|giving|sent|spent|spend|spending|bought|buy|buying|purchased)\b/i.test(rest) || STAFF.test(rest)) return false;
  if (/\b(salary|bonus|refund(?:ed)?|cashback|dividend|stipend|honorarium|income(?!\s+tax))\b/i.test(rest)) return true;
  if (/\binterest\b/i.test(rest)) return !/\b(card|loan|emi|mortgage|late|overdue|charged?|due)\b/i.test(rest);
  // "got 500 from Ravi" and "got money back" came in; "got groceries 500" is shopping
  return (/\bgot\s*$/i.test(before) && /^\s*(?:$|(?:from|for|as|back|in|through|via|by)\b)/i.test(after)) || /\bgot\s+(?:some\s+|my\s+)?(?:money|cash|it\s+back|payment|paid)\b/i.test(rest);
}
const INCOME_STRIP = /\b(got|received|recieved|earned|credited|paid me|gave me|sent me|income)\b/gi;
const FILLER = /\b(sent|sending|transferred|paid|pay|paying|spent|spend|spending|for|on|to|at|the|a|an|my|rs|rupees?|bought|buy|purchased|got|gave|give|of|from|via|using|by|upi|gpay|phonepe|paytm|cash|card|just|only|about|around|approx|approximately|was|were|is|it|me|i|we|today|yesterday|please|add)\b/gi;

const PRONOUN = /^(?:i|me|we|us|you|he|him|she|her|they|them|someone|somebody|everyone|friend|my|mine|the|a)$/i;
function peopleFrom(text) {
  return text.split(/\s*(?:,|&|\band\b|\+)\s*/i).map((x) => cleanSpaces(cleanSpaces(x).replace(/^(to|with|from|by)\s+/i, '').replace(/\s+(on|at|for|in|by|of|since)$/i, ''))).filter((x) => /[A-Za-z]/.test(x) && x.split(' ').length <= 3 && !PRONOUN.test(x));
}
// "with 3 friends": a group is one line that owes everybody's share together
const NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const GROUP = '(?:friends?|people|persons?|others?|guys|girls|boys|colleagues?|cousins?|mates?|members|room\\s?mates?|flat\\s?mates?|class\\s?mates?)';
const CROWD = new RegExp(`^(\\d{1,2}|${Object.keys(NUMBER).join('|')})\\s+(?:other\\s+|of\\s+my\\s+|my\\s+)?(${GROUP})$`, 'i');
function sharers(text) {
  return text.split(/\s*(?:,|&|\band\b|\+)\s*/i).flatMap((x) => {
    const p = cleanSpaces(cleanSpaces(x).replace(/\s+(on|at|for|in)\b.*$/i, '')), c = p.match(CROWD);
    if (c) { const count = NUMBER[c[1].toLowerCase()] || +c[1]; return count ? [{ person: `${count} ${c[2].toLowerCase()}`, count }] : []; }
    return new RegExp(`^(?:my\\s+|some\\s+)?${GROUP}$`, 'i').test(p) ? [] : peopleFrom(p).map((n) => ({ person: nice(n), count: 1 }));
  });
}
const nice = (s) => cleanSpaces(s).replace(/(^|[\s-]|'(?=[a-z]{2}))([a-z])/g, (_, p, c) => p + c.toUpperCase());

function parseOne(chunk, ctx, date) {
  let text = chunk.trim();
  if (!text) return null;
  const tags = [];
  text = text.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (_, a, x) => { tags.push(x); return ' '; });
  const rep = takeRepeat(text, ctx), when = takeDate(rep.text, ctx), acc = takeAccount(when.text, ctx);
  text = acc.text;
  const tm = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  let time;
  if (tm) { time = parseTime(tm[0].replace(/^at\s+/i, '')) || undefined; text = text.replace(tm[0], ' '); }
  const amt = findAmount(text, ctx);
  if (!amt) return null;
  const rest = (text.slice(0, amt.start) + ' ' + text.slice(amt.end)).replace(/\s+/g, ' ');
  const item = {
    source: 'sentence', kind: 'tx', type: 'Expense', amount: amt.value, currency: amt.currency || ctx.currency,
    date: when.date || rep.date || date || ctx.today || todayISO(), repeat: rep.repeat, tags, account: acc.account, tip: rep.tip, time, name: '', note: '', ref: null, raw: '', owe: [], repay: null, lentTo: null,
  };
  let words = rest;

  // money I owe somebody else is not tracked, and must never land under "who owes me"
  if (/\b(?:i|we)\s+owe\b|^\s*owe\s|\bowe\s+(?!me\b|us\b)[a-z]/i.test(rest)) return { ...item, kind: 'skip', why: 'owe' };
  // "borrowed 500 from Ravi": money came in to me
  let m = words.match(/^\s*(?:i\s+|we\s+)?borrowed\b.*?\bfrom\s+(.+)$/i);
  if (m && peopleFrom(m[1]).length === 1) { item.type = 'Income'; item.name = `Borrowed from ${nice(peopleFrom(m[1])[0])}`; item.unsure = true; return item; }
  // somebody paid me back
  m = words.match(/^\s*(.+?)\s+(?:paid|gave|gives|returned|sent|repaid|settled)(?:\s+me)?\s*(?:back)?\s*$/i)
    || words.match(/\bback\s+from\s+(.+)$/i) || words.match(/^\s*(.+?)\s+(?:returned|repaid|settled)\b/i);
  if (m && /\b(back|returned|repaid|settled)\b/i.test(rest) && peopleFrom(m[1]).length === 1) {
    item.kind = 'repay'; item.type = 'Income'; item.repay = { person: nice(peopleFrom(m[1])[0]) };
    return item;
  }
  // "Ravi owes me 300": ledger only, no transaction
  if ((m = words.match(/^\s*(.+?)\s+owes?\b/i)) && peopleFrom(m[1]).length === 1) {
    item.kind = 'debt'; item.owe = [{ person: nice(peopleFrom(m[1])[0]), amount: item.amount }]; item.name = 'Owed';
    return item;
  }
  if (/\bowes?\s+(?:me|us)\b/i.test(rest)) return { ...item, kind: 'skip', why: 'name' };
  // lent money
  if ((m = words.match(/\b(?:(?:lent|loaned|lend)(?:\s+to)?|loan\s+to)\s+(.+)$/i)) || (m = words.match(/^\s*(.+?)\s+borrowed\b/i))) {
    const who = peopleFrom(m[1]);
    if (who.length === 1) {
      const person = nice(who[0]);
      item.lentTo = person; item.owe = [{ person, amount: item.amount }]; item.name = `Lent to ${person}`;
      return item;
    }
    if (!who.length) return { ...item, kind: 'skip', why: 'name' };
  }
  // split a bill
  if ((m = words.match(/^(.*?)\bsplit\b(.*?)\bwith\s+(.+)$/i))) {
    const who = sharers(m[3]), heads = who.reduce((a, w) => a + w.count, 0);
    if (heads) {
      const share = item.amount / (heads + 1);
      item.owe = who.map((w) => ({ person: w.person, amount: Math.round(share * w.count * 100) / 100, ...(w.count > 1 ? { each: Math.round(share * 100) / 100 } : {}) }));
    } else item.tip = 'Say who or how many, for example “with 3 friends”, and what they owe you is noted too.';
    words = m[1] + ' ' + m[2];
  }
  if (amt.plus || cameIn(rest, text.slice(0, amt.start), text.slice(amt.end))) {
    item.type = 'Income';
    if (/\bsalary\b/i.test(rest)) item.name = 'Salary';
  }
  if (!item.name) {
    const name = cleanSpaces(words.replace(INCOME_STRIP, ' ').replace(FILLER, ' ').replace(/\/-/g, ' ').replace(/\bsplit\b/gi, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' '));
    item.name = name ? (name.split(' ').length <= 4 ? nice(name) : capFirst(name)) : '';
  }
  return item;
}

// Pieces of one sentence that are really several ("coffee 120 auto 80")
function pairs(line) {
  if (/[,&+#]|\band\b|\b(?:every|each|month|week|budget|save|lent|loan|split|owes?|back|borrowed|yesterday|today|ago|on|last|at|from|with|for|paid|am|pm)\b/i.test(line)) return null;
  const AM = /(?:₹|rs\.?\s*|\$)?\d[\d,]*(?:\.\d+)?k?/gi;
  const nums = [...line.matchAll(AM)];
  if (nums.length < 2) return null;
  if (new RegExp(`\\d\\s*-?\\s*(?:${UNITS})(?![a-z])`, 'i').test(line)) return null; // "petrol 5 litres 520" is one payment
  const words = line.replace(AM, ' ').trim();
  if (!/^[A-Za-z][A-Za-z' ]*$/.test(words)) return null;
  const startsWithAmount = nums[0].index === 0 || /^\s*(?:₹|rs|\$)/i.test(line) && nums[0].index <= 3;
  const endsWithAmount = nums[nums.length - 1].index + nums[nums.length - 1][0].length >= line.trim().length;
  if (startsWithAmount === endsWithAmount) return null; // "2 tea 40" is ambiguous: leave it alone
  const cuts = startsWithAmount ? nums.slice(1).map((n) => n.index) : nums.slice(0, -1).map((n) => n.index + n[0].length);
  const out = []; let from = 0;
  for (const c of cuts) { out.push(line.slice(from, c).trim()); from = c; }
  out.push(line.slice(from).trim());
  return out.every((p) => (p.match(AM) || []).length === 1 && /[A-Za-z]/.test(p)) ? out : null;
}

function chunks(text, ctx) {
  const lines = text.split(/\n|;/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    const when = takeDate(line, ctx);
    const pr = pairs(when.text.trim());
    if (pr) { out.push(...pr); if (when.date) out.date = when.date; continue; }
    const bits = line.replace(/(\d),(?=\d)/g, '$1\u0001').split(/(,|\s+&\s+|\s+\band\b\s+|\s\+\s)/i).map((x) => x.replace(/\u0001/g, ','));
    const merged = [];
    for (let i = 0; i < bits.length; i += 2) {
      const piece = bits[i].trim();
      if (!piece) continue;
      if ((/\d/.test(takeDate(piece, ctx).text) && !CROWD.test(piece)) || !merged.length) merged.push(piece);
      else merged[merged.length - 1] += (bits[i - 1] || ' ') + piece; // "with Ravi and Meena" stays whole
    }
    out.push(...merged);
  }
  return out;
}

export function parseSentence(raw, ctx) {
  const { text, done } = sums(raw);
  if (!/\n/.test(text.trim())) {
    const one = command(text, ctx);
    if (one) { const list = one.kind === 'skip' ? [] : [one]; if (one.kind === 'skip') { list.skipped = one.why; list.words = one.words; } return list; }
  }
  const parts = chunks(text, ctx);
  // one date spoken anywhere ("yesterday: coffee 120, auto 80") covers the pieces that name none
  let shared = parts.date || null;
  if (!shared) for (const p of parts) { const d = takeDate(p, ctx).date; if (d) { shared = d; break; } }
  const items = [];
  for (const p of parts) { const it = parseOne(p, ctx, shared); if (it && it.kind !== 'skip') { const s = done.find((x) => x.value === it.amount); if (s) it.sum = s.expr; items.push(it); } else if (it) items.skipped = it.why || 'owe'; }
  return items;
}

// ------------------------------------------------------------------ a pasted bank message

const DEBIT_RE = /\b(debited|debit|spent|withdrawn|withdrawal|purchase|purchased|paid|sent|deducted|charged|payment of|transferred)\b/i;
const CREDIT_RE = /\b(credited|credit|received|deposited|deposit|refund(?:ed)?|reversed|reversal|cashback)\b/i;
const BANKY = /(a\/c|acct|account|\bcard\b|\bupi\b|\bvpa\b|\bbank\b|avl\.? ?bal|available bal|\bbal\b|\bref\b|\brrn\b|e-?transfer|\bneft\b|\bimps\b|\brtgs\b|\batm\b|\bbalance\b|\binterac\b)/i;
const SMS_AMOUNT = /(?:(?:rs\.?|inr|₹|usd|cad|eur|gbp|aud|us\$|ca\$|c\$|\$|€|£)\s*)(\d[\d,]*(?:\.\d{1,2})?)|\b(?:debited|credited|spent|paid|sent|received|withdrawn|charged)\s*(?:for|by|with|of|:)?\s*(\d[\d,]*(?:\.\d{1,2})?)\b/gi;

export function looksLikeBankMessage(text) {
  const t = String(text || '');
  if (!/\d/.test(t) || !(DEBIT_RE.test(t) || CREDIT_RE.test(t))) return false;
  if (!BANKY.test(t)) return false;
  return /(?:rs\.?|inr|₹|\$|€|£|cad|usd|debited|credited)\s*[\d]/i.test(t) || /\bdebited\b|\bcredited\b/i.test(t);
}

function splitMessages(text) {
  const blocks = text.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  if (blocks.length > 1) return blocks;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines.every((l) => looksLikeBankMessage(l))) return lines;
  return [text.trim()];
}

function vpaName(handle) {
  const local = handle.split('@')[0].replace(/[0-9._\-]+/g, ' ').trim();
  return /[A-Za-z]{3}/.test(local) ? titleCase(local.replace(/\s+/g, ' ')) : '';
}

function smsDate(text, ctx) {
  let m;
  if ((m = text.match(new RegExp(`\\b(\\d{1,2})[-/ ]?${MON_RE}[-/ ,]*(\\d{2,4})\\b`, 'i')))) {
    const mon = monthNum(m[2]);
    let y = +m[3]; if (y < 100) y += 2000;
    if (mon && validDate(y, mon, +m[1])) return `${y}-${pad(mon)}-${pad(+m[1])}`;
  }
  if ((m = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)) && validDate(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = text.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})\b/))) {
    let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
    const dayFirst = ctx.dayFirst !== false;
    let day = dayFirst ? a : b, mon = dayFirst ? b : a;
    if (mon > 12 && day <= 12) [day, mon] = [mon, day];
    if (validDate(y, mon, day)) return `${y}-${pad(mon)}-${pad(day)}`;
  }
  if ((m = text.match(new RegExp(`\\b${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i')))) {
    const mon = monthNum(m[1]);
    if (mon && validDate(+m[3], mon, +m[2])) return `${m[3]}-${pad(mon)}-${pad(+m[2])}`;
  }
  return null;
}

function smsPayee(t, type) {
  const stop = '(?=\\s+(?:on|ref\\w*|upi|via|not you|if you|call|avl|available|bal|balance|info|from|using|dated|date|for|of|with|was)\\b|\\s*\\(|\\s*[.,;:]\\s|\\s*[.,;:]?$)';
  const name = '([A-Za-z][A-Za-z0-9 .&\'*#\\-]{1,40}?)';
  let m;
  // e-Transfers
  if ((m = t.match(new RegExp(`e-?\\s?transfer\\s+(?:from|to)\\s+${name}${stop}`, 'i')))) return { name: m[1], kind: 'etransfer' };
  if (type === 'Income' && (m = t.match(new RegExp(`\\bfrom\\s+${name}${stop}`, 'i'))) && !/\ba\/c|acct|account/i.test(m[1])) return { name: m[1] };
  // UPI handle, sometimes followed by the person's name
  if ((m = t.match(/\b(?:to|from|by)\s+(?:VPA\s+)?([\w.\-]+@[\w]+)\s*(?:\(?\s*([A-Z][A-Za-z .'-]{2,30}?)\s*\)?)?(?=\s+(?:on|ref|upi)\b|\s*\(|[.,;]|$)/i))) {
    const label = m[2] && !/^(upi|ref|on)$/i.test(m[2].trim()) ? m[2] : vpaName(m[1]);
    if (label) return { name: label, kind: 'upi' };
    return { name: 'UPI payment', kind: 'upi' };
  }
  // "; NAME credited" (ICICI debit alerts)
  if ((m = t.match(/[;:]\s*([A-Za-z][A-Za-z0-9 .&'-]{1,40}?)\s+credited\b/i)) && !/\ba\/c|acct|account|bank/i.test(m[1])) return { name: m[1] };
  // card spends: "at SWIGGY"
  if ((m = t.match(new RegExp(`\\bat\\s+${name}${stop}`, 'i')))) return { name: m[1], kind: 'card' };
  // "trf to NAME", "To NAME On ..."
  if ((m = t.match(new RegExp(`\\b(?:trf to|transfer to|to)\\s+(?!a\\/c|acct|account|vpa|your)${name}${stop}`, 'i')))) return { name: m[1] };
  if (type === 'Income' && (m = t.match(new RegExp(`\\bby\\s+(?!a\\/c|acct|account)${name}${stop}`, 'i')))) return { name: m[1] };
  if ((m = t.match(/\bInfo[:\-\s]+(?:UPI\/)?(?:[A-Z]+\/)?(?:\d+\/)?([A-Za-z][A-Za-z0-9 .&'\/-]{2,40}?)(?:\.|\s+Avl|\s+Bal|$)/i))) return { name: m[1].split('/').filter((x) => /[A-Za-z]{3}/.test(x)).pop() || m[1] };
  return null;
}

function parseMessage(msg, ctx) {
  const t = msg.replace(/\s+/g, ' ').trim();
  if (!looksLikeBankMessage(t)) return null;
  // direction: whichever of the two kinds of word comes first
  // ("Credit Card" and "credit limit" name a thing, they do not say that money came in)
  const plain = t.replace(/\b(credit|debit)\s+(card|limit)\b/gi, '$2'), d = plain.search(DEBIT_RE), c = plain.search(CREDIT_RE);
  if (d < 0 && c < 0 && !/\bcard\b.*\bused\b/i.test(plain)) return null;
  const type = c >= 0 && (d < 0 || c < d) ? 'Income' : 'Expense';
  // amount: the first sum that is not a balance or a limit
  let amount = null, currency = null;
  for (const m of t.matchAll(SMS_AMOUNT)) {
    const before = t.slice(Math.max(0, m.index - 22), m.index);
    if (/(avl|avail|available|bal|balance|limit|outstanding|due)[^a-z]{0,10}$/i.test(before)) continue;
    const v = parseFloat((m[1] || m[2]).replace(/,/g, ''));
    if (!(v > 0)) continue;
    amount = Math.round(v * 100) / 100;
    const sym = (m[0].match(/^(rs\.?|inr|₹|usd|cad|eur|gbp|aud|us\$|ca\$|c\$|\$|€|£)/i) || [])[1];
    currency = sym ? (/^ca\$|^c\$/i.test(sym) ? 'CAD' : /^us\$/i.test(sym) ? 'USD' : currencyFromWord(sym, ctx)) : null;
    break;
  }
  if (!amount) return null;
  const ref = (t.match(/(?:ref(?:erence)?(?:\s*(?:no|number|#))?\.?|upi(?:\s*ref(?:\s*no)?)?|rrn|txn\s*(?:id|no)?)\s*[:.\-#]?\s*(\d{9,14})\b/i) || t.match(/(?:^|\D)(\d{12})(?!\d)/) || [])[1] || null;
  const date = smsDate(t, ctx) || ctx.today || todayISO();
  const tm = t.match(/\b(\d{1,2}:\d{2})(?::\d{2})?\b/);
  const payee = smsPayee(t, type);
  const cash = /\b(atm|abm|cash withdrawal|cash wdl)\b/i.test(t) && type === 'Expense';
  let name = payee ? cleanSpaces(payee.name.replace(/\b(ref\w*|upi|on)\b.*$/i, '').replace(/\s?#\s?\d+/g, '').replace(/\d{6,}.*$/, '')) : '';
  if (cash) name = 'Cash withdrawal';
  if (/\bbank\b/i.test(name) && /\b(a\/c|acct)\b/i.test(t) && !cash) name = '';
  if (!name) name = /\bupi\b/i.test(t) ? 'UPI payment' : type === 'Income' ? 'Money received' : 'Payment';
  name = /[a-z]/.test(name) && /[A-Z]/.test(name) && !/^[A-Z .&'-]+$/.test(name) ? name : titleCase(name);
  return {
    source: 'sms', kind: 'tx', type, amount, currency: currency || ctx.currency, date, time: tm ? parseTime(tm[1]) || undefined : undefined,
    name: capFirst(name), note: '', ref, raw: t.slice(0, 160), owe: [], repay: null, lentTo: null, cashKind: cash,
  };
}

export function parseMessages(text, ctx) {
  const items = [];
  for (const m of splitMessages(text)) { const it = parseMessage(m, ctx); if (it) items.push(it); }
  return items;
}

// ------------------------------------------------------------------ entry point

function fallbackCategory(categories, type) {
  const of = categories.filter((c) => c.type === type);
  return (of.find((c) => /^other/i.test(c.name)) || of[of.length - 1] || {}).name || '';
}

// Reads whatever was typed or pasted. Gives back rows ready to preview: each knows its category, and whether the guess is a sure one.
export function readText(text, ctx) {
  const t = String(text || '').trim();
  if (!t) return { kind: 'empty', items: [] };
  const sms = looksLikeBankMessage(t);
  if (!sms && (t.length > 140 || /\botp\b|one.?time password|\bcvv\b/i.test(t))) return { kind: 'sentence', items: [] };
  const items = sms ? parseMessages(t, ctx) : parseSentence(t, ctx);
  if (!sms && !items.length && items.skipped === 'owe') return { kind: 'sentence', items: [], hint: 'Money you owe to others is not tracked here. Who owes me is for money others owe you.' };
  if (!sms && !items.length && items.skipped === 'name') return { kind: 'sentence', items: [], hint: 'Say who it is, for example “lent Ravi 500” or “Ravi owes me 300”.' };
  if (!sms && !items.length && items.skipped === 'category') return { kind: 'sentence', items: [], hint: `There is no category called “${items.words}”. Add it in Plan, under Categories, or use one of yours.` };
  if (!sms && !items.length && items.skipped === 'which') return { kind: 'sentence', items: [], hint: 'Say which category the budget is for, for example “groceries budget 10,000”.' };
  if (!sms && !items.length && items.skipped === 'accounts') return { kind: 'sentence', items: [], hint: `Say both accounts, for example “move 5,000 from ${ctx.accounts[0].name} to ${ctx.accounts[1].name}”.` };
  const use = items.length || !sms ? items : parseSentence(t, ctx);
  for (const it of use) if (it.kind === 'tx') classify(it, ctx);
  // an amount that rounds to nothing, or is far too big to be money, is a misread
  const sane = (n) => n >= 0.01 && n <= 1e9;
  const clean = use.filter((it) => (it.off && it.kind === 'budget') || (sane(it.amount) && (it.owe || []).every((o) => sane(o.amount))));
  return { kind: sms && clean.length ? 'sms' : 'sentence', items: clean };
}

// Which category it belongs to, and whether that is a sure guess. Also used when money out is switched to money in by hand.
export function classify(it, ctx) {
  const row = { name: it.name, key: normalise(it.name), note: it.note, kind: it.cashKind ? 'cash' : it.kind === 'tx' && it.source === 'sms' && it.name === 'Cash withdrawal' ? 'cash' : 'other', type: it.type };
  let c = null;
  if (it.name && !it.lentTo) c = categorise(row, ctx.index, ctx.categories);
  if (c && ctx.categories.some((x) => x.type === it.type && x.name === c.category)) { it.category = c.category; it.unsure = !!c.weak; it.source2 = c.source; }
  else { it.category = fallbackCategory(ctx.categories, it.type); it.unsure = !it.lentTo; }
  it.key = row.key;
}
