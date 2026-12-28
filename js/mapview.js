// The map. Leaflet moves the tiles; one canvas on top draws zones, roads, rail, dots and names on every camera frame.
// Uses Leaflet's private _move/_moveStart/_moveEnd/_stop: Leaflet is vendored at 1.9.4, check these when upgrading it.
const MapView = (el, { places, shapes, zoneColor, railColor, calm }) => {
  const MIN = -1, MAX = 6;
  const at = (x, y) => L.latLng(-y / 16, x / 16), px = ll => [ll.lng * 16, -ll.lat * 16];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), out4 = t => 1 - (1 - t) ** 4;

  const map = L.map(el, { crs: L.CRS.Simple, minZoom: MIN, maxZoom: MAX, zoomSnap: 0, zoomControl: false, attributionControl: false, zoomAnimation: false, fadeAnimation: false, scrollWheelZoom: false, doubleClickZoom: false, bounceAtZoomLimits: false, trackResize: false, keyboardPanDelta: 140 });
  L.control.zoom({ position: 'bottomleft', zoomInTitle: 'ซูมเข้า', zoomOutTitle: 'ซูมออก' }).addTo(map);
  const tiles = o => L.tileLayer('tiles/{z}/{x}/{y}.webp', { tileSize: 512, minZoom: MIN, maxZoom: MAX, noWrap: true, bounds: [[-512, 0], [0, 512]], ...o }).addTo(map);
  tiles({ minNativeZoom: 0, maxNativeZoom: 0 });                         // one small picture that is always there, so a fast move never shows a hole
  tiles({ minNativeZoom: 0, maxNativeZoom: 4, keepBuffer: 3 });

  // ---- camera: wheel, buttons, double tap and "go there" share one frame loop
  let job = null, raf = 0, last = 0, goal = null;
  const halt = () => { if (!job) return; cancelAnimationFrame(raf); job = goal = null; map._moveEnd(true); };
  const tick = now => {
    const dt = clamp(now - last, 0, 50); last = now;
    if (job(dt)) { job = goal = null; map._move(map.getCenter(), map.getZoom()); map._moveEnd(true); } else raf = requestAnimationFrame(tick);
  };
  const run = next => { if (!job) { map._stop(); map._moveStart(true, false); last = performance.now(); raf = requestAnimationFrame(tick); } job = next; };
  const inside = ll => L.latLng(clamp(ll.lat, -500, -25), clamp(ll.lng, 90, 425));      // the middle of the screen stays over land
  const zoomAt = (z, pt = map.getSize().divideBy(2)) => {
    z = clamp(z, MIN, MAX);
    const half = map.getSize().divideBy(2), hold = map.containerPointToLatLng(pt), centre = zoom => inside(map.unproject(map.project(hold, zoom).subtract(pt).add(half), zoom));
    if (calm) { map.setView(centre(z), z, { animate: false }); return; }
    run(dt => {
      const now = map.getZoom(), next = Math.abs(z - now) < .003 ? z : now + (z - now) * (1 - Math.exp(-dt / 85));
      map._move(centre(next), next, { flyTo: true });
      return next === z;
    });
    goal = z;
  };
  const glide = (to, z, ms = 900) => {                                   // van Wijk's zoom-and-pan path, eased like the rest of the page
    z = clamp(z, MIN, MAX); to = inside(to); halt();
    if (calm) { map.setView(to, z, { animate: false }); return; }
    const z0 = map.getZoom(), a = map.project(map.getCenter(), z0), b = map.project(to, z0), d = a.distanceTo(b), { x, y } = map.getSize(), w0 = Math.max(x, y), w1 = w0 * 2 ** (z0 - z);
    const r = (w, s) => { const q = (w1 * w1 - w0 * w0 + s * 4 * d * d) / (4 * w * d); return Math.log(Math.sqrt(q * q + 1) - q); };
    const near = d < 1, r0 = near ? 0 : r(w0, 1), S = near ? 0 : (r(w1, -1) - r0) / Math.SQRT2;
    let t = 0;
    run(dt => {
      t = Math.min(1, t + dt / ms); const e = out4(t), s = r0 + Math.SQRT2 * S * e;
      const w = near ? w0 * (w1 / w0) ** e : w0 * Math.cosh(r0) / Math.cosh(s), u = near ? e : w0 * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0)) / 2 / d;
      if (t === 1) map._move(to, z, { flyTo: true }); else map._move(map.unproject(a.add(b.subtract(a).multiplyBy(u)), z0), z0 + Math.log2(w0 / w), { flyTo: true });
      return t === 1;
    });
  };
  map.setZoom = z => (zoomAt((goal ?? map.getZoom()) + z - map.getZoom()), map);        // zoom buttons and +/- keys
  el.addEventListener('pointerdown', halt, true);
  el.addEventListener('wheel', e => {
    e.preventDefault();
    const step = -e.deltaY * (e.deltaMode ? 20 : 1) / (e.ctrlKey ? 60 : 180);
    zoomAt((goal ?? map.getZoom()) + clamp(step, -1.2, 1.2), map.mouseEventToContainerPoint(e));
  }, { passive: false });
  map.on('dblclick', e => zoomAt(map.getZoom() + 1.2, e.containerPoint));
  map.on('dragend moveend', () => { if (job || map.dragging.moving()) return; const c = map.getCenter(), ok = inside(c); if (c.distanceTo(ok) > .5) setTimeout(() => job || glide(ok, map.getZoom(), 500)); });

  // ---- ink: shapes become ready-made paths in picture pixels, so a camera frame only sets a transform
  const cv = L.DomUtil.create('canvas', 'ink', el), g = cv.getContext('2d'), pins = L.DomUtil.create('div', 'pins', el);
  const shape = (layer, rings, color, fill, line = 0) => {
    const p = new Path2D(), b = [1e9, 1e9, -1e9, -1e9];
    for (const r of rings) { r.forEach(([x, y], i) => { p[i ? 'lineTo' : 'moveTo'](x, y); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }); p.closePath(); }
    return { layer, p, b, color, fill, line };
  };
  const STRIP = { road: '#45f2b4', junction: '#ff5a4d', bridge: '#ffb13d' };
  const cross = ({ x, y, size }) => { const h = size / 2; return [[[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]], [[x - h, y - h], [x + h, y + h]], [[x + h, y - h], [x - h, y + h]]]; };
  const ink = [
    ...shapes.areas.map(a => shape('area', [a.pts], a.color, .26, 1.5)), ...shapes.strips.map(s => shape(s.kind, [s.pts], STRIP[s.kind], .55)),
    ...shapes.rail.map(r => shape('rail', r.pts, railColor[r.type], .6, 2)), ...shapes.danger.map(d => shape('danger', cross(d), '#ff3b30', .22, 3)),
  ];
  const world = [[-4e4, -4e4], [5e4, -4e4], [5e4, 5e4], [-4e4, 5e4]];
  const zones = Object.keys(shapes.zones).map(n => ({ n, edge: shape(0, shapes.zones[n], zoneColor[n]).p, veil: shape(0, [world, ...shapes.zones[n]]).p }));
  const grid = new Path2D(); for (let i = -16; i <= 32; i++) { grid.moveTo(i * 512, -8192); grid.lineTo(i * 512, 16384); grid.moveTo(-8192, i * 512); grid.lineTo(16384, i * 512); }

  // ---- names: drawn once into a sheet, then stamped
  const SPOT = { 'ในเมือง': [4300, 6880], 'นอกเมือง': [3700, 4000], 'เมืองบน': [3900, 1900] };
  const titles = zones.map(({ n }) => ({ name: n, kind: 'zone', zone: n, x: SPOT[n][0], y: SPOT[n][1] })), all = [...titles, ...places];
  for (const p of all) { p.a = 0; p.on = false; }
  const FONT = { zone: '800 30px Kanit', area: '600 15px Kanit' }, INK = { road: '#a5ffd8', junction: '#ffb8ae', bridge: '#ffd896' };
  const FROM = { zone: MIN, area: 1.5, place: 2.5, junction: 3, bridge: 3, road: 3.5 };
  // lands: a crown in the land's colour instead of a dot, at every zoom; the name goes under it
  const crown = new Path2D(CROWN), crownSize = z => clamp(17 + z * 6, 15, 42), drop = (p, z) => p.land ? crownSize(z) * .33 + 11 : 0;
  let sheet = null, dpr = 1;
  const stampNames = () => {
    dpr = Math.min(2, devicePixelRatio || 1); const W = 4096, c = document.createElement('canvas'), q = c.getContext('2d'); let x = 0, y = 0, row = 0;
    for (const p of all) {
      q.font = FONT[p.kind] ?? '500 13px Anuphan'; p.w = Math.ceil(q.measureText(p.name).width) + 10; p.h = p.kind === 'zone' ? 56 : 30;
      if (x + p.w * dpr > W || p.h * dpr !== row) { y += row; x = 0; row = p.h * dpr; }
      p.sx = x; p.sy = y; x += Math.ceil(p.w * dpr);
    }
    c.width = W; c.height = y + row; q.lineJoin = 'round';
    // drawn from the left edge at x = 0: iPhones ignored textAlign center here
    for (const p of all) {
      q.setTransform(dpr, 0, 0, dpr, p.sx + 5 * dpr, p.sy); q.font = FONT[p.kind] ?? '500 13px Anuphan';
      const by = p.kind === 'zone' ? 39 : 20; q.strokeStyle = 'rgba(3,8,7,.88)'; q.lineWidth = p.kind === 'zone' ? 7 : 3.5; q.strokeText(p.name, 0, by);
      q.fillStyle = p.kind === 'zone' ? zoneColor[p.name] : INK[p.kind] ?? '#fff'; q.fillText(p.name, 0, by);
    }
    sheet = c;
  };

  // ---- what is showing: every change fades instead of jumping
  const scene = { names: [], dots: [], layers: new Set(), zone: null, quiz: false, hover: null }, level = {}, want = {};
  let pinned = [], tie = false, glow = null, loop = 0, before = 0, drawn = false, placed = 0;
  const place = () => {
    placed = performance.now(); const z = map.getZoom(), k = 2 ** z / 16, o = map.latLngToContainerPoint([0, 0]), { x: W, y: H } = map.getSize(), items = [];
    const hide = new Set(pinned.map(q => q.p));
    for (const { p } of pinned) { const x = o.x + p.x * k, y = o.y + p.y * k, w = (p.w ?? 80) * .62 + 14; items.push({ on: true, box: [x - w, y - 52, x + w, y + 13] }); }   // names keep clear of a pin
    if (z > 1.8 && !scene.quiz) for (const p of scene.dots) if (p.land) { const x = o.x + p.x * k, y = o.y + p.y * k, r = crownSize(z) / 2; items.push({ on: true, box: [x - r, y - r * .66, x + r, y + r * .66] }); }
    for (const p of [...(z < 1.8 && !scene.quiz ? titles.filter(t => !scene.zone || t.zone === scene.zone) : []), ...scene.names]) {
      if (z < (p.land ? 1.8 : FROM[p.kind]) || hide.has(p) || !p.w) continue;
      const x = o.x + p.x * k, y = o.y + p.y * k + drop(p, z), w = p.w / 2, h = p.kind === 'zone' ? 18 : 10;
      if (x > -80 && x < W + 80 && y > -30 && y < H + 30) items.push({ p, on: p.on, box: [x - w, y - h, x + w, y + h] });
    }
    const keep = new Set((z > MAX - .05 ? items : Core.declutter(items)).map(i => i.p));
    for (const p of all) p.on = keep.has(p);
  };
  const advance = dt => {
    const k = calm ? 1 : 1 - Math.exp(-dt / 75); let busy = false;
    const ease = (o, key, to) => { const d = to - o[key]; if (!d) return; if (Math.abs(d) < .015) o[key] = to; else { o[key] += d * k; busy = true; } };
    for (const key in want) ease(level, key, want[key]);
    for (const p of all) ease(p, 'a', p.on ? 1 : 0);
    return busy;
  };
  const draw = () => {
    drawn = true;
    const z = map.getZoom(), k = 2 ** z / 16, o = map.latLngToContainerPoint([0, 0]), { x: W, y: H } = map.getSize();
    const X0 = -o.x / k, Y0 = -o.y / k, X1 = X0 + W / k, Y1 = Y0 + H / k, seen = b => b[0] < X1 && b[2] > X0 && b[1] < Y1 && b[3] > Y0;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(dpr * k, 0, 0, dpr * k, dpr * o.x, dpr * o.y);
    g.globalAlpha = .1; g.lineWidth = 1 / k; g.strokeStyle = '#84ffd0'; g.stroke(grid);
    for (const s of ink) {
      const a = level[s.layer]; if (!(a > .01) || !seen(s.b)) continue;
      g.globalAlpha = a * s.fill; g.fillStyle = s.color; g.fill(s.p, 'evenodd');
      if (s.line) { g.globalAlpha = a * .9; g.lineWidth = s.line / k; g.strokeStyle = s.color; g.stroke(s.p); }
    }
    if (level.rail > .01) { g.globalAlpha = level.rail; g.lineWidth = 3.5 / k; g.strokeStyle = '#fff'; for (const s of shapes.stations) if (s.type === 'entrance') { g.beginPath(); g.arc(s.p[0], s.p[1], 7 / k, 0, 7); g.stroke(); } }
    for (const s of zones) {
      const v = level[s.n]; if (v > .01) { g.globalAlpha = .7 * v; g.fillStyle = '#030807'; g.fill(s.veil, 'evenodd'); }
      const e = Math.max(v, level.edges); if (e > .01) { g.globalAlpha = e; g.lineWidth = (2 + 1.5 * v) / k; g.strokeStyle = zoneColor[s.n]; g.stroke(s.edge); }
    }
    if (glow) { g.globalAlpha = .3; g.fillStyle = g.strokeStyle = '#45f2b4'; g.fill(glow); g.globalAlpha = 1; g.lineWidth = 2.5 / k; g.stroke(glow); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const show = scene.quiz ? 1 : clamp((z - 1.8) * 4, 0, 1), rad = scene.quiz ? clamp(2.6 + (z - .5) * 1.7, 2.6, 8) : 2.6;
    if (show) {
      g.beginPath();
      for (const p of scene.dots) { if (!scene.quiz && (p.land || p.a > .5)) continue; const x = o.x + p.x * k, y = o.y + p.y * k; if (x > -9 && x < W + 9 && y > -9 && y < H + 9) { g.moveTo(x + rad, y); g.arc(x, y, rad, 0, 7); } }
      g.globalAlpha = show; g.lineWidth = scene.quiz ? 3 : 2; g.strokeStyle = 'rgba(3,8,7,.85)'; g.stroke(); g.fillStyle = '#f4fff9'; g.fill();
    }
    const h = scene.hover;
    if (tie) {                                           // from the guess to the real spot
      const [a, b] = pinned.slice(0, 2).map(({ p }) => [o.x + p.x * k, o.y + p.y * k]);
      g.globalAlpha = 1; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineWidth = 6; g.strokeStyle = 'rgba(3,8,7,.8)'; g.stroke(); g.setLineDash([9, 7]); g.lineWidth = 3; g.strokeStyle = '#f4fff9'; g.stroke(); g.setLineDash([]);
    }
    if (h && !h.land && !(h.a > .5)) { g.globalAlpha = 1; g.beginPath(); g.arc(o.x + h.x * k, o.y + h.y * k, rad + 3, 0, 7); g.lineWidth = 3; g.strokeStyle = '#030807'; g.stroke(); g.fillStyle = '#45f2b4'; g.fill(); }
    if (sheet) for (const p of all) {
      if (p.a < .02) continue;
      const s = (p === h ? 1.12 : .9 + .1 * p.a) * (p.kind === 'zone' ? clamp(.9 + z * .35, .7, 1) : 1), w = p.w * s, t = p.h * s, x = Math.round((o.x + p.x * k - w / 2) * dpr) / dpr, y = Math.round((o.y + p.y * k + drop(p, z) - t / 2) * dpr) / dpr;
      if (x > W || y > H || x + w < 0 || y + t < 0) continue;
      g.globalAlpha = p.a; g.drawImage(sheet, p.sx, p.sy, p.w * dpr, p.h * dpr, x, y, w, t);
    }
    if (!scene.quiz) for (const p of scene.dots) {
      if (!p.land) continue;
      const x = o.x + p.x * k, y = o.y + p.y * k, s = crownSize(z) * (p === h ? 1.18 : 1) / 1024; if (x < -30 || x > W + 30 || y < -30 || y > H + 30) continue;
      g.save(); g.translate(x, y); g.scale(s, s); g.translate(-512, -512); g.lineJoin = g.lineCap = 'round'; g.globalAlpha = 1;
      g.strokeStyle = '#07140c'; g.lineWidth = Math.max(60, 3 / s); g.stroke(crown); g.fillStyle = p.land; g.fill(crown); g.lineWidth = Math.max(26, .9 / s); g.stroke(crown); g.restore();
    }
    for (const { p, e } of pinned) e.style.transform = `translate(${o.x + p.x * k}px,${o.y + p.y * k}px)`;
  };
  const frame = now => { const busy = advance(clamp(now - before, 0, 50)); before = now; if (!drawn) draw(); drawn = false; loop = busy ? requestAnimationFrame(frame) : 0; if (!busy) draw(); };
  const wake = () => { if (!loop) { before = performance.now(); loop = requestAnimationFrame(frame); } };
  const fit = () => { const { x, y } = map.getSize(); cv.width = x * dpr; cv.height = y * dpr; cv.style.width = x + 'px'; cv.style.height = y + 'px'; draw(); };
  map.on('move', () => { if (performance.now() - placed > 110) { place(); wake(); } draw(); }).on('moveend', () => { place(); wake(); }).on('resize', fit);

  const set = next => {
    Object.assign(scene, next); scene.hover = null;
    for (const k of ['area', 'road', 'junction', 'bridge', 'rail', 'danger']) want[k] = +scene.layers.has(k);
    for (const { n } of zones) want[n] = +(scene.zone === n);
    want.edges = +!scene.zone; for (const k in want) level[k] ??= 0;
    place(); wake();
  };
  // pins: [place, css class]; line: join the first two pins; rings: light up this outline
  const pin = (list, line = false, rings = []) => {
    tie = line; glow = rings.length ? shape(0, rings).p : null;
    pinned = list.map(([p, cls = '']) => { const e = L.DomUtil.create('div', `pin ${cls} ${p.land && !scene.quiz ? 'land' : ''}`), b = L.DomUtil.create('b', '', e); L.DomUtil.create('i', '', e); b.textContent = p.name; e.style.setProperty('--z', zoneColor[p.zone]); return { p, e }; });
    pins.replaceChildren(...pinned.map(q => q.e)); place(); draw(); wake();
  };
  // what is under a finger or the mouse: a crown or a name first, then the closest dot
  const hits = pt => {
    const z = map.getZoom(), k = 2 ** z / 16, o = map.latLngToContainerPoint([0, 0]), far = p => Math.hypot(o.x + p.x * k - pt.x, o.y + p.y * k - pt.y);
    if (!scene.quiz) {
      const c = scene.dots.filter(p => p.land && far(p) < Math.max(18, crownSize(z) / 2)).sort((a, b) => far(a) - far(b))[0]; if (c) return [{ p: c, d: 0 }];
      const n = scene.names.find(p => p.on && Math.abs(o.x + p.x * k - pt.x) < p.w / 2 && Math.abs(o.y + p.y * k + drop(p, z) - pt.y) < 13); if (n) return [{ p: n, d: 0 }]; if (z < 1.8) return [];
    }
    return scene.dots.map(p => ({ p, d: far(p) })).filter(h => h.d < 22).sort((a, b) => a.d - b.d);
  };
  map.on('mousemove', e => { if (job || map.dragging.moving()) return; const p = hits(e.containerPoint)[0]?.p ?? null; if (p === scene.hover) return; scene.hover = p; el.style.cursor = p ? 'pointer' : ''; wake(); });
  map.on('mouseout', () => { if (scene.hover) { scene.hover = null; wake(); } });

  new ResizeObserver(() => map.invalidateSize({ animate: false })).observe(el);      // the map also changes size without a window resize, e.g. when a font arrives
  const view = (b, pad) => map._getBoundsCenterZoom(b, pad);
  const begin = ({ center, zoom }) => { map.setView(center, zoom, { animate: false }); fit(); };
  Promise.all(['800 30px Kanit', '600 15px Kanit', '500 13px Anuphan'].map(f => document.fonts.load(f, 'กA'))).catch(() => {}).then(() => { stampNames(); fit(); place(); wake(); });
  return { map, at, px, MAX, set, pin, hits, glide, zoomAt, view, begin };
};
