/* Backlot core: ids, order keys, three-way merge, and the project store.
   Plain scripts (no modules, no build) so the app runs from GitHub Pages or a double-clicked file. */
(function (BL) {
  'use strict';

  // ---------- small helpers ----------
  const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  function randomFrom(chars, n) {
    const out = [];
    // Rejection sampling keeps every character equally likely.
    const limit = 256 - (256 % chars.length);
    while (out.length < n) {
      for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
        if (b < limit && out.length < n) out.push(chars[b % chars.length]);
      }
    }
    return out.join('');
  }
  const uid = (n = 12) => randomFrom(ID_CHARS, n);
  // No I, L, O, U, 0 or 1: these codes get read off a projector and typed in.
  const roomCode = () => randomFrom('ABCDEFGHJKMNPQRSTVWXYZ23456789', 12);

  function eq(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return a == b;
    if (typeof a !== 'object' || typeof b !== 'object') return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!eq(a[k], b[k])) return false;
    return true;
  }

  /* The live database drops nulls and empty objects, so the store does as well.
     Otherwise a local copy would never compare equal to its synced twin. */
  function clean(v) {
    if (v === undefined || v === null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'object') return v;
    const out = {};
    let n = 0;
    for (const k of Object.keys(v)) {
      const c = clean(v[k]);
      if (c !== null) { out[k] = c; n++; }
    }
    return n ? out : null;
  }

  // Safe as a database key and stable for a given name.
  const slug = (s) => {
    const k = String(s || '').trim().toUpperCase().replace(/[.#$\[\]\/\s\u0000-\u001f\u007f'’"]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120) || '_';
    return /^\d+$/.test(k) ? 'N' + k : k; // the database turns runs of numeric keys into arrays
  };

  function memo(fn) {
    let args = null, val;
    return function (...a) {
      if (args && a.length === args.length && a.every((x, i) => x === args[i])) return val;
      val = fn(...a); args = a;
      return val;
    };
  }

  // ---------- order keys ----------
  // Items are sorted by string key, so inserting or moving one item changes only that item.
  const D = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const START = 'U0001';

  function increment(a) {
    const ds = a.split('');
    let i = ds.length - 1;
    while (i >= 0) {
      const v = D.indexOf(ds[i]);
      if (v < 61) { ds[i] = D[v + 1]; break; }
      ds[i] = '0'; i--;
    }
    if (i < 0) return null;
    const s = ds.join('');
    // Nothing fits between "x" and "x0", so never hand out a key ending in 0.
    return s.endsWith('0') ? increment(s) : s;
  }

  function midpoint(a, b) {
    if (b !== null) {
      let n = 0;
      while (n < b.length && (a[n] || '0') === b[n]) n++;
      if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
    const da = a ? D.indexOf(a[0]) : 0;
    const db = b !== null && b.length ? D.indexOf(b[0]) : 62;
    if (db - da > 1) return D[Math.floor((da + db) / 2)];
    if (b !== null && b.length > 1) return b[0];
    return D[da] + midpoint(a.slice(1), null);
  }

  /** A key strictly between a and b (either may be null). */
  function between(a, b) {
    a = a || null; b = b || null;
    if (!a && !b) return START;
    if (!a) return midpoint('', b);
    const inc = increment(a);
    if (inc && (!b || inc < b)) return inc;
    if (!b) return a + '00V';
    if (a >= b) return a + '00V'; // duplicate keys; callers repair these through reorder()
    const ext = a + '00V';
    if (ext < b) return ext;
    return midpoint(a, b);
  }

  function keysBetween(a, b, n) {
    const out = [];
    let k = a;
    for (let i = 0; i < n; i++) { k = between(k, b); out.push(k); }
    return out;
  }

  /** Sort a {id: {o}} map into an array of {id, ...entity}; ids break ties the same way on every device. */
  function sorted(map, field = 'o') {
    const arr = [];
    for (const id in map) arr.push(Object.assign({ id }, map[id]));
    arr.sort((x, y) => {
      const a = x[field] || '', b = y[field] || '';
      return a < b ? -1 : a > b ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
    });
    return arr;
  }

  // ---------- three-way text merge ----------
  function trim(a, b) {
    let p = 0;
    const m = Math.min(a.length, b.length);
    while (p < m && a[p] === b[p]) p++;
    let s = 0;
    while (s < m - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    return [p, s];
  }

  const oneHunk = (a, b) => {
    if (a === b) return [];
    const [p, s] = trim(a, b);
    return [{ s: p, e: a.length - s, r: b.slice(p, b.length - s) }];
  };

  /** Word-level edits that turn a into b, as character ranges of a. */
  function wordHunks(a, b) {
    const tok = (t) => t.match(/\w+|\s+|[^\w\s]/g) || [];
    const A = tok(a), B = tok(b);
    const [p, s] = trim(A, B);
    const x = A.slice(p, A.length - s), y = B.slice(p, B.length - s);
    if (x.length * y.length > 400000) return oneHunk(a, b);
    const n = x.length, m = y.length, W = m + 1;
    const L = new Uint32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      L[i * W + j] = x[i] === y[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    }
    const out = [];
    let pos = A.slice(0, p).join('').length, i = 0, j = 0, cur = null;
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) { pos += x[i].length; i++; j++; cur = null; continue; }
      if (!cur) { cur = { s: pos, e: pos, r: '' }; out.push(cur); }
      if (j >= m || (i < n && L[(i + 1) * W + j] >= L[i * W + j + 1])) { pos += x[i].length; cur.e = pos; i++; }
      else { cur.r += y[j]; j++; }
    }
    return out;
  }

  const disjoint = (x, y) => x.e < y.s || y.e < x.s || (x.e === y.s && x.s !== y.e) || (y.e === x.s && y.s !== x.e);

  function applyHunks(base, hunks) {
    hunks = hunks.slice().sort((x, y) => x.s - y.s || x.e - y.e || (x.who - y.who));
    let out = '', at = 0;
    for (const h of hunks) { out += base.slice(at, h.s) + h.r; at = h.e; }
    return out + base.slice(at);
  }

  function merge3(base, mine, theirs) {
    if (mine === theirs || base === theirs) return mine;
    if (base === mine) return theirs;
    for (const diff of [oneHunk, wordHunks]) {
      const M = diff(base, mine).map((h) => Object.assign(h, { who: 1 }));
      const T = diff(base, theirs).map((h) => Object.assign(h, { who: 0 }));
      const rest = [];
      let clash = false;
      for (const t of T) {
        const hit = M.filter((m) => !disjoint(m, t));
        if (!hit.length) { rest.push(t); continue; }
        // Both typed at the same spot without deleting anything: keep both.
        if (hit.length === 1 && hit[0].s === hit[0].e && t.s === t.e) {
          if (hit[0].r !== t.r) rest.push(t);
          continue;
        }
        clash = true; // both rewrote the same words, so mine wins there and the rest still merges
      }
      if (clash && diff === oneHunk) continue;
      return applyHunks(base, M.concat(rest));
    }
    return mine;
  }

  /** Merge two edited copies of an entity. For a field both sides changed, long text merges and anything else keeps mine. */
  const PROSE = new Set(['x', 'notes', 'desc', 'syn', 'bio', 'text', 'addr', 'contact', 'park', 'weather']);
  function mergeEntity(base, mine, theirs) {
    base = base || {}; mine = mine || {}; theirs = theirs || {};
    const out = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const b = base[k], m = mine[k], t = theirs[k];
      let v;
      if (eq(m, b)) v = t;
      else if (eq(t, b)) v = m;
      else if (typeof m === 'string' && typeof t === 'string' && PROSE.has(k)) v = merge3(typeof b === 'string' ? b : '', m, t);
      else if (m && t && typeof m === 'object' && typeof t === 'object') v = mergeEntity(typeof b === 'object' ? b : {}, m, t);
      else v = m;
      if (v !== undefined) out[k] = v;
    }
    return clean(out);
  }

  /** Where a caret at `off` in `a` belongs once the text has become `b`. */
  function mapOffset(a, b, off) {
    if (a === b) return off;
    const [p, s] = trim(a, b);
    if (off <= p) return off;
    if (off >= a.length - s) return b.length - (a.length - off);
    return Math.min(off, b.length - s);
  }

  // ---------- store ----------
  const COLLS = ['meta', 'blocks', 'scenes', 'elements', 'chars', 'shots', 'frames', 'locations', 'photos', 'sets', 'contacts', 'days', 'comments', 'versions'];

  class Store {
    constructor(state) {
      this.state = {};
      for (const c of COLLS) this.state[c] = Object.assign({}, (state && state[c]) || {});
      this.listeners = new Set();
      this.undoStack = []; this.redoStack = [];
      this.open = null;
      this.canWrite = () => true;
      this.onRefused = null;
    }
    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(changes, origin) { for (const fn of [...this.listeners]) fn(changes, origin); }
    get(c, id) { return this.state[c][id] || null; }

    _set(c, id, val) {
      const before = this.state[c][id] || null;
      if (eq(before, val)) return null;
      // Collections are replaced, never mutated, so derived data can be memoised by identity.
      const next = Object.assign({}, this.state[c]);
      if (val === null) delete next[id]; else next[id] = val;
      this.state[c] = next;
      return { c, id, before, after: val };
    }

    /** Group changes into one undo step. `merge` joins runs of typing in the same place. */
    tx(fn, opts = {}) {
      if (this.open) return fn();
      this.open = [];
      let result, changes;
      try { result = fn(); } finally { changes = this.open; this.open = null; }
      if (changes.length) {
        if (!opts.noUndo) this._remember(changes, opts);
        this.emit(changes, 'local');
      }
      return result;
    }
    _remember(changes, opts) {
      const now = Date.now(), last = this.undoStack[this.undoStack.length - 1];
      if (opts.merge && last && last.merge === opts.merge && now - last.at < 1200 && !this.redoStack.length && last.changes.length === 1 && changes.length === 1) {
        last.changes[0].after = changes[0].after; last.at = now;
      } else {
        this.undoStack.push({ changes: changes.map((c) => Object.assign({}, c)), merge: opts.merge, at: now });
        if (this.undoStack.length > 400) this.undoStack.shift();
      }
      this.redoStack = [];
    }
    put(c, id, val) {
      if (!this.canWrite(c)) { if (this.onRefused) this.onRefused(c); return; }
      if (!this.open) return this.tx(() => this.put(c, id, val));
      const ch = this._set(c, id, clean(val));
      if (ch) this.open.push(ch);
    }
    patch(c, id, fields) { this.put(c, id, Object.assign({}, this.state[c][id], fields)); }
    del(c, id) { this.put(c, id, null); }

    _step(from, to, undoing) {
      const entry = from.pop();
      if (!entry) return null;
      const list = undoing ? entry.changes.slice().reverse() : entry.changes;
      const changes = [];
      for (const ch of list) {
        const target = undoing ? ch.before : ch.after, source = undoing ? ch.after : ch.before;
        const cur = this.state[ch.c][ch.id] || null;
        let next;
        if (target === null || source === null) next = target;
        else if (cur === null) next = null; // someone else has deleted it since
        else next = mergeEntity(source, target, cur); // undo my part, keep what others changed
        const done = this._set(ch.c, ch.id, next);
        if (done) changes.push(done);
      }
      to.push(entry);
      if (changes.length) this.emit(changes, 'local');
      return entry;
    }
    undo() { return this._step(this.undoStack, this.redoStack, true); }
    redo() { return this._step(this.redoStack, this.undoStack, false); }

    /** Apply changes that came from elsewhere: no undo step, no echo back out. */
    remote(list) {
      const changes = [];
      for (const { c, id, val } of list) {
        if (!this.state[c]) continue;
        const ch = this._set(c, id, clean(val));
        if (ch) changes.push(ch);
      }
      if (changes.length) this.emit(changes, 'remote');
    }
  }

  Object.assign(BL, { uid, roomCode, eq, clean, slug, memo, between, keysBetween, sorted, merge3, mergeEntity, mapOffset, wordHunks, Store, COLLS });
})(globalThis.BL = globalThis.BL || {});
