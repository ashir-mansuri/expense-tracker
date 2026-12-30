// Navigation chrome and gestures, ported from the Motion Navigation skill's recipes to plain JavaScript:
// N2 floating pill + N5 animated icons, N10 push stack with swipe back from anywhere, N9 collapsing titles,
// N3 a control that grows into its menu, N8 hold for shortcuts, N4 swipe between pages, a draggable sheet, and Month's own:
// the day tape, dragging the figure to change month, and swiping a payment away.
// Display only: nothing here reads or writes your data.
import { SPRING, EASE, spring, clamp, mix, progress, rubberband, project, VelocityTracker, lockAxis, shouldYieldHorizontal, DirectionLatch, onScrollEnd, haptic, reduceMotion } from './motion.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------- N5 animated tab icons
// Each icon has an outline and a filled drawing (Phosphor regular and fill). Selecting fills it in with a soft spring and one squash-and-pop; never on deselect.
const GLYPHS = {
  month: { o: '<path d="M208,32H184V24a8,8,0,0,0-16,0v8H88V24a8,8,0,0,0-16,0v8H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32ZM72,48v8a8,8,0,0,0,16,0V48h80v8a8,8,0,0,0,16,0V48h24V80H48V48ZM208,208H48V96H208V208Z"/>', f: '<path d="M208,32H184V24a8,8,0,0,0-16,0v8H88V24a8,8,0,0,0-16,0v8H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32Zm0,48H48V48H72v8a8,8,0,0,0,16,0V48h80v8a8,8,0,0,0,16,0V48h24Z"/>' },
  activity: { o: '<path d="M80,64a8,8,0,0,1,8-8H216a8,8,0,0,1,0,16H88A8,8,0,0,1,80,64Zm136,56H88a8,8,0,0,0,0,16H216a8,8,0,0,0,0-16Zm0,64H88a8,8,0,0,0,0,16H216a8,8,0,0,0,0-16ZM44,52A12,12,0,1,0,56,64,12,12,0,0,0,44,52Zm0,64a12,12,0,1,0,12,12A12,12,0,0,0,44,116Zm0,64a12,12,0,1,0,12,12A12,12,0,0,0,44,180Z"/>', f: '<path d="M208,32H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32ZM68,188a12,12,0,1,1,12-12A12,12,0,0,1,68,188Zm0-48a12,12,0,1,1,12-12A12,12,0,0,1,68,140Zm0-48A12,12,0,1,1,80,80,12,12,0,0,1,68,92Zm124,92H104a8,8,0,0,1,0-16h88a8,8,0,0,1,0,16Zm0-48H104a8,8,0,0,1,0-16h88a8,8,0,0,1,0,16Zm0-48H104a8,8,0,0,1,0-16h88a8,8,0,0,1,0,16Z"/>' },
  insights: { o: '<path d="M224,200h-8V40a8,8,0,0,0-8-8H152a8,8,0,0,0-8,8V80H96a8,8,0,0,0-8,8v40H48a8,8,0,0,0-8,8v64H32a8,8,0,0,0,0,16H224a8,8,0,0,0,0-16ZM160,48h40V200H160ZM104,96h40V200H104ZM56,144H88v56H56Z"/>', f: '<path d="M232,208a8,8,0,0,1-8,8H32a8,8,0,0,1,0-16h8V136a8,8,0,0,1,8-8H72a8,8,0,0,1,8,8v64H96V88a8,8,0,0,1,8-8h32a8,8,0,0,1,8,8V200h16V40a8,8,0,0,1,8-8h40a8,8,0,0,1,8,8V200h8A8,8,0,0,1,232,208Z"/>' },
  plan: { o: '<path d="M221.8,83.1A104.1,104.1,0,1,1,195.6,49l22.6-22.6a8,8,0,0,1,11.3,11.3l-96,96a8,8,0,0,1-11.3-11.3l27.7-27.7a40,40,0,1,0,17.8,31.0,8,8,0,1,1,16-.9,56,56,0,1,1-22.3-41.6L184.3,60.3a87.8,87.8,0,1,0,23.1,29.6,8,8,0,0,1,14.4-6.9Z"/>', f: '<path d="M221.8,83.1A104.1,104.1,0,1,1,195.6,49l22.6-22.6a8,8,0,0,1,11.3,11.3L167.6,99.7h0l-37.7,37.7-23.9,23.9a40,40,0,0,0,62-35.6,8,8,0,1,1,16-.9,56,56,0,0,1-95.5,42.7h0a56,56,0,0,1,73.1-84.4L184.3,60.3a87.8,87.8,0,1,0,23.1,29.6,8,8,0,0,1,14.4-6.9Z"/>' },
};
export function tabIcon(name) {
  const g = GLYPHS[name];
  return `<svg class="tab-ic" viewBox="0 0 256 256" width="24" height="24" aria-hidden="true"><g class="o">${g.o}</g><g class="f">${g.f}</g></svg>`;
}
function setIcon(btn, active, animate) {
  const svg = btn.querySelector('.tab-ic'), fill = svg?.querySelector('.f');
  if (!svg || !fill) return;
  if (!animate || reduceMotion()) { fill.getAnimations().forEach((a) => a.cancel()); fill.style.opacity = active ? 1 : 0; fill.style.transform = active ? 'none' : 'scale(0.6)'; return; }
  fill.getAnimations().forEach((a) => a.cancel());
  if (active) {
    fill.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });
    svg.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.86)', offset: 0.25 }, { transform: 'scale(1.08)', offset: 0.65 }, { transform: 'scale(1)' }], { duration: 360, easing: 'ease-out' });
  } else {
    fill.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 250, easing: EASE.standard, fill: 'forwards' });
  }
  fill.style.opacity = active ? 1 : 0; fill.style.transform = active ? 'none' : 'scale(0.6)';
}

// ---------------------------------------------------------------- N2 floating pill
// A capsule over the content, with an indicator whose leading edge moves on a snappy spring and trailing edge on a softer one,
// so it stretches toward the new tab and contracts as it lands. Minimizes after 24 px of downward scroll, back after 12 px up.
// On a wide screen the same element is a side rail and the indicator travels vertically.
export class Pill {
  constructor(nav) {
    this.nav = nav;
    this.row = nav.querySelector('.pill-row');
    this.ind = nav.querySelector('.pill-ind');
    this.a = 0; this.b = 0; this.anims = [];
    this.active = null; this.minimized = false; this.m = 0; this.mAnim = null;
    this.latch = new DirectionLatch(24, 12, 8);
    new ResizeObserver(() => this.place(this.active, true)).observe(this.row);
    nav.addEventListener('focusin', () => this.setMinimized(false));
  }
  vertical() { return getComputedStyle(this.row).flexDirection === 'column'; }
  edges(id) {
    const el = this.row.querySelector(`[data-tabbtn="${id}"]`);
    if (!el) return null;
    const I = 4;
    return this.vertical() ? { a: el.offsetTop + I, b: el.offsetTop + el.offsetHeight - I } : { a: el.offsetLeft + I, b: el.offsetLeft + el.offsetWidth - I };
  }
  paint() {
    const I = 4, W = this.row.clientWidth, H = this.row.clientHeight;
    this.ind.style.clipPath = this.vertical()
      ? `inset(${this.a}px ${I}px ${Math.max(0, H - this.b)}px ${I}px round 999px)`
      : `inset(${I}px ${Math.max(0, W - this.b)}px ${I}px ${this.a}px round 999px)`;
  }
  place(id, instant) {
    const t = id && this.edges(id);
    if (!t) return;
    this.anims.forEach((x) => x.stop());
    if (instant || reduceMotion()) { this.a = t.a; this.b = t.b; this.paint(); return; }
    const forward = t.a > this.a;
    const lead = SPRING.snappy, trail = SPRING.trail;
    this.anims = [
      spring(this.a, t.a, { ...(forward ? trail : lead), velocity: this.anims[0]?.velocity || 0, onUpdate: (v) => { this.a = v; this.paint(); } }),
      spring(this.b, t.b, { ...(forward ? lead : trail), velocity: this.anims[1]?.velocity || 0, onUpdate: (v) => { this.b = v; this.paint(); } }),
    ];
  }
  select(id, { instant = false } = {}) {
    const first = this.active === null;
    if (id === this.active) return;
    this.active = id;
    for (const b of this.row.querySelectorAll('[data-tabbtn]')) {
      const on = b.dataset.tabbtn === id;
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      setIcon(b, on, !first && !instant);
    }
    if (!first && !instant) haptic('selection');
    this.place(id, first || instant);
    this.setMinimized(false);
  }
  feedScroll(el) {
    if (reduceMotion() || this.vertical()) return;
    const d = this.latch.update(el.scrollTop, el.scrollHeight - el.clientHeight);
    if (d !== null) this.setMinimized(d);
  }
  resetLatch() { this.latch = new DirectionLatch(24, 12, 8); }
  setMinimized(on) {
    if (on === this.minimized) return;
    this.minimized = on;
    this.nav.classList.toggle('min', on);
    this.mAnim?.stop();
    this.mAnim = spring(this.m, on ? 1 : 0, { ...SPRING.standard, restDelta: 0.001, restSpeed: 0.01, onUpdate: (v) => { this.m = v; this.nav.style.setProperty('--m', v.toFixed(4)); } });
  }
}

// ---------------------------------------------------------------- N10 push stack, swipe back from anywhere
// Screens push in from the right over the previous one, which slides 30% left and dims. Any rightward horizontal drag
// (axis-locked after 10 px) grabs the top screen 1:1; release projects the fling and pops past halfway, otherwise springs back.
// Sideways scrollers and text fields under the finger keep their own gestures. The Back button is the visible alternative,
// and the phone's Back gesture or button pops too (browser history is kept in step).
const PARALLAX = 0.3, DIM = 0.12;
// A screen with nothing to tab to (a report) still has to be scrollable from the keyboard, so its scroll area becomes the tab stop.
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
function scrollStop(sc, label) {
  if (!sc) return;
  if (sc.querySelector(FOCUSABLE)) { sc.removeAttribute('tabindex'); sc.removeAttribute('role'); sc.removeAttribute('aria-label'); return; }
  sc.tabIndex = 0; sc.setAttribute('role', 'region'); sc.setAttribute('aria-label', label);
}

export class Stack {
  constructor({ host, root, render, rootTitle, onChange }) {
    Object.assign(this, { host, root, render, rootTitle, onChange });
    this.entries = []; this.leaving = null; this.running = null; this.skip = 0; this.drag = null; this.suppress = false;
    this.W = host.clientWidth || window.innerWidth;
    new ResizeObserver(() => { this.W = this.host.clientWidth || window.innerWidth; }).observe(host);
    host.addEventListener('pointerdown', (e) => this.down(e));
    host.addEventListener('pointermove', (e) => this.move(e));
    host.addEventListener('pointerup', (e) => this.up(e, false));
    host.addEventListener('pointercancel', (e) => this.up(e, true));
    host.addEventListener('click', (e) => {
      if (this.suppress || (this.leaving && this.leaving.el.contains(e.target))) { this.suppress = false; e.stopPropagation(); e.preventDefault(); return; }
      if (e.target.closest('[data-nav="back"]')) { e.stopPropagation(); this.pop(); }
    }, true);
    history.replaceState({ etDepth: 0 }, '');
    window.addEventListener('popstate', (e) => {
      if (this.skip > 0) { this.skip--; return; }
      const target = e.state?.etDepth ?? 0;
      while (this.depth > target) this.pop({ fromHistory: true, instant: e.hasUAVisualTransition === true || this.depth - target > 1 });
    });
  }
  get depth() { return this.entries.length - (this.leaving ? 1 : 0); }
  top() { return this.leaving ? this.entries[this.entries.length - 2] : this.entries[this.entries.length - 1]; }
  under(i) { return i > 0 ? this.entries[i - 1].el : this.root; }
  titleAt(i) { return i > 0 ? this.entries[i - 1].title : this.rootTitle(); }
  layerHTML(view, backLabel) {
    return `<header class="pbar"><div class="plate" aria-hidden="true"></div><div class="bar-lead"><div class="bar-group"><button type="button" class="bar-btn back" data-nav="back"><svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M165.7,202.3a8,8,0,0,1-11.3,11.3l-80-80a8,8,0,0,1,0-11.3l80-80a8,8,0,0,1,11.3,11.3L91.3,128Z"/></svg><span class="sr">Back to ${esc(backLabel)}</span></button></div></div>
      <h2 class="pbar-title" tabindex="-1">${esc(view.title)}</h2><div class="bar-trail"><div class="bar-group">${view.actions || ''}</div></div></header><div class="pscroll" data-keep-scroll="push">${view.body}</div><div class="layer-dim" aria-hidden="true"></div>`;
  }
  // the screen beneath follows the top one: parallax and dim from one value
  apply() {
    const i = this.entries.length - 1, top = this.entries[i];
    if (!top) return;
    const p = clamp(top.x / this.W, 0, 1);
    top.el.style.transform = top.x ? `translate3d(${top.x}px,0,0)` : '';
    const under = this.under(i);
    under.style.transform = reduceMotion() || p >= 1 ? '' : `translate3d(${-PARALLAX * this.W * (1 - p)}px,0,0)`;
    const dim = under.querySelector(':scope > .layer-dim');
    if (dim) dim.style.opacity = (DIM * (1 - p)).toFixed(3);
  }
  setInert() {
    const n = this.entries.length, active = this.leaving ? n - 2 : n - 1;
    this.root.inert = active >= 0;
    // A screen on its way out stays catchable (not inert) but is hidden from screen readers, and taps on it are ignored below.
    this.entries.forEach((e, i) => {
      const out = e === this.leaving;
      e.el.inert = i !== active && !out;
      e.el.toggleAttribute('aria-hidden', out);
      e.el.style.visibility = i < n - 2 ? 'hidden' : '';
    });
    this.host.classList.toggle('has-layers', n > 0);
    this.onChange?.(this.depth);
  }
  push(route, opener) {
    const view = this.render(route);
    if (this.leaving) this.finish(this.leaving);
    this.running?.stop();
    const el = document.createElement('section');
    el.className = 'layer pushed';
    el.setAttribute('aria-label', view.title);
    const i = this.entries.length;
    el.innerHTML = this.layerHTML(view, this.titleAt(i));
    const entry = { route, el, title: view.title, x: reduceMotion() ? 0 : this.W, opener };
    this.entries.push(entry);
    this.host.appendChild(el);
    scrollStop(el.querySelector('.pscroll'), view.title);
    this.apply(); this.setInert();
    if (reduceMotion()) {
      this.running = { stop: () => {} };
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
    } else {
      this.running = spring(entry.x, 0, { ...SPRING.push, onUpdate: (v) => { entry.x = v; this.apply(); } });
    }
    history.pushState({ etDepth: this.depth }, '');
    requestAnimationFrame(() => el.querySelector('.pbar-title')?.focus({ preventScroll: true }));
    return el;
  }
  pop({ velocity = 0, fromHistory = false, instant = false } = {}) {
    // Back pressed again while a screen is still sliding out: let that one go at once, then pop the next
    if (this.leaving) this.finish(this.leaving);
    const top = this.entries[this.entries.length - 1];
    if (!top) return;
    this.running?.stop();
    this.leaving = top;
    if (!fromHistory) { this.skip++; history.back(); }
    // the screen being revealed is brought up to date before it shows
    const i = this.entries.length - 1;
    if (i > 0) this.refresh(this.entries[i - 1]); else this.onChange?.(this.depth, true);
    this.setInert();
    const opener = top.opener;
    const done = () => { this.finish(top); this.refocus(opener, i); };
    if (instant) { done(); return; }
    if (reduceMotion()) {
      const a = top.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'linear', fill: 'forwards' });
      this.running = { stop: () => a.cancel() }; a.onfinish = done;
      this.refocus(opener, i);
      return;
    }
    this.refocus(opener, i);
    this.running = spring(top.x, this.W, { ...SPRING.push, velocity, restDelta: 1.5, restSpeed: 20, onUpdate: (v) => { top.x = v; this.apply(); }, onComplete: done });
  }
  // focus goes back where it came from as the pop starts, not when it ends
  refocus(opener, i) {
    const scope = i > 0 ? this.entries[i - 1]?.el : this.root;
    let el = opener?.el?.isConnected && scope?.contains(opener.el) ? opener.el : null;
    if (!el && opener?.sel && scope) el = scope.querySelector(opener.sel);
    if (!el && i > 0) el = scope?.querySelector('.pbar-title');
    el?.focus({ preventScroll: true });
  }
  finish(entry) {
    entry.el.remove();
    this.entries = this.entries.filter((e) => e !== entry);
    if (this.leaving === entry) this.leaving = null;
    const under = this.under(this.entries.length);
    under.style.transform = '';
    const dim = under.querySelector(':scope > .layer-dim'); if (dim) dim.style.opacity = 0;
    this.running = null;
    this.setInert();
  }
  // leave every pushed screen at once (for example when a tab is chosen)
  clear() {
    const n = this.entries.length - (this.leaving ? 1 : 0);
    this.running?.stop();
    [...this.entries].forEach((e) => this.finish(e));
    if (n > 0) { this.skip++; history.go(-n); }
  }
  refresh(entry = this.top()) {
    if (!entry) return;
    const view = this.render(entry.route);
    entry.title = view.title;
    entry.el.setAttribute('aria-label', view.title);
    entry.el.querySelector('.pbar-title').textContent = view.title;
    entry.el.querySelector('.bar-trail .bar-group').innerHTML = view.actions || '';
    const sc = entry.el.querySelector('.pscroll'), y = sc.scrollTop;
    sc.innerHTML = view.body; sc.scrollTop = y;
    scrollStop(sc, view.title);
  }
  // ---- the gesture
  down(e) {
    this.suppress = false;
    if (!this.entries.length || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, bx: e.clientX, base: 0, axis: null, target: e.target, tracker: new VelocityTracker() };
  }
  move(e) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const top = this.entries[this.entries.length - 1];
    if (d.axis === null) {
      const dx = e.clientX - d.sx;
      d.axis = lockAxis(dx, e.clientY - d.sy);
      if (d.axis === null) return;
      const inMotion = top.x >= 1;
      if (d.axis === 'y' || (!inMotion && (dx < 0 || shouldYieldHorizontal(d.target, top.el, 1)))) { this.drag = null; return; }
      this.running?.stop(); this.running = null;
      if (this.leaving === top) {
        // caught on its way out: it is the current screen again
        this.leaving = null; history.pushState({ etDepth: this.depth }, ''); this.setInert();
        top.el.querySelector('.pbar-title')?.focus({ preventScroll: true });
      }
      d.base = top.x; d.bx = e.clientX;
      try { this.host.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      document.documentElement.classList.add('is-dragging');
    }
    top.x = Math.max(0, d.base + e.clientX - d.bx);
    d.tracker.add(top.x, e.timeStamp);
    this.apply();
  }
  up(e, cancelled) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    if (d.axis !== 'x') return;
    document.documentElement.classList.remove('is-dragging');
    this.suppress = true;
    setTimeout(() => { this.suppress = false; }, 0);
    const top = this.entries[this.entries.length - 1];
    const velocity = cancelled ? 0 : d.tracker.velocity(e.timeStamp);
    if (top.x + project(velocity) > this.W / 2) this.pop({ velocity });
    else if (reduceMotion()) { top.x = 0; this.apply(); }
    else this.running = spring(top.x, 0, { ...SPRING.push, velocity, onUpdate: (v) => { top.x = v; this.apply(); } });
  }
}

// ---------------------------------------------------------------- N9 collapsing title
// The large title scrolls with the page but is also scaled and moved so that, as it clears the bar, it lands exactly on the
// bar's title; the two hand over in the last 15%. The bar's plate fades in only after that. Scrolling never rests half-collapsed.
export function bindTitle(scroller) {
  const large = scroller.querySelector('.large-title'), compact = scroller.querySelector('.bar-title'), plate = scroller.querySelector('.topbar .plate'), bar = scroller.querySelector('.topbar');
  if (!large || !compact || !bar) { scroller._ct = null; return; }
  const measure = () => {
    if (!large.isConnected || !scroller.clientWidth) return;
    const scale = parseFloat(getComputedStyle(compact).fontSize) / parseFloat(getComputedStyle(large).fontSize);
    const range = large.offsetHeight + 4;
    const padTop = parseFloat(getComputedStyle(bar).paddingTop) || 0;
    const box = scroller.getBoundingClientRect(), k = box.width / scroller.offsetWidth || 1, c = compact.getBoundingClientRect();
    let left = 0, top = 0;
    for (let n = large; n && n !== scroller; n = n.offsetParent) { left += n.offsetLeft; top += n.offsetTop; }
    const text = large.firstElementChild?.offsetWidth ? large.firstElementChild.offsetWidth : large.offsetWidth;
    const targetLeft = (c.left - box.left) / k + (c.width / k - text * scale) / 2;
    const targetTop = padTop + (bar.offsetHeight - padTop - large.offsetHeight * scale) / 2;
    const hero = scroller.querySelector('.hero');
    scroller._ct = { large, compact, plate, range, scale, dx: targetLeft - left, dy: targetTop + range - top, field: hero ? hero.offsetTop + hero.offsetHeight - bar.offsetHeight : 0 };
    update(scroller);
  };
  scroller._ctMeasure = measure;
  measure();
  document.fonts?.ready.then(measure);
  if (!scroller._ctBound) {
    scroller._ctBound = true;
    let raf = 0;
    scroller.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(scroller); }); }, { passive: true });
    new ResizeObserver(() => scroller._ctMeasure?.()).observe(scroller);
    onScrollEnd(scroller, () => {
      const g = scroller._ct, y = scroller.scrollTop;
      if (g && y > 0 && y < g.range) scroller.scrollTo({ top: y < g.range / 2 ? 0 : g.range, behavior: reduceMotion() ? 'instant' : 'smooth' });
    });
  }
}
function update(scroller) {
  const g = scroller._ct;
  if (!g) return;
  const y = scroller.scrollTop, reduce = reduceMotion();
  const p = clamp(y / g.range, 0, 1);
  const stretch = y < 0 && !reduce ? 1 + Math.min(0.08, -y / 600) : 1;
  g.large.style.transform = reduce ? '' : `translate3d(${(g.dx * p).toFixed(2)}px,${(g.dy * p).toFixed(2)}px,0) scale(${(mix(1, g.scale, p) * stretch).toFixed(4)})`;
  const hand = reduce ? progress(p, 0.6, 0.9) : progress(p, 0.85, 1);
  g.large.style.opacity = (1 - hand).toFixed(3);
  g.compact.style.opacity = hand.toFixed(3);
  if (g.plate) g.plate.style.opacity = clamp((y - Math.max(g.range, g.field)) / 12, 0, 1).toFixed(3);
  const on = y < g.field;
  if (on !== scroller.hasAttribute('data-on-field')) { scroller.toggleAttribute('data-on-field', on); scroller.dispatchEvent(new CustomEvent('fieldchange', { bubbles: true })); }
}

// ---------------------------------------------------------------- N3 / N8 a surface that grows out of its control
// The control's own shape stretches into the menu from the corner they share (clip-path, colour and radius together),
// the items arrive 30 ms apart once it is a third open, and closing shrinks it back from wherever it is.
// Focus goes to the first (or chosen) item on open and back to the control on close. Arrows, Home, End, Esc and Tab work.
export function growMenu({ trigger, items, label, onSelect, focus = true, width = 248 }) {
  document.querySelector('.gm-layer')?._close?.(false);
  const layer = document.createElement('div');
  layer.className = 'gm-layer';
  layer.innerHTML = `<div class="gm-scrim" aria-hidden="true"></div><div class="gm-surface" role="menu" aria-label="${esc(label)}">${items.map((it, i) => it.divider ? '<div class="gm-sep" role="separator"></div>'
    : `<button type="button" class="gm-item ${it.danger ? 'danger' : ''}" role="${it.checked === undefined ? 'menuitem' : 'menuitemradio'}" ${it.checked !== undefined ? `aria-checked="${it.checked}"` : ''} data-i="${i}" ${it.style ? `style="${it.style}"` : ''}>${it.icon ? `<span class="gm-ic">${it.icon}</span>` : ''}<span class="gm-label">${esc(it.label)}</span>${it.hint ? `<span class="gm-hint">${esc(it.hint)}</span>` : ''}${it.checked ? '<span class="gm-check" aria-hidden="true">✓</span>' : ''}</button>`).join('')}</div>`;
  document.body.appendChild(layer);
  const surface = layer.querySelector('.gm-surface'), scrim = layer.querySelector('.gm-scrim');
  const btns = [...surface.querySelectorAll('.gm-item')];
  // place it at the trigger's corner, opening toward the larger free space
  const t = trigger.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, m = 8;
  const w = Math.min(width, vw - 2 * m);
  surface.style.width = `${w}px`;
  const h = Math.min(surface.scrollHeight, vh * 0.6);
  surface.style.height = `${h}px`;
  const up = t.top + t.height / 2 > vh / 2;
  const right = t.left + t.width / 2 > vw / 2;
  const left = clamp(right ? t.right - w : t.left, m, vw - w - m);
  const top = clamp(up ? t.bottom - h : t.top, m + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0), vh - h - m);
  Object.assign(surface.style, { left: `${left}px`, top: `${top}px` });
  const from = { t: t.top - top, r: left + w - t.right, b: top + h - t.bottom, l: t.left - left, rad: Math.min(parseFloat(getComputedStyle(trigger).borderTopLeftRadius) || 20, t.height / 2) };
  let p = 0, anim = null, shown = false, closing = false;
  const paint = () => {
    const q = Math.max(0, p);
    surface.style.clipPath = `inset(${(from.t * (1 - q)).toFixed(1)}px ${(from.r * (1 - q)).toFixed(1)}px ${(from.b * (1 - q)).toFixed(1)}px ${(from.l * (1 - q)).toFixed(1)}px round ${mix(from.rad, 26, clamp(q, 0, 1)).toFixed(1)}px)`;
    surface.style.opacity = clamp(q * 4, 0, 1).toFixed(3);
    scrim.style.opacity = clamp(q, 0, 1).toFixed(3);
    if (!shown && q > 0.33) { shown = true; arrive(); }
  };
  const arrive = () => btns.forEach((b, i) => b.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 200, delay: Math.min(i, 8) * 30, easing: EASE.enter, fill: 'both' }));
  trigger.setAttribute('aria-expanded', 'true');
  if (reduceMotion()) {
    surface.style.clipPath = 'none'; scrim.style.opacity = 1; surface.classList.add('open');
    layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
  } else {
    paint();
    btns.forEach((b) => { b.style.opacity = 0; });
    anim = spring(0, 1, { ...SPRING.surface, restDelta: 0.001, restSpeed: 0.01, onUpdate: (v) => { p = v; paint(); }, onComplete: () => { surface.style.clipPath = 'none'; surface.classList.add('open'); } });
  }
  const close = (refocus = true) => {
    if (closing) return;
    closing = true; surface.classList.remove('open');
    trigger.setAttribute('aria-expanded', 'false');
    if (refocus) trigger.focus({ preventScroll: true });
    anim?.stop();
    const end = () => layer.remove();
    if (reduceMotion()) { const a = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'linear', fill: 'forwards' }); a.onfinish = end; return; }
    btns.forEach((b) => { b.getAnimations().forEach((x) => x.cancel()); b.style.opacity = 0; });
    anim = spring(p, 0, { ...SPRING.surface, velocity: anim?.velocity || 0, restDelta: 0.01, restSpeed: 0.05, onUpdate: (v) => { p = v; paint(); }, onComplete: end });
  };
  layer._close = close;
  const choose = (b) => { const it = items[+b.dataset.i]; close(false); onSelect?.(it); };
  scrim.addEventListener('click', () => close());
  surface.addEventListener('click', (e) => { const b = e.target.closest('.gm-item'); if (b) choose(b); });
  surface.addEventListener('keydown', (e) => {
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); btns[e.key === 'Home' ? 0 : btns.length - 1]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); close(); }
  });
  if (focus) (btns.find((b) => b.getAttribute('aria-checked') === 'true') || btns[0])?.focus({ preventScroll: true });
  const checked = btns.find((b) => b.getAttribute('aria-checked') === 'true');
  if (checked) checked.scrollIntoView({ block: 'nearest' });
  // press-drag-release support (N8): the item under the finger lights up, and lifting on it chooses it
  const itemAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('.gm-item');
  return {
    close,
    hoverAt(x, y) { const b = itemAt(x, y); btns.forEach((x2) => x2.classList.toggle('hover', x2 === b)); },
    releaseAt(x, y) { const b = itemAt(x, y); if (b) { choose(b); return true; } btns.forEach((x2) => x2.classList.remove('hover')); return false; },
  };
}

// ---------------------------------------------------------------- N8 hold for shortcuts
// A tap does the usual thing. Holding still for 450 ms sinks the control to 94% while the finger is down, then it pops back
// and the shortcuts grow out of it (with a haptic tick where the phone supports it). Slide onto a shortcut and lift to choose it.
// Right-click, Shift+F10 and the Menu key open the same shortcuts; everything in them is also reachable elsewhere.
export function holdForShortcuts(btn, openMenu) {
  let press = null, swallow = false;
  const HOLD = 450, SLOP = 10;
  const cancel = () => { if (!press) return; clearTimeout(press.timer); btn.classList.remove('sinking'); press = null; };
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    swallow = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, fired: false, menu: null, moved: false };
    if (!reduceMotion()) btn.classList.add('sinking');
    press.timer = setTimeout(fire, HOLD);
  });
  // the hold completes: pop, a tick, and the shortcuts grow out of the button (the finger can slide straight onto one)
  function fire() {
    if (!press || press.fired) return;
    clearTimeout(press.timer);
    press.fired = true; swallow = true;
    btn.classList.remove('sinking');
    if (!reduceMotion()) btn.animate([{ transform: 'scale(0.94)' }, { transform: 'scale(1.06)', offset: 0.5 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    haptic('impact');
    press.menu = openMenu({ focus: false });
  }
  window.addEventListener('pointermove', (e) => {
    if (!press || press.id !== e.pointerId) return;
    if (!press.fired) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) cancel(); return; }
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) press.moved = true;
    press.menu?.hoverAt(e.clientX, e.clientY);
  });
  window.addEventListener('pointerup', (e) => {
    if (!press || press.id !== e.pointerId) return;
    if (press.fired && press.moved) press.menu?.releaseAt(e.clientX, e.clientY);
    else if (press.fired) {
      // lifted without moving: the menu stays open for taps. The browser may still send a click for this same press, and the
      // last shortcut now lies under the finger, so that one click is ignored.
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, true), 80);
      document.querySelector('.gm-item')?.focus({ preventScroll: true });
    }
    clearTimeout(press.timer); btn.classList.remove('sinking'); press = null;
  });
  window.addEventListener('pointercancel', (e) => { if (press && press.id === e.pointerId && !press.fired) cancel(); });
  btn.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  // a phone's own long press (which can arrive a little before ours) completes the hold instead of opening a second menu
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (press) { fire(); return; }
    if (!document.querySelector('.gm-layer')) { swallow = true; openMenu({ focus: true }); }
  });
  btn.addEventListener('keydown', (e) => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') { e.preventDefault(); openMenu({ focus: true }); } });
}

// ---------------------------------------------------------------- N4 swipe between pages
// The pages are a native scroll-snap row: the phone supplies tracking, flinging and edges. The indicator is a function of
// the scroll position (halfway through a swipe it is halfway between tabs, stretched between their widths), and the
// selection changes as a page crosses the middle. Tabs work with Left, Right, Home and End.
export function bindSwipeTabs(root, { index = 0, onIndex } = {}) {
  const pager = root.querySelector('.pager'), list = root.querySelector('.stabs'), ind = root.querySelector('.stabs-ind');
  if (!pager || !list || !ind) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')], pages = [...pager.children];
  let geo = { l: [], w: [] }, cur = -1;
  const at = (arr, pos) => { const q = clamp(pos, 0, arr.length - 1), i = Math.floor(q); return mix(arr[i], arr[Math.min(i + 1, arr.length - 1)], q - i); };
  const measure = () => { geo = { l: tabs.map((t) => t.offsetLeft), w: tabs.map((t) => t.offsetWidth) }; paint(); };
  const paint = () => {
    const pos = pager.clientWidth ? pager.scrollLeft / pager.clientWidth : index;
    ind.style.transform = `translate3d(${at(geo.l, pos).toFixed(1)}px,0,0) scaleX(${(at(geo.w, pos) / 100).toFixed(4)})`;
    tabs.forEach((t, i) => t.style.setProperty('--near', (1 - clamp(Math.abs(pos - i), 0, 1)).toFixed(3)));
    const i = clamp(Math.round(pos), 0, tabs.length - 1);
    if (i !== cur) select(i, false);
  };
  const select = (i, move) => {
    cur = i;
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
    if (move) pager.scrollTo({ left: i * pager.clientWidth, behavior: reduceMotion() ? 'instant' : 'smooth' });
    onIndex?.(i);
  };
  const settle = () => pages.forEach((p, k) => { p.inert = k !== cur; });
  pager.scrollLeft = index * pager.clientWidth;
  measure(); settle();
  pager.addEventListener('scroll', paint, { passive: true });
  onScrollEnd(pager, settle);
  new ResizeObserver(() => { pager.scrollLeft = cur * pager.clientWidth; measure(); }).observe(pager);
  list.addEventListener('click', (e) => { const t = e.target.closest('[role="tab"]'); if (t) { pages.forEach((p) => { p.inert = false; }); select(tabs.indexOf(t), true); } });
  list.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (n === null) return;
    e.preventDefault();
    const k = clamp(n, 0, tabs.length - 1);
    pages.forEach((p) => { p.inert = false; });
    select(k, true); tabs[k].focus();
  });
}

// ---------------------------------------------------------------- draggable sheet
// Grab the sheet's handle or header (even mid-flight) and it follows the finger; above its top it stretches with resistance.
// Thrown or pulled past halfway, it closes with the finger's speed; otherwise it springs back.
export function bindSheetDrag(sheet, { enabled, onDismiss }) {
  let d = null, back = null;
  const currentY = () => { const m = getComputedStyle(sheet).transform; if (!m || m === 'none') return 0; const v = m.match(/matrix(3d)?\(([^)]+)\)/); if (!v) return 0; const n = v[2].split(',').map(Number); return v[1] ? n[13] : n[5]; };
  sheet.addEventListener('pointerdown', (e) => {
    if (!enabled() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!e.target.closest('.grab, .sheet-head') || e.target.closest('button, input, select, textarea, a, label')) return;
    back?.stop();
    const y = currentY();
    sheet.classList.add('dragging');
    sheet.style.transform = `translate3d(0,${y}px,0)`;
    const tracker = new VelocityTracker(); tracker.add(y, e.timeStamp);
    d = { id: e.pointerId, sy: e.clientY, start: y, y, h: sheet.offsetHeight, tracker };
    try { sheet.setPointerCapture(e.pointerId); } catch { /* gone */ }
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!d || d.id !== e.pointerId) return;
    const raw = d.start + e.clientY - d.sy;
    d.y = raw < 0 ? -rubberband(-raw, d.h) : raw;
    sheet.style.transform = `translate3d(0,${d.y.toFixed(1)}px,0)`;
    d.tracker.add(d.y, e.timeStamp);
  });
  const end = (e, cancelled) => {
    if (!d || d.id !== e.pointerId) return;
    const { y, h, tracker } = d; d = null;
    const v = cancelled ? 0 : tracker.velocity(e.timeStamp);
    if (y > 24 && y + project(v) > h * 0.5) { onDismiss(v); return; }
    if (reduceMotion()) { sheet.style.transform = ''; sheet.classList.remove('dragging'); return; }
    back = spring(y, 0, { ...SPRING.sheet, velocity: v, onUpdate: (val) => { sheet.style.transform = `translate3d(0,${val.toFixed(1)}px,0)`; }, onComplete: () => { sheet.style.transform = ''; sheet.classList.remove('dragging'); } });
  };
  // The drag owns the touch. Saying so stops the browser treating a quick throw as a scroll fling, which would swallow the
  // next tap (seen in Chrome). Outside a drag nothing is prevented, so the form still scrolls normally.
  sheet.addEventListener('touchmove', (e) => { if (d) e.preventDefault(); }, { passive: false });
  sheet.addEventListener('pointerup', (e) => end(e, false));
  sheet.addEventListener('pointercancel', (e) => end(e, true));
  // a new form opening stops whatever the last one was still doing
  sheet._stopDrag = () => { back?.stop(); back = null; d = null; };
  // closing after a throw continues from where the finger left it, at its speed
  sheet._throwAway = (velocity, done) => {
    back?.stop();
    const y = currentY(), h = sheet.offsetHeight;
    sheet.classList.add('dragging');
    if (reduceMotion()) { done(); return; }
    back = spring(y, h + 24, { ...SPRING.sheet, velocity: Math.max(velocity, 600), restDelta: 4, onUpdate: (val) => { sheet.style.transform = `translate3d(0,${val.toFixed(1)}px,0)`; }, onComplete: done });
  };
}

// ---------------------------------------------------------------- the day tape (Month)
// One mark per day along the lower edge of the colour field. The line follows the finger 1:1 (with resistance past either
// end) and the day under it is read out on every move; on release it carries the finger's speed to the day it was heading
// for and settles on the middle of its mark. A press shows the day at once; a vertical scroll that starts on the tape
// hands the screen back exactly as it was. Arrow keys, Home, End and Escape do the same from a keyboard.
export function bindTape(tape, { days, max, today = 0, onDay }) {
  if (!tape) return;
  const line = tape.querySelector('.tape-line');
  let drag = null, anim = null, x = 0;
  const chosen = () => +tape.getAttribute('aria-valuenow'); // the screen owns the choice (its Whole month button clears it too)
  const step = () => tape.clientWidth / days, centre = (d) => (d - 0.5) * step();
  const dayAt = (px) => clamp(Math.ceil(px / step()), 1, max);
  const put = (px) => { x = px; line.style.transform = `translate3d(${px.toFixed(1)}px,0,0)`; };
  const pick = (d, opts) => { if (d !== chosen()) onDay(d, opts); };
  const settle = (d, velocity = 0) => {
    anim?.stop();
    if (reduceMotion()) { put(centre(d)); return; }
    anim = spring(x, centre(d), { ...(Math.abs(velocity) > 200 ? SPRING.throw : SPRING.move), velocity, restDelta: 0.2, onUpdate: put });
  };
  if (chosen()) put(centre(chosen()));
  new ResizeObserver(() => { if (!drag && chosen()) put(centre(chosen())); }).observe(tape);
  tape.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    anim?.stop();
    const left = tape.getBoundingClientRect().left, px = e.clientX - left;
    drag = { id: e.pointerId, left, before: chosen(), axis: e.pointerType === 'mouse' ? 'x' : null, sx: e.clientX, sy: e.clientY, tapped: dayAt(px) === chosen(), tracker: new VelocityTracker() };
    try { tape.setPointerCapture(e.pointerId); } catch { /* gone */ }
    drag.tracker.add(px, e.timeStamp);
    put(clamp(px, 0, centre(max) + step() / 2)); pick(dayAt(px));
  });
  tape.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    drag.axis ??= lockAxis(e.clientX - drag.sx, e.clientY - drag.sy, 6, 0.8);
    if (Math.abs(e.clientX - drag.sx) > 6) { drag.tapped = false; if (tape.isConnected) document.documentElement.classList.add('is-dragging'); }
    const px = e.clientX - drag.left, end = centre(max) + step() / 2;
    drag.tracker.add(px, e.timeStamp);
    put(px < 0 ? -rubberband(-px, 60) : px > end ? end + rubberband(px - end, 60) : px);
    pick(dayAt(px));
  });
  const finish = (e, cancelled) => {
    if (!drag || drag.id !== e.pointerId) return;
    const d = drag; drag = null;
    document.documentElement.classList.remove('is-dragging');
    if (cancelled) { pick(d.before, { tick: false }); if (d.before) settle(d.before); return; } // the finger was scrolling
    if (d.tapped) { pick(0); return; } // a tap on the chosen day lets it go
    const v = d.tracker.velocity(e.timeStamp), to = dayAt(x + project(v, 0.99));
    pick(to); settle(to, v);
  };
  tape.addEventListener('pointerup', (e) => finish(e, false));
  tape.addEventListener('pointercancel', (e) => finish(e, true));
  tape.addEventListener('keydown', (e) => {
    const now = chosen();
    const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? (now ? now + 1 : today || 1) : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? (now ? now - 1 : today || max)
      : e.key === 'Home' ? 1 : e.key === 'End' ? max : e.key === 'Escape' && now ? 0 : null;
    if (to === null) return;
    e.preventDefault(); e.stopPropagation();
    if (to === 0) { pick(0); return; }
    const d = clamp(to, 1, max), fresh = !now;
    pick(d); if (fresh) put(centre(d)); else settle(d);
  });
}

// ---------------------------------------------------------------- drag the figure sideways to change the month
// The block follows the finger and thins out as it leaves; past the point where a flick would carry it a third of the way,
// the next month arrives from the side it was heading for, at the same speed. Otherwise it springs back.
export function bindMonthSwipe(el, { onStep, canNext }) {
  if (!el) return;
  let d = null, x = 0, anim = null, block = false;
  const paint = (node, v) => { node.style.transform = v ? `translate3d(${v.toFixed(1)}px,0,0)` : ''; node.style.opacity = (1 - Math.min(0.85, Math.abs(v) / (el.clientWidth * 0.7))).toFixed(3); };
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    block = false;
    d = { id: e.pointerId, sx: e.clientX, sy: e.clientY, base: x, axis: null, tracker: new VelocityTracker() };
  });
  el.addEventListener('pointermove', (e) => {
    if (!d || d.id !== e.pointerId) return;
    if (!d.axis) {
      d.axis = lockAxis(e.clientX - d.sx, e.clientY - d.sy);
      if (!d.axis) return;
      if (d.axis === 'y') { d = null; return; }
      anim?.stop(); d.base = x; d.sx = e.clientX; block = true;
      try { el.setPointerCapture(e.pointerId); } catch { /* gone */ }
    }
    const raw = d.base + e.clientX - d.sx;
    x = raw < 0 && !canNext() ? -rubberband(-raw, 220) : raw;
    d.tracker.add(x, e.timeStamp);
    paint(el, x);
  });
  const end = (e, cancelled) => {
    if (!d || d.id !== e.pointerId) return;
    const g = d; d = null;
    if (g.axis !== 'x') return;
    const v = cancelled ? 0 : g.tracker.velocity(e.timeStamp), W = el.clientWidth, to = x + project(v, 0.99);
    if (Math.abs(to) > W / 3 && (to > 0 || canNext())) {
      const dir = to < 0 ? 1 : -1, next = onStep(dir);
      if (!next || reduceMotion()) return;
      const from = dir * W * 0.45;
      paint(next, from);
      spring(from, 0, { ...SPRING.move, velocity: clamp(v, -1800, 1800), onUpdate: (n) => paint(next, n), onComplete: () => { next.style.transform = ''; next.style.opacity = ''; } });
      return;
    }
    if (reduceMotion()) { x = 0; paint(el, 0); return; }
    anim = spring(x, 0, { ...SPRING.move, velocity: v, onUpdate: (n) => { x = n; paint(el, n); }, onComplete: () => { x = 0; el.style.transform = ''; el.style.opacity = ''; } });
  };
  el.addEventListener('pointerup', (e) => end(e, false));
  el.addEventListener('pointercancel', (e) => end(e, true));
  el.addEventListener('click', (e) => { if (block) { block = false; e.stopPropagation(); e.preventDefault(); } }, true);
}

// ---------------------------------------------------------------- swipe a payment to delete it
// Drag a row left: it follows the finger and uncovers Delete. A short pull rests open on the button; a long pull or a flick
// past the middle deletes at once (there is always Undo). The same delete is inside the form for anyone who does not swipe.
export function bindRowSwipe(host, { onDelete, row = '.row.tx[data-action="edit"]' }) {
  const OPEN = 92;
  let d = null, open = null, block = false;
  const paint = (s) => { s.row.style.transform = `translate3d(${s.x.toFixed(1)}px,0,0)`; s.under.style.width = `${Math.max(0, -s.x).toFixed(1)}px`; };
  const clear = (s) => { s.anim?.stop(); s.row.style.transform = ''; s.row.classList.remove('swiping'); s.under.remove(); if (open === s) open = null; };
  const go = (s, to, velocity, done) => {
    s.anim?.stop();
    if (reduceMotion()) { s.x = to; paint(s); done?.(); return; }
    s.anim = spring(s.x, to, { ...(Math.abs(velocity) > 300 ? SPRING.throw : SPRING.move), velocity, onUpdate: (v) => { s.x = v; paint(s); }, onComplete: done });
  };
  const close = (s = open) => { if (s) { if (open === s) open = null; go(s, 0, 0, () => clear(s)); } };
  const remove = (s) => { const id = s.row.dataset.id; if (open === s) open = null; haptic('impact'); go(s, -s.w - 20, -900, null); setTimeout(() => { s.row.dataset.gone = '1'; clear(s); onDelete(id); }, reduceMotion() ? 0 : 170); };
  const start = (el) => {
    if (open?.row === el) return open;
    close();
    const under = document.createElement('button');
    under.type = 'button'; under.className = 'swipe-del'; under.textContent = 'Delete'; under.tabIndex = -1;
    Object.assign(under.style, { top: `${el.offsetTop}px`, height: `${el.offsetHeight}px` });
    el.parentElement.appendChild(under);
    el.classList.add('swiping');
    const s = { row: el, under, x: 0, w: el.offsetWidth, anim: null };
    under.addEventListener('click', (e) => { e.stopPropagation(); remove(s); });
    return s;
  };
  host.addEventListener('pointerdown', (e) => {
    block = false;
    if (e.target.closest('.swipe-del')) return;
    if (open && !open.row.contains(e.target)) close();
    const el = e.target.closest(row);
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    d = { id: e.pointerId, el, sx: e.clientX, sy: e.clientY, s: null, base: 0, past: false, tracker: new VelocityTracker() };
  });
  host.addEventListener('pointermove', (e) => {
    if (!d || d.id !== e.pointerId) return;
    if (!d.s) {
      const dx = e.clientX - d.sx, axis = lockAxis(dx, e.clientY - d.sy);
      if (!axis) return;
      if (axis === 'y' || (dx > 0 && open?.row !== d.el)) { d = null; return; }
      d.s = start(d.el); d.s.anim?.stop(); d.base = d.s.x; d.sx = e.clientX; block = true;
      try { d.el.setPointerCapture(e.pointerId); } catch { /* gone */ }
    }
    const raw = d.base + e.clientX - d.sx, s = d.s;
    s.x = raw > 0 ? rubberband(raw, 80) : raw;
    d.tracker.add(s.x, e.timeStamp);
    paint(s);
    const past = -s.x > s.w * 0.55;
    if (past !== d.past) { d.past = past; s.under.classList.toggle('full', past); haptic('selection'); }
  });
  const end = (e, cancelled) => {
    if (!d || d.id !== e.pointerId) return;
    const { s, tracker } = d; d = null;
    if (!s) return;
    const v = cancelled ? 0 : tracker.velocity(e.timeStamp), to = s.x + project(v, 0.99);
    if (!cancelled && -to > s.w * 0.55 && -s.x > OPEN * 0.7) remove(s);
    else if (!cancelled && -to > OPEN / 2) { open = s; go(s, -OPEN, v); }
    else close(s);
  };
  host.addEventListener('pointerup', (e) => end(e, false));
  host.addEventListener('pointercancel', (e) => end(e, true));
  host.addEventListener('click', (e) => { if (block || (open && open.row.contains(e.target))) { if (!block) close(); block = false; e.stopPropagation(); e.preventDefault(); } }, true);
  host.addEventListener('scroll', () => close(), { capture: true, passive: true });
}
