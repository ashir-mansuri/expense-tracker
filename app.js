import { store, processRecurring, exportCSV, todayISO, CURRENCIES, nextDue, uid, stepDate } from './store.js';
import * as A from './analytics.js';
import * as C from './charts.js';
import { icon } from './icons.js';
import { buildIndex, suggest } from './categorize.js';
import { initImport, openImport } from './importui.js';
import { refreshRates, convert, canConvert, hasRates } from './rates.js';
import { putReceipt, getReceipt, deleteReceipt, shrinkImage, exportReceipts, importReceipts, receiptIds, setReceiptKey, convertReceipts, clearReceipts } from './receipts.js';
import { buildWorkbook, excelDate } from './xlsx.js';
import { initEntry, entryHTML } from './entry.js';
import { sealText, openText, looksEncrypted, available as vaultAvailable } from './vault.js';
import { groupPeople, totalsByCurrency, repayPlan, suggestRepayments, reminderText, leftOf, paidOf, personKey } from './owed.js';
import { catIcon, catStyle } from './catstyle.js';
import { Pill, Stack, tabIcon, bindTitle, growMenu, holdForShortcuts, bindSwipeTabs, bindSheetDrag, bindCarousel } from './nav.js';
import { addLens } from './glass.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (v, code = cur()) => A.fmtMoney(v, code);
const signed = (v, code = cur()) => A.fmtSigned(v, code);
// The same text as money(), with the decimals wrapped so the big figures can set them smaller. Display only.
function moneyHTML(v, code = cur()) {
  try {
    let out = '', dec = '';
    for (const p of new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).formatToParts(v)) {
      if (p.type === 'decimal' || p.type === 'fraction') { dec += p.value; continue; }
      if (dec) { out += `<span class="dec">${esc(dec)}</span>`; dec = ''; }
      out += esc(p.value);
    }
    return dec ? `${out}<span class="dec">${esc(dec)}</span>` : out;
  } catch { return esc(money(v, code)); }
}
// A category's icon on a tint of its own colour.
const catBadge = (name, extra = '') => `<span class="ic-wrap cat ${extra}" style="${catStyle(name)}">${icon(catIcon(name))}</span>`;
// Animations follow the phone's "reduce motion" setting.
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const home = () => store.settings.homeCurrency;
const showAll = () => !!(store.settings.showAll && home() && hasRates());
const cur = () => (showAll() ? home() : store.settings.currency);
const num = (v) => parseFloat(String(v ?? '').replace(',', '.'));

// The transactions the screens work with: one currency, or everything converted into the home currency.
function ledger() {
  if (!showAll()) return store.transactions.filter((t) => t.currency === cur());
  const to = home();
  const out = [];
  for (const t of store.transactions) {
    if (t.currency === to) { out.push(t); continue; }
    const v = convert(t.amount, t.currency, to);
    if (v !== null) out.push({ ...t, amount: v, currency: to, origAmount: t.amount, origCurrency: t.currency });
  }
  return out;
}
// Categories with budgets expressed in the currency on screen.
function categoriesForView() {
  if (!showAll()) return store.categories;
  const to = home();
  return store.categories.map((c) => {
    if (!c.budget || c.budgetCurrency === to) return c;
    const v = convert(c.budget, c.budgetCurrency, to);
    return v === null ? c : { ...c, budget: v, budgetCurrency: to };
  });
}
const insightsFor = (items, key) => A.insights(items, categoriesForView(), key, cur(), new Date(), { rollover: store.settings.budgetRollover });

const ui = {
  tab: 'dashboard',
  month: A.currentKey(),
  insightsMonth: A.currentKey(),
  slide: '',
  tx: { search: '', type: 'All', category: '', day: '' },
  locked: false,
  pickedInitial: false,
  insightsPage: 0, // which Insights page is showing (Overview, Spending, Trends)
};
// The four sections in the floating pill; everything else opens as a screen pushed on top (swipe right or Back to return).
const ROOT = ['dashboard', 'transactions', 'insights', 'settings'];
const ROOT_LABEL = { dashboard: 'Home', transactions: 'Activity', insights: 'Insights', settings: 'More' };
const WIDE = '(min-width: 900px)';

// ---------- helpers
function dialog({ title = '', message = '', buttons = [], stack = false }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `<div class="modal" role="alertdialog">${title ? `<h3>${esc(title)}</h3>` : ''}<p>${esc(message)}</p><div class="modal-actions${stack ? ' stack' : ''}">${buttons.map((b, i) => `<button class="${b.danger ? 'danger' : b.primary ? 'primary' : ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const back = document.activeElement;
    document.body.appendChild(wrap);
    growFrom(wrap.querySelector('.modal'), true);
    requestAnimationFrame(() => wrap.classList.add('show'));
    wrap.querySelector('button[data-i]')?.focus({ preventScroll: true }); // the first button (usually Cancel), so Enter never deletes by accident
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b && e.target !== wrap) return;
      const value = b ? buttons[+b.dataset.i].value : false;
      wrap.classList.remove('show');
      setTimeout(() => wrap.remove(), 200);
      if (back && back.isConnected) back.focus({ preventScroll: true });
      resolve(value);
    });
  });
}
const notify = (message, title = '') => dialog({ title, message, buttons: [{ label: 'OK', value: true, primary: true }] });
const ask = (message, { title = '', confirmText = 'Delete', danger = true } = {}) =>
  dialog({ title, message, buttons: [{ label: 'Cancel', value: false }, { label: confirmText, value: true, danger, primary: !danger }] });

// Asks for a password inside a small dialog. `check` may refuse it (returning a message), and the dialog stays open so the person can try again.
function askPassword({ title, message, confirmText = 'Continue', again = false, check = null }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    const field = (id, ph, ac) => `<input type="password" id="${id}" placeholder="${ph}" autocomplete="${ac}" autocapitalize="off" autocorrect="off" spellcheck="false">`;
    wrap.innerHTML = `<div class="modal" role="dialog"><h3>${esc(title)}</h3><p>${esc(message)}</p>
      ${field('pw1', 'Password', again ? 'new-password' : 'current-password')}${again ? field('pw2', 'Type it again', 'new-password') : ''}
      <p class="modal-err" id="pw-err" role="alert"></p>
      <div class="modal-actions"><button data-i="0">Cancel</button><button class="primary" data-i="1">${esc(confirmText)}</button></div></div>`;
    const back = document.activeElement;
    document.body.appendChild(wrap);
    growFrom(wrap.querySelector('.modal'), true);
    requestAnimationFrame(() => { wrap.classList.add('show'); wrap.querySelector('#pw1').focus(); });
    const err = wrap.querySelector('#pw-err');
    const close = (v) => { wrap.classList.remove('show'); setTimeout(() => wrap.remove(), 200); if (back && back.isConnected) back.focus({ preventScroll: true }); resolve(v); };
    let busy = false;
    const submit = async () => {
      if (busy) return;
      const a = wrap.querySelector('#pw1').value;
      if (again) {
        if (a.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
        if (a !== wrap.querySelector('#pw2').value) { err.textContent = 'The two passwords are not the same.'; return; }
      } else if (!a) { err.textContent = 'Type the password.'; return; }
      busy = true; err.textContent = 'Checking…';
      const go = wrap.querySelector('button.primary'); go.disabled = true;
      await new Promise((r) => setTimeout(r, 30)); // let the screen show "Checking…" before the heavy work starts
      const problem = check ? await check(a) : null;
      busy = false; go.disabled = false;
      if (problem) { err.textContent = problem; wrap.querySelector('#pw1').select(); return; }
      close(a);
    };
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (b && b.dataset.i === '1') submit();
      else if ((b && b.dataset.i === '0') || e.target === wrap) { if (!busy) close(null); }
    });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  });
}

// Anything that opens a sheet, a dialog or the import screen first clears an old message, so "Undo" never sits on top of its buttons.
const OPENERS = new Set(['add', 'add-income', 'edit', 'import-open', 'import-backup', 'export-backup', 'export-csv', 'export-xlsx', 'erase', 'add-owed', 'edit-owed', 'repay-open', 'add-goal', 'edit-goal', 'add-account', 'edit-account', 'add-category', 'edit-category', 'add-transfer', 'view-transfer', 'make-rule', 'toggle-pin', 'toggle-encrypt']);
function hideToast() { clearTimeout(toast.t); toast.fn = null; $('#toast').classList.remove('show'); }

function toast(text, action = null) {
  const el = $('#toast');
  el.innerHTML = esc(text) + (action ? ` <button data-action="toast-action">${esc(action.label)}</button>` : '');
  el.classList.toggle('actionable', !!action);
  toast.fn = action ? action.fn : null;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.classList.remove('show'); toast.fn = null; }, action ? 9000 : 2800);
}

function adoptCurrency() {
  if (store.transactions.some((t) => t.currency === store.settings.currency)) return;
  const counts = {};
  for (const t of store.transactions) counts[t.currency] = (counts[t.currency] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (best) store.setSetting('currency', best[0]);
}

function pickInitialMonth() {
  if (ui.pickedInitial) return;
  ui.pickedInitial = true;
  const items = ledger();
  const now = A.currentKey();
  if (items.some((t) => A.inMonth(t, now))) return;
  const latest = items.map((t) => t.date).sort().pop();
  if (latest) { ui.month = A.keyOf(latest); ui.insightsMonth = { ...ui.month }; }
}

// ---------- shared pieces
function monthNav(key, scope) {
  return `<div class="month-nav">
    <button class="arrow" data-action="step" data-scope="${scope}" data-delta="-1" aria-label="Previous month"><span>${icon('chevL')}</span></button>
    <div class="title"><span>${esc(A.keyTitle(key))}</span>${icon('chevD')}
      <input type="month" value="${A.keyStr(key)}" data-action="pick-month" data-scope="${scope}" aria-label="Choose month"></div>
    <button class="arrow" data-action="step" data-scope="${scope}" data-delta="1" aria-label="Next month"><span>${icon('chevR')}</span></button>
  </div>`;
}

// iPhone and iPad word things differently from Android (Safari, Files and iCloud Drive versus the browser, Downloads and a cloud drive).
const onIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Themes. Graphite (stored as 'indigo') is the flat Figma design and Daylight its light twin; the other four are colour themes.
// The stored names are kept from earlier versions, so a saved choice still opens in the nearest new theme.
const THEMES = [['indigo', 'Graphite'], ['cobalt', 'Daylight'], ['ocean', 'Ocean'], ['obsidian', 'Forest'], ['gold', 'Sunset'], ['rose', 'Rose']];
const LOOKS = THEMES.map(([id]) => id);
const VIVID = ['ocean', 'obsidian', 'gold', 'rose'];
const GLASS_KEY = 'expense-tracker.glass'; // read by prepaint.js, so the glass is there from the first frame
const PAPER = { indigo: '#000000', cobalt: '#F7F7F7', ocean: '#010D16', obsidian: '#020F07', gold: '#150702', rose: '#15060C' };
const glassOn = () => Boolean(store.settings.glass);
const glassLevel = () => (Number.isFinite(store.settings.glassLevel) ? store.settings.glassLevel : 50);
let lenses = [];
const lookOf = () => (LOOKS.includes(store.settings.look) ? store.settings.look : 'indigo');

// The top of a section: a bar that stays put, and a large title that scrolls with the page and lands in the bar as it
// leaves (nav.js bindTitle). Only the large title is a heading for screen readers; the bar's copy is decorative.
function mast(title, { left = '', actions = '', nav = '', hero = '', swipe = false, large = true } = {}) {
  const below = nav || hero ? `<div class="mast-body ${swipe ? ui.slide : ''}" ${swipe ? 'data-swipe="month"' : ''}>${nav}${hero}</div>` : '';
  return `<header class="topbar"><div class="plate" aria-hidden="true"></div><div class="bar-lead">${left}</div>${large ? `<span class="bar-title" aria-hidden="true">${esc(title)}</span>` : `<h1 class="bar-title static">${esc(title)}</h1>`}<div class="bar-trail">${actions}</div></header>${large ? `<h1 class="large-title">${esc(title)}</h1>` : ''}${below}`;
}
// The currency button grows into its list (N3) instead of opening a separate picker.
function currencyBtn() {
  const label = showAll() ? 'All · ' + esc(home()) : esc(cur());
  return `<button class="pill-btn cur-btn ${showAll() ? 'gold' : ''}" data-action="currency-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Currency: ${showAll() ? 'all currencies in ' + esc(home()) : esc(cur())}">${label}${icon('chevD', 'ic-sm')}</button>`;
}
function openCurrencyMenu(btn) {
  const items = [];
  if (home() && hasRates()) items.push({ id: 'ALL', label: `All currencies, in ${home()}`, checked: showAll(), icon: icon('globe') }, { divider: true });
  for (const c of CURRENCIES) items.push({ id: c.code, label: c.name, hint: c.code, checked: !showAll() && c.code === cur() });
  growMenu({ trigger: btn, label: 'Currency', items, width: 280, onSelect: (it) => setViewCurrency(it.id) });
}
function setViewCurrency(value) {
  if (value === 'ALL') store.setSetting('showAll', true);
  else { store.state.settings.showAll = false; store.setSetting('currency', value); }
  ui.pickedInitial = false;
}
const importBtn = () => `<button class="pill-btn icon-only" data-action="import-open" aria-label="Add a bank statement">${icon('import')}</button>`;

function tileHTML(t) {
  return `<div class="tile"><div class="val num ${t.tint === 'good' ? 'good' : t.tint === 'bad' ? 'bad' : ''}">${esc(t.value)}</div><div class="lbl">${esc(t.label)}</div></div>`;
}

// A category with its colour, amount and a thin share bar.
function catRow(item, clickable) {
  const inner = `<div class="line">${catBadge(item.name)}
      <span class="name">${esc(item.name)}</span><span class="pct num">${A.fmtPct(item.share)}</span><span class="amt num">${money(item.total)}</span></div>
    <div class="bar" style="height:8px"><div class="bar-fill" style="width:${(item.share * 100).toFixed(1)}%"></div></div>`;
  return clickable ? `<button class="cat-row" style="${catStyle(item.name)}" data-action="show-category" data-category="${esc(item.name)}">${inner}</button>` : `<div class="cat-row" style="${catStyle(item.name)}">${inner}</div>`;
}

function breakdownCard(title, totals, { limit = 6, showAllAction = 'show-category-all' } = {}) {
  const rows = totals.slice(0, limit).map((t) => catRow(t, true)).join('');
  const more = totals.length > limit ? `<button class="link-btn" data-action="${showAllAction}">Show all ${totals.length}</button>` : '';
  return `<section class="card"><div class="card-head"><h2>${esc(title)}</h2><span class="meta">${totals.length} ${totals.length === 1 ? 'category' : 'categories'}</span></div>
    <div class="cat-list">${rows}</div>${more}</section>`;
}

function budgetCard(budgets) {
  const spent = budgets.reduce((a, b) => a + b.spent, 0), limit = budgets.reduce((a, b) => a + b.limit, 0);
  const rows = budgets.map((b) => {
    // the same thresholds as before: 80% used turns amber (a warning), 100% turns red (over)
    const state = b.ratio >= 1 ? 'over' : b.ratio >= 0.8 ? 'near' : 'ok';
    const carried = b.carried > 0 ? ` · incl. ${money(b.carried)} carried over` : '';
    return `<div class="budget ${state}"><div class="line">${catBadge(b.name, 'sm')}<span class="name">${esc(b.name)}</span><span class="amt num">${money(b.spent)} <span class="of">/ ${money(b.limit)}</span></span></div>
      ${C.bar(b.ratio, { fill: state === 'over' ? 'warn' : state === 'near' ? 'near' : 'gold', height: 8 })}<div class="sub"><span>${A.fmtPct(b.ratio)} used${carried}</span><span class="left">${b.remaining >= 0 ? money(b.remaining) + ' left' : money(-b.remaining) + ' over'}</span></div></div>`;
  }).join('');
  return `<section class="card"><div class="card-head"><h2>Budgets</h2><span class="meta num">${money(spent)} of ${money(limit)}</span></div>${rows}</section>`;
}

function alertsCard(alerts) {
  if (!alerts.length) return '';
  const rows = alerts.map((a) => a.kind === 'category'
    ? `<button class="mover" data-action="show-category" data-category="${esc(a.name)}"><span class="ic-wrap up">${icon('up')}</span><div class="txt"><div class="n">${esc(a.name)} is ${esc(A.fmtPct(a.now / a.usual - 1))} above usual</div><div class="s">${money(a.now)} this month · usually about ${money(a.usual)}</div></div>${icon('chevR')}</button>`
    : `<button class="mover" data-action="edit" data-id="${a.tx.id}"><span class="ic-wrap up">${icon('up')}</span><div class="txt"><div class="n">Large payment: ${esc(a.tx.desc || a.tx.category)}</div><div class="s">${money(a.tx.amount)} on ${esc(A.fmtDay(a.tx.date))} · ${esc(a.tx.category)} is usually about ${money(a.usual)}</div></div>${icon('chevR')}</button>`).join('');
  return `<section class="card"><div class="card-head"><h2>Worth a look</h2><span class="meta">${alerts.length === 1 ? '1 thing' : alerts.length + ' things'}</span></div>${rows}</section>`;
}

function billsCard() {
  const bills = A.upcomingBills(store.rules).filter((b) => showAll() ? canConvert(b.rule.currency, cur()) : b.rule.currency === cur());
  if (!bills.length) return '';
  const amt = (r) => (showAll() ? convert(r.amount, r.currency, cur()) : r.amount);
  const out = bills.filter((b) => b.rule.type === 'Expense').reduce((a, b) => a + amt(b.rule), 0);
  const rows = bills.slice(0, 5).map((b) => `<div class="line-item">${catBadge(b.rule.category)}<div class="txt"><div class="t">${esc(b.rule.desc || b.rule.category)}</div><div class="s">${b.inDays === 0 ? 'Today' : b.inDays === 1 ? 'Tomorrow' : `In ${b.inDays} days`} · ${esc(A.fmtDay(b.due))}</div></div><span class="amt num ${b.rule.type === 'Income' ? 'pos' : 'neg'}">${b.rule.type === 'Income' ? '+' : '−'}${money(amt(b.rule))}</span></div>`).join('');
  const balance = store.accounts.length ? totalAccountBalance() : null;
  const after = balance !== null && out > 0 ? `<p class="caption">Accounts after these bills: ${money(balance - out)}</p>` : '';
  return `<section class="card"><div class="card-head"><h2>Next 14 days</h2><span class="meta num">${out > 0 ? money(out) + ' due' : ''}</span></div>${rows}${after}</section>`;
}

function totalAccountBalance() {
  let total = 0;
  for (const a of store.accounts) {
    const bal = store.accountBalance(a.id);
    const v = a.currency === cur() ? bal : showAll() ? convert(bal, a.currency, cur()) : null;
    if (v !== null) total += v;
  }
  return total;
}

function goalsCard() {
  if (!store.goals.length) return '';
  const list = A.goalProgress(store.goals, store.transactions);
  const rows = list.map((g) => `<button class="goal" data-action="edit-goal" data-id="${g.id}"><div class="line"><span class="name">${esc(g.name)}</span><span class="amt num">${money(g.saved, g.currency)} <span class="muted">of ${money(g.target, g.currency)}</span></span></div>
    ${C.bar(g.progress, { fill: g.status === 'behind' ? 'silver' : 'gold', height: 8 })}<div class="sub"><span>${A.fmtPct(g.progress)}${g.deadline ? ' · by ' + esc(A.fmtDay(g.deadline)) + ' ' + g.deadline.slice(0, 4) : ''}</span><span class="${g.status === 'behind' ? 'warn' : g.status === 'done' ? 'pos' : ''}">${esc(g.detail)}</span></div></button>`).join('');
  return `<section class="card"><div class="card-head"><h2>Savings goals</h2><button class="link-btn" style="width:auto" data-action="add-goal">Add</button></div>${rows}</section>`;
}

// Bar heights for a small daily chart. One very large day (rent, a salary) would flatten every other day, so when the
// biggest day is far above the rest, the scale follows the second biggest and that one bar is drawn cut (with a notch).
function barScale(values) {
  const sorted = values.filter((v) => v > 0).sort((a, b) => b - a);
  const top = sorted[0] || 0, second = sorted[1] || 0;
  const ref = second > 0 && top > 2.5 * second ? second * 1.3 : top;
  return (v) => (ref > 0 ? { h: Math.max(v > 0 ? 8 : 0, Math.min(100, Math.round((v / ref) * 100))), cut: v > ref } : { h: 0, cut: false });
}

// ---------- Home: a wallet of cards, then the month
// The first card is the month: what is left of its income, or what was spent when there was no income. Each account
// follows as a card of its own colour, and the last one adds an account. The row scrolls sideways and rests on one card
// at a time (scroll snap); the dots follow the scroll position.
const CARD_TONES = ['emerald', 'ocean', 'sunset', 'rose', 'slate'];
function walletHTML(s, rate) {
  const balanceMode = s.count > 0 && s.income > 0;
  const value = balanceMode ? s.balance : s.expense;
  const figure = value < 0 ? `−${moneyHTML(-value)}` : moneyHTML(value);
  const foot = balanceMode ? `${A.fmtPct(rate)} of income kept` : s.count === 0 ? 'Nothing recorded yet' : 'No income recorded';
  const cards = [`<div class="wcard tone-sig" role="group" aria-roledescription="card" aria-label="${esc(A.keyTitle(ui.month))}">
      <div class="wc-top"><span>${esc(A.keyTitle(ui.month))}</span><span class="wc-mark" aria-hidden="true">${icon('sparkles')}</span></div>
      <div class="wc-label">${balanceMode ? 'Left over this month' : 'Spent this month'}</div>
      <div class="wc-amt num" data-roll="${value.toFixed(2)}"><span class="sr">${esc(value < 0 ? '−' + money(-value) : money(value))}</span><span class="roll" aria-hidden="true">${figure}</span></div>
      <div class="wc-foot"><span>${esc(foot)}</span><span>${esc(cur())}</span></div></div>`];
  store.accounts.forEach((acc, i) => {
    const bal = store.accountBalance(acc.id);
    cards.push(`<button class="wcard tone-${CARD_TONES[i % CARD_TONES.length]}" data-action="edit-account" data-id="${acc.id}" aria-label="${esc(acc.name)}, balance ${esc((bal < 0 ? '−' : '') + money(Math.abs(bal), acc.currency))}">
      <div class="wc-top"><span>${esc(acc.name)}</span><span class="wc-mark" aria-hidden="true">${icon('card')}</span></div>
      <div class="wc-label">Balance</div><div class="wc-amt num">${bal < 0 ? '−' : ''}${moneyHTML(Math.abs(bal), acc.currency)}</div>
      <div class="wc-foot"><span>Account</span><span>${esc(acc.currency)}</span></div></button>`);
  });
  cards.push(`<button class="wcard add" data-action="add-account">${icon('plus')}<span>${store.accounts.length ? 'Add account' : 'Add your accounts'}</span></button>`);
  const dots = `<div class="wdots" aria-hidden="true">${cards.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>`;
  return `<section class="wallet" aria-label="Your cards"><div class="wcards" data-keep-scroll="wallet">${cards.join('')}</div>${dots}</section>`;
}

// The four ways to add, always in reach under the cards (the + button does the same, and holding it shows them too).
function quickActions() {
  const acts = [['add', 'plus', 'Expense', 'primary'], ['add-income', 'arrowIn', 'Income'],
    store.accounts.length >= 2 ? ['add-transfer', 'swap', 'Move'] : ['add-owed', 'people', 'Owes me'], ['import-open', 'import', 'Statement']];
  return `<div class="qacts" role="group" aria-label="Add">${acts.map(([act, ic, label, cls = '']) => `<button class="qact ${cls}" data-action="${act}"><span class="qa-ic">${icon(ic)}</span><span class="qa-l">${label}</span></button>`).join('')}</div>`;
}

// Money in and money out as two boxes, each with its days as small bars, and the month's budgets underneath.
function monthDuoHTML(items, s, budgets) {
  const ks = A.keyStr(ui.month), n = A.dailyTotals(items, ui.month).length;
  const inn = new Array(n).fill(0), out = new Array(n).fill(0);
  for (const t of items) if (t.date.startsWith(ks)) (t.type === 'Income' ? inn : out)[+t.date.slice(8, 10) - 1] += t.amount;
  const upTo = A.keyEq(ui.month, A.currentKey()) ? new Date().getDate() : n;
  const spark = (arr) => {
    const a = arr.slice(0, upTo), scale = barScale(a);
    return `<span class="spark" aria-hidden="true">${a.some((v) => v > 0) ? a.map((v, i) => { const b = scale(v); return `<i class="${i === a.length - 1 ? 'now' : ''} ${b.cut ? 'cut' : ''}" style="height:${Math.max(8, b.h)}%"></i>`; }).join('') : ''}</span>`;
  };
  const box = (kind, label, value, ic, act, arr) => `<button class="box ${kind}" data-action="${act}"><span class="bx-top"><span class="bx-ic">${icon(ic)}</span>${label}</span>
    <span class="bx-val num" data-roll="${value.toFixed(2)}"><span class="sr">${esc(money(value))}</span><span class="roll" aria-hidden="true">${moneyHTML(value)}</span></span>${spark(arr)}</button>`;
  let budget;
  if (budgets.length) {
    const spent = budgets.reduce((x, b) => x + b.spent, 0), limit = budgets.reduce((x, b) => x + b.limit, 0);
    const ratio = limit > 0 ? spent / limit : 0, left = limit - spent;
    const state = ratio >= 1 ? 'over' : ratio >= 0.8 ? 'near' : 'ok';
    budget = `<button class="box wide budget ${state}" data-action="go" data-tab="categories"><span class="bx-top"><span class="bx-ic">${icon('gauge')}</span>Budgets<span class="bx-meta num">${A.fmtPct(ratio)} used</span></span>
      <span class="bx-val num">${moneyHTML(Math.abs(left))} <small>${left >= 0 ? 'left' : 'over'} of ${money(limit)}</small></span>${C.bar(ratio, { fill: state === 'over' ? 'warn' : state === 'near' ? 'near' : 'gold', height: 6 })}</button>`;
  } else {
    budget = `<button class="box wide budget none" data-action="go" data-tab="categories"><span class="bx-top"><span class="bx-ic">${icon('gauge')}</span>Budgets</span><span class="bx-none">Set a monthly budget ${icon('chevR', 'ic-sm')}</span></button>`;
  }
  return `<section class="block month-block" aria-label="Money in and out"><div class="sec-head"><h2>${esc(A.keyTitle(ui.month))}</h2><span class="meta num">${s.count} ${s.count === 1 ? 'transaction' : 'transactions'}</span></div>
    <div class="duo">${box('in', 'Money in', s.income, 'arrowIn', 'show-income-all', inn)}${box('out', 'Money out', s.expense, 'arrowOut', 'show-category-all', out)}${budget}</div></section>`;
}

// The month's latest five, newest first.
function recentHTML(items) {
  const ks = A.keyStr(ui.month);
  const list = items.filter((t) => t.date.startsWith(ks)).sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')) || b.createdAt - a.createdAt).slice(0, 5);
  if (!list.length) return '';
  return `<section class="block recent-block"><div class="sec-head"><h2>${A.keyEq(ui.month, A.currentKey()) ? 'Recent' : 'Latest in ' + esc(A.keyTitle(ui.month))}</h2><button class="sec-link" data-action="go" data-tab="transactions">See all</button></div><div class="rows plain">${list.map(txRow).join('')}</div></section>`;
}

// Spending through the month as a running total, next to last month and the month's budget.
function monthTrendCard(items, key, budgets) {
  const now = A.dailyTotals(items, key), before = A.dailyTotals(items, A.prevKey(key));
  const run = (days) => { let t = 0; return days.map((d) => (t += d.total)); };
  const today = A.currentKey();
  const upTo = A.keyEq(key, today) ? new Date().getDate() : now.length;
  const thisMonth = run(now).slice(0, upTo), lastMonth = run(before);
  if (!thisMonth.length || (thisMonth[thisMonth.length - 1] === 0 && lastMonth[lastMonth.length - 1] === 0)) return '';
  const budget = budgets.reduce((a, b) => a + b.limit, 0);
  const spent = thisMonth[thisMonth.length - 1], prevAtDay = lastMonth[Math.min(upTo, lastMonth.length) - 1] || 0;
  const diff = spent - prevAtDay;
  const meta = prevAtDay > 0 ? `<span class="meta num ${diff > 0 ? 'warn' : 'pos'}">${diff > 0 ? '+' : '−'}${money(Math.abs(diff))} vs ${esc(A.keyShort(A.prevKey(key)))}</span>` : '';
  const chart = C.trendLine([{ points: thisMonth, label: A.MONTHS_SHORT[key.month - 1] }, { points: lastMonth, label: A.MONTHS_SHORT[A.prevKey(key).month - 1] }],
    { days: now.length, budget, formatY: C.compact, label: `Spent so far in ${A.keyTitle(key)}: ${money(spent)}` });
  return `<section class="card"><div class="card-head"><h2>Month so far</h2>${meta}</div>${chart}<p class="caption">Running total of what you spent each day, with last month dashed${budget > 0 ? ' and your budgets as the line' : ''}.</p></section>`;
}

function owedTeaser() {
  const groups = groupPeople(store.owed);
  if (!groups.length) return '';
  const total = Object.entries(totalsByCurrency(store.owed)).map(([c, v]) => money(v, c)).join(' + ');
  const first = (g) => g.name.split(' ')[0];
  const who = groups.length === 1 ? first(groups[0]) : groups.length === 2 ? `${first(groups[0])} and ${first(groups[1])}` : `${first(groups[0])}, ${first(groups[1])} and ${groups.length - 2} more`;
  return `<button class="card teaser" data-action="go" data-tab="owed"><span class="ic-wrap">${icon('people')}</span><div class="grow"><p>${esc(who)} ${groups.length === 1 ? 'owes' : 'owe'} you ${esc(total)}</p><div class="more">Who owes me</div></div><span class="chev">${icon('chevR')}</span></button>`;
}

function renderDashboard() {
  pickInitialMonth();
  const items = ledger();
  const ins = insightsFor(items, ui.month);
  const s = ins.summary;
  const quick = A.quickAddItems(items);
  const other = store.transactions.length - items.length;

  const teaser = s.count ? `<button class="card teaser" data-action="go" data-tab="insights"><span class="ic-wrap">${icon('sparkles')}</span><div class="grow"><p>${esc(ins.sentences[0])}</p><div class="more">Read the full summary</div></div><span class="chev">${icon('chevR')}</span></button>` : '';
  const quickHTML = quick.length ? `<div class="quick"><div class="strip-label">Quick add</div><div class="strip">${quick.map((q) => `<button class="chip ${q.type === 'Income' ? 'income' : ''}" style="${catStyle(q.category)}" data-action="quick-add" data-id="${q.id}">${icon(catIcon(q.category))}<span><div class="t">${esc(q.desc || q.category)}</div><div class="a num">${money(q.origAmount ?? q.amount, q.origCurrency ?? q.currency)}</div></span></button>`).join('')}</div></div>` : '';
  const budgets = ins.budgets.length ? budgetCard(ins.budgets) : '';

  let body = '';
  if (store.transactions.length === 0) {
    body = `<section class="card"><div class="empty">${icon('tray')}<h3>Start with your bank statement</h3>
      <p>Choose the Excel, CSV or PDF statement from your bank. I sort it into categories and check it against your balance, so nothing is missed or counted twice.</p>
      <button class="btn primary block" data-action="import-open">Add a bank statement</button><button class="btn secondary block" data-action="add">Add one by hand</button></div></section>`;
  } else if (s.count === 0) {
    body = `<section class="card"><div class="empty">${icon('tray')}<h3>${items.length ? `Nothing recorded in ${esc(A.keyTitle(ui.month))}` : `No ${esc(cur())} transactions yet`}</h3>
      <p>${items.length ? 'Choose another month with the arrows above, or add something.' : 'Add a transaction, or import a statement in this currency.'}</p>
      <button class="btn primary" data-action="add">Add transaction</button></div></section>`;
  } else {
    body = (s.expenseByCategory.length ? breakdownCard('Where it went', s.expenseByCategory) : '')
      + (s.incomeByCategory.length ? breakdownCard('Money in', s.incomeByCategory, { limit: 4, showAllAction: 'show-income-all' }) : '');
  }
  const otherNote = showAll()
    ? `<p class="footer-note">All currencies converted into ${esc(cur())} at the latest rates (${esc(store.settings.rates.date)}).${other ? ` ${other} transactions could not be converted.` : ''}</p>`
    : other ? `<p class="footer-note">Showing ${esc(cur())} only. ${other} more transactions are kept in other currencies; switch with the ${esc(cur())} button at the top.</p>` : '';

  // Two columns on a wide screen (the month on the left, everyday tools on the right); on a phone the two
  // columns dissolve into one list, and each block's order number puts it back in the familiar sequence.
  const slot = (n, html) => (html ? `<div class="slot" style="order:${n}">${html}</div>` : '');
  const main = slot(7, body) + slot(8, s.count ? monthTrendCard(items, ui.month, ins.budgets) : '');
  const side = slot(1, entryHTML()) + slot(2, alertsCard(ins.alerts)) + slot(3, teaser) + slot(4, owedTeaser()) + slot(6, quickHTML)
    + slot(9, budgets) + slot(10, billsCard()) + slot(11, goalsCard());
  // accounts are cards in the wallet now, so the old Accounts card is gone from Home
  const top = walletHTML(s, ins.savingsRate) + quickActions() + (store.transactions.length ? monthDuoHTML(items, s, ins.budgets) + recentHTML(items) : '');
  return mast('Home', { actions: importBtn() + currencyBtn(), nav: monthNav(ui.month, 'dash'), swipe: true })
    + `<div class="screen"><div class="home-top ${ui.slide}">${top}</div><div class="stack dash ${ui.slide}"><div class="dash-main">${main}</div><div class="dash-side">${side}</div>${slot(14, otherNote)}</div></div>`;
}

// ---------- Insights
function renderInsights() {
  pickInitialMonth();
  const items = ledger();
  const key = ui.insightsMonth;
  const ins = insightsFor(items, key);
  const s = ins.summary;
  const rate = ins.savingsRate;
  const summaryCard = `<section class="card gold-edge"><div class="card-head" style="align-items:flex-start"><div><div class="muted" style="font-size:14px">${esc(A.keyTitle(key))}</div><h2 style="font-size:22px">In brief</h2></div>
      ${C.ring(rate, { text: s.income > 0 ? A.fmtPct(rate) : '–' })}</div>
    <ul class="sentences">${ins.sentences.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>`;

  let detail = '', habits = '';
  // Where the money went: categories ranked by amount, each with a bar in the accent colour
  if (s.expense > 0) detail += breakdownCard('Where it went', s.expenseByCategory);
  if (s.count > 0) {
    const busiest = ins.weekdays.reduce((a, b) => (b.average > a.average ? b : a), ins.weekdays[0]);
    habits += `<section class="card"><div class="card-head"><h2>Spending calendar</h2><span class="meta num">Avg ${money(ins.perDay)}/day</span></div>${C.heatmap(ins.daily, key)}<p class="caption">Darker means more spent. Tap a day to see its transactions.</p></section>`;
    habits += `<section class="card"><div class="card-head"><h2>By weekday</h2><span class="meta">${busiest.average > 0 ? esc(A.WEEKDAYS[busiest.weekday]) + 's cost most' : ''}</span></div>${C.weekdayBars(ins.weekdays, { formatY: C.compact })}<p class="caption">Average spent on each weekday this month.</p></section>`;
    if (ins.movers.length) {
      detail += `<section class="card"><div class="card-head"><h2>Biggest changes</h2><span class="meta">vs ${esc(A.keyShort(A.prevKey(key)))}</span></div>` + ins.movers.map((m) => `<button class="mover" data-action="show-category" data-category="${esc(m.name)}"><span class="ic-wrap ${m.change > 0 ? 'up' : 'down'}">${icon(m.change > 0 ? 'up' : 'down')}</span><div class="txt"><div class="n">${esc(m.name)}</div><div class="s num">${money(m.before)} → ${money(m.now)}</div></div><span class="chg num ${m.change > 0 ? 'warn' : 'pos'}">${signed(m.change)}</span>${icon('chevR')}</button>`).join('') + '</section>';
    }
  }
  const positive = ins.balanceTrend.filter((p) => p.balance > 0).length;
  const trendCard = `<section class="card"><div class="card-head"><h2>Left over, by month</h2><span class="meta ${ins.streak >= 2 ? 'pos' : ''}">${ins.streak >= 2 ? icon('flame', 'ic-sm') + ' ' + ins.streak + ' month streak' : positive + ' of 6 positive'}</span></div>${C.balanceBars(ins.balanceTrend, { format: C.compact })}</section>`;

  const subs = A.subscriptions(items, store.rules);
  const subsCard = subs.length ? `<section class="card"><div class="card-head"><h2>Repeating payments</h2><span class="meta num">${money(subs.reduce((a, x) => a + x.monthly, 0))}/month</span></div>
    ${subs.slice(0, 8).map((x) => `<div class="line-item">${catBadge(x.category)}<div class="txt"><div class="t">${esc(x.desc)}</div><div class="s">${money(x.amount, x.currency)} · ${x.frequency.toLowerCase()} · seen ${x.count}× · last ${esc(A.fmtDay(x.lastDate))}</div></div>
      ${x.hasRule ? `<span class="pill-btn muted">${icon('check')}</span>` : x.frequency === 'Yearly' ? '' : `<button class="pill-btn gold" data-action="make-rule" data-desc="${esc(x.desc)}" data-category="${esc(x.category)}" data-amount="${x.amount}" data-currency="${x.currency}" data-frequency="${x.frequency}" data-last="${x.lastDate}">Automate</button>`}</div>`).join('')}
    <p class="caption">Found by looking for the same amount coming back at a steady rhythm. Automate adds it as a recurring rule so it is recorded for you.</p></section>` : '';

  const years = A.yearsWithData(items);
  const yearCard = years.length ? `<section class="card"><div class="card-head"><h2>Year in review</h2></div><div class="year-row">${years.slice(0, 4).map((y) => `<button class="btn secondary" data-action="open-year" data-year="${y}">${y}</button>`).join('')}</div></section>` : '';

  const reportCard = `<section class="card"><div class="card-head"><h2>Monthly report</h2><button class="link-btn" style="width:auto" data-action="go" data-tab="automation">Reminders</button></div>
    <div class="row" style="padding:0;border:0"><span class="ic-wrap income">${icon('doc')}</span><div class="txt"><div class="t">${esc(A.keyTitle(key))} report</div><div class="s">${s.count ? 'Totals, summary, categories, budgets, trend, largest expenses' : 'No data for this month'}</div></div></div>
    <button class="btn secondary block mt" data-action="open-report" data-key="${A.keyStr(key)}" ${s.count ? '' : 'disabled'}>${icon('doc')} View report (PDF / print)</button>
    <p class="caption">${reportScheduleText()}</p></section>`;

  // the month in figures and the last six months (these used to sit on Home)
  const tiles = ins.tiles.length ? `<section class="card"><div class="card-head"><h2>The month in figures</h2></div><div class="tiles">${ins.tiles.map(tileHTML).join('')}</div></section>` : '';
  const tr = A.trend(items, key);
  const net = tr.reduce((a, p) => a + p.balance, 0);
  const sixMonths = items.length ? `<section class="card"><div class="card-head"><h2>Last 6 months</h2><span class="meta num ${net >= 0 ? 'pos' : 'warn'}">Net ${signed(net)}</span></div>${C.columns(tr, { formatY: C.compact })}<div class="legend-inline"><span class="li">Money in</span><span class="le">Spent</span></div></section>` : '';
  const empty = s.count ? '' : `<section class="card"><div class="empty">${icon('pie')}<h3>Nothing to look at in ${esc(A.keyTitle(key))}</h3><p>Pick another month with the arrows, or add a few transactions and come back.</p><button class="btn primary" data-action="add">Add transaction</button></div></section>`;

  // Three pages side by side: swipe between them, or tap their names (N4, nav.js bindSwipeTabs)
  const pages = [
    ['Overview', summaryCard + tiles + trendCard],
    ['Spending', (detail + habits) || empty],
    ['Trends', sixMonths + subsCard + yearCard + reportCard],
  ];
  const tabs = pages.map(([name], i) => `<button type="button" role="tab" id="stab-${i}" aria-controls="spage-${i}" aria-selected="${i === ui.insightsPage}" tabindex="${i === ui.insightsPage ? 0 : -1}">${name}</button>`).join('');
  const panels = pages.map(([, html], i) => `<section class="page" role="tabpanel" tabindex="0" id="spage-${i}" aria-labelledby="stab-${i}" data-keep-scroll="p${i}"><div class="screen"><div class="stack ins ${ui.slide}">${html}</div></div></section>`).join('');
  return mast('Insights', { actions: currencyBtn(), large: false })
    + `<div class="ins-head">${monthNav(key, 'ins')}<div class="stabs" role="tablist" aria-label="Insights pages"><span class="stabs-ind" aria-hidden="true"></span>${tabs}</div></div><div class="pager">${panels}</div>`;
}

function reportScheduleText() {
  const st = store.settings;
  if (!st.reportsEnabled) return 'Monthly report reminders are off. Turn them on in Settings to be reminded on a day you choose.';
  const d = new Date();
  const k = A.currentKey();
  const due = d.getDate() >= st.reportDay;
  const covers = due ? A.keyTitle(k) : A.keyTitle(A.prevKey(k));
  const next = due ? `${A.MONTHS_SHORT[k.month % 12]} ${st.reportDay}` : `${A.MONTHS_SHORT[k.month - 1]} ${st.reportDay}`;
  return `Next reminder: ${next}, for the ${covers} report. It appears when you open the app.`;
}

// ---------- Activity (all transactions)
function renderTransactions() {
  const items = ledger();
  const f = ui.tx;
  const q = f.search.trim().toLowerCase();
  const tagQ = q.startsWith('#') ? q.slice(1) : null;
  const visible = items.filter((t) => {
    if (f.type === 'Income' && t.type !== 'Income') return false;
    if (f.type === 'Expense' && t.type !== 'Expense') return false;
    if (f.category && t.category !== f.category) return false;
    if (f.day && t.date !== f.day) return false;
    if (!q) return true;
    const tags = (t.tags || []).map((x) => x.toLowerCase());
    if (tagQ !== null) return tags.some((x) => x.includes(tagQ));
    return (t.desc || '').toLowerCase().includes(q) || (t.raw || '').toLowerCase().includes(q) || t.category.toLowerCase().includes(q) || tags.some((x) => x.includes(q)) || t.amount.toFixed(2).startsWith(q.replace(',', '.'));
  });
  const groups = new Map();
  for (const t of visible) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
  // transfers between accounts show in the list too (not counted in totals)
  if (f.type === 'All' && !f.category && !q) {
    for (const tr of store.transfers) {
      if (tr.currency !== cur() && !showAll()) continue;
      if (f.day && tr.date !== f.day) continue;
      if (!groups.has(tr.date)) groups.set(tr.date, []);
      groups.get(tr.date).push({ ...tr, transfer: true });
    }
  }
  const days = [...groups.keys()].sort().reverse();
  const totals = visible.reduce((a, t) => { if (t.type === 'Income') a.i += t.amount; else a.e += t.amount; return a; }, { i: 0, e: 0 });
  const names = [...new Set(items.map((t) => t.category))].sort();
  ui.txCategories = names; // the filter menu lists the categories that appear in this currency

  // the highlight slides to the chosen option instead of jumping (see slideSegs)
  const segI = ['All', 'Income', 'Expense'].indexOf(f.type);
  const seg = `<div class="seg" data-seg="txtype" data-i="${segI}" style="--i:${segI};--n:3"><span class="seg-ind" aria-hidden="true"></span>${['All', 'Income', 'Expense'].map((v) => `<button class="${f.type === v ? 'on' : ''}" aria-pressed="${f.type === v}" data-action="tx-type" data-value="${v}">${v === 'Income' ? 'Money in' : v === 'Expense' ? 'Money out' : 'All'}</button>`).join('')}</div>`;
  const tools = `<div class="toolbar-row"><label class="search">${icon('search')}<input type="search" placeholder="Search name, category, #tag…" aria-label="Search by name, category, #tag or amount" value="${esc(f.search)}" data-action="tx-search" autocomplete="off"></label>
    <button class="filter-btn ${f.category ? 'on' : ''}" data-action="tx-filter-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Filter by category${f.category ? ': ' + esc(f.category) : ''}">${icon('filter')}</button></div>`;
  // active filters as chips in the category's own colour; tapping one clears it
  const filters = (f.category ? `<button class="fchip" style="${catStyle(f.category)}" data-action="tx-clear-category" aria-label="Clear the ${esc(f.category)} filter">${icon(catIcon(f.category))}<span>${esc(f.category)}</span>${icon('x', 'ic-sm')}</button>` : '')
    + (f.day ? `<button class="fchip day" data-action="tx-clear-day" aria-label="Clear the date filter">${icon('calendar')}<span>${esc(A.fmtDay(f.day))}</span>${icon('x', 'ic-sm')}</button>` : '');
  const summary = `<p class="footer-note">${visible.length} ${visible.length === 1 ? 'transaction' : 'transactions'} · In ${money(totals.i)} · Out ${money(totals.e)}</p>`;

  let list = '';
  if (!days.length) {
    list = `<section class="card"><div class="empty">${icon(items.length ? 'search' : 'tray')}<h3>${items.length ? 'No matches' : 'No transactions yet'}</h3><p>${items.length ? 'Try a different search or filter.' : `Tap + to add your first ${esc(cur())} transaction, or add a bank statement.`}</p>${items.length ? '' : '<button class="btn primary" data-action="import-open">Add a bank statement</button>'}</div></section>`;
  } else {
    list = days.map((d) => {
      const rows = groups.get(d).sort((a, b) => ((b.time || '') === (a.time || '') ? b.createdAt - a.createdAt : (b.time || '') < (a.time || '') ? -1 : 1));
      const net = rows.filter((t) => !t.transfer).reduce((a, t) => a + (t.type === 'Income' ? t.amount : -t.amount), 0);
      return `<div class="day"><div class="section-title"><span>${esc(A.fmtDayFull(d))}</span><span class="num">${signed(net)}</span></div><div class="rows">${rows.map((t) => (t.transfer ? transferRow(t) : txRow(t))).join('')}</div></div>`;
    }).join('');
  }
  return mast('Activity', { actions: importBtn() + currencyBtn() }) + `<div class="screen">${seg}${dayBars(items)}${tools}${filters ? `<div class="fchips">${filters}</div>` : ''}${summary}<div class="list">${list}</div></div>`;
}

// What was spent each day of the month on Home's month; tapping a day shows only that day (tap it again to see all).
function dayBars(items) {
  const key = ui.month, days = A.dailyTotals(items, key), total = days.reduce((x, d) => x + d.total, 0);
  if (!total) return '';
  const scale = barScale(days.map((d) => d.total)), ks = A.keyStr(key);
  const bars = days.map((d) => {
    const iso = `${ks}-${String(d.day).padStart(2, '0')}`, on = ui.tx.day === iso, b = scale(d.total);
    return d.total > 0 ? `<button class="dbar ${on ? 'on' : ''} ${b.cut ? 'cut' : ''}" data-action="tx-day" data-day="${iso}" style="--h:${b.h}%" aria-pressed="${on}" aria-label="${esc(A.fmtDay(iso))}: ${esc(money(d.total))}"></button>` : '<span class="dbar zero" aria-hidden="true"></span>';
  }).join('');
  return `<section class="card daybars-card"><div class="card-head"><h2>Spent in ${esc(A.keyTitle(key))}</h2><span class="meta strong num">${money(total)}</span></div>
    <div class="daybars" role="group" aria-label="Spending per day; choose a day to see only that day">${bars}</div><div class="daybars-axis" aria-hidden="true"><span>1</span><span>${Math.ceil(days.length / 2)}</span><span>${days.length}</span></div></section>`;
}

// "UPI-SWIGGY-…" and similar statement prefixes are skipped, so the initial is the merchant's.
const PREFIX = /^(?:upi|neft|imps|rtgs|pos|atm|ach|nach|ecs|bil|mb|ib|inb|by|to|from)\b[\s\-/:.]*/i;
function initialOf(desc) {
  let d = String(desc || '').trim();
  for (let i = 0; i < 3 && PREFIX.test(d); i++) d = d.replace(PREFIX, '');
  const m = d.match(/[\p{L}\p{N}]/u);
  return m ? m[0].toUpperCase() : '';
}
function avatarHTML(t) {
  const ini = initialOf(t.desc);
  return ini ? `<span class="av" style="${catStyle(t.category)}" aria-hidden="true">${esc(ini)}</span>` : catBadge(t.category);
}
function txRow(t) {
  const income = t.type === 'Income';
  const bits = [t.category];
  if (t.time) bits.push(t.time);
  if (t.group) bits.push('split');
  if (t.origCurrency) bits.push(money(t.origAmount, t.origCurrency));
  const tags = (t.tags || []).map((x) => `<span class="tagchip">#${esc(x)}</span>`).join('');
  return `<button class="row tx" data-action="edit" data-id="${t.id}">${avatarHTML(t)}
    <div class="txt"><div class="t">${esc(t.desc || t.category)}${t.receipt ? ` <span class="muted" title="Has a receipt photo">${icon('camera', 'ic-sm')}</span>` : ''}</div><div class="s">${esc(bits.join(' · '))}${tags ? ' ' + tags : ''}</div></div>
    <span class="amt num ${income ? 'income' : 'expense'}">${income ? '+' : '−'}${money(t.amount, t.currency)}</span></button>`;
}
function transferRow(t) {
  const name = (id) => (store.accounts.find((a) => a.id === id) || { name: '?' }).name;
  return `<button class="row tx" data-action="view-transfer" data-id="${t.id}"><span class="ic-wrap neutral">${icon('swap')}</span>
    <div class="txt"><div class="t">${esc(name(t.from))} → ${esc(name(t.to))}</div><div class="s">Transfer${t.note ? ' · ' + esc(t.note) : ''}</div></div>
    <span class="amt num muted">${money(t.amount, t.currency)}</span></button>`;
}

// ---------- Categories (opened from More)
function renderCategories() {
  const counts = new Map();
  for (const t of store.transactions) { const k = t.type + '|' + t.category; counts.set(k, (counts.get(k) || 0) + 1); }
  const section = (type) => {
    const rows = store.categories.filter((c) => c.type === type).map((c) => {
      const n = counts.get(type + '|' + c.name) || 0;
      return `<button class="row" data-action="edit-category" data-id="${c.id}">${catBadge(c.name)}
        <div class="txt"><div class="t">${esc(c.name)}</div>${c.budget > 0 ? `<div class="s">Budget ${money(c.budget, c.budgetCurrency)} / month</div>` : ''}</div>
        ${n ? `<span class="count">${n}</span>` : ''}${icon('chevR', 'chev')}</button>`;
    }).join('');
    return `<div><div class="section-title"><span>${type === 'Income' ? 'Money in' : 'Money out'}</span></div><div class="rows">${rows || '<div class="row muted">No categories</div>'}</div></div>`;
  };
  return { title: 'Categories and budgets', actions: `<button class="pill-btn icon-only" data-action="add-category" aria-label="Add category">${icon('plus')}</button>`,
    body: `<div class="screen"><div class="list">${section('Expense')}${section('Income')}</div><p class="footer-note">The number is how many transactions use the category. Tap one to rename it, set a monthly budget, or delete it.</p></div>` };
}

// ---------- Who owes me
function dayText(iso) { return A.fmtDay(iso) + (iso.slice(0, 4) !== todayISO().slice(0, 4) ? ' ' + iso.slice(0, 4) : ''); }

function renderOwed() {
  const groups = groupPeople(store.owed);
  const totals = totalsByCurrency(store.owed);
  const ignore = store.settings.owedIgnore || [];
  const sugg = suggestRepayments(store.owed, store.transactions).filter((x) => !ignore.includes(x.tx.id)).slice(0, 3);
  const entries = Object.entries(totals);
  // the same money format as everywhere else (decimals set smaller); several currencies are joined with +
  const parts = entries.length ? entries : [[store.settings.currency, 0]];
  const figure = parts.map(([c, v]) => money(v, c)).join(' + ');
  const hero = `<section class="hero"><div class="hero-card"><div class="hero-label">Still owed to you</div><div class="hero-figure num ${figure.length > 12 ? 'long' : ''}">${parts.map(([c, v]) => moneyHTML(v, c)).join(' + ')}</div>
    <div class="hero-sub"><span>${groups.length ? `${groups.length} ${groups.length === 1 ? 'person' : 'people'}` : 'Nobody owes you anything'}</span></div></div></section>`;

  const suggHTML = sugg.map((x) => `<div class="card owe-sugg"><span class="ic-wrap">${icon('sparkles')}</span><div class="grow"><p>${esc(x.name)} sent you ${money(x.tx.amount, x.tx.currency)} on ${esc(dayText(x.tx.date))}. Is this paying you back?</p>
      <div class="owe-sugg-actions"><button class="btn primary sm" data-action="owed-accept" data-tx="${x.tx.id}" data-key="${esc(x.key)}">Yes, mark as paid</button><button class="btn secondary sm" data-action="owed-ignore" data-tx="${x.tx.id}">No</button></div></div></div>`).join('');

  const people = groups.map((g) => {
    const rows = g.open.map((d) => {
      const paid = paidOf(d);
      return `<button class="row" data-action="edit-owed" data-id="${d.id}"><div class="txt"><div class="t">${esc(d.note || 'Money you paid for them')}</div><div class="s">${esc(dayText(d.date))}${paid > 0 ? ` · ${money(d.amount, d.currency)} in all, ${money(paid, d.currency)} paid` : ''}</div></div><span class="value num">${money(leftOf(d), d.currency)}</span></button>`;
    }).join('');
    const sum = Object.entries(g.totals).map(([c, v]) => money(v, c)).join(' + ');
    return `<section class="card owe-card"><div class="card-head"><h2>${esc(g.name)}</h2><span class="meta num strong">${esc(sum)}</span></div><div class="rows flush">${rows}</div>
      <div class="owe-actions"><button class="btn primary" data-action="repay-open" data-key="${esc(g.key)}">Paid back</button><button class="btn secondary" data-action="remind" data-key="${esc(g.key)}">Remind</button></div></section>`;
  }).join('');

  const settled = store.owed.filter((d) => leftOf(d) <= 0.004).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
  const settledHTML = settled.length ? `<div><div class="section-title"><span>Paid back</span></div><div class="rows">${settled.map((d) => `<button class="row" data-action="edit-owed" data-id="${d.id}"><span class="ic-wrap income">${icon('check')}</span><div class="txt"><div class="t">${esc(d.person)}${d.note ? ' · ' + esc(d.note) : ''}</div><div class="s">${esc(dayText(d.date))}</div></div><span class="value num">${money(d.amount, d.currency)}</span></button>`).join('')}</div></div>` : '';

  const empty = !groups.length ? `<section class="card"><div class="empty">${icon('people')}<h3>Nobody owes you anything</h3>
    <p>On Home, type “lent Ravi 500” or “split dinner 1200 with Ravi and Meena”. Or add one here.</p><button class="btn primary" data-action="add-owed">Add what someone owes</button></div></section>` : '';

  return { title: 'Who owes me', actions: `<button class="pill-btn icon-only" data-action="add-owed" aria-label="Add what someone owes">${icon('plus')}</button>`,
    body: `<div class="screen">${hero}<div class="stack">${suggHTML}${people}${empty}${settledHTML}</div>${groups.length ? `<p class="footer-note">Tap a line to change it. “Paid back” also adds the money to Money in, so what you spent and what came back cancel out.</p>` : ''}</div>` };
}


const knownPeople = () => groupPeople(store.owed).map((g) => g.name).concat([...new Set(store.owed.filter((d) => leftOf(d) <= 0.004).map((d) => d.person))].filter((n) => !groupPeople(store.owed).some((g) => g.key === personKey(n)))).slice(0, 8);

function personChips(current) {
  const names = knownPeople().filter((n) => personKey(n) !== personKey(current));
  return names.length ? `<div class="suggest">${names.map((n) => `<button data-action="f-person" data-value="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '';
}

function owedForm(d = null) {
  const v = { person: d?.person || '', amount: d ? String(d.amount) : '', currency: d?.currency || store.settings.currency, date: d?.date || todayISO(), note: d?.note || '' };
  sheetState = { kind: 'owed', id: d?.id || null, values: v };
  renderOwedForm();
}
const canSaveOwed = (v) => v.person.trim() && num(v.amount) > 0 && v.date;
function renderOwedForm() {
  const st = sheetState, v = st.values, editing = !!st.id;
  const d = editing ? store.owed.find((x) => x.id === st.id) : null;
  const paid = d ? paidOf(d) : 0;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>${editing ? 'Edit' : 'Someone owes me'}</h2><button class="save" data-action="sheet-save" ${canSaveOwed(v) ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="field"><label>Who</label><div class="control">${icon('people')}<input value="${esc(v.person)}" data-field="person" placeholder="Name" autocomplete="off" ${editing ? '' : 'autofocus'}></div>${personChips(v.person)}</div>
    <div class="field"><label>Amount</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount"><select data-field="currency" aria-label="Currency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div>
      ${paid > 0 ? `<div class="hint">${money(paid, v.currency)} of this has been paid back already.</div>` : ''}</div>
    <div class="field"><label>For (optional)</label><div class="control"><input value="${esc(v.note)}" data-field="note" placeholder="e.g. Dinner, Movie tickets" autocomplete="off"></div></div>
    <div class="field"><label>Date</label><div class="control">${icon('calendar')}<input type="date" value="${v.date}" data-field="date"></div>
      ${editing ? '' : '<div class="hint">This only adds to Who owes me. To record the spending too, add it as a transaction and choose “Someone owes me for this”.</div>'}</div>
    ${editing ? `<button class="btn danger block" data-action="f-delete-owed">Delete</button>` : ''}
  </div>`;
  paintSheet(html, st);
}
function saveOwed() {
  const st = sheetState, v = st.values;
  if (!canSaveOwed(v)) return;
  const data = { person: v.person.trim(), amount: Math.round(num(v.amount) * 100) / 100, currency: v.currency, date: v.date, note: v.note.trim() };
  if (st.id) store.updateOwed(st.id, data); else store.addOwed(data);
  closeSheet(); toast('Saved');
}

function repayForm(key) {
  const g = groupPeople(store.owed).find((x) => x.key === key);
  if (!g) return;
  const codes = Object.keys(g.totals);
  const currency = codes.includes(store.settings.currency) ? store.settings.currency : codes[0];
  sheetState = { kind: 'repay', id: null, values: { person: g.name, amount: String(g.totals[currency]), currency, date: todayISO(), record: true }, codes };
  renderRepayForm();
}
function repayHint(v) {
  const a = num(v.amount);
  const plan = repayPlan(store.owed, v.person, a > 0 ? a : 0, v.currency);
  if (!(a > 0)) return '';
  if (plan.leftover > 0.004) return `That is ${money(plan.leftover, v.currency)} more than ${v.person.split(' ')[0]} owes. Only ${money(plan.outstanding, v.currency)} is counted.`;
  const left = Math.round((plan.outstanding - a) * 100) / 100;
  return left > 0.004 ? `${money(left, v.currency)} will still be owed.` : 'This settles everything.';
}
function renderRepayForm() {
  const st = sheetState, v = st.values;
  const ok = num(v.amount) > 0;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>${esc(v.person)} paid back</h2><button class="save" data-action="sheet-save" ${ok ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="field"><label>How much</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount" autofocus>
      ${st.codes.length > 1 ? `<select data-field="currency" aria-label="Currency" style="flex:0 0 auto">${st.codes.map((c) => `<option value="${c}" ${c === v.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>` : `<span class="unit">${esc(v.currency)}</span>`}</div>
      <div class="hint" id="repay-hint">${esc(repayHint(v))}</div></div>
    <div class="field"><label>Date</label><div class="control">${icon('calendar')}<input type="date" value="${v.date}" data-field="date"></div></div>
    <label class="row setting plain">${icon('plus')}<span class="grow">Also add to Money in</span><input type="checkbox" data-action="f-record" ${v.record ? 'checked' : ''}></label>
    <div class="hint">Leave this on unless the payment is already in your list, for example from a bank statement.</div>
  </div>`;
  paintSheet(html, st);
}
function recordRepayment(person, amount, currency, date, { record = true, txId = null } = {}) {
  const plan = repayPlan(store.owed, person, amount, currency);
  const got = Math.round((amount - plan.leftover) * 100) / 100;
  if (!(got > 0)) return null;
  let id = txId;
  let created = null;
  if (!id && record) { created = store.addTransaction({ type: 'Income', category: store.paidBackCategory(), amount: got, currency, date, desc: `Paid back by ${person}` }); id = created.id; }
  const r = store.repay(person, got, { date, currency, txId: id });
  return { ...r, got, createdTx: created ? created.id : null };
}
function saveRepay() {
  const v = sheetState.values;
  const amount = num(v.amount);
  if (!(amount > 0)) return;
  const r = recordRepayment(v.person, amount, v.currency, v.date, { record: v.record });
  closeSheet();
  if (!r) { toast('Nothing to mark off'); return; }
  toast(`${v.person.split(' ')[0]} paid back ${money(r.got, v.currency)}`, { label: 'Undo', fn: () => { store.undoRepay(r.before); if (r.createdTx) store.deleteTransaction(r.createdTx); toast('Undone'); } });
}

async function remind(key) {
  const g = groupPeople(store.owed).find((x) => x.key === key);
  if (!g) return;
  const text = reminderText(g.name, g.open, (v, c) => money(v, c));
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Message copied. Paste it into WhatsApp or Messages.'); }
  catch { await notify(text, 'Copy this message'); }
}

// ---------- More (settings)
// ---------- More: a short hub; each group opens as its own screen (pushed on top, swipe right or Back to return)
function settingsPieces() {
  const st = store.settings;
  const curOpts = CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === st.currency ? 'selected' : ''}>${c.code}</option>`).join('');
  const homeOpts = `<option value="" ${!st.homeCurrency ? 'selected' : ''}>Off</option>` + CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === st.homeCurrency ? 'selected' : ''}>${c.code}</option>`).join('');
  const ratesNote = !st.homeCurrency ? 'Pick a home currency to see all your money in one currency. Rates download automatically when you are online.'
    : hasRates() ? `Rates from ${st.rates.date}. Choose "All currencies" from the currency button at the top of Home.` : 'Rates have not downloaded yet — open the app while online.';
  return { st, curOpts, homeOpts, ratesNote };
}
const hubRow = (tab, ic, label, value = '') => `<button class="row setting" data-action="go" data-tab="${tab}"><span class="row-ic">${icon(ic)}</span><span class="grow">${label}</span>${value ? `<span class="value num">${value}</span>` : ''}${icon('chevR', 'chev')}</button>`;

function renderSettings() {
  const { curOpts, homeOpts, ratesNote } = settingsPieces();
  const owedTotal = esc(Object.entries(totalsByCurrency(store.owed)).map(([c, v]) => money(v, c)).join(' + '));
  const activeRules = store.rules.filter((r) => r.active).length;
  return mast('More', { actions: currencyBtn() }) + `<div class="screen"><div class="list more">
    <div><div class="section-title"><span>Your money</span></div><div class="rows">
      ${hubRow('owed', 'people', 'Who owes me', owedTotal)}
      ${hubRow('categories', 'grid', 'Categories and budgets')}
      ${hubRow('accounts', 'card', 'Accounts', store.accounts.length ? String(store.accounts.length) : '')}
      ${hubRow('goals', 'flag', 'Savings goals', store.goals.length ? String(store.goals.length) : '')}
      ${hubRow('rules', 'refresh', 'Recurring transactions', activeRules ? `${activeRules} active` : '')}</div></div>

    <div><div class="section-title"><span>Statements and data</span></div><div class="rows">
      <button class="row setting" data-action="import-open"><span class="row-ic">${icon('import')}</span><span class="grow">Add a bank statement</span>${icon('chevR', 'chev')}</button>
      ${hubRow('statements', 'doc', 'Statement history', store.imports.length ? String(store.imports.length) : '')}
      ${hubRow('data', 'shield', 'Backup and export')}</div>
      <p class="footer-note">Excel, CSV and PDF statements work; rows already in your list are left out.</p></div>

    <div><div class="section-title"><span>Settings</span></div><div class="rows">
      <label class="row setting"><span class="row-ic">${icon('swap')}</span><span class="grow">Currency</span><select data-action="set-currency-default">${curOpts}</select></label>
      <label class="row setting"><span class="row-ic">${icon('globe')}</span><span class="grow">Home currency</span><select data-action="set-home">${homeOpts}</select></label>
      ${hubRow('automation', 'calendar', 'Reminders and budgets')}
      ${hubRow('appearance', 'palette', 'Appearance and security')}
      ${hubRow('about', 'sparkles', 'About and privacy')}</div>
      <p class="footer-note">${ratesNote}</p></div>
  </div></div>`;
}

// The pages the hub opens. Each returns its title, its bar buttons and its body.
const SECTIONS = {
  accounts() {
    const rows = store.accounts.map((a) => `<button class="row setting" data-action="edit-account" data-id="${a.id}"><span class="row-ic">${icon('card')}</span><span class="grow">${esc(a.name)}</span><span class="value num">${money(store.accountBalance(a.id), a.currency)}</span></button>`).join('');
    return { title: 'Accounts', actions: `<button class="pill-btn icon-only" data-action="add-account" aria-label="Add account">${icon('plus')}</button>`,
      body: `<div class="screen"><div class="rows">${rows}<button class="row setting" data-action="add-account"><span class="row-ic">${icon('plus')}</span><span class="grow">Add account</span>${icon('chevR', 'chev')}</button></div>
        ${store.accounts.length >= 2 ? `<button class="btn secondary block" data-action="add-transfer">${icon('swap')} Move money between accounts</button>` : ''}
        <p class="footer-note">Optional: Cash, Bank, Credit card… Pick an account when adding a transaction and the app keeps each balance.</p></div>` };
  },
  goals() {
    const rows = A.goalProgress(store.goals, store.transactions).map((g) => `<button class="row setting" data-action="edit-goal" data-id="${g.id}"><span class="row-ic">${icon('flag')}</span><span class="grow">${esc(g.name)}</span><span class="value num">${A.fmtPct(g.progress)}</span></button>`).join('');
    return { title: 'Savings goals', actions: `<button class="pill-btn icon-only" data-action="add-goal" aria-label="Add goal">${icon('plus')}</button>`,
      body: `<div class="screen"><div class="rows">${rows}<button class="row setting" data-action="add-goal"><span class="row-ic">${icon('plus')}</span><span class="grow">Add goal</span>${icon('chevR', 'chev')}</button></div>
        <p class="footer-note">Progress is what you keep (income minus expenses) from the goal's start date, plus anything you marked as already saved. Open a goal to see its plan.</p></div>` };
  },
  rules() {
  const rules = store.rules.length ? store.rules.map((r) => `<div class="row">${catBadge(r.category)}
        <div class="txt"><div class="t">${esc(r.desc || r.category)}</div><div class="s">${esc(r.category)} · ${money(r.amount, r.currency)} · ${r.frequency} · ${r.active ? 'next ' + esc(A.fmtDay(nextDue(r))) : 'paused'}</div></div>
        <button class="pill-btn" data-action="toggle-rule" data-id="${r.id}" style="color:${r.active ? 'var(--ink-2)' : 'var(--accent)'}">${r.active ? 'Pause' : 'Resume'}</button>
        <button class="pill-btn icon-only" data-action="delete-rule" data-id="${r.id}" aria-label="Delete rule" style="color:var(--bad)">${icon('trash')}</button></div>`).join('')
      : `<div class="row muted">No recurring transactions. Choose Repeat when adding rent, salary or a subscription.</div>`;
  
    const activeRules = store.rules.filter((r) => r.active).length;
    return { title: 'Recurring transactions', body: `<div class="screen"><div class="section-title"><span>${activeRules} active</span></div><div class="rows">${rules}</div>
      <p class="footer-note">Due entries are added when you open the app. Insights also spots repeating payments you have not automated yet.</p></div>` };
  },
  statements() {
  const imports = store.imports.slice(0, 6).map((im) => `<div class="row"><span class="ic-wrap neutral">${icon('doc')}</span>
        <div class="txt"><div class="t">${esc(im.name || 'Import')}</div><div class="s">${im.count} ${im.count === 1 ? 'transaction' : 'transactions'}${im.from ? ' · ' + esc(A.fmtDay(im.from)) + ' – ' + esc(A.fmtDay(im.to)) + ' ' + esc(im.to.slice(0, 4)) : ''} · added ${esc(new Date(im.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}</div></div>
        <button class="pill-btn" data-action="undo-import" data-id="${im.id}" style="color:var(--bad)">Undo</button></div>`).join('');
    const taught = Object.keys(store.merchants).length;
    return { title: 'Statement history', body: `<div class="screen"><button class="btn primary block" data-action="import-open">${icon('import')} Add a bank statement</button>
      ${imports ? `<div class="rows">${imports}</div>` : `<div class="card"><div class="empty">${icon('doc')}<h3>No statements yet</h3><p>Statements you add show here, and one tap undoes a whole import.</p></div></div>`}
      <p class="footer-note">${store.imports.length ? 'Undo removes everything that came from that import and nothing else. ' : ''}${taught ? `I have learned ${taught} ${taught === 1 ? 'name' : 'names'} from you. ` : ''}Excel, CSV and PDF statements work; rows already in your list are left out.</p></div>` };
  },
  automation() {
    const st = store.settings;
    const dayOpts = Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === st.reportDay ? 'selected' : ''}>${ordinal(d)}</option>`).join('');
    return { title: 'Reminders and budgets', body: `<div class="screen"><div class="rows">
      <label class="row setting"><span class="row-ic">${icon('doc')}</span><span class="grow">Monthly report reminder</span><input type="checkbox" data-action="toggle-reports" ${st.reportsEnabled ? 'checked' : ''}></label>
      ${st.reportsEnabled ? `<label class="row setting"><span class="row-ic">${icon('calendar')}</span><span class="grow">Remind me on the</span><select data-action="set-report-day">${dayOpts}</select></label>` : ''}
      <label class="row setting"><span class="row-ic">${icon('refresh')}</span><span class="grow">Carry unspent budget to next month</span><input type="checkbox" data-action="toggle-rollover" ${st.budgetRollover ? 'checked' : ''}></label>
    </div><p class="footer-note">${reportScheduleText()}</p></div>` };
  },
  appearance() {
    const st = store.settings, look = lookOf(), level = glassLevel();
    const themes = THEMES.map(([id, name]) => `<label class="theme-opt"><input type="radio" name="look" value="${id}" data-action="set-look" ${look === id ? 'checked' : ''}><span class="sw sw-${id}" aria-hidden="true">${icon('check')}</span>${name}</label>`).join('');
    return { title: 'Appearance and security', body: `<div class="screen">
      <fieldset class="field"><legend class="section-title">Theme</legend><div class="themes">${themes}</div></fieldset>
      <div><div class="rows">
        <label class="row setting"><span class="row-ic">${icon('sparkles')}</span><span class="grow">Glass<span class="s">See-through panels over a colour wallpaper, like iOS 27</span></span><input type="checkbox" data-action="set-glass" ${glassOn() ? 'checked' : ''}></label>
        <div class="glass-level" ${glassOn() ? '' : 'hidden'}><span aria-hidden="true">Clear</span><input type="range" min="0" max="100" step="5" value="${level}" data-action="set-glass-level" aria-label="Glass, from clear to tinted" aria-valuetext="${level}% tinted"><span aria-hidden="true">Tinted</span></div>
      </div><p class="footer-note">Glass follows your phone: with Reduce transparency on it turns solid, and with Increase contrast it is fully tinted.</p></div>
      <div><div class="section-title"><span>Security</span></div><div class="rows">
      <label class="row setting"><span class="row-ic">${icon('lock')}</span><span class="grow">Require a PIN to open</span><input type="checkbox" data-action="toggle-pin" ${st.pinHash ? 'checked' : ''}></label>
      ${vaultAvailable() ? `<label class="row setting"><span class="row-ic">${icon('shield')}</span><span class="grow">Lock saved data with a passphrase</span><input type="checkbox" data-action="toggle-encrypt" ${store.encrypted ? 'checked' : ''}></label>` : ''}</div>
      <p class="footer-note">The PIN is a screen lock: a 4–6 digit code asked when the app opens, and it cannot be recovered if forgotten. The passphrase goes further: it scrambles the data stored on this phone, receipt photos included, and you type it each time you open the app. If you forget it, nobody can get your data back, so keep a backup.</p></div></div>` };
  },
  data() {
    const st = store.settings;
    const lastExport = st.lastExport ? new Date(st.lastExport).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'never';
    return { title: 'Backup and export', body: `<div class="screen"><div class="rows">
      <button class="row setting" data-action="export-backup"><span class="row-ic">${icon('doc')}</span><span class="grow">Save full backup</span>${icon('chevR', 'chev')}</button>
      <button class="row setting" data-action="import-backup"><span class="row-ic">${icon('refresh')}</span><span class="grow">Restore from backup</span>${icon('chevR', 'chev')}</button>
      <button class="row setting" data-action="export-xlsx"><span class="row-ic">${icon('share')}</span><span class="grow">Export to Excel</span>${icon('chevR', 'chev')}</button>
      <button class="row setting" data-action="export-csv"><span class="row-ic">${icon('share')}</span><span class="grow">Export to CSV</span>${icon('chevR', 'chev')}</button></div>
      <p class="footer-note">Last export: ${lastExport}. Your data lives only in this browser on this phone — clearing ${onIOS ? "Safari's" : "your browser's"} website data deletes it, so save a backup to ${onIOS ? 'Files or iCloud Drive' : 'your Downloads folder or a cloud drive'} regularly.</p>
      <div class="rows"><button class="row setting danger" data-action="erase"><span class="row-ic">${icon('trash')}</span><span class="grow">Erase all transactions</span></button></div></div>` };
  },
  about() {
    const counts = CURRENCIES.map((c) => ({ c, n: store.transactions.filter((t) => t.currency === c.code).length })).filter((x) => x.n > 0);
    return { title: 'About and privacy', body: `<div class="screen"><div class="rows">
      ${counts.map((x) => `<div class="row setting"><span class="grow">${x.c.code} transactions</span><span class="value num">${x.n}</span></div>`).join('')}
      <div class="row setting"><span class="grow">All transactions</span><span class="value num">${store.transactions.length}</span></div>
      <div class="row setting"><span class="grow">Version</span><span class="value">5.0.0 (web)</span></div></div>
      <p class="footer-note">Everything is stored on this device only. Statements are read on this phone and never uploaded. The only request the app makes is for exchange rates, and only when a home currency is set.</p></div>` };
  },
};

function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

// ---------- Report (printable)
function reportActions(hash) {
  const standalone = window.navigator.standalone === true; // only an iPhone home-screen app cannot print; Android can
  const link = location.href.split('#')[0] + hash;
  // in a pushed screen the Back button replaces Close; this is the bar's action
  return standalone
    ? `<a class="pill-btn gold" href="${esc(link)}" target="_blank" rel="noopener">${icon('share')} Open in Safari</a>`
    : `<button class="pill-btn gold" data-action="print-report">${icon('share')} PDF</button>`;
}

function renderReport(key) {
  const items = ledger();
  const ins = insightsFor(items, key);
  const s = ins.summary;
  const m = (v) => money(v);
  const catTable = (title, totals, total) => `<h3>${title}</h3><table>${totals.map((t) => `<tr><td style="width:40%">${esc(t.name)}</td><td><div class="rbar"><div style="width:${(t.share * 100).toFixed(1)}%"></div></div></td><td class="m" style="width:44px;text-align:right">${A.fmtPct(t.share)}</td><td class="r" style="width:100px">${m(t.total)}</td></tr>`).join('')}<tr><td><b>Total</b></td><td></td><td></td><td class="r">${m(total)}</td></tr></table>`;
  const largest = items.filter((t) => A.inMonth(t, key) && t.type === 'Expense').sort((a, b) => b.amount - a.amount).slice(0, 10);
  return { title: `${A.keyTitle(key)} report`, actions: reportActions('#report-' + A.keyStr(key)), body: `<div class="report-page">
  <div class="report">
    <div class="eyebrow">Expense Tracker</div><h1>${esc(A.keyTitle(key))}</h1><div class="meta">Monthly report · ${esc(cur())} · generated ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
    <div class="totals"><div><div class="l">Income</div><div class="v gold">${m(s.income)}</div></div><div><div class="l">Expense</div><div class="v slate">${m(s.expense)}</div></div><div><div class="l">${s.balance >= 0 ? 'Left over' : 'Overspent'}</div><div class="v ${s.balance >= 0 ? 'gold' : 'red'}">${signed(s.balance)}</div></div><div><div class="l">Transactions</div><div class="v">${s.count}</div></div></div>
    <h3>Summary</h3><p>${esc(ins.sentences.join(' '))}</p>
    ${s.expenseByCategory.length ? catTable('Expenses by category', s.expenseByCategory, s.expense) : ''}
    ${s.incomeByCategory.length ? catTable('Income by category', s.incomeByCategory, s.income) : ''}
    ${ins.budgets.length ? `<h3>Budgets</h3><table>${ins.budgets.map((b) => `<tr><td style="width:40%">${esc(b.name)}</td><td class="m">${m(b.spent)} of ${m(b.limit)}</td><td class="r ${b.ratio > 1 ? 'red' : 'gold'}">${b.ratio > 1 ? 'Over by ' + m(-b.remaining) : 'Within budget'}</td></tr>`).join('')}</table>` : ''}
    <h3>Balance, last six months</h3><table>${ins.balanceTrend.map((p) => `<tr><td>${esc(A.keyTitle(p.key))}</td><td class="m">in ${m(p.income)} · out ${m(p.expense)}</td><td class="r ${p.balance >= 0 ? 'gold' : 'red'}">${signed(p.balance)}</td></tr>`).join('')}</table>
    <h3>Largest expenses</h3><table>${largest.map((t) => `<tr><td class="m" style="width:60px">${esc(A.fmtDay(t.date))}</td><td>${esc(t.desc || t.category)}</td><td class="m">${esc(t.category)}</td><td class="r">${m(t.amount)}</td></tr>`).join('')}</table>
    <p class="meta" style="margin-top:16px">Amounts are in ${esc(cur())}.${showAll() ? ' Other currencies were converted at the latest rates.' : ' Transactions in other currencies are not included.'}</p>
  </div></div>` };
}

function renderYear(year) {
  const items = ledger();
  const y = A.yearReview(items, year, categoriesForView());
  const m = (v) => money(v);
  const prev = y.previous;
  const delta = (a, b) => (b > 0 ? `${a >= b ? '+' : '−'}${A.fmtPct(Math.abs(a - b) / b)}` : '–');
  const chart = C.columns(y.months, { formatY: C.compact });
  return { title: `${year} in review`, actions: reportActions('#year-' + year), body: `<div class="report-page">
  <div class="report">
    <div class="eyebrow">Expense Tracker</div><h1>${year} in review</h1><div class="meta">${y.activeMonths} ${y.activeMonths === 1 ? 'month' : 'months'} with data · ${esc(cur())} · ${y.count} transactions</div>
    <div class="totals"><div><div class="l">Income</div><div class="v gold">${m(y.income)}</div></div><div><div class="l">Expense</div><div class="v slate">${m(y.expense)}</div></div><div><div class="l">${y.balance >= 0 ? 'Saved' : 'Overspent'}</div><div class="v ${y.balance >= 0 ? 'gold' : 'red'}">${signed(y.balance)}</div></div><div><div class="l">Savings rate</div><div class="v">${y.income > 0 ? A.fmtPct(y.savingsRate) : '–'}</div></div></div>
    <h3>Month by month</h3><div class="report-chart">${chart}</div>
    <table><tr><td>Average spent per month</td><td class="r">${m(y.averageExpense)}</td></tr>
      ${y.best ? `<tr><td>Best month</td><td class="r gold">${esc(A.keyTitle(y.best.key))} · ${signed(y.best.balance)}</td></tr>` : ''}
      ${y.worst && y.worst !== y.best ? `<tr><td>Toughest month</td><td class="r red">${esc(A.keyTitle(y.worst.key))} · ${signed(y.worst.balance)}</td></tr>` : ''}
      <tr><td>Months with money left over</td><td class="r">${y.positiveMonths} of ${y.activeMonths}</td></tr>
      ${y.largest ? `<tr><td>Largest expense</td><td class="r">${esc(y.largest.desc || y.largest.category)} · ${m(y.largest.amount)} (${esc(A.fmtDay(y.largest.date))})</td></tr>` : ''}</table>
    ${y.top.length ? `<h3>Where the money went</h3><table>${y.top.map((t) => `<tr><td style="width:40%">${esc(t.name)}</td><td><div class="rbar"><div style="width:${(t.share * 100).toFixed(1)}%"></div></div></td><td class="m" style="width:44px;text-align:right">${A.fmtPct(t.share)}</td><td class="r" style="width:100px">${m(t.total)}</td></tr>`).join('')}</table>` : ''}
    ${prev ? `<h3>Compared with ${year - 1}</h3><table><tr><td>Income</td><td class="m">${m(prev.income)} → ${m(y.income)}</td><td class="r">${delta(y.income, prev.income)}</td></tr><tr><td>Expense</td><td class="m">${m(prev.expense)} → ${m(y.expense)}</td><td class="r">${delta(y.expense, prev.expense)}</td></tr><tr><td>Saved</td><td class="m">${signed(prev.balance)} → ${signed(y.balance)}</td><td class="r"></td></tr></table>` : ''}
    <p class="meta" style="margin-top:16px">Amounts are in ${esc(cur())}.</p>
  </div></div>` };
}

// ---------- Sheets (forms)
let sheetState = null;

let sheetThrow = null; // set when the sheet was thrown down by a finger, so it leaves at that speed
let sheetHideTimer = 0;
function openSheet(html, state = {}) {
  sheetState = state;
  sheetReturn = lastTrigger;
  const sheet = $('#sheet');
  // reopening right after a close: cancel the old close so it cannot empty the new form
  clearTimeout(sheetHideTimer); sheet._stopDrag?.();
  sheet.classList.remove('dragging'); sheet.style.transform = '';
  sheet.innerHTML = `<div class="grab"></div>${html}`;
  $('#sheet-backdrop').classList.remove('hidden');
  sheet.classList.remove('hidden');
  growFrom(sheet);
  requestAnimationFrame(() => { $('#sheet-backdrop').classList.add('show'); sheet.classList.add('show'); });
  focusSheet();
}
function closeSheet() {
  const sheet = $('#sheet');
  $('#sheet-backdrop').classList.remove('show'); sheet.classList.remove('show');
  const wasOpen = !!sheetState;
  const thrown = sheet.classList.contains('dragging');
  // a sheet pulled or thrown down keeps going from where the finger left it; otherwise it slides away
  if (thrown && sheet._throwAway) sheet._throwAway(sheetThrow || 0, () => { if (!sheet.classList.contains('show')) { sheet.classList.remove('dragging'); sheet.style.transform = ''; } });
  sheetThrow = null;
  clearTimeout(sheetHideTimer);
  sheetHideTimer = setTimeout(() => { $('#sheet-backdrop').classList.add('hidden'); sheet.classList.add('hidden'); sheet.innerHTML = ''; sheet.classList.remove('dragging'); sheet.style.transform = ''; sheetState = null; }, thrown ? 380 : 320);
  if (wasOpen) renderAnimated(); // the screen underneath may have changed while the sheet was open
  if (wasOpen) returnFocus(sheetReturn);
}
function paintSheet(html, st) {
  if ($('#sheet').classList.contains('hidden') || !$('#sheet').classList.contains('show')) openSheet(html, st); // closed, or still closing
  else { $('#sheet').innerHTML = `<div class="grab"></div>${html}`; revealPicked(); }
}

// ---- focus and motion around sheets and dialogs (display only)
// Where the last tap landed, and which control it was, so a form on a wide screen grows out of it and focus can go back to it.
let lastPointer = null, lastTrigger = null, sheetReturn = null;
document.addEventListener('pointerdown', (e) => { lastPointer = { x: e.clientX, y: e.clientY, at: Date.now() }; }, true);
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-action], #tabbar button'); if (b && !b.closest('#sheet') && !b.closest('.gm-layer')) lastTrigger = describe(b); }, true);
// A control is described by its action and data, because the screen is redrawn and the element itself is gone by the time focus returns.
function describe(el) {
  const sel = ['action', 'id', 'tab', 'category', 'key'].filter((k) => el.dataset[k]).map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`).join('');
  return { sel: sel || null, el, kb: Date.now() - (lastPointer?.at || 0) > 600 };
}
function returnFocus(t) {
  if (!t) return;
  const scope = stack?.depth ? stack.top().el : screenEl(ui.tab);
  const el = (t.el && t.el.isConnected ? t.el : null) || (t.sel ? scope?.querySelector(t.sel) || document.querySelector(`#tabbar ${t.sel}, #fab${t.sel}`) : null);
  if (el) el.focus({ preventScroll: true });
}
// On a wide screen the form is a dialog: it grows from the point that was tapped (or from the control's centre for the keyboard).
function growFrom(panel, always = false) {
  if (!panel) return;
  if (!always && !window.matchMedia(WIDE).matches) { panel.style.removeProperty('--origin'); return; }
  let p = lastPointer && Date.now() - lastPointer.at < 1500 ? lastPointer : null;
  if (!p && lastTrigger?.el?.isConnected) { const r = lastTrigger.el.getBoundingClientRect(); p = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  if (p) panel.style.setProperty('--origin', `${Math.round(p.x - panel.offsetLeft)}px ${Math.round(p.y - panel.offsetTop)}px`);
}
// Focus moves into the form at once (the amount for a new entry, otherwise the title), without waiting for the animation.
function focusSheet() {
  const sheet = $('#sheet');
  const first = sheet.querySelector('[autofocus]');
  const head = sheet.querySelector('.sheet-head h2');
  if (head) head.setAttribute('tabindex', '-1');
  (first || head || sheet).focus({ preventScroll: true });
  revealPicked();
}
// The chosen category sits in view in the scrolling picker.
function revealPicked() {
  const pick = $('#sheet .cat-pick'), on = pick?.querySelector('input:checked')?.closest('.cat-opt');
  if (pick && on && pick.scrollWidth > pick.clientWidth) pick.scrollLeft = Math.max(0, on.offsetLeft - pick.clientWidth / 2 + on.offsetWidth / 2);
}
// Escape closes the top dialog or the form; Tab stays inside whichever is open.
document.addEventListener('keydown', (e) => {
  const menu = document.querySelector('.gm-layer');
  if (menu && e.key === 'Escape') { e.preventDefault(); menu._close?.(); return; }
  const modal = [...document.querySelectorAll('.modal-backdrop')].pop();
  const layer = modal || ($('#sheet').classList.contains('show') ? $('#sheet') : null);
  if (!layer) {
    // Escape also goes back from a pushed screen (Back, the browser's back and swipe back do the same)
    const covered = $('#flow')?.classList.contains('show') || ($('#lock') && !$('#lock').classList.contains('hidden'));
    if (e.key === 'Escape' && stack?.depth && !covered && !e.target.matches?.('input, textarea, select')) { e.preventDefault(); stack.pop(); }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (modal) modal.click(); // the same as tapping outside: Cancel
    else layer.querySelector('[data-action="sheet-cancel"]')?.click();
    return;
  }
  if (e.key !== 'Tab') return;
  const items = [...layer.querySelectorAll('button:not([disabled]), [href], input:not([type="hidden"]):not(.hidden), select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (!layer.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// Redraws the screen, then rows that stayed slide to their new place, a new row settles in with a brief tint and a removed
// row fades where it was. Only transform and opacity move; nothing waits for an animation and taps go straight through.
function renderAnimated() {
  const app = stack?.depth ? stack.top().el : screenEl(ui.tab);
  if (!app) { render(); return; }
  const tab = ui.tab, vh = window.innerHeight;
  const before = new Map();
  for (const el of app.querySelectorAll('.row.tx[data-id]')) {
    const r = el.getBoundingClientRect();
    if (r.bottom > -40 && r.top < vh + 40) before.set(el.dataset.id, { r, el });
  }
  const known = new Set([...app.querySelectorAll('.row.tx[data-id]')].map((el) => el.dataset.id));
  render();
  if (ui.tab !== tab || !known.size) return;
  const still = reduceMotion();
  const seen = new Set();
  let entering = 0;
  for (const el of app.querySelectorAll('.row.tx[data-id]')) {
    const id = el.dataset.id; seen.add(id);
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) continue;
    const old = before.get(id);
    if (old) {
      const dy = old.r.top - r.top;
      if (!still && Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    } else if (!known.has(id) && entering < 8) {
      el.classList.add('just-added'); // a tint that fades, kept under reduced motion so the change is still noticed
      if (!still) el.animate([{ opacity: 0, transform: 'translateY(8px) scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: 80 + entering * 30, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)', fill: 'backwards' });
      entering++;
    }
  }
  if (still) return;
  for (const [id, { r, el }] of before) {
    if (seen.has(id)) continue;
    const ghost = el.cloneNode(true);
    ghost.className = 'row tx row-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.removeAttribute('data-action'); ghost.removeAttribute('data-id');
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    document.body.appendChild(ghost);
    ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.96)' }], { duration: 180, easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)', fill: 'forwards' }).onfinish = () => ghost.remove();
  }
}

// Big figures roll from their old value to the new one when something is added or deleted, so the change is seen where it happens.
// Screen readers get the final text once (the rolling copy is hidden from them).
const rolled = new Map();
function rollNumbers() {
  const scope = stack?.depth ? stack.top().el : screenEl(ui.tab);
  if (!scope) return;
  scope.querySelectorAll('[data-roll]').forEach((el, i) => {
    const key = `${ui.tab}|${A.keyStr(ui.month)}|${cur()}|${i}`;
    const to = +el.dataset.roll;
    const prev = rolled.get(key);
    const from = prev ? prev.shown : undefined;
    if (prev) cancelAnimationFrame(prev.raf);
    const state = { shown: to, raf: 0 };
    rolled.set(key, state);
    const vis = el.querySelector('.roll');
    if (from === undefined || Math.abs(from - to) < 0.005 || reduceMotion() || !vis) return;
    const start = performance.now(), dur = 450;
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const paint = (v) => { vis.innerHTML = v < 0 ? `−${moneyHTML(-v)}` : moneyHTML(v); };
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      state.shown = from + (to - from) * ease(t);
      paint(t < 1 ? Math.round(state.shown * 100) / 100 : to);
      if (t < 1) state.raf = requestAnimationFrame(step); else state.shown = to;
    };
    paint(from);
    state.raf = requestAnimationFrame(step);
  });
}

// ---- transaction form
function txForm({ tx = null, prefill = null, defaultRepeat = '' } = {}) {
  const type = tx?.type || prefill?.type || 'Expense';
  const src = tx || prefill;
  const v = {
    type, amount: src ? (src.origAmount ?? src.amount).toFixed(2) : '', category: src?.category || '',
    date: tx?.date || (prefill?.keepDate ? prefill.date : todayISO()), time: tx?.time || (prefill?.keepDate ? prefill.time : '') || '', desc: src?.desc || '', currency: src ? (src.origCurrency || src.currency) : store.settings.currency, repeat: defaultRepeat,
    account: tx?.account || (prefill ? prefill.account : store.settings.lastAccount) || '', tags: (src?.tags || []).join(', '),
    splits: [], catTouched: !!src, auto: null,
    owe: !!prefill?.owe, owePerson: prefill?.owe?.person || '', oweAmount: prefill?.owe?.amount || '',
  };
  sheetState = { kind: 'tx', id: tx?.id || null, values: v, receipt: null, receiptChanged: false, hadReceipt: !!tx?.receipt, raw: tx?.raw || '' };
  renderTxForm();
  if (tx?.receipt) getReceipt(tx.id).then((blob) => { if (blob && sheetState && sheetState.id === tx.id) { sheetState.receipt = blob; paintReceipt(); } });
}

function renderTxForm() {
  const st = sheetState;
  const v = st.values;
  const editing = !!st.id;
  const names = store.categoryNames(v.type);
  if (!v.category || !names.includes(v.category)) { if (!v.category) v.category = names[0] || ''; }
  const catList = names.includes(v.category) || !v.category ? names : [...names, v.category];
  const suggestions = suggestionsFor(v);
  const accounts = store.accounts;
  const splitTotal = v.splits.reduce((a, s) => a + (num(s.amount) || 0), 0);
  const total = num(v.amount) || 0;
  const remaining = total - splitTotal;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>${editing ? 'Edit transaction' : 'New transaction'}</h2><button class="save" data-action="sheet-save" ${canSaveTx(v) ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="seg" data-seg="ftype" data-i="${v.type === 'Income' ? 1 : 0}" style="--i:${v.type === 'Income' ? 1 : 0};--n:2"><span class="seg-ind" aria-hidden="true"></span>${['Expense', 'Income'].map((t) => `<button class="${v.type === t ? 'on' : ''}" aria-pressed="${v.type === t}" data-action="f-type" data-value="${t}">${t}</button>`).join('')}</div>
    <div class="field amount-field ${v.type === 'Income' ? 'in' : 'out'}"><label for="f-amount">Amount</label><div class="control"><input id="f-amount" class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount" aria-describedby="err-amount" ${editing ? '' : 'autofocus'}>
      <span class="cur-pill">${esc(v.currency)}${icon('chevD', 'ic-sm')}<select data-field="currency" aria-label="Currency">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></span></div>
      <div class="err" id="err-amount" role="alert"></div></div>
    <div class="field"><label>Description</label><div class="control"><input value="${esc(v.desc)}" data-field="desc" placeholder="What was it? e.g. Lidl, Rent, Uber" autocomplete="off"></div>
      ${suggestions.length ? `<div class="suggest">${suggestions.map((s) => `<button data-action="f-suggest" data-value="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}</div>
    ${st.raw ? `<div class="field"><label>Your bank's wording</label><div class="rawbox">${esc(st.raw)}</div></div>` : ''}
    <fieldset class="field cat-field"><legend>Category</legend>${catList.length
      ? `<div class="cat-pick" role="radiogroup" aria-label="Category">${catList.map((n) => `<label class="cat-opt" style="${catStyle(n)}"><input type="radio" name="f-category" value="${esc(n)}" data-field="category" ${n === v.category ? 'checked' : ''}><span class="ic-wrap cat">${icon(catIcon(n))}</span><span class="cn">${esc(n)}</span></label>`).join('')}</div>`
      : '<div class="hint warn">No categories — add one in Categories</div>'}
      <div class="hint auto" id="auto-hint">${v.auto ? `${icon('sparkles', 'ic-sm')} Filled in from ${v.auto === 'keyword' ? 'the name' : 'your past entries'}` : ''}</div></fieldset>
    ${!editing && v.type === 'Expense' ? (v.splits.length ? `<div class="field"><label>Split across categories</label>
      ${v.splits.map((s, i) => `<div class="control split"><select data-split="category" data-i="${i}">${names.map((n) => `<option value="${esc(n)}" ${n === s.category ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><input class="num" inputmode="decimal" placeholder="0.00" value="${esc(s.amount)}" data-split="amount" data-i="${i}" style="flex:0 0 96px;text-align:right"><button data-action="f-split-remove" data-i="${i}" aria-label="Remove part">${icon('x')}</button></div>`).join('')}
      <div class="hint ${Math.abs(remaining) > 0.004 ? 'warn' : ''}">${Math.abs(remaining) > 0.004 ? `${money(Math.abs(remaining), v.currency)} ${remaining > 0 ? 'still to assign' : 'too much'} — the parts must add up to the amount above` : 'Parts add up. The category above is ignored.'}</div>
      ${v.splits.length < 5 ? `<button class="link-btn" data-action="f-split-add">Add another part</button>` : ''}</div>`
      : `<button class="link-btn left" data-action="f-split-add">Split across categories</button>`) : ''}
    ${!editing && v.type === 'Expense' ? (v.owe ? `<div class="field"><label>Someone owes me for this</label><div class="control split">${icon('people')}<input value="${esc(v.owePerson)}" data-field="owePerson" placeholder="Who?" autocomplete="off"><input class="num" inputmode="decimal" placeholder="0.00" value="${esc(v.oweAmount)}" data-field="oweAmount" style="flex:0 0 96px;text-align:right"><button data-action="f-owe-remove" aria-label="Remove">${icon('x')}</button></div>${personChips(v.owePerson)}
      <div class="hint">${v.owePerson.trim() && num(v.oweAmount) > 0 ? `${esc(v.owePerson.trim().split(' ')[0])} will show under Who owes me, for ${money(num(v.oweAmount), v.currency)}.` : 'Enter the name and how much they owe you.'}</div></div>`
      : `<button class="link-btn left" data-action="f-owe-add">Someone owes me for this</button>`) : ''}
    <div class="field"><label for="f-date">Date</label><div class="control">${icon('calendar')}<input id="f-date" type="date" value="${v.date}" data-field="date" aria-describedby="err-date"><input type="time" value="${esc(v.time)}" data-field="time" aria-label="Time (optional)" style="flex:0 0 auto"></div>
      <div class="err" id="err-date" role="alert"></div></div>
    ${accounts.length ? `<div class="field"><label>Account</label><div class="control">${icon('card')}<select data-field="account" aria-label="Account"><option value="" ${!v.account ? 'selected' : ''}>No account</option>${accounts.map((a) => `<option value="${a.id}" ${a.id === v.account ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}</select>${icon('chevD')}</div></div>` : ''}
    <div class="field"><label>Tags (optional)</label><div class="control"><input value="${esc(v.tags)}" data-field="tags" placeholder="e.g. trip to Goa, work" autocomplete="off"></div></div>
    <div class="field"><label>Receipt (optional)</label><div id="receipt-box">${receiptHTML()}</div><input type="file" id="file-receipt" accept="image/*" class="hidden"></div>
    ${editing ? '' : `<div class="field"><label>Repeat</label><div class="control">${icon('refresh')}<select data-field="repeat" aria-label="Repeat"><option value="" ${!v.repeat ? 'selected' : ''}>Never</option><option value="Weekly" ${v.repeat === 'Weekly' ? 'selected' : ''}>Weekly</option><option value="Monthly" ${v.repeat === 'Monthly' ? 'selected' : ''}>Monthly</option></select>${icon('chevD')}</div>
      <div class="hint">${v.repeat ? `Recorded on the chosen date, then added automatically every ${v.repeat === 'Weekly' ? 'week' : 'month'}. Manage it under Settings.` : 'Choose Weekly or Monthly for things like rent, salary or subscriptions.'}</div></div>`}
    ${editing ? `<button class="btn secondary block" data-action="f-repeat-today">${icon('refresh')} Add again for today</button><button class="btn danger block" data-action="f-delete">Delete transaction</button>` : ''}
  </div>`;
  paintSheet(html, st);
}

function receiptHTML() {
  const st = sheetState;
  if (st.receipt) return `<div class="thumb-row"><img class="thumb" alt="Receipt" data-action="view-receipt"><button class="pill-btn" data-action="f-receipt-remove" style="color:var(--bad)">Remove</button></div>`;
  if (st.hadReceipt && !st.receiptChanged) return `<div class="thumb-row" aria-busy="true"><span class="skel thumb"></span><span class="sr">Loading photo…</span></div>`;
  return `<button class="btn secondary block" data-action="f-receipt-add">${icon('camera')} Add receipt photo</button>`;
}
function paintReceipt() {
  const box = $('#receipt-box'); if (!box) return;
  box.innerHTML = receiptHTML();
  const img = box.querySelector('img.thumb');
  if (img && sheetState.receipt) img.src = URL.createObjectURL(sheetState.receipt);
}

function canSaveTx(v) {
  const a = num(v.amount);
  if (!(a > 0) || !v.category || !v.date) return false;
  if (v.owe && !(v.owePerson.trim() && num(v.oweAmount) > 0)) return false;
  if (v.splits.length) {
    const sum = v.splits.reduce((x, s) => x + (num(s.amount) || 0), 0);
    if (Math.abs(sum - a) > 0.004 || v.splits.some((s) => !(num(s.amount) > 0) || !s.category)) return false;
  }
  return true;
}

function suggestionsFor(v) {
  if (!v.category) return [];
  const counts = new Map();
  for (const t of store.transactions) if (t.category === v.category && t.type === v.type && t.desc) counts.set(t.desc, (counts.get(t.desc) || 0) + 1);
  const typed = (v.desc || '').trim().toLowerCase();
  return [...counts.entries()].filter(([d]) => d.toLowerCase() !== typed && (!typed || d.toLowerCase().includes(typed)))
    .sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : b[1] - a[1])).slice(0, 6).map(([d]) => d);
}

let catIndex = null;
const categoryIndex = () => catIndex || (catIndex = buildIndex(store.transactions));

// As the description is typed, fill in the category (and the usual amount) unless the person chose one already.
function autoFill(v) {
  if (v.catTouched) return;
  const s = suggest(v.desc, categoryIndex(), store.categories, { type: v.type });
  const sel = $('#sheet select[data-field="category"]');
  const hint = $('#auto-hint');
  if (!s || !store.categoryNames(v.type).includes(s.category)) { if (v.auto) { v.auto = null; if (hint) hint.innerHTML = ''; } return; }
  v.category = s.category; v.auto = s.source;
  if (sel) sel.value = s.category;
  const pick = [...document.querySelectorAll('#sheet input[data-field="category"]')].find((r) => r.value === s.category);
  if (pick) { pick.checked = true; revealPicked(); }
  if (hint) hint.innerHTML = `${icon('sparkles', 'ic-sm')} Filled in from ${s.source === 'keyword' ? 'the name' : 'your past entries'}`;
  const amt = $('#sheet input[data-field="amount"]');
  if (s.amount && !num(v.amount) && amt) { v.amount = s.amount.toFixed(2); amt.value = v.amount; }
  const save = $('#sheet .save'); if (save) save.disabled = !canSaveTx(v);
}

async function saveTx() {
  const st = sheetState; const v = st.values;
  const amount = num(v.amount);
  if (!canSaveTx(v)) return;
  const tags = v.tags.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean);
  const base = { type: v.type, category: v.category, date: v.date, desc: (v.desc || '').trim(), currency: v.currency, time: v.time || undefined, account: v.account || undefined, tags: tags.length ? tags : undefined };
  let saved;
  if (st.id) {
    const changes = { ...base, amount };
    if (st.receiptChanged) changes.receipt = !!st.receipt;
    store.updateTransaction(st.id, changes);
    saved = store.transactions.find((t) => t.id === st.id);
    if (st.receiptChanged) { if (st.receipt) await putReceipt(st.id, st.receipt); else await deleteReceipt(st.id); }
  } else if (v.splits.length) {
    const group = uid();
    for (const s of v.splits) saved = store.addTransaction({ ...base, category: s.category, amount: num(s.amount), group });
    if (st.receipt) { store.updateTransaction(saved.id, { receipt: true }); await putReceipt(saved.id, st.receipt); }
  } else {
    saved = store.addTransaction({ ...base, amount, receipt: st.receipt ? true : undefined });
    if (st.receipt) await putReceipt(saved.id, st.receipt);
    if (v.repeat) store.addRule({ type: v.type, category: v.category, amount, desc: base.desc, currency: v.currency, frequency: v.repeat, startDate: v.date });
  }
  if (!st.id && v.owe && v.owePerson.trim() && num(v.oweAmount) > 0 && saved) store.addOwed({ person: v.owePerson.trim(), amount: num(v.oweAmount), currency: v.currency, date: v.date, note: base.desc, txId: saved.id });
  if (v.account) store.state.settings.lastAccount = v.account;
  catIndex = null;
  const warning = budgetWarning({ ...base, amount });
  closeSheet();
  toast(warning || (st.id ? 'Saved' : 'Added ' + money(amount, v.currency)));
}

function budgetWarning(data) {
  if (data.type !== 'Expense') return null;
  const cat = store.categories.find((c) => c.type === 'Expense' && c.name === data.category && c.budget > 0 && c.budgetCurrency === data.currency);
  if (!cat) return null;
  const key = A.keyOf(data.date);
  const items = store.transactions.filter((t) => t.currency === data.currency);
  const prevSpent = store.settings.budgetRollover ? new Map(A.summary(items, A.prevKey(key)).expenseByCategory.map((e) => [e.name, e.total])) : null;
  const b = A.budgets([cat], A.summary(items, key).expenseByCategory, data.currency, prevSpent && prevSpent.size ? prevSpent : null)[0];
  if (!b) return null;
  if (b.ratio >= 1) return `${data.category} is over budget by ${money(-b.remaining, data.currency)}`;
  if (b.ratio >= 0.8) return `${data.category}: ${A.fmtPct(b.ratio)} of this month's budget used`;
  return null;
}

// ---- category form
function categoryForm(cat = null) {
  const v = { name: cat?.name || '', type: cat?.type || 'Expense', budget: cat && cat.budget > 0 ? cat.budget.toFixed(2) : '', budgetCurrency: cat && cat.budget > 0 && cat.budgetCurrency ? cat.budgetCurrency : store.settings.currency };
  sheetState = { kind: 'cat', id: cat?.id || null, values: v };
  renderCategoryForm();
}
function renderCategoryForm() {
  const st = sheetState, v = st.values, editing = !!st.id;
  const dup = store.categories.some((c) => c.id !== st.id && c.type === v.type && c.name.toLowerCase() === v.name.trim().toLowerCase());
  const used = editing ? store.transactions.filter((t) => t.type === v.type && t.category === store.categories.find((c) => c.id === st.id)?.name).length : 0;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>${editing ? 'Edit category' : 'New category'}</h2><button class="save" data-action="sheet-save" ${v.name.trim() && !dup ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="field"><label>Name</label><div class="control"><input value="${esc(v.name)}" data-field="name" placeholder="Category name" ${editing ? '' : 'autofocus'}></div>${dup ? '<div class="hint warn">A category with this name already exists.</div>' : ''}</div>
    ${editing ? `<div class="field"><label>Type</label><div class="control"><span style="padding:12px 0">${v.type}</span></div><div class="hint">Renaming also updates the transactions that use this category.</div></div>`
      : `<div class="seg" data-seg="ctype" data-i="${v.type === 'Income' ? 1 : 0}" style="--i:${v.type === 'Income' ? 1 : 0};--n:2"><span class="seg-ind" aria-hidden="true"></span>${['Expense', 'Income'].map((t) => `<button class="${v.type === t ? 'on' : ''}" aria-pressed="${v.type === t}" data-action="f-ctype" data-value="${t}">${t}</button>`).join('')}</div>`}
    ${v.type === 'Expense' ? `<div class="field"><label>Monthly budget</label><div class="control"><input class="num" inputmode="decimal" placeholder="No budget" value="${esc(v.budget)}" data-field="budget"><select data-field="budgetCurrency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.budgetCurrency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div>
      <div class="hint">The dashboard shows how much of this limit is used each month; amber at 80%, red when exceeded. Leave empty for no budget.</div></div>` : ''}
    ${editing ? `<button class="btn danger block" data-action="f-delete-category">Delete category${used ? ` (${used} transactions keep the name)` : ''}</button>` : ''}
  </div>`;
  paintSheet(html, st);
}
function saveCategory() {
  const st = sheetState, v = st.values;
  const name = v.name.trim(); if (!name) return;
  const budget = v.type === 'Expense' ? (num(v.budget) || 0) : 0;
  if (st.id) store.updateCategory(st.id, { name, budget, budgetCurrency: v.budgetCurrency });
  else store.addCategory({ name, type: v.type, budget, budgetCurrency: v.budgetCurrency });
  closeSheet(); toast('Saved');
}

// ---- account form
function accountForm(acc = null) {
  const v = { name: acc?.name || '', opening: acc ? String(acc.opening || 0) : '', currency: acc?.currency || store.settings.currency };
  sheetState = { kind: 'acc', id: acc?.id || null, values: v };
  renderAccountForm();
}
function renderAccountForm() {
  const st = sheetState, v = st.values, editing = !!st.id;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>${editing ? 'Edit account' : 'New account'}</h2><button class="save" data-action="sheet-save" ${v.name.trim() ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="field"><label>Name</label><div class="control"><input value="${esc(v.name)}" data-field="name" placeholder="e.g. Cash, Bank, Credit card" ${editing ? '' : 'autofocus'}></div></div>
    <div class="field"><label>Starting balance</label><div class="control"><input class="num" inputmode="decimal" placeholder="0.00" value="${esc(v.opening)}" data-field="opening"><select data-field="currency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div>
      <div class="hint">What the account held before you started recording here. The balance then follows your transactions and transfers.</div></div>
    ${editing ? `<button class="btn danger block" data-action="f-delete-account">Delete account</button>` : ''}
  </div>`;
  paintSheet(html, st);
}
function saveAccount() {
  const st = sheetState, v = st.values;
  const name = v.name.trim(); if (!name) return;
  const data = { name, opening: num(v.opening) || 0, currency: v.currency };
  if (st.id) store.updateAccount(st.id, data); else store.addAccount(data);
  closeSheet(); toast('Saved');
}

// ---- transfer form
function transferForm() {
  const a = store.accounts;
  const v = { from: a[0]?.id || '', to: a[1]?.id || '', amount: '', date: todayISO(), note: '' };
  sheetState = { kind: 'transfer', id: null, values: v };
  renderTransferForm();
}
function renderTransferForm() {
  const st = sheetState, v = st.values;
  const from = store.accounts.find((a) => a.id === v.from);
  const opts = (sel) => store.accounts.map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('');
  const ok = v.from && v.to && v.from !== v.to && num(v.amount) > 0;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>Transfer</h2><button class="save" data-action="sheet-save" ${ok ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="field"><label>From</label><div class="control">${icon('card')}<select data-field="from">${opts(v.from)}</select>${icon('chevD')}</div></div>
    <div class="field"><label>To</label><div class="control">${icon('card')}<select data-field="to">${opts(v.to)}</select>${icon('chevD')}</div>${v.from && v.from === v.to ? '<div class="hint warn">Choose two different accounts.</div>' : ''}</div>
    <div class="field"><label>Amount${from ? ` (${from.currency})` : ''}</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount" autofocus></div></div>
    <div class="field"><label>Date</label><div class="control">${icon('calendar')}<input type="date" value="${v.date}" data-field="date"></div></div>
    <div class="field"><label>Note (optional)</label><div class="control"><input value="${esc(v.note)}" data-field="note" placeholder="e.g. ATM withdrawal"></div></div>
  </div>`;
  paintSheet(html, st);
}
function saveTransfer() {
  const v = sheetState.values;
  const from = store.accounts.find((a) => a.id === v.from);
  if (!from || !v.to || v.from === v.to || !(num(v.amount) > 0)) return;
  store.addTransfer({ date: v.date, from: v.from, to: v.to, amount: num(v.amount), currency: from.currency, note: v.note.trim() });
  closeSheet(); toast('Transfer saved');
}

// ---- goal form
function goalForm(goal = null) {
  const k = A.currentKey();
  const v = { name: goal?.name || '', target: goal ? String(goal.target) : '', currency: goal?.currency || store.settings.currency, deadline: goal?.deadline || '', startDate: goal?.startDate || `${A.keyStr(k)}-01`,
    opening: goal?.opening ? String(goal.opening) : '', income: (goal?.income || []).map((x) => ({ ...x })), incName: '', incAmount: '', incDate: todayISO(), incRepeat: 'Once' };
  sheetState = { kind: 'goal', id: goal?.id || null, values: v };
  renderGoalForm();
}
// The plan under the goal form: what to save and earn each month, and whether your income is enough. It updates as you type.
const GOAL_PLAN_FIELDS = new Set(['target', 'currency', 'startDate', 'deadline', 'opening']);
const monthsText = (m) => { const x = Math.round(m * 10) / 10; return `${x} ${x === 1 ? 'month' : 'months'}`; };
function goalDraft(v) { return { target: num(v.target), currency: v.currency, startDate: v.startDate, deadline: v.deadline || null, opening: num(v.opening) || 0, income: v.income }; }
function goalPlanHTML(v) {
  if (!(num(v.target) > 0) || !v.startDate) return `<p class="plan-empty">Fill in the target above. Your plan is worked out for you and shows up here.</p>`;
  const p = A.goalPlan(goalDraft(v), store.transactions, new Date());
  const m = (x) => money(x, v.currency);
  const row = (label, value, note = '') => `<div class="plan-row"><span>${label}</span><span class="num">${value}</span></div>${note ? `<div class="plan-note">${note}</div>` : ''}`;
  const verdict = (text, kind = '') => `<div class="plan-verdict ${kind}">${text}</div>`;
  if (p.remaining === 0) return verdict('Goal reached. What you have already saved covers it.', 'good');
  const rows = [row('Still to save', m(p.remaining))];
  if (p.hasDeadline && v.deadline < todayISO()) return rows.join('') + verdict('That deadline has passed. Pick a later date.', 'warn');
  if (p.hasDeadline) {
    rows.push(row('Time left', monthsText(p.monthsLeft)), row('Save each month', m(p.needSave)));
    if (p.hasHistory) rows.push(row('Earn each month', m(p.needEarn), `${m(p.needSave)} to save, plus about ${m(p.usualExpense)} you usually spend`));
  }
  if (p.hasHistory) {
    const src = p.sources.length > 1 ? p.sources.map((x) => `${esc(x.name)} ${m(x.perMonth)}`).join(' · ') : '';
    rows.push(row('You earn now', m(p.usualIncome), src), row('You spend now', m(p.usualExpense)));
  }
  if (p.hasDeadline && p.expectedCount) rows.push(row('Expected extra income', m(p.expectedInPeriod), `About ${m(p.expectedPerMonth)} a month on average`));
  let msg = '', kind = '';
  const known = p.hasHistory || p.expectedInPeriod > 0;
  if (p.hasDeadline) {
    if (!known) msg = 'Add a few months of entries and I will show whether your income is enough.';
    else if (p.enough) { msg = `Your income is enough. You would save about ${m(Math.max(p.projectedSave, 0))} a month and need ${m(p.needSave)}.`; kind = 'good'; }
    else {
      msg = `Short by ${m(p.gap)} a month${p.expectedInPeriod > 0 ? ', even with your expected income' : ''}. To close the gap, earn that much more each month or spend that much less.`;
      msg += p.finishISO ? ` At your current pace you reach it around ${A.fmtMonthYear(p.finishISO)}.` : ' At your current pace you would not reach it.';
      kind = 'warn';
    }
  } else if (p.finishISO) { msg = `At your usual pace you reach it around ${A.fmtMonthYear(p.finishISO)} (about ${monthsText(p.finishMonths)}).`; kind = 'good'; }
  else if (p.hasHistory) { msg = 'You are not saving each month yet, so there is no finish date. Add a deadline to see what you would need to save and earn.'; kind = 'warn'; }
  else msg = 'Add a few months of entries to see when you would reach it, or add a deadline.';
  return rows.join('') + verdict(msg, kind);
}
// A plan that cannot be worked out says so, instead of leaving old text on screen (for example when one app file on the site is an old copy).
function goalPlanSafe(v) {
  try { return goalPlanHTML(v); }
  catch (err) { console.error(err); return `<p class="plan-empty">The plan could not be worked out. Close the app completely and open it again. If this stays, one of the app files on the website is out of date.</p>`; }
}
function refreshGoalPlan() { const el = $('#goal-plan'); if (el && sheetState?.kind === 'goal') el.innerHTML = goalPlanSafe(sheetState.values); }
function goalIncomeHTML(v) {
  if (!v.income.length) return '';
  return v.income.map((x, i) => `<div class="inc-row"><div class="grow"><b>${esc(x.name)}</b><span class="muted"> · ${money(x.amount, v.currency)} · ${esc(A.fmtDay(x.date))} ${esc(x.date.slice(0, 4))} · ${x.repeat === 'Monthly' ? 'every month' : 'once'}</span></div><button class="inc-del" data-action="goal-inc-del" data-i="${i}" aria-label="Remove ${esc(x.name)}">${icon('x')}</button></div>`).join('');
}
// Adds what was typed in the "expected income" boxes as a line; returns false when there is nothing valid to add.
function addGoalIncome() {
  const v = sheetState?.values; if (!v) return false;
  const amount = num(v.incAmount);
  if (!(amount > 0) || !v.incDate || v.income.length >= 20) return false;
  v.income.push({ name: (v.incName || '').trim().slice(0, 60) || 'Expected income', amount, date: v.incDate, repeat: v.incRepeat === 'Monthly' ? 'Monthly' : 'Once' });
  v.incName = ''; v.incAmount = '';
  const list = $('#inc-list'); if (list) list.innerHTML = goalIncomeHTML(v);
  for (const f of ['incName', 'incAmount']) { const i = $(`#sheet [data-field="${f}"]`); if (i) i.value = ''; }
  refreshGoalPlan();
  return true;
}
function renderGoalForm() {
  const st = sheetState, v = st.values, editing = !!st.id;
  const ok = v.name.trim() && num(v.target) > 0 && v.startDate;
  const html = `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel">Cancel</button><h2>${editing ? 'Edit goal' : 'New savings goal'}</h2><button class="save" data-action="sheet-save" ${ok ? '' : 'disabled'}>Save</button></div>
  <div class="sheet-body">
    <div class="field"><label>Name</label><div class="control"><input value="${esc(v.name)}" data-field="name" placeholder="e.g. Emergency fund, Trip to Japan" ${editing ? '' : 'autofocus'}></div></div>
    <div class="field"><label>Target</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0" value="${esc(v.target)}" data-field="target"><select data-field="currency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div></div>
    <div class="field"><label>Already saved (optional)</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0" value="${esc(v.opening)}" data-field="opening"></div><div class="hint">Money you already have for this goal, outside what this app has recorded.</div></div>
    <div class="field"><label>Counting from</label><div class="control">${icon('calendar')}<input type="date" value="${v.startDate}" data-field="startDate"></div><div class="hint">Everything you keep (income minus expenses) from this date counts towards the goal.</div></div>
    <div class="field"><label>Deadline (optional)</label><div class="control">${icon('flag')}<input type="date" value="${v.deadline}" data-field="deadline"></div>
      <div class="suggest periods" role="group" aria-label="Pick a period from today">${[3, 4, 6, 12].map((n) => `<button data-action="goal-period" data-months="${n}">${n} months</button>`).join('')}</div>
      <div class="hint">Pick a date, or a period counted from today.</div></div>
    <div class="field"><label>Your plan</label><div class="plan" id="goal-plan" role="status" aria-live="polite">${goalPlanSafe(v)}</div><div class="hint">Worked out for you from the boxes above. There is nothing to type here.</div></div>
    <div class="field"><label>Extra income you expect (optional)</label>
      <div id="inc-list">${goalIncomeHTML(v)}</div>
      <div class="inc-add">
        <div class="control"><input value="${esc(v.incName)}" data-field="incName" maxlength="60" placeholder="What is it? e.g. Bonus, new client"></div>
        <div class="inc-two"><div class="control"><input class="num" inputmode="decimal" placeholder="Amount" value="${esc(v.incAmount)}" data-field="incAmount"></div>
          <div class="control"><input type="date" value="${v.incDate}" data-field="incDate"></div></div>
        <div class="inc-two"><div class="control"><select data-field="incRepeat"><option value="Once" ${v.incRepeat === 'Once' ? 'selected' : ''}>Once</option><option value="Monthly" ${v.incRepeat === 'Monthly' ? 'selected' : ''}>Every month</option></select></div>
          <button class="btn secondary" data-action="goal-inc-add">${icon('plus')} Add</button></div>
      </div>
      <div class="hint">Your usual income is read from your last 3 months. Add only extra money you expect, like a bonus, a new client or a raise. It only feeds this plan and never changes your balance.</div></div>
    ${editing ? `<button class="btn danger block" data-action="f-delete-goal">Delete goal</button>` : ''}
  </div>`;
  paintSheet(html, st);
}
function saveGoal() {
  const st = sheetState, v = st.values;
  if (!(v.name.trim() && num(v.target) > 0 && v.startDate)) return;
  addGoalIncome(); // money typed in the boxes but not added with "Add" still counts
  const data = { name: v.name.trim(), target: num(v.target), currency: v.currency, deadline: v.deadline || null, startDate: v.startDate, opening: num(v.opening) > 0 ? num(v.opening) : 0, income: v.income };
  if (st.id) store.updateGoal(st.id, data); else store.addGoal(data);
  closeSheet(); toast('Saved');
}

// ---------- PIN lock
async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('et-pin:' + text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
let pinEntry = '';
let pinMode = null; // 'unlock' | 'set' | 'confirm' | 'disable'

function showLock(mode, title) {
  pinMode = mode; pinEntry = '';
  const el = $('#lock');
  el.classList.remove('hidden');
  el.innerHTML = `${icon('lock')}<h2>${esc(title)}</h2><div class="dots" id="pin-dots"></div><div class="err" id="pin-err"></div>
    <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-action="pin" data-value="${n}">${n}</button>`).join('')}<button class="soft" data-action="pin-cancel">${mode === 'unlock' ? '' : 'Cancel'}</button><button data-action="pin" data-value="0">0</button><button class="soft" data-action="pin-back">${icon('x')}</button></div>`;
  renderDots();
}
function hideLock() { $('#lock').classList.add('hidden'); $('#lock').innerHTML = ''; pinMode = null; ui.locked = false; }
function renderDots() { $('#pin-dots').innerHTML = Array.from({ length: Math.max(4, pinEntry.length) }, (_, i) => `<span class="${i < pinEntry.length ? 'on' : ''}"></span>`).join(''); }
async function pinPress(d) {
  if (pinEntry.length >= 6) return;
  pinEntry += d; renderDots();
  if (pinEntry.length < 4) return;
  if (pinMode === 'unlock' || pinMode === 'disable') {
    const want = store.settings.pinLen || 0; // PINs set before v3 have no stored length
    if (want && pinEntry.length < want) return;
    const h = await sha(pinEntry);
    if (h === store.settings.pinHash) {
      if (pinMode === 'disable') { store.setSetting('pinHash', null); toast('PIN removed'); }
      hideLock(); render();
    } else if (pinEntry.length === (want || 6)) {
      $('#pin-err').textContent = 'Wrong PIN, try again'; pinEntry = ''; renderDots();
    }
  }
}

// ---------- receipt viewer
function viewReceipt(blob) {
  const v = document.createElement('div');
  v.className = 'viewer';
  const url = URL.createObjectURL(blob);
  v.innerHTML = `<img src="${url}" alt="Receipt"><button class="pill-btn" aria-label="Close">${icon('x')}</button>`;
  v.addEventListener('click', () => { v.remove(); URL.revokeObjectURL(url); });
  document.body.appendChild(v);
}

// ---------- events
document.addEventListener('keydown', (e) => {
  const cell = e.target.closest?.('.hm-cell');
  if (cell && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cell.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});
document.addEventListener('click', async (e) => {
  const cell = e.target.closest('.hm-cell');
  if (cell) { const d = String(cell.dataset.day).padStart(2, '0'); showActivity({ day: `${A.keyStr(ui.insightsMonth)}-${d}` }); return; }
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const a = btn.dataset.action;
  if (OPENERS.has(a)) hideToast();
  if (a === 'go') { const t = btn.dataset.tab; if (ROOT.includes(t)) selectTab(t); else pushRoute({ kind: t }, describe(btn)); }
  else if (a === 'currency-menu') openCurrencyMenu(btn);
  else if (a === 'tx-filter-menu') {
    const f = ui.tx;
    growMenu({ trigger: btn, label: 'Filter by category', width: 272,
      items: [{ id: '', label: 'All categories', checked: !f.category, icon: icon('grid') }, ...(ui.txCategories || []).map((n) => ({ id: n, label: n, checked: f.category === n, icon: icon(catIcon(n)), style: catStyle(n) }))],
      onSelect: (it) => { ui.tx.category = it.id; render(); screenEl('transactions').querySelector('[data-action="tx-filter-menu"]')?.focus({ preventScroll: true }); } });
  }
  else if (a === 'step') {
    const delta = +btn.dataset.delta;
    const scope = btn.dataset.scope;
    const k = scope === 'ins' ? ui.insightsMonth : ui.month;
    const n = delta > 0 ? A.nextKey(k) : A.prevKey(k);
    if (scope === 'ins') ui.insightsMonth = n; else ui.month = n;
    ui.slide = delta > 0 ? 'slide-left' : 'slide-right';
    render(); setTimeout(() => { ui.slide = ''; }, 400);
  }
  else if (a === 'add') txForm();
  else if (a === 'add-income') { txForm(); $('#sheet [data-action="f-type"][data-value="Income"]')?.click(); }
  else if (a === 'tx-day') { ui.tx.day = ui.tx.day === btn.dataset.day ? '' : btn.dataset.day; render(); }
  else if (a === 'quick-add') { const t = store.transactions.find((x) => x.id === btn.dataset.id); if (t) txForm({ prefill: t }); }
  else if (a === 'edit') { const t = store.transactions.find((x) => x.id === btn.dataset.id); if (t) txForm({ tx: t }); }
  else if (a === 'show-category') showActivity({ category: btn.dataset.category });
  else if (a === 'show-income-all') showActivity({ type: 'Income' });
  else if (a === 'show-category-all') showActivity({ type: 'Expense' });
  else if (a === 'tx-type') { ui.tx.type = btn.dataset.value; render(); }
  else if (a === 'tx-clear-category') { ui.tx.category = ''; render(); }
  else if (a === 'tx-clear-day') { ui.tx.day = ''; render(); }
  else if (a === 'add-category') categoryForm();
  else if (a === 'edit-category') { const c = store.categories.find((x) => x.id === btn.dataset.id); if (c) categoryForm(c); }
  else if (a === 'add-account') accountForm();
  else if (a === 'edit-account') { const c = store.accounts.find((x) => x.id === btn.dataset.id); if (c) accountForm(c); }
  else if (a === 'add-transfer') transferForm();
  else if (a === 'view-transfer') { const t = store.transfers.find((x) => x.id === btn.dataset.id); if (t && await ask('Both account balances go back to what they were.', { title: 'Delete this transfer?' })) { store.deleteTransfer(t.id); toast('Transfer deleted'); } }
  else if (a === 'add-owed') owedForm();
  else if (a === 'edit-owed') { const d = store.owed.find((x) => x.id === btn.dataset.id); if (d) owedForm(d); }
  else if (a === 'repay-open') repayForm(btn.dataset.key);
  else if (a === 'remind') await remind(btn.dataset.key);
  else if (a === 'owed-accept') {
    const t = store.transactions.find((x) => x.id === btn.dataset.tx);
    const g = groupPeople(store.owed).find((x) => x.key === btn.dataset.key);
    if (t && g) { const r = recordRepayment(g.name, t.amount, t.currency, t.date, { txId: t.id }); if (r) toast(`${g.name.split(' ')[0]} paid back ${money(r.got, t.currency)}`, { label: 'Undo', fn: () => { store.undoRepay(r.before); toast('Undone'); } }); }
  }
  else if (a === 'owed-ignore') { store.setSetting('owedIgnore', [...(store.settings.owedIgnore || []), btn.dataset.tx]); }
  else if (a === 'f-person') { const v = sheetState.values; if (sheetState.kind === 'owed') { v.person = btn.dataset.value; renderOwedForm(); } else if (sheetState.kind === 'tx') { v.owePerson = btn.dataset.value; renderTxForm(); } }
  else if (a === 'f-owe-add') { const v = sheetState.values; v.owe = true; if (!v.oweAmount) v.oweAmount = v.amount; renderTxForm(); }
  else if (a === 'f-owe-remove') { const v = sheetState.values; v.owe = false; v.owePerson = ''; v.oweAmount = ''; renderTxForm(); }
  else if (a === 'f-delete-owed') { if (await ask('This removes the line from Who owes me. It does not change your transactions.', { title: 'Delete this?' })) { const d = store.deleteOwed(sheetState.id); closeSheet(); toast('Deleted', { label: 'Undo', fn: () => { store.restoreOwed(d); toast('Restored'); } }); } }
  else if (a === 'add-goal') goalForm();
  else if (a === 'goal-period' && sheetState?.kind === 'goal') { const d = stepDate(todayISO(), 'Monthly', +btn.dataset.months); sheetState.values.deadline = d; const i = $('#sheet [data-field="deadline"]'); if (i) i.value = d; refreshGoalPlan(); }
  else if (a === 'goal-inc-add' && sheetState?.kind === 'goal') { if (!addGoalIncome()) toast('Enter an amount and a date first'); }
  else if (a === 'goal-inc-del' && sheetState?.kind === 'goal') { sheetState.values.income.splice(+btn.dataset.i, 1); const list = $('#inc-list'); if (list) list.innerHTML = goalIncomeHTML(sheetState.values); refreshGoalPlan(); }
  else if (a === 'edit-goal') { const g = store.goals.find((x) => x.id === btn.dataset.id); if (g) goalForm(g); }
  else if (a === 'sheet-cancel') closeSheet();
  else if (a === 'sheet-save') {
    const st = sheetState;
    if (!st || st.saving) return; // a second tap must not save twice
    st.saving = true;
    const k = st.kind;
    if (k === 'tx') await saveTx(); else if (k === 'cat') saveCategory(); else if (k === 'acc') saveAccount(); else if (k === 'transfer') saveTransfer(); else if (k === 'goal') saveGoal(); else if (k === 'owed') saveOwed(); else if (k === 'repay') saveRepay();
    if ($('#sheet').classList.contains('show')) st.saving = false; // nothing was saved, the sheet is still open
  }
  else if (a === 'f-type') { const v = sheetState.values; if (v.type !== btn.dataset.value) { v.type = btn.dataset.value; v.category = store.categoryNames(v.type)[0] || ''; v.splits = []; v.auto = null; v.catTouched = false; } renderTxForm(); autoFill(sheetState.values); }
  else if (a === 'f-ctype') { sheetState.values.type = btn.dataset.value; renderCategoryForm(); }
  else if (a === 'f-suggest') { sheetState.values.desc = btn.dataset.value; renderTxForm(); autoFill(sheetState.values); }
  else if (a === 'f-split-add') { const v = sheetState.values; if (!v.splits.length) v.splits.push({ category: v.category, amount: v.amount }); v.splits.push({ category: store.categoryNames(v.type)[0] || '', amount: '' }); renderTxForm(); }
  else if (a === 'f-split-remove') { const v = sheetState.values; v.splits.splice(+btn.dataset.i, 1); if (v.splits.length === 1) v.splits = []; renderTxForm(); }
  else if (a === 'f-receipt-add') $('#file-receipt').click();
  else if (a === 'f-receipt-remove') { sheetState.receipt = null; sheetState.receiptChanged = true; paintReceipt(); }
  else if (a === 'view-receipt') { if (sheetState?.receipt) viewReceipt(sheetState.receipt); }
  else if (a === 'f-delete') {
    if (await ask('Delete this transaction?')) {
      const id = sheetState.id;
      const item = store.deleteTransaction(id);
      closeSheet();
      toast('Deleted', { label: 'Undo', fn: () => { store.restoreTransaction(item); toast('Restored'); } });
      if (item?.receipt) setTimeout(() => { if (!store.transactions.some((t) => t.id === id)) deleteReceipt(id); }, 7000);
    }
  }
  else if (a === 'toast-action') { const fn = toast.fn; toast.fn = null; $('#toast').classList.remove('show'); if (fn) fn(); }
  else if (a === 'f-repeat-today') { const t = store.transactions.find((x) => x.id === sheetState.id); if (t) { store.addTransaction({ type: t.type, category: t.category, amount: t.amount, desc: t.desc, currency: t.currency, date: todayISO(), account: t.account, tags: t.tags }); closeSheet(); toast('Added again for today'); } }
  else if (a === 'f-delete-category') { const c = store.categories.find((x) => x.id === sheetState.id); if (c && await ask(`Transactions already filed under "${c.name}" keep the name. You just won't be able to pick it for new ones.`, { title: 'Delete this category?' })) { store.deleteCategory(c.id); closeSheet(); toast('Deleted'); } }
  else if (a === 'f-delete-account') { const c = store.accounts.find((x) => x.id === sheetState.id); if (c && await ask('Transactions keep their details; they just stop pointing at this account. Transfers to or from it are removed.', { title: `Delete ${c.name}?` })) { store.deleteAccount(c.id); closeSheet(); toast('Deleted'); } }
  else if (a === 'f-delete-goal') { if (await ask('Delete this goal?')) { store.deleteGoal(sheetState.id); closeSheet(); toast('Deleted'); } }
  else if (a === 'toggle-rule') { const r = store.rules.find((x) => x.id === btn.dataset.id); if (r) { if (r.active) store.updateRule(r.id, { active: false }); else store.updateRule(r.id, { active: true, startDate: todayISO(), occurrences: 0 }); } }
  else if (a === 'delete-rule') { if (await ask('Transactions already added are kept.', { title: 'Delete this recurring rule?' })) store.deleteRule(btn.dataset.id); }
  else if (a === 'make-rule') {
    const d = btn.dataset;
    // start one period after the last payment so nothing is recorded twice
    store.addRule({ type: 'Expense', category: d.category, amount: +d.amount, desc: d.desc, currency: d.currency, frequency: d.frequency, startDate: d.last });
    toast(`${d.desc} will be added ${d.frequency.toLowerCase()}`);
  }
  else if (a === 'export-csv') { if (await confirmPlain('spreadsheet')) download(`ExpenseTracker-${todayISO()}.csv`, exportCSV(store.transactions), 'text/csv'); }
  else if (a === 'export-xlsx') { if (await confirmPlain('Excel file')) download(`ExpenseTracker-${todayISO()}.xlsx`, buildExcel()); }
  else if (a === 'export-backup') await saveBackup();
  else if (a === 'save-damaged') {
    const raw = store.damagedCopy();
    if (!raw) { await notify('There is no damaged copy to save.', 'Saved data'); return; }
    download(`ExpenseTracker-damaged-copy-${todayISO()}.json`, raw, 'application/json');
    if (!store.blocked) store.markDamagedSaved();
    render();
  }
  else if (a === 'dismiss-damaged') { ui.hideRecovery = true; render(); }
  else if (a === 'start-fresh') {
    if (await ask('The app will start empty. The damaged data is replaced. Only do this after you saved a copy.', { title: 'Start fresh?', confirmText: 'Start fresh' })) { store.startFresh(); store.clearDamaged(); catIndex = null; render(); }
  }
  else if (a === 'import-open') openImport();
  else if (a === 'undo-import') {
    const im = store.imports.find((x) => x.id === btn.dataset.id);
    if (im && await ask(`This removes the ${im.count} transactions that came from this import, and nothing else. The names you taught me are kept.`, { title: 'Undo this import?', confirmText: 'Undo import' })) { const n = store.undoImport(im.id); catIndex = null; ui.pickedInitial = false; toast(`Removed ${n} transactions`); }
  }
  else if (a === 'import-backup') $('#file-json').click();
  else if (a === 'erase') { if (await ask('Every transaction, in every currency, is removed from this phone. Categories and Who owes me are kept. This cannot be undone.', { title: 'Erase all transactions?', confirmText: 'Erase' })) { store.eraseAllTransactions(); catIndex = null; toast('All transactions erased'); } }
  else if (a === 'open-report') pushRoute({ kind: 'report', key: btn.dataset.key }, describe(btn));
  else if (a === 'open-year') pushRoute({ kind: 'year', year: +btn.dataset.year }, describe(btn));
  else if (a === 'close-report') stack.pop();
  else if (a === 'print-report') window.print();
  else if (a === 'dismiss-report-banner') { const seen = store.settings.reportsSeen || []; seen.push(btn.dataset.key); store.setSetting('reportsSeen', seen); }
  else if (a === 'open-report-banner') { const seen = store.settings.reportsSeen || []; seen.push(btn.dataset.key); store.state.settings.reportsSeen = seen; const [y, m] = btn.dataset.key.split('-').map(Number); ui.insightsMonth = { year: y, month: m }; store.commit(); pushRoute({ kind: 'report', key: btn.dataset.key }, describe(btn)); }
  else if (a === 'dismiss-backup-banner') store.setSetting('lastBackupPrompt', Date.now());
  else if (a === 'pin') await pinPress(btn.dataset.value);
  else if (a === 'pin-back') { pinEntry = pinEntry.slice(0, -1); renderDots(); }
  else if (a === 'pin-cancel') { if (pinMode !== 'unlock') { hideLock(); render(); } }
});

let descTimer = null;
document.addEventListener('input', (e) => {
  const el = e.target;
  // the glass slider changes the look while it moves; the choice is saved when it is let go (the change event)
  if (el.dataset.action === 'set-glass-level') { document.documentElement.style.setProperty('--gl', String(el.value / 100)); el.setAttribute('aria-valuetext', `${el.value}% tinted`); return; }
  if (el.dataset.split && sheetState?.kind === 'tx') {
    const s = sheetState.values.splits[+el.dataset.i]; if (s) s[el.dataset.split] = el.value;
    const save = $('#sheet .save'); if (save) save.disabled = !canSaveTx(sheetState.values);
    const hint = el.closest('.field')?.querySelector('.hint');
    if (hint) { const v = sheetState.values; const rem = (num(v.amount) || 0) - v.splits.reduce((a, x) => a + (num(x.amount) || 0), 0); hint.className = 'hint' + (Math.abs(rem) > 0.004 ? ' warn' : ''); hint.textContent = Math.abs(rem) > 0.004 ? `${money(Math.abs(rem), v.currency)} ${rem > 0 ? 'still to assign' : 'too much'} — the parts must add up to the amount above` : 'Parts add up. The category above is ignored.'; }
    return;
  }
  if (el.dataset.field && sheetState) {
    sheetState.values[el.dataset.field] = el.value;
    if (el.dataset.field === 'desc' && sheetState.kind === 'tx') {
      const box = el.closest('.field').querySelector('.suggest'); const s = suggestionsFor(sheetState.values); if (box) box.innerHTML = s.map((x) => `<button data-action="f-suggest" data-value="${esc(x)}">${esc(x)}</button>`).join('');
      clearTimeout(descTimer); descTimer = setTimeout(() => { if (sheetState?.kind === 'tx') autoFill(sheetState.values); }, 250);
    }
    if (sheetState.kind === 'goal' && GOAL_PLAN_FIELDS.has(el.dataset.field)) refreshGoalPlan();
    const save = $('#sheet .save');
    if (save) {
      const k = sheetState.kind, v = sheetState.values;
      save.disabled = k === 'tx' ? !canSaveTx(v) : k === 'cat' || k === 'acc' ? !(v.name || '').trim() : k === 'goal' ? !(v.name.trim() && num(v.target) > 0 && v.startDate) : k === 'transfer' ? !(v.from && v.to && v.from !== v.to && num(v.amount) > 0) : k === 'owed' ? !canSaveOwed(v) : k === 'repay' ? !(num(v.amount) > 0) : save.disabled;
    }
  }
  if (sheetState?.kind === 'repay' && el.dataset.field === 'amount') { const h = $('#repay-hint'); if (h) h.textContent = repayHint(sheetState.values); }
  if (sheetState?.kind === 'tx' && (el.dataset.field === 'owePerson' || el.dataset.field === 'oweAmount')) { const h = el.closest('.field').querySelector('.hint'); const v = sheetState.values; if (h) h.textContent = v.owePerson.trim() && num(v.oweAmount) > 0 ? `${v.owePerson.trim().split(' ')[0]} will show under Who owes me, for ${money(num(v.oweAmount), v.currency)}.` : 'Enter the name and how much they owe you.'; }
  if (el.dataset.action === 'tx-search') { ui.tx.search = el.value; renderList(); }
});

// Inline checks in the transaction form. They use the same rules as canSaveTx and only explain, next to the field,
// why Save is still greyed out. A field is checked once the person has left it, then live as they fix it.
function showTxErrors() {
  if (sheetState?.kind !== 'tx') return;
  const v = sheetState.values;
  const set = (id, input, msg) => {
    const box = document.getElementById(id), el = document.getElementById(input);
    if (!box || !el) return;
    const show = el.dataset.touched && msg ? msg : '';
    if (box.textContent !== show) box.textContent = show;
    el.setAttribute('aria-invalid', show ? 'true' : 'false');
    box.closest('.field')?.classList.toggle('invalid', !!show);
  };
  set('err-amount', 'f-amount', num(v.amount) > 0 ? '' : String(v.amount || '').trim() ? 'Enter an amount above 0' : 'Enter the amount');
  set('err-date', 'f-date', v.date ? '' : 'Choose a date');
}
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (sheetState?.kind === 'tx' && (el.id === 'f-amount' || el.id === 'f-date')) { el.dataset.touched = '1'; showTxErrors(); }
});
document.addEventListener('input', (e) => { if (sheetState?.kind === 'tx' && e.target.closest?.('#sheet')) showTxErrors(); });

document.addEventListener('change', async (e) => {
  const el = e.target;
  const a = el.dataset.action;
  if (el.dataset.split && sheetState?.kind === 'tx') { const s = sheetState.values.splits[+el.dataset.i]; if (s) s[el.dataset.split] = el.value; return; }
  if (el.dataset.field && sheetState) {
    sheetState.values[el.dataset.field] = el.value;
    const k = sheetState.kind;
    if (k === 'goal' && GOAL_PLAN_FIELDS.has(el.dataset.field)) refreshGoalPlan();
    if (k === 'tx') {
      if (el.dataset.field === 'category') { sheetState.values.catTouched = true; sheetState.values.auto = null; const h = $('#auto-hint'); if (h) h.innerHTML = ''; }
      if (['repeat', 'currency'].includes(el.dataset.field)) renderTxForm();
    }
    if (k === 'transfer' && ['from', 'to'].includes(el.dataset.field)) renderTransferForm();
    if (k === 'repay' && el.dataset.field === 'currency') { const g = groupPeople(store.owed).find((x) => personKey(x.name) === personKey(sheetState.values.person)); if (g && g.totals[el.value]) sheetState.values.amount = String(g.totals[el.value]); renderRepayForm(); }
  }
  if (a === 'set-currency') {
    if (el.value === 'ALL') store.setSetting('showAll', true);
    else { store.state.settings.showAll = false; store.setSetting('currency', el.value); }
    ui.pickedInitial = false;
  }
  else if (a === 'set-currency-default') store.setSetting('currency', el.value);
  else if (a === 'set-home') { store.state.settings.homeCurrency = el.value || null; if (!el.value) store.state.settings.showAll = false; store.commit(); if (el.value) refreshRates(true).then((ok) => { if (ok) render(); }); }
  else if (a === 'pick-month') { const [y, m] = el.value.split('-').map(Number); if (y && m) { if (el.dataset.scope === 'ins') ui.insightsMonth = { year: y, month: m }; else ui.month = { year: y, month: m }; render(); } }
  else if (a === 'f-record') { if (sheetState) sheetState.values.record = el.checked; }
  else if (a === 'toggle-reports') store.setSetting('reportsEnabled', el.checked);
  else if (a === 'set-theme') { store.setSetting('theme', el.value); applyTheme(); }
  else if (a === 'set-look') { store.setSetting('look', LOOKS.includes(el.value) ? el.value : 'indigo'); applyTheme(); }
  else if (a === 'set-glass') { store.setSetting('glass', el.checked); applyTheme(); }
  else if (a === 'set-glass-level') { store.setSetting('glassLevel', Math.max(0, Math.min(100, Math.round(+el.value) || 0))); applyTheme(); }
  else if (a === 'toggle-rollover') store.setSetting('budgetRollover', el.checked);
  else if (a === 'set-report-day') store.setSetting('reportDay', +el.value);
  else if (a === 'toggle-encrypt') { await toggleEncryption(el); }
  else if (a === 'toggle-pin') { if (el.checked) setPinFlow(); else showLock('disable', 'Enter your PIN to turn it off'); }
  else if (el.id === 'file-receipt' && el.files[0] && sheetState?.kind === 'tx') {
    const file = el.files[0]; el.value = '';
    try { sheetState.receipt = await shrinkImage(file); sheetState.receiptChanged = true; paintReceipt(); }
    catch (err) { await notify(err.message || 'Could not read the photo.', 'Receipt'); }
  }
  else if (el.id === 'file-json' && el.files[0]) {
    const raw = await readFile(el.files[0]); el.value = '';
    try {
      const text = await readBackupText(raw);
      if (text === null) return;
      const r = store.restoreBackup(text); catIndex = null; adoptCurrency(); ui.pickedInitial = false; render();
      const n = await importReceipts(r.receipts);
      const left = r.skipped ? ` ${r.skipped} damaged ${r.skipped === 1 ? 'row was' : 'rows were'} left out.` : '';
      const pl = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      await notify(`Restored ${pl(r.transactions, 'transaction', 'transactions')}, ${pl(r.categories, 'category', 'categories')} and ${pl(r.rules, 'recurring rule', 'recurring rules')}${n ? ` and ${pl(n, 'receipt photo', 'receipt photos')}` : ''}.${left}`, 'Restore');
    } catch (err) { await notify(err.message || 'That file is not an Expense Tracker backup.', 'Restore'); }
  }
});

async function toggleEncryption(el) {
  if (el.checked) {
    const ok = await ask('Your data on this phone will be scrambled with a passphrase you choose, and you will type it every time you open the app. If you forget it, nobody can get your data back, not even me. Save a backup first so you are never locked out of your own records.', { title: 'Lock your saved data?', confirmText: 'Choose a passphrase', danger: false });
    if (!ok) { render(); return; }
    let key = null;
    const pw = await askPassword({
      title: 'Choose a passphrase', message: 'At least 8 characters. Write it down somewhere safe.', confirmText: 'Lock my data', again: true,
      check: async (p) => { try { key = await store.enableEncryption(p); return null; } catch (e) { return e.message || 'Could not lock the data.'; } },
    });
    if (pw === null) { render(); return; }
    setReceiptKey(key);
    try { await convertReceipts(key); } catch (e) { console.error('Receipts not locked', e); await notify('Your data is locked, but some receipt photos could not be. They are still safe on this phone.', 'Passphrase'); }
    toast('Saved data is locked'); render();
  } else {
    if (!(await ask('The data on this phone will be stored in plain form again, as it was before. You will not be asked for the passphrase any more.', { title: 'Remove the passphrase?', confirmText: 'Remove it', danger: false }))) { render(); return; }
    await store.disableEncryption();
    try { await convertReceipts(null); } catch (e) { console.error('Receipts not unlocked', e); }
    toast('Passphrase removed'); render();
  }
}

// Shown before anything else when saved data is locked.
function passphraseGate() {
  return new Promise((resolve) => {
    const el = $('#lock');
    el.classList.remove('hidden');
    el.innerHTML = `${icon('lock')}<h2>Enter your passphrase</h2>
      <input id="gate-pw" class="gate-input" type="password" placeholder="Passphrase" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false">
      <div class="err" id="gate-err" role="alert"></div>
      <button class="btn primary" id="gate-go">Unlock</button>
      <button class="gate-forgot" id="gate-forgot">I forgot it</button>`;
    const pw = $('#gate-pw'), err = $('#gate-err'), go = $('#gate-go');
    pw.focus();
    let busy = false;
    const open = async () => {
      if (busy || !pw.value) return;
      busy = true; go.disabled = true; err.textContent = 'Unlocking…';
      await new Promise((r) => setTimeout(r, 30));
      try {
        const key = await store.unlock(pw.value);
        setReceiptKey(key);
        el.classList.add('hidden'); el.innerHTML = '';
        resolve();
      } catch (e) {
        busy = false; go.disabled = false;
        err.textContent = e && e.wrong ? 'That passphrase is not right.' : (e && e.message) || 'Could not unlock.';
        pw.select();
      }
    };
    go.addEventListener('click', open);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    $('#gate-forgot').addEventListener('click', async () => {
      if (busy) return;
      const yes = await ask('A forgotten passphrase cannot be recovered by anyone. If you have a backup file, you can erase the locked data on this phone and restore the backup. This removes everything stored here, receipt photos included.', { title: 'Erase and start over?', confirmText: 'Erase everything here' });
      if (!yes) return;
      store.eraseLocked(); await clearReceipts();
      el.classList.add('hidden'); el.innerHTML = '';
      resolve();
    });
  });
}

function setPinFlow() {
  showLock('set', 'Choose a 4–6 digit PIN');
  let first = '';
  const handler = async (e) => {
    const b = e.target.closest('[data-action="pin"]'); const done = e.target.closest('[data-action="pin-done"]');
    if (!b && !done) return;
    e.stopImmediatePropagation();
    if (b) { if (pinEntry.length < 6) { pinEntry += b.dataset.value; renderDots(); } if (pinEntry.length >= 4) $('#pin-done')?.classList.remove('hidden'); }
    if (done) {
      if (!first) { first = pinEntry; pinEntry = ''; $('#lock h2').textContent = 'Enter it again'; renderDots(); $('#pin-done').classList.add('hidden'); }
      else if (first === pinEntry) { store.state.settings.pinLen = first.length; store.setSetting('pinHash', await sha(first)); document.removeEventListener('click', handler, true); hideLock(); toast('PIN set'); render(); }
      else { $('#pin-err').textContent = 'The PINs did not match'; first = ''; pinEntry = ''; $('#lock h2').textContent = 'Choose a 4–6 digit PIN'; renderDots(); }
    }
  };
  document.addEventListener('click', handler, true);
  const cancel = $('#lock [data-action="pin-cancel"]');
  cancel.addEventListener('click', () => { document.removeEventListener('click', handler, true); render(); }, { once: true });
  $('#lock .keypad').insertAdjacentHTML('afterend', `<button id="pin-done" class="btn primary hidden" data-action="pin-done">Use this PIN</button>`);
}

function readFile(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); }); }

function buildExcel() {
  const accName = (id) => (store.accounts.find((a) => a.id === id) || {}).name || '';
  const sorted = [...store.transactions].sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));
  const months = new Map();
  for (const t of sorted) {
    const k = t.date.slice(0, 7) + ' ' + t.currency;
    const v = months.get(k) || { month: t.date.slice(0, 7), currency: t.currency, income: 0, expense: 0, count: 0 };
    if (t.type === 'Income') v.income += t.amount; else v.expense += t.amount;
    v.count += 1; months.set(k, v);
  }
  const overview = [...months.values()].map((v) => [v.month, v.currency, v.income, v.expense, v.income - v.expense, v.count]);
  return buildWorkbook([
    { name: 'Overview', columns: [{ title: 'Month', width: 12 }, { title: 'Currency', width: 10 }, { title: 'Income', width: 14, style: 'money' }, { title: 'Expense', width: 14, style: 'money' }, { title: 'Left over', width: 14, style: 'money' }, { title: 'Transactions', width: 13, style: 'int' }], rows: overview },
    { name: 'Transactions', columns: [{ title: 'Date', width: 12, style: 'date' }, { title: 'Time', width: 8 }, { title: 'Type', width: 10 }, { title: 'Category', width: 20 }, { title: 'Amount', width: 13, style: 'money' }, { title: 'Currency', width: 10 }, { title: 'Description', width: 40 }, { title: 'Tags', width: 18 }, { title: 'Account', width: 14 }],
      rows: sorted.map((t) => [excelDate(t.date), t.time || '', t.type, t.category, t.amount, t.currency, t.desc || '', (t.tags || []).join(', '), accName(t.account)]) },
    { name: 'Categories', columns: [{ title: 'Category', width: 24 }, { title: 'Type', width: 10 }, { title: 'Monthly budget', width: 16, style: 'money' }, { title: 'Currency', width: 10 }], rows: store.categories.map((c) => [c.name, c.type, c.budget || '', c.budget ? c.budgetCurrency : '']) },
  ]);
}

// Spreadsheets cannot be locked from here, so the person is told before the file exists.
function confirmPlain(kind) {
  return ask(`This ${kind} is not protected. Anyone who gets it can read every amount and description. Keep it somewhere private, and do not send it to people you do not trust.`, { title: 'Save without a password?', confirmText: 'Save the file', danger: false });
}

async function saveBackup() {
  let how = 'protected';
  if (vaultAvailable()) {
    how = await dialog({
      title: 'Save a backup',
      message: 'A backup holds every amount, description and receipt photo. A plain file can be opened by anyone who gets it. A protected file needs a password that you choose. If you forget the password, nobody can open the file, including me.',
      stack: true,
      buttons: [{ label: 'Protect it with a password', value: 'protected', primary: true }, { label: 'Save a plain file', value: 'plain' }, { label: 'Cancel', value: false }],
    });
  } else {
    how = 'plain';
    if (!(await confirmPlain('backup'))) how = false;
  }
  if (!how) return;
  let pw = null;
  if (how === 'protected') {
    pw = await askPassword({ title: 'Choose a password', message: 'Write it down somewhere safe. It cannot be recovered.', confirmText: 'Save backup', again: true });
    if (!pw) return;
  }
  toast(pw ? 'Locking the backup…' : 'Preparing the backup…');
  const ids = await receiptIds();
  const receipts = await exportReceipts(ids);
  const json = store.exportBackup(receipts);
  if (!pw) { download(`ExpenseTracker-backup-${todayISO()}.json`, json, 'application/json'); return; }
  const envelope = await sealText(json, pw);
  download(`ExpenseTracker-backup-${todayISO()}-protected.json`, JSON.stringify({ app: 'Expense Tracker', ...envelope }), 'application/json');
}

// Reads a backup file as text, asking for the password first when the file is protected.
async function readBackupText(text) {
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { return text; } // restoreBackup explains an unreadable file
  if (!looksEncrypted(parsed)) return text;
  let opened = null;
  const pw = await askPassword({
    title: 'This backup has a password', message: 'Type the password you chose when you saved it.', confirmText: 'Open it',
    check: async (p) => { try { opened = await openText(parsed, p); return null; } catch (e) { return e.wrong ? 'That password is not right. Try again.' : 'This backup could not be opened.'; } },
  });
  return pw === null ? null : opened;
}

function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  store.setSetting('lastExport', Date.now());
  toast(onIOS ? 'Use "Save to Files" to keep it in iCloud Drive' : 'Saved. Look in your Downloads folder');
}

// swipe on the hero to change month
let touch = null;
document.addEventListener('touchstart', (e) => { const h = e.target.closest('[data-swipe="month"]'); touch = h ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y; touch = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { ui.month = dx < 0 ? A.nextKey(ui.month) : A.prevKey(ui.month); ui.slide = dx < 0 ? 'slide-left' : 'slide-right'; render(); setTimeout(() => { ui.slide = ''; }, 400); }
}, { passive: true });

// ---------- banners
function banners() {
  const st = store.settings;
  let out = '';
  if (store.blocked) {
    out += `<div class="banner warn">${icon('shield')}<div class="txt">Your saved data could not be read, and there is no room to keep a copy. Nothing new is being saved, so the original stays untouched. Save a copy to a file first.</div><button data-action="save-damaged">Save a copy</button><button data-action="start-fresh">Start fresh</button></div>`;
  } else if (store.recovery && !ui.hideRecovery) {
    out += `<div class="banner warn">${icon('shield')}<div class="txt">Your saved data could not be read, so the app started empty. A copy of the damaged data was kept. Save it to a file in case it can be fixed.</div><button data-action="save-damaged">Save a copy</button><button class="muted" aria-label="Dismiss" data-action="dismiss-damaged">${icon('x')}</button></div>`;
  }
  if (st.reportsEnabled) {
    const d = new Date();
    if (d.getDate() >= st.reportDay) {
      const key = A.prevKey(A.currentKey());
      const ks = A.keyStr(key);
      const hasData = ledger().some((t) => A.inMonth(t, key));
      if (hasData && !(st.reportsSeen || []).includes(ks)) out += `<div class="banner">${icon('doc')}<div class="txt">Your ${esc(A.keyTitle(key))} report is ready.</div><button data-action="open-report-banner" data-key="${ks}">View</button><button class="muted" aria-label="Dismiss" data-action="dismiss-report-banner" data-key="${ks}">${icon('x')}</button></div>`;
    }
  }
  const days = 30 * 86400000;
  const last = Math.max(st.lastExport || 0, st.lastBackupPrompt || 0);
  if (store.transactions.length > 0 && Date.now() - last > days && (st.lastExport || store.transactions.length > 20)) {
    out += `<div class="banner">${icon('shield')}<div class="txt">It's been a while since your last backup. Save one to ${onIOS ? 'Files or iCloud Drive' : 'your Downloads folder or a cloud drive'}.</div><button data-action="go" data-tab="data">Backup</button><button class="muted" aria-label="Dismiss" data-action="dismiss-backup-banner">${icon('x')}</button></div>`;
  }
  return out;
}

// ---------- render
// The app shell: four section screens (each keeps its own scroll position), a floating pill to move between them, and a
// stack of screens pushed on top. render() redraws whatever is on top; covered screens are redrawn when they are revealed.
const screenEl = (tab) => document.getElementById(`screen-${tab}`);
const stale = new Set(ROOT);
let pill = null, stack = null;

function renderList() {
  const screen = screenEl('transactions')?.querySelector('.screen');
  if (!screen || ui.tab !== 'transactions') return;
  const temp = document.createElement('div'); temp.innerHTML = renderTransactions();
  const newList = temp.querySelector('.list'), newNote = temp.querySelector('.footer-note');
  screen.querySelector('.list').replaceWith(newList);
  screen.querySelector('.footer-note').replaceWith(newNote);
}

// Keep the focused control and the scroll position of inner scrollers across a redraw.
function keepState(container, paint) {
  const a = document.activeElement;
  const focus = a && container.contains(a) && a !== container ? (a.id ? `#${CSS.escape(a.id)}` : describe(a).sel) : null;
  const sel = a && a.id === 'entry-text' ? { start: a.selectionStart, end: a.selectionEnd } : null;
  const scrolls = new Map([...container.querySelectorAll('[data-keep-scroll]')].map((el) => [el.dataset.keepScroll, [el.scrollTop, el.scrollLeft]]));
  paint();
  for (const el of container.querySelectorAll('[data-keep-scroll]')) if (scrolls.has(el.dataset.keepScroll)) [el.scrollTop, el.scrollLeft] = scrolls.get(el.dataset.keepScroll);
  if (focus) {
    const el = container.querySelector(focus);
    if (el) { el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(sel.start, sel.end); } catch { /* not a text field */ } }
  }
}

// The highlight of a segmented switch slides from the old option to the new one.
const segMemory = new Map();
function slideSegs(root) {
  for (const seg of root.querySelectorAll('.seg[data-seg]')) {
    const i = +seg.dataset.i, prev = segMemory.get(seg.dataset.seg);
    segMemory.set(seg.dataset.seg, i);
    const ind = seg.querySelector('.seg-ind');
    if (ind && prev !== undefined && prev !== i && !reduceMotion()) ind.animate([{ transform: `translateX(${prev * 100}%)` }, { transform: `translateX(${i * 100}%)` }], { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
  }
}

function renderTab(tab) {
  const sc = screenEl(tab);
  if (!sc) return;
  const screens = { dashboard: renderDashboard, insights: renderInsights, transactions: renderTransactions, settings: renderSettings };
  let html = screens[tab]();
  const b = banners();
  if (b) html = html.replace('<div class="screen">', `<div class="screen"><div class="stack">${b}</div>`);
  // entrance animations (bars filling, columns growing) play when a section or month opens, not on every small update
  const enterKey = `${tab}|${A.keyStr(ui.month)}|${A.keyStr(ui.insightsMonth)}`;
  if (sc._enterKey !== enterKey) { sc.dataset.enter = ''; clearTimeout(sc._enterT); sc._enterT = setTimeout(() => { delete sc.dataset.enter; }, 900); }
  sc._enterKey = enterKey;
  keepState(sc, () => { sc.innerHTML = html; });
  stale.delete(tab);
  bindTitle(sc);
  if (tab === 'insights') bindSwipeTabs(sc, { index: ui.insightsPage, onIndex: (i) => { ui.insightsPage = i; } });
  if (tab === 'dashboard') bindCarousel(sc.querySelector('.wcards'), sc.querySelector('.wdots'));
  slideSegs(sc);
}

function render() {
  if (!screenEl(ui.tab)) return;
  for (const t of ROOT) stale.add(t);
  if (stack && stack.depth) { keepState(stack.top().el, () => stack.refresh()); slideSegs(stack.top().el); }
  else renderTab(ui.tab);
  rollNumbers();
}

// Choose a section from the pill. Choosing the one you are on scrolls it back to the top.
function selectTab(tab, { top = false } = {}) {
  if (stack?.depth) stack.clear();
  const sc = screenEl(tab);
  if (tab === ui.tab) {
    if (stale.has(tab)) renderTab(tab);
    const scroller = tab === 'insights' ? sc.querySelector('.page[aria-labelledby="stab-' + ui.insightsPage + '"]') : sc;
    scroller?.scrollTo({ top: 0, behavior: reduceMotion() || top ? 'instant' : 'smooth' });
    return;
  }
  const old = screenEl(ui.tab);
  ui.tab = tab;
  if (stale.has(tab)) renderTab(tab);
  if (top) sc.scrollTop = 0;
  old.hidden = true; sc.hidden = false;
  // sections sit side by side, so they swap with a short fade rather than travelling
  if (!reduceMotion()) sc.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
  pill.select(tab); pill.resetLatch();
  rollNumbers();
}

// Activity, filtered: used by category rows, the calendar and the "see all" links.
function showActivity(filter) {
  ui.tx = { search: '', type: 'All', category: '', day: '', ...filter };
  stale.add('transactions');
  selectTab('transactions', { top: true });
}

// Screens that open on top of a section.
function renderRoute(r) {
  if (r.kind === 'categories') return renderCategories();
  if (r.kind === 'owed') return renderOwed();
  if (r.kind === 'report') return renderReport({ year: +r.key.slice(0, 4), month: +r.key.slice(5, 7) });
  if (r.kind === 'year') return renderYear(r.year);
  return SECTIONS[r.kind]();
}
function pushRoute(route, opener) {
  stack.push(route, opener);
  const el = stack.top().el;
  bindTitle(el); slideSegs(el); rollNumbers();
}

store.subscribe(() => { catIndex = null; if (!sheetState) renderAnimated(); });

function applyTheme() {
  const r = document.documentElement, look = lookOf();
  r.removeAttribute('data-theme'); // the old light / dark choice is kept in the data but no longer used
  if (look === 'indigo') r.removeAttribute('data-look'); else r.dataset.look = look;
  r.toggleAttribute('data-vivid', VIVID.includes(look));
  // Glass (iOS 27 Liquid Glass) over any theme; --gl runs from 0, the clearest, to 1, the most tinted
  r.toggleAttribute('data-glass', glassOn());
  r.style.setProperty('--gl', String(glassLevel() / 100));
  try { localStorage.setItem(GLASS_KEY, JSON.stringify({ on: glassOn(), level: glassLevel() })); } catch { /* only saves a flash of the flat look at start */ }
  for (const build of lenses) build();
  // the browser bar takes the page colour; a light page needs dark clock and battery icons on an iPhone (read again the next time the app is opened)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAPER[look]);
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute('content', look === 'cobalt' ? 'default' : 'black-translucent');
}

// A link to a report (#report-2026-11) or a year (#year-2026) opens it on top of Insights.
function routeFromHash() {
  let m = location.hash.match(/^#report-(\d{4})-(\d{2})$/);
  if (m) { ui.insightsMonth = { year: +m[1], month: +m[2] }; return { kind: 'report', key: `${m[1]}-${m[2]}` }; }
  m = location.hash.match(/^#year-(\d{4})$/);
  if (m) return { kind: 'year', year: +m[1] };
  return null;
}

// The + button: a tap adds an expense; holding it (or right-click, Shift+F10) grows the other ways to add out of it (N8).
function openAddMenu({ focus = true } = {}) {
  const fab = $('#fab');
  return growMenu({ trigger: fab, label: 'Add', focus, width: 284, items: [
    { id: 'expense', label: 'Expense', icon: icon('arrowOut') },
    { id: 'income', label: 'Income', icon: icon('arrowIn') },
    ...(store.accounts.length >= 2 ? [{ id: 'transfer', label: 'Move between accounts', icon: icon('swap') }] : []),
    { id: 'owed', label: 'Someone owes me', icon: icon('people') },
    { divider: true },
    { id: 'statement', label: 'Add a bank statement', icon: icon('import') },
  ], onSelect: (it) => {
    lastTrigger = describe(fab);
    if (it.id === 'expense') txForm();
    else if (it.id === 'income') { txForm(); $('#sheet [data-action="f-type"][data-value="Income"]')?.click(); }
    else if (it.id === 'transfer') transferForm();
    else if (it.id === 'owed') owedForm();
    else if (it.id === 'statement') openImport();
  } });
}

function init() {
  if (!store.settings.lastBackupPrompt) store.state.settings.lastBackupPrompt = Date.now();
  const added = processRecurring();
  if (added) setTimeout(() => toast(`${added} recurring ${added === 1 ? 'transaction' : 'transactions'} added`), 600);
  // the shell: four section screens, the floating pill, the + button and the stack of pushed screens
  $('#app').innerHTML = ROOT.map((t) => `<section class="tab-screen" id="screen-${t}" data-screen="${t}" aria-label="${ROOT_LABEL[t]}" ${t === ui.tab ? '' : 'hidden'}></section>`).join('');
  $('#tabbar').innerHTML = `<div class="brand" aria-hidden="true">${icon('wallet')}<span>Expense tracker</span></div><div class="pill-row"><span class="pill-ind" aria-hidden="true"></span>${[['dashboard', 'home'], ['transactions', 'activity'], ['insights', 'insights'], ['settings', 'more']].map(([t, ic]) => `<button type="button" class="pill-tab" data-action="go" data-tab="${t}" data-tabbtn="${t}">${tabIcon(ic)}<span class="pill-label">${ROOT_LABEL[t]}</span></button>`).join('')}</div>`;
  const fab = $('#fab');
  fab.innerHTML = `<span class="fab-ic">${icon('plus')}</span><span class="fab-label">Add transaction</span>`;
  holdForShortcuts(fab, openAddMenu);
  pill = new Pill($('#tabbar'));
  pill.select(ui.tab, { instant: true });
  // Glass: with it on, the bar and the + button bend what is behind their edges (where the browser can)
  const blur = 'blur(var(--gblur)) saturate(1.8)'; // the slider's blur, after the lens
  lenses = [addLens($('#tabbar'), { blur, when: () => glassOn() && !window.matchMedia(WIDE).matches }), addLens($('#fab'), { bezel: 14, scale: 34, blur, when: glassOn })];
  stack = new Stack({
    host: $('#stack'), root: $('#root'), render: renderRoute, rootTitle: () => ROOT_LABEL[ui.tab],
    onChange: (depth, revealing) => {
      if (revealing && stale.has(ui.tab)) renderTab(ui.tab);
      const covered = depth > 0 && !window.matchMedia(WIDE).matches;
      $('#tabbar').inert = covered; $('#fab').inert = covered;
      document.body.classList.toggle('pushed', depth > 0);
    },
  });
  // the pill minimizes while you read down a long screen, and comes back when you scroll up
  $('#app').addEventListener('scroll', (e) => { const t = e.target; if (!t.matches?.('.tab-screen, .page') || !t.closest?.(`#screen-${ui.tab}`)) return; pill.feedScroll(t); }, { capture: true, passive: true });
  bindSheetDrag($('#sheet'), { enabled: () => !window.matchMedia(WIDE).matches, onDismiss: (v) => { sheetThrow = v; const c = $('#sheet [data-action="sheet-cancel"]'); if (c) c.click(); else closeSheet(); } });
  applyTheme();
  initEntry({ toast, edit: (prefill) => txForm({ prefill }) });
  initImport({
    confirmLeave: () => ask('Nothing has been added yet.', { title: 'Leave without adding?', confirmText: 'Leave', danger: false }),
    confirmMismatch: (n) => ask(`${n} ${n === 1 ? 'row does' : 'rows do'} not add up with the balance column on your statement. An amount may be misread, or a row may be missing. Compare with your statement before you continue.`, { title: 'The totals do not match', confirmText: 'Add anyway', danger: false }),
    done: (r) => {
      catIndex = null;
      if (r.currency !== store.settings.currency || store.settings.showAll) { store.state.settings.showAll = false; store.setSetting('currency', r.currency); }
      ui.month = A.keyOf(r.to); ui.insightsMonth = A.keyOf(r.to); ui.pickedInitial = true;
      ui.tx = { search: '', type: 'All', category: '', day: '' };
      for (const t of ROOT) stale.add(t);
      selectTab('dashboard', { top: true });
      const extra = r.duplicates ? ` ${r.duplicates} already here, skipped.` : '';
      toast(`Added ${r.count} ${r.count === 1 ? 'transaction' : 'transactions'}.${extra}`, { label: 'Undo', fn: () => { const n = store.undoImport(r.id); catIndex = null; ui.pickedInitial = false; toast(`Removed ${n} transactions`); } });
    },
  });
  renderTab(ui.tab);
  const fromLink = routeFromHash();
  if (fromLink) { if (ui.tab !== 'insights') selectTab('insights'); pushRoute(fromLink); }
  window.addEventListener('hashchange', () => { const r = routeFromHash(); if (r) pushRoute(r); });
  if (store.settings.pinHash) { ui.locked = true; showLock('unlock', 'Enter your PIN'); }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { const n = processRecurring(); if (n) toast(`${n} recurring added`); if (store.settings.pinHash && !ui.locked && pinMode === null) { if (Date.now() - (init.hidAt || 0) > 60000) { ui.locked = true; showLock('unlock', 'Enter your PIN'); } } }
    else init.hidAt = Date.now();
  });
  if (store.settings.homeCurrency) refreshRates().then((ok) => { if (ok && !sheetState) render(); });
  window.addEventListener('online', () => { if (store.settings.homeCurrency) refreshRates().then((ok) => { if (ok && !sheetState) render(); }); });
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) toast('A new version is ready', { label: 'Reload', fn: () => location.reload() }); });
  }
}

(async () => { if (store.sealed) await passphraseGate(); init(); })();
