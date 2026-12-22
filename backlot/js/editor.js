/* The writing surface. One contenteditable holds every block; the store is the source of truth and the page is patched to match.
   Plain typing is left to the browser (spellcheck, autocorrect and phone keyboards keep working); anything structural is done on the model. */
(function (BL) {
  'use strict';
  const { inline, TYPES, between } = BL;
  const NEXT = { heading: 'action', action: 'action', character: 'dialogue', paren: 'dialogue', dialogue: 'character', transition: 'heading', shot: 'action', act: 'heading', general: 'general' };
  const EMPTY_ENTER = { action: 'heading', heading: 'action', character: 'action', paren: 'dialogue', dialogue: 'action', transition: 'heading', shot: 'action', act: 'action', general: 'action' };
  const TAB_CYCLE = ['action', 'character', 'transition', 'heading'];
  const ORDER = ['heading', 'action', 'character', 'paren', 'dialogue', 'transition', 'shot', 'act', 'general'];
  const EXTS = ['(V.O.)', '(O.S.)', '(O.C.)', '(PRE-LAP)', "(CONT'D)"];
  const TRANS = ['CUT TO:', 'DISSOLVE TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'FADE OUT.', 'FADE TO BLACK.', 'INTERCUT WITH:'];
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || '');

  class Editor {
    constructor(host, project, hooks) {
      this.p = project; this.s = project.store; this.hooks = hooks || {};
      this.els = new Map(); this.cur = null; this.composing = false; this.sug = null;
      host.innerHTML = '<div class="paper"><div class="ed" role="textbox" aria-multiline="true" aria-label="Script" spellcheck="true" autocapitalize="sentences"></div><div class="over"></div><div class="sug" role="listbox" hidden></div></div>';
      this.paper = host.firstChild; [this.ed, this.over, this.box] = this.paper.children;
      this.ed.contentEditable = project.canEdit ? 'true' : 'false';
      const on = (t, ev, f) => { t.addEventListener(ev, f); this.offs.push(() => t.removeEventListener(ev, f)); };
      this.offs = [];
      on(this.ed, 'beforeinput', (e) => this.beforeInput(e));
      on(this.ed, 'input', () => { if (!this.composing) this.readBack(); });
      on(this.ed, 'keydown', (e) => this.keydown(e));
      on(this.ed, 'compositionstart', () => { const s = this.sel(); if (s && s.a.id !== s.b.id) this.cmd(() => this.deleteRange(s)); this.composing = true; this.compBase = this.cur && this.text(this.cur); });
      on(this.ed, 'compositionend', () => { this.composing = false; this.endComposition(); });
      on(this.ed, 'copy', (e) => this.copy(e, false));
      on(this.ed, 'cut', (e) => this.copy(e, true));
      on(this.ed, 'paste', (e) => { e.preventDefault(); this.paste(e.clipboardData); });
      on(this.ed, 'drop', (e) => e.preventDefault());
      on(this.ed, 'dragstart', (e) => e.preventDefault());
      on(this.ed, 'blur', () => setTimeout(() => { if (document.activeElement !== this.ed) this.hideSug(); }, 150));
      on(document, 'selectionchange', () => this.selChanged());
      this.offs.push(this.s.on((ch, origin) => this.storeChanged(ch, origin)));
      this.ro = new ResizeObserver(() => this.queueOverlay()); this.ro.observe(this.ed);
      this.sync(); this.decorate();
    }
    destroy() { this.offs.forEach((f) => f()); this.ro.disconnect(); clearTimeout(this.dt); cancelAnimationFrame(this.of); }

    // ---------- model access ----------
    get list() { return BL.blocksOf(this.s.state.blocks); }
    block(id) { return this.s.get('blocks', id); }
    text(id) { const b = this.block(id); return b ? b.x || '' : ''; }
    index(id) { return this.list.findIndex((b) => b.id === id); }
    neighbour(id, d) { return this.list[this.index(id) + d] || null; }
    get rev() { const st = BL.settingsOf(this.s.state); return st.revOn && st.rev ? st.rev : null; }
    /** All edits to words go through here so revision marks are never missed. */
    edit(id, fields) { const r = this.rev; this.s.patch('blocks', id, r ? Object.assign({ r }, fields) : fields); }
    insertAfter(id, items) {
      const list = this.list, i = id ? list.findIndex((b) => b.id === id) : -1;
      let a = i >= 0 ? list[i].o : null, b = list[i + 1] ? list[i + 1].o : null;
      if (a && b && a >= b) { // two people inserted at the same spot at the same moment: spread the tied keys out
        let j = i + 1; while (list[j] && list[j].o <= a) j++;
        const ks = BL.keysBetween(a, list[j] ? list[j].o : null, j - i - 1);
        for (let k = i + 1; k < j; k++) this.s.patch('blocks', list[k].id, { o: ks[k - i - 1] });
        b = ks[0];
      }
      const keys = BL.keysBetween(a, b, items.length), r = this.rev;
      return items.map((it, k) => { const nid = BL.uid(); this.s.put('blocks', nid, Object.assign({}, it, { o: keys[k], r: r || it.r })); return nid; });
    }

    // ---------- page <-> model ----------
    write(el, raw) {
      const p = inline(raw);
      el.textContent = '';
      if (!p.hide) { if (raw) el.append(raw); } else {
        for (let i = 0; i < raw.length;) {
          let j = i + 1;
          while (j < raw.length && p.hide[j] === p.hide[i] && p.rawSt[j] === p.rawSt[i]) j++;
          const st = p.rawSt[i], t = raw.slice(i, j);
          if (p.hide[i] || st) {
            const s = document.createElement('span');
            s.className = p.hide[i] ? 'mk' : (st & 1 ? 'sb ' : '') + (st & 2 ? 'si ' : '') + (st & 4 ? 'su' : '');
            s.textContent = t; el.append(s);
          } else el.append(t);
          i = j;
        }
      }
      if (!raw || raw.endsWith('\n')) el.append(document.createElement('br'));
      el._x = raw; el._styled = !!p.hide;
    }
    readText(el) { return el.textContent.replace(/\u00a0/g, ' ').replace(/[\r\u200b]/g, ''); }
    /** Bring the page in line with the model, touching only what differs. */
    sync() {
      const list = this.list, live = new Set(list.map((b) => b.id));
      for (const [id, el] of this.els) if (!live.has(id)) { el.remove(); this.els.delete(id); }
      let node = this.ed.firstChild;
      while (node && !(node.dataset && live.has(node.dataset.id) && this.els.get(node.dataset.id) === node)) { const n = node.nextSibling; node.remove(); node = n; }
      for (const b of list) {
        let el = this.els.get(b.id);
        if (!el) { el = document.createElement('div'); el.dataset.id = b.id; this.els.set(b.id, el); }
        if (el !== node) this.ed.insertBefore(el, node); else {
          node = node.nextSibling;
          while (node && this.els.get(node.dataset && node.dataset.id) !== node) { const n = node.nextSibling; node.remove(); node = n; }
        }
        const cls = 'b t-' + (TYPES[b.t] ? b.t : 'action') + (b.r && b.r === this.showRev ? ' rev' : '') + (b.d ? ' dual' : '') + (b.pb ? ' newpage' : '') + (b.id === this.cur ? ' cur' : '');
        if (el.className !== cls) el.className = cls;
        if (el._x !== (b.x || '') && !(this.composing && b.id === this.cur)) this.write(el, b.x || '');
      }
    }
    storeChanged(changes, origin) {
      if (!changes.some((c) => c.c === 'blocks' || c.c === 'meta' || c.c === 'scenes')) { if (changes.some((c) => c.c === 'comments')) this.queueOverlay(); return; }
      const st = BL.settingsOf(this.s.state); this.showRev = st.rev || 0;
      const focused = document.activeElement === this.ed, sel = focused && !this.inCmd && !this.composing ? this.sel() : null;
      const before = sel && { a: (this.els.get(sel.a.id) || {})._x, b: (this.els.get(sel.b.id) || {})._x };
      // Scrolling must not jump when a collaborator adds lines above the ones on screen.
      const sc = this.hooks.scroller && this.hooks.scroller();
      const anchor = origin === 'remote' && sc ? this.anchor(sc) : null;
      this.sync();
      if (sel) {
        const fix = (pt, old) => (this.block(pt.id) ? { id: pt.id, off: BL.mapOffset(old || '', this.text(pt.id), pt.off) } : null);
        const a = fix(sel.a, before.a), b = fix(sel.b, before.b), now = this.sel();
        if (a && b && !(now && now.a.id === a.id && now.a.off === a.off && now.b.id === b.id && now.b.off === b.off)) this.select(a, b);
      }
      if (anchor && anchor.el.isConnected) sc.scrollTop += anchor.el.getBoundingClientRect().top - anchor.top;
      this.queueDecorate();
    }
    anchor(sc) { const top = sc.getBoundingClientRect().top; for (const el of this.ed.children) { const r = el.getBoundingClientRect(); if (r.bottom > top) return { el, top: r.top }; } return null; }

    // ---------- selection ----------
    point(node, off) {
      if (node === this.ed) { const c = this.ed.childNodes[off]; if (c && c.dataset) return { id: c.dataset.id, off: 0 }; const l = this.ed.lastChild; return l && l.dataset ? { id: l.dataset.id, off: this.readText(l).length } : null; }
      const el = (node.nodeType === 1 ? node : node.parentElement).closest('.b');
      if (!el || !this.ed.contains(el)) return null;
      const r = document.createRange(); r.setStart(el, 0); r.setEnd(node, off);
      return { id: el.dataset.id, off: Math.min(r.toString().length, el.textContent.length) };
    }
    sel() {
      const s = getSelection();
      if (!s.rangeCount || !this.ed.contains(s.anchorNode) || !this.ed.contains(s.focusNode)) return null;
      const r = s.getRangeAt(0), a = this.point(r.startContainer, r.startOffset), b = this.point(r.endContainer, r.endOffset);
      return a && b ? { a, b, collapsed: a.id === b.id && a.off === b.off } : null;
    }
    domPoint({ id, off }) {
      const el = this.els.get(id);
      if (!el) return null;
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n, last = null;
      while ((n = w.nextNode())) { if (off <= n.length) return [n, off]; off -= n.length; last = n; }
      return last ? [last, last.length] : [el, 0];
    }
    select(a, b) {
      b = b || a;
      const x = this.domPoint(a), y = this.domPoint(b);
      if (!x || !y) return;
      if (document.activeElement !== this.ed) this.ed.focus({ preventScroll: true });
      getSelection().setBaseAndExtent(x[0], x[1], y[0], y[1]);
      this.selChanged();
    }
    caret(id, off) { this.select({ id, off: Math.max(0, Math.min(off, this.text(id).length)) }); this.reveal(id); }
    reveal(id, centre) {
      const el = this.els.get(id), sc = this.hooks.scroller && this.hooks.scroller();
      if (!el || !sc) return;
      const r = el.getBoundingClientRect(), v = sc.getBoundingClientRect(), pad = 70;
      if (centre) sc.scrollTop += r.top - v.top - v.height * 0.3;
      else if (r.bottom > v.bottom - pad) sc.scrollTop += Math.min(r.bottom - v.bottom + pad, r.top - v.top - 10);
      else if (r.top < v.top + 10) sc.scrollTop += r.top - v.top - pad;
    }
    selChanged() {
      const s = this.sel();
      const id = s ? s.a.id : null;
      if (!s) return;
      this.last = s;
      if (id === this.cur) return;
      const old = this.els.get(this.cur); if (old) old.classList.remove('cur');
      const el = this.els.get(id); if (el) el.classList.add('cur');
      this.cur = id;
      this.hideSug();
      if (this.hooks.onCursor) this.hooks.onCursor(id);
    }

    // ---------- commands ----------
    /** Run model edits as one undo step, then place the caret where fn says. */
    cmd(fn, opts) {
      if (!this.p.canEdit) { this.s.onRefused(); return; }
      let at;
      this.inCmd = true;
      try { this.s.tx(() => { at = fn(); }, opts); } finally { this.inCmd = false; }
      if (at) { if (at.b) this.select(at.a, at.b); else this.caret(at.id, at.off); }
      return at;
    }
    normal(s) {
      // A selection that stops at the very start of a block does not include that block.
      if (s.a.id !== s.b.id && s.b.off === 0) { const p = this.neighbour(s.b.id, -1); s = { a: s.a, b: { id: p.id, off: this.text(p.id).length } }; }
      return s;
    }
    deleteRange(s) {
      s = this.normal(s);
      const { a, b } = s, A = this.block(a.id), B = this.block(b.id);
      if (a.id === b.id) { this.edit(a.id, { x: (A.x || '').slice(0, a.off) + (A.x || '').slice(b.off) }); return a; }
      const list = this.list, i = this.index(a.id), j = this.index(b.id), tail = (B.x || '').slice(b.off);
      this.edit(a.id, { x: (A.x || '').slice(0, a.off) + tail, t: a.off === 0 && tail ? B.t : A.t });
      for (let k = i + 1; k <= j; k++) this.s.del('blocks', list[k].id);
      return a;
    }
    insertText(s, t) { const a = this.deleteRange(s), x = this.text(a.id); this.edit(a.id, { x: x.slice(0, a.off) + t + x.slice(a.off) }); return { id: a.id, off: a.off + t.length }; }

    beforeInput(e) {
      if (this.composing || e.isComposing) return;
      const s = this.sel(), t = e.inputType;
      if (!s) { e.preventDefault(); return; }
      const stop = (fn, o) => { e.preventDefault(); this.cmd(fn, o); this.suggest(); };
      if (t === 'historyUndo' || t === 'historyRedo') { e.preventDefault(); this.undo(t === 'historyRedo'); return; }
      if (t === 'insertParagraph') { stop(() => this.enter(s)); return; }
      if (t === 'insertLineBreak') { stop(() => this.insertText(s, '\n')); return; }
      if (/^format(Bold|Italic|Underline)$/.test(t)) { e.preventDefault(); this.toggle({ Bold: '**', Italic: '*', Underline: '_' }[t.slice(6)]); return; }
      if (t.startsWith('format') || t === 'insertFromDrop' || t === 'deleteByDrag' || t === 'insertHorizontalRule' || /List$/.test(t)) { e.preventDefault(); return; }
      if (t === 'insertFromPaste' || t === 'insertFromYank') { e.preventDefault(); return; }
      if (s.a.id !== s.b.id) {
        if (t.startsWith('delete')) stop(() => this.deleteRange(s));
        else { const d = e.data || (e.dataTransfer && e.dataTransfer.getData('text/plain')) || ''; stop(() => this.insertText(s, d)); }
        return;
      }
      if (t.startsWith('delete') && s.collapsed) {
        const x = this.text(s.a.id);
        if (/Backward$/.test(t) && s.a.off === 0) { stop(() => this.joinBack(s.a.id)); return; }
        if (/Forward$/.test(t) && s.a.off >= x.length) { const n = this.neighbour(s.a.id, 1); stop(() => (n ? (x ? this.joinBack(n.id) : (this.s.del('blocks', s.a.id), { id: n.id, off: 0 })) : null)); return; }
        if (x === '()' && s.a.off === 1) { stop(() => { this.edit(s.a.id, { x: '', t: 'dialogue' }); return s.a; }); return; }
      }
      // Otherwise the browser edits the text and readBack() copies the result into the model.
    }
    readBack() {
      const s = this.sel();
      if (!s) { this.els.forEach((el, id) => { if (this.block(id) && this.readText(el) !== this.text(id)) el._x = null; }); this.sync(); return; }
      const id = s.a.id, el = this.els.get(id), x = el && this.readText(el);
      if (!el || !this.block(id)) { this.sync(); return; }
      if (x === this.text(id)) { this.suggest(); return; }
      const b = this.block(id);
      // Typing "int. " in an action line starts a scene; "(" in an empty speech starts a parenthetical.
      if (b.t === 'action' && /^(int|ext|est|i\/e|int\.?\/ext|ext\.?\/int)\. $/i.test(x)) { this.cmd(() => { this.edit(id, { x, t: 'heading' }); return s.a; }); this.suggest(); return; }
      if (b.t === 'dialogue' && x === '(') { this.cmd(() => { this.edit(id, { x: '()', t: 'paren' }); return { id, off: 1 }; }); return; }
      const styled = el._styled || inline(x).hide;
      if (!styled) el._x = x;
      // The browser can leave stray elements behind; rebuild the line if it did.
      const tidy = !styled && [...el.childNodes].every((n) => n.nodeType === 3 || n.nodeName === 'BR') && x && !x.endsWith('\n');
      if (!tidy) el._x = null;
      this.inCmd = true;
      try { this.s.tx(() => this.edit(id, { x }), { merge: 'type:' + id }); } finally { this.inCmd = false; }
      if (!this.p.canEdit) { el._x = null; this.sync(); }
      if (!tidy) this.select({ id, off: Math.min(s.a.off, x.length) });
      this.suggest();
    }
    endComposition() {
      const id = this.cur, el = this.els.get(id);
      if (!el || !this.block(id)) { this.sync(); return; }
      const typed = this.readText(el), model = this.text(id), base = this.compBase === null || this.compBase === undefined ? model : this.compBase;
      const x = BL.merge3(base, typed, model), s = this.sel();
      el._x = null;
      this.inCmd = true;
      try { this.s.tx(() => this.edit(id, { x }), { merge: 'type:' + id }); } finally { this.inCmd = false; }
      this.sync();
      if (s) this.select({ id, off: BL.mapOffset(typed, x, s.a.off) });
      this.readBackChecks(id);
      this.suggest();
    }
    readBackChecks(id) { // phone keyboards type through composition, so the automatic types apply here too
      const b = this.block(id);
      if (b && b.t === 'action' && /^(int|ext|est|i\/e)\. $/i.test(b.x || '')) this.cmd(() => { this.edit(id, { t: 'heading' }); return { id, off: b.x.length }; });
    }

    enter(s) {
      if (!s.collapsed) s = { a: this.deleteRange(s) };
      const { id, off } = s.a, b = this.block(id), x = b.x || '';
      if (!x.trim()) { this.edit(id, { t: EMPTY_ENTER[b.t] || 'action', x: '', d: null }); return { id, off: 0 }; }
      const end = off >= x.length || (b.t === 'paren' && off >= x.length - 1 && x.endsWith(')'));
      if (end) {
        if (b.t === 'action' && BL.TRANS_RE.test(x.trim())) { this.edit(id, { t: 'transition' }); return { id: this.insertAfter(id, [{ t: 'heading', x: '' }])[0], off: 0 }; }
        const n = this.neighbour(id, 1), t = NEXT[b.t] || 'action';
        if (n && n.t === t && !(n.x || '').trim()) return { id: n.id, off: 0 };
        return { id: this.insertAfter(id, [{ t, x: '' }])[0], off: 0 };
      }
      if (off === 0) {
        const p = this.neighbour(id, -1);
        this.insertAfter(p ? p.id : null, [{ t: b.t === 'dialogue' || b.t === 'paren' ? 'action' : b.t, x: '' }]);
        return { id, off: 0 };
      }
      const t = b.t === 'character' || b.t === 'paren' ? 'dialogue' : b.t === 'heading' || b.t === 'transition' ? 'action' : b.t;
      this.edit(id, { x: x.slice(0, off).replace(/ +$/, '') });
      return { id: this.insertAfter(id, [{ t, x: x.slice(off).replace(/^ +/, '') }])[0], off: 0 };
    }
    joinBack(id) {
      const b = this.block(id), p = this.neighbour(id, -1);
      if (!p) { if (!(b.x || '') && b.t !== 'action') this.edit(id, { t: 'action' }); return { id, off: 0 }; }
      if (!(p.x || '')) { this.s.del('blocks', p.id); return { id, off: 0 }; }
      const at = p.x.length;
      if (b.x) this.edit(p.id, { x: p.x + b.x });
      this.s.del('blocks', id);
      return { id: p.id, off: at };
    }
    tab(back) {
      const s = this.last && this.sel();
      if (!s) return;
      const { id, off } = s.a, b = this.block(id), x = b.x || '';
      if (back || !x.trim()) {
        if (b.t === 'dialogue' && !back) { this.edit(id, { t: 'paren', x: '()' }); return { id, off: 1 }; }
        const i = TAB_CYCLE.indexOf(b.t), n = TAB_CYCLE.length;
        const t = i < 0 ? (back ? 'character' : 'dialogue') : TAB_CYCLE[(i + (back ? n - 1 : 1)) % n];
        this.edit(id, { t }); return { id, off };
      }
      if (b.t === 'heading') { // jump to the next part of the heading
        const h = BL.parseHeading(x);
        if (!h.time && h.loc && off >= x.length) { this.edit(id, { x: x.replace(/[\s-]*$/, '') + ' - ' }); return { id, off: x.replace(/[\s-]*$/, '').length + 3 }; }
        return { id: this.insertAfter(id, [{ t: 'action', x: '' }])[0], off: 0 };
      }
      if (b.t === 'action') return { id: this.insertAfter(id, [{ t: 'character', x: '' }])[0], off: 0 };
      if (b.t === 'paren') { const n = this.neighbour(id, 1); if (n && n.t === 'dialogue') return { id: n.id, off: 0 }; return { id: this.insertAfter(id, [{ t: 'dialogue', x: '' }])[0], off: 0 }; }
      if (b.t === 'character') return { id: this.insertAfter(id, [{ t: 'paren', x: '()' }])[0], off: 1 };
      if (b.t === 'dialogue') {
        const items = [{ t: 'paren', x: '()' }], rest = x.slice(off).trim();
        if (rest) items.push({ t: 'dialogue', x: rest });
        if (off === 0) { const p = this.neighbour(id, -1); return { id: this.insertAfter(p ? p.id : null, items.slice(0, 1))[0], off: 1 }; }
        this.edit(id, { x: x.slice(0, off).trimEnd() });
        return { id: this.insertAfter(id, items)[0], off: 1 };
      }
      return { id: this.insertAfter(id, [{ t: 'action', x: '' }])[0], off: 0 };
    }
    keydown(e) {
      if (e.isComposing) return;
      if (this.sug) {
        const n = this.sug.items.length;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.sug.i = e.key === 'ArrowDown' ? (this.sug.i + 1) % n : (this.sug.i <= 0 ? n : this.sug.i) - 1; this.drawSug(); return; }
        if (e.key === 'Escape') { e.preventDefault(); this.hideSug(); return; }
        if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && this.sug.i >= 0) { e.preventDefault(); this.accept(this.sug.items[this.sug.i], e.key === 'Enter'); return; }
      }
      const mod = mac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
      if (e.key === 'Escape') { this.ed.blur(); return; }
      if (e.key === 'Tab') { e.preventDefault(); this.cmd(() => this.tab(e.shiftKey)); this.suggest(); return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)) { e.preventDefault(); this.setType(ORDER[+e.code[5] - 1]); return; }
      if (!mod || e.altKey) return;
      if (k === 'z') { e.preventDefault(); this.undo(e.shiftKey); }
      else if (k === 'y') { e.preventDefault(); this.undo(true); }
      else if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); this.toggle({ b: '**', i: '*', u: '_' }[k]); }
      else if (e.key === 'Enter') { e.preventDefault(); this.pageStart(); }
    }
    undo(redo) {
      if (!this.p.canEdit) { this.s.onRefused(); return; }
      const before = this.s.state.blocks;
      this.inCmd = true;
      let entry;
      try { entry = redo ? this.s.redo() : this.s.undo(); } finally { this.inCmd = false; }
      if (!entry) return;
      const now = this.s.state.blocks;
      const hit = entry.changes.filter((c) => c.c === 'blocks' && now[c.id]).find((c) => !before[c.id] || before[c.id].x !== now[c.id].x) || entry.changes.find((c) => c.c === 'blocks' && now[c.id]);
      if (hit) {
        const a = (before[hit.id] && before[hit.id].x) || '', b = now[hit.id].x || '';
        this.caret(hit.id, before[hit.id] ? BL.mapOffset(a, b, a.length - [...a].reverse().findIndex((ch, i) => ch !== b[b.length - 1 - i])) : b.length);
      } else if (this.cur && !now[this.cur]) { const l = this.list, c = l[l.length - 1]; if (c) this.caret(c.id, (c.x || '').length); }
      this.hideSug();
    }
    /** Blocks touched by the selection (or the last known one when focus is on the toolbar). */
    picked() {
      let s = this.sel() || this.last;
      if (!s || !this.block(s.a.id) || !this.block(s.b.id)) return [];
      s = this.normal(s);
      return this.list.slice(this.index(s.a.id), this.index(s.b.id) + 1);
    }
    setType(t) {
      const bs = this.picked(), s = this.sel() || this.last;
      if (!bs.length) return;
      this.cmd(() => {
        for (const b of bs) {
          const f = { t };
          if (t === 'paren' && !/^\s*\(/.test(b.x || '')) f.x = '(' + (b.x || '') + ')';
          if (b.t === 'paren' && t !== 'paren') f.x = (b.x || '').trim().replace(/^\(|\)$/g, '');
          if (t !== 'character') f.d = null;
          this.edit(b.id, f);
        }
        if (bs.length > 1) return { a: s.a, b: s.b };
        const len = this.text(bs[0].id).length;
        return { id: bs[0].id, off: t === 'paren' && bs[0].t !== 'paren' ? Math.max(1, len - 1) : Math.min(s.a.off, len) };
      });
      this.suggest();
    }
    toggle(m) {
      const s = this.sel();
      if (!s || s.a.id !== s.b.id) { if (s) BL.ui.toast('Select words within one paragraph to style them.'); return; }
      const { id } = s.a, x = this.text(id), n = m.length;
      let a = s.a.off, b = s.b.off;
      while (a < b && x[a] === ' ') a++;
      while (b > a && x[b - 1] === ' ') b--;
      const flank = (i, j) => x.slice(i - n, i) === m && x.slice(j, j + n) === m && (m !== '*' || (x[i - 2] !== '*' && x[j + 1] !== '*') || (x.slice(i - 3, i) === '***' && x.slice(j, j + 3) === '***'));
      this.cmd(() => {
        if (flank(a, b)) { this.edit(id, { x: x.slice(0, a - n) + x.slice(a, b) + x.slice(b + n) }); return { a: { id, off: a - n }, b: { id, off: b - n } }; }
        if (b - a > 2 * n && flank(a + n, b - n)) { this.edit(id, { x: x.slice(0, a) + x.slice(a + n, b - n) + x.slice(b) }); return { a: { id, off: a }, b: { id, off: b - 2 * n } }; }
        this.edit(id, { x: x.slice(0, a) + m + x.slice(a, b) + m + x.slice(b) });
        return { a: { id, off: a + n }, b: { id, off: b + n } };
      });
    }
    pageStart() { const b = this.picked()[0]; if (b) this.cmd(() => { this.s.patch('blocks', b.id, { pb: b.pb ? null : 1 }); }); }
    dual() {
      let b = this.picked()[0];
      const list = this.list;
      let i = b ? this.index(b.id) : -1;
      while (i >= 0 && (list[i].t === 'dialogue' || list[i].t === 'paren')) i--;
      if (i < 0 || list[i].t !== 'character') { BL.ui.toast('Put the cursor in the second of two speeches, then choose dual dialogue.'); return; }
      let j = i - 1;
      while (j >= 0 && (list[j].t === 'dialogue' || list[j].t === 'paren')) j--;
      if (!list[i].d && (j < 0 || j === i - 1 || list[j].t !== 'character')) { BL.ui.toast('Dual dialogue needs another speech directly above this one.'); return; }
      this.cmd(() => { this.edit(list[i].id, { d: list[i].d ? null : 1 }); });
      BL.ui.toast(list[i].d ? 'Dual dialogue removed.' : 'These two speeches now print side by side.');
    }

    // ---------- clipboard ----------
    slice(s) {
      s = this.normal(s);
      const list = this.list, i = this.index(s.a.id), j = this.index(s.b.id);
      return list.slice(i, j + 1).map((b, k, arr) => { let x = b.x || ''; if (k === arr.length - 1) x = x.slice(0, s.b.off); if (k === 0) x = x.slice(s.a.off); return { t: b.t, x, d: b.d }; });
    }
    copy(e, cut) {
      const s = this.sel();
      if (!s || s.collapsed) return;
      e.preventDefault();
      const part = this.slice(s);
      e.clipboardData.setData('text/plain', part.length === 1 ? part[0].x : BL.toFountain(part).trimEnd());
      if (part.length > 1) e.clipboardData.setData('application/x-backlot', JSON.stringify(part));
      if (cut) this.cmd(() => this.deleteRange(s));
    }
    paste(data) {
      const s = this.sel();
      if (!s || !data) return;
      let parts = null;
      try { parts = JSON.parse(data.getData('application/x-backlot')); } catch { /* plain text */ }
      const text = data.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
      if (!parts) {
        if (!text) return;
        const lines = text.trim();
        if (!/\n/.test(lines)) { this.cmd(() => this.insertText(s, text.replace(/\n/g, ''))); this.suggest(); return; }
        parts = BL.parseFountain('\n' + text).blocks.map(({ t, x, d }) => ({ t, x, d }));
        if (parts.length < 2) { this.cmd(() => this.insertText(s, lines)); return; }
      }
      this.cmd(() => {
        const at = this.deleteRange(s), x = this.text(at.id), b = this.block(at.id), tail = x.slice(at.off);
        const items = parts.filter((q) => TYPES[q.t]).map((q) => ({ t: q.t, x: String(q.x || ''), d: q.d ? 1 : null }));
        const n = items.length;
        if (tail.trim()) items.push({ t: b.t, x: tail.trimStart() });
        this.edit(at.id, { x: x.slice(0, at.off) });
        const ids = this.insertAfter(at.id, items);
        if (!x.slice(0, at.off).trim()) this.s.del('blocks', at.id);
        return { id: ids[n - 1], off: this.text(ids[n - 1]).length };
      });
    }

    // ---------- suggestions ----------
    suggest() {
      const s = this.sel();
      if (!s || !s.collapsed || !this.p.canEdit) { this.hideSug(); return; }
      const id = s.a.id, b = this.block(id), x = (b && b.x) || '';
      if (!b || s.a.off < x.length) { this.hideSug(); return; }
      const D = BL.derive(this.s.state), up = x.toUpperCase();
      let items = [], base = '', done = false;
      const from = (arr, q) => arr.filter((v) => v.startsWith(q) && v !== q);
      if (b.t === 'character') {
        const m = /^(.*\S)\s*(\([^)]*)$/.exec(up);
        if (m) { base = m[1] + ' '; items = from(EXTS, m[2]); done = true; }
        else {
          const i = this.index(id), recent = [];
          for (let k = i - 1; k >= 0 && recent.length < 12; k--) { const q = this.list[k]; if (q.t === 'heading') break; if (q.t === 'character') { const n = BL.charName(q.x); if (n && !recent.includes(n)) recent.push(n); } }
          if (recent.length > 1) recent.unshift(recent.splice(1, 1)[0]); // conversations alternate
          const names = [...new Set(recent.concat(D.cast.map((c) => c.name)))].filter((n) => n !== up || D.chars[BL.slug(n)].lines > 1);
          items = from(names, up); done = true;
        }
      } else if (b.t === 'heading') {
        const m = /^((?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)[. ]\s*)(.*)$/.exec(up);
        if (!m) { items = from(['INT. ', 'EXT. ', 'INT./EXT. '], up); }
        else {
          const cut = m[2].lastIndexOf(' - ');
          if (cut >= 0) { base = m[1] + m[2].slice(0, cut + 3); items = from(BL.TIMES, m[2].slice(cut + 3)); done = true; }
          if (!items.length) {
            const locs = [...new Set(D.scenes.filter((q) => q.id !== id).map((q) => q.loc).filter(Boolean))].sort();
            const more = from(locs, m[2]);
            if (more.length || cut < 0) { base = m[1]; items = more.map((l) => l + ' - '); done = false; }
          }
        }
      } else if (b.t === 'transition') { items = from(TRANS, up); done = true; }
      items = items.slice(0, 7);
      if (!items.length) { this.hideSug(); return; }
      this.sug = { id, items, base, done, i: up.slice(base.length).trim() ? 0 : -1 };
      this.drawSug();
    }
    drawSug() {
      const s = this.sug, el = this.els.get(s.id);
      this.box.hidden = false;
      this.box.textContent = '';
      s.items.forEach((t, i) => {
        const o = document.createElement('div');
        o.textContent = t.replace(/ - $/, '').trim(); o.setAttribute('role', 'option'); o.setAttribute('aria-selected', i === s.i);
        o.onmousedown = (e) => { e.preventDefault(); this.accept(t, false); };
        this.box.append(o);
      });
      const col = TYPES[this.block(s.id).t].col;
      this.box.style.top = el.offsetTop + el.offsetHeight + 4 + 'px';
      this.box.style.left = (this.block(s.id).t === 'transition' ? 520 : col * 9.6) + 'px';
    }
    hideSug() { if (this.sug) { this.sug = null; this.box.hidden = true; } }
    accept(t, enter) {
      const s = this.sug; this.hideSug();
      this.cmd(() => { this.edit(s.id, { x: s.base + t }); return { id: s.id, off: (s.base + t).length }; });
      if (enter && s.done) { this.cmd(() => this.enter(this.sel())); }
      this.suggest();
    }

    // ---------- page breaks, scene numbers, comment pins, collaborators ----------
    queueDecorate() { clearTimeout(this.dt); this.dt = setTimeout(() => this.decorate(), 120); }
    decorate() {
      const D = BL.derive(this.s.state);
      this.showRev = D.st.rev || 0;
      this.sync();
      this.ed.classList.toggle('boldhead', !!D.st.boldHead);
      this.ed.classList.toggle('nums', !!D.st.nums);
      this.ed.classList.toggle('headspace1', +D.st.headSpace === 1);
      this.paper.classList.toggle('a4', D.st.paper === 'a4');
      for (const b of D.list) {
        const el = this.els.get(b.id);
        if (!el) continue;
        const n = D.nums[b.id] || '', c = D.layout.contd.has(b.id) ? '1' : '';
        if ((el.dataset.num || '') !== n) { if (n) el.dataset.num = n; else delete el.dataset.num; }
        if ((el.dataset.contd || '') !== c) { if (c) el.dataset.contd = c; else delete el.dataset.contd; }
      }
      this.queueOverlay();
    }
    queueOverlay() { cancelAnimationFrame(this.of); this.of = requestAnimationFrame(() => this.overlay()); }
    overlay() {
      if (!this.ed.isConnected) return;
      const D = BL.derive(this.s.state), pr = this.paper.getBoundingClientRect(), k = pr.width / this.paper.offsetWidth || 1;
      const frag = document.createDocumentFragment();
      const put = (cls, y, text, tag = 'div') => { const d = document.createElement(tag); d.className = cls; d.style.top = y + 'px'; if (text) d.textContent = text; frag.append(d); return d; };
      for (const br of D.layout.breaks) {
        const el = this.els.get(br.id);
        if (!el) continue;
        let y = el.offsetTop - parseFloat(getComputedStyle(el).marginTop) / 2;
        if (br.src > 0) {
          const pt = this.domPoint({ id: br.id, off: br.src });
          if (pt && pt[0].nodeType === 3 && pt[1] < pt[0].length) { const r = document.createRange(); r.setStart(pt[0], pt[1]); r.setEnd(pt[0], pt[1] + 1); const q = r.getBoundingClientRect(); y = (q.top - pr.top) / k; } else y = el.offsetTop;
        }
        put('pbreak', y, br.page + '.');
      }
      const pins = {};
      for (const c of Object.values(this.s.state.comments)) if (c.c === 'blocks' && !c.done) (pins[c.ref] = pins[c.ref] || []).push(c);
      for (const id in pins) {
        const el = this.els.get(id);
        if (!el) continue;
        const b = put('pin', el.offsetTop, String(pins[id].length), 'button');
        b.style.setProperty('--c', pins[id][0].color || '#5b686b');
        b.type = 'button'; b.title = pins[id][0].by + ': ' + pins[id][0].text; b.setAttribute('aria-label', 'Open comments on this line');
        b.onclick = () => this.hooks.onPin && this.hooks.onPin(id);
      }
      const at = {};
      for (const q of Object.values(this.p.peers)) {
        const el = q && q.block && this.els.get(q.block);
        if (!el) continue;
        const n = (at[q.block] = (at[q.block] || 0) + 1);
        const d = put('peer', el.offsetTop, String(q.name).slice(0, 24));
        d.style.setProperty('--c', q.color); d.style.marginTop = (n - 1) * 18 + 'px'; d.style.setProperty('--h', el.offsetHeight + 'px');
      }
      this.over.replaceChildren(frag);
    }
  }
  Editor.ORDER = ORDER; Editor.MOD = mac ? '⌘' : 'Ctrl+'; Editor.ALT = mac ? '⌥' : 'Alt+';
  BL.Editor = Editor;
})(globalThis.BL = globalThis.BL || {});
