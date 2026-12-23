/* Screenplay engine: element types, inline styles, wrapping, pagination, scene data, Fountain and FDX. */
(function (BL) {
  'use strict';
  const { memo, sorted, slug } = BL;

  // Columns are Courier 12pt characters (10 per inch) from the left edge of the paper.
  const TYPES = {
    heading:    { name: 'Scene heading', col: 15, w: 60, up: 1, before: 2, fdx: 'Scene Heading' },
    action:     { name: 'Action',        col: 15, w: 60, before: 1, fdx: 'Action' },
    character:  { name: 'Character',     col: 37, w: 38, up: 1, before: 1, fdx: 'Character' },
    paren:      { name: 'Parenthetical', col: 31, w: 25, before: 0, fdx: 'Parenthetical' },
    dialogue:   { name: 'Dialogue',      col: 25, w: 35, before: 0, fdx: 'Dialogue' },
    transition: { name: 'Transition',    col: 15, w: 60, up: 1, before: 1, align: 'r', fdx: 'Transition' },
    shot:       { name: 'Shot',          col: 15, w: 60, up: 1, before: 1, fdx: 'Shot' },
    act:        { name: 'Act / centered', col: 15, w: 60, up: 1, before: 1, align: 'c', fdx: 'New Act' },
    general:    { name: 'General text',  col: 15, w: 60, before: 1, fdx: 'General' },
  };
  const PAPER = {
    letter: { name: 'US Letter', w: 612, h: 792, lines: 54, cols: 85, css: 'letter' },
    a4:     { name: 'A4', w: 595.28, h: 841.89, lines: 58, cols: 82.68, css: 'A4' },
  };
  const REVISIONS = [
    ['White', '#ffffff'], ['Blue', '#cfe3f7'], ['Pink', '#f9d3de'], ['Yellow', '#fbf3b0'], ['Green', '#cfeccb'],
    ['Goldenrod', '#f3d583'], ['Buff', '#ecdcb9'], ['Salmon', '#f7c1ae'], ['Cherry', '#eda3a8'],
  ];
  const SETTINGS = { nums: 0, lock: 0, headSpace: 2, boldHead: 0, contd: 1, paper: 'letter', rev: 0, revOn: 0, aspect: '16:9', dayPages: 5 };
  const settingsOf = (state) => Object.assign({}, SETTINGS, state.meta.settings);

  // ---------- inline styles (Fountain emphasis: *italic* **bold** _underline_) ----------
  const B = 1, I = 2, U = 4;
  const PASSES = [
    [/\*\*\*(?=[^\s*])([^*\n]*?[^\s*])\*\*\*/g, B | I, 3],
    [/\*\*(?=[^\s])([^\n]*?[^\s])\*\*/g, B, 2],
    [/\*(?=[^\s*])([^*\n]*?[^\s*])\*/g, I, 1],
    [/(?<![A-Za-z0-9])_(?=[^\s_])([^_\n]*?[^\s_])_(?![A-Za-z0-9])/g, U, 1],
  ];
  /** Returns {text, st, map, hide}: the visible text, a style byte per character, raw offsets, and which raw characters are markup. */
  function inline(raw) {
    raw = raw || '';
    if (!/[*_\\]/.test(raw)) return { text: raw, st: null, map: null, hide: null };
    const n = raw.length, st = new Uint8Array(n), hide = new Uint8Array(n);
    let work = raw.replace(/\\[*_\\]/g, (m, at) => { hide[at] = 1; return '\u0001\u0001'; });
    for (const [re, bits, len] of PASSES) {
      work = work.replace(re, (m, inner, at) => {
        for (let i = 0; i < len; i++) { hide[at + i] = 1; hide[at + m.length - 1 - i] = 1; }
        for (let i = at + len; i < at + m.length - len; i++) st[i] |= bits;
        return '\u0002'.repeat(len) + inner + '\u0002'.repeat(len);
      });
    }
    let text = '';
    const s2 = [], map = [];
    for (let i = 0; i < n; i++) if (!hide[i]) { text += raw[i]; s2.push(st[i]); map.push(i); }
    return { text, st: s2, map, hide, rawSt: st };
  }
  const plain = (raw) => inline(raw).text;

  // ---------- wrapping ----------
  let wrapCache = new Map();
  function wrap(raw, width, upper) {
    const key = width + (upper ? 'U' : 'l') + raw;
    const hit = wrapCache.get(key);
    if (hit) return hit;
    const p = inline(raw), t = p.text, lines = [];
    const push = (s, e) => {
      while (e > s && t[e - 1] === ' ') e--;
      let text = t.slice(s, e);
      let st = p.st ? p.st.slice(s, e) : null;
      if (upper) { const u = text.toUpperCase(); if (u.length !== text.length) st = null; text = u; }
      if (st && !st.some(Boolean)) st = null;
      lines.push({ text, st, src: p.map ? (s < p.map.length ? p.map[s] : raw.length) : s });
    };
    let s = 0, brk = -1;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '\n') { push(s, i); s = i + 1; brk = -1; continue; }
      if (c === ' ') { brk = i + 1; continue; } // spaces hang past the margin
      if (i - s >= width) {
        const at = brk > s ? brk : i;
        push(s, at); s = at; brk = -1;
        for (let k = s; k < i; k++) if (/[-\u2014]/.test(t[k]) && k + 1 <= i) brk = k + 1;
      }
      if ((c === '-' || c === '\u2014') && i > s && t[i + 1] !== '-' && t[i + 1] !== ' ') brk = i + 1;
    }
    push(s, t.length);
    if (wrapCache.size > 20000) wrapCache = new Map();
    wrapCache.set(key, lines);
    return lines;
  }

  // ---------- parsing the words on the page ----------
  const HEAD_RE = /^\s*(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E|INT|EXT|EST)(?:\.\s*|\s+)(.*)$/i;
  const TIMES = ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'SUNRISE', 'SUNSET', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME TIME'];
  const TIME_RE = /\b(DAY|NIGHT|MORNING|AFTERNOON|EVENING|DAWN|DUSK|SUNRISE|SUNSET|CONTINUOUS|LATER|SAME|MIDNIGHT|NOON|MAGIC HOUR|GOLDEN HOUR)\b/i;
  function parseHeading(raw) {
    const t = plain(raw).trim().replace(/\s+/g, ' ');
    const m = HEAD_RE.exec(t);
    let ie = '', rest = t;
    if (m) {
      const p = m[1].toUpperCase().replace(/[\s.]/g, '');
      ie = p === 'EST' ? 'EXT' : p.includes('/') ? 'INT/EXT' : p;
      rest = m[2];
    }
    let time = '';
    const parts = rest.split(/\s+[-\u2013\u2014]+\s+/);
    if (parts.length > 1 && TIME_RE.test(parts[parts.length - 1])) time = parts.pop().toUpperCase();
    const loc = parts.join(' - ').replace(/[\s-]+$/, '').toUpperCase();
    return { ie, loc, time };
  }
  const isNight = (time) => /NIGHT|EVENING|MIDNIGHT/.test(time || '');
  /** Strip colour class, following the usual board colours. */
  function stripKind(ie, time) {
    if (/DAWN|DUSK|SUNRISE|SUNSET|MAGIC|GOLDEN/.test(time || '')) return 'dusk';
    return (ie === 'EXT' ? 'ext' : ie === 'INT/EXT' ? 'mix' : 'int') + (isNight(time) ? '-night' : '-day');
  }
  const charName = (raw) => plain(raw).replace(/\([^)]*\)?/g, '').replace(/\^\s*$/, '').trim().replace(/\s+/g, ' ').toUpperCase();
  const hasContd = (raw) => /\(\s*CONT/i.test(raw);

  // ---------- derived script data ----------
  const blocksOf = memo((blocks) => sorted(blocks));

  function bump(num, k) { // 12 -> 12A, 12B ... 12Z, 12AA
    let s = '';
    for (k++; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + (k - 1) % 26) + s;
    return num + s;
  }
  function numberScenes(list, meta, lock) {
    const out = {};
    let last = 0, extra = 0, lastNum = '';
    const used = new Set();
    if (lock) for (const b of list) { const m = meta[b.id]; if (m && m.num) used.add(String(m.num)); }
    for (const b of list) {
      if (b.t !== 'heading') continue;
      if (!lock) { out[b.id] = String(++last); continue; }
      const fixed = meta[b.id] && meta[b.id].num;
      if (fixed) { out[b.id] = lastNum = String(fixed); extra = 0; continue; }
      let n;
      do { n = lastNum ? bump(lastNum, extra) : bump('0', extra); extra++; } while (used.has(n));
      out[b.id] = n;
    }
    return out;
  }

  /** Characters whose cue continues their own previous speech within a scene. */
  function contdSet(list) {
    const out = new Set();
    let who = null, broke = false;
    for (const b of list) {
      if (b.t === 'heading' || b.t === 'act') { who = null; continue; }
      if (b.t === 'action' || b.t === 'shot') { broke = true; continue; }
      if (b.t !== 'character') continue;
      const n = charName(b.x);
      if (!n) continue;
      if (n === who && broke && !hasContd(b.x) && !b.d) out.add(b.id);
      who = n; broke = false;
    }
    return out;
  }

  // ---------- pagination ----------
  function paginate(list, st, nums) {
    const LPP = (PAPER[st.paper] || PAPER.letter).lines;
    const contd = st.contd ? contdSet(list) : new Set();
    const pages = [], pos = {}, breaks = [];
    let page = null, y = 0;
    const newPage = () => { page = { n: pages.length + 1, lines: [] }; pages.push(page); y = 0; };
    newPage();

    const make = (b, kind, opt = {}) => {
      const T = TYPES[b.t] || TYPES.action;
      let raw = b.x || '';
      if (b.t === 'paren') { raw = raw.trim(); if (!raw.startsWith('(')) raw = '(' + raw; if (!raw.endsWith(')')) raw += ')'; }
      const pad = b.t === 'paren' && !(b.x || '').trim().startsWith('(') ? 1 : 0;
      if (b.t === 'character' && contd.has(b.id)) raw += " (CONT'D)";
      return wrap(raw, opt.w || T.w, T.up).map((l, i) => ({
        text: l.text, st: l.st, src: Math.max(0, l.src - pad), id: b.id, kind,
        // A wrapped parenthetical hangs one column in, under the first letter.
        col: (opt.col === undefined ? T.col : opt.col) + (b.t === 'paren' && i ? 1 : 0),
        w: opt.w || T.w, align: T.align || 'l', bold: b.t === 'heading' && st.boldHead ? 1 : 0,
        rev: b.r || 0, num: b.t === 'heading' && i === 0 ? nums[b.id] : undefined,
      }));
    };

    // Group blocks into units that break as a whole: a speech is a cue plus everything spoken under it.
    const units = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.t === 'character') {
        const g = [b];
        while (i + 1 < list.length && (list[i + 1].t === 'dialogue' || list[i + 1].t === 'paren')) g.push(list[++i]);
        const prev = units[units.length - 1];
        if (b.d && prev && prev.k === 'speech') { prev.k = 'dual'; prev.right = g; } else units.push({ k: 'speech', g, pb: b.pb });
      } else units.push({ k: b.t === 'heading' || b.t === 'shot' ? 'lead' : 'text', g: [b], pb: b.pb });
    }
    for (const u of units) {
      const b = u.g[0];
      u.before = b.t === 'heading' ? +st.headSpace || 1 : (TYPES[b.t] || TYPES.action).before;
      if (u.k === 'dual') {
        const colm = (g, x) => g.flatMap((b2) => make(b2, b2.t[0], { character: { col: x + 8, w: 20 }, paren: { col: x + 3, w: 22 }, dialogue: { col: x, w: 28 } }[b2.t]));
        const L = colm(u.g, 15), R = colm(u.right, 47);
        u.rows = [];
        for (let i = 0; i < Math.max(L.length, R.length); i++) u.rows.push([L[i], R[i]].filter(Boolean));
      } else u.rows = u.g.flatMap((b2) => make(b2, b2.t === 'character' ? 'c' : b2.t === 'paren' ? 'p' : b2.t === 'dialogue' ? 'd' : 't')).map((l) => [l]);
    }

    /** Largest acceptable split point for a speech with `room` lines left (one is spent on MORE). */
    const speechSplit = (rows, room) => {
      for (let k = Math.min(room - 1, rows.length - 1); k > 1; k--) {
        if (rows[k - 1][0].kind !== 'd') continue;
        const above = rows.slice(0, k).filter((r) => r[0].kind === 'd').length;
        const next = rows[k][0].kind, below = rows.length - k;
        const sameBlock = rows[k][0].id === rows[k - 1][0].id;
        if (above >= 2 && (below >= 2 || !sameBlock) && (next === 'd' || next === 'p')) return k;
      }
      return 0;
    };
    const textSplit = (rows, room) => { const k = Math.min(room, rows.length - 2); return k >= 2 ? k : 0; };
    /** Fewest lines this unit needs at the foot of a page to be allowed to start there. */
    const minStart = (i) => {
      const u = units[i];
      if (!u) return 0;
      const n = u.rows.length;
      if (u.k === 'lead') {
        const nx = units[i + 1];
        return n + (nx && !nx.pb && nx.g[0].t !== 'heading' ? nx.before + minStart(i + 1) : 0);
      }
      if (u.k === 'dual') return Math.min(n, LPP);
      if (u.k === 'speech') { for (let r = 3; r < n; r++) if (speechSplit(u.rows, r)) return r; return n; }
      return n >= 4 ? 2 : n;
    };

    const emit = (row) => {
      for (const l of row) {
        page.lines.push(Object.assign({ y }, l));
        if (!l.kind || l.kind === 'x') continue;
        if (!pos[l.id]) pos[l.id] = { page: page.n, y, abs: (page.n - 1) * LPP + y };
      }
      y++;
    };
    const turn = (row) => { newPage(); const l = row && row[0]; if (l) breaks.push({ page: page.n, id: l.id, src: l.src }); };

    units.forEach((u, i) => {
      let rows = u.rows;
      const gap = y ? u.before : 0;
      if (u.pb && y) turn(rows[0]);
      else if (y && rows.length > LPP - y - gap || (y && u.k === 'lead' && minStart(i) > LPP - y - gap)) {
        const room = LPP - y - gap;
        const k = u.k === 'speech' ? speechSplit(rows, room) : u.k === 'text' ? textSplit(rows, room) : 0;
        if (!k || room < 2) turn(rows[0]);
        else y += gap;
      } else y += gap;

      while (rows.length > LPP - y) {
        const room = LPP - y;
        let k = u.k === 'speech' ? speechSplit(rows, room) : u.k === 'text' ? textSplit(rows, room) : 0;
        const more = u.k === 'speech' && k;
        if (!k) k = Math.min(room, rows.length - 1); // a block longer than a page has to break somewhere
        rows.slice(0, k).forEach(emit);
        rows = rows.slice(k);
        if (more) page.lines.push({ y, text: '(MORE)', st: null, kind: 'x', col: 37, w: 20, align: 'l', rev: 0 });
        turn(rows[0]);
        if (more) {
          const cue = plain(u.g[0].x).toUpperCase().trim();
          page.lines.push({ y, text: hasContd(cue) ? cue : cue + " (CONT'D)", st: null, kind: 'x', col: 37, w: 38, align: 'l', rev: 0 });
          y++;
        }
      }
      rows.forEach(emit);
    });
    return { pages, pos, breaks, LPP, contd, end: (pages.length - 1) * LPP + y };
  }

  /** Everything the other views need to know about the script, rebuilt only when its inputs change. */
  const analyse = memo((blocks, sceneMeta, metaSettings) => {
    const st = Object.assign({}, SETTINGS, metaSettings);
    const list = blocksOf(blocks);
    const nums = numberScenes(list, sceneMeta, st.lock);
    const layout = paginate(list, st, nums);
    const scenes = [], chars = {};
    let cur = null;
    const pre = [];
    for (const b of list) {
      if (b.t === 'heading') {
        const p = parseHeading(b.x);
        // CONTINUOUS and LATER keep the light of the scene before.
        const light = !p.time || TIME_RE.exec(p.time) && /CONTINUOUS|LATER|SAME/i.test(p.time) && !/DAY|NIGHT|DAWN|DUSK|MORNING|EVENING/.test(p.time) ? (cur ? cur.light : '') : p.time;
        cur = Object.assign({ id: b.id, o: b.o, num: nums[b.id], head: plain(b.x).toUpperCase().trim() || 'UNTITLED SCENE', blocks: [b], cast: [], light, kind: stripKind(p.ie, light), abs: layout.pos[b.id].abs, page: layout.pos[b.id].page }, p, { m: sceneMeta[b.id] || {} });
        scenes.push(cur);
        continue;
      }
      (cur ? cur.blocks : pre).push(b);
      if (b.t !== 'character') continue;
      const name = charName(b.x);
      if (!name) continue;
      const key = slug(name);
      const c = chars[key] || (chars[key] = { key, name, scenes: [], lines: 0, words: 0 });
      c.lines++;
      if (cur && !cur.cast.includes(key)) { cur.cast.push(key); c.scenes.push(cur.id); }
    }
    // Characters added by hand because they are in the scene without speaking.
    for (const s of scenes) for (const k in s.m.also || {}) if (chars[k] && !s.cast.includes(k)) { s.cast.push(k); chars[k].scenes.push(s.id); }
    let speaker = null;
    for (const b of list) {
      if (b.t === 'character') speaker = chars[slug(charName(b.x))];
      else if (b.t === 'dialogue') { if (speaker) speaker.words += (plain(b.x).match(/\S+/g) || []).length; }
      else if (b.t !== 'paren') speaker = null;
    }
    scenes.forEach((s, i) => {
      const end = i + 1 < scenes.length ? scenes[i + 1].abs : layout.end;
      s.lines = Math.max(1, end - s.abs);
      s.eighths = Math.max(1, Math.round(s.lines / layout.LPP * 8));
      // A page runs about a minute on screen and, on a small crew, about an hour to shoot.
      s.est = s.m.est || Math.max(15, Math.round(s.eighths * 7.5 / 5) * 5);
    });
    const cast = Object.values(chars).sort((a, b) => b.lines - a.lines || (a.name < b.name ? -1 : 1));
    // Cast numbers follow size of role, as on a strip board.
    const order = new Map(scenes.map((s, i) => [s.id, i]));
    cast.forEach((c, i) => { c.no = i + 1; c.scenes.sort((a, b) => order.get(a) - order.get(b)); });
    for (const s of scenes) s.cast.sort((a, b) => chars[a].no - chars[b].no);
    return { list, nums, layout, scenes, pre, chars, cast, byId: Object.fromEntries(scenes.map((s) => [s.id, s])), st };
  });
  const derive = (state) => analyse(state.blocks, state.scenes, state.meta.settings);

  const eighths = (n) => { const w = Math.floor(n / 8), r = n % 8; return w && r ? w + ' ' + r + '/8' : w ? String(w) : r + '/8'; };
  const mins = (m) => { m = Math.round(m); return m >= 60 ? Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + m % 60 + 'm' : '') : m + 'm'; };

  // ---------- title page ----------
  const TITLE_FIELDS = [['title', 'Title'], ['credit', 'Credit'], ['author', 'Author'], ['source', 'Based on'], ['draft', 'Draft'], ['date', 'Draft date'], ['contact', 'Contact'], ['copyright', 'Copyright']];
  function titleLines(t, title, paper) {
    t = t || {};
    const out = [], H = (PAPER[paper] || PAPER.letter).lines;
    const centre = (raw, y, w = 60, upper) => { const ls = wrap(raw, w, upper); ls.forEach((l, i) => out.push({ y: y + i, col: 15, w: 60, align: 'c', text: l.text, st: l.st })); return y + ls.length; };
    let y = 17;
    y = centre(t.title || title || 'Untitled', y, 50, 1) + 3;
    if (t.author) { y = centre(t.credit || 'Written by', y) + 1; y = centre(t.author, y) + 2; }
    if (t.source) y = centre(t.source, y) + 1;
    const left = t.contact ? wrap(t.contact, 32) : [];
    const right = [t.draft, t.date, t.copyright].filter(Boolean).flatMap((s) => wrap(s, 26));
    left.forEach((l, i) => out.push({ y: H - left.length + i, col: 15, w: 32, align: 'l', text: l.text, st: l.st }));
    right.forEach((l, i) => out.push({ y: H - right.length + i, col: 49, w: 26, align: 'r', text: l.text, st: l.st }));
    return out;
  }

  // ---------- Fountain ----------
  const TRANS_RE = /^(?:[A-Z][A-Z .'-]* TO:|FADE OUT[.:]?|FADE TO BLACK[.:]?|SMASH CUT[.:]?|CUT TO BLACK[.:]?)$/;
  const FHEAD_RE = /^(?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E)[. ]/i;
  const cueLike = (s) => { const n = s.replace(/\([^)]*\)/g, '').replace(/\^\s*$/, ''); return /\p{L}/u.test(n) && n === n.toUpperCase(); };

  function parseFountain(src) {
    src = String(src).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
    src = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const title = {};
    const blocks = [], notes = [], skipped = [];
    let lines = src.split('\n');

    // Title page: "Key: value" lines from the very top, up to the first blank line.
    const KEYS = { title: 'title', credit: 'credit', author: 'author', authors: 'author', source: 'source', 'draft date': 'date', date: 'date', draft: 'draft', revision: 'draft', contact: 'contact', copyright: 'copyright' };
    let at = 0;
    while (at < lines.length && !lines[at].trim()) at++;
    const first = /^([A-Za-z][A-Za-z ]*):(.*)$/.exec(lines[at] || '');
    if (first && !TRANS_RE.test(lines[at].trim()) && KEYS[first[1].trim().toLowerCase()]) {
      let key = null;
      for (; at < lines.length && lines[at].trim(); at++) {
        const m = /^([A-Za-z][A-Za-z ]*):\s*(.*)$/.exec(lines[at]);
        if (m && !/^\s/.test(lines[at])) { key = KEYS[m[1].trim().toLowerCase()] || null; if (key && m[2]) title[key] = m[2].trim(); }
        else if (key) title[key] = (title[key] ? title[key] + '\n' : '') + lines[at].trim();
      }
      lines = lines.slice(at);
    }

    let pb = 0, sceneRef = null;
    const add = (t, x, extra) => {
      const b = Object.assign({ t, x }, extra);
      // [[notes]] become comments pinned to the line they were on.
      b.x = b.x.replace(/ ?\[\[([\s\S]*?)\]\]/g, (m, n) => { notes.push({ at: blocks.length, text: n.trim() }); return ''; });
      if (!b.x.trim() && x.trim()) { notes.forEach((n) => { if (n.at === blocks.length) n.at = Math.max(0, blocks.length - 1); }); return null; }
      if (pb) { b.pb = 1; pb = 0; }
      blocks.push(b);
      return b;
    };
    const blank = (i) => i < 0 || i >= lines.length || lines[i] === '';
    lines = lines.map((l) => (l.trim() ? l : l.length >= 2 ? '  ' : '')); // two spaces mark a deliberate blank line in dialogue

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i], s = raw.trim();
      if (!s) continue;
      if (/^={3,}$/.test(s)) { pb = 1; continue; }
      if (/^=(?!=)/.test(s)) { const syn = s.slice(1).trim(); if (sceneRef) sceneRef.syn = (sceneRef.syn ? sceneRef.syn + ' ' : '') + syn; else skipped.push(s); continue; }
      if (/^#+/.test(s)) { skipped.push(s); continue; }
      const heading = (/^\.(?!\.)/.test(s) && s.length > 1) || (FHEAD_RE.test(s) && blank(i - 1));
      if (heading) {
        let h = s.replace(/^\.(?!\.)/, ''), num;
        h = h.replace(/\s*#([\w.-]+)#\s*$/, (m, n) => { num = n; return ''; });
        const b = add('heading', h.trim());
        if (b && num) b.num = num;
        sceneRef = b || sceneRef;
        continue;
      }
      if (/^>.*<$/.test(s)) { add('act', s.slice(1, -1).trim()); continue; }
      if (s[0] === '>') { add('transition', s.slice(1).trim()); continue; }
      if (TRANS_RE.test(s) && blank(i - 1) && blank(i + 1)) { add('transition', s); continue; }
      const forced = s[0] === '@' && s.length > 1;
      if ((forced || (cueLike(s) && s[0] !== '!' && s[0] !== '~')) && blank(i - 1) && !blank(i + 1)) {
        let cue = forced ? s.slice(1) : s, d = 0;
        if (/\^\s*$/.test(cue)) { d = 1; cue = cue.replace(/\s*\^\s*$/, ''); }
        add('character', cue.trim(), d ? { d } : {});
        let buf = null;
        const flush = () => { if (buf !== null && buf.trim()) add('dialogue', buf); buf = null; };
        while (!blank(i + 1)) {
          const l = lines[++i], ls = l.trim();
          if (/^\([^)]*\)$/.test(ls)) { flush(); add('paren', ls); }
          else buf = buf === null ? ls : buf + '\n' + ls;
        }
        flush();
        continue;
      }
      // Action keeps its own line breaks and leading spaces.
      let text = raw.replace(/\s+$/, '').replace(/^(\s*)!/, '$1');
      while (!blank(i + 1) && !/^\s*(?:>|={3,}$|#)/.test(lines[i + 1])) text += '\n' + lines[++i].replace(/\s+$/, '').replace(/^(\s*)!/, '$1');
      if (text.trim()[0] === '~') text = text.replace(/^(\s*)~\s*/gm, '$1');
      add('action', text);
    }
    return { title, blocks, notes, skipped };
  }

  function toFountain(list, opts = {}) {
    const out = [];
    const t = opts.title || {};
    const tp = [['Title', 'title'], ['Credit', 'credit'], ['Author', 'author'], ['Source', 'source'], ['Draft', 'draft'], ['Draft date', 'date'], ['Contact', 'contact'], ['Copyright', 'copyright']]
      .filter(([, k]) => t[k])
      .map(([n, k]) => (/\n/.test(t[k]) ? n + ':\n' + t[k].split('\n').map((l) => '    ' + l.trim()).join('\n') : n + ': ' + t[k]));
    if (tp.length) out.push(tp.join('\n'));
    let speech = null;
    const end = () => { if (speech) { if (speech.length === 1) speech.push('  '); out.push(speech.join('\n')); } speech = null; };
    for (const b of list) {
      const x = (b.x || '').replace(/\s+$/, '');
      if (!x.trim()) continue;
      if (b.t !== 'paren' && b.t !== 'dialogue') end();
      if (b.pb) out.push('===');
      if (b.t === 'character') {
        let c = x.trim().toUpperCase();
        if (!cueLike(c) || /^[!@.>~#=(]/.test(c) || TRANS_RE.test(c) || FHEAD_RE.test(c)) c = '@' + c;
        speech = [c + (b.d ? ' ^' : '')];
      } else if (b.t === 'paren' || b.t === 'dialogue') {
        if (!speech) { out.push('!' + x); continue; }
        const v = b.t === 'paren' ? '(' + x.trim().replace(/^\(|\)$/g, '') + ')' : x.trim().split('\n').map((l) => (l.trim() ? l : '  ')).join('\n');
        speech.push(v);
      } else if (b.t === 'heading') {
        const h = x.trim().replace(/\n+/g, ' ').toUpperCase();
        const n = opts.nums && opts.nums[b.id];
        out.push((FHEAD_RE.test(h) ? '' : '.') + h + (n ? ' #' + n + '#' : ''));
        const syn = opts.scenes && opts.scenes[b.id] && opts.scenes[b.id].syn;
        if (syn) out.push('= ' + syn.replace(/\s*\n\s*/g, ' '));
      } else if (b.t === 'transition') { const v = x.trim().toUpperCase(); out.push(TRANS_RE.test(v) ? v : '> ' + v); }
      else if (b.t === 'act') out.push('> ' + x.trim().toUpperCase() + ' <');
      else {
        const v = b.t === 'shot' ? x.toUpperCase() : x;
        const f = v.trim().split('\n')[0];
        const risky = FHEAD_RE.test(f) || TRANS_RE.test(v.trim()) || /^[.@>~#=!]/.test(f) || (cueLike(f) && /\n/.test(v));
        out.push((risky ? '!' : '') + v.replace(/\n(?=\s*(?:>|={3,}|#|!))/g, '\n!').replace(/\n\s*\n+/g, '\n\n'));
      }
    }
    end();
    return out.join('\n\n') + '\n';
  }

  // ---------- Final Draft (.fdx) ----------
  const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function runs(raw) {
    const p = inline(raw);
    if (!p.st) return [{ text: p.text, st: 0 }];
    const out = [];
    for (let i = 0; i < p.text.length; i++) {
      const l = out[out.length - 1];
      if (l && l.st === p.st[i]) l.text += p.text[i]; else out.push({ text: p.text[i], st: p.st[i] });
    }
    return out.length ? out : [{ text: '', st: 0 }];
  }
  function toFdx(list, opts = {}) {
    const texts = (raw, up) => runs(raw).map((r) => {
      const s = [r.st & B && 'Bold', r.st & I && 'Italic', r.st & U && 'Underline'].filter(Boolean).join('+');
      return '<Text' + (s ? ' Style="' + s + '"' : '') + '>' + xml(up ? r.text.toUpperCase() : r.text) + '</Text>';
    }).join('');
    const para = (b) => {
      const T = TYPES[b.t] || TYPES.action, n = b.t === 'heading' && opts.nums && opts.nums[b.id];
      let x = b.x || '';
      if (b.t === 'paren') x = '(' + x.trim().replace(/^\(|\)$/g, '') + ')';
      return '<Paragraph Type="' + T.fdx + '"' + (n ? ' Number="' + xml(n) + '"' : '') + (b.pb ? ' StartsNewPage="Yes"' : '') + '>' + texts(x, T.up) + '</Paragraph>';
    };
    const body = [];
    for (let i = 0; i < list.length;) {
      const speech = (j) => { const g = [list[j++]]; while (j < list.length && (list[j].t === 'dialogue' || list[j].t === 'paren')) g.push(list[j++]); return [g, j]; };
      if (list[i].t !== 'character') { body.push(para(list[i++])); continue; }
      const [g1, j] = speech(i);
      if (list[j] && list[j].t === 'character' && list[j].d) {
        const [g2, k] = speech(j);
        body.push('<Paragraph><DualDialogue>' + g1.concat(g2).map(para).join('\n') + '</DualDialogue></Paragraph>');
        i = k;
      } else { g1.forEach((b) => body.push(para(b))); i = j; }
    }
    const t = opts.title || {};
    const tp = (s, a) => String(s || '').split('\n').map((l) => '<Paragraph Alignment="' + a + '" Type="Title Page"><Text>' + xml(l) + '</Text></Paragraph>').join('\n');
    const titlePage = t.title ? '\n<TitlePage><Content>\n' + [tp('\n'.repeat(14), 'Center'), tp(t.title, 'Center'), tp('\n', 'Center'), t.author && tp(t.credit || 'Written by', 'Center'), t.author && tp(t.author, 'Center'), t.source && tp(t.source, 'Center'), t.contact && tp('\n'.repeat(12), 'Left'), t.contact && tp(t.contact, 'Left')].filter(Boolean).join('\n') + '\n</Content></TitlePage>' : '';
    return '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="5">\n<Content>\n' + body.join('\n') + '\n</Content>' + titlePage + '\n</FinalDraft>\n';
  }

  function parseFdx(src) {
    const doc = new DOMParser().parseFromString(src, 'text/xml');
    if (doc.querySelector('parsererror') || !doc.querySelector('FinalDraft')) throw new Error('This file is not a readable Final Draft (.fdx) script.');
    const kids = (el, name) => [...el.children].filter((c) => c.nodeName === name);
    const MAP = { 'scene heading': 'heading', action: 'action', character: 'character', parenthetical: 'paren', dialogue: 'dialogue', transition: 'transition', shot: 'shot', general: 'general', 'new act': 'act', 'end of act': 'act', 'cast list': 'general', singing: 'dialogue', lyrics: 'dialogue' };
    const blocks = [];
    const textOf = (p) => kids(p, 'Text').map((t) => {
      let s = t.textContent;
      if (!s.trim()) return s;
      const style = t.getAttribute('Style') || '';
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s.replace(/([*_\\])/g, '\\$1'));
      let core = m[2];
      if (!/\n/.test(core)) {
        const stars = (/Bold/.test(style) ? '**' : '') + (/Italic/.test(style) ? '*' : '');
        core = stars + core + stars;
        if (/Underline/.test(style)) core = '_' + core + '_';
      }
      return m[1] + core + m[3];
    }).join('');
    const read = (p, d) => {
      const dual = kids(p, 'DualDialogue')[0];
      if (dual) { let n = 0; kids(dual, 'Paragraph').forEach((q) => { const c = (q.getAttribute('Type') || '').toLowerCase() === 'character'; if (c) n++; read(q, c && n === 2); }); return; }
      const t = MAP[(p.getAttribute('Type') || 'Action').toLowerCase()] || 'action';
      const x = textOf(p);
      if (!x.trim()) return;
      const b = { t, x: t === 'action' || t === 'general' ? x : x.trim() };
      if (t === 'heading' && p.getAttribute('Number')) b.num = p.getAttribute('Number');
      if (p.getAttribute('StartsNewPage') === 'Yes') b.pb = 1;
      if (d) b.d = 1;
      blocks.push(b);
    };
    const content = kids(doc.documentElement, 'Content')[0];
    if (content) kids(content, 'Paragraph').forEach((p) => read(p));
    const title = {};
    const tp = kids(doc.documentElement, 'TitlePage')[0];
    if (tp) {
      const ls = [...tp.querySelectorAll('Paragraph')].map((p) => [kids(p, 'Text').map((t) => t.textContent).join('').trim(), p.getAttribute('Alignment')]).filter(([s]) => s);
      if (ls.length) title.title = ls[0][0];
      const by = ls.findIndex(([s]) => /\bby$/i.test(s));
      if (by > 0) { title.credit = ls[by][0]; if (ls[by + 1]) title.author = ls[by + 1][0]; }
      const contact = ls.slice(by > 0 ? by + 2 : 1).filter(([, a]) => a !== 'Center').map(([s]) => s);
      if (contact.length) title.contact = contact.join('\n');
    }
    return { title, blocks, notes: [], skipped: [] };
  }

  Object.assign(BL, {
    TYPES, PAPER, REVISIONS, SETTINGS, TITLE_FIELDS, TIMES, settingsOf, inline, plain, wrap, parseHeading, stripKind, charName, blocksOf,
    numberScenes, paginate, derive, eighths, mins, titleLines, parseFountain, toFountain, toFdx, parseFdx, TRANS_RE, HEAD_RE, FHEAD_RE, STYLE: { B, I, U },
  });
})(globalThis.BL = globalThis.BL || {});
