// One colour and one icon per category, the same everywhere: lists, filters, the form, the import review and the charts.
// Presentation only: nothing here is saved, and nothing here changes how a transaction is sorted or counted.
import { iconFor } from './analytics.js';

// The built-in categories get hand-picked colours, so the ones that usually appear in the same month stay easy to tell apart.
// Numbers refer to --cat-1 … --cat-14 in app.css (each has a light and a dark value). 0 is the quiet grey used for "Other".
const COLOURS = {
  rent: 1, groceries: 7, 'food & dining': 4, transport: 6, fuel: 10, utilities: 2, 'phone & internet': 13, health: 8,
  insurance: 12, shopping: 3, entertainment: 11, subscriptions: 9, travel: 5, education: 2, family: 11,
  'gifts & donations': 8, 'fees & charges': 12, 'cash withdrawal': 10, other: 0,
  salary: 14, freelance: 5, business: 6, investments: 9, 'gifts received': 3, refunds: 13, 'other income': 0,
};
const SLOTS = 13; // categories you add yourself get one of --cat-1 … --cat-13, worked out from the name so it never changes

export function catColor(name) {
  const n = String(name || '').trim().toLowerCase();
  let slot = COLOURS[n];
  if (slot === undefined) {
    let h = 0;
    for (const ch of n) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    slot = (h % SLOTS) + 1;
  }
  return `var(--cat-${slot})`;
}

// The app's own name matching (analytics.js), with a few categories that used to share an icon given one of their own.
const OWN = [['health', 'health'], ['medical', 'health'], ['salary', 'wallet'], ['freelance', 'laptop'], ['invest', 'trendUp'],
  ['fees', 'receipt'], ['charges', 'receipt'], ['subscription', 'subs']];

export function catIcon(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('paid back') || n.includes('lent')) return iconFor(name);
  for (const [k, v] of OWN) if (n.includes(k)) return v;
  return iconFor(name);
}

// A style attribute value that hands an element its category colour (read by .ic-wrap, chips and chart marks as var(--cat)).
export const catStyle = (name) => `--cat:${catColor(name)}`;
