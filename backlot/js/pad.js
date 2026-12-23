/* The storyboard drawing pad. Everything on it (characters, shapes, pencil strokes) is an object that can be
   picked up again with the Select tool, including after the frame has been saved and reopened.
   A saved frame is {img, ed}: img is the flat picture every other view uses, ed is JSON holding the movable parts. */
(function (BL) {
  'use strict';
  const { html, ui } = BL;
  const { useState, useEffect, useRef } = BL.hooks;
  const { Icon, IconBtn, Pick, Tabs, toast } = ui;
  const INK = [['#23292b', 'Black'], ['#7d898c', 'Grey'], ['#c9d0d0', 'Light grey'], ['#d0453a', 'Red'], ['#e08a2e', 'Orange'], ['#2f86d6', 'Blue'], ['#3f9a5a', 'Green']];
  const FILLS = [null, '#fff', '#c9d0d0'];
  const KEEP = 400000; // most characters of movable parts stored with one frame
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = (v) => Math.round(v * 10) / 10;
  const isFig = (o) => o.t === 'fig', isInk = (o) => o.t === 'ink', isLine = (o) => o.t === 'line' || o.t === 'arrow';
  const canvas = (W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };

  /* Objects: {id, t, x, y, r, c} plus
       fig   b(ody) p(ose) s(cale) f(lip) k(solid); x,y is the middle of the feet
       ink   p[x,y,...] q[pressure] s f w a(lpha); x,y is the middle of the stroke
       rect, oval   w h lw k(fill); x,y is the centre        line, arrow   w h (signed) lw; never rotated
     cut: eraser strokes [{p, w}] in the object's own space, so they travel with it. */

  // ---------- reading saved parts ----------
  const num = (v, d, lo, hi) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : d);
  const nums = (a) => (Array.isArray(a) && a.length > 1 && a.every((v) => typeof v === 'number' && isFinite(v)) ? a.slice(0, a.length - (a.length % 2)) : null);
  function tidy(o) {
    if (!o || typeof o !== 'object') return null;
    const n = { id: BL.uid(6), t: o.t, x: num(o.x, 0, -1e5, 1e5), y: num(o.y, 0, -1e5, 1e5), r: num(o.r, 0, -720, 720), c: /^#[0-9a-f]{6}$/i.test(o.c) ? o.c : INK[0][0] };
    if (isFig(o)) Object.assign(n, { b: BL.BODIES[o.b] ? o.b : 'man', p: BL.POSE[o.p] ? o.p : 'stand', k: o.k ? 1 : 0 });
    else if (isInk(o)) { n.p = nums(o.p); if (!n.p) return null; const q = nums(o.q); if (q && q.length >= n.p.length / 2 - 1) n.q = o.q; n.w = num(o.w, 5, 0.5, 400); n.a = num(o.a, 1, 0.05, 1); }
    else if (['rect', 'oval', 'line', 'arrow'].includes(o.t)) Object.assign(n, { w: num(o.w, 50, -1e5, 1e5), h: num(o.h, 50, -1e5, 1e5), lw: num(o.lw, 5, 0.5, 200), k: num(o.k, 0, 0, 2) | 0 });
    else return null;
    if (isFig(o) || isInk(o)) { n.s = num(o.s, 1, 0.01, 1000); n.f = o.f === -1 ? -1 : 1; }
    if (Array.isArray(o.cut)) { const c = o.cut.map((x) => x && nums(x.p) && { p: nums(x.p), w: num(x.w, 10, 0.1, 1e4) }).filter(Boolean); if (c.length) n.cut = c; }
    return n;
  }
  function parseEd(s) {
    if (typeof s !== 'string') return null;
    try {
      const d = JSON.parse(s);
      if (!d || !Array.isArray(d.objs) || !(d.w > 0) || !(d.h > 0)) return null;
      return { w: +d.w, h: +d.h, bg: typeof d.bg === 'string' && /^data:image\/(jpeg|png|webp);/.test(d.bg) ? d.bg : null, objs: d.objs.map(tidy).filter(Boolean) };
    } catch { return null; }
  }

  // ---------- geometry ----------
  const inkBox = new WeakMap();
  /** Bounds in the object's own turned axes, relative to x,y. */
  function local(o) {
    if (isFig(o)) { const [a, b, c, d] = BL.figure(o.b, o.p).box; return o.f < 0 ? [-c * o.s, b * o.s, -a * o.s, d * o.s] : [a * o.s, b * o.s, c * o.s, d * o.s]; }
    if (isInk(o)) {
      let B = inkBox.get(o.p);
      if (!B) { B = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < o.p.length; i += 2) { B[0] = Math.min(B[0], o.p[i]); B[1] = Math.min(B[1], o.p[i + 1]); B[2] = Math.max(B[2], o.p[i]); B[3] = Math.max(B[3], o.p[i + 1]); } inkBox.set(o.p, B); }
      const h = o.w / 2, b = [B[0] - h, B[1] - h, B[2] + h, B[3] + h].map((v) => v * o.s);
      return o.f < 0 ? [-b[2], b[1], -b[0], b[3]] : b;
    }
    const w = Math.abs(o.w) / 2 + o.lw / 2, h = Math.abs(o.h) / 2 + o.lw / 2;
    return [-w, -h, w, h];
  }
  const turn = (x, y, r) => { const a = r * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  const out = (o, x, y) => { const [u, v] = turn(x, y, o.r); return [o.x + u, o.y + v]; };
  const into = (o, x, y) => turn(x - o.x, y - o.y, -o.r);
  const corners = (o) => { const [a, b, c, d] = local(o); return [out(o, a, b), out(o, c, b), out(o, c, d), out(o, a, d)]; };
  const span = (ps) => ps.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);
  const boxOf = (L) => span(L.flatMap(corners));
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - dx * t, py - ay - dy * t); };
  let probe;
  /** Is the ink of this object within `slack` of a point on the frame? */
  function touches(o, x, y, slack) {
    const [u, v] = into(o, x, y);
    if (isFig(o)) { probe = probe || canvas(1, 1).getContext('2d'); return BL.hitFigure(probe, o.b, o.p, u / o.s * o.f, v / o.s, slack / o.s); }
    if (isInk(o)) { const a = u / o.s * o.f, b = v / o.s, m = o.w / 2 + slack / o.s, p = o.p; for (let i = 0; i < p.length; i += 2) { const j = Math.min(i + 2, p.length - 2); if (segDist(a, b, p[i], p[i + 1], p[j], p[j + 1]) <= m) return true; } return false; }
    const m = o.lw / 2 + slack, w = Math.abs(o.w) / 2, h = Math.abs(o.h) / 2;
    if (isLine(o)) return segDist(u, v, -o.w / 2, -o.h / 2, o.w / 2, o.h / 2) <= m;
    if (Math.abs(u) > w + m || Math.abs(v) > h + m) return false;
    if (o.t === 'rect') return !!o.k || w - Math.abs(u) <= m || h - Math.abs(v) <= m;
    const e = (a, b) => (a > 0 && b > 0 ? (u * u) / (a * a) + (v * v) / (b * b) : 2);
    return e(w + m, h + m) <= 1 && (!!o.k || e(w - m, h - m) >= 1);
  }
  const inBox = (o, x, y, m) => { const [u, v] = into(o, x, y), [a, b, c, d] = local(o); return u >= a - m && u <= c + m && v >= b - m && v <= d + m; };

  // ---------- changing objects (always as copies, so undo can keep the old ones) ----------
  const cutBy = (o, kx, ky) => (o.cut ? { cut: o.cut.map((c) => ({ p: c.p.map((v, i) => v * (i % 2 ? ky : kx)), w: c.w * Math.sqrt(Math.abs(kx * ky)) })) } : null);
  function scaled(o, ax, ay, k) {
    const n = Object.assign({}, o, { x: ax + (o.x - ax) * k, y: ay + (o.y - ay) * k });
    if (isFig(o) || isInk(o)) n.s = o.s * k; else Object.assign(n, { w: o.w * k, h: o.h * k }, cutBy(o, k, k));
    return n;
  }
  const moved = (o, dx, dy) => Object.assign({}, o, { x: o.x + dx, y: o.y + dy });
  function flipped(o, cx) {
    const n = Object.assign({}, o, { x: 2 * cx - o.x, r: -o.r || 0 });
    if (isFig(o) || isInk(o)) n.f = -o.f; else Object.assign(n, { w: isLine(o) ? -o.w : o.w }, cutBy(o, -1, 1));
    return n;
  }
  function turned(o, r) { // about the middle of what you see, not about the feet
    const [a, b, c, d] = local(o), mx = (a + c) / 2, my = (b + d) / 2, [cx, cy] = out(o, mx, my), [u, v] = turn(mx, my, r);
    return Object.assign({}, o, { r, x: cx - u, y: cy - v });
  }

  // ---------- drawing ----------
  function trace(g, p, q, w) {
    if (q) { for (let i = 2; i < p.length; i += 2) { g.lineWidth = w * (q[i / 2] || 1); g.beginPath(); g.moveTo(p[i - 2], p[i - 1]); g.lineTo(p[i], p[i + 1]); g.stroke(); } if (p.length > 2) return; }
    const n = p.length; g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]);
    for (let i = 2; i < n - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    g.lineTo(p[n - 2], p[n - 1] + 0.01); g.stroke();
  }
  function drawBare(g, o) {
    g.translate(o.x, o.y); g.rotate(o.r * Math.PI / 180);
    if (isFig(o)) { g.scale(o.s * o.f, o.s); BL.drawFigure(g, o.b, o.p, { ink: o.c, solid: o.k, lw: clamp(o.s * 0.8, 1.6, 5) / o.s }); return; }
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = o.c;
    if (isInk(o)) { g.scale(o.s * o.f, o.s); g.globalAlpha = o.a; trace(g, o.p, o.q, o.w); return; }
    const w = o.w / 2, h = o.h / 2;
    g.lineWidth = o.lw; g.beginPath();
    if (o.t === 'rect') g.rect(-Math.abs(w), -Math.abs(h), Math.abs(o.w), Math.abs(o.h));
    else if (o.t === 'oval') g.ellipse(0, 0, Math.abs(w), Math.abs(h), 0, 0, 7);
    else { g.moveTo(-w, -h); g.lineTo(w, h); }
    if (o.t === 'arrow') { const t = Math.atan2(h, w), l = 16 + o.lw * 3; g.moveTo(w - l * Math.cos(t - 0.45), h - l * Math.sin(t - 0.45)); g.lineTo(w, h); g.lineTo(w - l * Math.cos(t + 0.45), h - l * Math.sin(t + 0.45)); }
    if (FILLS[o.k] && !isLine(o)) { g.fillStyle = FILLS[o.k]; g.fill(); }
    g.stroke();
  }
  let spare;
  function drawObj(g, o) {
    if (!o.cut) { g.save(); drawBare(g, o); g.restore(); return; }
    const W = g.canvas.width, H = g.canvas.height;
    if (!spare || spare.width !== W || spare.height !== H) spare = canvas(W, H);
    const t = spare.getContext('2d', { willReadFrequently: true });
    t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, W, H);
    t.save(); drawBare(t, o); t.restore();
    t.save(); t.translate(o.x, o.y); t.rotate(o.r * Math.PI / 180); if (o.s) t.scale(o.s * o.f, o.s);
    t.globalCompositeOperation = 'destination-out'; t.lineCap = t.lineJoin = 'round';
    for (const c of o.cut) trace(t, c.p, null, c.w);
    t.restore(); g.drawImage(spare, 0, 0);
  }
  /** Has the eraser taken all of it? Checked on the visible frame only, so parts off the edge count as still there. */
  function gone(o, W, H) {
    const [a, b, c, d] = boxOf([o]);
    if (a < 0 || b < 0 || c > W || d > H) return false;
    const t = canvas(W, H).getContext('2d', { willReadFrequently: true }); drawObj(t, o);
    const px = t.getImageData(0, 0, W, H).data; for (let i = 3; i < px.length; i += 4) if (px[i] > 24) return false;
    return true;
  }
  function paintDoc(g, doc, W, H) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    if (doc.bg) g.drawImage(doc.bg.c, 0, 0, W, H);
    if (doc.cut) { g.save(); g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round'; for (const c of doc.cut) trace(g, c.p, null, c.w); g.restore(); }
    for (const o of doc.objs) drawObj(g, o);
  }
  const contain = (im, W, H) => { const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = Math.min(W / iw, H / ih), c = canvas(W, H), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high'; g.drawImage(im, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k); return { c, same: Math.abs(iw / ih - W / H) < 0.01 }; };

  /** Turn a document into the stored frame. */
  function toFrame(doc, W, H) {
    const full = canvas(W, H); paintDoc(full.getContext('2d'), doc, W, H);
    const k = Math.min(1, 960 / Math.max(W, H)), c = canvas(Math.round(W * k), Math.round(H * k)), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high'; g.drawImage(full, 0, 0, c.width, c.height);
    const f = { img: c.toDataURL('image/jpeg', 0.82) };
    if (!doc.objs.length) return f;
    const pack = (o) => { const n = {}; for (const i in o) if (i !== 'id' && o[i] !== undefined) n[i] = typeof o[i] === 'number' ? Math.round(o[i] * 1000) / 1000 : i === 'p' && isInk(o) ? o.p.map(r1) : i === 'cut' ? o.cut.map((x) => ({ p: x.p.map((v) => Math.round(v * 100) / 100), w: Math.round(x.w * 100) / 100 })) : o[i]; return n; };
    const parts = doc.objs.map(pack), sizes = parts.map((o) => JSON.stringify(o).length);
    let total = sizes.reduce((a, b) => a + b, 0), flat = 0;
    // Very detailed drawings: the bottom-most parts join the background until the rest is a sensible size to sync.
    while (total > KEEP && flat < parts.length) total -= sizes[flat++];
    f.flat = flat;
    if (flat === parts.length) return f;
    let bg = null;
    if (flat || doc.cut || (doc.bg && !doc.bg.src)) { const b = canvas(W, H); paintDoc(b.getContext('2d'), { bg: doc.bg, cut: doc.cut, objs: doc.objs.slice(0, flat) }, W, H); bg = b.toDataURL('image/jpeg', 0.86); } else if (doc.bg) bg = doc.bg.src;
    f.ed = JSON.stringify({ v: 1, w: W, h: H, bg, objs: parts.slice(flat) });
    return f;
  }
  /** Build a frame in code: a background canvas and a list of objects. Used by the example project. */
  BL.makeFrame = (bg, objs) => { const W = 1200, H = 675, { flat, ...f } = toFrame({ bg: bg ? { c: bg } : null, objs: objs.map(tidy) }, W, H); return f; };

  // ---------- character library ----------
  function Thumb({ b, p, solid, color }) {
    const ref = useRef(null);
    useEffect(() => {
      const c = ref.current, g = c.getContext('2d'), [x0, y0, x1, y1] = BL.figure(b, p).box, k = Math.min(1.24, 128 / (x1 - x0), 124 / (y1 - y0));
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.translate(68, 132); g.scale(k, k);
      BL.drawFigure(g, b, p, { ink: color, solid, lw: 2 / k });
    }, [b, p, solid, color]);
    return html`<canvas ref=${ref} width="136" height="138" />`;
  }

  // ---------- the pad ----------
  function drawDialog(p, shot, label) {
    const ratio = BL.ASPECTS[BL.settingsOf(p.store.state).aspect] || 16 / 9;
    const W = ratio >= 1 ? 1200 : Math.round(1200 * ratio), H = ratio >= 1 ? Math.round(1200 / ratio) : 1200;
    const blank = { bg: null, objs: [] };
    let isDirty = () => false, leaving = false;
    const Body = ({ close }) => {
      const cv = useRef(null), top = useRef(null), ref = useRef(null);
      if (!ref.current) ref.current = { doc: blank, first: blank, undo: [], redo: [], sel: [], drag: null, ready: false, last: null, raf: 0 };
      const S = ref.current;
      const saved = useRef(p.store.get('frames', shot.id)).current;
      const [tool, setTool0] = useState(saved && saved.ed ? 'select' : 'pencil'), [color, setColor] = useState(INK[0][0]), [size, setSize] = useState(5), [, bump] = useState(0);
      const [lib, setLib] = useState(() => (BL.pref('padlib') === undefined || BL.pref('padlib') === null ? innerWidth > 760 : !!BL.pref('padlib')));
      const [who, setWho] = useState(BL.pref('padwho') || 'man'), [solid, setSolid] = useState(0), [ghost, setGhost] = useState(null);
      const again = () => bump((n) => n + 1);
      isDirty = () => S.doc !== S.first;

      // ----- document and history
      const paint = () => { if (S.raf) return; S.raf = requestAnimationFrame(() => { S.raf = 0; if (!cv.current) return; paintDoc(cv.current.getContext('2d'), S.doc, W, H); overlay(); }); };
      const setDoc = (d) => { S.doc = d; paint(); };
      /** key: repeated small changes of one kind (nudges, a dragged slider) undo as a single step. */
      const commit = (d, key) => {
        const now = Date.now();
        if (!(key && S.last && S.last.key === key && now - S.last.at < 900)) { S.undo.push(S.doc); if (S.undo.length > 100) S.undo.shift(); }
        S.last = key ? { key, at: now } : null; S.redo = []; setDoc(d); again();
      };
      const step = (a, b) => { if (!S[a].length || S.drag) return; S[b].push(S.doc); S.last = null; setDoc(S[a].pop()); S.sel = S.sel.filter((id) => S.doc.objs.some((o) => o.id === id)); again(); };
      const picked = () => S.doc.objs.filter((o) => S.sel.includes(o.id));
      const select = (ids) => { S.sel = ids; paint(); again(); };
      const setTool = (t) => { if (t !== 'select') S.sel = []; setTool0(t); paint(); };
      const change = (fn, key) => { if (!S.sel.length) return; commit(Object.assign({}, S.doc, { objs: S.doc.objs.map((o) => (S.sel.includes(o.id) ? fn(o) : o)) }), key && key + S.sel.join()); };
      /** Something moved off the frame must stay catchable: leave enough of it showing to recognise. */
      const back = (L) => { const [a, b, c, d] = boxOf(L), m = clamp((c - a) * 0.3, 28, 220), n = clamp((d - b) * 0.3, 28, 220); return [c < m ? m - c : a > W - m ? W - m - a : 0, d < n ? n - d : b > H - n ? H - n - b : 0]; };
      const moveSel = (from, dx, dy) => { const L = from.filter((o) => S.sel.includes(o.id)).map((o) => moved(o, dx, dy)), [x, y] = back(L); return from.map((o) => (S.sel.includes(o.id) ? moved(o, dx + x, dy + y) : o)); };
      const grow = (k, key) => { const L = picked(); if (!L.length) return; const b = boxOf(L), m = Math.max(b[2] - b[0], b[3] - b[1]), q = clamp(k, 16 / m, 6 * W / m); change((o) => scaled(o, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, q), key); };
      const remove = () => { if (!S.sel.length) return; const ids = S.sel; S.sel = []; commit(Object.assign({}, S.doc, { objs: S.doc.objs.filter((o) => !ids.includes(o.id)) })); };
      const twin = () => { const L = picked().map((o) => Object.assign(moved(o, 30, 12), { id: BL.uid(6) })); if (!L.length) return; S.sel = L.map((o) => o.id); commit(Object.assign({}, S.doc, { objs: S.doc.objs.concat(L) })); };
      const layer = (front) => { const L = picked(), rest = S.doc.objs.filter((o) => !S.sel.includes(o.id)); commit(Object.assign({}, S.doc, { objs: front ? rest.concat(L) : L.concat(rest) })); };
      const flip = () => { const b = boxOf(picked()); change((o) => flipped(o, (b[0] + b[2]) / 2)); };

      // ----- opening
      useEffect(() => {
        let live = true;
        const ed = saved && parseEd(saved.ed), src = ed ? ed.bg : saved && saved.img;
        const open = (im) => {
          if (!live) return;
          const doc = { bg: null, objs: [] };
          if (im) { const b = contain(im, W, H); doc.bg = { c: b.c, src: b.same ? src : null }; }
          if (ed) { const k = Math.min(W / ed.w, H / ed.h), ox = (W - ed.w * k) / 2, oy = (H - ed.h * k) / 2; doc.objs = Math.abs(k - 1) < 1e-6 && !ox && !oy ? ed.objs : ed.objs.map((o) => moved(scaled(o, 0, 0, k), ox, oy)); }
          S.doc = S.first = doc; S.ready = true; paint(); again();
        };
        if (!src) open(null);
        else { const im = new Image(); im.onload = () => open(im); im.onerror = () => { toast('The picture behind this frame could not be opened.', { bad: true }); open(null); }; im.src = src; }
        return () => { live = false; cancelAnimationFrame(S.raf); };
      }, []);

      // ----- selection box
      const unit = () => { const r = top.current.getBoundingClientRect(); return r.width ? W / r.width : 1; };
      const inside = ([x, y], m) => [clamp(x, m, W - m), clamp(y, m, H - m)];
      /** Handles stay on the frame even when a close-up spills over its edges. */
      const handles = () => {
        const L = picked(); if (!L.length) return null;
        const u = unit(), one = L.length === 1 ? L[0] : null, m = 9 * u;
        if (one && isLine(one)) return { one, box: null, at: [[one.x - one.w / 2, one.y - one.h / 2], [one.x + one.w / 2, one.y + one.h / 2]].map((q) => inside(q, m)), ends: true };
        let cs; if (one) cs = corners(one); else { const [a, b, c, d] = boxOf(L); cs = [[a, b], [c, b], [c, d], [a, d]]; }
        const h = { one, box: cs, at: cs.map((q) => inside(q, m)) };
        if (one) { const mx = (cs[0][0] + cs[1][0]) / 2, my = (cs[0][1] + cs[1][1]) / 2, [dx, dy] = turn(0, -30 * u, one.r); h.stem = [mx, my]; h.spin = inside([mx + dx, my + dy], m); }
        return h;
      };
      const overlay = () => {
        const g = top.current.getContext('2d'), u = unit(), d = S.drag; g.clearRect(0, 0, W, H);
        if (d && d.mode === 'draw') { preview(g, d); return; }
        g.save(); g.lineWidth = 1.5 * u; g.strokeStyle = '#1f6fd0'; g.fillStyle = '#fff';
        if (d && d.mode === 'box') { g.globalAlpha = 1; g.setLineDash([5 * u, 4 * u]); g.strokeRect(d.p0[0], d.p0[1], d.p[0] - d.p0[0], d.p[1] - d.p0[1]); g.globalAlpha = 0.08; g.fillStyle = '#1f6fd0'; g.fillRect(d.p0[0], d.p0[1], d.p[0] - d.p0[0], d.p[1] - d.p0[1]); g.restore(); return; }
        const h = handles(); if (!h) { g.restore(); return; }
        if (h.box) { g.beginPath(); h.box.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); g.stroke(); }
        if (h.spin) { g.beginPath(); g.moveTo(...h.stem); g.lineTo(...h.spin); g.stroke(); g.beginPath(); g.arc(...h.spin, 6 * u, 0, 7); g.fill(); g.stroke(); }
        for (const [x, y] of h.at) { g.beginPath(); if (h.ends) g.arc(x, y, 6 * u, 0, 7); else g.rect(x - 5 * u, y - 5 * u, 10 * u, 10 * u); g.fill(); g.stroke(); }
        g.restore();
      };
      const grab = ([x, y], touch) => { const h = handles(); if (!h) return null; const m = (touch ? 22 : 12) * unit(), near = (q) => Math.hypot(q[0] - x, q[1] - y); let best = null, bd = m; h.at.forEach((q, i) => { if (near(q) < bd) { bd = near(q); best = { h, i }; } }); return best || (h.spin && near(h.spin) < m ? { h, spin: true } : null); };
      const find = ([x, y], touch) => {
        const L = S.doc.objs, m = (touch ? 12 : 6) * unit(), hit = (f) => { for (let i = L.length - 1; i >= 0; i--) if (f(L[i])) return L[i]; return null; };
        return hit((o) => touches(o, x, y, m)) || picked().find((o) => inBox(o, x, y, 0)) || hit((o) => inBox(o, x, y, m));
      };

      // ----- pointer
      const pos = (e) => { const r = top.current.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height, e.pointerType === 'pen' && e.pressure ? 0.4 + e.pressure * 1.2 : 1]; };
      const free = tool === 'pencil' || tool === 'marker' || tool === 'eraser';
      const width = size * (tool === 'eraser' ? 5 : tool === 'marker' ? 4 : 1);
      const preview = (g, d) => {
        if (d.tool === 'eraser' || d.tool === 'pencil' || d.tool === 'marker') { g.save(); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = d.tool === 'eraser' ? '#fff' : color; g.globalAlpha = d.tool === 'marker' ? 0.35 : 1; trace(g, d.pts, d.tool === 'pencil' && d.q.some((v) => v !== 1) ? d.q : null, width); g.restore(); return; }
        const o = shape(d); if (o) drawObj(g, o);
      };
      const shape = (d) => {
        let [x, y] = d.p0, [u, v] = d.p;
        if (d.even) { if (isLine({ t: d.tool })) { const a = Math.round(Math.atan2(v - y, u - x) / (Math.PI / 12)) * Math.PI / 12, l = Math.hypot(u - x, v - y); u = x + Math.cos(a) * l; v = y + Math.sin(a) * l; } else { const l = Math.max(Math.abs(u - x), Math.abs(v - y)); u = x + l * (u < x ? -1 : 1); v = y + l * (v < y ? -1 : 1); } }
        if (Math.hypot(u - x, v - y) < 4) return null;
        const line = d.tool === 'line' || d.tool === 'arrow';
        return { id: BL.uid(6), t: d.tool, x: (x + u) / 2, y: (y + v) / 2, w: line ? u - x : Math.abs(u - x), h: line ? v - y : Math.abs(v - y), r: 0, c: color, lw: size, k: 0 };
      };
      const erase = (pts, w) => {
        const [a, b, c, d] = span(pts.reduce((L, v, i) => { if (i % 2) L[L.length - 1].push(v); else L.push([v]); return L; }, [])), R = w / 2, probes = [];
        for (let i = 0; i < pts.length; i += 2) { const j = Math.max(0, i - 2), n = Math.max(1, Math.ceil(Math.hypot(pts[i] - pts[j], pts[i + 1] - pts[j + 1]) / Math.max(3, R / 2))); for (let t = 1; t <= n; t++) probes.push([pts[j] + (pts[i] - pts[j]) * t / n, pts[j + 1] + (pts[i + 1] - pts[j + 1]) * t / n]); }
        let hit = false;
        const objs = S.doc.objs.map((o) => {
          const B = boxOf([o]); if (B[0] > c + R || B[2] < a - R || B[1] > d + R || B[3] < b - R || !probes.some(([x, y]) => touches(o, x, y, R))) return o;
          const s = o.s || 1, f = o.f || 1, q = []; for (let i = 0; i < pts.length; i += 2) { const [x, y] = into(o, pts[i], pts[i + 1]); q.push(x / s * f, y / s); }
          hit = true; const n = Object.assign({}, o, { cut: (o.cut || []).concat({ p: q, w: w / s }) });
          return gone(n, W, H) ? null : n;
        }).filter(Boolean);
        const doc = Object.assign({}, S.doc, { objs }); if (doc.bg) { doc.cut = (doc.cut || []).concat({ p: pts, w }); hit = true; }
        if (hit) commit(doc); else paint();
      };
      const down = (e) => {
        if (e.button || !S.ready || S.drag) return;
        e.preventDefault(); top.current.focus({ preventScroll: true });
        try { top.current.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
        const a = pos(e), touch = e.pointerType === 'touch', base = { id: e.pointerId, p0: a, p: a, from: S.doc };
        if (tool !== 'select') { S.drag = Object.assign(base, { mode: 'draw', tool, pts: [a[0], a[1]], q: [a[2]] }); paint(); return; }
        const g = !e.shiftKey && grab(a, touch);
        if (g) { const L = picked(); S.drag = Object.assign(base, g.spin ? { mode: 'spin', o: g.h.one, a0: null } : g.h.ends ? { mode: 'end', i: g.i, o: g.h.one } : { mode: 'scale', i: g.i, one: g.h.one, L, box: g.h.box }); return; }
        const o = find(a, touch);
        if (!o) { const keep = e.shiftKey ? S.sel : []; select(keep); S.drag = Object.assign(base, { mode: 'box', keep }); return; }
        if (e.shiftKey) { select(S.sel.includes(o.id) ? S.sel.filter((x) => x !== o.id) : S.sel.concat(o.id)); if (!S.sel.includes(o.id)) return; } else if (!S.sel.includes(o.id)) select([o.id]);
        S.drag = Object.assign(base, { mode: 'move' });
      };
      const swap = (d, L) => { const m = new Map(L.map((o) => [o.id, o])); setDoc(Object.assign({}, d.from, { objs: d.from.objs.map((o) => m.get(o.id) || o) })); };
      const move = (e) => {
        const d = S.drag, a = pos(e);
        if (!d) { if (tool === 'select' && e.pointerType === 'mouse') { const g = grab(a); top.current.style.cursor = g ? (g.spin ? 'grab' : g.h.ends ? 'crosshair' : cursor(g.h.box, g.i)) : find(a) ? 'move' : 'default'; } return; }
        if (d.id !== e.pointerId) return;
        d.p = a; d.even = e.shiftKey;
        if (d.mode === 'draw') {
          if (free) { const list = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const x of list.length ? list : [e]) { const q = pos(x), n = d.pts.length; if (Math.hypot(q[0] - d.pts[n - 2], q[1] - d.pts[n - 1]) >= 3) { d.pts.push(q[0], q[1]); d.q.push(q[2]); } } }
          paint(); return;
        }
        if (d.mode === 'box') { paint(); return; }
        const dx = a[0] - d.p0[0], dy = a[1] - d.p0[1];
        if (!d.on && Math.hypot(dx, dy) < 3 * unit()) return; // a click with a shaky hand is still a click
        d.on = true;
        if (d.mode === 'move') { const [mx, my] = e.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, dy]; setDoc(Object.assign({}, d.from, { objs: moveSel(d.from.objs, mx, my) })); return; }
        if (d.mode === 'spin') { const o = d.o, [l, t, r, b] = local(o), [cx, cy] = out(o, (l + r) / 2, (t + b) / 2), an = (q) => Math.atan2(q[1] - cy, q[0] - cx) * 180 / Math.PI; let v = o.r + an(a) - an(d.p0); v = ((v + 540) % 360) - 180; const s = Math.round(v / 15) * 15; if (e.shiftKey || Math.abs(v) < 3) v = s; swap(d, [turned(o, v)]); return; }
        if (d.mode === 'end') { const o = d.o, q = [[o.x - o.w / 2, o.y - o.h / 2], [o.x + o.w / 2, o.y + o.h / 2]]; q[d.i] = [q[d.i][0] + dx, q[d.i][1] + dy]; const w = q[1][0] - q[0][0], h = q[1][1] - q[0][1]; if (Math.hypot(w, h) < 8) return; swap(d, [Object.assign({}, o, { x: (q[0][0] + q[1][0]) / 2, y: (q[0][1] + q[1][1]) / 2, w, h })]); return; }
        // Scaling keeps the opposite corner where it is.
        const A = d.box[(d.i + 2) % 4], o = d.one;
        if (o && (o.t === 'rect' || o.t === 'oval') && !e.shiftKey) {
          const c0 = d.box[d.i], [u0, v0] = turn(c0[0] - A[0], c0[1] - A[1], -o.r), [du, dv] = turn(dx, dy, -o.r), su = Math.sign(u0) || 1, sv = Math.sign(v0) || 1, nu = su * Math.max(o.lw + 10, su * (u0 + du)), nv = sv * Math.max(o.lw + 10, sv * (v0 + dv));
          const w = Math.abs(nu) - o.lw, h = Math.abs(nv) - o.lw, [mx, my] = turn(nu / 2, nv / 2, o.r);
          swap(d, [Object.assign({}, o, { x: A[0] + mx, y: A[1] + my, w, h }, cutBy(o, w / (o.w || 1), h / (o.h || 1)))]); return;
        }
        const vx = d.p0[0] - A[0], vy = d.p0[1] - A[1], l = vx * vx + vy * vy || 1, b = boxOf(d.L), big = Math.max(b[2] - b[0], b[3] - b[1]);
        const k = clamp(((a[0] - A[0]) * vx + (a[1] - A[1]) * vy) / l, 16 / big, 6 * W / big), n = d.L.map((x) => scaled(x, A[0], A[1], k)), [bx, by] = back(n);
        swap(d, n.map((x) => moved(x, bx, by)));
      };
      const cursor = (b, i) => { const c = b[i], o = b[(i + 2) % 4]; return (c[0] - o[0]) * (c[1] - o[1]) > 0 ? 'nwse-resize' : 'nesw-resize'; };
      const up = (e) => {
        const d = S.drag; if (!d || d.id !== e.pointerId) return;
        S.drag = null;
        if (e.type === 'pointercancel') { setDoc(d.from); again(); return; }
        if (d.mode === 'draw') {
          if (!free) { const o = shape(d); if (o) commit(Object.assign({}, S.doc, { objs: S.doc.objs.concat(o) })); else paint(); return; }
          if (tool === 'eraser') { erase(d.pts, width); return; }
          const [x0, y0, x1, y1] = span(d.pts.reduce((L, v, i) => { if (i % 2) L[L.length - 1].push(v); else L.push([v]); return L; }, [])), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          const o = { id: BL.uid(6), t: 'ink', x: cx, y: cy, r: 0, s: 1, f: 1, c: color, w: width, a: tool === 'marker' ? 0.35 : 1, p: d.pts.map((v, i) => r1(v - (i % 2 ? cy : cx))) };
          if (tool === 'pencil' && d.q.some((v) => v !== 1)) o.q = d.q.map((v) => Math.round(v * 100) / 100);
          commit(Object.assign({}, S.doc, { objs: S.doc.objs.concat(o) })); return;
        }
        if (d.mode === 'box') { const [a, b, c, h] = span([d.p0, d.p]); if (c - a > 4 || h - b > 4) select([...new Set(d.keep.concat(S.doc.objs.filter((o) => { const q = boxOf([o]); return q[0] >= a && q[1] >= b && q[2] <= c && q[3] <= h; }).map((o) => o.id)))]); else paint(); return; }
        if (S.doc !== d.from) { const now = S.doc; S.doc = d.from; commit(now); }
      };

      // ----- characters
      const place = (pose, at) => {
        if (!S.ready) return;
        const std = Math.min(H * 0.0062, W * 0.0075), prev = S.doc.objs.filter(isFig).pop();
        const s = prev && prev.s > std * 0.4 && prev.s < std * 1.7 ? prev.s : std; // match the last character, so children stay smaller than adults
        const o = { id: BL.uid(6), t: 'fig', b: who, p: pose, x: 0, y: 0, r: 0, s, f: 1, k: solid, c: color }, [a, b, c, d] = local(o);
        if (at) { o.x = at[0] - (a + c) / 2; o.y = at[1] - (b + d) / 2; } else {
          o.y = clamp(prev && s === prev.s ? prev.y : H * 0.86, 0, H * 0.97);
          const others = S.doc.objs.filter(isFig), spots = [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6, 0.22, 0.78].map((v) => v * W);
          o.x = spots.find((x) => !others.some((q) => Math.abs(q.x - x) < W * 0.08)) || W / 2;
        }
        S.sel = [o.id]; setTool0('select'); commit(Object.assign({}, S.doc, { objs: S.doc.objs.concat(o) }));
        top.current.focus({ preventScroll: true });
      };
      const lift = useRef(null);
      const thumb = (pose) => ({
        onPointerDown: (e) => { if (e.button) return; lift.current = { pose, x: e.clientX, y: e.clientY, on: false }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } },
        onPointerMove: (e) => { const l = lift.current; if (!l || l.pose !== pose) return; if (!l.on && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 8) return; l.on = true; setGhost({ pose, x: e.clientX, y: e.clientY }); },
        onPointerUp: (e) => { const l = lift.current; setGhost(null); if (!l || !l.on) return; const r = top.current.getBoundingClientRect(); l.done = true; if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) place(pose, pos(e)); },
        onPointerCancel: () => { lift.current = null; setGhost(null); },
        onClick: () => { const l = lift.current; lift.current = null; if (!l || !l.done) place(pose); },
      });

      // ----- the rest
      const load = async () => { const [f] = await ui.pickFile('image/*'); if (!f) return; try { const im = new Image(); im.src = await ui.readImage(f, 1600); await im.decode(); commit({ bg: { c: contain(im, W, H).c, src: null }, objs: S.doc.objs }); } catch (e) { toast(e.message, { bad: true }); } };
      const save = () => {
        const { flat, ...f } = toFrame(S.doc, W, H);
        p.store.put('frames', shot.id, f);
        if (flat) toast('This frame is very detailed, so its oldest strokes joined the background. They can no longer be moved.', { ms: 8000 });
        leaving = true; close();
      };
      const key = (e) => {
        const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey, typing = e.target.tagName === 'SELECT' || (e.target.tagName === 'INPUT' && /^arrow/.test(k)), eat = () => { e.preventDefault(); e.stopPropagation(); };
        if (cmd && k === 'z') { eat(); if (e.shiftKey) step('redo', 'undo'); else step('undo', 'redo'); return; }
        if (cmd && k === 'y') { eat(); step('redo', 'undo'); return; }
        if (S.drag) { if (k === 'escape') { eat(); const d = S.drag; S.drag = null; setDoc(d.from); again(); } return; }
        if (typing) return;
        if (cmd && k === 'a') { eat(); setTool0('select'); select(S.doc.objs.map((o) => o.id)); return; }
        if (!S.sel.length) return;
        const by = e.shiftKey ? 30 : 4, go = { arrowleft: [-by, 0], arrowright: [by, 0], arrowup: [0, -by], arrowdown: [0, by] }[k];
        if (go) { eat(); commit(Object.assign({}, S.doc, { objs: moveSel(S.doc.objs, ...go) }), 'nudge' + S.sel.join()); } else if (k === 'escape') { eat(); select([]); } else if (k === 'delete' || k === 'backspace') { eat(); remove(); } else if (cmd && k === 'd') { eat(); twin(); } else if (!cmd && (k === '+' || k === '=')) { eat(); grow(1.08, 'grow'); } else if (!cmd && k === '-') { eat(); grow(1 / 1.08, 'grow'); }
      };
      const L = picked(), one = L.length === 1 ? L[0] : null, sized = L.filter((o) => !isFig(o));
      const ink = (c) => { setColor(c); if (L.length) change((o) => Object.assign({}, o, { c })); else if (tool === 'eraser') setTool('pencil'); };
      const thick = (v) => { setSize(v); if (sized.length) change((o) => (isFig(o) ? o : isInk(o) ? Object.assign({}, o, { w: v * (o.a < 1 ? 4 : 1) / o.s }) : Object.assign({}, o, { lw: v })), 'thick'); };
      const figs = L.filter(isFig), shapes = L.filter((o) => o.t === 'rect' || o.t === 'oval'), same = (A, f) => (A.every((o) => o[f] === A[0][f]) ? A[0][f] : '');
      const setFig = (f) => change((o) => { if (!isFig(o)) return o; const n = Object.assign({}, o, f); if (f.b || f.p) delete n.cut; return n; });
      const redraw = { width: 'min(100%, ' + Math.round(ratio * 56) + 'vh)' };
      const scale = top.current ? 1 / unit() : 1;
      const tools = [['select', 'Select'], ['pencil', 'Pencil'], ['marker', 'Shading'], ['eraser', 'Eraser'], ['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Box'], ['oval', 'Oval']];
      return html`<div class="pad" onKeyDown=${key}><div class="padbar">
          <button type="button" class=${'btn sm' + (lib ? ' lit' : '')} aria-pressed=${lib} onClick=${() => { setLib(!lib); BL.pref('padlib', lib ? 0 : 1); setTimeout(paint, 30); }}><${Icon} n="people" />Characters</button>
          <${Tabs} label="Tool" value=${tool} onPick=${setTool} options=${tools} />
          <div class="sw" role="group" aria-label="Ink">${INK.map(([c, n]) => html`<button type="button" key=${c} class=${(L.length ? same(L, 'c') : color) === c ? 'on' : ''} aria-label=${n} aria-pressed=${(L.length ? same(L, 'c') : color) === c} style=${{ background: c }} onClick=${() => ink(c)} />`)}</div>
          <label class="range">Line <input type="range" min="2" max="24" value=${size} onInput=${(e) => thick(+e.target.value)} /></label>
          <${IconBtn} n="undo" label="Undo" disabled=${!S.undo.length} onClick=${() => step('undo', 'redo')} /><${IconBtn} n="redo" label="Redo" disabled=${!S.redo.length} onClick=${() => step('redo', 'undo')} />
          <button class="btn sm" onClick=${load}>Use a photo</button><button class="btn sm" onClick=${() => { S.sel = []; commit(blank); }}>Clear</button></div>
        <div class="padsel" aria-live="off">${L.length ? html`
            ${figs.length === L.length && html`<${Pick} label="Character" hideLabel value=${same(figs, 'b')} blank=${same(figs, 'b') ? undefined : 'Mixed'} options=${Object.entries(BL.BODIES).map(([k, b]) => [k, b.name])} onSave=${(b) => b && setFig({ b })} />
              <${Pick} label="Pose" hideLabel value=${same(figs, 'p')} blank=${same(figs, 'p') ? undefined : 'Mixed poses'} options=${BL.POSES.map(([k, n]) => [k, n])} onSave=${(v) => v && setFig({ p: v })} />
              <${Pick} label="Style" hideLabel value=${same(figs, 'k') === '' ? '' : String(same(figs, 'k'))} blank=${same(figs, 'k') === '' ? 'Mixed' : undefined} options=${[['0', 'Outline'], ['1', 'Silhouette']]} onSave=${(v) => v && setFig({ k: +v })} />`}
            ${shapes.length === L.length && html`<${Pick} label="Fill" hideLabel value=${String(same(shapes, 'k'))} blank=${same(shapes, 'k') === '' ? 'Mixed' : undefined} options=${[['0', 'No fill'], ['1', 'White fill'], ['2', 'Grey fill']]} onSave=${(v) => v && change((o) => Object.assign({}, o, { k: +v }))} />`}
            ${!one && html`<b>${L.length} selected</b>`}
            <button class="btn sm" onClick=${() => grow(1 / 1.1, 'grow')}>Smaller</button><button class="btn sm" onClick=${() => grow(1.1, 'grow')}>Bigger</button>
            <button class="btn sm" onClick=${flip}>Flip</button><button class="btn sm" onClick=${() => layer(true)}>To front</button><button class="btn sm" onClick=${() => layer(false)}>To back</button>
            <button class="btn sm" onClick=${twin}>Duplicate</button><button class="btn sm" onClick=${remove}>Delete</button>`
          : html`<p>${tool === 'select' ? (S.doc.objs.length ? 'Click anything in the frame to move, resize or turn it. Drag across an empty area to select several.' : 'Nothing to select yet. Add a character or draw something.') : tool === 'eraser' ? 'Rub out parts of anything in the frame.' : 'Draw in the frame. Use Select to move or resize it later.'}</p>`}</div>
        <div class=${'padbody' + (lib ? ' haslib' : '')}>
          ${lib && html`<aside class="lib" aria-label="Characters"><div class="libtop"><${Tabs} label="Character" value=${who} onPick=${(b) => { setWho(b); BL.pref('padwho', b); }} options=${Object.entries(BL.BODIES).map(([k, b]) => [k, b.name])} /><${Tabs} label="Style" value=${solid} onPick=${setSolid} options=${[[0, 'Outline'], [1, 'Silhouette']]} /></div>
            <div class="poses">${BL.POSES.map(([k, n]) => html`<button type="button" key=${k} title="Click to add, or drag into the frame" aria-label=${'Add ' + BL.BODIES[who].name.toLowerCase() + ': ' + n} ...${thumb(k)}><${Thumb} b=${who} p=${k} solid=${solid} color=${color} /><span>${n}</span></button>`)}</div></aside>`}
          <div class="padmid"><div class="padwrap" style=${Object.assign({ aspectRatio: W + '/' + H }, redraw)}><canvas ref=${cv} width=${W} height=${H} /><canvas ref=${top} width=${W} height=${H} autofocus tabindex="0" role="application" aria-label="Drawing area" style=${{ cursor: tool === 'select' ? 'default' : 'crosshair' }} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} /></div></div></div>
        ${ghost && html`<div class="ghost" style=${{ left: ghost.x + 'px', top: ghost.y + 'px' }}><${Ghost} b=${who} p=${ghost.pose} solid=${solid} color=${color} h=${Math.min(H * 0.0062, W * 0.0075) * scale} /></div>`}</div>
        <footer><button class="btn" onClick=${() => close()}>Cancel</button><button class="btn go" disabled=${!S.ready} onClick=${save}>Save frame</button></footer>`;
    };
    const closeTop = () => { const b = document.querySelector('.modal.full header .ib'); if (b) b.click(); };
    ui.modal('Draw shot ' + label, Body, { size: 'full', beforeClose: () => { if (isDirty() && !leaving) { ui.ask('Discard this drawing?', 'Your changes to this frame have not been saved.', 'Discard', true).then((y) => { if (y) { leaving = true; closeTop(); } }); return false; } } });
  }
  function Ghost({ b, p, solid, color, h }) {
    const ref = useRef(null), [x0, y0, x1, y1] = BL.figure(b, p).box, w = (x1 - x0) * h, t = (y1 - y0) * h;
    useEffect(() => { const g = ref.current.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w + 4, t + 4); g.translate(2 - x0 * h, 2 - y0 * h); g.scale(h, h); BL.drawFigure(g, b, p, { ink: color, solid, lw: 1.4 / h }); }, [b, p]);
    return html`<canvas ref=${ref} width=${Math.ceil(w + 4) * 2} height=${Math.ceil(t + 4) * 2} style=${{ width: w + 4 + 'px', height: t + 4 + 'px' }} />`;
  }

  Object.assign(BL, { drawDialog, parseEd });
})(globalThis.BL = globalThis.BL || {});
