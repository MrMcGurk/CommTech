/* Shot list, storyboards with a drawing pad, and animatic playback. */
(function (BL) {
  'use strict';
  const { html, ui } = BL;
  const { useState, useEffect, useRef } = BL.hooks;
  const { Icon, IconBtn, Field, Pick, Check, Menu, Empty, Tabs, toast } = ui;

  const SIZES = [['EWS', 'Extreme wide'], ['WS', 'Wide'], ['FS', 'Full'], ['MWS', 'Medium wide'], ['MS', 'Medium'], ['MCU', 'Medium close-up'], ['CU', 'Close-up'], ['ECU', 'Extreme close-up'], ['OTS', 'Over the shoulder'], ['POV', 'Point of view'], ['2S', 'Two-shot'], ['INSERT', 'Insert']];
  const ANGLES = ['Eye level', 'Low', 'High', 'Overhead', 'Dutch', 'Ground level', 'Shoulder level', 'Hip level'];
  const MOVES = ['Static', 'Pan', 'Tilt', 'Tilt down', 'Tilt up', 'Push in', 'Pull out', 'Dolly', 'Tracking', 'Handheld', 'Gimbal', 'Crane', 'Zoom', 'Whip pan', 'Rack focus', 'Drone'];
  const ASPECTS = { '16:9': 16 / 9, '1.85:1': 1.85, '2.39:1': 2.39, '4:3': 4 / 3, '1:1': 1, '9:16': 9 / 16 };
  // Shots are numbered, not lettered: letters already mean scenes added after the numbers were locked (2A).
  const tag = (i) => '-' + (i + 1);
  const shotsOf = (state, sc) => BL.sorted(state.shots).filter((x) => x.sc === sc);
  const sizeName = (k) => (SIZES.find((x) => x[0] === k) || [k, k])[1];

  // ---------- drawing pad ----------
  function drawDialog(p, shot, label) {
    const ratio = ASPECTS[BL.settingsOf(p.store.state).aspect] || 16 / 9;
    const W = ratio >= 1 ? 1200 : Math.round(1200 * ratio), H = ratio >= 1 ? Math.round(1200 / ratio) : 1200;
    let dirty = false, leaving = false;
    const Body = ({ close }) => {
      const cv = useRef(null), top = useRef(null), st = useRef({ undo: [], redo: [], down: null });
      const [tool, setTool] = useState('pencil'), [color, setColor] = useState('#23292b'), [size, setSize] = useState(5), [, bump] = useState(0);
      const ctx = () => cv.current.getContext('2d', { willReadFrequently: true });
      useEffect(() => {
        const g = ctx(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
        const f = p.store.get('frames', shot.id);
        if (f) { const im = new Image(); im.onload = () => contain(im); im.src = f.img; }
      }, []);
      const contain = (im) => { const g = ctx(), k = Math.min(W / im.naturalWidth, H / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); };
      const mark = () => { const u = st.current; u.undo.push(ctx().getImageData(0, 0, W, H)); if (u.undo.length > 25) u.undo.shift(); u.redo = []; dirty = true; bump((n) => n + 1); };
      const step = (a, b) => { const u = st.current; if (!u[a].length) return; u[b].push(ctx().getImageData(0, 0, W, H)); ctx().putImageData(u[a].pop(), 0, 0); dirty = true; bump((n) => n + 1); };
      const pos = (e) => { const r = top.current.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height, e.pointerType === 'pen' && e.pressure ? 0.4 + e.pressure * 1.2 : 1]; };
      const style = (g) => { g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = tool === 'eraser' ? '#fff' : color; g.lineWidth = size * (tool === 'eraser' ? 5 : tool === 'marker' ? 4 : 1); g.globalAlpha = tool === 'marker' ? 0.35 : 1; };
      const shape = (g, a, b) => {
        const [x, y] = a, [u, v] = b;
        g.beginPath();
        if (tool === 'rect') g.rect(Math.min(x, u), Math.min(y, v), Math.abs(u - x), Math.abs(v - y));
        else if (tool === 'oval') g.ellipse((x + u) / 2, (y + v) / 2, Math.abs(u - x) / 2, Math.abs(v - y) / 2, 0, 0, 7);
        else { g.moveTo(x, y); g.lineTo(u, v); }
        if (tool === 'arrow') { const t = Math.atan2(v - y, u - x), l = 16 + size * 3; g.moveTo(u - l * Math.cos(t - 0.45), v - l * Math.sin(t - 0.45)); g.lineTo(u, v); g.lineTo(u - l * Math.cos(t + 0.45), v - l * Math.sin(t + 0.45)); }
        g.stroke();
      };
      const free = tool === 'pencil' || tool === 'marker' || tool === 'eraser';
      const down = (e) => {
        if (e.button) return;
        e.preventDefault(); const a = pos(e);
        if (tool === 'figure') { mark(); const g = ctx(); g.save(); g.globalAlpha = 1; g.strokeStyle = color; g.lineWidth = size; g.lineCap = g.lineJoin = 'round'; const k = H / 5, [x, y] = a; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - k * 0.45, y + k * 1.5); g.quadraticCurveTo(x - k * 0.45, y + k * 0.42, x, y + k * 0.38); g.quadraticCurveTo(x + k * 0.45, y + k * 0.42, x + k * 0.45, y + k * 1.5); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.arc(x, y, k * 0.32, 0, 7); g.fill(); g.stroke(); g.restore(); return; }
        try { top.current.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
        mark(); st.current.down = { a, pts: [a] };
        if (free) move(e);
      };
      const move = (e) => {
        const d = st.current.down; if (!d) return;
        const list = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (list.length ? list : [e]).forEach((x) => d.pts.push(pos(x)));
        // Strokes are previewed on the upper canvas and stamped once, so a see-through marker does not darken itself.
        const g = top.current.getContext('2d'); g.clearRect(0, 0, W, H); g.save(); style(g);
        if (free) stroke(g, d.pts); else shape(g, d.a, d.pts[d.pts.length - 1]);
        g.restore();
      };
      const stroke = (g, pts) => {
        const base = g.lineWidth;
        if (tool === 'pencil' && pts.some((q) => q[2] !== 1)) { for (let i = 1; i < pts.length; i++) { g.lineWidth = base * pts[i][2]; g.beginPath(); g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(pts[i][0], pts[i][1]); g.stroke(); } return; }
        g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
        const l = pts[pts.length - 1]; g.lineTo(l[0], l[1] + 0.01); g.stroke();
      };
      const up = () => { if (!st.current.down) return; st.current.down = null; const t = top.current; ctx().drawImage(t, 0, 0); t.getContext('2d').clearRect(0, 0, W, H); };
      const load = async () => { const [f] = await ui.pickFile('image/*'); if (!f) return; try { const im = new Image(); im.src = await ui.readImage(f, 1600); await im.decode(); mark(); contain(im); } catch (e) { toast(e.message, { bad: true }); } };
      const save = () => {
        const c = document.createElement('canvas'), k = Math.min(1, 960 / Math.max(W, H)); c.width = Math.round(W * k); c.height = Math.round(H * k);
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv.current, 0, 0, c.width, c.height);
        p.store.put('frames', shot.id, { img: c.toDataURL('image/jpeg', 0.82) });
        leaving = true; close();
      };
      const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) step('redo', 'undo'); else step('undo', 'redo'); } };
      const tools = [['pencil', 'Pencil'], ['marker', 'Shading'], ['eraser', 'Eraser'], ['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Box'], ['oval', 'Oval'], ['figure', 'Person']];
      return html`<div class="pad" onKeyDown=${key}><div class="padbar">
          <${Tabs} label="Tool" value=${tool} onPick=${setTool} options=${tools} />
          <div class="sw" role="group" aria-label="Ink">${['#23292b', '#7d898c', '#c9d0d0', '#d0453a', '#e08a2e', '#2f86d6', '#3f9a5a'].map((c, i) => html`<button type="button" key=${c} class=${color === c ? 'on' : ''} aria-label=${['Black', 'Grey', 'Light grey', 'Red', 'Orange', 'Blue', 'Green'][i]} aria-pressed=${color === c} style=${{ background: c }} onClick=${() => { setColor(c); if (tool === 'eraser') setTool('pencil'); }} />`)}</div>
          <label class="range">Size <input type="range" min="2" max="24" value=${size} onInput=${(e) => setSize(+e.target.value)} /></label>
          <${IconBtn} n="undo" label="Undo" disabled=${!st.current.undo.length} onClick=${() => step('undo', 'redo')} /><${IconBtn} n="redo" label="Redo" disabled=${!st.current.redo.length} onClick=${() => step('redo', 'undo')} />
          <button class="btn sm" onClick=${load}>Use a photo</button><button class="btn sm" onClick=${() => { mark(); const g = ctx(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }}>Clear</button></div>
        <div class="padwrap" style=${{ aspectRatio: W + '/' + H, width: 'min(100%, ' + Math.round(ratio * 62) + 'vh)' }}><canvas ref=${cv} width=${W} height=${H} /><canvas ref=${top} width=${W} height=${H} aria-label="Drawing area" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} /></div></div>
        <footer><button class="btn" onClick=${() => close()}>Cancel</button><button class="btn go" onClick=${save}>Save frame</button></footer>`;
    };
    ui.modal('Draw shot ' + label, Body, { size: 'full', beforeClose: () => { if (dirty && !leaving) { ui.ask('Discard this drawing?', 'Your changes to this frame have not been saved.', 'Discard', true).then((y) => { if (y) { leaving = true; closeTop(); } }); return false; } } });
    const closeTop = () => { const b = document.querySelector('.modal.full header .ib'); if (b) b.click(); };
  }

  // ---------- animatic ----------
  function playDialog(p, D, from) {
    const reel = [];
    for (const s of D.scenes) shotsOf(p.store.state, s.id).forEach((x, i) => reel.push({ s, x, label: s.num + tag(i), img: (p.store.get('frames', x.id) || {}).img }));
    if (!reel.length) { toast('Add some shots first.'); return; }
    const total = reel.reduce((n, r) => n + (r.x.dur || 3), 0), start = Math.max(0, reel.findIndex((r) => r.s.id === from));
    const Body = () => {
      const [i, setI] = useState(start), [on, setOn] = useState(true);
      useEffect(() => { if (!on) return; const t = setTimeout(() => { if (i + 1 < reel.length) setI(i + 1); else setOn(false); }, (reel[i].x.dur || 3) * 1000); return () => clearTimeout(t); }, [i, on]);
      const r = reel[i];
      return html`<div class="play"><div class="screen" style=${{ aspectRatio: String(ASPECTS[D.st.aspect] || 16 / 9) }}>${r.img ? html`<img src=${r.img} alt=${r.x.desc || 'Shot ' + r.label} />` : html`<p>${r.x.desc || 'No frame yet'}</p>`}</div>
        <div class="cap"><b>${r.label}</b> ${[r.x.size && sizeName(r.x.size), r.x.move].filter(Boolean).join(', ')}<p>${r.x.desc}</p>${r.x.sound && html`<p><i>Sound: ${r.x.sound}</i></p>`}</div>
        <div class="row"><${IconBtn} n="left" label="Previous shot" disabled=${!i} onClick=${() => setI(i - 1)} /><button class="btn go" onClick=${() => { if (!on && i === reel.length - 1) setI(0); setOn(!on); }}><${Icon} n=${on ? 'pause' : 'play'} />${on ? 'Pause' : 'Play'}</button><${IconBtn} n="right" label="Next shot" disabled=${i === reel.length - 1} onClick=${() => setI(i + 1)} /><span>Shot ${i + 1} of ${reel.length}, ${total} seconds in all</span></div></div>`;
    };
    ui.modal('Animatic', Body, { size: 'wide' });
  }

  // ---------- printing ----------
  function printBoards(p, D, scenes, cols) {
    const s = p.store.state, ar = ASPECTS[D.st.aspect] || 16 / 9;
    const body = html`<div class="pr"><h1>${p.title}: storyboard</h1>${scenes.map((sc) => { const L = shotsOf(s, sc.id); return L.length ? html`<section key=${sc.id}><h2>${sc.num}. ${sc.head}</h2><div class="prb" style=${{ gridTemplateColumns: 'repeat(' + cols + ',1fr)' }}>${L.map((x, i) => html`<figure key=${x.id}><div class="fr" style=${{ aspectRatio: String(ar) }}>${s.frames[x.id] && html`<img src=${s.frames[x.id].img} />`}</div><figcaption><b>${sc.num}${tag(i)}</b> ${[x.size, x.angle, x.move, x.lens].filter(Boolean).join(' · ')}<p>${x.desc}</p>${x.sound && html`<p><i>Sound: ${x.sound}</i></p>`}</figcaption></figure>`)}</div></section>` : null; })}</div>`;
    ui.print(body, { landscape: true, title: p.title + ' storyboard' });
  }
  function shotRows(p, D) {
    const rows = [];
    for (const s of D.scenes) shotsOf(p.store.state, s.id).forEach((x, i) => rows.push([s.num, i + 1, s.head, x.size ? sizeName(x.size) : '', x.angle, x.move, x.lens, x.gear, x.desc, x.sound, x.dur, x.done ? 'Yes' : '']));
    return rows;
  }
  const HEAD = ['Scene', 'Shot', 'Setting', 'Size', 'Angle', 'Movement', 'Lens', 'Gear', 'Description', 'Sound', 'Seconds', 'Shot done'];

  // ---------- the view ----------
  function BoardsView({ p, D, go, focusScene, clearFocus }) {
    const s = p.store.state, ro = !p.canEdit;
    const [mode, setMode] = useState(BL.pref('boards') || 'boards'), [only, setOnly] = useState(focusScene || ''), [drag, setDrag] = useState(null), [over, setOver] = useState(null), [talk, setTalk] = useState(null);
    useEffect(() => { if (focusScene) { setOnly(focusScene); clearFocus(); } }, [focusScene]);
    useEffect(() => { p.setWhere({ view: 'boards' }); }, []);
    const ar = String(ASPECTS[D.st.aspect] || 16 / 9);
    const scenes = D.scenes.filter((x) => !only || !D.byId[only] || x.id === only);
    const add = (sc) => { const L = shotsOf(s, sc); const id = BL.uid(); p.store.put('shots', id, { sc, o: BL.between(L.length ? L[L.length - 1].o : null, null), size: L.length ? 'MS' : 'WS', angle: 'Eye level', move: 'Static', dur: 3 }); return id; };
    const place = (id, sc, before) => {
      if (id === before) return;
      const L = shotsOf(s, sc).filter((x) => x.id !== id), i = before ? L.findIndex((x) => x.id === before) : L.length;
      p.store.patch('shots', id, { sc, o: BL.between(i > 0 ? L[i - 1].o : null, L[i] ? L[i].o : null) });
    };
    const del = (x) => { p.store.tx(() => { p.store.del('shots', x.id); p.store.del('frames', x.id); }); toast('Shot deleted.', { act: ['Undo', () => p.store.undo()] }); };
    const copy = (x, L, i) => p.store.tx(() => { const { id, ...rest } = x, n = BL.uid(); p.store.put('shots', n, Object.assign(rest, { done: null, o: BL.between(x.o, L[i + 1] ? L[i + 1].o : null) })); if (s.frames[id]) p.store.put('frames', n, s.frames[id]); });
    const upload = async (x) => { const [f] = await ui.pickFile('image/*'); if (!f) return; try { p.store.put('frames', x.id, { img: await ui.readImage(f, 1100) }); } catch (e) { toast(e.message, { bad: true }); } };
    const set = (x, f) => p.store.patch('shots', x.id, f);
    const actions = (x, L, i, sc) => [{ label: 'Draw frame', disabled: ro, go: () => drawDialog(p, x, sc.num + tag(i)) }, { label: 'Use a photo', disabled: ro, go: () => upload(x) }, s.frames[x.id] && !ro && { label: 'Remove frame', go: () => p.store.del('frames', x.id) }, { label: 'Comments', go: () => setTalk(x.id) }, !ro && '-', !ro && { label: 'Move earlier', disabled: !i, go: () => place(x.id, sc.id, L[i - 1].id) }, !ro && { label: 'Move later', disabled: i === L.length - 1, go: () => place(x.id, sc.id, L[i + 2] ? L[i + 2].id : null) }, !ro && { label: 'Duplicate', go: () => copy(x, L, i) }, !ro && '-', !ro && { label: 'Delete shot', danger: 1, go: () => del(x) }];
    const count = Object.values(s.shots).filter((x) => D.byId[x.sc]).length;
    const openTalk = talk && s.shots[talk];
    const comments = (id) => Object.values(s.comments).filter((c) => c.c === 'shots' && c.ref === id && !c.done).length;

    const board = (sc, L, x, i) => html`<article key=${x.id} class=${'board' + (over === x.id ? ' into' : '') + (x.done ? ' shotdone' : '')} onDragOver=${(e) => { if (drag) { e.preventDefault(); setOver(x.id); } }} onDrop=${(e) => { e.preventDefault(); e.stopPropagation(); if (drag) place(drag, sc.id, x.id); setDrag(null); setOver(null); }}>
      <div class="frame" style=${{ aspectRatio: ar }} draggable=${!ro} onDragStart=${(e) => { e.dataTransfer.setData('text/plain', 'shot'); setTimeout(() => setDrag(x.id)); }} onDragEnd=${() => { setDrag(null); setOver(null); }}>
        <button disabled=${ro} aria-label=${'Draw shot ' + sc.num + tag(i)} onClick=${() => drawDialog(p, x, sc.num + tag(i))}>${s.frames[x.id] ? html`<img src=${s.frames[x.id].img} alt=${x.desc || 'Storyboard frame'} draggable=${false} />` : html`<span><${Icon} n="pencil" s=${22} />Draw this shot</span>`}</button></div>
      <header><b>${sc.num}${tag(i)}</b><${Pick} label="Shot size" hideLabel blank="Size" value=${x.size} options=${SIZES} disabled=${ro} onSave=${(v) => set(x, { size: v || null })} />
        ${comments(x.id) ? html`<button class="cnum" onClick=${() => setTalk(x.id)} aria-label="Comments">${comments(x.id)}</button>` : null}<${Menu} cls="ib" icon="more" right title=${'Shot ' + sc.num + tag(i) + ' actions'} items=${actions(x, L, i, sc)} /></header>
      <${Field} area rows=${2} label="Description" hideLabel value=${x.desc} placeholder="What do we see?" disabled=${ro} onSave=${(v) => set(x, { desc: v || null })} />
      <div class="two"><${Pick} label="Angle" value=${x.angle} blank="Not set" options=${ANGLES} disabled=${ro} onSave=${(v) => set(x, { angle: v || null })} /><${Pick} label="Movement" value=${x.move} blank="Not set" options=${MOVES} disabled=${ro} onSave=${(v) => set(x, { move: v || null })} />
        <${Field} label="Lens" value=${x.lens} placeholder="35mm" disabled=${ro} onSave=${(v) => set(x, { lens: v || null })} /><${Field} label="Seconds" type="number" min="0.5" step="0.5" value=${x.dur} disabled=${ro} onSave=${(v) => set(x, { dur: +v > 0 ? +v : null })} /></div>
      <${Field} label="Sound" value=${x.sound} placeholder="Dialogue, effects, music" disabled=${ro} onSave=${(v) => set(x, { sound: v || null })} /></article>`;

    return html`<div class="view"><header class="vh"><div><h1>Storyboards</h1><p>${count} ${count === 1 ? 'shot' : 'shots'} across ${D.scenes.length} ${D.scenes.length === 1 ? 'scene' : 'scenes'}</p></div>
      <div class="row"><${Tabs} label="Layout" value=${mode} onPick=${(m) => { setMode(m); BL.pref('boards', m); }} options=${[['boards', 'Boards'], ['list', 'Shot list']]} />
        <select class="fi jump" aria-label="Show scene" value=${only} onChange=${(e) => setOnly(e.target.value)}><option value="">All scenes</option>${D.scenes.map((x) => html`<option key=${x.id} value=${x.id}>${x.num}. ${x.head}</option>`)}</select>
        <${Pick} label="Frame shape" hideLabel value=${D.st.aspect} options=${Object.keys(ASPECTS)} disabled=${ro} onSave=${(v) => p.store.patch('meta', 'settings', { aspect: v })} />
        <button class="btn" onClick=${() => playDialog(p, D, only)}><${Icon} n="play" />Play</button>
        <${Menu} label="Print and export" right items=${[{ label: 'Print boards, 3 across', go: () => printBoards(p, D, scenes, 3) }, { label: 'Print boards, 2 across', go: () => printBoards(p, D, scenes, 2) }, { label: 'Print shot list', go: () => ui.print(html`<div class="pr"><h1>${p.title}: shot list</h1><table><thead><tr>${HEAD.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${shotRows(p, D).map((r) => html`<tr>${r.map((v) => html`<td>${v}</td>`)}</tr>`)}</tbody></table></div>`, { landscape: true, title: p.title + ' shot list' }) }, { label: 'Shot list spreadsheet (.csv)', go: () => ui.download(p.title + ' shot list.csv', ui.csv([HEAD].concat(shotRows(p, D))), 'text/csv') }]} /></div></header>
      ${!D.scenes.length && html`<${Empty} title="Boards follow your scenes"><p>Write a scene heading in the script and it shows up here, ready for shots.</p><button class="btn go" onClick=${() => go('script')}>Go to script</button></${Empty}>`}
      ${scenes.map((sc) => { const L = shotsOf(s, sc.id), secs = L.reduce((n, x) => n + (x.dur || 0), 0); return html`<section class="bs" key=${sc.id} onDragOver=${(e) => { if (drag) e.preventDefault(); }} onDrop=${(e) => { e.preventDefault(); if (drag) place(drag, sc.id, null); setDrag(null); setOver(null); }}>
        <header><span class=${'dot k-' + sc.kind} /><h2>${sc.num}. ${sc.head}</h2><span class="grow">${L.length ? L.length + (L.length === 1 ? ' shot, ' : ' shots, ') + secs + ' s' : ''}</span><button class="tx" onClick=${() => go('script', sc.id)}>Read scene</button></header>
        ${sc.m.syn && html`<p class="syn">${sc.m.syn}</p>`}
        ${mode === 'boards' ? html`<div class="boards">${L.map((x, i) => board(sc, L, x, i))}${!ro && html`<button class="addshot" onClick=${() => add(sc.id)}><${Icon} n="plus" />Add shot</button>`}</div>`
        : html`<div class="scrollx"><table class="grid"><thead><tr><th>Shot</th><th>Size</th><th>Angle</th><th>Movement</th><th>Lens</th><th>Gear</th><th>Description</th><th>Sound</th><th>Sec</th><th>Done</th><th /></tr></thead><tbody>${L.map((x, i) => html`<tr key=${x.id} class=${x.done ? 'shotdone' : ''}><th scope="row">${sc.num}${tag(i)}</th>
            <td><${Pick} label="Size" hideLabel blank="" value=${x.size} options=${SIZES} disabled=${ro} onSave=${(v) => set(x, { size: v || null })} /></td><td><${Pick} label="Angle" hideLabel blank="" value=${x.angle} options=${ANGLES} disabled=${ro} onSave=${(v) => set(x, { angle: v || null })} /></td><td><${Pick} label="Movement" hideLabel blank="" value=${x.move} options=${MOVES} disabled=${ro} onSave=${(v) => set(x, { move: v || null })} /></td>
            <td><${Field} label="Lens" hideLabel width="5em" value=${x.lens} disabled=${ro} onSave=${(v) => set(x, { lens: v || null })} /></td><td><${Field} label="Gear" hideLabel width="7em" value=${x.gear} disabled=${ro} onSave=${(v) => set(x, { gear: v || null })} /></td><td><${Field} area rows=${1} label="Description" hideLabel width="17em" value=${x.desc} disabled=${ro} onSave=${(v) => set(x, { desc: v || null })} /></td><td><${Field} label="Sound" hideLabel width="9em" value=${x.sound} disabled=${ro} onSave=${(v) => set(x, { sound: v || null })} /></td><td><${Field} label="Seconds" hideLabel type="number" min="0.5" step="0.5" width="4.2em" value=${x.dur} disabled=${ro} onSave=${(v) => set(x, { dur: +v > 0 ? +v : null })} /></td>
            <td class="mid"><input type="checkbox" aria-label="Shot done" checked=${!!x.done} disabled=${ro} onChange=${(e) => set(x, { done: e.target.checked ? 1 : null })} /></td><td><${Menu} cls="ib" icon="more" right title=${'Shot ' + sc.num + tag(i) + ' actions'} items=${actions(x, L, i, sc)} /></td></tr>`)}</tbody></table></div>${!ro && html`<button class="btn sm" onClick=${() => add(sc.id)}><${Icon} n="plus" />Add shot</button>`}`}
      </section>`; })}
      ${openTalk && html`<aside class="drawer" aria-label="Shot comments"><header><h2>Shot comments</h2><${IconBtn} n="x" label="Close" onClick=${() => setTalk(null)} /></header><p>${openTalk.desc}</p><${BL.Thread} p=${p} c="shots" id=${talk} /></aside>`}
    </div>`;
  }
  Object.assign(BL, { BoardsView, shotsOf, ASPECTS });
})(globalThis.BL = globalThis.BL || {});
