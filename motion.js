// Motion foundations, ported from the Motion Navigation skill (tokens, physics, gestures) to plain JavaScript.
// Springs are described by stiffness and damping (mass 1); the names match the skill's shared table.
// Display only: nothing here reads or writes your data.

export const SPRING = {
  snappy: { stiffness: 632, damping: 50 }, // 0.25 s, no bounce: indicator lead edge, small surfaces
  standard: { stiffness: 247, damping: 28 }, // 0.4 s, bounce 0.1: pill minimize
  trail: { stiffness: 195, damping: 25 }, // 0.45 s, bounce 0.1: indicator trailing edge
  surface: { stiffness: 273, damping: 28 }, // 0.38 s, bounce 0.14: a button growing into its menu
  push: { stiffness: 195, damping: 28 }, // 0.45 s, no bounce: screens pushing and popping
  sheet: { stiffness: 158, damping: 21.4 }, // 0.5 s, bounce 0.15: a sheet thrown or settling
  playful: { stiffness: 158, damping: 18 }, // 0.5 s, bounce 0.3: an icon filling in
};
export const EASE = { standard: 'cubic-bezier(0.2, 0, 0, 1)', enter: 'cubic-bezier(0.05, 0.7, 0.1, 1)', exit: 'cubic-bezier(0.3, 0, 0.8, 0.15)' };

export const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const progress = (v, from, to) => (to === from ? 1 : clamp((v - from) / (to - from), 0, 1));

// Animate one number with a spring. Seeded with a velocity, it carries a finger's speed on;
// calling it again for the same value retargets from wherever it is (interruptible).
export function spring(from, to, { stiffness, damping, mass = 1, velocity = 0, restDelta = 0.5, restSpeed = 2, onUpdate, onComplete } = {}) {
  let x = from, v = velocity, last = performance.now(), raf = 0, done = false;
  const step = (now) => {
    let dt = Math.min(64, now - last) / 1000;
    last = now;
    const h = 1 / 240;
    while (dt > 0) {
      const s = Math.min(h, dt);
      const a = (-stiffness * (x - to) - damping * v) / mass;
      v += a * s; x += v * s; dt -= s;
    }
    if (Math.abs(v) < restSpeed && Math.abs(x - to) < restDelta) {
      x = to; v = 0; done = true; onUpdate?.(x); onComplete?.(); return;
    }
    onUpdate?.(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return {
    stop() { if (!done) { done = true; cancelAnimationFrame(raf); } },
    get value() { return x; },
    get velocity() { return v; },
    get running() { return !done; },
  };
}

// Apple-style rubber band: resistance grows the further past the edge you pull (c = 0.55 as on iOS).
export function rubberband(overshoot, dimension, c = 0.55) {
  return (1 - 1 / ((overshoot * c) / dimension + 1)) * dimension;
}
// Where a fling would come to rest (0.998 = normal deceleration).
export function project(velocity, rate = 0.998) {
  return ((velocity / 1000) * rate) / (1 - rate);
}
export function nearest(value, points) {
  return points.reduce((best, p) => (Math.abs(p - value) < Math.abs(best - value) ? p : best));
}

// Release velocity from the last ~100 ms of samples; zero if the finger rested before lifting.
export class VelocityTracker {
  constructor(windowMs = 100, staleMs = 50) { this.samples = []; this.windowMs = windowMs; this.staleMs = staleMs; }
  add(value, t) {
    this.samples.push({ t, value });
    const cutoff = t - this.windowMs;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) this.samples.shift();
  }
  velocity(releaseTime) {
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    if (!first || !last || first === last) return 0;
    if (releaseTime - last.t > this.staleMs) return 0;
    const dt = last.t - first.t;
    return dt > 0 ? ((last.value - first.value) / dt) * 1000 : 0;
  }
}

// Decide the drag axis once the finger has moved 10 px; horizontal only when it clearly dominates.
export function lockAxis(dx, dy, slop = 10, bias = 1.2) {
  if (Math.hypot(dx, dy) < slop) return null;
  return Math.abs(dx) > Math.abs(dy) * bias ? 'x' : 'y';
}

const OWNS_DRAG = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-gesture-ignore]';
// Should a full-screen horizontal gesture yield to what is under the finger (a text field, or a sideways scroller that can still scroll)?
export function shouldYieldHorizontal(target, boundary, direction) {
  let el = target instanceof Element ? target : null;
  if (el?.closest(OWNS_DRAG)) return true;
  while (el && el !== boundary) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const overflow = getComputedStyle(el).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') {
        const left = el.scrollLeft, max = el.scrollWidth - el.clientWidth;
        if (direction === 1 ? left > 1 : left < max - 1) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

// Hide on scroll down, show on scroll up, with hysteresis (24 px down / 12 px up), ignoring bounce past either end.
export class DirectionLatch {
  constructor(hideAfter = 24, showAfter = 12, topZone = 0) { this.last = 0; this.travel = 0; this.hideAfter = hideAfter; this.showAfter = showAfter; this.topZone = topZone; }
  update(y, max) {
    const dy = y - this.last;
    this.last = y;
    if (y < 0 || y > max) return null;
    if (y <= this.topZone) { this.travel = 0; return false; }
    if (dy === 0) return null;
    if (Math.sign(dy) !== Math.sign(this.travel)) this.travel = 0;
    this.travel += dy;
    if (this.travel >= this.hideAfter) return true;
    if (this.travel <= -this.showAfter) return false;
    return null;
  }
}

// Call onEnd when scrolling settles (native scrollend where it exists, otherwise a short debounce).
export function onScrollEnd(target, onEnd, idleMs = 120) {
  if ('onscrollend' in window) { target.addEventListener('scrollend', onEnd); return () => target.removeEventListener('scrollend', onEnd); }
  let timer = 0;
  const onScroll = () => { clearTimeout(timer); timer = setTimeout(onEnd, idleMs); };
  target.addEventListener('scroll', onScroll, { passive: true });
  return () => { clearTimeout(timer); target.removeEventListener('scroll', onScroll); };
}

// A best-effort haptic tick (Android only on the web), never the only sign that something happened.
export function haptic(kind = 'selection') {
  const p = { selection: 8, impact: 14, success: [10, 40, 16] }[kind];
  try { navigator.vibrate?.(p); } catch { /* needs a user gesture on some browsers */ }
}
