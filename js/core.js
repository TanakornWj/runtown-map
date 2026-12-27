// Pure logic: zones, search, nearest, practice rounds. Used by the page and by the Node tests.
const Core = (() => {
  const seen = new Map();                                // the same 700 names are compared on every key press
  const norm = s => { let k = seen.get(s); if (k === undefined) { k = s.toLowerCase().replace(/[\s./\-()]+/g, ''); if (seen.size < 5000) seen.set(s, k); } return k; };

  const inside = (x, y, ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };

  const zoneOf = (x, y, zones) => Object.keys(zones).find(z => zones[z].some(r => inside(x, y, r))) ?? null;

  const search = (q, places, zone) => {
    const k = norm(q);
    if (!k) return [];
    const rank = p => Math.min(...[p.name, p.alias].filter(Boolean).map(n => {
      const i = norm(n).indexOf(k);
      return i < 0 ? Infinity : i ? 1 : 0;
    }));
    return places.filter(p => !zone || p.zone === zone).map(p => [rank(p), p]).filter(([r]) => r < Infinity)
      .sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).slice(0, 20).map(([, p]) => p);
  };

  const nearest = (x, y, places, n, skip) => {
    const d = p => Math.hypot(p.x - x, p.y - y);
    return places.filter(p => p !== skip).sort((a, b) => d(a) - d(b)).slice(0, n);
  };

  const makeRound = (places, { mode, zone, size = 10, rand = Math.random }) => {
    const byName = new Map();
    for (const p of places) if (!p.unsure && p.zone && (mode === 'zone' || !zone || p.zone === zone)) byName.set(norm(p.name), p);
    const pool = [...byName.values()];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, size);
  };

  // answer: a zone name in the zone game, a place in the "where is it" game
  const isRight = (asked, answer, mode) => mode === 'zone' ? answer === asked.zone : norm(answer.name) === norm(asked.name);

  // items: {box: [x0, y0, x1, y1], on}, most important first. Names already showing win, so they do not flicker while the map moves.
  const declutter = items => {
    const taken = [];
    return [...items.filter(i => i.on), ...items.filter(i => !i.on)].filter(({ box: b }) => !taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]) && taken.push(b));
  };

  return { norm, zoneOf, search, nearest, makeRound, isRight, declutter };
})();
if (typeof module !== 'undefined') module.exports = Core;
