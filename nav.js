// Navigation chrome and gestures, ported from the Motion Navigation skill's recipes to plain JavaScript:
// N2 floating pill + N5 animated icons, N10 push stack with swipe back from anywhere, N9 collapsing titles,
// N3 a control that grows into its menu, N8 hold for shortcuts, N4 swipe between pages, and a draggable sheet.
// Display only: nothing here reads or writes your data.
import { SPRING, EASE, spring, clamp, mix, progress, rubberband, project, VelocityTracker, lockAxis, shouldYieldHorizontal, DirectionLatch, onScrollEnd, haptic, reduceMotion } from './motion.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------- N5 animated tab icons
// Each icon has an outline and a filled drawing (Phosphor regular and fill). Selecting fills it in with a soft spring and one squash-and-pop; never on deselect.
const GLYPHS = {
  home: { o: '<path d="M219.3,108.7l-80-80a16,16,0,0,0-22.6,0l-80,80A15.9,15.9,0,0,0,32,120v96a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V160h32v56a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V120A15.9,15.9,0,0,0,219.3,108.7ZM208,208H160V152a8,8,0,0,0-8-8H104a8,8,0,0,0-8,8v56H48V120l80-80,80,80Z"/>', f: '<path d="M224,120v96a8,8,0,0,1-8,8H160a8,8,0,0,1-8-8V164a4,4,0,0,0-4-4H108a4,4,0,0,0-4,4v52a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V120a16,16,0,0,1,4.7-11.3l80-80a16,16,0,0,1,22.6,0l80,80A16,16,0,0,1,224,120Z"/>' },
  activity: { o: '<path d="M72,104a8,8,0,0,1,8-8h96a8,8,0,0,1,0,16H80A8,8,0,0,1,72,104Zm8,40h96a8,8,0,0,0,0-16H80a8,8,0,0,0,0,16ZM232,56V208a8,8,0,0,1-11.6,7.2L192,200.9l-28.4,14.2a8,8,0,0,1-7.2,0L128,200.9,99.6,215.2a8,8,0,0,1-7.2,0L64,200.9,35.6,215.2A8,8,0,0,1,24,208V56A16,16,0,0,1,40,40H216A16,16,0,0,1,232,56Zm-16,0H40V195.1l20.4-10.2a8,8,0,0,1,7.2,0L96,199.1l28.4-14.2a8,8,0,0,1,7.2,0L160,199.1l28.4-14.2a8,8,0,0,1,7.2,0L216,195.1Z"/>', f: '<path d="M216,40H40A16,16,0,0,0,24,56V208a8,8,0,0,0,11.6,7.2L64,200.9l28.4,14.2a8,8,0,0,0,7.2,0L128,200.9l28.4,14.2a8,8,0,0,0,7.2,0L192,200.9l28.4,14.2A8,8,0,0,0,232,208V56A16,16,0,0,0,216,40ZM176,144H80a8,8,0,0,1,0-16h96a8,8,0,0,1,0,16Zm0-32H80a8,8,0,0,1,0-16h96a8,8,0,0,1,0,16Z"/>' },
  insights: { o: '<path d="M100,116.4a8,8,0,0,0,4-6.9v-72A8,8,0,0,0,93.3,30,104.1,104.1,0,0,0,25.7,147a8,8,0,0,0,4.5,5.8,7.9,7.9,0,0,0,3.4.74,8,8,0,0,0,4-1.1ZM88,49.6v55.3L40.1,132.5C40,131,40,129.5,40,128A88.1,88.1,0,0,1,88,49.6ZM128,24a8,8,0,0,0-8,8v91.8L41.2,169.7a8,8,0,0,0-2.9,11A104,104,0,1,0,128,24Zm0,192a88.5,88.5,0,0,1-71.5-36.7l75.5-44a8,8,0,0,0,4-6.9V40.4A88,88,0,0,1,128,216Z"/>', f: '<path d="M100,116.4a8,8,0,0,0,4-6.9v-72A8,8,0,0,0,93.3,30,104.1,104.1,0,0,0,25.7,147a8,8,0,0,0,4.5,5.8,7.9,7.9,0,0,0,3.4.74,8,8,0,0,0,4-1.1ZM88,49.6v55.3L40.1,132.5C40,131,40,129.5,40,128A88.1,88.1,0,0,1,88,49.6ZM232,128A104,104,0,0,1,38.3,180.7a8,8,0,0,1,2.9-11L120,123.8V32a8,8,0,0,1,8-8,104,104,0,0,1,89.7,51.5c.11.2.21.3.31.5s.2.4.29.6A103.3,103.3,0,0,1,232,128Z"/>' },
  more: { o: '<path d="M104,40H56A16,16,0,0,0,40,56v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V56A16,16,0,0,0,104,40Zm0,64H56V56h48v48Zm96-64H152a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V56A16,16,0,0,0,200,40Zm0,64H152V56h48v48Zm-96,32H56a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V152A16,16,0,0,0,104,136Zm0,64H56V152h48v48Zm96-64H152a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V152A16,16,0,0,0,200,136Zm0,64H152V152h48v48Z"/>', f: '<path d="M120,56v48a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V56A16,16,0,0,1,56,40h48A16,16,0,0,1,120,56Zm80-16H152a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V56A16,16,0,0,0,200,40Zm-96,96H56a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V152A16,16,0,0,0,104,136Zm96,0H152a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V152A16,16,0,0,0,200,136Z"/>' },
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
// When the title leaves too little room, Back shows just its arrow (the label stays for screen readers), never "Mo…".
function fitBack(el) {
  const lab = el.querySelector('.back-label');
  if (!lab) return;
  lab.classList.remove('sr');
  if (lab.scrollWidth > lab.clientWidth + 1) lab.classList.add('sr');
}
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
    new ResizeObserver(() => { this.W = this.host.clientWidth || window.innerWidth; this.entries.forEach((e) => fitBack(e.el)); }).observe(host);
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
    return `<header class="pbar"><button type="button" class="back" data-nav="back"><svg viewBox="0 0 256 256" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M165.7,202.3a8,8,0,0,1-11.3,11.3l-80-80a8,8,0,0,1,0-11.3l80-80a8,8,0,0,1,11.3,11.3L91.3,128Z"/></svg><span class="sr">Back to </span><span class="back-label">${esc(backLabel)}</span></button>
      <h2 class="pbar-title" tabindex="-1">${esc(view.title)}</h2><div class="pbar-trail">${view.actions || ''}</div></header><div class="pscroll" data-keep-scroll="push">${view.body}</div><div class="layer-dim" aria-hidden="true"></div>`;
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
    fitBack(el);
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
    const top = this.entries[this.entries.length - 1];
    if (!top || this.leaving === top) return;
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
    entry.el.querySelector('.pbar-trail').innerHTML = view.actions || '';
    const sc = entry.el.querySelector('.pscroll'), y = sc.scrollTop;
    sc.innerHTML = view.body; sc.scrollTop = y;
    scrollStop(sc, view.title);
    fitBack(entry.el);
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
const BAR = 52;
export function bindTitle(scroller) {
  const large = scroller.querySelector('.large-title'), compact = scroller.querySelector('.bar-title'), plate = scroller.querySelector('.topbar .plate'), bar = scroller.querySelector('.topbar');
  if (!large || !compact || !bar) { scroller._ct = null; return; }
  const measure = () => {
    if (!large.isConnected || !scroller.clientWidth) return;
    const scale = parseFloat(getComputedStyle(compact).fontSize) / parseFloat(getComputedStyle(large).fontSize);
    const range = large.offsetHeight + 8;
    const padTop = parseFloat(getComputedStyle(bar).paddingTop) || 0;
    const targetLeft = (scroller.clientWidth - large.offsetWidth * scale) / 2;
    const targetTop = padTop + (BAR - large.offsetHeight * scale) / 2;
    scroller._ct = { large, compact, plate, range, scale, dx: targetLeft - large.offsetLeft, dy: targetTop + range - large.offsetTop };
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
  if (g.plate) g.plate.style.opacity = clamp((y - g.range) / 12, 0, 1).toFixed(3);
}

// ---------------------------------------------------------------- N3 / N8 a surface that grows out of its control
// The control's own shape stretches into the menu from the corner they share (clip-path, colour and radius together),
// the items arrive 30 ms apart once it is a third open, and closing shrinks it back from wherever it is.
// Focus goes to the first (or chosen) item on open and back to the control on close. Arrows, Home, End, Esc and Tab work.
const parseRGB = (c) => (c.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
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
  const c0 = parseRGB(getComputedStyle(trigger).backgroundColor), c1 = parseRGB(getComputedStyle(surface).backgroundColor);
  const startOpaque = (getComputedStyle(trigger).backgroundColor.match(/[\d.]+/g) || [])[3] !== '0';
  let p = 0, anim = null, shown = false, closing = false;
  const paint = () => {
    const q = Math.max(0, p);
    surface.style.clipPath = `inset(${(from.t * (1 - q)).toFixed(1)}px ${(from.r * (1 - q)).toFixed(1)}px ${(from.b * (1 - q)).toFixed(1)}px ${(from.l * (1 - q)).toFixed(1)}px round ${mix(from.rad, 24, clamp(q, 0, 1)).toFixed(1)}px)`;
    if (startOpaque) surface.style.backgroundColor = `rgb(${c0.map((v, i) => Math.round(mix(v, c1[i], clamp(q * 1.6, 0, 1)))).join(',')})`;
    scrim.style.opacity = clamp(q, 0, 1).toFixed(3);
    if (!shown && q > 0.33) { shown = true; arrive(); }
  };
  const arrive = () => btns.forEach((b, i) => b.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 200, delay: Math.min(i, 8) * 30, easing: EASE.enter, fill: 'both' }));
  trigger.setAttribute('aria-expanded', 'true');
  if (reduceMotion()) {
    surface.style.clipPath = 'none'; scrim.style.opacity = 1;
    layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
  } else {
    paint();
    btns.forEach((b) => { b.style.opacity = 0; });
    anim = spring(0, 1, { ...SPRING.surface, restDelta: 0.001, restSpeed: 0.01, onUpdate: (v) => { p = v; paint(); }, onComplete: () => { surface.style.clipPath = 'none'; } });
  }
  const close = (refocus = true) => {
    if (closing) return;
    closing = true;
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
    else if (press.fired) document.querySelector('.gm-item')?.focus({ preventScroll: true }); // lifted without moving: the menu stays open for taps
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

// ---------- a sideways row of cards (Home's wallet)
// The row itself is native scroll snap; the dots follow the scroll position directly (no easing), so they are always
// where the cards are, including mid-swipe. The last dot lights when the row reaches its end.
export function bindCarousel(track, dots) {
  if (!track || !dots) return;
  const ds = [...dots.children];
  let raf = 0;
  const update = () => {
    raf = 0;
    const first = track.children[0];
    if (!first) return;
    const w = first.getBoundingClientRect().width + (parseFloat(getComputedStyle(track).columnGap) || 0);
    const end = track.scrollLeft >= track.scrollWidth - track.clientWidth - 2;
    const i = end ? ds.length - 1 : Math.round(track.scrollLeft / w);
    ds.forEach((d, k) => d.classList.toggle('on', k === Math.min(i, ds.length - 1)));
  };
  track.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(update); }, { passive: true });
  update();
}
