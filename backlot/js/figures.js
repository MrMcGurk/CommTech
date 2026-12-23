/* Storyboard characters. Each is a jointed figure: one skeleton per body, one set of joint angles per pose,
   so every pose is available for every body. Units: an adult man is 100 tall; the ground is y = 0 and up is negative. */
(function (BL) {
  'use strict';
  const BODIES = {
    man:   { name: 'Man',   k: 1,    head: 6.5, sh: 11.6, waist: 8.6, hip: 8.2, torso: 31, ua: 16.5, fa: 15, th: 24.5, sn: 23, neck: 3, arm: 3.7, leg: 5.9, depth: 6.8, foot: 1 },
    woman: { name: 'Woman', k: 0.94, head: 6.4, sh: 9.8,  waist: 6.7, hip: 8.9, torso: 30, ua: 16, fa: 14.5, th: 25.5, sn: 23.5, neck: 2.3, arm: 2.9, leg: 5.7, depth: 5.9, foot: 0.86, hair: 'long' },
    boy:   { name: 'Boy',   k: 0.7,  head: 9.2, sh: 11,   waist: 9.2, hip: 9,   torso: 31, ua: 15, fa: 13.5, th: 21.5, sn: 20, neck: 2.9, arm: 3.7, leg: 6.1, depth: 7.4, foot: 1.12, hair: 'mop' },
    girl:  { name: 'Girl',  k: 0.67, head: 9.2, sh: 10.2, waist: 8.4, hip: 9,   torso: 30, ua: 15, fa: 13.5, th: 21.5, sn: 20, neck: 2.5, arm: 3.3, leg: 5.9, depth: 7, foot: 1.06, hair: 'tails' },
  };
  /* Angles in degrees: 0 points down, 90 forward (to the right), 180 up, -90 back.
     v: 's' side, 'f' front, 'b' back. In front views angles open outward from the body on both sides.
     lean: torso tilt. nod: head tilt. A/a: near and far arm [upper, lower]. L/l: near and far leg [thigh, shin, foot].
     hand: 'point', 'fist' or 'phone' for the near hand. air: height off the ground. */
  const POSES = [
    ['stand', 'Standing', { v: 'f', A: [9, 5], a: [9, 5], L: [4, 2], l: [4, 2] }],
    ['back', 'From behind', { v: 'b', A: [9, 5], a: [9, 5], L: [4, 2], l: [4, 2] }],
    ['side', 'Side on', { v: 's', lean: 1, A: [-6, 10], a: [6, 18], L: [-2, -4], l: [7, 0] }],
    ['hips', 'Hands on hips', { v: 'f', A: [46, -44], a: [46, -44], L: [9, 6], l: [9, 6], hand: 'fist' }],
    ['talk', 'Talking', { v: 's', lean: 2, nod: 2, A: [22, 98], a: [8, 62], L: [-7, -8], l: [10, 2] }],
    ['phone', 'On the phone', { v: 's', lean: -1, nod: 6, A: [112, 226], a: [4, 12], L: [-3, -6], l: [9, 1], hand: 'phone' }],
    ['point', 'Pointing', { v: 's', lean: 4, A: [84, 89], a: [-14, 6], L: [-13, -16], l: [20, 4], hand: 'point' }],
    ['walk', 'Walking', { v: 's', lean: 4, A: [-26, -6], a: [24, 48], L: [25, 14, 100], l: [-14, -36, 62] }],
    ['run', 'Running', { v: 's', lean: 16, nod: -8, A: [-62, 24], a: [48, 134], L: [74, -16, 74], l: [-26, -52, 34], hand: 'fist' }],
    ['sneak', 'Sneaking', { v: 's', lean: 30, nod: -20, A: [58, 112], a: [36, 96], L: [62, -10, 92], l: [6, -42, 60] }],
    ['jump', 'Jumping', { v: 's', lean: 8, nod: -10, A: [138, 164], a: [116, 146], L: [74, -22, 60], l: [-12, -74, 20], air: 13 }],
    ['cheer', 'Arms up', { v: 'f', A: [152, 170], a: [152, 170], L: [13, 7], l: [13, 7], hand: 'fist' }],
    ['shrug', 'Shrugging', { v: 'f', nod: 7, A: [24, 104], a: [24, 104], L: [5, 3], l: [5, 3] }],
    ['punch', 'Punching', { v: 's', lean: 14, A: [82, 90], a: [34, 142], L: [-24, -38, 74], l: [44, 0], hand: 'fist' }],
    ['kick', 'Kicking', { v: 's', lean: -24, nod: 14, A: [-34, 38], a: [56, 124], L: [96, 88, 176], l: [-7, 2], hand: 'fist' }],
    ['throw', 'Throwing', { v: 's', lean: -10, nod: 8, A: [-112, 176], a: [74, 88], L: [-16, -34, 74], l: [40, 8, 100], hand: 'fist' }],
    ['push', 'Pushing', { v: 's', lean: 34, nod: -20, A: [84, 98], a: [76, 94], L: [-30, -44, 60], l: [50, -10] }],
    ['sit', 'Sitting on a chair', { v: 's', lean: -3, nod: 4, A: [18, 72], a: [24, 76], L: [86, 2], l: [80, 8] }],
    ['floor', 'Sitting on the floor', { v: 's', lean: -12, nod: 12, A: [44, 78], a: [50, 84], L: [132, 26, 90], l: [122, 34, 90] }],
    ['crouch', 'Crouching', { v: 's', lean: 30, nod: -16, A: [48, 82], a: [40, 90], L: [104, -26, 88], l: [58, -78, 10] }],
    ['kneel', 'Kneeling', { v: 's', lean: 3, A: [16, 72], a: [26, 80], L: [-2, -88, -84], l: [88, 0] }],
    ['crawl', 'Crawling', { v: 's', lean: 82, nod: -56, A: [14, 6], a: [-16, 10], L: [14, -86, -78], l: [-18, -92, -84] }],
    ['fall', 'Falling back', { v: 's', lean: -46, nod: 22, A: [70, 112], a: [118, 140], L: [68, 30, 128], l: [34, -8, 96], air: 9 }],
    ['lie', 'Lying down', { v: 's', lean: -89, nod: -2, A: [96, 88], a: [88, 90], L: [90, 90, 176], l: [92, 88, 168] }],
  ];
  const POSE = Object.fromEntries(POSES.map(([k, n, p]) => [k, Object.assign({ name: n }, p)]));

  const rad = (a) => a * Math.PI / 180;
  const at = (p, a, d) => [p[0] + Math.sin(rad(a)) * d, p[1] + Math.cos(rad(a)) * d];

  // ---------- outlines ----------
  class Shape {
    constructor() { this.path = new Path2D(); this.pts = []; }
    /** Smooth closed curve through points (Catmull-Rom). */
    blob(ps, tight = 1) {
      const n = ps.length, k = tight / 6, P = this.path;
      P.moveTo(ps[0][0], ps[0][1]);
      for (let i = 0; i < n; i++) {
        const a = ps[(i + n - 1) % n], b = ps[i], c = ps[(i + 1) % n], d = ps[(i + 2) % n];
        P.bezierCurveTo(b[0] + (c[0] - a[0]) * k, b[1] + (c[1] - a[1]) * k, c[0] - (d[0] - b[0]) * k, c[1] - (d[1] - b[1]) * k, c[0], c[1]);
      }
      P.closePath(); this.pts.push(...ps);
      return this;
    }
    oval(c, rx, ry, turn = 0) {
      const ps = [];
      for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6, x = Math.cos(t) * rx, y = Math.sin(t) * ry, r = rad(turn); ps.push([c[0] + x * Math.cos(r) - y * Math.sin(r), c[1] + x * Math.sin(r) + y * Math.cos(r)]); }
      return this.blob(ps);
    }
  }
  /** A limb around a bent centre line: rs gives the half-width at each station. */
  function limb(line, rs) {
    const L = [], R = [], n = line.length;
    for (let i = 0; i < n; i++) {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
      L.push([line[i][0] + nx * rs[i], line[i][1] + ny * rs[i]]); R.unshift([line[i][0] - nx * rs[i], line[i][1] - ny * rs[i]]);
    }
    const a = line[0], b = line[1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const cap = [a[0] - (b[0] - a[0]) / d * rs[0] * 0.8, a[1] - (b[1] - a[1]) / d * rs[0] * 0.8];
    return new Shape().blob([cap, ...L, ...R], 0.9);
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

  function build(bodyKey, poseKey) {
    const B = BODIES[bodyKey], P = POSE[poseKey], side = P.v === 's', lean = P.lean || 0;
    const up = 180 - lean, hipC = [0, 0], across = up - 90; // across: forward (side view) or to the figure's right of frame
    const spine = (t, off) => at(at(hipC, up, B.torso * t), across, off);
    const layers = [], near = { lines: [] };

    // Arms. `m` mirrors the far arm in front views.
    const armOf = (ang, m, isNear) => {
      const s = side ? spine(0.9, isNear ? -0.4 : 1) : spine(0.9, m * (B.sh - B.arm * 0.75));
      const f = side ? 1 : m, e = at(s, ang[0] * f, B.ua), w = at(e, ang[1] * f, B.fa), dir = ang[1] * f;
      const r = B.arm, sleeve = limb([s, mix(s, e, 0.5), e, mix(e, w, 0.45), mix(e, w, 0.94)], [r * 1.12, r * 1.02, r * 0.9, r * 0.84, r * 0.72]);
      const hand = new Shape(), kind = isNear || !side ? P.hand : null, h = r * 0.8;
      const loc = (x, y) => at(at(w, dir, x), dir + 90, y);
      if (kind === 'fist' || kind === 'phone') hand.oval(loc(h * 0.9, 0), h * 1.12, h * 1.05, 0);
      else {
        // Mitten hand with a thumb; the pointing hand has one long finger.
        const t = f * (side ? 1 : -1);
        hand.blob([loc(-1.6, h * 0.7), loc(h, h * 0.95), loc(h * 2.4, h * 0.62), loc(h * 2.9, 0), loc(h * 2.4, -h * 0.62), loc(h, -h * 0.9), loc(-1.6, -h * 0.7)]);
        hand.blob([loc(0.2, t * h * 0.5), loc(h * 0.9, t * h * 1.55), loc(h * 1.7, t * h * 1.5), loc(h * 1.5, t * h * 0.6)]);
        if (kind === 'point') hand.blob([loc(h * 1.6, h * 0.5), loc(h * 4.2, h * 0.36), loc(h * 4.5, 0), loc(h * 4.2, -h * 0.3), loc(h * 1.6, -h * 0.3)]);
      }
      return { parts: [hand, sleeve], order: true, blend: { c: s, r: r * 0.98 } };
    };
    // Legs: trousers and a shoe.
    const legOf = (ang, m, isNear) => {
      const h = side ? spine(0.02, isNear ? 0 : 0.8) : [m * B.hip * 0.5, 0.5];
      const f = side ? 1 : m, k = at(h, ang[0] * f, B.th), a = at(k, ang[1] * f, B.sn), r = B.leg;
      const leg = limb([h, mix(h, k, 0.5), k, mix(k, a, 0.35), mix(k, a, 0.97)], [r * 1.08, r * 0.95, r * 0.72, r * 0.7, r * 0.55]);
      const shoe = new Shape(), q = B.foot;
      if (side) {
        const d = ang[2] === undefined ? 90 : ang[2], loc = (x, y) => at(at(a, d, x * q), d - 90, y * q);
        shoe.blob([loc(-2.8, -1.6), loc(-3.6, 1.6), loc(-3.2, 4.2), loc(1, 4.4), loc(6, 4.4), loc(10.2, 4.2), loc(10.4, 2.2), loc(7, 0.6), loc(3.2, -1.4)], 0.9);
      } else {
        const loc = (x, y) => [a[0] + m * x * q, a[1] + y * q];
        shoe.blob(P.v === 'b' ? [loc(-2.6, -1), loc(-2.9, 2.6), loc(-1.6, 4.2), loc(2.2, 4.2), loc(4, 3), loc(2.8, -1)] : [loc(-2.6, -1), loc(-2.9, 2.4), loc(-1.2, 5), loc(3, 5.4), loc(5.6, 4), loc(4.4, 1.2), loc(2.6, -1)], 0.9);
      }
      return [shoe, leg];
    };
    // Torso in a loose shirt.
    const hem = side && Math.max(P.L[0], P.l[0]) + lean > 75 ? -0.02 : -0.13;
    const torso = new Shape(), D = B.depth, fem = bodyKey === 'woman' ? 1 : 0;
    if (side) {
      torso.blob([spine(hem, D * 0.8), spine(0.1, D * 0.86), spine(0.38, D * (fem ? 0.78 : 0.92)), spine(0.7, D * (fem ? 1.12 : 1)), spine(0.92, D * 0.66), spine(1.04, D * 0.2), spine(1.04, -D * 0.42), spine(0.86, -D * 0.98), spine(0.6, -D * 1.02), spine(0.32, -D * 0.72), spine(0.08, -D * 1), spine(hem, -D * 0.98)]);
      near.lines.push([spine(hem, D * 0.8), spine(hem - 0.03, 0), spine(hem, -D * 0.98)]);
    } else {
      const s = B.sh, w = B.waist, h = B.hip + 0.5, half = [[-0.12, h], [0.1, h * 0.98], [0.4, w], [0.7, s * 0.88], [0.9, s], [1, s * 0.74], [1.07, B.neck + 0.6]];
      torso.blob([...half.map(([t, x]) => spine(t, x)), ...half.slice().reverse().map(([t, x]) => spine(t, -x))], 0.95);
      near.lines.push([spine(-0.12, h), spine(-0.145, 0), spine(-0.12, -h)]);
    }
    // Neck and head.
    const nk = spine(1.02, side ? -0.6 : 0), tilt = lean * 0.45 + (P.nod || 0), hu = 180 - tilt, R = B.head;
    const hc = at(nk, hu, B.neck * 0.9 + R * 1.22);
    const hl = (x, y) => at(at(hc, hu, y * R), hu - 90, x * R); // head space: x forward, y up
    const neck = limb([spine(0.94, side ? -0.8 : 0), nk, at(nk, hu, R * 0.75)], [B.neck * 1.2, B.neck, B.neck]);
    const head = new Shape();
    if (side) head.blob([hl(-0.1, 1.22), hl(0.62, 1.02), hl(0.9, 0.48), hl(0.92, 0.16), hl(1.13, -0.16), hl(0.95, -0.32), hl(0.93, -0.62), hl(0.76, -1.04), hl(0.34, -1.02), hl(-0.32, -0.66), hl(-0.86, -0.28), hl(-1.02, 0.36), hl(-0.76, 0.96)], 0.9);
    else head.blob([hl(0, 1.24), hl(0.66, 1), hl(0.92, 0.35), hl(0.86, -0.3), hl(0.55, -0.92), hl(0, -1.2), hl(-0.55, -0.92), hl(-0.86, -0.3), hl(-0.92, 0.35), hl(-0.66, 1)]);
    const hair = new Shape(), behind = new Shape(), H = B.hair, rear = P.v === 'b';
    if (side) {
      if (H === 'long') hair.blob([hl(0.82, 0.86), hl(0.3, 1.42), hl(-0.55, 1.3), hl(-1.16, 0.62), hl(-1.28, -0.3), hl(-1.42, -1.3), hl(-1.2, -2.1), hl(-0.62, -1.9), hl(-0.42, -1.1), hl(-0.16, -0.3), hl(0.16, 0.3)]);
      else if (H === 'tails') { hair.blob([hl(0.86, 0.78), hl(0.3, 1.36), hl(-0.55, 1.24), hl(-1.12, 0.6), hl(-1.06, -0.22), hl(-0.46, -0.5), hl(-0.06, 0), hl(0.36, 0.5)]); behind.blob([hl(-0.8, 0.4), hl(-1.5, 0.66), hl(-2.02, 0.06), hl(-2.02, -0.9), hl(-1.72, -1.3), hl(-1.48, -0.62), hl(-1.12, -0.1)]); }
      else { const m = H === 'mop' ? 0.12 : 0; hair.blob([hl(0.84 + m, 0.7), hl(0.62, 1.16 + m), hl(0, 1.36 + m), hl(-0.7, 1.14 + m), hl(-1.12 - m, 0.42), hl(-1.0 - m, -0.24), hl(-0.6, -0.5), hl(-0.28, -0.12), hl(-0.1, 0.42), hl(0.4, 0.62)]); }
    } else if (rear) {
      if (H === 'long') hair.blob([hl(0, 1.42), hl(0.78, 1.1), hl(1.1, 0.3), hl(1.16, -0.8), hl(1.04, -1.9), hl(0, -2.15), hl(-1.04, -1.9), hl(-1.16, -0.8), hl(-1.1, 0.3), hl(-0.78, 1.1)]);
      else hair.blob([hl(0, 1.38), hl(0.76, 1.08), hl(1.02, 0.35), hl(0.94, -0.4), hl(0.5, -0.86), hl(0, -0.94), hl(-0.5, -0.86), hl(-0.94, -0.4), hl(-1.02, 0.35), hl(-0.76, 1.08)]);
    } else if (H === 'long') {
      behind.blob([hl(0, 1.4), hl(0.86, 1.06), hl(1.18, 0.2), hl(1.22, -0.9), hl(1.1, -1.9), hl(0.5, -2), hl(-0.5, -2), hl(-1.1, -1.9), hl(-1.22, -0.9), hl(-1.18, 0.2), hl(-0.86, 1.06)]);
      hair.blob([hl(0.1, 1.42), hl(0.8, 1.08), hl(1.1, 0.24), hl(0.98, -0.5), hl(0.8, 0.2), hl(0.3, 0.82), hl(-0.4, 0.62), hl(-0.8, 0.1), hl(-0.98, -0.5), hl(-1.1, 0.24), hl(-0.76, 1.1)], 0.8);
    } else {
      const m = H === 'mop' ? 0.1 : 0;
      hair.blob([hl(0, 1.4 + m), hl(0.74, 1.12 + m), hl(1.02 + m, 0.42), hl(0.9, 0.08), hl(0.7, 0.56), hl(0.1, 0.74 - m), hl(-0.6, 0.6), hl(-0.9, 0.08), hl(-1.02 - m, 0.42), hl(-0.74, 1.12 + m)], 0.9);
    }
    if (H === 'tails' && !side) for (const m of [1, -1]) behind.blob([hl(m * 0.8, 0.5), hl(m * 1.42, 0.62), hl(m * 1.78, -0.1), hl(m * 1.62, -1.1), hl(m * 1.3, -1.3), hl(m * 1.2, -0.5), hl(m * 0.84, 0)]);

    const farArm = armOf(P.a, -1, false), nearArm = armOf(P.A, 1, true), farLeg = legOf(P.l, -1, false), nearLeg = legOf(P.L, 1, true);
    if (behind.pts.length) layers.push({ parts: [behind], tone: 1 });
    if (side) {
      layers.push(farArm, { parts: [farLeg[0]], tone: 1 }, { parts: [farLeg[1]] }, { parts: [nearLeg[0]], tone: 1 }, { parts: [neck, head] }, { parts: [nearLeg[1], torso], lines: near.lines });
      if (hair.pts.length) layers.push({ parts: [hair], tone: 1 });
      if (P.hand === 'phone') { const c = at(at(spine(0.9, -0.4), P.A[0], B.ua), P.A[1], B.fa + B.arm * 0.5); layers.push({ parts: [limb([at(c, 164, -4.4), c, at(c, 164, 4.6)], [1.3, 1.5, 1.3])], tone: 2 }); }
      layers.push(nearArm);
    } else {
      layers.push({ parts: [farLeg[0], nearLeg[0]], tone: 1 }, { parts: [neck, head] }, { parts: [farLeg[1], nearLeg[1], torso], lines: near.lines });
      layers.push(farArm, nearArm);
      layers.push({ parts: [hair], tone: 1 });
    }
    // Stand the figure on the ground and centre it.
    const all = layers.flatMap((l) => l.parts.flatMap((s) => s.pts));
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of all) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const k = B.k, dx = -(x0 + x1) / 2, dy = -y1 - (P.air || 0);
    const pad = 1;
    return { layers, k, dx, dy, box: [(x0 + dx - pad) * k, (y0 + dy - pad) * k, (x1 + dx + pad) * k, (y1 + dy + pad) * k] };
  }
  const cache = new Map();
  const figure = (b, p) => { b = BODIES[b] ? b : 'man'; p = POSE[p] ? p : 'stand'; const k = b + ':' + p; if (!cache.has(k)) cache.set(k, build(b, p)); return cache.get(k); };

  /** Draw with the feet at the origin. opts: {ink, solid, lw} with lw in figure units. */
  function drawFigure(g, b, p, { ink = '#23292b', solid, lw = 0.9 } = {}) {
    const F = figure(b, p), w = lw / F.k;
    g.save(); g.scale(F.k, F.k); g.translate(F.dx, F.dy);
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = ink;
    for (const L of F.layers) {
      // Ink every part fattened, then lay the fill over the top: what is left is one outline around the whole group.
      g.fillStyle = ink; g.lineWidth = w * 2;
      for (const s of L.parts) { g.fill(s.path); if (!solid) g.stroke(s.path); }
      if (solid) continue;
      if (L.order) { // hand tucks into the sleeve
        g.fillStyle = '#fff'; g.fill(L.parts[0].path);
        g.fillStyle = ink; g.fill(L.parts[1].path); g.stroke(L.parts[1].path);
        g.fillStyle = '#fff'; g.fill(L.parts[1].path);
      } else {
        g.fillStyle = L.tone === 2 ? ink : L.tone ? '#c9d0d0' : '#fff';
        for (const s of L.parts) g.fill(s.path);
      }
      if (L.blend) { g.fillStyle = '#fff'; g.beginPath(); g.arc(L.blend.c[0], L.blend.c[1], L.blend.r, 0, 7); g.fill(); }
      for (const q of L.lines || []) { g.lineWidth = w; g.beginPath(); g.moveTo(...q[0]); g.quadraticCurveTo(...q[1], ...q[2]); g.stroke(); }
    }
    g.restore();
  }
  /** Is a point (in figure space, feet at the origin) on the figure? */
  function hitFigure(g, b, p, x, y, slack = 1.5) {
    const F = figure(b, p);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.lineWidth = slack * 2 / F.k;
    const u = x / F.k - F.dx, v = y / F.k - F.dy;
    const hit = F.layers.some((L) => L.parts.some((s) => g.isPointInPath(s.path, u, v) || g.isPointInStroke(s.path, u, v)));
    g.restore();
    return hit;
  }
  Object.assign(BL, { BODIES, POSES, POSE, figure, drawFigure, hitFigure });
})(globalThis.BL = globalThis.BL || {});
