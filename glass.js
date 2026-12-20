// Liquid Glass lens.
//
// Lens: Apple's Liquid Glass bends what is behind a control near its rounded edge, like light through the rim of a lens,
// with a faint split of colour. Browsers built on Chromium (Chrome, Edge, Samsung Internet, most Android browsers) can
// run an SVG filter on the backdrop of an element, so there the bottom bar and the + button get a real refraction: a
// displacement map drawn for their exact shape pushes the backdrop inward within a band along the edge, a little more
// for blue than for red. Safari and Firefox cannot, so there they keep the blur and the bright rim from app.css.
// With "reduce transparency" on, nothing is added. The app turns the lens on and off with its Glass setting.

const NS = 'http://www.w3.org/2000/svg';
let defs = null, seq = 0;

export function lensSupported() {
  const chromium = !!navigator.userAgentData?.brands?.some((b) => /Chromium/.test(b.brand));
  const reduced = matchMedia('(prefers-reduced-transparency: reduce)').matches;
  return chromium && !reduced && CSS.supports('backdrop-filter', 'url(#a)');
}

// The map: red and green say how far to shift each pixel sideways and up or down (128 is no shift). Inside a band of
// `bezel` pixels along the edge, the shift grows towards the edge and points inward, so the edge shows a slightly
// squeezed, magnified view of what lies under the middle, the way a curved glass rim does.
function lensMap(w, h, radius, bezel) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  const r = Math.min(radius, w / 2, h / 2), hw = w / 2, hh = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw, py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      let nx, ny, dist;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; dist = l - r; nx = qx / l; ny = qy / l; }
      else if (qx > qy) { dist = qx - r; nx = 1; ny = 0; }
      else { dist = qy - r; nx = 0; ny = 1; }
      nx *= Math.sign(px) || 1; ny *= Math.sign(py) || 1;
      const t = Math.min(1, Math.max(0, -dist / bezel)), m = (1 - t) * (1 - t) * (dist > 0 ? 0 : 1);
      const i = (y * w + x) * 4;
      d[i] = 128 - nx * m * 127; d[i + 1] = 128 - ny * m * 127; d[i + 2] = 128; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

function el(name, attrs, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
}

// Gives `target` a lens. The blur and colour boost of the glass stay; the lens runs first so the bent edge is then softened.
export function addLens(target, { bezel = 16, scale = 42, spread = 0.1, blur = 'blur(10px) saturate(1.9) brightness(1.05)', when = () => true } = {}) {
  if (!target || !lensSupported()) return () => {};
  if (!defs) {
    const svg = el('svg', { width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false', style: 'position:absolute;width:0;height:0;overflow:hidden' });
    defs = el('defs', {}, svg);
    document.body.appendChild(svg);
  }
  const id = `lens-${++seq}`;
  let filter = null, last = '';
  const build = () => {
    // `when` can switch the lens off (the bar becomes a flat sidebar on wide screens); the stylesheet's glass takes over
    if (!when()) { target.style.backdropFilter = ''; last = ''; return; }
    const w = Math.round(target.offsetWidth), h = Math.round(target.offsetHeight);
    if (!w || !h) return;
    const radius = parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0;
    const key = `${w}x${h}x${radius}`;
    if (key === last) return;
    last = key;
    filter?.remove();
    filter = el('filter', { id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, defs);
    el('feImage', { href: lensMap(w, h, radius, Math.min(bezel, h / 2)), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }, filter);
    // three passes, one per colour, each bent a little more: the faint rainbow at the edge of a lens
    const pass = (k, s, matrix) => {
      el('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: s, xChannelSelector: 'R', yChannelSelector: 'G', result: `d${k}` }, filter);
      el('feColorMatrix', { in: `d${k}`, type: 'matrix', values: matrix, result: `c${k}` }, filter);
    };
    pass('r', scale, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0');
    pass('g', scale * (1 + spread / 2), '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0');
    pass('b', scale * (1 + spread), '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0');
    el('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }, filter);
    el('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' }, filter);
    target.style.backdropFilter = `url(#${id}) ${blur}`;
  };
  build();
  new ResizeObserver(build).observe(target);
  return build; // call again after `when` changes
}
