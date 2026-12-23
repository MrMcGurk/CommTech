/* Shot list, storyboards and animatic playback. The drawing pad is in pad.js. */
(function (BL) {
  'use strict';
  const { html, ui } = BL;
  const { useState, useEffect } = BL.hooks;
  const { Icon, IconBtn, Field, Pick, Check, Menu, Empty, Tabs, toast } = ui;

  const SIZES = [['EWS', 'Extreme wide'], ['WS', 'Wide'], ['FS', 'Full'], ['MWS', 'Medium wide'], ['MS', 'Medium'], ['MCU', 'Medium close-up'], ['CU', 'Close-up'], ['ECU', 'Extreme close-up'], ['OTS', 'Over the shoulder'], ['POV', 'Point of view'], ['2S', 'Two-shot'], ['INSERT', 'Insert']];
  const ANGLES = ['Eye level', 'Low', 'High', 'Overhead', 'Dutch', 'Ground level', 'Shoulder level', 'Hip level'];
  const MOVES = ['Static', 'Pan', 'Tilt', 'Tilt down', 'Tilt up', 'Push in', 'Pull out', 'Dolly', 'Tracking', 'Handheld', 'Gimbal', 'Crane', 'Zoom', 'Whip pan', 'Rack focus', 'Drone'];
  const ASPECTS = { '16:9': 16 / 9, '1.85:1': 1.85, '2.39:1': 2.39, '4:3': 4 / 3, '1:1': 1, '9:16': 9 / 16 };
  // Shots are numbered, not lettered: letters already mean scenes added after the numbers were locked (2A).
  const tag = (i) => '-' + (i + 1);
  const shotsOf = (state, sc) => BL.sorted(state.shots).filter((x) => x.sc === sc);
  const sizeName = (k) => (SIZES.find((x) => x[0] === k) || [k, k])[1];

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
    const actions = (x, L, i, sc) => [{ label: 'Draw frame', disabled: ro, go: () => BL.drawDialog(p, x, sc.num + tag(i)) }, { label: 'Use a photo', disabled: ro, go: () => upload(x) }, s.frames[x.id] && !ro && { label: 'Remove frame', go: () => p.store.del('frames', x.id) }, { label: 'Comments', go: () => setTalk(x.id) }, !ro && '-', !ro && { label: 'Move earlier', disabled: !i, go: () => place(x.id, sc.id, L[i - 1].id) }, !ro && { label: 'Move later', disabled: i === L.length - 1, go: () => place(x.id, sc.id, L[i + 2] ? L[i + 2].id : null) }, !ro && { label: 'Duplicate', go: () => copy(x, L, i) }, !ro && '-', !ro && { label: 'Delete shot', danger: 1, go: () => del(x) }];
    const count = Object.values(s.shots).filter((x) => D.byId[x.sc]).length;
    const openTalk = talk && s.shots[talk];
    const comments = (id) => Object.values(s.comments).filter((c) => c.c === 'shots' && c.ref === id && !c.done).length;

    const board = (sc, L, x, i) => html`<article key=${x.id} class=${'board' + (over === x.id ? ' into' : '') + (x.done ? ' shotdone' : '')} onDragOver=${(e) => { if (drag) { e.preventDefault(); setOver(x.id); } }} onDrop=${(e) => { e.preventDefault(); e.stopPropagation(); if (drag) place(drag, sc.id, x.id); setDrag(null); setOver(null); }}>
      <div class="frame" style=${{ aspectRatio: ar }} draggable=${!ro} onDragStart=${(e) => { e.dataTransfer.setData('text/plain', 'shot'); setTimeout(() => setDrag(x.id)); }} onDragEnd=${() => { setDrag(null); setOver(null); }}>
        <button disabled=${ro} aria-label=${'Draw shot ' + sc.num + tag(i)} onClick=${() => BL.drawDialog(p, x, sc.num + tag(i))}>${s.frames[x.id] ? html`<img src=${s.frames[x.id].img} alt=${x.desc || 'Storyboard frame'} draggable=${false} />` : html`<span><${Icon} n="pencil" s=${22} />Draw this shot</span>`}</button></div>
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
