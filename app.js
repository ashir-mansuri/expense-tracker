import { store, processRecurring, exportCSV, todayISO, CURRENCIES, nextDue, uid, stepDate, parseAmount } from './store.js';
import * as A from './analytics.js';
import * as C from './charts.js';
import { icon, iconFill } from './icons.js';
import { buildIndex, suggest } from './categorize.js';
import { initImport, openImport } from './importui.js';
import { refreshRates, convert, canConvert, hasRates } from './rates.js';
import { putReceipt, getReceipt, deleteReceipt, shrinkImage, exportReceipts, importReceipts, receiptIds, setReceiptKey, convertReceipts, clearReceipts } from './receipts.js';
import { buildWorkbook, excelDate } from './xlsx.js';
import { initEntry, entryHTML } from './entry.js';
import { sealText, openText, looksEncrypted, available as vaultAvailable } from './vault.js';
import { groupPeople, totalsByCurrency, repayPlan, suggestRepayments, reminderText, leftOf, paidOf, personKey, firstName, owes } from './owed.js';
import { catIcon, catStyle } from './catstyle.js';
import { Pill, Stack, tabIcon, bindTitle, growMenu, holdForShortcuts, bindSwipeTabs, bindSheetDrag, bindTape, bindMonthSwipe, bindRowSwipe } from './nav.js';
import { haptic } from './motion.js';
import { initInsights, insightPages, categoryView, bindInsights, whatIfMoved } from './insightui.js';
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
// A category's icon in white on its own colour, the same everywhere; setTile does the same for the app's own rows (0 is grey).
const catBadge = (name, extra = '') => `<span class="tl ${extra}" style="${catStyle(name)}">${iconFill(catIcon(name))}</span>`;
const setTile = (ic, colour, extra = '') => `<span class="tl ${extra}" style="--cat:var(--cat-${colour})">${iconFill(ic)}</span>`;
// Animations follow the phone's "reduce motion" setting.
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const home = () => store.settings.homeCurrency;
const showAll = () => !!(store.settings.showAll && home() && hasRates());
const cur = () => (showAll() ? home() : store.settings.currency);
// What was typed into a money box: "1,200", "1,00,000", "₹500" and "12,50" are all read the way they are meant.
const num = (v) => { const n = parseAmount(String(v ?? '')); return n === null ? NaN : Math.round(n * 100) / 100; };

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
  day: 0, // the day chosen on Month's tape (0 is the whole month), and the month it belongs to
  dayOf: '',
  month: A.currentKey(),
  insightsMonth: A.currentKey(),
  slide: '',
  tx: { search: '', type: 'All', category: '', day: '', from: '', to: '', min: 0, max: 0 },
  locked: false,
  pickedInitial: false,
  insightsPage: 0, insPulse: 'all', insRange: 6, insWhen: 'days', insAll: false, // which Insights page is showing (Overview, Spending, Trends)
};
// The four sections in the floating pill; everything else opens as a screen pushed on top (swipe right or Back to return).
const ROOT = ['dashboard', 'transactions', 'insights', 'plan'];
const ROOT_LABEL = { dashboard: 'Month', transactions: 'Activity', insights: 'Insights', plan: 'Plan' };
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
// iPhone and iPad word things differently from Android (Safari, Files and iCloud Drive versus the browser, Downloads and a cloud drive).
const onIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Colours. Each one paints Month's field, the + button and the main buttons; the rest of the app stays neutral. The stored
// names are kept from earlier versions, so a saved choice opens in the nearest new colour. Light or dark follows the phone
// unless it is set under Settings, Appearance.
const THEMES = [['indigo', 'Marigold'], ['cobalt', 'Cobalt'], ['ocean', 'Lagoon'], ['obsidian', 'Fern'], ['gold', 'Vermilion'], ['rose', 'Rose']];
const LOOKS = THEMES.map(([id]) => id);
const GLASS_KEY = 'expense-tracker.glass'; // read by prepaint.js, so the glass is right from the first frame
const glassLevel = () => (Number.isFinite(store.settings.glassLevel) ? store.settings.glassLevel : 50);
const glassOn = () => store.settings.glass !== false; // the iOS 27 theme; Solid is the other one
let lenses = [];
const lookOf = () => (LOOKS.includes(store.settings.look) ? store.settings.look : 'indigo');
const themeOf = () => (['light', 'dark'].includes(store.settings.theme) ? store.settings.theme : 'auto');

// The top of a section: glass controls that stay put, and a large title that scrolls with the page and lands between
// them as it leaves (nav.js bindTitle). Only the large title is a heading for screen readers; the bar's copy is decorative.
const topbar = (title, { lead = '', actions = '' } = {}) => `<header class="topbar"><div class="plate" aria-hidden="true"></div><div class="bar-lead">${lead}</div><span class="bar-title" aria-hidden="true">${esc(title)}</span><div class="bar-trail">${actions}</div></header>`;
const largeTitle = (title, html = '') => `<h1 class="large-title">${html || esc(title)}</h1>`;
const mast = (title, opts) => topbar(title, opts) + largeTitle(title);
const barBtn = (action, ic, label, extra = '') => `<button class="bar-btn" data-action="${action}" aria-label="${label}" ${extra}>${icon(ic)}</button>`;
// Previous and next month share one capsule; the month's name opens the list of months.
const monthStepper = (scope, middle = '') => `<div class="bar-group" role="group" aria-label="Month">${barBtn('step', 'chevL', 'Previous month', `data-scope="${scope}" data-delta="-1"`)}${middle}${barBtn('step', 'chevR', 'Next month', `data-scope="${scope}" data-delta="1"`)}</div>`;

// The currency button grows into its list (N3) instead of opening a separate picker.
function currencyBtn() {
  const label = showAll() ? 'All ' + esc(home()) : esc(cur());
  return `<button class="bar-btn text cur-btn" data-action="currency-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Currency: ${showAll() ? 'all currencies in ' + esc(home()) : esc(cur())}">${label}</button>`;
}
function openCurrencyMenu(btn) {
  const items = [];
  if (home() && hasRates()) items.push({ id: 'ALL', label: `All currencies, in ${home()}`, checked: showAll(), icon: icon('globe') }, { divider: true });
  for (const c of CURRENCIES) items.push({ id: c.code, label: c.name, hint: c.code, checked: !showAll() && c.code === cur() });
  growMenu({ trigger: btn, label: 'Currency', items, width: 280, onSelect: (it) => setViewCurrency(it.id) });
}
// Every month that has something in it, newest first, plus this month.
function openMonthMenu(btn) {
  const scope = btn.dataset.scope, now = A.keyStr(A.currentKey()), at = A.keyStr(scope === 'ins' ? ui.insightsMonth : ui.month);
  const keys = [...new Set([now, at, ...ledger().map((t) => t.date.slice(0, 7))])].sort().reverse();
  growMenu({ trigger: btn, label: 'Month', width: 244, items: keys.map((k) => ({ id: k, label: A.keyTitle({ year: +k.slice(0, 4), month: +k.slice(5, 7) }), checked: k === at })),
    onSelect: (it) => {
      const k = { year: +it.id.slice(0, 4), month: +it.id.slice(5, 7) };
      ui.slide = it.id < at ? 'slide-right' : it.id > at ? 'slide-left' : '';
      if (scope === 'ins') ui.insightsMonth = k; else ui.month = k;
      render(); setTimeout(() => { ui.slide = ''; }, 400);
    } });
}
function setViewCurrency(value) {
  if (value === 'ALL') store.setSetting('showAll', true);
  else { store.state.settings.showAll = false; store.setSetting('currency', value); }
  ui.pickedInitial = false;
}
const importBtn = () => barBtn('import-open', 'import', 'Add a bank statement');

// Where the money went: one bar cut into its categories, then the categories themselves in the same order and colours.
function whereHTML(title, totals, { limit = 6, showAllAction = 'show-category-all' } = {}) {
  if (!totals.length) return '';
  const top = totals.slice(0, limit), rest = totals.slice(limit).reduce((a, t) => a + t.share, 0);
  const segs = top.map((t) => `<i style="${catStyle(t.name)};flex-grow:${Math.max(t.share, 0.012).toFixed(4)}"></i>`).join('') + (rest > 0 ? `<i class="rest" style="flex-grow:${Math.max(rest, 0.012).toFixed(4)}"></i>` : '');
  const rows = top.map((t) => `<button class="row" data-action="show-category" data-category="${esc(t.name)}">${catBadge(t.name)}<div class="txt"><div class="t">${esc(t.name)}</div></div><span class="pct num">${A.fmtPct(t.share)}</span><span class="amt num">${money(t.total)}</span></button>`).join('');
  return `<section class="sec where"><div class="sec-head"><h2>${esc(title)}</h2>${totals.length > limit ? `<button class="sec-link" data-action="${showAllAction}">All ${totals.length}</button>` : ''}</div>
    <div class="cut-bar" aria-hidden="true">${segs}</div><div class="rows">${rows}</div></section>`;
}

// Things that need a decision, in one short list: unusual spending, budgets that are over, money people owe.
function lookHTML(ins) {
  const rows = ins.alerts.map((a) => a.kind === 'category'
    ? `<button class="row tall" data-action="show-category" data-category="${esc(a.name)}">${catBadge(a.name)}<div class="txt"><div class="t">${esc(a.name)} is ${esc(A.fmtPct(a.now / a.usual - 1))} above usual</div><div class="s">${money(a.now)} this month, usually about ${money(a.usual)}</div></div>${icon('chevR', 'chev')}</button>`
    : `<button class="row tall" data-action="edit" data-id="${a.tx.id}">${catBadge(a.tx.category)}<div class="txt"><div class="t">Large payment: ${esc(a.tx.desc || a.tx.category)}</div><div class="s">${money(a.tx.amount)} on ${esc(A.fmtDay(a.tx.date))}. ${esc(a.tx.category)} is usually about ${money(a.usual)}</div></div>${icon('chevR', 'chev')}</button>`);
  const over = ins.budgets.filter((b) => b.remaining < -0.004);
  if (over.length) rows.push(`<button class="row tall" data-action="go" data-tab="plan">${setTile('gauge', 8)}<div class="txt"><div class="t">${over.length === 1 ? `${esc(over[0].name)} is over budget` : `${over.length} budgets are over`}</div><div class="s">${over.length === 1 ? `${money(-over[0].remaining)} more than you planned` : esc(over.map((b) => b.name).join(', '))}</div></div>${icon('chevR', 'chev')}</button>`);
  const groups = groupPeople(store.owed);
  if (groups.length) {
    const total = Object.entries(totalsByCurrency(store.owed)).map(([c, v]) => money(v, c)).join(' + ');
    const first = (g) => firstName(g.name);
    const who = groups.length === 1 ? first(groups[0]) : groups.length === 2 ? `${first(groups[0])} and ${first(groups[1])}` : `${first(groups[0])}, ${first(groups[1])} and ${groups.length - 2} more`;
    rows.push(`<button class="row tall" data-action="go" data-tab="owed">${setTile('people', 9)}<div class="txt"><div class="t">${esc(who)} ${groups.length === 1 ? owes(groups[0].name) : 'owe'} you ${esc(total)}</div></div>${icon('chevR', 'chev')}</button>`);
  }
  return rows.length ? `<section class="sec"><div class="sec-head"><h2>Worth a look</h2></div><div class="rows">${rows.join('')}</div></section>` : '';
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

// Bar heights for a small daily chart. One very large day (rent, a salary) would flatten every other day, so when the
// biggest day is far above the rest, the scale follows the second biggest and that one bar is drawn cut (with a notch).
function barScale(values) {
  const sorted = values.filter((v) => v > 0).sort((a, b) => b - a);
  const top = sorted[0] || 0, second = sorted[1] || 0;
  const ref = second > 0 && top > 2.5 * second ? second * 1.3 : top;
  return (v) => (ref > 0 ? { h: Math.max(v > 0 ? 6 : 0, Math.min(100, Math.round((v / ref) * 100))), cut: v > ref } : { h: 0, cut: false });
}

// ---------- Month: the colour field with the month's figure, and the day tape along its lower edge
// The tape has one mark per day, as tall as what was spent. Drag along it and the figure and the list below follow the
// finger; let go and that day stays chosen until "Whole month" (or a second tap) lets it go.
let mv = null; // what the Month screen is showing: { items, ins, days: [{ out, in, count }], upTo }
function monthData(items, ins) {
  const ks = A.keyStr(ui.month), n = A.dailyTotals(items, ui.month).length;
  const days = Array.from({ length: n }, () => ({ out: 0, in: 0, count: 0 }));
  for (const t of items) if (t.date.startsWith(ks)) { const d = days[+t.date.slice(8, 10) - 1]; if (!d) continue; d.count += 1; if (t.type === 'Income') d.in += t.amount; else d.out += t.amount; }
  const now = A.keyEq(ui.month, A.currentKey());
  return { items, ins, days, now, today: now ? new Date().getDate() : 0, upTo: now ? new Date().getDate() : n };
}
const dayISO = (day) => `${A.keyStr(ui.month)}-${String(day).padStart(2, '0')}`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function readHTML() {
  const s = mv.ins.summary, day = ui.day;
  let label, value, note, foot;
  if (day) {
    const d = mv.days[day - 1];
    value = d.out; label = `Spent on ${A.fmtDayFull(dayISO(day)).replace(/,? \d{4}$/, '')}`;
    note = d.count ? plural(d.count, 'transaction') + (d.in > 0 ? `, and ${money(d.in)} came in` : '') : 'Nothing recorded';
    foot = `<button class="field-btn" data-action="whole-month">${icon('x', 'ic-sm')} Whole month</button>`;
  } else {
    const balance = s.count > 0 && s.income > 0;
    value = balance ? s.balance : s.expense;
    label = balance ? (value < 0 ? 'Overspent' : mv.now ? 'Left this month' : 'Left over') : mv.now ? 'Spent this month' : 'Spent';
    if (balance && value < 0) value = -value;
    const safe = mv.ins.forecast?.safePerDay;
    note = s.count === 0 ? 'Nothing recorded yet' : mv.now && safe > 0 ? `${money(safe)} a day is safe to spend` : balance && s.balance > 0 ? `${A.fmtPct(mv.ins.savingsRate)} of income kept` : plural(s.count, 'transaction');
    foot = `<button class="io" data-action="show-income-all"><span>In</span><b class="num">${money(s.income)}</b></button><button class="io" data-action="show-category-all"><span>Out</span><b class="num">${money(s.expense)}</b></button>`;
  }
  const plain = money(value), len = plain.replace(/[.,]\d{2}$/, '').length + (/[.,]\d{2}$/.test(plain) ? 1.3 : 0);
  return `<p class="read-label">${esc(label)}</p>
    <p class="read-fig num" style="--len:${len.toFixed(1)}" ${day ? '' : `data-roll="${value.toFixed(2)}"`}><span class="sr">${esc(plain)}</span><span class="roll" aria-hidden="true">${moneyHTML(value)}</span></p>
    <p class="read-note">${esc(note)}</p><div class="read-foot">${foot}</div>`;
}

const tapeText = (day) => (day ? `${A.fmtDay(dayISO(day))}, ${money(mv.days[day - 1].out)} spent` : 'Whole month');
function tapeHTML() {
  const scale = barScale(mv.days.map((d) => d.out)), n = mv.days.length;
  const marks = mv.days.map((d, i) => {
    const b = scale(d.out), day = i + 1;
    return `<i class="mk ${day > mv.upTo ? 'later' : ''} ${day === mv.today ? 'now' : ''} ${d.out > 0 ? '' : 'zero'} ${b.cut ? 'cut' : ''} ${day === ui.day ? 'on' : ''}" style="--h:${b.h}%;--k:${i}"></i>`;
  }).join('');
  const nums = [1, 5, 10, 15, 20, 25, 30].filter((d) => d <= n).map((d) => `<span style="grid-column:${d}">${d}</span>`).join('');
  return { tape: `<div class="tape ${ui.day ? 'picked' : ''}" id="tape" style="--n:${n}" role="slider" tabindex="0" aria-label="Day of the month" aria-valuemin="0" aria-valuemax="${mv.upTo}" aria-valuenow="${ui.day}" aria-valuetext="${esc(tapeText(ui.day))}">${marks}<span class="tape-line" aria-hidden="true"></span></div>`,
    axis: `<div class="tape-axis num" style="--n:${n}" aria-hidden="true">${nums}</div>` };
}

function monthListHTML() {
  const newest = (a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')) || b.createdAt - a.createdAt;
  if (ui.day) {
    const iso = dayISO(ui.day), list = mv.items.filter((t) => t.date === iso).sort(newest);
    return `<div class="sec-head"><h2>${esc(A.fmtDayFull(iso).replace(/,? \d{4}$/, ''))}</h2></div>${list.length ? `<div class="rows">${list.map(txRow).join('')}</div>` : '<p class="quiet">Nothing recorded on this day.</p>'}`;
  }
  const ks = A.keyStr(ui.month), list = mv.items.filter((t) => t.date.startsWith(ks)).sort(newest).slice(0, 5);
  return list.length ? `<div class="sec-head"><h2>Latest</h2><button class="sec-link" data-action="go" data-tab="transactions">See all</button></div><div class="rows">${list.map(txRow).join('')}</div>` : '';
}

// Shows one day (or, with 0, the whole month) without redrawing the screen, so it can run on every frame of a drag.
function showDay(day) {
  if (!mv || day === ui.day) return;
  const back = ui.day && !day;
  ui.day = day;
  const sc = screenEl('dashboard'), tape = sc.querySelector('#tape');
  sc.querySelector('.read').innerHTML = readHTML();
  sc.querySelector('#month-list').innerHTML = monthListHTML();
  tape.classList.toggle('picked', !!day);
  tape.querySelectorAll('.mk').forEach((m, i) => m.classList.toggle('on', i + 1 === day));
  tape.setAttribute('aria-valuenow', day); tape.setAttribute('aria-valuetext', tapeText(day));
  if (back) rollNumbers();
}

function renderDashboard() {
  pickInitialMonth();
  const items = ledger(), ins = insightsFor(items, ui.month), s = ins.summary;
  if (ui.dayOf !== A.keyStr(ui.month)) { ui.day = 0; ui.dayOf = A.keyStr(ui.month); }
  mv = monthData(items, ins);
  if (ui.day > mv.upTo) ui.day = 0;
  const other = store.transactions.length - items.length;
  const quick = A.quickAddItems(items);
  const again = quick.length ? `<div class="again" role="group" aria-label="Add again" data-keep-scroll="again">${quick.map((q) => `<button class="chip" data-action="quick-add" data-id="${q.id}">${catBadge(q.category, 'sm')}<span class="t">${esc(q.desc || q.category)}</span><span class="a num">${money(q.origAmount ?? q.amount, q.origCurrency ?? q.currency)}</span></button>`).join('')}</div>` : '';

  let body = '';
  if (store.transactions.length === 0) {
    body = `<section class="empty">${iconFill('import')}<h3>Start with your bank statement</h3>
      <p>Choose the Excel, CSV or PDF statement from your bank. I sort it into categories and check it against your balance, so nothing is missed or counted twice.</p>
      <button class="btn primary" data-action="import-open">Add a bank statement</button><button class="btn secondary" data-action="add">Add one by hand</button></section>`;
  } else if (s.count === 0) {
    body = `<section class="empty">${iconFill('calendar')}<h3>${items.length ? `Nothing recorded in ${esc(A.keyTitle(ui.month))}` : `No ${esc(cur())} transactions yet`}</h3>
      <p>${items.length ? 'Choose another month with the arrows above, or add something.' : 'Add a transaction, or import a statement in this currency.'}</p>
      <button class="btn primary" data-action="add">Add transaction</button></section>`;
  }
  const otherNote = showAll()
    ? `<p class="footer-note">All currencies converted into ${esc(cur())} at the latest rates (${esc(store.settings.rates.date)}).${other ? ` ${other} transactions could not be converted.` : ''}</p>`
    : other ? `<p class="footer-note">Showing ${esc(cur())} only. ${other} more transactions are kept in other currencies; switch with the ${esc(cur())} button at the top.</p>` : '';

  const t = tapeHTML(), title = A.keyTitle(ui.month), [name, year] = [title.replace(/ \d{4}$/, ''), String(ui.month.year)];
  return topbar(name, { lead: monthStepper('dash'), actions: `<div class="bar-group">${currencyBtn()}${barBtn('go', 'gear', 'Settings', 'data-tab="settings"')}</div>` })
    + `<div class="hero"><div class="hero-move ${ui.slide}">${largeTitle(name, `<button class="month-btn" data-action="month-menu" data-scope="dash" aria-haspopup="menu" aria-expanded="false">${esc(name)} <span>${year}</span>${icon('chevD')}</button>`)}
      <div class="read" aria-live="polite">${readHTML()}</div></div>${t.tape}</div>${t.axis}
    <!--banners--><div class="screen month ${ui.slide}">
      <div class="m-main">${entryHTML()}${again}<section class="sec" id="month-list">${monthListHTML()}</section>${body}</div>
      <div class="m-side">${lookHTML(ins)}${whereHTML('Where it went', s.expenseByCategory)}</div>${otherNote}</div>`;
}

// ---------- Insights: the pages themselves are drawn in insightui.js; here are the header, the reports and the banners
function renderInsights() {
  pickInitialMonth();
  const items = ledger(), key = ui.insightsMonth, ins = insightsFor(items, key), s = ins.summary;
  const empty = `<section class="empty">${iconFill('calendar')}<h3>Nothing to look at in ${esc(A.keyTitle(key))}</h3><p>Pick another month with the arrows, or add a few transactions and come back.</p><button class="btn primary" data-action="add">Add transaction</button></section>`;
  const reports = `<section class="sec"><div class="sec-head"><h2>Reports</h2></div><div class="rows">
      <button class="row setting" data-action="open-report" data-key="${A.keyStr(key)}" ${s.count ? '' : 'disabled'}>${setTile('doc', 1)}<span class="grow">${esc(A.keyTitle(key))}</span>${icon('chevR', 'chev')}</button>
      ${A.yearsWithData(items).slice(0, 4).map((y) => `<button class="row setting" data-action="open-year" data-year="${y}">${setTile('calendar', 4)}<span class="grow">${y} in review</span>${icon('chevR', 'chev')}</button>`).join('')}</div>
    <p class="footer-note">${reportScheduleText()}</p></section>`;
  const { overview, spending, trends } = insightPages(items, key, ins, reports);
  // Three pages side by side: swipe between them, or tap their names (N4, nav.js bindSwipeTabs)
  const pages = [['Overview', overview || empty], ['Spending', spending || empty], ['Trends', trends]];
  const tabs = pages.map(([name], i) => `<button type="button" role="tab" id="stab-${i}" aria-controls="spage-${i}" aria-selected="${i === ui.insightsPage}" tabindex="${i === ui.insightsPage ? 0 : -1}">${name}</button>`).join('');
  const panels = pages.map(([, html], i) => `<section class="page" role="tabpanel" tabindex="0" id="spage-${i}" aria-labelledby="stab-${i}" data-keep-scroll="p${i}"><!--banners--><div class="screen ins ${ui.slide}">${html}</div></section>`).join('');
  return `<header class="ins-head"><h1>Insights</h1>${monthStepper('ins', `<button class="bar-btn text" data-action="month-menu" data-scope="ins" aria-haspopup="menu" aria-expanded="false">${esc(A.MONTHS_SHORT[key.month - 1])} ${key.year}</button>`)}
      <div class="stabs" role="tablist" aria-label="Insights pages"><span class="stabs-ind" aria-hidden="true"></span>${tabs}</div></header><div class="pager">${panels}</div>`;
}

function reportScheduleText() {
  const st = store.settings;
  if (!st.reportsEnabled) return 'Monthly report reminders are off. Turn them on in Settings, under Reminders and budgets, to be reminded on a day you choose.';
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
    if ((f.from && t.date < f.from) || (f.to && t.date > f.to) || (f.min && t.amount <= f.min) || (f.max && t.amount >= f.max)) return false;
    if (!q) return true;
    const tags = (t.tags || []).map((x) => x.toLowerCase());
    if (tagQ !== null) return tags.some((x) => x.includes(tagQ));
    return (t.desc || '').toLowerCase().includes(q) || (t.raw || '').toLowerCase().includes(q) || t.category.toLowerCase().includes(q) || tags.some((x) => x.includes(q)) || (/\d/.test(q) && /^[\d.,\s₹$€£]+$/.test(q) && [q.replace(/[^\d.]/g, ''), q.replace(/[^\d.,]/g, '').replace(',', '.')].some((x) => x && t.amount.toFixed(2).startsWith(x)));
  });
  const groups = new Map();
  for (const t of visible) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
  // transfers between accounts show in the list too (not counted in totals)
  if (f.type === 'All' && !f.category && !q && !f.min && !f.max) {
    for (const tr of store.transfers) {
      if (!showAll() && tr.currency !== cur() && !(tr.toAmount && store.accounts.find((a) => a.id === tr.to)?.currency === cur())) continue;
      if ((f.day && tr.date !== f.day) || (f.from && tr.date < f.from) || (f.to && tr.date > f.to)) continue;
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
  const tools = `<div class="toolbar-row"><label class="search">${icon('search')}<input type="search" placeholder="Name, category or #tag" aria-label="Search by name, category, #tag or amount" value="${esc(f.search)}" data-action="tx-search" autocomplete="off"></label>
    <button class="filter-btn ${f.category ? 'on' : ''}" data-action="tx-filter-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Filter by category${f.category ? ': ' + esc(f.category) : ''}">${icon('filter')}</button></div>`;
  // active filters as chips; tapping one clears it
  const filters = (f.category ? `<button class="fchip" data-action="tx-clear-category" aria-label="Clear the ${esc(f.category)} filter">${catBadge(f.category, 'sm')}<span>${esc(f.category)}</span>${icon('x', 'ic-sm')}</button>` : '')
    + (f.day ? `<button class="fchip day" data-action="tx-clear-day" aria-label="Clear the date filter">${setTile('calendar', 8, 'sm')}<span>${esc(A.fmtDay(f.day))}</span>${icon('x', 'ic-sm')}</button>` : '')
    + (f.from ? `<button class="fchip day" data-action="tx-clear-range" aria-label="Clear the date filter">${setTile('calendar', 8, 'sm')}<span>${esc(f.from === f.to ? dayText(f.from) : `${dayText(f.from)} to ${dayText(f.to)}`)}</span>${icon('x', 'ic-sm')}</button>` : '')
    + (f.min || f.max ? `<button class="fchip" data-action="tx-clear-size" aria-label="Clear the amount filter">${setTile('cash', 7, 'sm')}<span>${f.min ? 'Over' : 'Under'} ${esc(A.fmtRound(f.min || f.max, cur()))}</span>${icon('x', 'ic-sm')}</button>` : '');
  const summary = `<p class="footer-note tally num"><span>${plural(visible.length, 'transaction')}</span><span>In ${money(totals.i)}</span><span>Out ${money(totals.e)}</span></p>`;

  let list = '';
  if (!days.length) {
    list = `<section class="empty">${iconFill(items.length ? 'tag' : 'receipt')}<h3>${items.length ? 'No matches' : 'No transactions yet'}</h3><p>${items.length ? 'Try a different search or filter.' : `Tap + to add your first ${esc(cur())} transaction, or add a bank statement.`}</p>${items.length ? '' : '<button class="btn primary" data-action="import-open">Add a bank statement</button>'}</section>`;
  } else {
    const yr = todayISO().slice(0, 4);
    list = days.map((d) => {
      const rows = groups.get(d).sort((a, b) => ((b.time || '') === (a.time || '') ? b.createdAt - a.createdAt : (b.time || '') < (a.time || '') ? -1 : 1));
      const net = rows.filter((t) => !t.transfer).reduce((a, t) => a + (t.type === 'Income' ? t.amount : -t.amount), 0);
      return `<div class="day"><h2 class="day-head"><span>${esc(d.startsWith(yr) ? A.fmtDayFull(d).replace(/,? \d{4}$/, '') : A.fmtDayFull(d))}</span><span class="num">${signed(net)}</span></h2><div class="rows">${rows.map((t) => (t.transfer ? transferRow(t) : txRow(t))).join('')}</div></div>`;
    }).join('');
  }
  return mast('Activity', { actions: `<div class="bar-group">${importBtn()}${currencyBtn()}</div>` }) + `<!--banners--><div class="screen activity">${tools}${seg}${filters ? `<div class="fchips">${filters}</div>` : ''}${summary}<div class="list">${list}</div></div>`;
}

function txRow(t) {
  const income = t.type === 'Income';
  const bits = [t.desc ? t.category : '', t.time, t.group ? 'split' : '', t.origCurrency ? money(t.origAmount, t.origCurrency) : ''].filter(Boolean);
  const tags = (t.tags || []).map((x) => `<span class="tagchip">#${esc(x)}</span>`).join('');
  return `<button class="row tx" data-action="edit" data-id="${t.id}">${catBadge(t.category)}
    <div class="txt"><div class="t">${esc(t.desc || t.category)}${t.receipt ? ` <span class="muted" title="Has a receipt photo">${icon('camera', 'ic-sm')}</span>` : ''}</div>${bits.length || tags ? `<div class="s">${bits.map((b) => `<span>${esc(b)}</span>`).join('')}${tags}</div>` : ''}</div>
    <span class="amt num ${income ? 'income' : 'expense'}">${income ? '+' : '−'}${money(t.amount, t.currency)}</span></button>`;
}
function transferRow(t) {
  const name = (id, was) => store.accounts.find((a) => a.id === id)?.name || was || 'Deleted account', got = t.toAmount ? store.accounts.find((a) => a.id === t.to)?.currency : null;
  return `<button class="row tx" data-action="view-transfer" data-id="${t.id}">${setTile('swap', 0)}
    <div class="txt"><div class="t">${esc(name(t.from, t.fromName))} to ${esc(name(t.to, t.toName))}</div><div class="s"><span>Transfer</span>${t.note ? `<span>${esc(t.note)}</span>` : ''}</div></div>
    <span class="amt num muted">${money(t.amount, t.currency)}${got ? ` → ${money(t.toAmount, got)}` : ''}</span></button>`;
}

// ---------- Plan: everything that looks ahead. Budgets, bills, goals, money owed and accounts, for this month.
function renderPlan() {
  const items = ledger(), key = A.currentKey(), ins = insightsFor(items, key), now = new Date();
  const pace = now.getDate() / new Date(key.year, key.month, 0).getDate(); // how far through the month today is
  const link = (action, label, extra = '') => `<button class="sec-link" data-action="${action}" ${extra}>${label}</button>`;
  const meter = (ratio, state, mark = null) => `<div class="meter ${state}"><i style="width:${(Math.max(0, Math.min(ratio, 1)) * 100).toFixed(1)}%"></i>${mark === null ? '' : `<b style="left:${(mark * 100).toFixed(1)}%"></b>`}</div>`;
  const stateOf = (r) => (r >= 1 ? 'over' : r >= 0.8 ? 'near' : 'ok');

  let budgets;
  if (ins.budgets.length) {
    const spent = ins.budgets.reduce((a, b) => a + b.spent, 0), limit = ins.budgets.reduce((a, b) => a + b.limit, 0), left = limit - spent;
    budgets = `<section class="sec budgets"><div class="sec-head"><h2>Budgets</h2>${link('go', 'Edit', 'data-tab="categories"')}</div>
      <div class="card"><p class="plan-fig num ${left < 0 ? 'bad' : ''}">${moneyHTML(Math.abs(left))} <span>${left >= 0 ? 'left' : 'over'} of ${money(limit)}</span></p>${meter(limit > 0 ? spent / limit : 0, stateOf(limit > 0 ? spent / limit : 0), pace)}
      <div class="lines">${ins.budgets.map((b) => `<button class="line" data-action="show-category" data-category="${esc(b.name)}">${catBadge(b.name)}<span class="grow"><span class="top"><span class="t">${esc(b.name)}</span><span class="amt num ${stateOf(b.ratio)}">${b.remaining >= 0 ? money(b.remaining) + ' left' : money(-b.remaining) + ' over'}</span></span>${meter(b.ratio, stateOf(b.ratio), pace)}<span class="s num">${money(b.spent)} of ${money(b.limit)}${b.carried > 0 ? `, with ${money(b.carried)} carried over` : ''}</span></span></button>`).join('')}</div></div>
      <p class="footer-note">The thin mark on each bar is today. A bar that is past it is ahead of the month.</p></section>`;
  } else {
    budgets = `<section class="sec"><div class="sec-head"><h2>Budgets</h2></div><div class="rows"><button class="row setting" data-action="go" data-tab="categories">${setTile('gauge', 7)}<span class="grow">Set a monthly budget</span>${icon('chevR', 'chev')}</button></div></section>`;
  }

  const bills = A.upcomingBills(store.rules).filter((b) => showAll() ? canConvert(b.rule.currency, cur()) : b.rule.currency === cur());
  const amt = (r) => (showAll() ? convert(r.amount, r.currency, cur()) : r.amount);
  const due = bills.filter((b) => b.rule.type === 'Expense').reduce((a, b) => a + amt(b.rule), 0);
  const billsHTML = bills.length ? `<section class="sec"><div class="sec-head"><h2>Next 14 days</h2>${due > 0 ? `<span class="meta num">${money(due)} due</span>` : ''}</div><div class="rows">${bills.slice(0, 6).map((b) => {
    const d = new Date(b.due + 'T12:00'), inc = b.rule.type === 'Income';
    return `<button class="row" data-action="go" data-tab="rules"><span class="date-tile" aria-hidden="true"><b class="num">${d.getDate()}</b>${esc(d.toLocaleDateString(undefined, { weekday: 'short' }))}</span><div class="txt"><div class="t">${esc(b.rule.desc || b.rule.category)}</div><div class="s">${b.inDays === 0 ? 'Today' : b.inDays === 1 ? 'Tomorrow' : `In ${b.inDays} days`}</div></div><span class="amt num ${inc ? 'income' : ''}">${inc ? '+' : '−'}${money(amt(b.rule))}</span></button>`;
  }).join('')}</div>${store.accounts.length && due > 0 ? `<p class="footer-note">Your accounts hold ${money(totalAccountBalance() - due)} after these bills.</p>` : ''}</section>` : '';

  const goals = A.goalProgress(store.goals, store.transactions);
  const goalsHTML = `<section class="sec"><div class="sec-head"><h2>Savings goals</h2>${goals.length ? link('add-goal', 'Add') : ''}</div>${goals.length ? `<div class="card"><div class="lines">${goals.map((g) => `<button class="line" data-action="edit-goal" data-id="${g.id}">${setTile('flag', 14)}<span class="grow"><span class="top"><span class="t">${esc(g.name)}</span><span class="amt num">${A.fmtPct(g.progress)}</span></span>${meter(g.progress, g.status === 'behind' ? 'near' : 'good')}<span class="s num">${money(g.saved, g.currency)} of ${money(g.target, g.currency)}${g.deadline ? ', by ' + esc(A.fmtDay(g.deadline)) + ' ' + g.deadline.slice(0, 4) : ''}</span>${g.detail ? `<span class="s ${g.status === 'behind' ? 'near' : g.status === 'done' ? 'pos' : ''}">${esc(g.detail)}</span>` : ''}</span></button>`).join('')}</div></div>${goals.filter((g) => g.status !== 'done').length > 1 ? '<p class="footer-note">What you keep fills the nearest deadline first, then the next, so no money is counted twice.</p>' : ''}`
    : `<div class="rows"><button class="row setting" data-action="add-goal">${setTile('flag', 14)}<span class="grow">Plan a savings goal</span>${icon('chevR', 'chev')}</button></div><p class="footer-note">Give a target and a date, and I work out what to save and earn each month.</p>`}</section>`;

  const people = groupPeople(store.owed);
  const owedHTML = `<section class="sec"><div class="sec-head"><h2>Who owes me</h2>${people.length ? link('go', 'Open', 'data-tab="owed"') : ''}</div><div class="rows">${people.length ? people.slice(0, 4).map((g) => `<button class="row" data-action="go" data-tab="owed" data-key="${esc(g.key)}"><span class="av" aria-hidden="true">${esc(g.name.trim()[0]?.toUpperCase() || '?')}</span><div class="txt"><div class="t">${esc(g.name)}</div></div><span class="amt num">${esc(Object.entries(g.totals).map(([c, v]) => money(v, c)).join(' + '))}</span></button>`).join('')
    : `<button class="row setting" data-action="go" data-tab="owed">${setTile('people', 9)}<span class="grow">Nobody owes you anything</span>${icon('chevR', 'chev')}</button>`}</div></section>`;

  const accounts = store.accounts.map((a) => { const b = store.accountBalance(a.id); return `<button class="row" data-action="edit-account" data-id="${a.id}">${setTile(/cash/i.test(a.name) ? 'cash' : 'card', /cash/i.test(a.name) ? 7 : 1)}<div class="txt"><div class="t">${esc(a.name)}</div></div><span class="amt num ${b < 0 ? 'warn' : ''}">${b < 0 ? '−' : ''}${money(Math.abs(b), a.currency)}</span></button>`; }).join('');
  const accountsHTML = `<section class="sec"><div class="sec-head"><h2>Accounts</h2>${store.accounts.length ? link('add-account', 'Add') : ''}</div><div class="rows">${accounts || `<button class="row setting" data-action="add-account">${setTile('card', 1)}<span class="grow">Add your accounts</span>${icon('chevR', 'chev')}</button>`}
      ${store.accounts.length >= 2 ? `<button class="row setting link" data-action="add-transfer">${setTile('swap', 0)}<span class="grow">Move money between accounts</span></button>` : ''}</div></section>`;

  const active = store.rules.filter((r) => r.active).length;
  const manage = `<section class="sec"><div class="sec-head"><h2>Set up</h2></div><div class="rows">${hubRow('rules', 'refresh', 5, 'Recurring transactions', active ? `${active} active` : '')}${hubRow('categories', 'tag', 4, 'Categories', String(store.categories.length))}</div></section>`;
  return mast('Plan', { actions: `<div class="bar-group">${currencyBtn()}</div>` }) + `<!--banners--><div class="screen plan"><div class="p-col">${budgets}${goalsHTML}</div><div class="p-col">${billsHTML}${owedHTML}${accountsHTML}${manage}</div></div>`;
}

// ---------- Categories (opened from Plan)
function renderCategories() {
  const counts = new Map();
  for (const t of store.transactions) { const k = t.type + '|' + t.category; counts.set(k, (counts.get(k) || 0) + 1); }
  const section = (type) => {
    const rows = store.categories.filter((c) => c.type === type).map((c) => {
      const n = counts.get(type + '|' + c.name) || 0;
      return `<button class="row" data-action="edit-category" data-id="${c.id}">${catBadge(c.name)}
        <div class="txt"><div class="t">${esc(c.name)}</div>${c.budget > 0 ? `<div class="s">${money(c.budget, c.budgetCurrency)} a month</div>` : ''}</div>
        ${n ? `<span class="count">${n}</span>` : ''}${icon('chevR', 'chev')}</button>`;
    }).join('');
    return `<section class="sec"><div class="sec-head"><h2>${type === 'Income' ? 'Money in' : 'Money out'}</h2></div><div class="rows">${rows || '<div class="row muted">No categories</div>'}</div></section>`;
  };
  return { title: 'Categories', actions: barBtn('add-category', 'plus', 'Add category'),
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
  const hero = `<div class="total"><p class="plan-fig num">${parts.map(([c, v]) => moneyHTML(v, c)).join(' + ')}</p><p>${groups.length ? `still owed to you by ${groups.length === 1 ? '1 person' : groups.length + ' people'}` : 'Nobody owes you anything'}</p></div>`;

  const suggHTML = sugg.map((x) => `<div class="card owe-sugg">${setTile('sparkles', 4)}<div class="grow"><p>${esc(x.name)} sent you ${money(x.tx.amount, x.tx.currency)} on ${esc(dayText(x.tx.date))}. Is this paying you back?</p>
      <div class="owe-sugg-actions"><button class="btn primary sm" data-action="owed-accept" data-tx="${x.tx.id}" data-key="${esc(x.key)}">Yes, mark as paid</button><button class="btn secondary sm" data-action="owed-ignore" data-tx="${x.tx.id}">No</button></div></div></div>`).join('');

  const people = groups.map((g) => {
    const rows = g.open.map((d) => {
      const paid = paidOf(d);
      return `<button class="row" data-action="edit-owed" data-id="${d.id}"><div class="txt"><div class="t">${esc(d.note || 'Money you paid for them')}</div><div class="s"><span>${esc(dayText(d.date))}</span>${paid > 0 ? `<span>${money(paid, d.currency)} of ${money(d.amount, d.currency)} paid</span>` : ''}</div></div><span class="amt num">${money(leftOf(d), d.currency)}</span></button>`;
    }).join('');
    const sum = Object.entries(g.totals).map(([c, v]) => money(v, c)).join(' + ');
    return `<section class="sec owe-card"><div class="sec-head"><h2>${esc(g.name)}</h2><span class="meta num">${esc(sum)}</span></div><div class="rows">${rows}<div class="owe-actions"><button class="btn secondary" data-action="repay-open" data-key="${esc(g.key)}">Paid back</button><button class="btn secondary" data-action="remind" data-key="${esc(g.key)}">Remind</button></div></div></section>`;
  }).join('');

  const settled = store.owed.filter((d) => leftOf(d) <= 0.004).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
  const settledHTML = settled.length ? `<section class="sec"><div class="sec-head"><h2>Paid back</h2></div><div class="rows">${settled.map((d) => `<button class="row" data-action="edit-owed" data-id="${d.id}">${setTile('check', 14)}<div class="txt"><div class="t">${esc(d.person)}</div><div class="s">${d.note ? `<span>${esc(d.note)}</span>` : ''}<span>${esc(dayText(d.date))}</span></div></div><span class="amt num muted">${money(d.amount, d.currency)}</span></button>`).join('')}</div></section>` : '';

  const empty = !groups.length ? `<section class="empty">${iconFill('people')}<h3>Nobody owes you anything</h3>
    <p>On Month, type “lent Ravi 500” or “split dinner 1200 with Ravi and Meena”. Or add one here.</p><button class="btn primary" data-action="add-owed">Add what someone owes</button></section>` : '';

  return { title: 'Who owes me', actions: barBtn('add-owed', 'plus', 'Add what someone owes'),
    body: `<div class="screen">${groups.length ? hero : ''}${suggHTML}${people}${empty}${settledHTML}${groups.length ? `<p class="footer-note">Tap a line to change it. “Paid back” also adds the money to Money in, so what you spent and what came back cancel out.</p>` : ''}</div>` };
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
  const html = `${sheetHead(`${editing ? 'Edit' : 'Someone owes me'}`, 'Save', canSaveOwed(v))}
  <div class="sheet-body">
    <div class="field"><label>Who</label><div class="control"><input value="${esc(v.person)}" data-field="person" placeholder="Name" autocomplete="off" ${editing ? '' : 'autofocus'}></div>${personChips(v.person)}</div>
    <div class="field"><label>Amount</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount"><select data-field="currency" aria-label="Currency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div>
      ${paid > 0 ? `<div class="hint">${money(paid, v.currency)} of this has been paid back already.</div>` : ''}</div>
    <div class="field"><label>For (optional)</label><div class="control"><input value="${esc(v.note)}" data-field="note" placeholder="e.g. Dinner, Movie tickets" autocomplete="off"></div></div>
    <div class="field"><label>Date</label><div class="control"><input type="date" value="${v.date}" data-field="date"></div>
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
  if (plan.leftover > 0.004) return `That is ${money(plan.leftover, v.currency)} more than ${firstName(v.person)} ${owes(v.person)}. Only ${money(plan.outstanding, v.currency)} is counted.`;
  const left = Math.round((plan.outstanding - a) * 100) / 100;
  return left > 0.004 ? `${money(left, v.currency)} will still be owed.` : 'This settles everything.';
}
function renderRepayForm() {
  const st = sheetState, v = st.values;
  const ok = num(v.amount) > 0;
  const html = `${sheetHead(`${esc(v.person)} paid back`, 'Save', ok)}
  <div class="sheet-body">
    <div class="field"><label>How much</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount" autofocus>
      ${st.codes.length > 1 ? `<select data-field="currency" aria-label="Currency" style="flex:0 0 auto">${st.codes.map((c) => `<option value="${c}" ${c === v.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>` : `<span class="unit">${esc(v.currency)}</span>`}</div>
      <div class="hint" id="repay-hint">${esc(repayHint(v))}</div></div>
    <div class="field"><label>Date</label><div class="control"><input type="date" value="${v.date}" data-field="date"></div></div>
    <div class="field"><div class="fgroup"><label class="row setting"><span class="grow">Also add to Money in</span><input type="checkbox" data-action="f-record" ${v.record ? 'checked' : ''}></label></div>
    <div class="hint">Leave this on unless the payment is already in your list, for example from a bank statement.</div></div>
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
  toast(`${firstName(v.person)} paid back ${money(r.got, v.currency)}`, { label: 'Undo', fn: () => { store.undoRepay(r.before); if (r.createdTx) store.deleteTransaction(r.createdTx); toast('Undone'); } });
}

async function remind(key) {
  const g = groupPeople(store.owed).find((x) => x.key === key);
  if (!g) return;
  const text = reminderText(g.name, g.open, (v, c) => money(v, c));
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (err) { if (err && err.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Message copied. Paste it into WhatsApp or Messages.'); }
  catch { await notify(text, 'Copy this message'); }
}

// ---------- Settings: behind the gear on Month. Each group that needs more room opens as its own screen.
function settingsPieces() {
  const st = store.settings;
  const curOpts = CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === st.currency ? 'selected' : ''}>${c.code}</option>`).join('');
  const homeOpts = `<option value="" ${!st.homeCurrency ? 'selected' : ''}>Off</option>` + CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === st.homeCurrency ? 'selected' : ''}>${c.code}</option>`).join('');
  const ratesNote = !st.homeCurrency ? 'Pick a home currency to see all your money in one currency. Rates download automatically when you are online.'
    : hasRates() ? `Rates from ${st.rates.date}. Choose "All currencies" from the currency button at the top of Month.` : 'Rates have not downloaded yet. Open the app while online.';
  return { st, curOpts, homeOpts, ratesNote };
}
const hubRow = (tab, ic, colour, label, value = '') => `<button class="row setting" data-action="go" data-tab="${tab}">${setTile(ic, colour)}<span class="grow">${label}</span>${value ? `<span class="value num">${value}</span>` : ''}${icon('chevR', 'chev')}</button>`;
const TINT_NAME = () => THEMES.find(([id]) => id === lookOf())[1];

// The pages that open on top. Each returns its title, its bar buttons and its body.
const SECTIONS = {
  settings() {
    const { st, curOpts, homeOpts, ratesNote } = settingsPieces();
    const group = (rows, note = '') => `<div><div class="rows">${rows}</div>${note ? `<p class="footer-note">${note}</p>` : ''}</div>`;
    return { title: 'Settings', body: `<div class="screen"><div class="list more">
      ${group(hubRow('appearance', 'palette', 11, 'Appearance', `${glassOn() ? 'iOS 27' : 'Solid'}, ${TINT_NAME()}`) + hubRow('security', 'lock', 0, 'Security', st.pinHash || store.encrypted ? 'On' : ''))}
      ${group(`<button class="row setting" data-action="import-open">${setTile('import', 1)}<span class="grow">Add a bank statement</span>${icon('chevR', 'chev')}</button>${hubRow('statements', 'receipt', 6, 'Statement history', store.imports.length ? String(store.imports.length) : '')}`, 'Excel, CSV and PDF statements work. Rows already in your list are left out.')}
      ${group(`<label class="row setting">${setTile('cash', 7)}<span class="grow">Currency</span><select data-action="set-currency-default">${curOpts}</select>${icon('chevD', 'chev')}</label><label class="row setting">${setTile('globe', 6)}<span class="grow">Home currency</span><select data-action="set-home">${homeOpts}</select>${icon('chevD', 'chev')}</label>`, ratesNote)}
      ${group(hubRow('automation', 'calendar', 8, 'Reminders and budgets') + hubRow('data', 'shield', 14, 'Backup and export') + hubRow('about', 'heart', 3, 'About and privacy'))}
    </div></div>` };
  },
  accounts() {
    const rows = store.accounts.map((a) => `<button class="row setting" data-action="edit-account" data-id="${a.id}">${setTile('card', 1)}<span class="grow">${esc(a.name)}</span><span class="value num">${money(store.accountBalance(a.id), a.currency)}</span></button>`).join('');
    return { title: 'Accounts', actions: barBtn('add-account', 'plus', 'Add account'),
      body: `<div class="screen"><div class="rows">${rows}<button class="row setting" data-action="add-account">${setTile('plus', 0)}<span class="grow">Add account</span></button></div>
        ${store.accounts.length >= 2 ? `<button class="btn secondary block" data-action="add-transfer">${icon('swap')} Move money between accounts</button>` : ''}
        <p class="footer-note">Optional: Cash, Bank, Credit card… Pick an account when adding a transaction and the app keeps each balance.</p></div>` };
  },
  goals() {
    const rows = A.goalProgress(store.goals, store.transactions).map((g) => `<button class="row setting" data-action="edit-goal" data-id="${g.id}">${setTile('flag', 14)}<span class="grow">${esc(g.name)}</span><span class="value num">${A.fmtPct(g.progress)}</span></button>`).join('');
    return { title: 'Savings goals', actions: barBtn('add-goal', 'plus', 'Add goal'),
      body: `<div class="screen"><div class="rows">${rows}<button class="row setting" data-action="add-goal">${setTile('plus', 0)}<span class="grow">Add goal</span></button></div>
        <p class="footer-note">Progress is what you keep (income minus expenses) from the goal's start date, plus anything you marked as already saved. Open a goal to see its plan.</p></div>` };
  },
  rules() {
    const rules = store.rules.length ? store.rules.map((r) => `<div class="row tall">${catBadge(r.category)}
        <div class="txt"><div class="t">${esc(r.desc || r.category)}</div><div class="s">${money(r.amount, r.currency)} ${r.frequency === 'Weekly' ? 'a week' : r.frequency === 'Monthly' ? 'a month' : r.frequency.toLowerCase()}</div><div class="s">${r.active ? 'Next ' + esc(A.fmtDay(nextDue(r))) : 'Paused'}</div></div>
        <button class="pill-btn" data-action="toggle-rule" data-id="${r.id}">${r.active ? 'Pause' : 'Resume'}</button>
        <button class="pill-btn icon-only bad" data-action="delete-rule" data-id="${r.id}" aria-label="Delete rule">${icon('trash')}</button></div>`).join('')
      : `<div class="row muted">No recurring transactions. Choose Repeat when adding rent, salary or a subscription.</div>`;
    return { title: 'Recurring transactions', body: `<div class="screen"><div class="rows">${rules}</div>
      <p class="footer-note">Due entries are added when you open the app. Insights also spots repeating payments you have not automated yet.</p></div>` };
  },
  statements() {
    const imports = store.imports.slice(0, 6).map((im) => `<div class="row tall">${setTile('doc', 6)}
        <div class="txt"><div class="t">${esc(im.name || 'Import')}</div><div class="s">${im.count} ${im.count === 1 ? 'transaction' : 'transactions'}${im.from ? ', ' + esc(A.fmtDay(im.from)) + ' to ' + esc(A.fmtDay(im.to)) + ' ' + esc(im.to.slice(0, 4)) : ''}</div><div class="s">Added ${esc(new Date(im.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}</div></div>
        <button class="pill-btn bad" data-action="undo-import" data-id="${im.id}">Undo</button></div>`).join('');
    const taught = Object.keys(store.merchants).length;
    return { title: 'Statement history', body: `<div class="screen"><button class="btn primary block" data-action="import-open">${icon('import')} Add a bank statement</button>
      ${imports ? `<div class="rows">${imports}</div>` : `<div class="empty">${iconFill('receipt')}<h3>No statements yet</h3><p>Statements you add show here, and one tap undoes a whole import.</p></div>`}
      <p class="footer-note">${store.imports.length ? 'Undo removes everything that came from that import and nothing else. ' : ''}${taught ? `I have learned ${taught} ${taught === 1 ? 'name' : 'names'} from you. ` : ''}Excel, CSV and PDF statements work. Rows already in your list are left out.</p></div>` };
  },
  automation() {
    const st = store.settings;
    const dayOpts = Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === st.reportDay ? 'selected' : ''}>${ordinal(d)}</option>`).join('');
    return { title: 'Reminders and budgets', body: `<div class="screen"><div><div class="rows">
      <label class="row setting">${setTile('doc', 1)}<span class="grow">Monthly report reminder</span><input type="checkbox" data-action="toggle-reports" ${st.reportsEnabled ? 'checked' : ''}></label>
      ${st.reportsEnabled ? `<label class="row setting">${setTile('calendar', 8)}<span class="grow">Remind me on the</span><select data-action="set-report-day">${dayOpts}</select>${icon('chevD', 'chev')}</label>` : ''}</div>
      <p class="footer-note">${reportScheduleText()}</p></div>
      <div class="rows"><label class="row setting">${setTile('refresh', 5)}<span class="grow">Carry unspent budget to next month</span><input type="checkbox" data-action="toggle-rollover" ${st.budgetRollover ? 'checked' : ''}></label></div></div>` };
  },
  appearance() {
    const look = lookOf(), level = glassLevel(), mode = themeOf(), modes = [['auto', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']], mi = modes.findIndex(([id]) => id === mode);
    const swatch = [30, 54, 22, 80, 44, 100, 36, 62].map((h) => `<i style="height:${h}%"></i>`).join('');
    const tints = THEMES.map(([id, name]) => `<label class="tint" data-look="${id}"><input type="radio" name="look" value="${id}" data-action="set-look" ${look === id ? 'checked' : ''}><span class="sw" aria-hidden="true">${swatch}</span><span class="nm">${name}</span></label>`).join('');
    const bars = [40, 70, 28, 100, 52, 82, 34].map((h) => `<i style="height:${h}%"></i>`).join('');
    const styles = [['glass', 'iOS 27'], ['solid', 'Solid']].map(([id, name]) => `<label class="style"><input type="radio" name="style" value="${id}" data-action="set-glass" ${(id === 'glass') === glassOn() ? 'checked' : ''}><span class="pv pv-${id}" aria-hidden="true"><span class="bars">${bars}</span><span class="bar2"></span></span><span class="nm">${name}</span></label>`).join('');
    return { title: 'Appearance', body: `<div class="screen">
      <fieldset class="styles"><legend class="sr">Theme</legend>${styles}</fieldset>
      <div class="seg radios" role="radiogroup" aria-label="Light or dark" data-seg="mode" data-i="${mi}" style="--i:${mi};--n:3"><span class="seg-ind" aria-hidden="true"></span>${modes.map(([id, name]) => `<label class="${id === mode ? 'on' : ''}"><input type="radio" name="mode" value="${id}" data-action="set-theme" ${id === mode ? 'checked' : ''}>${name}</label>`).join('')}</div>
      <fieldset class="tints"><legend class="sr">Colour</legend>${tints}</fieldset>
      <div><div class="rows"><div class="glass-level"><span class="gl-name">Glass</span><span aria-hidden="true">Clear</span><input type="range" min="0" max="100" step="5" value="${level}" data-action="set-glass-level" aria-label="Glass, from clear to tinted" aria-valuetext="${level}% tinted"><span aria-hidden="true">Tinted</span></div></div>
      <p class="footer-note">${glassOn() ? 'Slide to Tinted if anything is hard to read.' : 'In the Solid theme only buttons, bars and menus are glass.'} With Reduce Transparency on in your phone’s settings, all glass turns solid.</p></div></div>` };
  },
  security() {
    const st = store.settings;
    return { title: 'Security', body: `<div class="screen"><div><div class="rows">
      <label class="row setting">${setTile('lock', 0)}<span class="grow">Require a PIN to open</span><input type="checkbox" data-action="toggle-pin" ${st.pinHash ? 'checked' : ''}></label></div>
      <p class="footer-note">A 4 to 6 digit code asked when the app opens. It cannot be recovered if you forget it.</p></div>
      ${vaultAvailable() ? `<div><div class="rows"><label class="row setting">${setTile('shield', 14)}<span class="grow">Lock saved data with a passphrase</span><input type="checkbox" data-action="toggle-encrypt" ${store.encrypted ? 'checked' : ''}></label></div>
      <p class="footer-note">Goes further than the PIN: it scrambles the data stored on this phone, receipt photos included, and you type it each time you open the app. If you forget it, nobody can get your data back, so keep a backup.</p></div>` : ''}</div>` };
  },
  data() {
    const st = store.settings;
    const lastExport = st.lastExport ? new Date(st.lastExport).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'never';
    const act = (action, ic, colour, label) => `<button class="row setting" data-action="${action}">${setTile(ic, colour)}<span class="grow">${label}</span>${icon('chevR', 'chev')}</button>`;
    return { title: 'Backup and export', body: `<div class="screen"><div><div class="rows">${act('export-backup', 'shield', 14, 'Save full backup')}${act('import-backup', 'undo', 1, 'Restore from backup')}</div>
      <p class="footer-note">Last export: ${lastExport}. Your data lives only in this browser on this phone. Clearing ${onIOS ? "Safari's" : "your browser's"} website data deletes it, so save a backup to ${onIOS ? 'Files or iCloud Drive' : 'your Downloads folder or a cloud drive'} regularly.</p></div>
      <div class="rows">${act('export-xlsx', 'share', 7, 'Export to Excel')}${act('export-csv', 'share', 5, 'Export to CSV')}</div>
      <div class="rows"><button class="row setting danger" data-action="erase"><span class="grow">Erase all transactions</span></button></div></div>` };
  },
  about() {
    const counts = CURRENCIES.map((c) => ({ c, n: store.transactions.filter((t) => t.currency === c.code).length })).filter((x) => x.n > 0);
    return { title: 'About and privacy', body: `<div class="screen"><div><div class="rows">
      ${counts.map((x) => `<div class="row setting"><span class="grow">${x.c.code} transactions</span><span class="value num">${x.n}</span></div>`).join('')}
      <div class="row setting"><span class="grow">All transactions</span><span class="value num">${store.transactions.length}</span></div>
      <div class="row setting"><span class="grow">Version</span><span class="value">6.1.0 (web)</span></div></div>
      <p class="footer-note">Everything is stored on this device only. Statements are read on this phone and never uploaded. The only request the app makes is for exchange rates, and only when a home currency is set.</p></div></div>` };
  },
};

function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

// ---------- Report (printable)
function reportActions(hash) {
  const standalone = window.navigator.standalone === true; // only an iPhone home-screen app cannot print; Android can
  const link = location.href.split('#')[0] + hash;
  // in a pushed screen the Back button replaces Close; this is the bar's action
  return standalone
    ? `<a class="bar-btn text" href="${esc(link)}" target="_blank" rel="noopener">Open in Safari</a>`
    : `<button class="bar-btn text" data-action="print-report">PDF</button>`;
}

function renderReport(key) {
  const items = ledger();
  const ins = insightsFor(items, key);
  const s = ins.summary;
  const m = (v) => money(v);
  const catTable = (title, totals, total) => `<h3>${title}</h3><table>${totals.map((t) => `<tr><td style="width:40%">${esc(t.name)}</td><td><div class="rbar"><div style="width:${(t.share * 100).toFixed(1)}%"></div></div></td><td class="m" style="width:44px;text-align:right">${A.fmtPct(t.share)}</td><td class="r" style="width:100px">${m(t.total)}</td></tr>`).join('')}<tr><td><b>Total</b></td><td></td><td></td><td class="r">${m(total)}</td></tr></table>`;
  const largest = items.filter((t) => A.inMonth(t, key) && t.type === 'Expense').sort((a, b) => b.amount - a.amount).slice(0, 10);
  return { title: 'Monthly report', actions: reportActions('#report-' + A.keyStr(key)), body: `<div class="report-page">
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
  return { title: 'Year in review', actions: reportActions('#year-' + year), body: `<div class="report-page">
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
    if (seen.has(id) || el.dataset.gone) continue; // a row that was swiped away has already left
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

// Every form has the same top: close on the left, the title, and the one action that saves on the right.
const sheetHead = (title, save, ok) => `<div class="sheet-head"><button class="cancel" data-action="sheet-cancel" aria-label="Cancel">${icon('x')}</button><h2>${title}</h2><button class="save" data-action="sheet-save" ${ok ? '' : 'disabled'}>${save}</button></div>`;

// ---- transaction form
function txForm({ tx = null, prefill = null, defaultRepeat = '' } = {}) {
  const type = tx?.type || prefill?.type || 'Expense';
  const src = tx || prefill;
  const v = {
    type, amount: src ? (src.origAmount ?? src.amount).toFixed(2) : '', category: src?.category || '',
    date: tx?.date || (prefill?.keepDate ? prefill.date : todayISO()), time: tx?.time || (prefill?.keepDate ? prefill.time : '') || '', desc: src?.desc || '', currency: src ? (src.origCurrency || src.currency) : store.settings.currency, repeat: defaultRepeat,
    account: tx?.account || (prefill ? prefill.account : store.settings.lastAccount) || '', tags: (src?.tags || []).join(', '),
    splits: [], catTouched: !!src, auto: null,
    owes: (prefill?.owes || []).map((o) => ({ ...o })), accAmount: src?.accAmount > 0 ? src.accAmount.toFixed(2) : '', accTouched: src?.accAmount > 0,
  };
  if (!tx && v.account && !v.accAmount && accountOf(v)?.currency !== v.currency) v.account = ''; // the account used last may be in another currency
  sheetState = { kind: 'tx', id: tx?.id || null, values: v, receipt: null, receiptChanged: false, hadReceipt: !!tx?.receipt, raw: tx?.raw || '' };
  renderTxForm();
  if (tx?.receipt) getReceipt(tx.id).then((blob) => { if (blob && sheetState && sheetState.id === tx.id) { sheetState.receipt = blob; paintReceipt(); } });
}

// An account in another currency is charged its own amount: 10 dollars may take 850 rupees from it.
const accountOf = (v) => store.accounts.find((a) => a.id === v.account);
const crossAcc = (v) => { const a = accountOf(v); return a && a.currency !== v.currency ? a : null; };
function guessAcc(v) {
  const a = crossAcc(v), n = num(v.amount);
  if (a && !v.accTouched) { const g = n > 0 ? store.inCurrency(n, v.currency, a.currency) : null; v.accAmount = g ? g.toFixed(2) : ''; }
}
const accHint = (v) => { const a = crossAcc(v); return !a ? '' : num(v.accAmount) > 0 ? `${a.name} changes by ${money(num(v.accAmount), a.currency)}.` : `Fill in the ${a.currency} amount, or the balance of ${a.name} will not change.`; };
const oweHint = (v) => { const ok = v.owes.filter((o) => o.person.trim() && num(o.amount) > 0), sum = ok.reduce((a, o) => a + num(o.amount), 0);
  return ok.length < v.owes.length ? 'Enter the name and how much they owe you.' : `${ok.map((o) => firstName(o.person.trim())).join(' and ')} will show under Who owes me, for ${money(sum, v.currency)}${ok.length > 1 ? ' in all' : ''}.${sum > (num(v.amount) || 0) + 0.004 ? ' That is more than the amount above.' : ''}`; };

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
  const expenseExtras = !editing && v.type === 'Expense';
  guessAcc(v);
  const foreign = crossAcc(v);
  const html = `${sheetHead(editing ? 'Edit' : v.type === 'Income' ? 'Money in' : 'Money out', editing ? 'Save' : 'Add', canSaveTx(v))}
  <div class="sheet-body">
    <div class="field amount-field ${v.type === 'Income' ? 'in' : 'out'}"><label for="f-amount" class="sr">Amount</label><div class="control"><input id="f-amount" class="amount num" inputmode="decimal" placeholder="0" value="${esc(v.amount)}" data-field="amount" aria-describedby="err-amount" autocomplete="off" ${editing ? '' : 'autofocus'}>
      <span class="cur-pill">${esc(v.currency)}${icon('chevD', 'ic-sm')}<select data-field="currency" aria-label="Currency">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></span></div>
      <div class="err" id="err-amount" role="alert"></div></div>
    <div class="seg" data-seg="ftype" data-i="${v.type === 'Income' ? 1 : 0}" style="--i:${v.type === 'Income' ? 1 : 0};--n:2"><span class="seg-ind" aria-hidden="true"></span>${['Expense', 'Income'].map((t) => `<button class="${v.type === t ? 'on' : ''}" aria-pressed="${v.type === t}" data-action="f-type" data-value="${t}">${t}</button>`).join('')}</div>
    <div><div class="fgroup"><div class="field"><label for="f-desc">Name</label><div class="control"><input id="f-desc" value="${esc(v.desc)}" data-field="desc" placeholder="Lidl, Rent, Uber" autocomplete="off"></div>
      ${suggestions.length ? `<div class="suggest">${suggestions.map((s) => `<button data-action="f-suggest" data-value="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}</div></div>
    ${st.raw ? `<p class="footer-note">Your bank wrote: <span class="rawbox">${esc(st.raw)}</span></p>` : ''}</div>
    <fieldset class="field cat-field"><legend>Category</legend>${catList.length
      ? `<div class="cat-pick" role="radiogroup" aria-label="Category">${catList.map((n) => `<label class="cat-opt" style="${catStyle(n)}"><input type="radio" name="f-category" value="${esc(n)}" data-field="category" ${n === v.category ? 'checked' : ''}><span class="tl">${iconFill(catIcon(n))}</span><span class="cn">${esc(n)}</span></label>`).join('')}</div>`
      : '<div class="hint warn">No categories yet. Add one in Plan, under Categories.</div>'}
      <div class="hint auto" id="auto-hint">${v.auto ? `${icon('sparkles', 'ic-sm')} Filled in from ${v.auto === 'keyword' ? 'the name' : 'your past entries'}` : ''}</div></fieldset>
    <div><div class="fgroup">
      <div class="field"><label for="f-date">Date</label><div class="control chips"><input id="f-date" type="date" value="${v.date}" data-field="date" aria-describedby="err-date"><input type="time" value="${esc(v.time)}" data-field="time" aria-label="Time (optional)"></div>
        <div class="err" id="err-date" role="alert"></div></div>
      ${accounts.length ? `<div class="field"><label>Account</label><div class="control"><select data-field="account" aria-label="Account"><option value="" ${!v.account ? 'selected' : ''}>None</option>${accounts.map((a) => `<option value="${a.id}" ${a.id === v.account ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}</select>${icon('chevD')}</div></div>` : ''}
      ${foreign ? `<div class="field"><label for="f-acc">${v.type === 'Income' ? 'Added to it' : 'Taken from it'}</label><div class="control"><input id="f-acc" class="num" inputmode="decimal" placeholder="0.00" value="${esc(v.accAmount)}" data-field="accAmount" aria-describedby="acc-hint" autocomplete="off"><span class="unit">${esc(foreign.currency)}</span></div></div>` : ''}
      ${editing ? '' : `<div class="field"><label>Repeat</label><div class="control"><select data-field="repeat" aria-label="Repeat"><option value="" ${!v.repeat ? 'selected' : ''}>Never</option><option value="Weekly" ${v.repeat === 'Weekly' ? 'selected' : ''}>Weekly</option><option value="Monthly" ${v.repeat === 'Monthly' ? 'selected' : ''}>Monthly</option></select>${icon('chevD')}</div></div>`}
      <div class="field"><label for="f-tags">Tags</label><div class="control"><input id="f-tags" value="${esc(v.tags)}" data-field="tags" placeholder="trip to Goa, work" autocomplete="off"></div></div></div>
      ${foreign ? `<p class="footer-note" id="acc-hint">${esc(accHint(v))}</p>` : ''}
      ${v.repeat ? `<p class="footer-note">Recorded on this date, then added for you every ${v.repeat === 'Weekly' ? 'week' : 'month'}. Manage it in Plan, under Recurring transactions.</p>` : ''}</div>
    ${expenseExtras && v.splits.length ? `<div class="field"><label>Split across categories</label><div class="fgroup">
      ${v.splits.map((s, i) => `<div class="control split"><select data-split="category" data-i="${i}" aria-label="Category of part ${i + 1}">${names.map((n) => `<option value="${esc(n)}" ${n === s.category ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><input class="num" inputmode="decimal" placeholder="0.00" value="${esc(s.amount)}" data-split="amount" data-i="${i}" aria-label="Amount of part ${i + 1}"><button data-action="f-split-remove" data-i="${i}" aria-label="Remove part">${icon('x')}</button></div>`).join('')}
      ${v.splits.length < 5 ? `<button class="act" data-action="f-split-add">${icon('plus')} Add another part</button>` : ''}</div>
      <div class="hint ${Math.abs(remaining) > 0.004 ? 'warn' : ''}">${Math.abs(remaining) > 0.004 ? `${money(Math.abs(remaining), v.currency)} ${remaining > 0 ? 'still to assign' : 'too much'}. The parts must add up to the amount above.` : 'Parts add up. The category above is ignored.'}</div></div>` : ''}
    ${expenseExtras && v.owes.length ? `<div class="field"><label>Someone owes me for this</label><div class="fgroup">${v.owes.map((o, i) => `<div class="control split"><input value="${esc(o.person)}" data-owe="person" data-i="${i}" placeholder="Who?" aria-label="Who owes you" autocomplete="off"><input class="num" inputmode="decimal" placeholder="0.00" value="${esc(o.amount)}" data-owe="amount" data-i="${i}" aria-label="How much they owe"><button data-action="f-owe-remove" data-i="${i}" aria-label="Remove">${icon('x')}</button></div>`).join('')}
      ${v.owes.length < 12 ? `<button class="act" data-action="f-owe-add">${icon('plus')} Add another person</button>` : ''}</div>${personChips(v.owes[v.owes.length - 1].person)}
      <div class="hint" id="owe-hint">${esc(oweHint(v))}</div></div>` : ''}
    <div class="fgroup acts">${expenseExtras && !v.splits.length ? `<button class="act" data-action="f-split-add">${icon('grid')} Split across categories</button>` : ''}
      ${expenseExtras && !v.owes.length ? `<button class="act" data-action="f-owe-add">${icon('people')} Someone owes me for this</button>` : ''}
      <div id="receipt-box">${receiptHTML()}</div><input type="file" id="file-receipt" accept="image/*" class="hidden" aria-label="Choose a receipt photo">
      ${editing ? `<button class="act" data-action="f-repeat-today">${icon('refresh')} Add again for today</button>` : ''}</div>
    ${editing ? `<div class="fgroup acts"><button class="act bad" data-action="f-delete">Delete transaction</button></div>` : ''}
  </div>`;
  paintSheet(html, st);
}

function receiptHTML() {
  const st = sheetState;
  if (st.receipt) return `<div class="thumb-row"><img class="thumb" alt="Receipt" data-action="view-receipt"><button class="pill-btn bad" data-action="f-receipt-remove">Remove photo</button></div>`;
  if (st.hadReceipt && !st.receiptChanged) return `<div class="thumb-row" aria-busy="true"><span class="skel thumb"></span><span class="sr">Loading photo…</span></div>`;
  return `<button class="act" data-action="f-receipt-add">${icon('camera')} Add receipt photo</button>`;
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
  if (v.owes.some((o) => !(o.person.trim() && num(o.amount) > 0))) return false;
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
  const base = { type: v.type, category: v.category, date: v.date, desc: (v.desc || '').trim(), currency: v.currency, time: v.time || undefined, account: v.account || undefined, accAmount: crossAcc(v) && num(v.accAmount) > 0 ? num(v.accAmount) : undefined, tags: tags.length ? tags : undefined };
  const repeat = (part) => { if (v.repeat && !st.id) store.addRule({ type: v.type, desc: base.desc, currency: v.currency, frequency: v.repeat, startDate: v.date, account: base.account ?? null, tags: base.tags, accAmount: base.accAmount, category: v.category, amount, ...part }); };
  let saved;
  if (st.id) {
    const changes = { ...base, amount };
    if (st.receiptChanged) changes.receipt = !!st.receipt;
    store.updateTransaction(st.id, changes);
    saved = store.transactions.find((t) => t.id === st.id);
    if (st.receiptChanged) { if (st.receipt) await putReceipt(st.id, st.receipt); else await deleteReceipt(st.id); }
  } else if (v.splits.length) {
    const group = uid();
    let rest = base.accAmount; // each part takes its share of what the account was charged
    v.splits.forEach((s, i) => {
      const accAmount = base.accAmount === undefined ? undefined : i === v.splits.length - 1 ? Math.round(rest * 100) / 100 : Math.round((base.accAmount * num(s.amount) / amount) * 100) / 100;
      if (accAmount !== undefined) rest -= accAmount;
      saved = store.addTransaction({ ...base, category: s.category, amount: num(s.amount), accAmount, group });
      repeat({ category: s.category, amount: num(s.amount), accAmount });
    });
    if (st.receipt) { store.updateTransaction(saved.id, { receipt: true }); await putReceipt(saved.id, st.receipt); }
  } else {
    saved = store.addTransaction({ ...base, amount, receipt: st.receipt ? true : undefined });
    if (st.receipt) await putReceipt(saved.id, st.receipt);
    repeat({});
  }
  if (!st.id && saved) for (const o of v.owes) store.addOwed({ person: o.person.trim(), amount: num(o.amount), currency: v.currency, date: v.date, note: base.desc, txId: saved.id });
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
  if (b.remaining < -0.004) return `${data.category} is over budget by ${money(-b.remaining, data.currency)}`;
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
  const html = `${sheetHead(`${editing ? 'Edit category' : 'New category'}`, 'Save', v.name.trim() && !dup)}
  <div class="sheet-body">
    <div class="field"><label>Name</label><div class="control"><input value="${esc(v.name)}" data-field="name" placeholder="Category name" ${editing ? '' : 'autofocus'}></div>${dup ? '<div class="hint warn">A category with this name already exists.</div>' : ''}</div>
    ${editing ? `<div class="field"><label>Type</label><div class="control"><span style="padding:12px 0">${v.type}</span></div><div class="hint">Renaming also updates the transactions that use this category.</div></div>`
      : `<div class="seg" data-seg="ctype" data-i="${v.type === 'Income' ? 1 : 0}" style="--i:${v.type === 'Income' ? 1 : 0};--n:2"><span class="seg-ind" aria-hidden="true"></span>${['Expense', 'Income'].map((t) => `<button class="${v.type === t ? 'on' : ''}" aria-pressed="${v.type === t}" data-action="f-ctype" data-value="${t}">${t}</button>`).join('')}</div>`}
    ${v.type === 'Expense' ? `<div class="field"><label>Monthly budget</label><div class="control"><input class="num" inputmode="decimal" placeholder="No budget" value="${esc(v.budget)}" data-field="budget"><select data-field="budgetCurrency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.budgetCurrency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div>
      <div class="hint">Plan shows how much of this limit is used each month: amber from 80%, red when over. Leave empty for no budget.</div></div>` : ''}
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
  const html = `${sheetHead(`${editing ? 'Edit account' : 'New account'}`, 'Save', v.name.trim())}
  <div class="sheet-body">
    <div class="field"><label>Name</label><div class="control"><input value="${esc(v.name)}" data-field="name" placeholder="e.g. Cash, Bank, Credit card" ${editing ? '' : 'autofocus'}></div></div>
    <div class="field"><label>Starting balance</label><div class="control"><input class="num" inputmode="decimal" placeholder="0.00" value="${esc(v.opening)}" data-field="opening"><select data-field="currency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div>
      <div class="hint">What the account held before you started recording here. The balance then follows your transactions and transfers.</div>${editing && store.uncounted(st.id) ? `<div class="hint warn">${plural(store.uncounted(st.id), 'payment')} in another currency ${store.uncounted(st.id) === 1 ? 'is' : 'are'} not counted yet. Open ${store.uncounted(st.id) === 1 ? 'it' : 'each one'} and fill in what this account was charged.</div>` : ''}</div>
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
  const v = { from: a[0]?.id || '', to: a[1]?.id || '', amount: '', toAmount: '', toTouched: false, date: todayISO(), note: '' };
  sheetState = { kind: 'transfer', id: null, values: v };
  renderTransferForm();
}
// Between two currencies, what leaves and what arrives are two amounts.
function transferEnds(v) { const from = store.accounts.find((a) => a.id === v.from), to = store.accounts.find((a) => a.id === v.to); return { from, to, cross: !!(from && to && from.currency !== to.currency) }; }
function guessArrival(v) { const { from, to, cross } = transferEnds(v), n = num(v.amount); if (cross && !v.toTouched) { const g = n > 0 ? store.inCurrency(n, from.currency, to.currency) : null; v.toAmount = g ? g.toFixed(2) : ''; } }
const canSaveTransfer = (v) => { const { from, to, cross } = transferEnds(v); return !!(from && to && v.from !== v.to && num(v.amount) > 0 && v.date && (!cross || num(v.toAmount) > 0)); };
function renderTransferForm() {
  const st = sheetState, v = st.values;
  guessArrival(v);
  const { from, to, cross } = transferEnds(v);
  const opts = (sel) => store.accounts.map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('');
  const ok = canSaveTransfer(v);
  const html = `${sheetHead(`Transfer`, 'Save', ok)}
  <div class="sheet-body">
    <div class="field"><label>From</label><div class="control"><select data-field="from">${opts(v.from)}</select>${icon('chevD')}</div></div>
    <div class="field"><label>To</label><div class="control"><select data-field="to">${opts(v.to)}</select>${icon('chevD')}</div>${v.from && v.from === v.to ? '<div class="hint warn">Choose two different accounts.</div>' : ''}</div>
    <div class="field"><label>Amount${from ? ` (${from.currency})` : ''}</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.amount)}" data-field="amount" autofocus></div></div>
    ${cross ? `<div class="field"><label>What arrives (${to.currency})</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0.00" value="${esc(v.toAmount)}" data-field="toAmount"></div><div class="hint">The accounts use different currencies, so fill in both amounts.${v.toAmount && !v.toTouched ? ' This one is worked out from the saved exchange rate.' : ''}</div></div>` : ''}
    <div class="field"><label>Date</label><div class="control"><input type="date" value="${v.date}" data-field="date"></div></div>
    <div class="field"><label>Note (optional)</label><div class="control"><input value="${esc(v.note)}" data-field="note" placeholder="e.g. ATM withdrawal"></div></div>
  </div>`;
  paintSheet(html, st);
}
function saveTransfer() {
  const v = sheetState.values;
  if (!canSaveTransfer(v)) return;
  const { from, cross } = transferEnds(v);
  store.addTransfer({ date: v.date, from: v.from, to: v.to, amount: num(v.amount), currency: from.currency, note: v.note.trim(), toAmount: cross ? num(v.toAmount) : null });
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
const timeLeft = (m) => { const d = Math.max(Math.ceil(m * 30.44 - 0.01), 0); return m >= 1 ? monthsText(m) : d === 0 ? 'today' : plural(d, 'day'); };
const monthsText = (m) => { const x = Math.round(m * 10) / 10; return `${x} ${x === 1 ? 'month' : 'months'}`; };
function goalDraft(v) { return { target: num(v.target), currency: v.currency, startDate: v.startDate, deadline: v.deadline || null, opening: num(v.opening) || 0, income: v.income }; }
function goalPlanHTML(v) {
  if (!(num(v.target) > 0) || !v.startDate) return `<p class="plan-empty">Fill in the target above. Your plan is worked out for you and shows up here.</p>`;
  const id = sheetState?.id || 'draft', mineToo = store.goals.find((g) => g.id === id);
  const p = A.goalPlans([...store.goals.filter((g) => g.id !== id), { ...goalDraft(v), id, createdAt: mineToo?.createdAt ?? Date.now() }], store.transactions, new Date()).get(id);
  const m = (x) => money(x, v.currency);
  const row = (label, value, note = '') => `<div class="plan-row"><span>${label}</span><span class="num">${value}</span></div>${note ? `<div class="plan-note">${note}</div>` : ''}`;
  const verdict = (text, kind = '') => `<div class="plan-verdict ${kind}">${text}</div>`;
  if (p.remaining === 0) return verdict('Goal reached. What you have already saved covers it.', 'good');
  const rows = [row('Still to save', m(p.remaining), p.used > 0 ? `${m(p.used)} of what you kept is counted for your other goals` : '')], soon = p.hasDeadline && p.monthsLeft < 1;
  if (p.hasDeadline && v.deadline < todayISO()) return rows.join('') + verdict('That deadline has passed. Pick a later date.', 'warn');
  if (p.hasDeadline) {
    rows.push(row('Time left', timeLeft(p.monthsLeft)), row(soon ? 'Save before then' : 'Save each month', m(p.needSave)));
    if (p.hasHistory && !soon) rows.push(row('Earn each month', m(p.needEarn), `${m(p.needSave)} to save, plus about ${m(p.usualExpense)} you usually spend`));
  }
  if (p.hasHistory) {
    const src = p.sources.length > 1 ? p.sources.map((x) => `${esc(x.name)} ${m(x.perMonth)}`).join(' · ') : '';
    rows.push(row('You earn now', m(p.usualIncome), src), row('You spend now', m(p.usualExpense)));
  }
  if (p.hasDeadline && p.expectedCount) rows.push(row('Expected extra income', m(p.expectedInPeriod), soon ? '' : `About ${m(p.expectedPerMonth)} a month on average`));
  let msg = '', kind = '';
  const known = p.hasHistory || p.expectedInPeriod > 0;
  if (p.hasDeadline) {
    if (!known) msg = 'Add a few months of entries and I will show whether your income is enough.';
    else if (soon) { msg = p.enough ? `You usually keep about ${m(Math.max(p.projectedSave, 0))} in that time, which is enough.` : `You usually keep about ${m(Math.max(p.projectedSave, 0))} in that time, so ${m(p.gap)} is missing. A later date would help.`; kind = p.enough ? 'good' : 'warn'; }
    else if (p.enough) { msg = `Your income is enough. You would save about ${m(Math.max(p.projectedSave, 0))} a month and need ${m(p.needSave)}.`; kind = 'good'; }
    else {
      msg = `Short by ${m(p.gap)} a month${p.expectedInPeriod > 0 ? ', even with your expected income' : ''}. To close the gap, earn that much more each month or spend that much less.`;
      msg += p.finishISO ? ` At your current pace you reach it around ${A.fmtMonthYear(p.finishISO)}.` : ' At your current pace you would not reach it.';
      kind = 'warn';
    }
  } else if (p.finishISO) { msg = `At your usual pace you reach it around ${A.fmtMonthYear(p.finishISO)} (about ${monthsText(p.finishMonths)}).`; kind = 'good'; }
  else if (p.detail === 'Your other goals come first') msg = 'What you keep each month goes to your other goals first. Add a deadline here to move it forward.';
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
  const html = `${sheetHead(`${editing ? 'Edit goal' : 'New savings goal'}`, 'Save', ok)}
  <div class="sheet-body">
    <div class="field"><label>Name</label><div class="control"><input value="${esc(v.name)}" data-field="name" placeholder="e.g. Emergency fund, Trip to Japan" ${editing ? '' : 'autofocus'}></div></div>
    <div class="field"><label>Target</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0" value="${esc(v.target)}" data-field="target"><select data-field="currency" style="flex:0 0 auto">${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === v.currency ? 'selected' : ''}>${c.code}</option>`).join('')}</select></div></div>
    <div class="field"><label>Already saved (optional)</label><div class="control"><input class="amount num" inputmode="decimal" placeholder="0" value="${esc(v.opening)}" data-field="opening"></div><div class="hint">Money you already have for this goal, outside what this app has recorded.</div></div>
    <div class="field"><label>Counting from</label><div class="control"><input type="date" value="${v.startDate}" data-field="startDate"></div><div class="hint">Everything you keep (income minus expenses) from this date counts towards the goal.</div></div>
    <div class="field"><label>Deadline (optional)</label><div class="control"><input type="date" value="${v.deadline}" data-field="deadline"></div>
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

// Deleting always offers Undo. `after` closes the form when the delete came from one.
function removeTx(id, after = null) {
  const open = store.owed.filter((d) => d.txId === id && leftOf(d) > 0.004), item = store.deleteTransaction(id), back = store.reopenDebts(new Set([id]));
  after?.();
  // money that had marked a debt as paid is gone, so the debt is open again; a debt this entry began with is only mentioned
  const who = back.people[0] || (open[0] && { person: open[0].person, amount: leftOf(open[0]), currency: open[0].currency });
  toast(who ? `Deleted. ${firstName(who.person)} ${back.people.length ? 'again' : 'still'} ${owes(who.person)} you ${money(who.amount, who.currency)}` : 'Deleted', { label: 'Undo', fn: () => { store.restoreTransaction(item); store.undoRepay(back.before); toast('Restored'); } });
  if (item?.receipt) setTimeout(() => { if (!store.transactions.some((t) => t.id === id)) deleteReceipt(id); }, 9500);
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
  else if (a === 'month-menu') openMonthMenu(btn);
  else if (a === 'whole-month') { showDay(0); screenEl('dashboard').querySelector('#tape')?.focus({ preventScroll: true }); }
  else if (a === 'tx-filter-menu') {
    const f = ui.tx;
    growMenu({ trigger: btn, label: 'Filter by category', width: 272,
      items: [{ id: '', label: 'All categories', checked: !f.category, icon: icon('grid') }, ...(ui.txCategories || []).map((n) => ({ id: n, label: n, checked: f.category === n, icon: iconFill(catIcon(n)), style: catStyle(n) }))],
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
  else if (a === 'quick-add') { const t = store.transactions.find((x) => x.id === btn.dataset.id); if (t) txForm({ prefill: t }); }
  else if (a === 'edit') { const t = store.transactions.find((x) => x.id === btn.dataset.id); if (t) txForm({ tx: t }); }
  else if (a === 'show-category') showActivity({ category: btn.dataset.category });
  else if (a === 'open-cat') pushRoute({ kind: 'cat', name: btn.dataset.category }, describe(btn));
  else if (a === 'open-place') showActivity({ search: btn.dataset.q });
  else if (a === 'ins-all') { ui.insAll = !ui.insAll; render(); }
  else if (a === 'ins-pulse') { ui.insPulse = btn.dataset.value; render(); }
  else if (a === 'ins-when') { ui.insWhen = btn.dataset.value; render(); }
  else if (a === 'ins-range') { ui.insRange = +btn.dataset.value; render(); }
  else if (a === 'ins-cell') { const say = btn.closest('.card').querySelector('.tg-say'); btn.parentElement.querySelectorAll('.on').forEach((c) => c.classList.remove('on')); btn.classList.add('on'); if (say) say.textContent = btn.dataset.say; haptic('selection'); }
  else if (a === 'show-income-all') showActivity({ type: 'Income' });
  else if (a === 'show-category-all') showActivity({ type: 'Expense' });
  else if (a === 'tx-type') { ui.tx.type = btn.dataset.value; render(); }
  else if (a === 'tx-clear-category') { ui.tx.category = ''; render(); }
  else if (a === 'tx-clear-day') { ui.tx.day = ''; render(); }
  else if (a === 'tx-clear-range') { ui.tx.from = ''; ui.tx.to = ''; render(); }
  else if (a === 'tx-clear-size') { ui.tx.min = 0; ui.tx.max = 0; render(); }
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
    if (t && g) { const r = recordRepayment(g.name, t.amount, t.currency, t.date, { txId: t.id }); if (r) toast(`${firstName(g.name)} paid back ${money(r.got, t.currency)}`, { label: 'Undo', fn: () => { store.undoRepay(r.before); toast('Undone'); } }); }
  }
  else if (a === 'owed-ignore') { store.setSetting('owedIgnore', [...(store.settings.owedIgnore || []), btn.dataset.tx]); }
  else if (a === 'f-person') { const v = sheetState.values; if (sheetState.kind === 'owed') { v.person = btn.dataset.value; renderOwedForm(); } else if (sheetState.kind === 'tx') { const o = v.owes.find((x) => !x.person.trim()) || v.owes[v.owes.length - 1]; if (o) o.person = btn.dataset.value; renderTxForm(); } }
  else if (a === 'f-owe-add') { const v = sheetState.values; v.owes.push({ person: '', amount: v.owes.length ? '' : v.amount }); renderTxForm(); [...document.querySelectorAll('#sheet [data-owe="person"]')].pop()?.focus(); }
  else if (a === 'f-owe-remove') { sheetState.values.owes.splice(+btn.dataset.i, 1); renderTxForm(); }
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
      removeTx(id, closeSheet);
    }
  }
  else if (a === 'toast-action') { const fn = toast.fn; toast.fn = null; $('#toast').classList.remove('show'); if (fn) fn(); }
  else if (a === 'f-repeat-today') { const t = store.transactions.find((x) => x.id === sheetState.id); if (t) { store.addTransaction({ type: t.type, category: t.category, amount: t.amount, desc: t.desc, currency: t.currency, date: todayISO(), account: t.account, accAmount: t.accAmount, tags: t.tags }); closeSheet(); toast('Added again for today'); } }
  else if (a === 'f-delete-category') { const c = store.categories.find((x) => x.id === sheetState.id); if (c && await ask(`Transactions already filed under "${c.name}" keep the name. You just won't be able to pick it for new ones.`, { title: 'Delete this category?' })) { store.deleteCategory(c.id); closeSheet(); toast('Deleted'); } }
  else if (a === 'f-delete-account') { const c = store.accounts.find((x) => x.id === sheetState.id); if (c && await ask('Transactions keep their details; they just stop pointing at this account. Transfers stay in the list, so your other balances do not change.', { title: `Delete ${c.name}?` })) { store.deleteAccount(c.id); closeSheet(); toast('Deleted'); } }
  else if (a === 'f-delete-goal') { if (await ask('Delete this goal?')) { store.deleteGoal(sheetState.id); closeSheet(); toast('Deleted'); } }
  else if (a === 'toggle-rule') { const r = store.rules.find((x) => x.id === btn.dataset.id); if (r) { if (r.active) store.updateRule(r.id, { active: false }); else { store.resumeRule(r.id); const n = processRecurring().added; toast(n ? `${r.desc || r.category} was due today and is added` : `Next on ${A.fmtDay(nextDue(r))}`); } } }
  else if (a === 'delete-rule') { if (await ask('Transactions already added are kept.', { title: 'Delete this recurring rule?' })) store.deleteRule(btn.dataset.id); }
  else if (a === 'make-rule') {
    const d = btn.dataset;
    // start one period after the last payment so nothing is recorded twice
    store.addRule({ type: 'Expense', category: d.category, amount: +d.amount, desc: d.desc, currency: d.currency, frequency: d.frequency, startDate: d.last,
      account: [...store.transactions].filter((t) => t.type === 'Expense' && t.desc === d.desc && t.date === d.last)[0]?.account ?? null });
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
    const im = store.imports.find((x) => x.id === btn.dataset.id), batch = new Set(store.transactions.filter((t) => t.batch === btn.dataset.id).map((t) => t.id));
    if (im && await ask(`This removes the ${im.count} transactions that came from this import, and nothing else. The names you taught me are kept.${store.owed.some((d) => (d.paid || []).some((p) => batch.has(p.txId))) ? ' Debts that one of them had marked as paid are open again.' : ''}`, { title: 'Undo this import?', confirmText: 'Undo import' })) { store.reopenDebts(batch); const n = store.undoImport(im.id); catIndex = null; ui.pickedInitial = false; toast(`Removed ${n} transactions`); }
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
  if (el.dataset.action === 'what-if') { whatIfMoved(el); return; }
  if (el.dataset.split && sheetState?.kind === 'tx') {
    const s = sheetState.values.splits[+el.dataset.i]; if (s) s[el.dataset.split] = el.value;
    const save = $('#sheet .save'); if (save) save.disabled = !canSaveTx(sheetState.values);
    const hint = el.closest('.field')?.querySelector('.hint');
    if (hint) { const v = sheetState.values; const rem = (num(v.amount) || 0) - v.splits.reduce((a, x) => a + (num(x.amount) || 0), 0); hint.className = 'hint' + (Math.abs(rem) > 0.004 ? ' warn' : ''); hint.textContent = Math.abs(rem) > 0.004 ? `${money(Math.abs(rem), v.currency)} ${rem > 0 ? 'still to assign' : 'too much'}. The parts must add up to the amount above.` : 'Parts add up. The category above is ignored.'; }
    return;
  }
  if (el.dataset.owe && sheetState?.kind === 'tx') {
    const v = sheetState.values, o = v.owes[+el.dataset.i]; if (o) o[el.dataset.owe] = el.value;
    const save = $('#sheet .save'), h = $('#owe-hint'); if (save) save.disabled = !canSaveTx(v); if (h) h.textContent = oweHint(v);
    return;
  }
  if (el.dataset.field && sheetState) {
    sheetState.values[el.dataset.field] = el.value;
    if (sheetState.kind === 'tx' && ['amount', 'accAmount'].includes(el.dataset.field)) { // the amount in the account's own currency follows until it is typed by hand
      const v = sheetState.values, box = $('#f-acc'), h = $('#acc-hint'), o = $('#owe-hint');
      if (el.id === 'f-acc') v.accTouched = !!el.value.trim(); else if (box) { guessAcc(v); box.value = v.accAmount; }
      if (h) h.textContent = accHint(v); if (o) o.textContent = oweHint(v);
    }
    if (sheetState.kind === 'transfer' && ['amount', 'toAmount'].includes(el.dataset.field)) {
      const v = sheetState.values, box = $('#sheet [data-field="toAmount"]');
      if (el === box) v.toTouched = !!el.value.trim(); else if (box) { guessArrival(v); box.value = v.toAmount; }
    }
    if (el.dataset.field === 'desc' && sheetState.kind === 'tx') {
      const box = el.closest('.field').querySelector('.suggest'); const s = suggestionsFor(sheetState.values); if (box) box.innerHTML = s.map((x) => `<button data-action="f-suggest" data-value="${esc(x)}">${esc(x)}</button>`).join('');
      clearTimeout(descTimer); descTimer = setTimeout(() => { if (sheetState?.kind === 'tx') autoFill(sheetState.values); }, 250);
    }
    if (sheetState.kind === 'goal' && GOAL_PLAN_FIELDS.has(el.dataset.field)) refreshGoalPlan();
    const save = $('#sheet .save');
    if (save) {
      const k = sheetState.kind, v = sheetState.values;
      save.disabled = k === 'tx' ? !canSaveTx(v) : k === 'cat' || k === 'acc' ? !(v.name || '').trim() : k === 'goal' ? !(v.name.trim() && num(v.target) > 0 && v.startDate) : k === 'transfer' ? !canSaveTransfer(v) : k === 'owed' ? !canSaveOwed(v) : k === 'repay' ? !(num(v.amount) > 0) : save.disabled;
    }
  }
  if (sheetState?.kind === 'repay' && el.dataset.field === 'amount') { const h = $('#repay-hint'); if (h) h.textContent = repayHint(sheetState.values); }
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
      if (['repeat', 'currency', 'account'].includes(el.dataset.field)) renderTxForm();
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
  else if (a === 'f-record') { if (sheetState) sheetState.values.record = el.checked; }
  else if (a === 'toggle-reports') store.setSetting('reportsEnabled', el.checked);
  else if (a === 'set-theme') { store.setSetting('theme', el.value); applyTheme(); }
  else if (a === 'set-look') { store.setSetting('look', LOOKS.includes(el.value) ? el.value : 'indigo'); applyTheme(); }
  else if (a === 'set-glass') { store.setSetting('glass', el.value === 'glass'); applyTheme(); }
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
      const r = store.restoreBackup(text); catIndex = null; adoptCurrency(); applyTheme(); if (store.settings.homeCurrency) refreshRates().then((ok) => { if (ok) render(); }); ui.pickedInitial = false; render();
      const n = await importReceipts(r.receipts);
      const left = r.skipped ? ` ${r.skipped} damaged ${r.skipped === 1 ? 'row was' : 'rows were'} left out.` : '';
      const pl = (k, one, many) => `${k} ${k === 1 ? one : many}`;
      await notify(`Restored ${pl(r.transactions, 'transaction', 'transactions')}, ${pl(r.categories, 'category', 'categories')} and ${pl(r.rules, 'recurring rule', 'recurring rules')}${n ? ` and ${pl(n, 'receipt photo', 'receipt photos')}` : ''}.${r.budgets || r.settings ? ` ${[r.budgets ? pl(r.budgets, 'budget', 'budgets') : '', r.settings ? 'your settings' : ''].filter(Boolean).join(' and ').replace(/^y/, 'Y')} came back too.` : ''}${left}`, 'Restore');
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
  showLock('set', 'Choose a 4 to 6 digit PIN');
  let first = '';
  const handler = async (e) => {
    const b = e.target.closest('[data-action="pin"]'); const done = e.target.closest('[data-action="pin-done"]');
    if (!b && !done) return;
    e.stopImmediatePropagation();
    if (b) { if (pinEntry.length < 6) { pinEntry += b.dataset.value; renderDots(); } if (pinEntry.length >= 4) $('#pin-done')?.classList.remove('hidden'); }
    if (done) {
      if (!first) { first = pinEntry; pinEntry = ''; $('#lock h2').textContent = 'Enter it again'; renderDots(); $('#pin-done').classList.add('hidden'); }
      else if (first === pinEntry) { store.state.settings.pinLen = first.length; store.setSetting('pinHash', await sha(first)); document.removeEventListener('click', handler, true); hideLock(); toast('PIN set'); render(); }
      else { $('#pin-err').textContent = 'The PINs did not match'; first = ''; pinEntry = ''; $('#lock h2').textContent = 'Choose a 4 to 6 digit PIN'; renderDots(); }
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
  const screens = { dashboard: renderDashboard, insights: renderInsights, transactions: renderTransactions, plan: renderPlan };
  let html = screens[tab]();
  const b = banners();
  html = html.replaceAll('<!--banners-->', b ? `<div class="banners">${b}</div>` : '');
  // entrance animations (bars filling, columns growing) play when a section or month opens, not on every small update
  const enterKey = `${tab}|${A.keyStr(ui.month)}|${A.keyStr(ui.insightsMonth)}`;
  if (sc._enterKey !== enterKey) { sc.dataset.enter = ''; clearTimeout(sc._enterT); sc._enterT = setTimeout(() => { delete sc.dataset.enter; }, 900); }
  sc._enterKey = enterKey;
  keepState(sc, () => { sc.innerHTML = html; });
  stale.delete(tab);
  bindTitle(sc);
  if (tab === 'insights') bindInsights(sc);
  if (tab === 'insights') bindSwipeTabs(sc, { index: ui.insightsPage, onIndex: (i) => { ui.insightsPage = i; } });
  if (tab === 'dashboard') bindMonth(sc);
  if (tab === 'insights') { const head = sc.querySelector('.ins-head'), size = () => sc.style.setProperty('--ins-h', `${head.offsetHeight}px`); size(); new ResizeObserver(size).observe(head, { box: 'border-box' }); } // the pages run under the header in the iOS 27 theme
  slideSegs(sc);
}

// Month's two gestures: drag along the tape to read a day, drag the figure sideways to change the month.
function bindMonth(sc) {
  bindTape(sc.querySelector('#tape'), { days: mv.days.length, max: mv.upTo, today: mv.today, onDay: (d, { tick = true } = {}) => { if (d !== ui.day && tick) haptic('selection'); showDay(d); } });
  bindMonthSwipe(sc.querySelector('.hero-move'), { canNext: () => !A.keyEq(ui.month, A.currentKey()), onStep: (dir) => { ui.month = dir > 0 ? A.nextKey(ui.month) : A.prevKey(ui.month); render(); return screenEl('dashboard').querySelector('.hero-move'); } });
}

function render() {
  if (!screenEl(ui.tab)) return;
  for (const t of ROOT) stale.add(t);
  if (stack && stack.depth) { keepState(stack.top().el, () => stack.refresh()); bindInsights(stack.top().el); slideSegs(stack.top().el); }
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
  tintBar();
  rollNumbers();
}

// Activity, filtered: used by category rows, the calendar and the "see all" links.
function showActivity(filter) {
  ui.tx = { search: '', type: 'All', category: '', day: '', from: '', to: '', min: 0, max: 0, ...filter };
  stale.add('transactions');
  selectTab('transactions', { top: true });
}

// Screens that open on top of a section.
function renderRoute(r) {
  if (r.kind === 'categories') return renderCategories();
  if (r.kind === 'owed') return renderOwed();
  if (r.kind === 'cat') return categoryView(r.name);
  if (r.kind === 'report') return renderReport({ year: +r.key.slice(0, 4), month: +r.key.slice(5, 7) });
  if (r.kind === 'year') return renderYear(r.year);
  return SECTIONS[r.kind]();
}
function pushRoute(route, opener) {
  stack.push(route, opener);
  const el = stack.top().el;
  bindTitle(el); bindInsights(el); slideSegs(el); rollNumbers();
}

store.subscribe(() => { catIndex = null; if (!sheetState) renderAnimated(); });

function applyTheme() {
  const r = document.documentElement, look = lookOf(), mode = themeOf();
  if (look === 'indigo') r.removeAttribute('data-look'); else r.dataset.look = look;
  if (mode === 'auto') r.removeAttribute('data-theme'); else r.dataset.theme = mode;
  r.toggleAttribute('data-glass', glassOn());
  r.style.setProperty('--gl', String(glassLevel() / 100)); // 0 is the clearest glass, 1 the most tinted
  try { localStorage.setItem(GLASS_KEY, JSON.stringify({ on: glassOn(), level: glassLevel() })); } catch { /* only saves a flash at start */ }
  for (const build of lenses) build();
  tintBar();
}
// The browser and status bar take the colour that is under them: the colour field while Month shows it, the page otherwise.
function tintBar() {
  const month = screenEl('dashboard');
  const field = !glassOn() && ui.tab === 'dashboard' && !stack?.depth && month?.hasAttribute('data-on-field') ? month.querySelector('.hero') : null;
  const layer = stack?.depth ? stack.top().el : document.getElementById('root');
  const c = getComputedStyle(field || layer || document.body).backgroundColor;
  if (c) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c);
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => tintBar());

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
    { id: 'expense', label: 'Money out', icon: icon('arrowOut') },
    { id: 'income', label: 'Money in', icon: icon('arrowIn') },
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
  const { added } = processRecurring();
  if (added) setTimeout(() => toast(`${added} recurring ${added === 1 ? 'transaction' : 'transactions'} added`), 600);
  // the shell: four section screens, the floating pill, the + button and the stack of pushed screens
  $('#app').innerHTML = ROOT.map((t) => `<section class="tab-screen" id="screen-${t}" data-screen="${t}" aria-label="${ROOT_LABEL[t]}" ${t === ui.tab ? '' : 'hidden'}></section>`).join('');
  $('#tabbar').innerHTML = `<div class="brand" aria-hidden="true"><span class="mark"><i></i><i></i><i></i><i></i><i></i></span><span>Exp Tracker</span></div><div class="pill-row"><span class="pill-ind" aria-hidden="true"></span>${[['dashboard', 'month'], ['transactions', 'activity'], ['insights', 'insights'], ['plan', 'plan']].map(([t, ic]) => `<button type="button" class="pill-tab" data-action="go" data-tab="${t}" data-tabbtn="${t}">${tabIcon(ic)}<span class="pill-label">${ROOT_LABEL[t]}</span></button>`).join('')}</div>`;
  const fab = $('#fab');
  fab.innerHTML = `<span class="fab-ic">${icon('plus')}</span><span class="fab-label">Add transaction</span>`;
  holdForShortcuts(fab, openAddMenu);
  pill = new Pill($('#tabbar'));
  pill.select(ui.tab, { instant: true });
  // Glass: the floating bar bends what is behind its edges (where the browser can)
  const blur = 'blur(var(--gblur)) saturate(1.8)'; // the slider's blur, after the lens
  lenses = [addLens($('#tabbar'), { blur, when: () => !window.matchMedia(WIDE).matches })];
  stack = new Stack({
    host: $('#stack'), root: $('#root'), render: renderRoute, rootTitle: () => ROOT_LABEL[ui.tab],
    onChange: (depth, revealing) => {
      if (revealing && stale.has(ui.tab)) renderTab(ui.tab);
      const covered = depth > 0 && !window.matchMedia(WIDE).matches;
      $('#tabbar').inert = covered; $('#fab').inert = covered;
      document.body.classList.toggle('pushed', depth > 0);
      tintBar();
    },
  });
  // the pill minimizes while you read down a long screen, and comes back when you scroll up
  $('#app').addEventListener('scroll', (e) => { const t = e.target; if (!t.matches?.('.tab-screen, .page') || !t.closest?.(`#screen-${ui.tab}`)) return; pill.feedScroll(t); }, { capture: true, passive: true });
  $('#app').addEventListener('fieldchange', tintBar);
  bindRowSwipe($('#app'), { onDelete: removeTx });
  bindSheetDrag($('#sheet'), { enabled: () => !window.matchMedia(WIDE).matches, onDismiss: (v) => { sheetThrow = v; const c = $('#sheet [data-action="sheet-cancel"]'); if (c) c.click(); else closeSheet(); } });
  applyTheme();
  initInsights({ store, ui, money, moneyHTML, signed, catBadge, setTile, icon, txRow, ledger, insightsFor, cur });
  initEntry({ toast, ledger, cur, moneyHTML, insights: () => insightsFor(ledger(), A.currentKey()), show: showActivity, go: (t, b) => { if (ROOT.includes(t)) selectTab(t); else pushRoute({ kind: t }, describe(b)); },
    edit: (prefill) => txForm({ prefill, defaultRepeat: prefill.repeat }) });
  initImport({
    confirmLeave: () => ask('Nothing has been added yet.', { title: 'Leave without adding?', confirmText: 'Leave', danger: false }),
    confirmMismatch: (n) => ask(`${n} ${n === 1 ? 'row does' : 'rows do'} not add up with the balance column on your statement. An amount may be misread, or a row may be missing. Compare with your statement before you continue.`, { title: 'The totals do not match', confirmText: 'Add anyway', danger: false }),
    done: (r) => {
      catIndex = null;
      if (r.currency !== store.settings.currency || store.settings.showAll) { store.state.settings.showAll = false; store.setSetting('currency', r.currency); }
      ui.month = A.keyOf(r.to); ui.insightsMonth = A.keyOf(r.to); ui.pickedInitial = true;
      ui.tx = { search: '', type: 'All', category: '', day: '', from: '', to: '', min: 0, max: 0 };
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
    if (document.visibilityState === 'visible') { const n = processRecurring().added; if (n) toast(`${n} recurring added`); if (store.settings.pinHash && !ui.locked && pinMode === null) { if (Date.now() - (init.hidAt || 0) > 60000) { ui.locked = true; showLock('unlock', 'Enter your PIN'); } } }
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
