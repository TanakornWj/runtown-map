(() => {
  const $ = id => document.getElementById(id);
  const ZONES = { 'ในเมือง': '--city', 'นอกเมือง': '--outer', 'เมืองบน': '--upper' };
  const KINDS = { area: 'พื้นที่', road: 'ถนน', junction: 'แยก', bridge: 'สะพาน-อุโมงค์', place: 'สถานที่' };
  const LAYERS = { area: 'เขตสี', road: 'ถนน', junction: 'แยก', bridge: 'สะพาน-อุโมงค์', place: 'สถานที่', rail: 'รถไฟ', danger: 'จุดเสี่ยง' };
  const RAIL = { tunnel: ['#14e01e', 'อุโมงค์ใต้ดิน'], bridge: ['#ff2a2a', 'สะพานรถไฟ'], side: ['#ff8a1f', 'อุโมงค์ข้างทางรถไฟ'], stairs: ['#f03cf0', 'บันไดสถานีรถไฟใต้ดิน'], surface: ['#19e6f0', 'ทางรถไฟบนดินที่ใช้ได้'], unused: ['#ffee1f', 'ทางรถไฟบนดินที่ไม่ใช้'] };
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = matchMedia('(max-width: 760px)');

  for (const p of PLACES) p.zone = Core.zoneOf(p.x, p.y, SHAPES.zones);
  const ORDER = { area: 0, junction: 1, place: 2, bridge: 3, road: 4 }, ranked = [...PLACES].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  const state = { mode: 'map', zone: null, on: new Set(['area', 'road', 'junction', 'bridge', 'place']), quiz: null };
  const view = MapView($('map'), { places: PLACES, shapes: SHAPES, zoneColor: Object.fromEntries(Object.entries(ZONES).map(([z, v]) => [z, css(v)])), railColor: Object.fromEntries(Object.entries(RAIL).map(([k, [c]]) => [k, c])), calm });
  const { map, at, px } = view;

  // ---- motion: the timings of runtown.in.th (see .reanimate/runtown/spec.md); only transform and opacity move
  const OUT = 'cubic-bezier(.25,1,.5,1)';
  const move = (e, frames, o) => calm ? null : e.animate(frames, { easing: OUT, fill: 'backwards', ...o });
  const rise = (els, delay = 0, y = 18, gap = 60, ms = 450) => [...els].forEach((e, i) => move(e, { opacity: [0, 1], transform: [`translateY(${y}px)`, 'none'] }, { duration: ms, delay: delay + i * gap }));
  const settle = change => {                            // the panel grows and shrinks smoothly when its content changes
    const was = $('panel').offsetHeight; change(); const grew = $('panel').offsetHeight - was;
    if (!grew || !was) return;
    if (narrow.matches) { move($('panel'), { transform: [`translateY(${grew}px)`, 'none'] }, { duration: 420 }); return; }
    move($('layers'), { transform: [`translateY(${-grew}px)`, 'none'] }, { duration: 420 });
    if (grew > 0) move($('panel'), { clipPath: [`inset(-4px -40px ${grew}px -40px)`, 'inset(-4px -40px -60px -40px)'] }, { duration: 420 });
  };
  const shake = () => move($('panel'), { transform: ['none', 'translateX(-5px)', 'none', 'translateX(-5px)', 'none', 'translateX(-5px)', 'none'] }, { duration: 300, easing: 'linear' });
  const burst = on => {
    if (calm) return;
    const r = () => Math.random(), bits = Array.from({ length: 14 }, () => el('i', { className: 'bit' })); on.append(...bits);
    for (const b of bits) { const a = r() * 6.3, d = 34 + r() * 60; b.animate({ transform: ['translate(0,0) scale(.35)', `translate(${Math.cos(a) * d}px,${Math.sin(a) * d * .7}px) scale(${.7 + r() * .8})`], opacity: [1, 0] }, { duration: 350 + r() * 300, easing: 'cubic-bezier(.33,1,.68,1)', fill: 'forwards' }).onfinish = () => b.remove(); }
  };
  const countUp = (e, to, write) => { if (calm) { e.textContent = write(to); return; } const t0 = performance.now(), step = t => { const k = Math.min(1, Math.max(0, t - t0) / 900); e.textContent = write(Math.round(to * (1 - (1 - k) ** 4))); if (k < 1 && e.isConnected) requestAnimationFrame(step); }; step(t0); };
  const slide = box => { const b = box.querySelector('[aria-pressed=true]'), t = box.querySelector('.thumb'); if (!b || !b.offsetWidth) return; for (const [k, v] of [['--x', b.offsetLeft], ['--y', b.offsetTop], ['--w', b.offsetWidth], ['--h', b.offsetHeight]]) t.style.setProperty(k, v + 'px'); t.style.setProperty('--z', b.style.getPropertyValue('--z') || 'var(--text)'); };
  const press = (box, on) => { for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', b === on); if (box.querySelector('.thumb')) slide(box); };
  document.addEventListener('pointerdown', e => { const b = e.target.closest('.go, .answer'); if (b && !b.disabled) move(b, { transform: ['none', 'scale(1.12,1.35)'], opacity: [.55, 0] }, { duration: 800, easing: 'ease-out', fill: 'none', pseudoElement: '::after' }); });

  // ---- what the map shows
  const pool = () => {
    if (state.mode === 'quiz') return state.quiz?.type === 'place' && state.quiz.stage !== 'end' ? state.quiz.pool : [];
    return ranked.filter(p => state.on.has(p.kind) && (!state.zone || p.zone === state.zone));
  };
  const sync = () => { const quiz = state.mode === 'quiz', list = pool(); view.set({ names: quiz ? [] : list, dots: list, layers: quiz ? new Set() : state.on, zone: state.zone, quiz }); };
  let aim = null;                                        // the last place the page itself sent the camera to; null once the user moves the map
  const go = (p, zoom) => {                              // keep the target clear of the info panel
    aim = () => go(p, zoom);
    const size = map.getSize(), box = $('panel'), shift = narrow.matches ? [0, box.offsetHeight / 2 - 20] : [size.x > 700 ? box.offsetWidth / 2 : 0, 0];
    view.glide(map.unproject(map.project(at(p.x, p.y), zoom).add(shift), zoom), zoom);
  };
  const frameAll = () => {
    const b = state.zone ? L.latLngBounds(SHAPES.zones[state.zone].flat().map(([x, y]) => at(x, y))) : L.latLngBounds(at(1450, 450), at(6800, 8000)), { x, y } = map.getSize(), wide = !narrow.matches && x > 700;
    return view.view(b, { paddingTopLeft: [wide ? 60 : 6, narrow.matches ? 72 : 14], paddingBottomRight: narrow.matches ? [6, Math.min($('panel').offsetHeight + 8, y - 192)] : [wide ? 390 : 10, 14] });
  };
  const home = () => { aim = home; const { center, zoom } = frameAll(); view.glide(center, zoom); };

  for (const type of ['pointerdown', 'wheel', 'keydown']) $('map').addEventListener(type, () => { aim = null; }, { capture: true, passive: true });
  let shown = '';
  new ResizeObserver(([{ contentRect: r }]) => { const now = `${r.width} ${r.height}`; if (shown && shown !== now) aim?.(); shown = now; }).observe($('map'));   // in-app browsers and keyboards change the screen after the page opens

  // ---- info card
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
  const tint = (e, zone) => { if (zone) e.style.setProperty('--z', `var(${ZONES[zone]})`); return e; };
  const button = (className, textContent, onclick) => el('button', { type: 'button', className, textContent, onclick });
  const stamp = zone => tint(el('p', { className: zone ? 'stamp' : 'stamp none', textContent: zone ?? 'นอกโซน' }), zone);
  const item = (p, text, onclick) => el('li', {}, el('button', { type: 'button', onclick }, tint(el('i', { className: 'dot' }), p.zone), text));
  const near = (x, y, skip) => [el('h3', { textContent: 'ใกล้กับ' }), el('ul', { className: 'near' }, ...Core.nearest(x, y, PLACES, 3, skip).map(p => item(p, p.name, () => pick(p, true))))];
  let wait = 680;                                        // the first card comes in after the panel, as on runtown.in.th
  const show = (...kids) => { settle(() => $('card').replaceChildren(...kids.filter(Boolean))); $('scroll').scrollTop = 0; rise($('card').children, wait); wait = 0; };
  const pick = (p, travel) => {
    closeHits();
    show(el('h2', { textContent: p.name }), stamp(p.zone),
      el('p', { textContent: KINDS[p.kind] + (p.alias ? ` หรือเรียกว่า ${p.alias}` : '') }),
      p.unsure && el('p', { className: 'note', textContent: 'รอตรวจ: ชื่อหรือตำแหน่งนี้ยังไม่ยืนยัน' }), ...near(p.x, p.y, p));
    if (travel && state.zone && state.zone !== p.zone) setZone(null, false);
    view.pin([[p]]); if (travel) go(p, Math.max(map.getZoom(), 4));
  };
  const spot = (x, y) => {
    const zone = Core.zoneOf(x, y, SHAPES.zones); view.pin([]);
    if (zone) show(el('h2', { textContent: 'จุดนี้อยู่' }), stamp(zone), ...near(x, y));
    else show(el('h2', { textContent: 'จุดนี้อยู่' }), stamp(null), el('p', { textContent: 'เป็นทะเลหรือนอกแผนที่ กดบนบกเพื่อดูโซน' }));
  };
  const hello = () => show(el('h2', { textContent: 'กดจุดไหนก็ได้บนแผนที่' }), el('p', { textContent: 'แล้วจะบอกว่าอยู่ในเมือง นอกเมือง หรือเมืองบน ซูมเข้าเพื่อดูชื่อเพิ่ม' }));

  // ---- practice
  const quizMenu = (type = 'zone', zone = null) => {
    state.quiz = null; view.pin([]);
    const choice = (key, title, text) => { const b = el('button', { type: 'button', className: 'choice', onclick: () => { if (type === key) return; type = key; settle(update); home(); } }, el('strong', { textContent: title }), el('span', { textContent: text })); b.dataset.key = key; return b; };
    const kinds = el('div', { className: 'choices', role: 'group', ariaLabel: 'แบบฝึก' }, choice('zone', 'อยู่โซนไหน', 'ให้ชื่อมา เลือกว่าอยู่โซนไหน สุ่มจากทุกโซน'), choice('place', 'อยู่ตรงไหน', 'ให้ชื่อมา กดจุดบนแผนที่ที่คิดว่าใช่ ชื่อทั้งหมดจะถูกซ่อน'));
    const only = el('div', { className: 'pick', role: 'group', ariaLabel: 'โซนที่จะฝึก' }, ...[null, ...Object.keys(ZONES)].map(z => { const b = tint(button('', z ?? 'ทั้งหมด', () => { zone = z; update(); home(); }), z); b.dataset.zone = z ?? ''; return b; }));
    const update = () => {
      press(kinds, kinds.querySelector(`[data-key=${type}]`)); press(only, [...only.children].find(b => b.dataset.zone === (zone ?? '')));
      const place = type === 'place', opened = place && only.hidden; only.hidden = !place; if (opened) rise(only.children, 0, 10, 40, 350);
      state.zone = place ? zone : null; sync();
    };
    only.hidden = true;
    show(el('h2', { className: 'big', textContent: 'ฝึกจำ' }), el('p', { textContent: 'รอบละ 10 ข้อ รู้ผลทันที' }), kinds, only, button('go', 'เริ่มฝึก', () => begin(type, zone))); update();
    if (!calm) [...kinds.children].forEach((c, i) => c.animate({ opacity: [0, 1], transform: ['scale(.97)', 'none'] }, { duration: 800, delay: i * 130, easing: OUT, fill: 'backwards' }));
  };
  const begin = (type, zone) => {
    const every = Core.makeRound(PLACES, { mode: type, zone, size: Infinity });
    const known = new Set(every.map(p => Core.norm(p.name)));
    state.quiz = { type, zone, list: every.slice(0, 10), pool: PLACES.filter(p => known.has(Core.norm(p.name)) && (!zone || p.zone === zone)), i: 0, marks: [], stage: 'ask', given: null };
    ask();
  };
  const track = q => el('div', { className: 'track', ariaHidden: 'true' }, ...q.list.map((_, i) => el('i', { className: i < q.marks.length ? (q.marks[i] ? 'yes' : 'no') : i === q.i ? 'now' : '' })));
  const ask = () => {
    const q = state.quiz, p = q.list[q.i]; q.stage = 'ask'; q.given = null; view.pin([]);
    const head = [track(q), el('p', { className: 'note', textContent: `ข้อ ${q.i + 1} จาก ${q.list.length}` })];
    if (q.type === 'zone') show(...head, el('h2', { textContent: `${p.name} อยู่โซนไหน` }), el('div', { className: 'answers' }, ...Object.keys(ZONES).map((z, i) => tint(el('button', { type: 'button', className: 'answer', onclick: () => tell(z) }, el('kbd', { textContent: i + 1, ariaHidden: 'true' }), z), z))));
    else show(...head, el('h2', { textContent: `${p.name} อยู่ตรงไหน` }), el('p', { textContent: 'ซูมเข้าไป แล้วกดจุดที่คิดว่าใช่' }), button('go quiet', 'ไม่รู้ ดูเฉลย', () => tell(null)));
    sync(); home();
  };
  const tell = given => {
    const q = state.quiz, p = q?.list[q.i];
    if (q?.stage !== 'ask') return;                       // a double tap must not answer the next question
    const ok = given != null && Core.isRight(p, given, q.type); q.stage = 'told'; q.given = given; q.marks.push(ok);
    const last = q.i === q.list.length - 1, wrong = given == null ? 'เฉลยคือจุดนี้' : q.type === 'zone' ? 'ยังไม่ใช่' : `ยังไม่ใช่ ที่กดคือ ${given.name}`;
    const verdict = el('p', { className: `verdict ${ok ? 'yes' : 'no'}`, textContent: ok ? 'ถูกต้อง' : wrong });
    show(track(q), verdict, el('h2', { textContent: p.name }), stamp(p.zone), button('go', last ? 'ดูคะแนน' : 'ข้อต่อไป', last ? finish : () => { q.i++; ask(); }));
    if (ok) burst(verdict); else if (given != null) shake();
    view.pin([...(given?.name && !ok ? [[given, 'wrong']] : []), ...PLACES.filter(o => Core.norm(o.name) === Core.norm(p.name)).map(o => [o])]);
    go(p, 3.5); $('card').querySelector('.go').focus({ preventScroll: true });
  };
  const finish = () => {
    const q = state.quiz, missed = q.list.filter((_, i) => !q.marks[i]), right = q.list.length - missed.length, score = el('p', { className: 'score' }); q.stage = 'end'; view.pin([]);
    show(track(q), score, el(missed.length ? 'h3' : 'p', { textContent: missed.length ? 'ข้อที่ควรดูอีกครั้ง' : 'ถูกครบทุกข้อ' }),
      missed.length ? el('ul', { className: 'near' }, ...missed.map(p => item(p, `${p.name} (${p.zone})`, () => { setMode('map', false); pick(p, true); }))) : null,
      button('go', 'ฝึกอีกรอบ', () => begin(q.type, q.zone)), button('go quiet', 'เปลี่ยนแบบฝึก', () => quizMenu(q.type, q.zone)));
    countUp(score, right, n => `${n}/${q.list.length}`); if (!missed.length) burst(score);
    sync(); home();
  };

  // ---- one handler for taps and for Enter on the focused map
  const tap = pt => {
    const found = view.hits(pt);
    if (state.mode === 'map') { if (found.length) pick(found[0].p); else spot(...px(map.containerPointToLatLng(pt))); return; }
    if (state.quiz?.stage !== 'ask' || state.quiz.type !== 'place' || !found.length) return;
    if (found.length > 1 && found[1].d - found[0].d < 8 && map.getZoom() < view.MAX - .05) view.zoomAt(map.getZoom() + 1.5, pt);   // too close together to be sure which one was meant
    else tell(found[0].p);
  };
  map.on('click', e => tap(e.containerPoint));
  $('map').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === $('map')) tap(map.getSize().divideBy(2)); });
  document.addEventListener('keydown', e => { if (/^[1-3]$/.test(e.key) && !e.target.closest('input') && !e.ctrlKey && !e.altKey && !e.metaKey) $('card').querySelectorAll('.answer')[e.key - 1]?.click(); });

  for (const type of ['keydown', 'pointerdown']) document.addEventListener(type, () => $('map').classList.toggle('keys', type === 'keydown'), true);   // the centre mark is for keyboard use only

  // ---- controls
  const setZone = (z, travel = true) => {
    state.zone = z; press($('zones'), [...$('zones').querySelectorAll('button')].find(b => (b.dataset.zone || null) === z)); sync(); if ($('q').value) search();
    if (travel) { closeHits(); view.pin([]); if (z) show(stamp(z), el('p', { textContent: `มี ${PLACES.filter(p => p.zone === z).length} ชื่อในโซนนี้ กดที่จุดเพื่อดูชื่อ` })); else hello(); home(); }
  };
  const setMode = (m, travel = true) => {
    const quiz = m === 'quiz'; state.mode = m; state.quiz = null; view.pin([]); closeHits();
    press(document.querySelector('.modes'), document.querySelector(`[data-mode=${m}]`));
    settle(() => { $('zones').hidden = $('layers').hidden = quiz; document.querySelector('.find').inert = quiz; });
    if (quiz) quizMenu(); else { if (travel) hello(); setZone(null, false); }
    if (travel) home();
  };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { if (state.mode !== b.dataset.mode || state.quiz) setMode(b.dataset.mode); };
  for (const z of [null, ...Object.keys(ZONES)]) { const b = tint(el('button', { type: 'button', onclick: () => setZone(z) }, z && el('i', { className: 'dot' }), z ?? 'ทั้งหมด'), z); b.dataset.zone = z ?? ''; $('zones').append(b); }
  const keys = () => { $('railkey').hidden = !state.on.has('rail'); $('dangerkey').hidden = !state.on.has('danger'); };
  for (const k in LAYERS) $('toggles').append(el('label', {}, el('input', { type: 'checkbox', checked: state.on.has(k), onchange: e => { state.on[e.target.checked ? 'add' : 'delete'](k); settle(keys); const box = { rail: 'railkey', danger: 'dangerkey' }[k]; if (box && e.target.checked) rise([$(box)], 0, 10); sync(); } }), LAYERS[k]));
  $('railkey').append(el('div', {}, el('i', { className: 'ring' }), 'ทางเข้าอุโมงค์'), ...Object.values(RAIL).map(([c, t]) => { const i = el('i'); i.style.setProperty('--c', c); return el('div', {}, i, t); }));

  // ---- search
  const closeHits = () => { $('hits').hidden = true; };
  const search = () => {
    const q = $('q').value, hits = Core.search(q, PLACES, state.zone), opening = $('hits').hidden; $('hits').hidden = !Core.norm(q);
    $('hits').replaceChildren(...hits.map(p => el('li', {}, el('button', { type: 'button', onclick: () => pick(p, true) }, tint(el('i', { className: 'dot' }), p.zone), el('span', { textContent: p.alias && !Core.norm(p.name).includes(Core.norm(q)) ? `${p.name} (${p.alias})` : p.name }), el('small', { textContent: p.zone })))));
    if (!hits.length) $('hits').append(el('li', {}, el('p', { textContent: state.zone ? `ไม่พบชื่อนี้ใน${state.zone} ลองกด "ทั้งหมด"` : 'ไม่พบชื่อนี้ ลองพิมพ์แค่บางส่วนของชื่อ' })));
    if (opening && !$('hits').hidden) { move($('hits'), { opacity: [0, 1], transform: ['translateY(-8px) scale(.98)', 'none'] }, { duration: 220 }); rise([...$('hits').children].slice(0, 8), 0, 8, 22, 260); }
  };
  $('q').addEventListener('input', search); $('q').addEventListener('focus', search);
  document.querySelector('.find').addEventListener('keydown', e => {
    const items = [...$('hits').querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { $('q').focus(); closeHits(); }
    else if (e.key === 'Enter' && i < 0 && items[0]) items[0].click();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = i + (e.key === 'ArrowDown' ? 1 : -1); (items[n] ?? (n < 0 ? $('q') : items[i]))?.focus(); }
  });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.find')) closeHits(); });

  // ---- opening: the camera settles while the panel, the zone buttons and the card come in
  $('layers').open = !narrow.matches; hello(); keys();
  const { center, zoom } = frameAll(); view.begin({ center, zoom: calm ? zoom : zoom - .35 });
  setZone(null, false); press(document.querySelector('.modes'), document.querySelector('[data-mode=map]'));
  move($('panel'), { opacity: [0, 1] }, { duration: 750 }); rise($('zones').querySelectorAll('button'), 350, 14, 80, 400); aim = home; view.glide(center, zoom, 1500);
  const thumbs = () => { slide($('zones')); slide(document.querySelector('.modes')); };
  addEventListener('resize', thumbs); document.fonts.ready.then(thumbs);
})();
