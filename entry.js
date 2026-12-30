// The box on Month. Type, paste or dictate, and it works out what you mean: payments to add, a bank message, a transfer, a
// budget, a goal, or a question about your money, in English or in Gujarati. What it understood shows underneath, and every
// part can be tapped to change. brain.js works out what is meant, quick.js reads payments, ask.js and think.js answer.
import { store, todayISO, parseISODate } from './store.js';
import { icon, iconFill } from './icons.js';
import { fmtMoney, fmtDay, fmtRound, goalPlans, goalProgress, upcomingBills, payeeKey } from './analytics.js';
import { buildIndex, normalise } from './categorize.js';
import { readText, classify, looksLikeBankMessage } from './quick.js';
import { ask, ideas, goalLine } from './ask.js';
import * as brain from './brain.js';
import { reply, isThought, samples, NAMES } from './think.js';
import { markDuplicates } from './statement.js';
import { repayPlan, owes, groupPeople } from './owed.js';
import { catIcon, catStyle } from './catstyle.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const $ = (sel, root = document) => root.querySelector(sel);

let draft = '';
let items = [];
let answer = null; // set while the text is a question
let frame = null;  // what the network made of the words
let before = null; // the question before this one, for “and last month?”
let others = false; // “Not this?” was tapped
let back = false;   // the box was just entered again
let kind = 'empty';
let hint = '';
let hooks = { toast: () => {}, edit: () => {}, ledger: () => [], cur: () => 'INR', insights: () => null, show: () => {}, go: () => {}, moneyHTML: fmtMoney };
let idx = null, idxKey = '', names = null;
let timer = null;
const chosen = new Map(); // category picked by hand, kept while the words are edited
const fixes = new Map();  // the same for the other parts of an entry: type, day, account, and whether it repeats

const dollarFirst = () => ['USD', 'CAD'].includes(store.settings.currency);

function index() {
  const key = `${store.transactions.length}:${Object.keys(store.merchants).length}:${store.settings.currency}`;
  if (!idx || key !== idxKey) { idx = buildIndex(store.transactions, store.merchants); idxKey = key; names = null; }
  return idx;
}

function context() {
  return { today: todayISO(), currency: store.settings.currency, dayFirst: !dollarFirst(), categories: store.categories, index: index(), accounts: store.accounts };
}

// What a question can be about. Worked out only when it is asked for.
function askContext() {
  const once = (f) => { let v, done = false; return () => (done ? v : ((done = true), (v = f()))); };
  const ins = once(() => hooks.insights()), goals = once(() => goalProgress(store.goals, store.transactions)), items = once(() => hooks.ledger()), accounts = once(() => store.accounts.map((a) => ({ ...a, balance: store.accountBalance(a.id) })));
  return {
    today: todayISO(), currency: hooks.cur(), categories: store.categories,
    get items() { return items(); }, get goals() { return goals(); }, get accounts() { return accounts(); },
    people: () => groupPeople(store.owed), budgets: () => ins().budgets, insights: ins, payee: payeeKey, goalLine, rules: store.rules, rawGoals: store.goals, transactions: store.transactions, taught: store.merchants, said: store.settings.brain?.said,
    upcoming: () => upcomingBills(store.rules).filter((b) => b.rule.currency === hooks.cur()).map((b) => ({ name: b.rule.desc || b.rule.category, category: b.rule.category, amount: b.rule.amount, type: b.rule.type, due: b.due })),
    safe: () => { const f = ins().forecast; return !f || f.safePerDay === null ? { perDay: null } : { perDay: f.safePerDay, left: f.safePerDay * (f.daysLeft + 1), days: f.daysLeft + 1, basis: f.basis === 'budgets' ? 'in your budgets' : 'to match your usual month', basisGu: f.basis === 'budgets' ? 'tamara budget ma' : 'normal mahina jetlu rakhva' }; },
  };
}

function parse() {
  try { read(); } catch (err) {
    console.error('Could not read the words', err);
    kind = 'none'; items = []; answer = null;
    hint = 'I could not make sense of that. Try fewer words, or paste the whole bank message.';
  }
}

// Two readers: the rules for English, which are exact, and the network, for Gujarati, for slips of the finger, and for
// questions that need some thought. Gives back an answer, rows to add, or a hint.
function route(text) {
  const base = askContext(); let f = null;
  frame = null;
  const rules = () => { const a = ask(text, base); return a ? { answer: a } : readText(text, context()); };
  // "kariyanu 850": the network knows what the word stands for, so the category is right the first time
  const placed = (r, d) => { const list = (r.items || []).filter((it) => it.kind === 'tx'); list.forEach((it, i) => { const cat = d.categories?.length === list.length ? d.categories[i] : list.length === 1 ? d.category : null; if (cat && it.type === 'Expense' && !it.lentTo && !['taught', 'history'].includes(it.source2) && (it.unsure || f.gu)) { it.category = cat; it.unsure = false; } }); return r; };
  if (!text.trim() || text.length > 160 || /\n/.test(text) || looksLikeBankMessage(text)) return rules();
  f = brain.read(text, base);
  if (!f) return rules();
  if (f.want === 'more') f = follow(f) || f;
  frame = f;
  const c = { ...base, gu: f.gu }, mine = (a) => (a ? { answer: { ...a, own: true } } : null), put = (x) => {
    // "rent sivay", "except rent": everything, less that
    if (['q_total', 'q_income'].includes(x.want) && x.words.some((w) => LESS.test(w.w))) {
      const what = x.want === 'q_income' && x.words.some((w) => w.tag === 'SALARY') ? { word: 'Salary' } : brain.about(x, c), all = ask(brain.question({ ...x, words: x.words.filter((w) => w.tag !== 'SALARY' && !WHAT(w)) }, c), c), part = what && ask(brain.question(x, c, what), c);
      if (all && part && !part.miss) return { ...all, title: `${all.title} (${f.gu ? `${part.title.split(',')[0]} sivay` : `without ${part.title.split(',')[0]}`})`, figure: (all.figure || 0) - (part.figure || 0), words: undefined, note: '', bars: [], rows: [], more: null, next: [] };
    }
    const list = x.want === 'q_total' && x.words.some((w) => w.tag === 'AND') ? brain.several(x, c) : [];
    if (list.length < 2) return ask(brain.question(x, c), c);
    const each = list.map((s) => ask(brain.question(x, c, s), c)).filter(Boolean), total = each.reduce((a, e) => a + (e.figure || 0), 0); // one after the other, and together
    return { ...each[0], title: each.map((e) => e.title.split(',')[0]).join(' + ') + (each[0].title.includes(',') ? `,${each[0].title.split(',').slice(1).join(',')}` : ''), figure: total, words: undefined, note: '', bars: [], more: null, next: [], rows: each.map((e, i) => ({ name: e.title.split(',')[0], category: list[i].category || list[i].kind || each[i].rows[0]?.category, sub: e.note.split(',')[0], amount: fmtMoney(e.figure || 0, base.currency) })) };
  };
  if (!f.gu) {
    if (f.want.startsWith('q_') && isThought(f.want) && f.sure > 0.6) return mine(reply(f, c));
    if (f.followed) return mine(isThought(f.want) ? reply(f, c) : put(f));
    if (LESS.test(text) && ['q_total', 'q_income'].includes(f.want)) { const a = put(f); if (a) return mine(a); }
    const r = rules();
    if (r.answer && !r.answer.miss) return r;
    if (r.items?.length || r.hint) return brain.isDeed(f.want) && f.sure > 0.6 ? placed(r, brain.deed(f, c)) : r;
    if (brain.isQuestion(f.want) && f.sure > 0.6) return mine(put(f)) || r;
    return isThought(f.want) && f.sure > 0.6 && (f.want !== 'other' || text.trim().split(/\s+/).length > 2) ? mine(reply(f, c)) : r;
  }
  if (f.sure < 0.28) return f.words.length < 3 ? { items: [], hint: 'Lakhta raho, jem ke “aa mahine ketlo kharcho thayo?” athva “petrol na 500 aapya”.' } : { answer: { own: true, choose: true, title: 'Barabar samjayu nahi', words: 'Su puchhvu che?', bars: [], rows: [], next: [], say: [] } };
  if (brain.isDeed(f.want)) {
    const d = brain.deed(f, c);
    if (d.need) return { items: [], hint: NEED[d.need] };
    return placed(readText(d.text, context()), d);
  }
  if (isThought(f.want)) return mine(reply(f, c));
  return mine(put(f));
}
const LESS = /\b(?:siva+y|except|excluding|without|vagar|vina)\b/i;
const NEED = {
  amount: 'Ketla rupiya? Jem ke “petrol na 500 aapya”.', who: 'Kone, ke kona pase thi? Jem ke “Ravi ne 500 udhar aapya”.', accounts: 'Kaya account mathi? Jem ke “HDFC mathi cash ma 5000 nakhya”.',
  category: 'Kai category mate? Jem ke “kariyana nu budget 10,000”.', goal: 'Shena mate? Jem ke “June sudhi laptop mate 60,000 bachavva che”.',
};
// “ane gaya mahine?” takes over what the question before it was about, and changes only what is new
const WHEN = new Set(['THIS', 'LAST', 'NEXT', 'MONTH', 'WEEK', 'YEAR', 'DAY', 'TODAY', 'YESTERDAY', 'DAYBEFORE', 'WEEKEND', 'MONTHNAME', 'WEEKDAY', 'SINCE', 'N']);
const WHAT = (x) => x.tag === 'SUBJ' || x.tag === 'PERSON' || x.tag.startsWith('C_') || ['<cat>', '<place>', '<person>'].includes(x.tag);
function follow(f) {
  const when = brain.periods(f).length > 0, what = f.words.some(WHAT), why = f.words.some((x) => x.tag === 'WHY');
  if (!before && !when && !what) return null;
  const old = before ? before.words.filter((x) => !(when && WHEN.has(x.tag)) && !(what && WHAT(x))) : [], was = before && !brain.isDeed(before.want) && !['help', 'hello', 'thanks', 'other', 'teach', 'more', 'q_balance', 'q_bills', 'q_owed'].includes(before.want) ? before.want : 'q_total';
  return { ...f, followed: true, sure: 1, words: [...old, ...f.words.filter((x) => (when && WHEN.has(x.tag)) || WHAT(x))], want: why ? 'q_why' : f.words.some((x) => x.tag === 'THAN') ? 'q_compare' : was === 'q_summary' && what ? 'q_total' : was };
}
// What you put right is kept as bare words, without names or amounts, and used the next time you say it like that.
function remember(want) {
  const words = frame && brain.skeleton(frame); if (!words) return;
  store.setSetting('brain', { ...store.settings.brain, said: [...(store.settings.brain?.said || []).filter((x) => x[0] !== words), [words, want]].slice(-60) });
}
// An answer longer than the screen moves up, so it can be read without scrolling
function bring() {
  const box = $('#entry'); let up = box?.parentElement; while (up && !(up.scrollHeight > up.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(up).overflowY))) up = up.parentElement;
  if (!up || !answer) return;
  const at = box.getBoundingClientRect(), top = up.getBoundingClientRect().top, bar = innerWidth < 900 ? 64 : 24;
  if (at.bottom > innerHeight - 96 && at.top - top > bar) up.scrollBy({ top: Math.min(at.top - top - bar, at.bottom - innerHeight + 110), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
const speaks = () => store.settings.brain?.lang === 'gu';
function spokenIn() { const gu = !!frame?.gu; if (frame && (answer || items.length) && gu !== speaks()) store.setSetting('brain', { ...store.settings.brain, lang: gu ? 'gu' : 'en' }); }

function read() {
  const r = route(draft);
  answer = r.answer || null;
  if (answer) { kind = 'ask'; items = []; hint = ''; return; }
  kind = r.kind || 'sentence';
  hint = r.hint || '';
  items = r.items;
  if (kind === 'sms') {
    const rows = items.filter((i) => i.kind === 'tx');
    markDuplicates(rows, store.transactions, { auto: (t) => store.fromRule(t) });
    const seen = new Set();
    for (const it of rows) {
      if (!it.ref) continue;
      const k = `${it.currency}|${it.type}|${Math.round(it.amount * 100)}|${it.ref}`;
      if (seen.has(k) && !it.dup) it.dup = 'twice'; // the same message pasted twice
      seen.add(k);
    }
    for (const it of rows) if (it.dup) { it.off = true; it.dupNote = it.dup === 'same' ? 'Already in your list' : it.dup === 'twice' ? 'Same message as one above' : 'Looks like one you already have'; }
  }
  items.forEach((it, i) => {
    const f = fixes.get(i);
    if (it.kind === 'tx') {
      if (f?.type && f.type !== it.type) { it.type = f.type; classify(it, context()); it.unsure = true; }
      if (f?.date) it.date = f.date;
      if (f?.once) it.repeat = null;
      const last = store.settings.lastAccount;
      it.account = f && 'account' in f ? f.account : it.account || (store.accounts.some((a) => a.id === last && a.currency === it.currency) ? last : null);
    }
    const pick = it.kind === 'tx' && it.key ? chosen.get(`${it.type}|${it.key}`) : null;
    if (pick && store.categoryNames(it.type).includes(pick)) { it.category = pick; it.unsure = false; it.touched = true; }
    if (it.kind === 'repay') {
      const plan = repayPlan(store.owed, it.repay.person, it.amount, it.currency);
      it.outstanding = plan.outstanding; it.leftover = plan.leftover;
      if (!plan.parts.length) { it.off = true; it.locked = true; it.problem = `${it.repay.person} does not owe you anything yet.`; }
    }
    if (it.kind === 'transfer') {
      const from = store.accounts.find((a) => a.id === it.from), to = store.accounts.find((a) => a.id === it.to);
      it.ends = [from, to];
      if (from.currency !== to.currency) { it.arrives = store.inCurrency(it.amount, from.currency, to.currency); if (!it.arrives) { it.off = true; it.locked = true; it.problem = 'These accounts use different currencies. Move the money in Plan, where you can fill in both amounts.'; } }
    }
  });
}

function dayLabel(date) {
  const today = todayISO();
  if (date === today) return 'Today';
  const diff = Math.round((parseISODate(date) - parseISODate(today)) / 86400000);
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return fmtDay(date) + (date.slice(0, 4) !== today.slice(0, 4) ? ' ' + date.slice(0, 4) : '');
}

// ------------------------------------------------------------------ what it understood
const accountName = (id) => store.accounts.find((a) => a.id === id)?.name;
function chipsHTML(it, i) {
  if (it.kind !== 'tx') return '';
  const cats = store.categoryNames(it.type), catList = cats.includes(it.category) || !it.category ? cats : [...cats, it.category], out = it.type === 'Expense', accs = store.accounts;
  return `<div class="e-chips">
    <span class="select-wrap e-chip cat ${it.unsure ? 'guess' : ''}" style="${catStyle(it.category)}"><i class="dot" aria-hidden="true"></i>${esc(it.category || 'Choose')}${icon('chevD', 'ic-sm')}<select data-e="cat" data-i="${i}" aria-label="Category">${catList.map((n) => `<option value="${esc(n)}" ${n === it.category ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></span>
    <span class="select-wrap e-chip">${icon('calendar', 'ic-sm')}${esc(dayLabel(it.date))}<input type="date" data-e="date" data-i="${i}" value="${it.date}" aria-label="Date"></span>
    ${it.lentTo ? '' : `<button type="button" class="e-chip" data-e="type" data-i="${i}" aria-label="${out ? 'Money out. Tap to make it money in' : 'Money in. Tap to make it money out'}">${icon(out ? 'arrowOut' : 'arrowIn', 'ic-sm')}${out ? 'Out' : 'In'}</button>`}
    ${accs.length ? `<span class="select-wrap e-chip">${icon('card', 'ic-sm')}${esc(accountName(it.account) || 'No account')}<select data-e="account" data-i="${i}" aria-label="Account"><option value="">No account</option>${accs.map((a) => `<option value="${a.id}" ${a.id === it.account ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}</select></span>` : ''}
    ${it.repeat ? `<button type="button" class="e-chip on" data-e="once" data-i="${i}" aria-label="Repeats every ${it.repeat === 'Weekly' ? 'week' : 'month'}. Tap to add it only once">${icon('refresh', 'ic-sm')}Every ${it.repeat === 'Weekly' ? 'week' : 'month'}${icon('x', 'ic-sm')}</button>` : ''}
    ${(it.tags || []).map((x) => `<span class="e-chip still">#${esc(x)}</span>`).join('')}</div>`;
}

function describe(it) {
  const money = (v, c = it.currency) => fmtMoney(v, c), notes = [];
  if (it.kind === 'transfer') {
    const [from, to] = it.ends;
    if (!it.problem) notes.push(`${esc(from.name)} will hold ${money(store.accountBalance(from.id) - it.amount)}${it.arrives ? `, and ${money(it.arrives, to.currency)} arrives` : ''}`);
    return { title: `${esc(from.name)} to ${esc(to.name)}`, amount: money(it.amount), notes };
  }
  if (it.kind === 'budget') {
    const cat = store.categories.find((c) => c.type === 'Expense' && c.name === it.category), was = cat?.budget > 0 ? money(cat.budget, cat.budgetCurrency) : null, spent = hooks.insights()?.summary.expenseByCategory.find((x) => x.name === it.category)?.total || 0;
    notes.push([was ? `Was ${was}` : it.off ? 'There is no budget to remove' : 'New budget', `${fmtRound(spent, it.currency)} spent so far this month`].join('. '));
    return { title: `${esc(it.category)} budget`, amount: it.off ? 'None' : `${money(it.amount)}<small> a month</small>`, notes };
  }
  if (it.kind === 'goal') {
    const id = 'draft', p = goalPlans([...store.goals, { id, name: it.name, target: it.amount, currency: it.currency, deadline: it.deadline, startDate: todayISO().slice(0, 8) + '01', opening: 0, income: [], createdAt: Date.now() }], store.transactions).get(id);
    notes.push(it.deadline ? `By ${esc(fmtDay(it.deadline))} ${it.deadline.slice(0, 4)}` : 'No deadline. Add “by June” to get a monthly plan.');
    if (it.deadline && p.needSave > 0) notes.push(`About ${fmtRound(p.needSave, it.currency)} a month.${!p.hasHistory && !p.projectedSave ? '' : p.enough ? ' You usually keep enough for that.' : p.projectedSave > 1 ? ` At your usual pace there is about ${fmtRound(p.projectedSave, it.currency)} a month for it.` : ' At your usual pace nothing is left over for it yet.'}`);
    else if (p.detail) notes.push(esc(p.detail));
    return { title: esc(it.name), amount: money(it.amount), notes };
  }
  if (it.kind === 'debt') { notes.push(`${esc(it.owe[0].person)} owes you ${money(it.owe[0].amount)}. Nothing is added to your spending.`); return { title: `${esc(it.owe[0].person)} owes you`, amount: money(it.amount), notes }; }
  if (it.kind === 'repay') { if (!it.problem) notes.push(`Marks off what ${esc(it.repay.person)} owes you and adds it to Money in${it.leftover > 0.004 ? `. ${money(it.leftover)} more than they owed is left out` : ` (${money(it.outstanding)} outstanding)`}`); return { title: `${esc(it.repay.person)} paid you back`, amount: money(it.amount), notes }; }
  const out = it.type === 'Expense';
  if (it.sum) notes.push(`${esc(it.sum)} = ${money(it.amount)}`);
  for (const o of it.owe || []) notes.push(`${esc(o.person)} ${owes(o.person)} you ${money(o.amount)}${o.each ? ` (${money(o.each)} each)` : ''}`);
  const acc = store.accounts.find((a) => a.id === it.account);
  if (acc && acc.currency !== it.currency) { const v = store.inCurrency(it.amount, it.currency, acc.currency); notes.push(v ? `About ${money(v, acc.currency)} from ${esc(acc.name)}` : `Tap More details to fill in what ${esc(acc.name)} was charged`); }
  return { title: esc(it.name || (out ? 'Spending' : 'Money in')), amount: `${out ? '−' : '+'}${money(it.amount)}`, in: !out, notes };
}

function itemHTML(it, i) {
  const d = describe(it), notes = [...d.notes];
  if (it.problem) notes.push(esc(it.problem));
  if (it.dupNote) notes.push(esc(it.dupNote));
  if (it.tip) notes.push(esc(it.tip));
  return `<div class="e-item ${it.off ? 'off' : ''}">
    <div class="e-main">
      <div class="e-top"><span class="e-name">${d.title}</span><span class="e-amt ${d.in ? 'in' : ''}">${d.amount}</span></div>
      ${chipsHTML(it, i)}
      ${notes.length ? `<div class="e-note ${it.problem ? 'bad' : ''}">${notes.join('<br>')}</div>` : ''}
      ${it.dupNote && !it.locked ? `<button class="e-link" data-e="force" data-i="${i}">${it.off ? 'Add anyway' : 'Skip'}</button>` : ''}
    </div>
    ${items.length > 1 ? `<button class="e-x" data-e="drop" data-i="${i}" aria-label="Remove">${icon('x')}</button>` : ''}
  </div>`;
}

// ------------------------------------------------------------------ an answer
function answerHTML(a) {
  const top = Math.max(...a.bars.map((b) => b.value), 1), big = a.bars.reduce((m, b, i) => (b.value > a.bars[m].value ? i : m), 0), many = a.bars.length > 14, marked = a.bars.filter((b) => b.on).length;
  const tag = (b, i) => b.value > 0 && (a.bars.length === 2 || (marked === 1 ? b.on : i === big)); // one number on the bars, not all of them
  const bars = a.bars.length > 1 && a.bars.some((b) => b.value > 0) ? `<div class="e-bars ${many ? 'many' : ''}" aria-hidden="true">${a.bars.map((b, i) => `<div class="${b.on ? 'on' : ''}"><u>${tag(b, i) ? esc(short(b.value)) : ''}</u><i style="--v:${(b.value / top).toFixed(3)}"></i><span>${esc(b.label)}</span></div>`).join('')}</div>` : '';
  const row = (r) => { const body = `${r.category ? `<span class="tl sm" style="${catStyle(r.category)}">${iconFill(catIcon(r.category))}</span>` : ''}<span class="grow"><b>${esc(r.name)}</b>${r.sub ? `<span>${esc(r.sub)}</span>` : ''}</span><span class="num">${esc(r.amount)}</span>`; return r.tx ? `<button type="button" class="e-row" data-action="edit" data-id="${esc(r.tx)}">${body}</button>` : r.ask ? `<button type="button" class="e-row" data-e="ask" data-q="${esc(r.ask)}">${body}</button>` : `<div class="e-row">${body}</div>`; };
  const next = [...(a.more ? [`<button type="button" class="e-ask lead" data-e="more-of">${esc(a.more.label)}</button>`] : []), ...(a.act ? [`<button type="button" class="e-ask ${a.act.do === 'teach' ? 'lead' : ''}" data-e="${a.act.do}">${esc(a.act.label)}</button>`] : []), ...a.next.map((n) => `<button type="button" class="e-ask ${n.lead ? 'lead' : ''}" data-e="ask" data-q="${esc(n.q)}">${esc(n.label)}</button>`), ...(a.own ? meantHTML() : [])];
  return `<div class="e-ans"><p class="lc-label">${esc(a.title)}</p><p class="lc-fig num ${a.tone === 'bad' ? 'warn' : a.tone === 'good' ? 'pos' : ''}">${a.words !== undefined ? `<span class="words">${esc(a.words)}</span>` : hooks.moneyHTML(a.figure, a.currency || hooks.cur())}</p>${a.note ? `<p class="lc-note">${esc(a.note)}</p>` : ''}
    ${a.bar !== undefined ? `<div class="meter ${a.bar > 1 ? 'over' : ''}"><i style="width:${(Math.max(0, Math.min(a.bar, 1)) * 100).toFixed(1)}%"></i></div>` : ''}${bars}${(a.say || []).map((x) => `<p class="e-say">${esc(x)}</p>`).join('')}${a.rows.length ? `<div class="e-rows">${a.rows.map(row).join('')}</div>` : ''}${a.asks ? `<div class="e-asks">${a.asks.map(ideaHTML).join('')}</div>` : ''}${next.length ? `<div class="e-next">${next.join('')}</div>` : ''}</div>`;
}
// “Not this?” offers what else the words could have meant; the choice is remembered
function meantHTML() {
  const gu = +!!frame?.gu, sure = !answer?.choose, list = (sure ? frame?.others || [] : [frame.want, ...frame.others]).filter((w) => NAMES[w]).slice(0, 3);
  if (!list.length || frame.followed || ['help', 'hello', 'thanks', 'teach'].includes(frame.want)) return [];
  return others || !sure ? list.map((w) => `<button type="button" class="e-ask" data-e="meant" data-q="${w}">${esc(NAMES[w][gu])}</button>`) : [`<button type="button" class="e-ask quiet" data-e="wrong">${gu ? 'Aa nahi?' : 'Not this?'}</button>`];
}
const ideaHTML = (q) => `<button type="button" class="e-idea" data-e="ask" data-q="${esc(q)}">${icon('search', 'ic-sm')}<span>${esc(q)}</span></button>`;
const short = (v) => (v >= 1e5 ? `${Math.round(v / 1e3)}k` : v >= 1e3 ? `${(v / 1e3).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(v)));

// ------------------------------------------------------------------ finishing your words
// Names from your own entries that start with what is being typed; one that always costs the same brings its amount along.
function payees() {
  index();
  if (names) return names;
  const by = new Map(), cur = store.settings.currency;
  for (const t of [...store.transactions].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (!t.desc || t.currency !== cur || /^(?:paid back by|lent to|borrowed from)\b/i.test(t.desc)) continue;
    const k = normalise(t.desc) || t.desc.toLowerCase(), p = by.get(k) || { name: t.desc, count: 0, recent: [] };
    p.name = t.desc; p.count += 1; p.recent = [...p.recent.slice(-2), t.amount]; by.set(k, p);
  }
  names = [...by.values()].map((p) => ({ name: p.name, count: p.count, usual: p.recent.length >= 2 && p.recent.every((a) => Math.abs(a - p.recent[0]) < 0.005) ? p.recent[0] : null })).sort((a, b) => b.count - a.count);
  return names;
}
function completions() {
  if (!draft.trim() || kind === 'sms' || answer || /\n/.test(draft)) return [];
  const at = Math.max(draft.lastIndexOf(','), draft.lastIndexOf(';')) + 1, piece = draft.slice(at), tail = piece.match(/(?:^|\s)([\p{L}][\p{L}'’&.\- ]*)$/u)?.[1] || '';
  const words = tail.trim().split(/\s+/).filter(Boolean);
  if (!words.length || /\s$/.test(draft)) return [];
  const priced = /\d/.test(piece);
  for (let k = Math.min(words.length, 3); k > 0; k--) {
    const q = words.slice(-k).join(' ').toLowerCase();
    if (q.length < 2) continue;
    const hit = payees().filter((p) => { const n = p.name.toLowerCase(); return (n.startsWith(q) || n.split(/\s+/).some((w) => w.startsWith(q))) && !(n === q && (priced || !p.usual)); }).slice(0, 3);
    if (!hit.length) continue;
    const start = draft.slice(0, draft.length - (draft.match(new RegExp(`${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}$`, 'i')) || [''])[0].length);
    const out = hit.map((p) => ({ label: p.name, extra: !priced && p.usual ? fmtRound(p.usual, store.settings.currency) : '', text: start + p.name + (priced ? '' : p.usual ? ` ${p.usual}` : ' ') }));
    if (!priced && !items.length) out.push({ label: `How much on ${hit[0].name}?`, ask: true, text: `How much on ${hit[0].name} this month?` });
    return out;
  }
  return [];
}

// ------------------------------------------------------------------ painting
const canPaste = () => typeof navigator.clipboard?.readText === 'function';
function idleHTML() {
  const gu = speaks(), some = ideas({ ...askContext(), gu }), list = gu ? some : [...some.slice(0, 3), ...(brain.ready() ? [samples(true)[some.length % 2]] : some.slice(3))];
  return `<div class="e-idle">${list.map(ideaHTML).join('')}
    <p>${gu ? 'Athva payment, bhag, budget ke goal lakho. English ke Gujarati, banne chale.' : 'Or write a payment, a split, a budget or a goal, in English or Gujarati. A bank message works too.'}</p></div>`;
}
function previewHTML() {
  if (!draft.trim()) return idleHTML();
  const more = completions(), sugg = more.length ? `<div class="e-sugg">${more.map((c) => `<button type="button" class="e-ask" data-e="${c.ask ? 'ask' : 'fill'}" data-q="${esc(c.text)}">${c.ask ? icon('search', 'ic-sm') : ''}${esc(c.label)}${c.extra ? ` <b class="num">${esc(c.extra)}</b>` : ''}</button>`).join('')}</div>` : '';
  if (answer) return answerHTML(answer);
  if (!items.length) return sugg || `<div class="e-hint">${esc(hint || 'Add an amount to record it, or ask with “how much”.')}</div>`;
  const active = items.filter((i) => !i.off || (i.kind === 'budget' && i.off)), one = active.length === 1 ? active[0] : null;
  const label = !active.length ? 'Nothing to add' : !one ? `Add ${active.length} entries`
    : one.kind === 'repay' ? 'Mark as paid back' : one.kind === 'debt' ? 'Add to Who owes me' : one.kind === 'transfer' ? `Move ${fmtMoney(one.amount, one.currency)}` : one.kind === 'budget' ? (one.off ? 'Remove budget' : 'Set budget') : one.kind === 'goal' ? 'Start this goal'
      : one.repeat ? 'Add and repeat' : `Add ${fmtMoney(one.amount, one.currency)}`;
  return `${sugg}<div class="e-list">${items.map(itemHTML).join('')}</div>
    <div class="e-actions"><button class="btn primary" data-e="add" ${active.length ? '' : 'disabled'}>${esc(label)}</button>
    ${items.length === 1 && items[0].kind === 'tx' ? `<button class="btn secondary" data-e="more">More details</button>` : ''}</div>`;
}
// The sign in front of the words shows what kind of thing it took them for.
function modeIcon() {
  if (!draft.trim()) return 'sparkles';
  if (answer) return 'search';
  if (kind === 'sms' && items.length) return 'phone';
  const it = items[0];
  return !it ? 'sparkles' : it.kind === 'transfer' ? 'swap' : it.kind === 'budget' ? 'gauge' : it.kind === 'goal' ? 'flag' : it.kind === 'debt' || it.kind === 'repay' || it.owe?.length ? 'people' : it.repeat ? 'refresh' : it.type === 'Income' ? 'arrowIn' : 'arrowOut';
}

export function entryHTML() {
  if (draft) parse();
  return `<section class="entry ${draft.trim() ? 'live' : ''}" id="entry" aria-label="Add or ask"><div class="entry-row"><span class="e-mode ${items.length || answer ? 'on' : ''}" id="entry-mode" data-m="${modeIcon()}">${icon(modeIcon())}</span>
    <textarea id="entry-text" rows="1" placeholder="Add or ask anything" aria-label="Add a payment or ask about your money" aria-describedby="entry-say" autocapitalize="sentences" autocomplete="off" spellcheck="false" enterkeyhint="done">${esc(draft)}</textarea>
    ${canPaste() ? `<button type="button" class="e-paste" data-e="paste" ${draft ? 'hidden' : ''}>Paste</button>` : ''}<button type="button" class="e-clear" data-e="clear" aria-label="Clear" ${draft ? '' : 'hidden'}>${icon('x')}</button></div>
    <div id="entry-preview">${previewHTML()}</div><p class="sr" role="status" id="entry-say">${esc(spoken())}</p></section>`;
}
function spoken() {
  if (answer) return `${answer.title}: ${answer.words ?? fmtMoney(answer.figure, answer.currency || hooks.cur())}. ${answer.note || ''} ${(answer.say || []).join(' ')}`;
  if (!items.length) return draft.trim() ? hint : '';
  return items.map((it) => { const d = describe(it); return `${d.title} ${d.amount}`.replace(/<[^>]+>/g, ''); }).join(', ');
}

function repaint() {
  const box = $('#entry-preview'); if (box) box.innerHTML = previewHTML();
  const root = $('#entry'); if (!root) return;
  root.classList.toggle('live', !!draft.trim());
  $('.e-clear', root).hidden = !draft;
  const paste = $('.e-paste', root); if (paste) paste.hidden = !!draft;
  const mode = $('#entry-mode'), m = modeIcon();
  mode.classList.toggle('on', !!(items.length || answer));
  if (mode.dataset.m !== m) { mode.dataset.m = m; mode.innerHTML = icon(m); }
  const say = $('#entry-say'), words = spoken(); if (say && say.textContent !== words) say.textContent = words;
}

function grow(el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 180) + 'px'; }
function write(text, { focus = true } = {}) {
  if (answer) before = frame;
  draft = text; clearTimeout(timer); others = false;
  const t = $('#entry-text');
  if (t) { t.value = text; grow(t); if (focus) { t.focus({ preventScroll: true }); t.setSelectionRange(text.length, text.length); } else t.blur(); }
  parse(); repaint();
}
function reset() { if (answer) before = frame; others = false; chosen.clear(); fixes.clear(); draft = ''; items = []; answer = null; kind = 'empty'; const t = $('#entry-text'); if (t) { t.value = ''; grow(t); } repaint(); }

function addAll() {
  const active = items.filter((i) => !i.off || i.kind === 'budget');
  if (!active.length) return;
  spokenIn(); before = null;
  const undo = []; // the steps back, newest first
  let text = '';
  draft = ''; items = []; answer = null; chosen.clear(); fixes.clear(); // the card empties itself while the rows are saved
  for (const it of active) {
    if (it.kind === 'tx') {
      const acc = store.accounts.find((a) => a.id === it.account), accAmount = acc && acc.currency !== it.currency ? store.inCurrency(it.amount, it.currency, acc.currency) || undefined : undefined;
      const tx = store.addTransaction({ type: it.type, category: it.category, amount: it.amount, currency: it.currency, date: it.date, desc: it.name || '', time: it.time || undefined, ref: it.ref || undefined, raw: it.raw || undefined, account: acc?.id, accAmount, tags: it.tags?.length ? it.tags : undefined });
      undo.unshift(() => store.deleteTransaction(tx.id));
      for (const o of it.owe || []) { const d = store.addOwed({ person: o.person, amount: o.amount, currency: it.currency, date: it.date, note: it.lentTo ? '' : it.name, txId: tx.id }); undo.unshift(() => store.deleteOwed(d.id)); }
      if (it.repeat) { const r = store.addRule({ type: it.type, category: it.category, amount: it.amount, desc: it.name || '', currency: it.currency, frequency: it.repeat, startDate: it.date, account: acc?.id ?? null, accAmount, tags: it.tags?.length ? it.tags : undefined }); undo.unshift(() => store.deleteRule(r.id)); }
      if (it.touched && it.key) store.learnMerchant(it.key, it.type, it.category);
    } else if (it.kind === 'transfer') {
      const t = store.addTransfer({ date: it.date, from: it.from, to: it.to, amount: it.amount, currency: it.currency, toAmount: it.arrives || null });
      undo.unshift(() => store.deleteTransfer(t.id));
    } else if (it.kind === 'budget') {
      const c = store.categories.find((x) => x.type === 'Expense' && x.name === it.category), was = { budget: c.budget, budgetCurrency: c.budgetCurrency };
      store.updateCategory(c.id, { budget: it.off ? 0 : it.amount, budgetCurrency: it.currency });
      undo.unshift(() => store.updateCategory(c.id, was));
    } else if (it.kind === 'goal') {
      const g = store.addGoal({ name: it.name, target: it.amount, currency: it.currency, deadline: it.deadline, startDate: todayISO().slice(0, 8) + '01' });
      undo.unshift(() => store.deleteGoal(g.id));
    } else if (it.kind === 'debt') {
      for (const o of it.owe) { const d = store.addOwed({ person: o.person, amount: o.amount, currency: it.currency, date: it.date, note: '' }); undo.unshift(() => store.deleteOwed(d.id)); }
    } else if (it.kind === 'repay') {
      // the money really came in, so it is also recorded under Money in; this cancels out what was lent
      const plan = repayPlan(store.owed, it.repay.person, it.amount, it.currency);
      const got = Math.round((it.amount - plan.leftover) * 100) / 100;
      if (got <= 0) continue;
      const tx = store.addTransaction({ type: 'Income', category: store.paidBackCategory(), amount: got, currency: it.currency, date: it.date, desc: `Paid back by ${it.repay.person}` });
      const r = store.repay(it.repay.person, got, { date: it.date, currency: it.currency, txId: tx.id });
      undo.unshift(() => { store.undoRepay(r.before); store.deleteTransaction(tx.id); });
      it.applied = r.applied;
    }
  }
  const one = active.length === 1 ? active[0] : null, money = one && fmtMoney(one.amount, one.currency);
  if (!one) text = `Added ${active.length} entries`;
  else if (one.kind === 'tx') text = `Added ${money}${one.name ? ' for ' + one.name : ''}${one.repeat ? `, every ${one.repeat === 'Weekly' ? 'week' : 'month'}` : ''}`;
  else if (one.kind === 'repay') text = `${one.repay.person} paid back ${fmtMoney(one.applied ?? one.amount, one.currency)}`;
  else if (one.kind === 'debt') text = `${one.owe[0].person} owes you ${money}`;
  else if (one.kind === 'transfer') text = `Moved ${money} to ${one.ends[1].name}`;
  else if (one.kind === 'budget') text = one.off ? `${one.category} budget removed` : `${one.category} budget is ${money} a month`;
  else text = `${one.name} is in your goals`;
  hooks.toast(text, { label: 'Undo', fn: () => { for (const f of undo) f(); hooks.toast('Undone'); } });
  const t = $('#entry-text'); if (t) { t.value = ''; grow(t); }
  repaint();
}

async function paste() {
  try { const text = (await navigator.clipboard.readText()).trim(); if (text) { write(text); return; } hooks.toast('There is nothing to paste'); }
  catch { $('#entry-text')?.focus(); hooks.toast('Hold the box and choose Paste'); }
}

export function initEntry(h) {
  hooks = { ...hooks, ...h };
  // the network is fetched once the screen is up, so the app opens as fast as before
  setTimeout(() => brain.load().then(() => { if (draft.trim()) { parse(); repaint(); } }).catch((err) => console.error('The language part did not load', err)), 700);
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'entry-text') return;
    draft = e.target.value; others = false; brain.load();
    if (!draft.trim()) { if (answer) before = frame; chosen.clear(); fixes.clear(); }
    grow(e.target);
    clearTimeout(timer);
    timer = setTimeout(() => { parse(); repaint(); }, 120);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.id !== 'entry-text' || e.isComposing) return;
    if (e.key === 'Escape' && draft) { e.preventDefault(); reset(); return; }
    if (e.key !== 'Enter' || e.shiftKey) return;
    if (kind === 'sms' || /\n/.test(e.target.value)) return; // pasted messages keep their line breaks
    e.preventDefault();
    clearTimeout(timer); draft = e.target.value; parse(); repaint();
    if (answer) { spokenIn(); e.target.blur(); setTimeout(bring, 60); } else addAll(); // an answer is already there: the keyboard makes room for it
  });
  document.addEventListener('focusin', (e) => { if (e.target.id === 'entry-text') { grow(e.target); brain.load(); if (!draft.trim()) repaint(); else if (answer) { before = frame; back = true; } } });
  // coming back to an answered question selects it, so the next one takes its place; a second tap puts the cursor in it
  document.addEventListener('click', (e) => { if (e.target.id === 'entry-text') { if (back && answer) e.target.setSelectionRange(0, e.target.value.length); back = false; } });
  // a tap on a suggestion must not take the focus away first, or the suggestions would be gone before the tap counts
  document.addEventListener('mousedown', (e) => { if (e.target.closest?.('.e-idle button, .e-sugg button')) e.preventDefault(); });
  document.addEventListener('change', (e) => {
    const el = e.target, i = +el.dataset.i, it = items[i];
    if (!it || !['cat', 'date', 'account'].includes(el.dataset.e)) return;
    if (el.dataset.e === 'cat') { it.category = el.value; it.unsure = false; it.touched = true; if (it.key) chosen.set(`${it.type}|${it.key}`, el.value); }
    else { if (el.dataset.e === 'date' && !el.value) return; fixes.set(i, { ...fixes.get(i), [el.dataset.e]: el.value || null }); it[el.dataset.e] = el.value || null; }
    repaint();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-e]');
    if (!b || b.tagName === 'SELECT') return;
    const a = b.dataset.e, i = +b.dataset.i;
    if (b.tagName === 'INPUT') { try { b.showPicker?.(); } catch { /* the phone opens its own */ } return; }
    if (a === 'add') addAll();
    else if (a === 'clear') { reset(); $('#entry-text')?.focus(); }
    else if (a === 'paste') paste();
    else if (a === 'ask') { write(b.dataset.q, { focus: false }); setTimeout(bring, 60); }
    else if (a === 'wrong') { others = true; repaint(); }
    else if (a === 'meant') { remember(b.dataset.q); others = false; parse(); repaint(); hooks.toast(frame?.gu ? 'Yaad rahese' : 'I will remember that'); }
    else if (a === 'teach') { const t = answer?.act; if (!t) return; const key = normalise(t.word), was = store.merchants[`${key}|Expense`]; if (!key) return; const gu = frame?.gu; store.learnMerchant(key, 'Expense', t.category); reset(); hooks.toast(`${t.word} = ${t.category}`, { label: 'Undo', fn: () => { store.learnMerchant(key, 'Expense', was || null); hooks.toast(gu ? 'Pachhu lidhu' : 'Undone'); } }); }
    else if (a === 'forget') { const was = store.settings.brain; store.setSetting('brain', { ...was, said: [] }); parse(); repaint(); hooks.toast('Corrections forgotten', { label: 'Undo', fn: () => { store.setSetting('brain', was); parse(); repaint(); } }); }
    else if (a === 'fill') write(b.dataset.q);
    else if (a === 'type') { fixes.set(i, { ...fixes.get(i), type: items[i].type === 'Expense' ? 'Income' : 'Expense' }); parse(); repaint(); }
    else if (a === 'once') { fixes.set(i, { ...fixes.get(i), once: true }); parse(); repaint(); }
    else if (a === 'more-of') { const m = answer?.more; if (m?.go) hooks.go(m.go, b); else if (m) hooks.show(m.filter); }
    else if (a === 'drop') { items.splice(i, 1); fixes.clear(); if (!items.length) reset(); else repaint(); }
    else if (a === 'force') { if (items[i]) { items[i].off = !items[i].off; repaint(); } }
    else if (a === 'more') {
      const it = items[0]; if (!it) return;
      const prefill = { keepDate: true, time: it.time || '', account: it.account || '', type: it.type, amount: it.amount, desc: it.name, category: it.category, currency: it.currency, date: it.date, tags: it.tags, repeat: it.repeat || '', owes: (it.owe || []).map((o) => ({ person: o.person, amount: o.amount.toFixed(2) })) };
      reset();
      hooks.edit(prefill);
    }
  });
}
