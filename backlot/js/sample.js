/* The example project: a short script with its boards, places and schedule filled in. */
(function (BL) {
  'use strict';
  const SCRIPT = `Title: Dead Air
Credit: Written by
Author: The Backlot Example
Draft date: First draft
Contact:
    Room 114
    Westfield Secondary

FADE IN:

INT. SCHOOL RADIO STATION - NIGHT

= Maya signs off her last show and hears a caller who should not exist.

A converted storage closet. Egg-carton foam on the walls. One red bulb: ON AIR.

MAYA OKAFOR (17), headphones around her neck like a doctor with a stethoscope, leans into a taped-up microphone.

MAYA
That was the last song of the last show. Station 88.1 goes dark at midnight, and nobody at the board office will even notice. So. This is Maya Okafor, signing off.

She reaches for the power switch. The phone RINGS.

She looks at it. The cord hangs loose. It isn't plugged in.

MAYA
(not sure who she's asking)
Hello?

CALLER (V.O.)
Long-time listener. First-time caller.

INT. SCHOOL HALLWAY - CONTINUOUS

= Leo finds the station's power was cut hours ago.

LEO TRAN (17), backpack, bike helmet still on, jogs past dark classrooms. He stops at an open electrical panel.

Every breaker is OFF. A tag hangs from the main: *DISCONNECTED 6:00 PM.*

Leo looks down the hall. At the far end, under the station door, red light.

LEO
Maya?

INT. SCHOOL RADIO STATION - NIGHT

= The caller requests a song. The date gives it away.

Maya turns the dead phone cord over in her fingers. The voice keeps coming.

CALLER (V.O.)
Could you play one for me? It's for the kids in the gym. They're waiting out the storm.

MAYA
There's no storm.

CALLER (V.O.)
Sure there is. They've got us all sleeping on mats. It's in the paper.

On the wall behind her: a framed front page. *ICE STORM TRAPS 200 AT WESTFIELD.* A photo of a boy at this same microphone. The date: _January 1998._

The door BANGS open. Leo.

LEO
How are you on the air?

MAYA
What do you mean?

LEO ^
There's no power.

They both look at the red bulb. It glows.

EXT. SCHOOL PARKING LOT - DAWN

= They listen from Leo's car. The signal is still going.

Frost on everything. Leo's hatchback idles alone under a dead light standard.

INT. LEO'S CAR - DAWN

= The caller dedicates a song to Maya.

Maya and Leo share one blanket. Leo turns the dial. Static. Static. Then:

CALLER (V.O.)
...and this one goes out to Maya, who stayed on late.

A SONG begins, scratchy and warm. Maya turns it up.

MAYA
(small smile)
He's got good taste.

CUT TO:

INT. SCHOOL RADIO STATION - DAY

= Empty booth, everything unplugged, one light.

Empty. Every cable coiled on the desk.

The red bulb is still on.

FADE OUT.
`;

  // Rough storyboard drawings, made of plain shapes so the example carries no image files.
  // Characters go on top as objects, so they can be moved with the Select tool like any others.
  function sketch(draw) {
    const c = document.createElement('canvas');
    c.width = 960; c.height = 540;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 960, 540);
    g.lineWidth = 5; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#23292b';
    const fill = (f, col) => { g.fillStyle = col; f(); g.fill(); };
    const rect = (x, y, w, h, col) => { if (col) { g.fillStyle = col; g.fillRect(x, y, w, h); } g.strokeRect(x, y, w, h); };
    const line = (...p) => { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
    const circ = (x, y, r, col) => { g.beginPath(); g.arc(x, y, r, 0, 7); if (col) { g.fillStyle = col; g.fill(); } g.stroke(); };
    draw({ g, rect, line, circ, fill });
    return c;
  }

  BL.sampleState = function () {
    const { state: s } = BL.stateFrom(BL.parseFountain(SCRIPT));
    const D = BL.derive(s), sc = D.scenes, uid = BL.uid;
    const patch = (i, f) => { s.scenes[sc[i].id] = Object.assign({}, s.scenes[sc[i].id], f); };
    s.meta.settings = { nums: 1 };

    const place = (name, f) => { const id = uid(); s.locations[id] = Object.assign({ name, o: BL.between(null, null) }, f); return id; };
    const school = place('Westfield Secondary', { status: 'confirmed', addr: '40 Westfield Road', who: 'Office: ask for the evening custodian', park: 'Staff lot after 4 PM. Load in through the east doors.', hosp: 'Add the nearest hospital before you shoot', notes: 'Hallway lights are on a timer and shut off at 9 PM.\nHVAC is loud in Room 114. Ask to have it switched off for sound.' });
    const lot = place('North parking lot', { status: 'permit', addr: '40 Westfield Road, north entrance', park: 'Keep the first two rows clear for the shot.', notes: 'Sunrise shoot. Dress warm.' });
    for (const [name, loc] of [['SCHOOL RADIO STATION', school], ['SCHOOL HALLWAY', school], ['SCHOOL PARKING LOT', lot], ["LEO'S CAR", lot]]) s.sets[BL.slug(name)] = { name, loc };

    const person = (name, dept, role, f) => { const id = uid(); s.contacts[id] = Object.assign({ name, dept, role }, f); return id; };
    const a = person('Student A', 'Cast', 'Maya'), b = person('Student B', 'Cast', 'Leo'), c = person('Student C', 'Cast', 'Caller (voice)');
    person('Student D', 'Production', 'Director'); person('Student E', 'Camera', 'Camera operator'); person('Student F', 'Sound', 'Sound and boom'); person('Student G', 'Lighting', 'Gaffer');
    s.chars.MAYA = { name: 'MAYA', who: a, bio: 'Runs the station alone. Talks to an audience she assumes is not there.' };
    s.chars.LEO = { name: 'LEO', who: b, bio: 'Practical. Believes in breakers and extension cords.' };
    s.chars.CALLER = { name: 'CALLER', who: c, bio: 'Kind, unhurried. Voice from 1998.' };

    const el = (cat, name, ...at) => { const id = uid(); s.elements[id] = { cat, name }; at.forEach((i) => { const m = s.scenes[sc[i].id] || {}; s.scenes[sc[i].id] = Object.assign({}, m, { tags: Object.assign({}, m.tags, { [id]: 1 }) }); }); };
    el('props', 'Unplugged phone', 0, 2); el('props', 'Taped-up microphone', 0, 2, 5); el('props', 'Framed front page (1998)', 2); el('props', 'Bike helmet', 1); el('props', 'Blanket', 4);
    el('set', 'Egg-carton foam', 0, 2, 5); el('set', 'ON AIR bulb', 0, 2, 5); el('wardrobe', 'Headphones', 0, 2); el('vehicles', "Leo's hatchback", 3, 4); el('sound', 'Phone ring', 0); el('music', 'Scratchy 1998 song', 4); el('sfx', 'Frost on windshield', 3, 4);

    const shot = (i, o, f, draw, objs = []) => { const id = uid(); s.shots[id] = Object.assign({ sc: sc[i].id, o }, f); if (draw) s.frames[id] = BL.makeFrame(sketch(draw), objs); };
    const fig = (b, p, x, y, k, f = 1) => ({ t: 'fig', b, p, x, y, s: k, f });
    const O = BL.keysBetween(null, null, 5);
    shot(0, O[0], { size: 'WS', angle: 'Eye level', move: 'Static', lens: '24mm', dur: 5, desc: 'The whole booth. Red bulb is the only light.' }, ({ rect, line, circ }) => { rect(60, 40, 840, 460, '#dfe3e2'); line(60, 40, 250, 130); line(900, 40, 710, 130); rect(250, 130, 460, 240, '#c9cfce'); circ(480, 90, 22, '#e4572e'); }, [fig('woman', 'sit', 560, 612, 3.5), { t: 'rect', x: 730, y: 545, w: 250, h: 130, lw: 6, k: 2 }, { t: 'line', x: 745, y: 432, w: -40, h: -80, lw: 6 }, { t: 'line', x: 765, y: 476, w: 0, h: 8, lw: 14 }]);
    shot(0, O[1], { size: 'MCU', angle: 'Eye level', move: 'Push in', lens: '50mm', dur: 6, desc: 'Maya signs off. Slow push as she reaches for the switch.' }, ({ rect, line, circ }) => { rect(0, 0, 960, 540, '#cfd6d5'); circ(790, 330, 38, '#5c676a'); line(790, 368, 840, 540); circ(840, 90, 26, '#e4572e'); }, [fig('woman', 'talk', 560, 1330, 13.4)]);
    shot(0, O[2], { size: 'INSERT', angle: 'High', move: 'Tilt down', lens: '85mm', dur: 3, desc: 'The ringing phone. Tilt down the cord to its loose end.' }, ({ rect, line, circ }) => { rect(0, 300, 960, 240, '#c9cfce'); rect(330, 160, 300, 150, '#5c676a'); circ(480, 235, 44, '#dfe3e2'); line(630, 290, 720, 330, 690, 400, 790, 440, 760, 505); });
    shot(1, O[0], { size: 'WS', angle: 'Low', move: 'Tracking', lens: '18mm', dur: 5, desc: 'Leo jogs toward us. Red glow at the far door.' }, ({ rect, line, g }) => { rect(0, 0, 960, 540, '#b9c2c2'); line(0, 0, 380, 200); line(960, 0, 580, 200); line(0, 540, 380, 330); line(960, 540, 580, 330); rect(380, 200, 200, 130, '#828f92'); g.fillStyle = '#e4572e'; g.fillRect(430, 318, 100, 12); }, [fig('man', 'run', 560, 620, 4.4)]);
    shot(1, O[1], { size: 'INSERT', angle: 'Eye level', move: 'Static', lens: '50mm', dur: 2, desc: 'Breaker panel. Every switch is off.' }, ({ rect }) => { rect(270, 40, 420, 460, '#c9cfce'); for (let i = 0; i < 6; i++) { rect(320, 80 + i * 68, 130, 40, '#5c676a'); rect(510, 80 + i * 68, 130, 40, '#5c676a'); } });
    shot(2, O[0], { size: 'OTS', angle: 'Eye level', move: 'Rack focus', lens: '50mm', dur: 5, desc: 'Over Maya to the framed front page. Rack from her to the date.' });
    shot(2, O[1], { size: 'MS', angle: 'Eye level', move: 'Static', lens: '35mm', dur: 4, desc: 'Two-shot in the doorway. They talk over each other, then look up.' }, ({ rect, line }) => { rect(0, 0, 960, 540, '#dfe3e2'); rect(250, 30, 460, 510, '#c9cfce'); line(290, 540, 290, 70, 670, 70, 670, 540); }, [fig('woman', 'talk', 400, 800, 7), fig('man', 'point', 830, 800, 7, -1)]);
    shot(3, O[0], { size: 'EWS', angle: 'High', move: 'Static', lens: '18mm', dur: 6, desc: 'One car in an empty lot. Exhaust in the cold air.' }, ({ rect, line, circ }) => { rect(0, 0, 960, 200, '#e9dfe2'); rect(0, 200, 960, 340, '#d5dbda'); for (let i = 0; i < 7; i++) line(90 + i * 130, 260, 40 + i * 145, 400); rect(430, 290, 130, 44, '#6f8790'); circ(455, 338, 12, '#23292b'); circ(535, 338, 12, '#23292b'); line(760, 330, 760, 90, 700, 90); });

    // Two shoot days, starting next Saturday.
    const d0 = new Date(); d0.setDate(d0.getDate() + ((6 - d0.getDay() + 7) % 7 || 7));
    const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
    const day1 = uid(), day2 = uid();
    s.days[day1] = { o: O[0], date: BL.ui.iso(d0), call: '16:00', notes: 'Hallway first, while the custodian is still in the building.' };
    s.days[day2] = { o: O[1], date: BL.ui.iso(d1), call: '06:15', notes: 'We have about 40 minutes of usable dawn light.' };
    [[1, day1, 0], [0, day1, 1], [2, day1, 2], [3, day2, 0], [4, day2, 1]].forEach(([i, day, k]) => patch(i, { day, so: O[k] }));

    const cue = D.list.find((x) => x.t === 'dialogue' && /nobody at the board office/.test(x.x));
    s.comments[uid()] = { c: 'blocks', ref: cue.id, text: 'Could this line be shorter? She should be cutting herself off.', by: 'Example', color: '#1d6fa5', ts: Date.now() - 3600000 };
    return s;
  };
})(globalThis.BL = globalThis.BL || {});
