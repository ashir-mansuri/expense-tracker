// The small AI inside the app. A neural network (weights in brain-model.js) reads what is typed in English, or in Gujarati
// written with English letters or Gujarati script, and says what each word means and what is wanted. It only understands:
// every figure in an answer comes from ask.js and think.js, which work it out from your entries. All of it runs on this phone.
import { matchCategory, matchAccount } from './quick.js';

// ------------------------------------------------------------------ the network
let M = null, P = null, loading = null;
export const ready = () => !!P;
export function load() {
  loading ||= import('./brain-model.js').then(({ default: m }) => {
    const bin = atob(m.data), bytes = Int8Array.from(bin, (c) => c.charCodeAt(0)), w = {}; let at = 0;
    for (const [k, shape, scale] of m.meta) { const n = shape.reduce((a, b) => a * b, 1), f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = bytes[at + i] * scale; w[k] = f; at += n; }
    M = { tags: m.tags, intents: m.intents, B: m.meta[0][1][0], D: m.meta[0][1][1], H: m.meta[2][1][0] }; P = w;
  });
  return loading;
}
const hash = (s) => { let h = 0x811c9dc5; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0; return 1 + (h % (M.B - 1)); };
// A word is the sum of its letter groups, so a spelling it has never seen still lands near the ones it knows.
function letters(x) {
  if (x[0] === '<') return [hash(x)];
  const s = `^${x}$`, g = ['w' + s];
  for (const n of [2, 3, 4]) for (let i = 0; i + n <= s.length; i++) g.push(s.slice(i, i + n));
  return g.slice(0, 26).map(hash);
}
function think(words) {
  const { D, H } = M, NT = M.tags.length, NI = M.intents.length, T = words.length;
  const e = words.map((w) => { const v = new Float32Array(D), g = letters(w), z = Math.sqrt(g.length); for (const i of g) for (let d = 0; d < D; d++) v[d] += P.E[i * D + d] / z; return v; });
  const layer = (from, size, bias, W, reach, step) => from.map((_, t) => {
    const v = Float32Array.from(bias), n = 2 * reach + 1;
    for (let k = 0; k < n; k++) { const q = from[t + (k - reach) * step]; if (!q) continue; for (let d = 0; d < size; d++) { const x = q[d]; if (!x) continue; const o = (k * size + d) * H; for (let j = 0; j < H; j++) v[j] += x * W[o + j]; } }
    for (let j = 0; j < H; j++) if (v[j] < 0) v[j] = 0;
    return v;
  });
  const h1 = layer(e, D, P.b1, P.c1, 2, 1), h2 = layer(h1, H, P.b2, P.c2, 1, 2);
  for (let t = 0; t < T; t++) for (let j = 0; j < H; j++) h2[t][j] += h1[t][j];
  const tags = h2.map((v, t) => { let best = -Infinity, b = 0; for (let j = 0; j < NT; j++) { let s = P.tb[j]; for (let d = 0; d < H; d++) s += v[d] * P.t[d * NT + j]; for (let d = 0; d < D; d++) s += e[t][d] * P.t[(H + d) * NT + j]; if (s > best) { best = s; b = j; } } return M.tags[b]; });
  const all = new Float32Array(2 * H);
  for (let d = 0; d < H; d++) { let top = -Infinity, sum = 0; for (const v of h2) { if (v[d] > top) top = v[d]; sum += v[d]; } all[d] = top; all[H + d] = sum / T; }
  const score = Array.from({ length: NI }, (_, j) => { let x = P.ib[j]; for (let d = 0; d < 2 * H; d++) x += all[d] * P.i[d * NI + j]; return x; });
  const top = Math.max(...score), ex = score.map((x) => Math.exp(x - top)), z = ex.reduce((a, b) => a + b, 0);
  let gu = P.lb[0]; for (let d = 0; d < 2 * H; d++) gu += all[d] * P.l[d];
  return { tags, wants: ex.map((x, j) => [M.intents[j], x / z]).sort((a, b) => b[1] - a[1]), gu };
}

// ------------------------------------------------------------------ words
// Gujarati script, letter by letter, into the way people type it: કેટલો → ketalo
const CONS = { ક: 'k', ખ: 'kh', ગ: 'g', ઘ: 'gh', ચ: 'ch', છ: 'chh', જ: 'j', ઝ: 'z', ટ: 't', ઠ: 'th', ડ: 'd', ઢ: 'dh', ણ: 'n', ત: 't', થ: 'th', દ: 'd', ધ: 'dh', ન: 'n', પ: 'p', ફ: 'f', બ: 'b', ભ: 'bh', મ: 'm', ય: 'y', ર: 'r', લ: 'l', વ: 'v', શ: 'sh', ષ: 'sh', સ: 's', હ: 'h', ળ: 'l' };
const VOW = { અ: 'a', આ: 'aa', ઇ: 'i', ઈ: 'i', ઉ: 'u', ઊ: 'u', એ: 'e', ઐ: 'ai', ઓ: 'o', ઔ: 'au', ઍ: 'e', ઑ: 'o', ઋ: 'ru' };
const SIGN = { 'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au', 'ૅ': 'e', 'ૉ': 'o', 'ૃ': 'ru', '્': '' };
export function toLatin(text) {
  if (!/[\u0A80-\u0AFF]/.test(text)) return text;
  const c = [...text.replace(/[૦-૯]/g, (x) => x.codePointAt(0) - 0x0AE6)]; let out = '';
  c.forEach((x, i) => {
    if (CONS[x]) { const n = c[i + 1]; out += CONS[x] + (n in SIGN || !n || !/[\u0A80-\u0AFF]/.test(n) ? '' : 'a'); }
    else if (x in VOW) out += VOW[x]; else if (x in SIGN) out += SIGN[x];
    else if (x === 'ં') out += /[\u0A85-\u0AB9]/.test(c[i + 1] || '') ? 'n' : ''; else if (x !== 'ઃ' && x !== 'ઁ') out += x;
  });
  return out;
}
const TIMES = { k: 1e3, hajar: 1e3, hajaar: 1e3, hazar: 1e3, hazaar: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, laakh: 1e5, lac: 1e5, lacs: 1e5, karod: 1e7, crore: 1e7, cr: 1e7 };
const WORD = new RegExp(`#[\\p{L}\\p{N}_-]+|\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?(?![\\d/])|(\\d[\\d,]*(?:\\.\\d+)?)(?:\\s*(${Object.keys(TIMES).join('|')})\\b)?(?:(?:st|nd|rd|th)\\b)?|[\\p{L}][\\p{L}\\p{M}'’&]*|\\?`, 'giu');
// "paanch divas", "be hajar": number words, only where something is counted
const COUNTS = { ek: 1, be: 2, tran: 3, trun: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chha: 6, saat: 7, aath: 8, nav: 9, das: 10 };
const COUNT = new RegExp(`\\b(${Object.keys(COUNTS).join('|')})\\s+(?=(?:divas|mahin|a+th?vad|haja|hazar|la+kh|varas|varsh|week|month))`, 'gi');
function split(text) {
  // "6e" and a "6" that closes a sentence are how છે is written in messages
  const s = toLatin(text).replace(COUNT, (_, n) => `${COUNTS[n.toLowerCase()]} `).replace(/\b6e\b/gi, 'che').replace(/\b6u\b/gi, 'chu').replace(/([a-z]\s+)6(?=\s*\??\s*$)/i, '$1che');
  return [...s.matchAll(WORD)].map((m) => {
    const raw = m[0];
    if (raw[0] === '#') return { raw, w: '', hash: true };
    if (/^\d+[/-]\d/.test(raw)) return { raw, w: 'today', day: raw };
    if (m[1]) return { raw, w: '<n>', num: Math.round(parseFloat(m[1].replace(/,/g, '')) * (m[2] ? TIMES[m[2].toLowerCase()] : 1) * 100) / 100 };
    return { raw, w: raw.toLowerCase().replace(/[’']s$/, '').replace(/[’'&]/g, '') };
  }).filter((x) => x.w || x.hash);
}

// Your own names, so that "swiggyma" and "ravine" are Swiggy and Ravi. Built once, until the entries change.
const END = /^(.{3,}?)(ne|no|na|ni|nu|ma|thi|e|ae|par|mathi)$/, PLAIN = /^(?:other|cash|withdrawal|salary|income|fees?|charges?|savings?|bank|account|card|wallet|the|and|for|from|total|money)$/;
let book = null, bookKey = '';
function names(ctx) {
  const items = ctx.items, key = `${items.length}|${ctx.categories.length}|${ctx.accounts.map((a) => a.name)}|${ctx.goals.map((g) => g.name)}|${ctx.people().map((p) => p.name)}|${Object.keys(ctx.taught || {}).length}`;
  if (book && key === bookKey) return book;
  const map = new Map(), low = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const put = (s, type, value) => { const k = low(s); if (k.length >= 3 && !PLAIN.test(k) && !/^[\d ]+$/.test(k) && !map.has(k)) map.set(k, { type, value }); };
  for (const p of ctx.people()) { put(p.name, 'person', p.name); put(p.name.split(' ')[0], 'person', p.name); }
  for (const a of ctx.accounts) { put(a.name, 'acc', a); for (const w of low(a.name).split(' ')) if (matchAccount(w, ctx.accounts) === a) put(w, 'acc', a); }
  for (const c of ctx.categories) { put(c.name, 'cat', c.name); for (const w of low(c.name).split(' ')) if (w.length > 3 && matchCategory(w, ctx.categories, { direct: true })?.name === c.name) put(w, 'cat', c.name); }
  for (const [k, v] of Object.entries(ctx.taught || {})) put(k.split('|')[0], 'place', k.split('|')[0]), map.get(low(k.split('|')[0])) && (map.get(low(k.split('|')[0])).cat = v);
  for (const t of items) if (t.desc && !/^(?:lent to|paid back by|borrowed from)\b/i.test(t.desc)) put(t.desc, 'place', t.desc);
  for (const g of ctx.goals) put(g.name, 'goal', g);
  book = map; bookKey = key;
  return map;
}

// Words that only Gujarati has. "chai 20, samosa 30" has none of them, and is read by the same exact rules as English.
const ONLY = /^(?:aa|aaje|aje|aaj|kale|kaale|na|ni|nu|ne|ma|ae|thi|mathi|maathi|pase|paase|upar|pachh?al|pachh?i|mate|maate|sathe|saathe|jode|ane|chh?[eou]|hat[oaiu]|su|shu|shun|kyaa?n?|kem|kone?|kona|kay[oaui]|darek?|roj|badh[oau]|akho|kul|haju|tame|tamne|hun?|mane|mar[eaiuo]|ame|udhaa?r|uchh?ina|pachh?a|nathi|nahi|nai|bolo|kaho|kari|karu|sakay|aapo|padsh?e|pade|chh?ell[aiou]|rupiya|paisa|parat|baa?ki|levana?|ga+y[aou]|gai|joiye|kev[iou]|vadhu|vadhare|ochh?[aou]|sauthi|karta|etle|yaad|saku|shaku)$|^(?:ketl|katl|chetl|kharch|vapar|vapr|aapy|apy[aou]|aapi|didh|lidh|kharid|thay|aavy|avy[aou]|mahin|mahen|maheen|a+th?vad|varas|varsh|varse|divas|kamai|kamay|kamaa?n|bacha[tv]|bachy|bachs|chukav|bharv|bhary|nakhy|kadhy|muky|jamy|khadh|maly[aou]|mokly|mangav|puravy|pahoch|ghatad|vadhy|vahech|sarerash|parmd|lev[au]|batav|karv|gaik|dhyey|salah|tamar|shikh|sikhy|kyar|sudhi|jan[eo]$)/;

// ------------------------------------------------------------------ reading a sentence
const OPEN = (t) => t === 'O' || t === 'SUBJ' || t === 'PERSON' || t.startsWith('C_') || t[0] === '<';
// { want, sure, others, gu, words: [{ raw, w, tag, num?, own? }] }; `sure` runs from 0 to 1.
export function read(text, ctx) {
  if (!P) return null;
  let words = split(text); const tags = words.filter((x) => x.hash).map((x) => x.raw); words = words.filter((x) => !x.hash).slice(0, 40);
  if (!words.length) return null;
  const first = think(words.map((x) => x.w)), map = names(ctx), out = [];
  for (let i = 0; i < words.length; i++) {
    let hit = null;
    for (let n = Math.min(4, words.length - i); n > 0 && !hit; n--) {
      const part = words.slice(i, i + n); if (part.some((x) => x.num !== undefined || x.day)) continue;
      const k = part.map((x) => x.w).join(' '), tail = part[n - 1].w.match(END), known = map.get(k) || (tail && map.get([...part.slice(0, -1).map((x) => x.w), tail[1]].join(' ')));
      if (known && (known.type === 'acc' || first.tags.slice(i, i + n).some(OPEN))) hit = { known, n, end: map.has(k) ? '' : tail[2] };
    }
    if (hit) { const raw = words.slice(i, i + hit.n).map((x) => x.raw).join(' '); out.push({ raw: hit.end ? raw.slice(0, -hit.end.length) : raw, w: `<${hit.known.type}>`, own: hit.known }); if (hit.end) out.push({ raw: hit.end, w: hit.end }); i += hit.n - 1; }
    else out.push(words[i]);
  }
  const r = out.length === words.length && !out.some((x) => x.own) ? first : think(out.map((x) => x.w));
  out.forEach((x, i) => { x.tag = x.num !== undefined ? 'N' : x.own ? x.w : r.tags[i]; if (x.tag[0] === '<' && !x.own) x.tag = 'SUBJ'; if (x.tag === 'N' && x.num === undefined) x.tag = 'O'; });
  // "jamya" is eating out; a verb that ends in -se or -she speaks of what is still to come
  for (const x of out) if (/^(?:jamy|jamv|khadh)/.test(x.w) && (x.tag === 'O' || x.tag === 'TAKE' || x.tag === 'SUBJ')) x.tag = 'C_food';
  const f = { want: r.wants[0][0], sure: r.wants[0][1], others: r.wants.slice(1, 4).map((x) => x[0]), gu: /[\u0A80-\u0AFF]/.test(text) || (r.gu > 0 && out.some((x) => ONLY.test(x.w))), words: out, tags, text };
  if (f.gu && (f.want === 'q_kept' || f.want === 'q_total') && out.some((x) => /^(?:bach|tha|thai|vapr|kharch|rahe|jashe|jase|kharcha|a?av|ja).*(?:she|se)$/.test(x.w)) && !/last/.test(periods(f).join())) { f.others = [f.want, ...f.others].slice(0, 3); f.want = 'q_forecast'; }
  // "atyar sudhi" is up to now, and a bill that came is money going out
  const turn = f.want === 'q_forecast' && out.some((x) => /^at+ya+r/.test(x.w)) && !out.some((x) => /(?:she|se)$/.test(x.w)) || f.want === 'q_income' && out.some((x) => x.tag === 'BILL') ? 'q_total' : null;
  if (turn) { f.others = [f.want, ...f.others.filter((x) => x !== turn)].slice(0, 3); f.want = turn; }
  const told = recall(f, ctx.said);
  if (told) { f.others = [f.want, ...f.others.filter((x) => x !== told)].slice(0, 3); f.want = told; f.sure = 1; f.told = true; }
  return f;
}

// What you corrected before. Only the bare words are kept, without names, amounts or dates.
const TIME = new Set(['THIS', 'LAST', 'NEXT', 'MONTH', 'WEEK', 'YEAR', 'DAY', 'TODAY', 'YESTERDAY', 'DAYBEFORE', 'WEEKEND', 'MONTHNAME', 'WEEKDAY', 'N', 'SINCE']);
const bare = (w) => w.replace(/h/g, '').replace(/([aeiou])\1+/g, '$1').replace(/w/g, 'v').replace(/[aeiou]$/, '');
export const skeleton = (f) => f.words.filter((x) => !TIME.has(x.tag) && !x.own && x.tag !== 'SUBJ' && x.tag !== 'PERSON' && !x.tag.startsWith('C_') && x.w !== '?').map((x) => bare(x.w)).filter(Boolean).join(' ');
function recall(f, said) {
  if (!said?.length) return null;
  const mine = new Set(skeleton(f).split(' ')); if (!mine.size || mine.has('')) return null;
  for (const [words, want] of [...said].reverse()) { const b = new Set(words.split(' ')), both = [...mine].filter((x) => b.has(x)).length; if (both / (mine.size + b.size - both) >= 0.8) return want; }
  return null;
}

// ------------------------------------------------------------------ from meanings to plain English, which ask.js and quick.js read
const MONTHS = [/^jan/, /^(?:f|ph)e/, /^mar/, /^(?:a|e)p/, /^may/, /^(?:jun|joo)/, /^jul/, /^(?:au|og|ag|ao)/, /^s[ea]/, /^(?:oc|ok|ak)/, /^n[ao]/, /^d[ei]/], MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = [[/^(?:sun|rav)/, 'sunday'], [/^(?:mon|som)/, 'monday'], [/^(?:tue|ma)/, 'tuesday'], [/^(?:wed|bu)/, 'wednesday'], [/^(?:thu|gur)/, 'thursday'], [/^(?:fri|su?h?uk|shuk)/, 'friday'], [/^(?:sat|s?h?an)/, 'saturday']];
// close to the month's name, not only its first letters: "diwali" is not December
const GU_MONTHS = ['januari', 'februari', 'march', 'epril', 'may', 'joon', 'julai', 'ogast', 'saptember', 'oktobar', 'navembar', 'disembar'];
const monthName = (w) => { const i = MONTHS.findIndex((re) => re.test(w)); if (i < 0) return null; const full = MONTH[i].toLowerCase(), slack = Math.max(1, Math.floor(full.length / 3)); return w === full.slice(0, w.length) && w.length >= 3 || w === 'sept' || distance(w, full) <= slack || distance(w, GU_MONTHS[i]) <= slack ? MONTH[i] : null; };
const dayName = (w) => (DAYS.find(([re]) => re.test(w)) || [])[1] || null;
export const ENGLISH = { C_grocery: 'groceries', C_veg: 'vegetables', C_milk: 'milk', C_rent: 'rent', C_light: 'electricity', C_water: 'water bill', C_gas: 'gas bill', C_medicine: 'medicine', C_clothes: 'clothes', C_food: 'food', C_snack: 'snacks', C_tea: 'tea', C_travel: 'travel', C_transport: 'taxi', C_fuel: 'petrol', C_phone: 'recharge', C_edu: 'tuition', C_gift: 'gift', C_donation: 'donation', C_insurance: 'insurance', C_gold: 'shopping', C_fun: 'movie', C_maid: 'family', C_home: 'family' };
const cashOf = (ctx) => ctx.accounts.find((a) => /cash|rokd/i.test(a.name)) || null, bankOf = (ctx) => { const l = ctx.accounts.filter((a) => a !== cashOf(ctx)); return l.length === 1 ? l[0] : null; };
const has = (f, ...t) => f.words.some((x) => t.includes(x.tag));

// The days it is about, as English words ("last 3 months"), one after the other
export function periods(f) {
  const w = f.words, out = [], unit = { DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' };
  for (let i = 0; i < w.length; i++) {
    const { tag } = w[i], a = w[i + 1], b = w[i + 2];
    if (w[i].day) out.push(`on ${w[i].day}`);
    else if ((tag === 'LAST' || tag === 'THIS') && a?.num !== undefined && b && unit[b.tag]) { out.push(b.tag === 'YEAR' ? `last ${a.num * 12} months` : `last ${a.num} ${unit[b.tag]}s`); i += 2; }
    else if (tag === 'LAST' && a?.tag === 'YESTERDAY') { out.push('yesterday'); i++; }
    else if ((tag === 'LAST' || tag === 'THIS' || tag === 'NEXT') && a && unit[a.tag] && a.tag !== 'DAY') { out.push(`${tag.toLowerCase()} ${unit[a.tag]}`); i++; }
    else if ((tag === 'LAST' || tag === 'THIS') && a?.tag === 'WEEKEND') { out.push(`${tag.toLowerCase()} weekend`); i++; }
    else if (tag === 'LAST' && a?.tag === 'WEEKDAY') { const d = dayName(a.w); if (d) out.push(`last ${d}`); i++; }
    else if (tag === 'TODAY') { if (a && /^sudhi/.test(a.w)) { out.push('in all'); i++; } else out.push('today'); }
    else if (tag === 'YESTERDAY') out.push('yesterday');
    else if (tag === 'DAYBEFORE') out.push('day before yesterday');
    else if (tag === 'WEEKEND') out.push('last weekend');
    else if (tag === 'WEEKDAY') { const d = dayName(w[i].w); if (d) out.push(`on ${d}`); }
    else if (tag === 'N' && a?.tag === 'MONTHNAME' && w[i].num <= 31 && Number.isInteger(w[i].num)) { const m = monthName(a.w); if (m) out.push(`on ${w[i].num} ${m}${b?.num >= 2000 && b.num < 2100 ? ' ' + b.num : ''}`); i++; }
    else if (tag === 'MONTHNAME') { const m = monthName(w[i].w); if (m) out.push(a && (a.tag === 'SINCE' || a.w === 'thi') ? `since ${m}` : `in ${m}${a?.num >= 2000 && a.num < 2100 ? ' ' + a.num : ''}`); }
    else if (tag === 'N' && w[i].num >= 2000 && w[i].num < 2100 && w[i - 1]?.tag !== 'MONTHNAME' && !a?.tag.startsWith('MONEY') && w.length > 2 && a?.w === 'ma') out.push(`in ${w[i].num}`);
  }
  return out;
}

// What it is about: a category, a shop or a name of yours, or a word for a kind of spending
export const distance = (a, b) => { if (Math.abs(a.length - b.length) > 2) return 9; let p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = r; } return p[b.length]; };
// Two things in one question ("petrol ane kariyanu ma"): each on its own, the same category only once
export function several(f, ctx) {
  const out = [];
  for (const x of f.words) if (x.tag === 'SUBJ' || x.tag.startsWith('C_') || x.tag === '<cat>' || x.tag === '<place>') { const s = about({ words: [x] }, ctx); if (s && !s.unknown && !out.some((y) => y.word.toLowerCase() === s.word.toLowerCase())) out.push(s); }
  return out;
}
export function about(f, ctx) {
  const runs = []; let run = null;
  f.words.forEach((x) => { const yes = x.tag === 'SUBJ' || x.tag === 'PERSON' || x.tag.startsWith('C_') || ['<cat>', '<place>', '<person>', '<goal>'].includes(x.tag); if (!yes) { run = null; return; } if (!run) runs.push(run = []); run.push(x); });
  if (!runs.length) return null;
  const pick = runs.find((r) => r.some((x) => x.own || x.tag.startsWith('C_'))) || runs[0], own = pick.find((x) => x.own);
  if (own?.own.type === 'cat') return { word: own.own.value, category: own.own.value };
  if (own?.own.cat) return { word: own.raw, category: own.own.cat };
  if (own) return { word: own.own.type === 'place' ? own.own.value : own.own.value.name || own.own.value, place: own.own.type === 'place' };
  const raw = pick.map((x) => x.raw).join(' ').toLowerCase(), known = names(ctx), in_ = (w) => ctx.items.some((t) => ` ${(t.desc || '').toLowerCase()}`.includes(' ' + w));
  const c = pick.find((x) => ENGLISH[x.tag]), cat = c && matchCategory(ENGLISH[c.tag], ctx.categories);
  if (in_(raw)) return { word: raw, place: true, kind: cat?.name };
  if (cat) return { word: cat.name, category: cat.name };
  // a small slip of the finger in a name you do have
  if (raw.length >= 5) { let best = null, d = raw.length >= 8 ? 3 : 2; for (const [k, v] of known) if (v.type !== 'acc') { const x = distance(raw, k); if (x < d) { d = x; best = v; } } if (best) return best.type === 'cat' ? { word: best.value, category: best.value } : { word: best.value.name || best.value }; }
  const plain = matchCategory(raw, ctx.categories);
  if (plain) return { word: plain.name, category: plain.name };
  // a word it does not know counts as a shop only where a shop would stand: "bigbazar ma", "at bigbazar"; otherwise it is left out
  const i = f.words.indexOf(pick[0]), next = f.words[i + pick.length]?.w || '', prev = f.words[i - 1]?.w || '';
  return f.words.length < 2 || /^(?:ma|par|per|upar|pachh?a[ld]|mate|thi|mathi|n[aoiu]|pase)$/.test(next) || /^(?:on|at|for|from|in|to|with)$/.test(prev) ? { word: raw, unknown: true } : null;
}

const ASKED = new Set(['q_total', 'q_income', 'q_kept', 'q_where', 'q_biggest', 'q_count', 'q_average', 'q_compare', 'q_balance', 'q_bills', 'q_owed', 'q_budget', 'q_safe', 'q_goal']);
export const isQuestion = (want) => ASKED.has(want);
export function question(f, ctx, only = null) {
  const p = periods(f), when = p[0] || '', s = only || about(f, ctx), on = s ? s.word : '', nums = f.words.filter((x) => x.tag === 'N' && !(x.num >= 2000 && x.num < 2100));
  const i = f.words.findIndex((x) => x.tag === 'N'), rest = f.words.slice(i + 1).map((x) => x.tag), size = i >= 0 && ['q_total', 'q_count'].includes(f.want) && !/^(?:last|on) .*\d/.test(when) ? (rest.includes('LESS') || has(f, 'UNDER') ? `under ${f.words[i].num}` : rest.includes('MORE') || has(f, 'OVER') ? `over ${f.words[i].num}` : '') : '';
  const line = (...x) => x.filter(Boolean).join(' ');
  const acc = f.words.find((x) => x.own?.type === 'acc')?.own.value || (has(f, 'CASH') && cashOf(ctx)) || null, who = f.words.find((x) => x.own?.type === 'person');
  switch (f.want) {
    case 'q_income': return line('how much did i earn', has(f, 'SALARY') && ctx.categories.some((c) => c.name === 'Salary') ? 'Salary' : has(f, 'C_home') ? '' : on, when) + '?';
    case 'q_kept': return line('how much did i save', when) + '?';
    case 'q_where': return line('where did my money go', when) + '?';
    case 'q_biggest': return line(nums.length ? `top ${Math.min(nums[0].num, 8)}` : '', 'biggest payments', s ? `on ${on}` : '', when) + '?';
    case 'q_count': return line('how many times', on, size, when) + '?';
    case 'q_average': return has(f, 'DAILY') || (has(f, 'DAY') && !when) ? line('average per day', on, when) + '?' : line('average', on, 'spending', 'per month') + '?';
    case 'q_compare': { const u = has(f, 'YEAR') ? 'year' : has(f, 'WEEK') ? 'week' : 'month', two = p.filter((x) => /^in /.test(x)).map((x) => x.slice(3)); return line(on, two.length > 1 ? `${two[0]} vs ${two[1]}` : `this ${u} vs last ${u}`) + '?'; }
    case 'q_balance': return line('balance', acc ? acc.name : '') + '?';
    case 'q_bills': return 'what bills are due?';
    case 'q_owed': return who ? `how much does ${who.own.value.split(' ')[0]} owe me?` : 'who owes me?';
    case 'q_budget': return s?.category ? `${s.category} budget?` : 'my budgets?';
    case 'q_safe': return i >= 0 ? `can i spend ${f.words[i].num}?` : 'how much can i spend a day?';
    case 'q_goal': { const g = f.words.find((x) => x.own?.type === 'goal')?.own.value; return line('goal', g ? g.name : '') + '?'; }
    default: return line('how much did i spend', s ? `on ${on}` : '', size, when) + '?';
  }
}

// ------------------------------------------------------------------ something to add, said in Gujarati
const COUNTED = /^(?:kilo|kg|gram|litre|liter|ltr|nang|nung|dozen|darjan|packet|plate|cup|kalak|minute|mitro|loko|jana|vaar|var)/;
export const isDeed = (want) => want.startsWith('d_');
// { text: the English sentence, meanings: what the words stand for, for the category } or { need: what is missing }
export function deed(f, ctx) {
  const w = f.words, tail = f.tags.length ? ' ' + f.tags.join(' ') : '', join = (l) => l.map((x) => (x.own?.type === 'person' ? x.own.value.split(' ')[0] : x.own?.type === 'place' ? x.own.value : x.raw)).join(' '), ago = w.findIndex((x, i) => x.tag === 'N' && w[i + 1]?.tag === 'DAY' && /^(?:peh?l|pahe?l|agau|ago)/.test(w[i + 2]?.w || ''));
  const amounts = w.filter((x, i) => x.tag === 'N' && !COUNTED.test(w[i + 1]?.w || '') && !(w[i + 1] && ['MONTH', 'YEAR', 'WEEK', 'DAY'].includes(w[i + 1].tag)) && !(w[i + 1]?.tag === 'MONTHNAME' && x.num <= 31) && !(w[i - 1]?.tag === 'MONTHNAME' && x.num >= 2000 && x.num < 2100)), amt = amounts[0]?.num;
  const day = ago >= 0 ? `${w[ago].num} days ago` : periods(f).find((p) => /^(?:on |yesterday|today|day before|last \w+day$)/.test(p)) || '';
  const often = has(f, 'EACH') || has(f, 'DAILY') ? (has(f, 'WEEK') ? ' every week' : has(f, 'MONTH') || w.some((x) => /mahin/.test(x.w)) ? ' every month' : '') : '';
  const accs = w.map((x, i) => ({ a: x.own?.type === 'acc' ? x.own.value : x.tag === 'CASH' ? cashOf(ctx) : x.tag === 'ACCOUNT' && !w.some((y) => y.own?.type === 'acc') ? bankOf(ctx) : null, next: w.slice(i + 1, i + 3).map((y) => y.w) })).filter((x) => x.a);
  const source = accs.find((x) => x.next.some((y) => /^(?:mathi|maathi|thi|thee|from|pasethi)$/.test(y))) || (w.some((x) => x.w === 'atm') && bankOf(ctx) ? { a: bankOf(ctx) } : undefined), into = accs.find((x) => x !== source);
  const things = w.filter((x) => x.tag === 'SUBJ' || x.tag.startsWith('C_') || ['<cat>', '<place>', '<goal>'].includes(x.tag) || (x.tag === 'BILL' && w.some((y) => y.tag.startsWith('C_'))));
  let people = w.filter((x) => x.tag === 'PERSON' || x.tag === '<person>');
  if (!people.length && ['d_lend', 'd_repay', 'd_debt', 'd_split'].includes(f.want)) people = w.filter((x, i) => x.tag === 'SUBJ' && /^(?:ne|e|ae|pase|paase|sathe|saathe|jode|ane)$/.test(w[i + 1]?.w || ''));
  const cat = things.map((x) => x.own?.type === 'cat' ? x.own.value : x.own?.cat || (ENGLISH[x.tag] && matchCategory(ENGLISH[x.tag], ctx.categories, { type: 'Expense' })?.name)).find(Boolean) || null;
  if (f.want !== 'd_unbudget' && !amt) return { need: 'amount' };
  const from = source ? ` from ${source.a.name}` : '';
  switch (f.want) {
    case 'd_lend': return people.length ? { text: `lent ${join(people.slice(0, 1))} ${amt} ${day}` } : { need: 'who' };
    case 'd_repay': return people.length ? { text: `${join(people.slice(0, 1))} paid me back ${amt} ${day}` } : { need: 'who' };
    case 'd_debt': return people.length ? { text: `${join(people.slice(0, 1))} owes me ${amt}` } : { need: 'who' };
    case 'd_split': { const n = w.find((x, i) => x.tag === 'N' && /^(?:mitro|dost|friend|jana|loko)/.test(w[i + 1]?.w || '')); return people.length || n ? { text: `split ${join(things)} ${n ? amounts.find((x) => x !== n)?.num ?? amt : amt} ${day} with ${n ? `${n.num} friends` : people.map((x) => join([x])).join(' and ')}`, category: cat } : { need: 'who' }; }
    case 'd_move': return source && into ? { text: `move ${amt} from ${source.a.name} to ${into.a.name} ${day}` } : source ? { text: `withdrew ${amt} from ${source.a.name} ${day}` } : { need: 'accounts' };
    case 'd_unbudget': return cat ? { text: `remove ${cat} budget` } : { need: 'category' };
    case 'd_budget': return cat ? { text: `${cat} budget ${amt}` } : { need: 'category' };
    case 'd_goal': { const m = w.find((x) => x.tag === 'MONTHNAME'), i = w.findIndex((x, k) => x.tag === 'N' && ['MONTH', 'YEAR', 'WEEK'].includes(w[k + 1]?.tag)); return things.length ? { text: `save ${amt} for ${join(things)}${m && monthName(m.w) ? ` by ${monthName(m.w)}` : i >= 0 ? ` in ${w[i].num} ${w[i + 1].tag.toLowerCase()}s` : has(f, 'NEXT') && has(f, 'MONTH') ? ' by next month' : has(f, 'YEAR') ? ' by this year' : ''}` } : { need: 'goal' }; }
    case 'd_income': { const kind = w.map((x) => (x.w.match(/^(bonus|refund|cashback|dividend|commission|vyaj|byaj|interest|incentive)/) || [])[1]).find(Boolean); if (kind) return { text: `${/yaj/.test(kind) ? 'interest received' : /comm|incen/.test(kind) ? `received for ${kind}` : kind} ${amt} ${things.length ? `from ${join(things)}` : ''} ${day}${often}` }; return { text: has(f, 'SALARY') ? `salary ${amt} ${day}${often}` : `received ${amt} ${people.length ? `from ${join(people.slice(0, 1))}` : things.length ? `for ${join(things)}` : ''} ${day}${often}` }; }
    default: {
      // several at once: "chai 20, nasto 50". The words before a sum belong to it, or the words after it when it opens the sentence.
      if (amounts.length > 1 && !things.some((x) => x.tag === '<person>')) {
        const lead = w.indexOf(amounts[0]) <= w.findIndex((x) => things.includes(x)), at = amounts.map((x) => w.indexOf(x)), parts = at.map((k, j) => things.filter((x) => { const q = w.indexOf(x); return lead ? q > k && q < (at[j + 1] ?? w.length) : q < k && q > (at[j - 1] ?? -1); }));
        if (parts.every((x) => x.length)) return { text: parts.map((x, j) => `${join(x)} ${amounts[j].num}${from}`).join(', ') + (day ? ` ${day}` : ''), categories: parts.map((l) => l.map((x) => ENGLISH[x.tag] && matchCategory(ENGLISH[x.tag], ctx.categories, { type: 'Expense' })?.name).find(Boolean) || null) };
      }
      const to = !things.length && people.length ? `to ${join(people.slice(0, 1))}` : join(things);
      return { text: `${to} ${amt} ${day}${from}${often}${tail}`.trim(), category: cat };
    }
  }
}
