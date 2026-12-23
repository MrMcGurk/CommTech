// Run with: node --test backlot/tests/*.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
for (const f of ['core', 'script', 'pdf', 'sync']) require(path.join(__dirname, '../js', f + '.js'));
const BL = globalThis.BL;

const doc = (arr) => { const ks = BL.keysBetween(null, null, arr.length); return Object.fromEntries(arr.map(([t, x, e], i) => ['b' + String(i).padStart(4, '0'), { o: ks[i], t, x, ...e }])); };
const layout = (arr, st = {}) => { const s = { ...BL.SETTINGS, ...st }, l = BL.blocksOf(doc(arr)); return BL.paginate(l, s, BL.numberScenes(l, {}, 0)); };
const words = (n, w = 'word') => Array(n).fill(w).join(' ');

test('order keys always sort between their neighbours', () => {
  let ks = BL.keysBetween(null, null, 50);
  for (let i = 0; i < 5000; i++) {
    const at = i % 3 === 0 ? 10 : i % 3 === 1 ? ks.length : Math.floor(Math.random() * (ks.length + 1));
    const a = ks[at - 1] || null, b = ks[at] || null, k = BL.between(a, b);
    assert.ok((!a || a < k) && (!b || k < b), `${a} < ${k} < ${b}`);
    ks.splice(at, 0, k);
  }
  // Typing forwards through a long script must not grow the keys.
  const run = BL.keysBetween('U0005', 'U0006', 3000);
  assert.ok(Math.max(...run.map((k) => k.length)) < 14);
});

test('merge3 keeps both sides', () => {
  const m = BL.merge3;
  assert.equal(m('The cat sat.', 'The black cat sat.', 'The cat sat down.'), 'The black cat sat down.');
  assert.equal(m('a b c d e', 'a B c d E', 'a b C d e'), 'a B C d E');
  assert.equal(m('one', 'one', 'two'), 'two');
  assert.equal(m('', 'mine', 'theirs'), 'theirsmine');
  assert.equal(m('red car', 'blue car', 'green car'), 'blue car');
  assert.equal(m('red car here', 'blue car here', 'green car there'), 'blue car there');
  assert.equal(m('ab', 'abX', 'abX'), 'abX');
});

test('undo reverses my edit and keeps a collaborator\'s', () => {
  const s = new BL.Store();
  s.put('blocks', 'a', { t: 'action', o: 'V', x: 'Hello world' });
  s.patch('blocks', 'a', { x: 'Hello big world' });
  s.remote([{ c: 'blocks', id: 'a', val: { t: 'action', o: 'V', x: 'Hello big world, friends' } }]);
  s.undo();
  assert.equal(s.get('blocks', 'a').x, 'Hello world, friends');
  s.redo();
  assert.equal(s.get('blocks', 'a').x, 'Hello big world, friends');
  s.undo(); s.undo();
  assert.equal(s.get('blocks', 'a'), null);
});

test('inline emphasis', () => {
  const p = BL.inline('a **bold** and *it* _under_ snake_case_x 2 \\* 3 ***both***');
  assert.equal(p.text, 'a bold and it under snake_case_x 2 * 3 both');
  const at = (w) => p.st[p.text.indexOf(w)];
  assert.deepEqual([at('bold'), at('it '), at('under'), at('snake'), at('both')], [1, 2, 4, 0, 3]);
  assert.equal(BL.plain('5 * 3 * 2'), '5 * 3 * 2');
  assert.equal(BL.inline('**a *b* c**').text, 'a b c');
});

test('wrapping respects width, hyphens and newlines', () => {
  const w = (t, n) => BL.wrap(t, n).map((l) => l.text);
  assert.deepEqual(w('aaa bbb ccc', 7), ['aaa bbb', 'ccc']);
  assert.deepEqual(w('aaa bbbb-cc', 9), ['aaa bbbb-', 'cc']);
  assert.deepEqual(w('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  assert.deepEqual(w('one\n\ntwo', 9), ['one', '', 'two']);
  for (const l of BL.wrap(words(200, 'some-thing longer'), 35)) assert.ok(l.text.length <= 35);
});

test('scene headings and cues', () => {
  assert.deepEqual(BL.parseHeading('int. school - hallway - night'), { ie: 'INT', loc: 'SCHOOL - HALLWAY', time: 'NIGHT' });
  assert.deepEqual(BL.parseHeading('INT./EXT. CAR - DAY'), { ie: 'INT/EXT', loc: 'CAR', time: 'DAY' });
  assert.deepEqual(BL.parseHeading('EXT. FIELD'), { ie: 'EXT', loc: 'FIELD', time: '' });
  assert.deepEqual(BL.parseHeading('INTERVIEW ROOM'), { ie: '', loc: 'INTERVIEW ROOM', time: '' });
  assert.equal(BL.charName("Maya (V.O.) (CONT'D)"), 'MAYA');
  assert.equal(BL.eighths(11), '1 3/8'); assert.equal(BL.eighths(8), '1'); assert.equal(BL.eighths(3), '3/8');
});

test('standard screenplay columns', () => {
  const L = layout([['heading', 'int. room - day'], ['action', 'Quiet.'], ['character', 'maya'], ['paren', '(low)'], ['dialogue', 'Hi.'], ['transition', 'cut to:']]).pages[0].lines;
  const by = Object.fromEntries(L.map((l) => [l.text, l]));
  assert.equal(by['INT. ROOM - DAY'].col, 15); // 1.5"
  assert.equal(by['MAYA'].col, 37);            // 3.7"
  assert.equal(by['(low)'].col, 31);           // 3.1"
  assert.equal(by['Hi.'].col, 25);             // 2.5"
  assert.equal(by['CUT TO:'].align, 'r');
  assert.deepEqual(L.map((l) => l.y), [0, 2, 4, 5, 6, 8]);
});

test('a scene heading never ends a page', () => {
  for (let pad = 40; pad < 54; pad++) {
    const R = layout([['action', Array(pad).fill('x').join('\n')], ['heading', 'INT. A - DAY'], ['action', words(60)]]);
    for (const p of R.pages) { const last = p.lines.at(-1); assert.ok(!last.text.startsWith('INT. A'), 'pad ' + pad); }
  }
});

test('long dialogue breaks with MORE and CONT\'D, at least two lines each side', () => {
  for (let pad = 30; pad < 54; pad++) {
    const R = layout([['action', Array(pad).fill('x').join('\n')], ['character', 'MAYA'], ['dialogue', words(200)]]);
    assert.equal(R.pages.length, 2);
    const a = R.pages[0].lines, b = R.pages[1].lines;
    const spoken = a.filter((l) => l.kind === 'd').length;
    if (spoken) {
      assert.ok(spoken >= 2); assert.equal(a.at(-1).text, '(MORE)');
      assert.equal(b[0].text, "MAYA (CONT'D)");
      assert.ok(b.filter((l) => l.kind === 'd').length >= 2);
    } else assert.equal(b[0].text, 'MAYA');
    for (const p of R.pages) for (const l of p.lines) assert.ok(l.y >= 0 && l.y < 54);
  }
});

test('pagination loses and repeats nothing in a random script', () => {
  const kinds = ['heading', 'action', 'character', 'dialogue', 'paren', 'transition', 'shot', 'act', 'general'];
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 40; run++) {
    const arr = Array.from({ length: 150 }, (_, i) => { const t = kinds[rnd(kinds.length)]; return [t, 'w' + i + ' ' + words(rnd(t === 'action' || t === 'dialogue' ? 260 : 12)), { d: t === 'character' && !rnd(4) ? 1 : undefined, pb: rnd(40) ? undefined : 1 }]; });
    const R = layout(arr, { paper: run % 2 ? 'a4' : 'letter' });
    const max = run % 2 ? 58 : 54, seen = {};
    for (const p of R.pages) { assert.ok(p.lines.length); for (const l of p.lines) { assert.ok(l.y < max); if (l.kind !== 'x') seen[l.id] = (seen[l.id] || '') + ' ' + l.text; } }
    const list = BL.blocksOf(doc(arr));
    const contd = R.contd;
    const norm = (s) => s.toUpperCase().replace(/[()\s]+/g, '').replace("CONT'D", '');
    list.forEach((b) => assert.equal(norm(seen[b.id] || ''), norm(b.x) , b.t + contd.has(b.id)));
  }
});

test('locked scene numbers give inserted scenes a letter', () => {
  const l = ['a', 'b', 'c', 'd'].map((id) => ({ id, t: 'heading', x: '' }));
  assert.deepEqual(BL.numberScenes(l, { a: { num: '1' }, d: { num: '2' } }, 1), { a: '1', b: '1A', c: '1B', d: '2' });
});

test('Fountain round trip', () => {
  const arr = [['action', 'FADE IN:'], ['heading', 'INT. ROOM - DAY'], ['action', 'Line one.\n  Line two.'], ['character', 'MAYA (V.O.)'], ['paren', '(quietly)'], ['dialogue', 'Hello **there**.\n\nStill me.'], ['character', 'LEO', { d: 1 }], ['dialogue', 'Hey.'],
    ['shot', 'CLOSE ON THE CLOCK'], ['transition', 'SMASH CUT TO:'], ['transition', 'WIPE'], ['act', 'END OF ACT ONE'], ['heading', 'THE VOID'], ['action', 'INT. is a word here.'], ['action', 'LOUD\nNOISES'], ['character', '42'], ['dialogue', 'Beep.'], ['action', '> not a transition', { pb: 1 }]];
  const list = BL.blocksOf(doc(arr));
  const out = BL.toFountain(list, { title: { title: 'Test', author: 'A. Writer', contact: 'a\nb' } });
  const back = BL.parseFountain(out);
  assert.deepEqual(back.title, { title: 'Test', author: 'A. Writer', contact: 'a\nb' });
  const want = arr.map(([t, x, e]) => ({ t: t === 'shot' ? 'action' : t, x, ...e }));
  assert.deepEqual(back.blocks, want);
});

test('Fountain import details', () => {
  const r = BL.parseFountain('Title: X\nCredit: by\n\n# Act\n\n.FORCED PLACE #7#\n\n= What happens.\n\n@McAvoy\nHi. [[check this]]\n\nBOOM\n\nFADE OUT.\n\n/* cut */');
  assert.deepEqual(r.blocks.map((b) => b.t), ['heading', 'character', 'dialogue', 'action', 'transition']);
  assert.equal(r.blocks[0].num, '7'); assert.equal(r.blocks[0].syn, 'What happens.');
  assert.deepEqual(r.notes, [{ at: 2, text: 'check this' }]); assert.equal(r.blocks[2].x, 'Hi.');
  assert.equal(r.skipped.length, 1);
});

test('PDF has valid offsets', () => {
  const R = layout([['heading', 'INT. A - DAY'], ['action', 'Caf\u00e9 \u201cquote\u201d \u2014 _under_ (x) \\ **b** \u4f60']]);
  const { bytes, lost } = BL.scriptPdf(R, { paper: 'letter', nums: 1 });
  const s = Buffer.from(bytes).toString('latin1');
  const at = +/startxref\n(\d+)/.exec(s)[1];
  assert.equal(s.slice(at, at + 4), 'xref');
  [...s.slice(at).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(s.startsWith(i + 1 + ' 0 obj', +m[1])));
  assert.deepEqual(lost, ['\u4f60']);
});

// ---------- collaboration ----------
class FakeServer {
  constructor(seed) { this.data = {}; this.clients = []; this.seed = seed; }
  rnd() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }
  client() {
    const srv = this, q = [];
    const t = {
      cache: {}, fn: null, q,
      // The connection is ordered: data and acknowledgements arrive in the order the server sent them.
      deliver(f) { q.push(f); setTimeout(() => q.shift()(), 0); },
      listen(fn) { t.fn = fn; }, peek: (c, id) => t.cache[c + '/' + id] || null,
      write: (list) => srv.later(() => { list.forEach(([c, id, v]) => srv.set(c, id, v)); return t; }),
      transact: (c, id, f) => srv.later(() => { const v = BL.clean(f(srv.data[c + '/' + id] || null)); srv.set(c, id, v); return t; }, () => srv.data[c + '/' + id] || null),
    };
    this.clients.push(t);
    return t;
  }
  later(work, val = () => undefined) { return new Promise((res) => setTimeout(() => { const t = work(); const v = val(); t.deliver(() => res(v)); }, this.rnd() * 12)); }
  set(c, id, v) {
    const k = c + '/' + id;
    if (v === null) delete this.data[k]; else this.data[k] = structuredClone(v);
    for (const t of this.clients) t.deliver(() => { if (v === null) delete t.cache[k]; else t.cache[k] = structuredClone(v); if (t.fn) t.fn(c, id, v && structuredClone(v)); });
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('three people typing in the same paragraph at once converge and lose nothing', async () => {
  for (let run = 1; run <= 6; run++) {
    const srv = new FakeServer(run * 977);
    const people = ['A', 'B', 'C'].map(() => { const store = new BL.Store(); const s = new BL.Sync(store, srv.client()); return { store, s }; });
    people[0].store.put('blocks', 'p', { t: 'action', o: 'V', x: 'start | middle | end' });
    for (const p of people) p.s.start({});
    await sleep(300);
    assert.equal(people[2].store.get('blocks', 'p').x, 'start | middle | end');
    // Each types into a different part, one letter at a time, faster than the network answers.
    const typed = ['', '', ''], after = ['start', 'middle', 'end'];
    for (let i = 0; i < 40; i++) {
      people.forEach(({ store }, n) => {
        const x = store.get('blocks', 'p').x, at = x.indexOf(after[n] + typed[n]) + (after[n] + typed[n]).length;
        assert.ok(x.includes(after[n] + typed[n]), `run ${run}: ${after[n] + typed[n]} missing from ${x}`);
        const ch = String.fromCharCode(97 + (i % 26));
        store.patch('blocks', 'p', { x: x.slice(0, at) + ch + x.slice(at) }); typed[n] += ch;
      });
      if (i % 9 === 0) people[i % 3].store.put('blocks', 'n' + run + i, { t: 'action', o: 'W' + i, x: 'new ' + i });
      await sleep(srv.rnd() * 60);
    }
    await sleep(900);
    const want = `start${typed[0]} | middle${typed[1]} | end${typed[2]}`;
    for (const p of people) { assert.equal(p.store.get('blocks', 'p').x, want); assert.deepEqual(p.store.state.blocks, people[0].store.state.blocks); assert.equal(p.s.pending, 0); p.s.stop(); }
  }
});

test('offline edits merge on return; remote deletes apply; edited blocks survive a delete', async () => {
  const srv = new FakeServer(5);
  const base = { blocks: { a: { t: 'action', o: 'A', x: 'one two' }, b: { t: 'action', o: 'B', x: 'bye' }, c: { t: 'action', o: 'C', x: 'keep' } } };
  srv.data = { 'blocks/a': { t: 'action', o: 'A', x: 'one two three' } };
  const local = structuredClone(base); local.blocks.a.x = 'zero one two'; local.blocks.c.x = 'keep me';
  const store = new BL.Store(local), s = new BL.Sync(store, srv.client(), base);
  s.start({ blocks: { a: srv.data['blocks/a'] } });
  await sleep(400);
  assert.equal(srv.data['blocks/a'].x, 'zero one two three');
  assert.equal(store.get('blocks', 'b'), null);
  assert.equal(srv.data['blocks/c'].x, 'keep me');
  s.stop();
});

test('cast who do not speak still count; CONTINUOUS keeps the light', () => {
  const s = new BL.Store().state;
  s.blocks = doc([['heading', 'INT. A - NIGHT'], ['character', 'MAYA'], ['dialogue', 'Hi.'], ['heading', 'EXT. B - CONTINUOUS'], ['action', 'Maya runs.'], ['heading', 'EXT. C - DAY']]);
  s.scenes = { b0003: { also: { MAYA: 1, NOBODY: 1 } } };
  const D = BL.derive(s);
  assert.deepEqual(D.scenes.map((x) => x.cast), [['MAYA'], ['MAYA'], []]);
  assert.deepEqual(D.chars.MAYA.scenes, ['b0000', 'b0003']);
  assert.deepEqual(D.scenes.map((x) => x.kind), ['int-night', 'ext-night', 'ext-day']);
});
