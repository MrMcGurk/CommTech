/* Scene cards (outline) and the script breakdown. */
(function (BL) {
  'use strict';
  const { html, ui, TYPES } = BL;
  const { useState, useEffect, useRef } = BL.hooks;
  const { Icon, IconBtn, Field, Pick, Menu, Empty, toast } = ui;

  /** Move a scene and everything in it to sit before `beforeId`, or to the end. */
  function moveScene(p, id, beforeId) {
    const D = BL.derive(p.store.state), i = D.scenes.findIndex((s) => s.id === id);
    if (id === beforeId || i < 0) return;
    const next = D.scenes[i + 1];
    if (next ? next.id === beforeId : !beforeId) return;
    const moving = D.scenes[i].blocks, ids = new Set(moving.map((b) => b.id)), rest = D.list.filter((b) => !ids.has(b.id));
    const at = beforeId ? rest.findIndex((b) => b.id === beforeId) : rest.length;
    const keys = BL.keysBetween(at ? rest[at - 1].o : null, at < rest.length ? rest[at].o : null, moving.length);
    p.store.tx(() => moving.forEach((b, k) => p.store.patch('blocks', b.id, { o: keys[k] })));
  }
  function addScene(p, afterId) {
    const D = BL.derive(p.store.state), s = D.byId[afterId], list = D.list;
    const last = s ? s.blocks[s.blocks.length - 1].id : list.length ? list[list.length - 1].id : null;
    const i = list.findIndex((b) => b.id === last), keys = BL.keysBetween(i >= 0 ? list[i].o : null, list[i + 1] ? list[i + 1].o : null, 2);
    const id = BL.uid();
    p.store.tx(() => { p.store.put('blocks', id, { t: 'heading', x: '', o: keys[0] }); p.store.put('blocks', BL.uid(), { t: 'action', x: '', o: keys[1] }); });
    return id;
  }

  function ScenesView({ p, D, go }) {
    const [drag, setDrag] = useState(null), [over, setOver] = useState(null);
    const ro = !p.canEdit, n = D.scenes.length;
    const drop = (e, id) => { e.preventDefault(); if (drag) moveScene(p, drag, id); setDrag(null); setOver(null); };
    return html`<div class="view"><header class="vh"><div><h1>Scene cards</h1><p>Drag a card and the whole scene moves in the script.</p></div>
      ${!ro && html`<button class="btn go" onClick=${() => { const id = addScene(p); setTimeout(() => { const c = document.querySelector('[data-card="' + id + '"] textarea'); if (c) { c.scrollIntoView({ block: 'center' }); c.focus(); } }, 120); }}><${Icon} n="plus" />Add scene</button>`}</header>
      ${!n && html`<${Empty} title="No scenes yet"><p>Add a scene here, or type a heading such as INT. KITCHEN - DAY in the script.</p></${Empty}>`}
      <div class="cards">${D.scenes.map((s, i) => html`<article key=${s.id} data-card=${s.id} class=${'card' + (drag === s.id ? ' lift' : '') + (over === s.id ? ' into' : '')} style=${{ '--k': s.m.color || 'var(--line)' }}
          onDragOver=${(e) => { if (drag) { e.preventDefault(); setOver(s.id); } }} onDrop=${(e) => drop(e, s.id)}>
        <header draggable=${!ro} onDragStart=${(e) => { e.dataTransfer.setData('text/plain', s.head); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setDragImage(e.currentTarget.parentElement, 20, 20); setTimeout(() => setDrag(s.id)); }} onDragEnd=${() => { setDrag(null); setOver(null); }}>
          <span class=${'dot k-' + s.kind} /><b>${s.num}</b><span class="grow">${BL.eighths(s.eighths)} pg</span>
          <${Menu} cls="ib" icon="more" right title=${'Scene ' + s.num + ' actions'} items=${[{ label: 'Open in script', go: () => go('script', s.id) }, { label: 'Breakdown', go: () => go('breakdown', s.id) }, { label: 'Storyboard', go: () => go('boards', s.id) }, !ro && '-', !ro && { label: 'Move earlier', disabled: !i, go: () => moveScene(p, s.id, D.scenes[i - 1].id) }, !ro && { label: 'Move later', disabled: i === n - 1, go: () => moveScene(p, s.id, D.scenes[i + 2] ? D.scenes[i + 2].id : null) }, !ro && { label: 'Add scene after', go: () => addScene(p, s.id) }, !ro && '-', !ro && { label: 'Delete scene', danger: 1, go: () => { p.store.tx(() => s.blocks.forEach((b) => p.store.del('blocks', b.id))); toast('Scene ' + s.num + ' deleted.', { act: ['Undo', () => p.store.undo()] }); } }]} /></header>
        <${Field} area rows=${1} cls="hd" label=${'Heading of scene ' + s.num} hideLabel value=${(p.store.get('blocks', s.id) || {}).x} placeholder="INT. PLACE - DAY" disabled=${ro} onSave=${(v) => p.store.patch('blocks', s.id, { x: v.replace(/\s*\n\s*/g, ' ') })} />
        <${Field} area rows=${4} label=${'Synopsis of scene ' + s.num} hideLabel value=${s.m.syn} placeholder="What happens, and what changes?" disabled=${ro} onSave=${(v) => p.store.patch('scenes', s.id, { syn: v || null })} />
        <footer><span>${s.cast.slice(0, 4).map((k) => D.chars[k].name).join(', ')}${s.cast.length > 4 ? ' +' + (s.cast.length - 4) : ''}</span><${BL.Swatches} value=${s.m.color} disabled=${ro} onSave=${(v) => p.store.patch('scenes', s.id, { color: v })} /></footer>
      </article>`)}
      ${drag && html`<div class=${'cardend' + (over === 'end' ? ' into' : '')} onDragOver=${(e) => { e.preventDefault(); setOver('end'); }} onDrop=${(e) => drop(e, null)}>Move to the end</div>`}</div></div>`;
  }

  // ---------- breakdown ----------
  // Key, name, color. Colors follow the usual breakdown-sheet marking.
  const CATS = [['extras', 'Background', '#8fbf5a'], ['stunts', 'Stunts', '#e08a2e'], ['props', 'Props', '#9b72cf'], ['wardrobe', 'Wardrobe', '#4c8fc7'], ['makeup', 'Makeup and hair', '#e07aa8'], ['set', 'Set dressing', '#3fa796'], ['vehicles', 'Vehicles', '#c9742f'], ['animals', 'Animals', '#a0743c'], ['sfx', 'Special effects', '#2f86d6'], ['vfx', 'Visual effects', '#6b7fe3'], ['sound', 'Sound', '#a68a1c'], ['music', 'Music', '#c2568b'], ['camera', 'Camera and grip', '#6d7d82'], ['lighting', 'Lighting', '#d6a50f'], ['greens', 'Greenery', '#4f9a4a'], ['safety', 'Safety and security', '#d0453a'], ['misc', 'Other', '#8a9699']];
  const CAT = Object.fromEntries(CATS.map(([k, n, c]) => [k, { name: n, color: c }]));

  function tagElement(p, sceneId, cat, name) {
    name = name.trim().replace(/\s+/g, ' ');
    if (!name) return null;
    const s = p.store.state;
    const hit = Object.keys(s.elements).find((id) => s.elements[id].cat === cat && s.elements[id].name.toLowerCase() === name.toLowerCase());
    const id = hit || BL.uid();
    p.store.tx(() => {
      if (!hit) p.store.put('elements', id, { cat, name: name[0].toUpperCase() + name.slice(1) });
      const m = p.store.get('scenes', sceneId) || {};
      p.store.patch('scenes', sceneId, { tags: Object.assign({}, m.tags, { [id]: 1 }) });
    });
    return id;
  }
  const untag = (p, sceneId, id) => { const m = p.store.get('scenes', sceneId) || {}; const tags = Object.assign({}, m.tags); delete tags[id]; p.store.patch('scenes', sceneId, { tags }); };
  const tagsOf = (s, m) => Object.keys((m && m.tags) || {}).filter((id) => s.elements[id]).map((id) => Object.assign({ id }, s.elements[id]));

  /** Mark tagged names inside a line of script. */
  function marked(text, tags) {
    const t = BL.plain(text), names = tags.filter((x) => x.name.length > 2).sort((a, b) => b.name.length - a.name.length);
    if (!names.length || !t) return t;
    const re = new RegExp('(?<![\\p{L}\\p{N}])(' + names.map((x) => x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
    const out = []; let at = 0;
    for (const m of t.matchAll(re)) { const tag = names.find((x) => x.name.toLowerCase() === m[0].toLowerCase()); out.push(t.slice(at, m.index), html`<mark style=${{ '--c': CAT[tag.cat] ? CAT[tag.cat].color : '#8a9699' }} title=${CAT[tag.cat] && CAT[tag.cat].name}>${m[0]}</mark>`); at = m.index + m[0].length; }
    out.push(t.slice(at));
    return out;
  }

  function BreakdownView({ p, D, go, focusScene, clearFocus }) {
    const s = p.store.state, ro = !p.canEdit;
    const [id, setId] = useState(focusScene || null), [pick, setPick] = useState(null), page = useRef(null), popRef = useRef(null);
    useEffect(() => { if (focusScene) { setId(focusScene); clearFocus(); } }, [focusScene]);
    const scene = D.byId[id] || D.scenes[0];
    useEffect(() => { setPick(null); }, [id]);
    useEffect(() => { p.setWhere({ view: 'breakdown', block: scene && scene.id }); }, [scene && scene.id]);
    if (!scene) return html`<div class="view"><${Empty} title="Nothing to break down yet"><p>Write a scene first. Then come back to tag its props, wardrobe, sound and everything else it needs.</p><button class="btn go" onClick=${() => go('script')}>Go to script</button></${Empty}></div>`;
    const tags = tagsOf(s, scene.m), i = D.scenes.indexOf(scene);
    const grab = () => setTimeout(() => {
      const q = getSelection(), t = q.toString().replace(/\s+/g, ' ').trim();
      if (ro || !t || t.length > 80 || !page.current || !page.current.contains(q.anchorNode) || !page.current.contains(q.focusNode)) { if (!popRef.current || !popRef.current.contains(document.activeElement)) setPick(null); return; }
      const r = q.getRangeAt(0).getBoundingClientRect(), h = page.current.getBoundingClientRect();
      setPick({ t, x: Math.max(0, Math.min(r.left - h.left, h.width - 330)), y: r.bottom - h.top + 8 });
    });
    const tag = (cat) => { tagElement(p, scene.id, cat, pick.t); getSelection().removeAllRanges(); setPick(null); };
    return html`<div class="bd">
      <nav class="scenes" aria-label="Scenes"><header><h2>Scenes</h2><span>${D.scenes.length}</span></header><ol>${D.scenes.map((x) => html`<li key=${x.id}><button class=${x === scene ? 'on' : ''} aria-current=${x === scene ? 'true' : undefined} onClick=${() => setId(x.id)}><span class=${'bar k-' + x.kind} /><b>${x.num}</b><span class="hd">${x.head}</span><i>${tagsOf(s, x.m).length || ''}</i></button></li>`)}</ol></nav>
      <section class="bdpage"><header class="vh"><div><h1>Breakdown</h1><p>${ro ? 'Tagged elements are marked in the text.' : 'Select words in the scene to tag them.'}</p></div>
        <div class="row"><${IconBtn} n="left" label="Previous scene" disabled=${!i} onClick=${() => setId(D.scenes[i - 1].id)} /><select class="fi jump" aria-label="Scene" value=${scene.id} onChange=${(e) => setId(e.target.value)}>${D.scenes.map((x) => html`<option key=${x.id} value=${x.id}>${x.num}. ${x.head}</option>`)}</select><${IconBtn} n="right" label="Next scene" disabled=${i === D.scenes.length - 1} onClick=${() => setId(D.scenes[i + 1].id)} /></div></header>
        <div class="bdtext" ref=${page} onMouseUp=${grab} onTouchEnd=${grab} onKeyUp=${grab}>
          ${scene.blocks.map((b) => html`<p key=${b.id} class=${'rd t-' + b.t}>${marked(b.x || '', b.t === 'heading' ? [] : tags)}</p>`)}
          ${pick && html`<div class="tagger" ref=${popRef} style=${{ left: pick.x + 'px', top: pick.y + 'px' }}><b>Tag “${pick.t}” as</b><div>${CATS.map(([k, n, c]) => html`<button key=${k} style=${{ '--c': c }} onMouseDown=${(e) => e.preventDefault()} onClick=${() => tag(k)}>${n}</button>`)}</div></div>`}
        </div></section>
      <aside class="side bdside" aria-label="Scene elements"><div class="pan" key=${scene.id}>
        <h3 class="sh"><span class=${'dot k-' + scene.kind} />Scene ${scene.num}</h3><p class="facts">${BL.eighths(scene.eighths)} pages</p>
        <${Field} type="number" min="5" step="5" label="Shooting time" suffix="minutes" value=${scene.est} disabled=${ro} onSave=${(v) => p.store.patch('scenes', scene.id, { est: +v > 0 ? +v : null })} />
        <section class="cat" style=${{ '--c': '#d0453a' }}><h4>Cast</h4><div class="chips">${scene.cast.map((k) => html`<span key=${k}>${D.chars[k].no}. ${D.chars[k].name}${!ro && scene.m.also && scene.m.also[k] && html`<button aria-label=${'Remove ' + D.chars[k].name} onClick=${() => { const also = Object.assign({}, scene.m.also); delete also[k]; p.store.patch('scenes', scene.id, { also }); }}><${Icon} n="x" s=${12} /></button>`}</span>`)}${!scene.cast.length && html`<em>Nobody speaks</em>`}</div>
          ${!ro && D.cast.some((c) => !scene.cast.includes(c.key)) && html`<${Pick} label="Add a character who does not speak" hideLabel value="" blank="Add someone who doesn’t speak…" options=${D.cast.filter((c) => !scene.cast.includes(c.key)).map((c) => [c.key, c.name])} onSave=${(k) => k && p.store.patch('scenes', scene.id, { also: Object.assign({}, scene.m.also, { [k]: 1 }) })} />`}</section>
        ${CATS.filter(([k]) => tags.some((t) => t.cat === k)).map(([k, n, c]) => html`<section class="cat" key=${k} style=${{ '--c': c }}><h4>${n}</h4><div class="chips">${tags.filter((t) => t.cat === k).map((t) => html`<span key=${t.id}>${t.name}${!ro && html`<button aria-label=${'Remove ' + t.name} onClick=${() => untag(p, scene.id, t.id)}><${Icon} n="x" s=${12} /></button>`}</span>`)}</div></section>`)}
        ${!ro && html`<${AddElement} p=${p} sceneId=${scene.id} />`}
        <${Field} area label="Production notes" value=${scene.m.notes} disabled=${ro} onSave=${(v) => p.store.patch('scenes', scene.id, { notes: v || null })} />
      </div></aside></div>`;
  }
  function AddElement({ p, sceneId }) {
    const [cat, setCat] = useState('props'), [name, setName] = useState('');
    const els = p.store.state.elements;
    return html`<form class="addel" onSubmit=${(e) => { e.preventDefault(); if (tagElement(p, sceneId, cat, name)) setName(''); }}><h4>Add an element</h4>
      <${Pick} label="Category" hideLabel value=${cat} onSave=${setCat} options=${CATS.map(([k, n]) => [k, n])} />
      <input class="fi" aria-label="Element name" placeholder="Element name" list="elnames" value=${name} onInput=${(e) => setName(e.target.value)} />
      <datalist id="elnames">${[...new Set(Object.values(els).filter((x) => x.cat === cat).map((x) => x.name))].map((n) => html`<option key=${n} value=${n} />`)}</datalist>
      <button class="btn" disabled=${!name.trim()}>Add</button></form>`;
  }

  Object.assign(BL, { ScenesView, BreakdownView, CATS, CAT, tagsOf, moveScene });
})(globalThis.BL = globalThis.BL || {});
