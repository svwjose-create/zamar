// Handwriting from OnSong. It was drawn over OnSong's own page (a Letter sheet, 612 points wide), so the page is
// rebuilt here line for line and the pen strokes go back on top. Chords still follow the key and capo.
const Ink = (() => {
  const LH = 16, TITLE = 23, font = 'Helvetica,Arial,"Liberation Sans",sans-serif';
  let ctx;
  const width = (t, bold) => { ctx ||= document.createElement('canvas').getContext('2d'); ctx.font = (bold ? 'bold 20px ' : '14px ') + font; return ctx.measureText(t).width; };
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const isMeta = l => /^\s*(key|tempo|time)\s*:/i.test(l), isLabel = l => /:\s*$/.test(l) && !l.includes('[');
  // One row per printed line; a line with chords over words takes two, and OnSong wraps only what runs off the page.
  function rows(line, limit) {
    const parts = isMeta(line) ? [line] : line.split(/(\[[^\]]*\])/), segs = []; let x = 0, chords = false, words = false;
    for (const p of parts) if (/^\[.*\]$/.test(p)) { chords = true; segs.push({ x, c: p.slice(1, -1) }); } else if (p) { if (p.trim()) words = true; segs.push({ x, t: p }); x += width(p); }
    const out = []; let row = { segs: [], from: 0 }; out.push(row);
    if (width(line.replace(/\[[^\]]*\]/g, '').trimEnd()) <= limit) row.segs = segs;
    else for (const s of segs) {
      if (s.c !== undefined) { row.segs.push(s); continue; }
      let at = s.x; for (const w of s.t.match(/\s+|\S+/g)) { const n = width(w); if (w.trim() && at + n - row.from > limit) { row = { segs: [], from: at }; out.push(row); } row.segs.push({ x: at, t: w }); at += n; }
    }
    return { rows: out, chords, h: LH * out.length * (chords && words ? 2 : 1), step: chords && words ? 2 : 1 };
  }
  const layout = (lines, d) => { let y = d.top; return lines.map((l, i) => { const r = i ? rows(l, 644 - d.left) : { h: TITLE, title: true }, o = { ...r, line: l, y }; y += r.h; return o; }); };
  const same = (a, b) => a.trim() === b.trim();
  function page(d, body, fn, key) {
    const now = [...d.page.slice(0, d.head), ...body.replace(/\s+$/, '').split('\n')], was = layout(d.page, d), is = layout(now, d);
    // If the words were edited since, writing below the edit moves with its own line.
    let top = 0, end = 0; const n = Math.min(was.length, is.length);
    while (top < n && same(was[top].line, is[top].line)) top++;
    while (end < n - top && same(was.at(-1 - end).line, is.at(-1 - end).line)) end++;
    const low = end ? was[was.length - end].y : Infinity, drop = end ? is[is.length - end].y - low : 0;
    let text = '', open = false;
    const t = (x, y, s, cls) => `<text x="${(d.left + x).toFixed(1)}" y="${(y + 13).toFixed(1)}"${cls ? ` class="${cls}"` : ''}>${esc(s)}</text>`;
    is.forEach((r, i) => {
      if (r.title) { text += `<text x="${d.left}" y="${r.y + 18}" class="t">${esc(r.line)}</text>`; return; }
      if (!r.line.trim()) return;
      if (isLabel(r.line)) { text += `${open ? '</g>' : ''}<g data-l="${esc(r.line.trim().replace(/:$/, ''))}">`; open = true; }
      const own = i < d.head && /^\s*key\s*:/i.test(r.line);
      r.rows.forEach((row, k) => {
        let last = -9; const y = r.y + k * r.step * LH;
        for (const s of row.segs) if (s.c !== undefined) { const c = fn(s.c), x = Math.max(s.x - row.from, last + 3); text += t(x, y, c, 'c'); last = x + width(c); }
          else if (s.t.trim()) text += t(s.x - row.from, y + (r.step - 1) * LH, own ? 'Key: ' + key : s.t, isLabel(r.line) ? 'h' : '');
      });
    });
    if (open) text += '</g>';
    let ink = '', wide = 612, tall = (is.at(-1)?.y || 0) + 60, m = 0, first = d.top; const id = 'e' + Math.random().toString(36).slice(2, 8);
    const col = c => ({ '0000FF': 'var(--pen2)', FFFFFF: 'var(--bg)', '000000': 'var(--ink)' })[c.slice(0, 6)] || (c.startsWith('FF0000') ? 'var(--pen)' : /^[0-9A-F]{6}/i.test(c) ? '#' + c.slice(0, 6) : 'var(--pen)');
    const strokes = d.ink.filter(s => !s.off && /^[MLQ\d .\-]*$/.test(s.d)), draw = [];
    for (const s of strokes) {
      const v = (s.d.match(/-?[\d.]+/g) || []).map(Number); if (!v.length) continue;
      let lo = Infinity, hi = -Infinity; for (let i = 0; i < v.length; i += 2) { if (s.k !== 2) wide = Math.max(wide, v[i] + 6); lo = Math.min(lo, v[i + 1]); hi = Math.max(hi, v[i + 1]); }
      const dy = (lo + hi) / 2 >= low ? drop : 0; if (s.k !== 2) tall = Math.max(tall, hi + dy + 20), first = Math.min(first, lo + dy);
      draw.push({ k: s.k, p: `<path d="${s.d}" stroke-width="${+s.w || 2}"${dy ? ` transform="translate(0 ${dy})"` : ''}`, c: s.c });
    }
    // An eraser rubs out only what was drawn before it.
    for (let i = 0; i < draw.length; i++) {
      if (draw[i].k !== 2) { ink += draw[i].p + ` stroke="${col(draw[i].c)}"${draw[i].c.length === 8 ? ` opacity="${(parseInt(draw[i].c.slice(6), 16) / 255).toFixed(2)}"` : ''}/>`; continue; }
      let cut = ''; for (; draw[i]?.k === 2; i++) cut += draw[i].p + ' stroke="#000"/>'; i--;
      if (ink) { const q = id + m++; ink = `<mask id="${q}" maskUnits="userSpaceOnUse" x="-50" y="-50" width="900" height="${Math.ceil(tall) + 3000}"><rect x="-50" y="-50" width="900" height="${Math.ceil(tall) + 3000}" fill="#fff"/>${cut}</mask><g mask="url(#${q})">${ink}</g>`; }
    }
    first = Math.floor(first) - 6;
    return `<svg class="sheet" viewBox="0 ${first} ${Math.ceil(wide)} ${Math.ceil(tall) - first}" role="img" aria-label="Your page from OnSong with your handwriting"><g class="words">${text}</g><g class="pen">${ink}</g></svg>`;
  }
  return { page };
})();
