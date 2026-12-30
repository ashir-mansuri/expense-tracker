// The Insights screens: charts you can hold and drag, the money flow, your usual next to this month, and "what if".
// insight.js works out the figures; this file draws them. Every chart also says its numbers in words above it, and can be
// read with the arrow keys.
import * as A from './analytics.js';
import * as I from './insight.js';
import { compact, heatmap } from './charts.js';
import { catStyle } from './catstyle.js';
import { SPRING, spring, clamp, mix, haptic, reduceMotion, lockAxis } from './motion.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let H = null; // what app.js lends: money, moneyHTML, signed, catBadge, setTile, icon, store, ui, ledger, insightsFor, cur, render, monthStepper, banner bits
export function initInsights(helpers) { H = helpers; }
const m = (v) => A.fmtRound(v, H.cur()), n1 = (v) => v.toFixed(1);
const sec = (title, meta, body, note = '') => `<section class="sec"><div class="sec-head"><h2>${title}</h2>${meta ? `<span class="meta">${meta}</span>` : ''}</div>${body}${note ? `<p class="footer-note">${note}</p>` : ''}</section>`;

// ------------------------------------------------------------------ a chart you can hold
// The words on top follow the finger; lift it and that day or month stays chosen until the round button (or a second tap)
// lets it go, the same as the bars on Month. spec: { id, label, n, vals, draw(w, h, vals, reveal), xs(w), y(i, vals, h)?, read(i), text(i), columns? }
const drawn = new Map(); // the figures each chart showed last, so a new month glides from the old one instead of jumping
const specs = new Map();
export function live(spec, { cls = '', back = 'Back' } = {}) {
  specs.set(spec.id, spec);
  return `<div class="lc ${cls}" data-lc="${esc(spec.id)}"><div class="lc-read">${spec.read(null)}</div><button type="button" class="lc-reset" hidden>${H.icon('x', 'ic-sm')} ${esc(back)}</button>
    <div class="lc-plot" role="slider" tabindex="0" aria-label="${esc(spec.label)}" aria-valuemin="0" aria-valuemax="${spec.n}" aria-valuenow="0" aria-valuetext="${esc(spec.text(null))}"><div class="lc-svg" aria-hidden="true"></div>${spec.columns ? '' : '<span class="lc-line" aria-hidden="true"></span><span class="lc-dot" aria-hidden="true"></span>'}</div>${spec.legend || ''}</div>`;
}

function mount(el) {
  const spec = specs.get(el.dataset.lc);
  if (!spec) return;
  const plot = el.querySelector('.lc-plot'), svg = el.querySelector('.lc-svg'), read = el.querySelector('.lc-read'), reset = el.querySelector('.lc-reset');
  const line = el.querySelector('.lc-line'), dot = el.querySelector('.lc-dot');
  const before = drawn.get(spec.id);
  let vals = spec.vals, reveal = 1, held = null, shown = null, x = 0, drag = null, anim = null, size = { w: 0, h: 0 }, xs = [];
  const paint = () => {
    size = { w: plot.clientWidth, h: plot.clientHeight };
    if (!size.w) return;
    xs = spec.xs(size.w);
    svg.innerHTML = spec.draw(size.w, size.h, vals, reveal);
    if (shown !== null) mark();
  };
  // the figures move from what was drawn before to what is true now
  const same = before && before.length === vals.length;
  if (!reduceMotion() && (!before || (same && before.some((v, i) => v !== vals[i])))) {
    const from = same ? before : null, to = spec.vals;
    if (from) vals = from; else reveal = 0;
    requestAnimationFrame(() => { spring(0, 1, { ...SPRING.move, ...(from ? {} : { stiffness: 60, damping: 15.5 }), restDelta: 0.002, restSpeed: 0.02, onUpdate: (t) => {
      if (!el.isConnected) return;
      if (from) vals = to.map((v, i) => (Number.isFinite(from[i]) && Number.isFinite(v) ? mix(from[i], v, t) : v)); else reveal = clamp(t, 0, 1);
      if (t === 1) { vals = to; reveal = 1; }
      paint();
    } }); });
  }
  drawn.set(spec.id, spec.vals);
  const put = (px) => { x = px; if (!line) return; const y = yAt(px); line.style.transform = `translate3d(${n1(px)}px,0,0)`; dot.style.transform = `translate3d(${n1(px)}px,${n1(y)}px,0)`; };
  const yAt = (px) => { // the dot rides on the line between two days
    let i = xs.findIndex((v) => v >= px); if (i < 0) i = xs.length - 1;
    const a = Math.max(0, i - 1), t = i === a ? 0 : clamp((px - xs[a]) / (xs[i] - xs[a]), 0, 1);
    return mix(spec.y(a, vals, size.h), spec.y(i, vals, size.h), t);
  };
  const mark = () => {
    el.classList.toggle('picked', shown !== null);
    if (spec.columns) svg.querySelectorAll('[data-i]').forEach((g) => g.classList.toggle('on', +g.dataset.i === shown));
    else if (shown !== null && !drag) put(xs[shown]);
  };
  const say = (i, { tick = false } = {}) => {
    if (i === shown) return;
    if (tick && i !== null) haptic('selection');
    shown = i;
    read.innerHTML = spec.read(i);
    reset.hidden = held === null && !(drag && i !== null);
    plot.setAttribute('aria-valuenow', i === null ? 0 : i + 1);
    plot.setAttribute('aria-valuetext', spec.text(i));
    mark();
  };
  const at = (px) => { let b = 0; for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - px) < Math.abs(xs[b] - px)) b = i; return b; };
  const hold = (i) => { held = i; say(i); reset.hidden = i === null; };
  const settle = () => { if (spec.columns || shown === null) return; anim?.stop(); const to = xs[shown]; if (reduceMotion()) { put(to); return; } anim = spring(x, to, { ...SPRING.snappy, restDelta: 0.2, onUpdate: put }); };
  const clampX = (px) => clamp(px, xs[0], xs[xs.length - 1]);
  plot.addEventListener('pointerdown', (e) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || !xs.length) return;
    anim?.stop();
    const left = plot.getBoundingClientRect().left, px = e.clientX - left, i = at(px);
    drag = { id: e.pointerId, left, sx: e.clientX, sy: e.clientY, before: held, tapped: i === held, axis: e.pointerType === 'mouse' ? 'x' : null };
    try { plot.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ }
    say(i, { tick: true }); put(clampX(px));
  });
  plot.addEventListener('pointermove', (e) => {
    const px = e.clientX - (drag ? drag.left : plot.getBoundingClientRect().left);
    if (!drag) { if (e.pointerType === 'mouse' && xs.length) { anim?.stop(); say(at(px)); put(clampX(px)); } return; } // a mouse reads without pressing
    if (drag.id !== e.pointerId) return;
    drag.axis ??= lockAxis(e.clientX - drag.sx, e.clientY - drag.sy, 6, 0.8);
    if (Math.abs(e.clientX - drag.sx) > 6) drag.tapped = false;
    say(at(px), { tick: true }); put(clampX(px));
  });
  const finish = (e, cancelled) => {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag; drag = null;
    if (cancelled) { hold(d.before); return; } // the finger was scrolling the page
    if (d.tapped) { hold(null); return; }
    hold(shown); settle();
  };
  plot.addEventListener('pointerup', (e) => finish(e, false));
  plot.addEventListener('pointercancel', (e) => finish(e, true));
  plot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !drag) { say(held); if (held !== null) settle(); } });
  plot.addEventListener('keydown', (e) => {
    const last = spec.n - 1, now = shown;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? (now === null ? spec.start : now + 1) : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? (now === null ? spec.start : now - 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'Escape' && now !== null ? -1 : null;
    if (to === null) return;
    e.preventDefault(); e.stopPropagation();
    if (to === -1 && e.key === 'Escape') { hold(null); return; }
    const from = now === null ? null : xs[now];
    hold(clamp(to, 0, last)); if (from !== null) { x = from; settle(); }
  });
  reset.addEventListener('click', () => { hold(null); plot.focus({ preventScroll: true }); });
  paint();
  let seen = plot.clientWidth;
  new ResizeObserver(() => { if (plot.clientWidth !== seen) { seen = plot.clientWidth; paint(); } }).observe(plot);
}

// ------------------------------------------------------------------ drawing
const lineTo = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n1(x)} ${n1(y)}`).join('');
const area = (up, down) => `${lineTo(up)}${lineTo([...down].reverse()).replace('M', 'L')}Z`;
const column = (x, y, w, base, r = 4) => { const h = base - y, q = Math.min(r, w / 2, Math.max(h, 0)); return h <= 0.2 ? '' : `M${n1(x)} ${n1(base)}V${n1(y + q)}Q${n1(x)} ${n1(y)} ${n1(x + q)} ${n1(y)}H${n1(x + w - q)}Q${n1(x + w)} ${n1(y)} ${n1(x + w)} ${n1(y + q)}V${n1(base)}Z`; };
// the top of a scale: the next number whose half is round too
const niceTop = (v) => { const e = 10 ** Math.floor(Math.log10(Math.max(v, 1))); return e * [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((f) => f * e >= v - 1e-9); };
const grid = (w, h, top, pad, left = false) => [0.5, 1].map((f) => { const y = pad.t + (h - pad.t - pad.b) * (1 - f); return `<line x1="${pad.l}" x2="${w - pad.r}" y1="${n1(y)}" y2="${n1(y)}" class="grid"/><text x="${left ? pad.l : w}" y="${n1(left ? y - 5 : y + 4)}" text-anchor="${left ? 'start' : 'end'}" class="axis">${esc(compact(top * f))}</text>`; }).join('')
  + `<line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}" class="grid strong"/>`;

// The month as a running total over the range of your earlier months, and where it is likely to end.
function pulseSpec(items, key, daily) {
  const p = A.pace(items, key), N = 31, day = p.day, name = A.keyTitle(key).replace(/ \d+$/, '');
  const stretch = (f) => Array.from({ length: N }, (_, i) => f(Math.min(i, p.dim - 1)) ?? NaN);
  const future = (k) => (i) => (i + 1 < day ? NaN : i + 1 === day ? p.spent : p.ahead[i - day]?.[k]);
  const top = niceTop(Math.max(1, p.run[p.dim - 1], p.end.hi, ...(p.typical ? p.typical.map((t) => t.hi) : [])));
  const vals = [top, ...stretch((i) => p.run[Math.min(i, day - 1)]), ...stretch((i) => p.typical?.[i].lo), ...stretch((i) => p.typical?.[i].mid), ...stretch((i) => p.typical?.[i].hi), ...stretch(future('lo')), ...stretch(future('mid')), ...stretch(future('hi'))];
  const part = (v, k) => v.slice(1 + k * N, 1 + (k + 1) * N).slice(0, p.dim);
  const pad = { l: 2, r: 2, t: 20, b: 24 }, n = day + p.ahead.length;
  const X = (w) => (i) => pad.l + 5 + (i / (p.dim - 1)) * (w - pad.l - pad.r - 10), Y = (h, t) => (v) => pad.t + (h - pad.t - pad.b) * (1 - v / t);
  const dayName = (i) => A.fmtDayFull(`${A.keyStr(key)}-${String(i + 1).padStart(2, '0')}`).replace(/,? \d{4}$/, '');
  const against = (v, usual, when) => { const d = v - usual; return Math.abs(d) < Math.max(usual * 0.02, 1) ? `about the same as usual${when}` : `<b class="${d > 0 ? 'warn' : 'pos'}">${m(Math.abs(d))} ${d > 0 ? 'more' : 'less'}</b> than usual${when}`; };
  const words = (label, fig, note) => `<p class="lc-label">${label}</p><p class="lc-fig num">${fig}</p><p class="lc-note">${note}</p>`;
  const read = (i) => {
    if (i === null) return words(`${daily ? 'Day to day' : 'Spent'}${p.isNow ? ' so far' : ''} in ${esc(p.isNow ? name : A.keyTitle(key))}`, H.moneyHTML(p.isNow ? p.spent : p.run[p.dim - 1]),
      p.usualNow !== null ? against(p.spent, p.usualNow, p.isNow && p.ahead.length ? ' by now' : '') : 'Your usual shows here after one more month');
    if (i < day) { const today = p.run[i] - (i ? p.run[i - 1] : 0); return words(`By ${esc(dayName(i))}`, H.moneyHTML(p.run[i]), `${today > 0 ? m(today) + ' that day' : 'Nothing that day'}${p.typical ? `, ${against(p.run[i], p.typical[i].mid, '')}` : ''}`); }
    const a = p.ahead[i - day]; return words(`Expected by ${esc(dayName(i))}`, H.moneyHTML(a.mid), a.hi - a.lo > 1 ? `between ${m(a.lo)} and ${m(a.hi)}` : 'if you carry on like this');
  };
  const text = (i) => { const t = document.createElement('i'); t.innerHTML = read(i).replace(/<\/p>/g, '. '); return t.textContent; };
  const spec = {
    id: daily ? 'pulse-daily' : 'pulse', label: `Spending through ${A.keyTitle(key)}, day by day`, n, start: day - 1, vals, read, text,
    xs: (w) => Array.from({ length: n }, (_, i) => X(w)(i)),
    y: (i, v, h) => Y(h, v[0])(i < day ? part(v, 0)[i] : part(v, 5)[i]),
    draw(w, h, v, t) {
      const x = X(w), y = Y(h, v[0]), pts = (k, a = 0, b = p.dim) => part(v, k).slice(a, b).map((q, i) => [x(i + a), y(q)]);
      const cut = pad.l + (w - pad.l - pad.r) * t;
      let out = `<svg width="${w}" height="${h}" class="lc-g"><defs><clipPath id="lc-cut"><rect x="0" y="0" width="${n1(cut + 6)}" height="${h}"/></clipPath></defs>${grid(w, h, v[0], pad, true)}`;
      if (p.typical) out += `<path d="${area(pts(3), pts(1))}" class="lc-band"/><path d="${lineTo(pts(2))}" class="lc-usual"/>`;
      if (p.ahead.length) out += `<path d="${area(pts(6, day - 1), pts(4, day - 1))}" class="lc-cone" style="opacity:${t}"/><path d="${lineTo(pts(5, day - 1))}" class="lc-next" style="opacity:${t}"/>`;
      const now = pts(0, 0, day), [ex, ey] = now[now.length - 1];
      out += `<g clip-path="url(#lc-cut)"><path d="${lineTo(now)}L${n1(ex)} ${h - pad.b}L${n1(now[0][0])} ${h - pad.b}Z" class="lc-area"/><path d="${lineTo(now)}" class="lc-now"/></g><circle cx="${n1(ex)}" cy="${n1(ey)}" r="5" class="lc-end" style="opacity:${t > 0.95 ? 1 : 0}"/>`;
      for (const d of [1, 10, 20, p.dim]) out += `<text x="${n1(x(d - 1))}" y="${h - 6}" text-anchor="${d === 1 ? 'start' : d === p.dim ? 'end' : 'middle'}" class="axis">${d}</text>`;
      return out + '</svg>';
    },
    legend: `<p class="lc-key"><span class="k-now">${esc(name)}</span>${p.typical ? `<span class="k-band">Your last ${p.months} months</span>` : ''}${p.ahead.length ? '<span class="k-next">Expected</span>' : ''}</p>`,
  };
  return { spec, p };
}

// Money in and out, month by month.
function monthsSpec(list) {
  const pad = { l: 2, r: 38, t: 20, b: 24 }, N = list.length, done = list.filter((p) => !p.partial), base = done.length ? done : list;
  const top = niceTop(Math.max(1, ...list.map((p) => Math.max(p.income, p.expense, p.expected || 0))));
  const vals = [top, ...list.map((p) => p.income), ...list.map((p) => p.expense), ...list.map((p) => p.expected || p.expense)];
  const avg = (f) => base.reduce((a, p) => a + f(p), 0) / base.length;
  const cells = (a, b, c) => `<div class="lc-trio"><div><span class="k-in">In</span><b class="num">${a}</b></div><div><span class="k-out">Out</span><b class="num">${b}</b></div><div><span>Kept</span><b class="num">${c}</b></div></div>`;
  const read = (i) => {
    const p = i === null ? { income: avg((q) => q.income), expense: avg((q) => q.expense) } : list[i], kept = p.income - p.expense;
    return `<p class="lc-label">${i === null ? `An average month` : esc(A.keyTitle(p.key)) + (p.partial ? ', so far' : '')}</p>${cells(m(p.income), m(p.expense), `<span class="${kept < 0 ? 'warn' : ''}">${kept < 0 ? '−' : ''}${m(Math.abs(kept))}</span>`)}`;
  };
  return {
    id: 'months', label: 'Money in and out by month', n: N, start: N - 1, vals, columns: true, read,
    text: (i) => { const p = i === null ? null : list[i]; return p ? `${A.keyTitle(p.key)}: in ${m(p.income)}, out ${m(p.expense)}, kept ${m(p.income - p.expense)}` : `An average month: in ${m(avg((q) => q.income))}, out ${m(avg((q) => q.expense))}`; },
    xs: (w) => list.map((_, i) => pad.l + ((w - pad.l - pad.r) * (i + 0.5)) / N),
    draw(w, h, v, t) {
      const slot = (w - pad.l - pad.r) / N, bw = Math.min(22, slot * 0.36), base0 = h - pad.b, y = (q) => pad.t + (base0 - pad.t) * (1 - (q / v[0]) * t);
      return `<svg width="${w}" height="${h}" class="lc-g">${grid(w, h, v[0], pad)}${list.map((p, i) => { const cx = pad.l + slot * (i + 0.5), inn = v[1 + i], out = v[1 + N + i], exp = v[1 + 2 * N + i];
        return `<g data-i="${i}" class="lc-col"><rect x="${n1(cx - slot / 2 + 1)}" y="4" width="${n1(slot - 2)}" height="${h - 6}" rx="8" class="lc-hit"/>${p.partial && exp > out ? `<path d="${column(cx + 1, y(exp), bw, base0)}" class="lc-exp"/>` : ''}<path d="${column(cx - bw - 1, y(inn), bw, base0)}" class="lc-in"/><path d="${column(cx + 1, y(out), bw, base0, p.partial && exp > out ? 0 : 4)}" class="lc-out"/><text x="${n1(cx)}" y="${h - 6}" text-anchor="middle" class="axis">${esc(p.label)}</text></g>`; }).join('')}</svg>`;
    },
  };
}

// One category over the last year, with its usual as a dashed line.
function categorySpec(d) {
  const pad = { l: 2, r: 38, t: 20, b: 24 }, list = d.points, N = list.length, top = niceTop(Math.max(1, d.usual || 0, ...list.map((p) => p.total)));
  const vals = [top, d.usual || 0, ...list.map((p) => p.total)], last = list[N - 1];
  const words = (label, fig, note) => `<p class="lc-label">${label}</p><p class="lc-fig num">${fig}</p><p class="lc-note">${note}</p>`;
  const times = (k) => (k ? `${k} ${k === 1 ? 'payment' : 'payments'}` : 'Nothing recorded');
  const read = (i) => { const p = i === null ? last : list[i], u = d.usualRow, now = i === null && u && u.usual !== null ? u.diff : null;
    return words(esc(A.keyTitle(p.key)) + (p.partial ? ', so far' : ''), H.moneyHTML(p.total), now !== null && Math.abs(now) >= 1 ? `${times(p.count)}, <b class="${now > 0 ? 'warn' : 'pos'}">${m(Math.abs(now))} ${now > 0 ? 'more' : 'less'}</b> than usual${p.partial ? ' by now' : ''}` : times(p.count)); };
  return {
    id: 'cat:' + d.name, label: `${d.name} by month`, n: N, start: N - 1, vals, columns: true, read, text: (i) => { const p = i === null ? last : list[i]; return `${A.keyTitle(p.key)}: ${m(p.total)}, ${times(p.count)}`; },
    xs: (w) => list.map((_, i) => pad.l + ((w - pad.l - pad.r) * (i + 0.5)) / N),
    draw(w, h, v, t) {
      const slot = (w - pad.l - pad.r) / N, bw = Math.min(24, slot * 0.6), b0 = h - pad.b, y = (q) => pad.t + (b0 - pad.t) * (1 - (q / v[0]) * t), uy = pad.t + (b0 - pad.t) * (1 - v[1] / v[0]);
      return `<svg width="${w}" height="${h}" class="lc-g" style="${catStyle(d.name)}">${grid(w, h, v[0], pad)}${list.map((p, i) => { const cx = pad.l + slot * (i + 0.5); return `<g data-i="${i}" class="lc-col"><rect x="${n1(cx - slot / 2 + 1)}" y="4" width="${n1(slot - 2)}" height="${h - 6}" rx="8" class="lc-hit"/><path d="${column(cx - bw / 2, y(v[2 + i]), bw, b0)}" class="lc-cat ${i === N - 1 ? 'last' : ''}"/><text x="${n1(cx)}" y="${h - 6}" text-anchor="middle" class="axis">${esc(p.label)}</text></g>`; }).join('')}${d.usual ? `<line x1="${pad.l}" x2="${w - pad.r}" y1="${n1(uy)}" y2="${n1(uy)}" class="lc-ref"/>` : ''}</svg>`;
    },
    legend: d.usual ? `<p class="lc-key"><span class="k-next">Usual month, ${m(d.usual)}</span></p>` : '',
  };
}

// The six-month squiggle beside a finding: earlier months quiet, this one marked.
function spark(list) {
  if (!list || list.length < 3) return '';
  const top = Math.max(...list, 1), W = 64, h = 26, x = (i) => 4 + (i / (list.length - 1)) * (W - 8), y = (v) => 4 + (h - 8) * (1 - v / top);
  return `<svg class="spark" viewBox="0 0 ${W} ${h}" width="64" height="26" aria-hidden="true"><path d="${lineTo(list.map((v, i) => [x(i), y(v)]))}"/><circle cx="${n1(x(list.length - 1))}" cy="${n1(y(list[list.length - 1]))}" r="3.5"/></svg>`;
}

// Money in, through one bar, into where it went. Heights are true to the amounts; names keep a readable distance.
function flowHTML(s) {
  const f = I.flow(s);
  if (!f.right.length || !(f.total > 0)) return '';
  const K = 11 / f.total, SLOT = 2.5;
  const place = (list) => { let c = 0; const out = list.map((x, i) => { const h = Math.max(x.total * K, 0.12), prev = i ? out0[i - 1].h : 0; c = i ? c + Math.max(SLOT, h / 2 + prev / 2 + 0.3) : Math.max(h / 2, SLOT / 2); out0.push({ h }); return { ...x, h, c }; }); return { list: out, H: c + Math.max(out[out.length - 1]?.h / 2 || 0, SLOT / 2) }; };
  let out0 = []; const R = place(f.right); out0 = []; const L = f.left.length ? place(f.left) : { list: [], H: 0 };
  const T = Math.max(R.H, L.H, 11.5), shift = (P) => (T - P.H) / 2, midTop = (T - 11) / 2, hasIn = L.list.length > 0, mx = hasIn ? 51 : 1;
  const colour = (x) => (x.kept ? '--cat:var(--good)' : x.savings || x.rest ? '--cat:var(--c-other, var(--ink-3))' : catStyle(x.name));
  const ribbon = (x0, y0, x1, y1, h0, h1, st, i) => { const q = (x0 + x1) / 2; return `<path style="${st};--k:${i}" class="fl-r" d="M${x0} ${y0.toFixed(3)}C${q} ${y0.toFixed(3)} ${q} ${y1.toFixed(3)} ${x1} ${y1.toFixed(3)}V${(y1 + h1).toFixed(3)}C${q} ${(y1 + h1).toFixed(3)} ${q} ${(y0 + h0).toFixed(3)} ${x0} ${(y0 + h0).toFixed(3)}Z"/>`; };
  let svg = '', acc = midTop;
  L.list.forEach((x, i) => { const h = x.total * K; svg += ribbon(1.6, x.c + shift(L) - x.h / 2, mx, acc, x.h, h, colour(x), i); acc += h; });
  acc = midTop;
  R.list.forEach((x, i) => { const h = x.total * K; svg += ribbon(mx + 2, acc, 98.4, x.c + shift(R) - x.h / 2, h, x.h, colour(x), i + 2); acc += h; });
  const bar = (x, y, h, st, cls = '') => `<rect x="${x}" y="${y.toFixed(3)}" width="1.6" height="${h.toFixed(3)}" style="${st}" class="fl-b ${cls}"/>`;
  L.list.forEach((x) => { svg += bar(0, x.c + shift(L) - x.h / 2, x.h, colour(x)); });
  R.list.forEach((x) => { svg += bar(98.4, x.c + shift(R) - x.h / 2, x.h, colour(x)); });
  svg += `<rect x="${mx}" y="${midTop.toFixed(3)}" width="2" height="11" class="fl-mid"/>`;
  const tag = (x, P) => { const act = x.kept || x.savings ? '' : x.rest ? 'show-category-all' : 'open-cat', inner = `<b>${esc(x.name)}</b><span class="num">${m(x.total)}</span>`, st = `top:${(x.c + shift(P)).toFixed(3)}rem`;
    return act ? `<button type="button" class="fl-t" style="${st}" data-action="${act}" data-category="${esc(x.name)}">${inner}</button>` : `<span class="fl-t ${x.kept ? 'kept' : ''}" style="${st}">${inner}</span>`; };
  const src = L.list.map((x) => `<span class="fl-s" style="top:${(x.c + shift(L)).toFixed(3)}rem"><b>${esc(x.name)}</b><span class="num">${m(x.total)}</span></span>`).join('');
  return `<div class="card mflow" style="height:calc(${T.toFixed(2)}rem + 2rem)"><div class="fl-pic"><svg viewBox="0 0 100 ${T.toFixed(3)}" preserveAspectRatio="none" aria-hidden="true">${svg}</svg>${src}</div><div class="fl-list">${R.list.map((x) => tag(x, R)).join('')}</div></div>`;
}

const segHTML = (id, action, options, i) => `<div class="seg mini" data-seg="${id}" data-i="${i}" style="--i:${i};--n:${options.length}"><span class="seg-ind" aria-hidden="true"></span>${options.map(([v, t], k) => `<button class="${k === i ? 'on' : ''}" aria-pressed="${k === i}" data-action="${action}" data-value="${v}">${t}</button>`).join('')}</div>`;

// ------------------------------------------------------------------ the three pages
function findingsHTML(list) {
  if (!list.length) return '';
  const row = (f) => {
    const act = f.tx ? `data-action="edit" data-id="${esc(f.tx)}"` : f.action ? `data-action="${f.action}"` : f.place ? `data-action="open-place" data-q="${esc(f.place)}"` : f.category ? `data-action="open-cat" data-category="${esc(f.category)}"` : '';
    const body = `${f.category ? H.catBadge(f.category) : H.setTile(f.icon || 'trendUp', f.tone === 'bad' ? 8 : 14)}<div class="txt"><div class="t">${esc(f.title)}</div><div class="s">${esc(f.detail)}</div></div><span class="${f.tone === 'bad' ? 'warn' : f.tone === 'good' ? 'pos' : ''}">${spark(f.spark)}</span>`;
    return act ? `<button class="row tall find" ${act}>${body}${H.icon('chevR', 'chev')}</button>` : `<div class="row tall find">${body}</div>`;
  };
  return sec('What stands out', '', `<div class="rows">${list.map(row).join('')}</div>`);
}

function usualHTML(list) {
  const shown = list.filter((c) => c.total > 0), all = H.ui.insAll, rows = all ? shown : shown.slice(0, 7), known = shown.some((c) => c.usual !== null);
  if (!shown.length) return '';
  const strip = (c) => { if (c.usual === null) return ''; const top = Math.max(c.total, c.hi, 1) * 1.04, pc = (v) => `${((v / top) * 100).toFixed(1)}%`; return `<span class="rng" aria-hidden="true"><i style="left:${pc(c.lo)};width:${pc(Math.max(c.hi - c.lo, top * 0.012))}"></i><u style="left:${pc(c.usual)}"></u><b style="left:${pc(c.total)}"></b></span>`; };
  const word = (c) => (c.usual === null ? `${A.fmtPct(c.share)} of spending` : Math.abs(c.diff) < Math.max(c.usual * 0.1, 1) ? 'about usual' : `${m(Math.abs(c.diff))} ${c.diff > 0 ? 'above' : 'below'} usual`);
  return sec('Next to your usual', '', `<div class="card"><div class="lines">${rows.map((c) => `<button class="line" style="${catStyle(c.name)}" data-action="open-cat" data-category="${esc(c.name)}">${H.catBadge(c.name)}<span class="grow"><span class="top"><span class="t">${esc(c.name)}</span><span class="amt num">${m(c.total)}</span></span>${strip(c)}<span class="s num ${c.usual !== null && c.diff > Math.max(c.usual * 0.25, 1) ? 'warn' : ''}">${word(c)}</span></span></button>`).join('')}</div></div>${shown.length > 7 ? `<button class="sec-link more" data-action="ins-all">${all ? 'Show fewer' : `Show all ${shown.length}`}</button>` : ''}`,
  known ? `The bar runs from the lowest to the highest of your last ${shown.find((c) => c.months)?.months} months${H.partial ? ' by this day' : ''}, the thin mark is the average, and the dot is now.` : 'After two full months, each category is compared with what is usual for you.');
}

function whenHTML(items, key, ins, fixed) {
  const g = I.timeGrid(items, key, fixed), clock = g && H.ui.insWhen === 'clock';
  const seg = g ? segHTML('inswhen', 'ins-when', [['days', 'Calendar'], ['clock', 'Time of day']], clock ? 1 : 0) : '';
  if (!clock) return sec('When you spend', '', `<div class="card">${seg}${heatmap(ins.daily, key)}</div>`, 'Darker means more spent. Tap a day to see its payments.');
  const top = g.best.average || 1;
  const cells = g.cells.map((row, p) => `<span class="tg-l">${I.DAY_PARTS[p][0]}</span>${row.map((c) => { const lv = c.average === 0 ? 0 : c.average / top > 0.66 ? 3 : c.average / top > 0.33 ? 2 : 1; return `<button type="button" class="tg-c l${lv}" data-action="ins-cell" data-say="${esc(`${c.label}: ${c.count ? `about ${m(c.average)}, ${c.count} ${c.count === 1 ? 'payment' : 'payments'}` : 'nothing'}`)}" aria-label="${esc(`${c.label}, about ${m(c.average)}`)}"></button>`; }).join('')}`).join('');
  return sec('When you spend', '', `<div class="card">${seg}<p class="tg-say" role="status">Most goes on ${esc(g.best.label)}, about ${m(g.best.average)} each time</p><div class="tg"><span></span>${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span class="tg-d" aria-hidden="true">${d}</span>`).join('')}${cells}</div></div>`,
    `The average over ${g.months} months, without fixed payments. Tap a square to read it.`);
}

const placeRow = (p) => `<button class="row tall" data-action="open-place" data-q="${esc(p.name)}">${H.catBadge(p.category)}<div class="txt"><div class="t">${esc(p.name)}</div><div class="s num">${p.count === 1 ? 'Once' : `${p.count} times, about ${m(p.total / p.count)} each`}</div></div><span class="amt num">${m(p.total)}</span></button>`;

function whatIfHTML(items, key, fixed) {
  const list = I.flexible(items, key, fixed);
  if (!list.length) return '';
  H.ui.whatIf ??= {};
  const pct = (c) => H.ui.whatIf[c.name] ?? 10;
  return sec('What if you spent less', '', `<div class="card wi"><div id="wi-out" role="status">${whatIfWords(list)}</div>${list.map((c) => `<label class="wi-row" style="${catStyle(c.name)}">${H.catBadge(c.name)}<span class="grow"><span class="top"><span class="t">${esc(c.name)}</span><span class="amt num" data-wi-pct="${esc(c.name)}">${pct(c) ? pct(c) + '% less' : 'as now'}</span></span><input type="range" min="0" max="50" step="5" value="${pct(c)}" style="--p:${pct(c) * 2}" data-action="what-if" data-category="${esc(c.name)}" aria-label="Spend less on ${esc(c.name)}" aria-valuetext="${pct(c)}% less"></span></label>`).join('')}</div>`,
  `Worked out from what you spend in an average month. Nothing is changed or saved.`);
}
function whatIfWords(list) {
  const extra = list.reduce((a, c) => a + c.average * ((H.ui.whatIf[c.name] ?? 10) / 100), 0);
  const goal = I.goalSooner(H.store.goals.filter((g) => g.currency === H.cur()), H.store.transactions, extra);
  const mo = (k) => `${k} ${k === 1 ? 'month' : 'months'}`;
  return `<p class="lc-label">You would keep</p><p class="lc-fig num">${H.moneyHTML(extra)} <small>more a month</small></p><p class="lc-note">${m(extra * 12)} in a year${goal ? `. ${esc(goal.name)} in ${goal.before ? `${mo(goal.after)} instead of ${goal.before}` : mo(goal.after)}` : ''}</p>`;
}
// A slider moved: only the words change, so the finger keeps its grip.
export function whatIfMoved(input) {
  H.ui.whatIf[input.dataset.category] = +input.value;
  input.style.setProperty('--p', input.value * 2);
  input.setAttribute('aria-valuetext', `${input.value}% less`);
  const tag = input.closest('.wi-row').querySelector('[data-wi-pct]'); if (tag) tag.textContent = +input.value ? `${input.value}% less` : 'as now';
  const items = H.ledger(), subs = A.subscriptions(items, H.store.rules), out = document.getElementById('wi-out');
  if (out) out.innerHTML = whatIfWords(I.flexible(items, H.ui.insightsMonth, I.fixedKeys(subs, H.store.rules)));
}

function repeatingHTML(subs) {
  const on = subs.filter((x) => !x.stopped), off = subs.filter((x) => x.stopped).slice(0, 3);
  if (!subs.length) return '';
  const every = { Monthly: 'a month', Weekly: 'a week', Yearly: 'a year' }, total = on.reduce((a, x) => a + x.monthly, 0);
  const row = (x) => `<div class="row tall ${x.stopped ? 'off' : ''}">${H.catBadge(x.category)}<div class="txt"><div class="t">${esc(x.desc)}</div><div class="s">${x.stopped ? `Seems to have stopped. Last on ${esc(A.fmtDay(x.lastDate))}` : `${H.money(x.amount, x.currency)} ${every[x.frequency]}, next ${esc(A.fmtDay(x.next))}${x.was ? `. Was ${H.money(x.was, x.currency)}` : ''}`}</div></div>
      ${x.stopped ? '' : x.hasRule ? `<span class="done" title="Added for you">${H.icon('check')}<span class="sr">Added for you</span></span>` : x.frequency === 'Yearly' ? '' : `<button class="pill-btn" data-action="make-rule" data-desc="${esc(x.desc)}" data-category="${esc(x.category)}" data-amount="${x.amount}" data-currency="${x.currency}" data-frequency="${x.frequency}" data-last="${x.lastDate}">Automate</button>`}</div>`;
  return sec('Repeating', on.length ? `<span class="num">${m(total)} a month</span>` : '', `<div class="rows">${on.slice(0, 10).map(row).join('')}${off.map(row).join('')}</div>`,
    `${on.length ? `${m(total * 12)} a year. ` : ''}Automate adds a payment for you each time it is due.`);
}

export function insightPages(items, key, ins, reports) {
  const s = ins.summary, now = new Date(), subs = A.subscriptions(items, H.store.rules), fixed = I.fixedKeys(subs, H.store.rules), usual = I.categoryUsual(items, key, now);
  H.partial = ins.partial;
  specs.clear();
  // Overview: how the month runs, what stands out, where the money went
  let overview = '';
  if (s.count) {
    const daily = H.ui.insPulse === 'daily' && fixed.size > 0, { spec, p } = pulseSpec(daily ? items.filter((t) => !fixed.has(A.payeeKey(t))) : items, key, daily), monthly = items.filter((t) => t.type === 'Expense' && A.inMonth(t, key));
    const until = ins.isCurrentMonth ? now.getDate() : ins.daysInMonth, free = ins.daily.slice(0, until).filter((d) => d.total === 0).length;
    const fixedSum = monthly.filter((t) => fixed.has(A.payeeKey(t))).reduce((a, t) => a + t.amount, 0);
    const fig = (label, value, note, tone = '') => `<div class="fig"><div class="lbl">${label}</div><div class="val num ${tone}">${value}</div><div class="nt">${note}</div></div>`;
    const heading = p.isNow && p.ahead.length ? `<p class="lc-foot">${p.end.hi - p.end.lo > 1 ? `Heading for <b>${m(p.end.lo)} to ${m(p.end.hi)}</b>, going by how your last ${p.months} months ended.${daily ? ' Fixed costs such as rent are left out.' : ''}` : `Heading for about <b>${m(p.end.mid)}</b>${p.months ? ', going by how your last month ended' : ' at this rate'}.`}</p>` : '';
    overview = `<section class="sec wide"><div class="card lc-card">${fixed.size ? segHTML('inspulse', 'ins-pulse', [['all', 'All spending'], ['daily', 'Day to day']], daily ? 1 : 0) : ''}${live(spec, { cls: 'pulse', back: p.isNow ? 'Today' : 'Whole month' })}${heading}</div></section>
      ${findingsHTML(I.findings(items, key, H.cur(), { subs, fixed, usual, summary: s, streak: ins.streak, now }))}
      ${s.expense > 0 ? sec('Where your money went', '', flowHTML(s)) : ''}
      ${sec('In figures', '', `<div class="figs four">${s.income > 0 ? fig('Kept', A.fmtPct(Math.max(ins.savingsRate, 0)), 'of what came in', ins.savingsRate > 0 ? 'good' : 'bad') : ''}${fig('Fixed costs', A.fmtPct(s.expense > 0 ? fixedSum / s.expense : 0), `of spending, ${m(fixedSum)}`)}${fig('An ordinary day', m(until ? (s.expense - fixedSum) / until : 0), 'without fixed costs')}${fig('No-spend days', String(free), `of ${until}`)}</div>`)}`;
  }
  // Spending: each category next to its usual, when, and where
  const where = I.places(items, (t) => A.inMonth(t, key)).filter((p) => !fixed.has(p.key)).slice(0, 6);
  const spending = s.expense > 0 ? `${usualHTML(usual)}${whenHTML(items, key, ins, fixed)}${where.length ? sec('Where you pay most', '', `<div class="rows">${where.map(placeRow).join('')}</div>`, 'Without fixed payments such as rent.') : ''}` : '';
  // Trends: over months, and what could change
  const list = I.months(items, key, H.ui.insRange, now), have = I.months(items, key, 12, now).length;
  const ranges = [3, 6, 12].filter((n) => n === 3 || have > (n === 12 ? 6 : 3)), ri = Math.max(0, ranges.indexOf(H.ui.insRange) < 0 ? ranges.length - 1 : ranges.indexOf(H.ui.insRange));
  const seg = ranges.length > 1 ? segHTML('insrange', 'ins-range', ranges.map((n) => [n, `${n} months`]), ri) : '';
  const partial = list.some((p) => p.partial && p.expected > p.expense);
  const trends = `${list.length ? `<section class="sec wide"><div class="card lc-card">${seg}${live(monthsSpec(list), { cls: 'months', back: 'Average' })}</div><p class="footer-note">Hold and drag to read a month.${partial ? ' The lighter part is what is still expected this month.' : ''}</p></section>` : ''}${whatIfHTML(items, key, fixed)}${repeatingHTML(subs)}${reports}`;
  return { overview, spending, trends };
}

// One category, opened from any row above.
export function categoryView(name) {
  const items = H.ledger(), d = I.categoryDetail(items, name, H.ui.insightsMonth), fig = (label, value, note) => `<div class="fig"><div class="lbl">${label}</div><div class="val num">${value}</div><div class="nt">${note}</div></div>`;
  const ins = H.insightsFor(items, H.ui.insightsMonth), b = ins.budgets.find((x) => x.name === name), month = esc(A.keyTitle(H.ui.insightsMonth));
  const body = d.points.length ? `<div class="screen catv"><section class="sec"><div class="card lc-card">${live(categorySpec(d), { cls: 'months', back: 'Latest' })}</div></section>
    <section class="sec"><div class="figs four">${d.usual !== null ? fig('Usual month', m(d.usual), `average of ${d.months}`) : ''}${fig('Share', A.fmtPct(d.share), 'of spending')}${d.count ? fig('Each payment', m(d.total / d.count), `on average, ${d.count} in all`) : ''}${b ? fig('Budget', b.remaining >= 0 ? m(b.remaining) : m(-b.remaining), `${b.remaining >= 0 ? 'left' : 'over'} of ${m(b.limit)}`) : ''}</div></section>
    ${d.places.length > 1 ? sec('Where', month, `<div class="rows">${d.places.slice(0, 6).map(placeRow).join('')}</div>`) : ''}
    ${d.largest.length ? sec('Largest payments', month, `<div class="rows">${d.largest.map(H.txRow).join('')}</div>`) : ''}
    <button class="btn secondary block" data-action="show-category" data-category="${esc(name)}">See every ${esc(name)} payment</button></div>`
    : `<div class="screen"><section class="empty"><h3>Nothing recorded for ${esc(name)}</h3><p>Payments you file under it show up here.</p></section></div>`;
  return { title: name, body };
}

export function bindInsights(root) { root.querySelectorAll('.lc').forEach(mount); }
