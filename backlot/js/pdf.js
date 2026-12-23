/* Writes screenplay PDFs directly using the built-in Courier fonts, so page geometry is exact on every machine. */
(function (BL) {
  'use strict';
  // Windows-1252 slots that differ from Latin-1.
  const CP = { 0x20ac: 128, 0x201a: 130, 0x192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x2c6: 136, 0x2030: 137, 0x160: 138, 0x2039: 139, 0x152: 140, 0x17d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x2dc: 152, 0x2122: 153, 0x161: 154, 0x203a: 155, 0x153: 156, 0x17e: 158, 0x178: 159 };
  function code(ch) {
    const c = ch.codePointAt(0);
    if ((c >= 32 && c < 127) || (c >= 160 && c < 256)) return c;
    if (CP[c]) return CP[c];
    const d = ch.normalize('NFD').codePointAt(0);
    return d >= 32 && d < 127 ? d : 0;
  }
  function encode(s, lost) {
    let out = '';
    for (const ch of s) {
      let c = code(ch);
      if (!c) { if (lost) lost.add(ch); c = 63; }
      out += c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c) : c < 128 ? String.fromCharCode(c) : '\\' + c.toString(8);
      if (ch.length === 2) out += ' '; // keep columns aligned after a surrogate pair
    }
    return out;
  }
  const num = (n) => String(Math.round(n * 100) / 100);

  /** opts: {paper, header, rev, nums, titleLines, title, pages, wm} */
  function scriptPdf(layout, opts) {
    const P = BL.PAPER[opts.paper] || BL.PAPER.letter, CW = 7.2, LH = 12, lost = new Set();
    // Baseline of the first body line sits one inch down, plus the ascent of 12pt Courier.
    const Y = (y) => P.h - 72 - y * LH - 9.5;
    const text = (x, y, s, st) => 'BT /F' + (st & 3) + ' 12 Tf ' + num(x) + ' ' + num(y) + ' Td (' + encode(s, lost) + ') Tj ET\n' +
      (st & 4 ? num(x) + ' ' + num(y - 1.6) + ' m ' + num(x + s.length * CW) + ' ' + num(y - 1.6) + ' l S\n' : '');
    const line = (l) => {
      let col = l.col;
      if (l.align === 'r') col = l.col + l.w - l.text.length;
      if (l.align === 'c') col = l.col + (l.w - l.text.length) / 2;
      const y = Y(l.y);
      let out = '';
      const base = l.bold ? 1 : 0;
      for (let i = 0; i < l.text.length;) {
        const st = (l.st ? l.st[i] : 0) | base;
        let j = i + 1;
        while (j < l.text.length && ((l.st ? l.st[j] : 0) | base) === st) j++;
        const seg = l.text.slice(i, j);
        if (seg.trim()) out += text((col + i) * CW, y, seg, st);
        i = j;
      }
      if (l.num !== undefined && opts.nums) out += text((l.col - 4 - l.num.length) * CW, y, l.num, base) + text(77 * CW, y, l.num, base);
      return out;
    };
    const streams = [];
    if (opts.titleLines) streams.push(opts.titleLines.map(line).join(''));
    for (const pg of layout.pages) {
      if (opts.pages && !opts.pages.includes(pg.n)) continue;
      let s = '';
      const hy = P.h - 36 - 9.5;
      if (pg.n > 1) s += text((75 - String(pg.n).length - 1) * CW, hy, pg.n + '.', 0);
      if (opts.header) s += text(15 * CW, hy, opts.header.slice(0, 50), 0);
      const starred = new Set();
      for (const l of pg.lines) {
        s += line(l);
        if (opts.rev && l.rev === opts.rev && !starred.has(l.y)) { starred.add(l.y); s += text(80 * CW, Y(l.y), '*', 0); }
      }
      streams.push(s);
    }

    const objs = [];
    const add = (body) => { objs.push(body); return objs.length; };
    const pagesId = 2;
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add(''); // filled in below once the pages exist
    const fonts = ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'].map((f) => add('<< /Type /Font /Subtype /Type1 /BaseFont /' + f + ' /Encoding /WinAnsiEncoding >>'));
    const res = '<< /Font << ' + fonts.map((id, i) => '/F' + i + ' ' + id + ' 0 R').join(' ') + ' >> >>';
    const kids = [];
    for (const s of streams) {
      const body = '0.7 w\n' + s;
      const c = add('<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream');
      kids.push(add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 ' + P.w + ' ' + P.h + '] /Resources ' + res + ' /Contents ' + c + ' 0 R >>'));
    }
    objs[1] = '<< /Type /Pages /Count ' + kids.length + ' /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] >>';
    const info = add('<< /Title (' + encode(opts.title || 'Script') + ') /Creator (Backlot) >>');
    // Every byte is ASCII here, so string offsets are byte offsets.
    let pdf = '%PDF-1.4\n';
    const xref = [];
    objs.forEach((o, i) => { xref.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    const at = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + xref.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
      'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + at + '\n%%EOF\n';
    return { bytes: new TextEncoder().encode(pdf), lost: [...lost] };
  }
  BL.scriptPdf = scriptPdf;
})(globalThis.BL = globalThis.BL || {});
