// Handwriting from OnSong. It was drawn over OnSong's own page (a Letter sheet, 612 points wide), so the page is
// rebuilt here line for line and the pen strokes go back on top. Chords still follow the key and capo.
// It is dressed like every other song (font, labels, shaded chorus), but each word starts exactly where it always did.
const Ink = (() => {
  const LH = 16, TITLE = 23, TEXT = 13.5, font = 'Helvetica,Arial,"Liberation Sans",sans-serif';
  let ctx;
  const width = (t, bold) => { ctx ||= document.createElement('canvas').getContext('2d'); ctx.font = (bold ? 'bold 20px ' : '14px ') + font; return ctx.measureText(t).width; };
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const isMeta = l => /^\s*(key|tempo|time)\s*:/i.test(l), isLabel = l => /:\s*$/.test(l) && !l.includes('[');
  const labelOf = l => { if (isLabel(l)) return l.trim().replace(/:$/, ''); if (l.length > 60) return ''; const p = Music.parse(l); return p.length === 1 && !p[0].lines.length ? p[0].label : ''; };
  // Lines above the song (title, artist, key) are already in the bar on top. They stay on the page only where there is writing on them.
  function heads(d) {
    const pts = d.ink.map((s, i) => shown(d.ink, i)).filter(Boolean).flatMap(s => steps(s).runs.flat());
    return layout(d.page, d).slice(0, d.head).flatMap((r, i) => { const w = width(r.line.trimEnd(), r.title); return r.line.trim() && pts.some(([x, y]) => x > d.left - 3 && x < d.left + w + 3 && y > r.y + 1 && y < r.y + r.h) ? [i] : []; });
  }
  // One row per printed line; a line with chords over words takes two, and OnSong wraps only what runs off the page.
  function rows(line, limit, own) {
    const parts = isMeta(line) ? [line] : line.split(/(\[[^\]]*\])/), segs = []; let x = 0, chords = false, words = false;
    for (const p of parts) if (/^\[.*\]$/.test(p)) { chords = true; segs.push({ x, c: p.slice(1, -1) }); } else if (p) { if (p.trim()) words = true; segs.push({ x, t: p }); x += width(p); }
    const out = []; let row = { segs: [], from: 0 }; out.push(row);
    const wordy = i => { const n = segs[i + 1]; return Math.max(width(segs[i].c) + 8, n?.t ? width(n.t.match(/^\S*/)[0]) : 0); }; // a chord and the word under it stay together
    if (own && segs.some((s, i) => s.c !== undefined && s.x + wordy(i) > limit)) segs.forEach((s, i) => {
      const fresh = from => { row = { segs: [], from }; out.push(row); };
      if (s.c !== undefined) { if (s.x + wordy(i) - row.from > limit) fresh(s.x); row.segs.push(s); return; }
      let at = s.x; for (const w of s.t.match(/\s+|\S+/g)) { const n = width(w); if (w.trim() && at > row.from && at + n - row.from > limit) fresh(at); row.segs.push({ x: at, t: w }); at += n; }
    });
    else if (width(line.replace(/\[[^\]]*\]/g, '').trimEnd()) <= limit) row.segs = segs;
    else for (const s of segs) {
      if (s.c !== undefined) { row.segs.push(s); continue; }
      let at = s.x; for (const w of s.t.match(/\s+|\S+/g)) { const n = width(w); if (w.trim() && at + n - row.from > limit) { row = { segs: [], from: at }; out.push(row); } row.segs.push({ x: at, t: w }); at += n; }
    }
    return { rows: out, chords, h: LH * out.length * (chords && words ? 2 : 1), step: chords && words ? 2 : 1 };
  }
  const layout = (lines, d) => { let y = d.top; return lines.map((l, i) => { const r = i ? rows(l, (d.own ? 594 : 644) - d.left, d.own) : { h: TITLE, title: true }, o = { ...r, line: l, y }; y += r.h; return o; }); };
  const same = (a, b) => a.trim() === b.trim();
  // Where writing below an edit now belongs: `low` is the old height it starts at, `drop` how far it moved.
  function moved(d, body) {
    const now = [...d.page.slice(0, d.head), ...body.replace(/\s+$/, '').split('\n')], was = layout(d.page, d), is = layout(now, d);
    // If the words were edited since, writing below the edit moves with its own line.
    let top = 0, end = 0; const n = Math.min(was.length, is.length);
    while (top < n && same(was[top].line, is[top].line)) top++;
    while (end < n - top && same(was.at(-1 - end).line, is.at(-1 - end).line)) end++;
    const low = end ? was[was.length - end].y : Infinity, drop = end ? is[is.length - end].y - low : 0;
    return { now, is, low, drop };
  }
  function page(d, body, fn, key, writing) {
    const { is, low, drop } = moved(d, body), show = d.show || heads(d);
    let text = '', shade = '', open = false, cho = null, right = d.left, low0 = Infinity;
    const t = (x, y, s, cls) => { right = Math.max(right, d.left + x + width(s) * 1.06); return `<text x="${(d.left + x).toFixed(1)}" y="${(y + 13).toFixed(1)}"${cls ? ` class="${cls}"` : ''}>${esc(s)}</text>`; };
    const endCho = () => { if (cho) shade += `<rect class="cho" x="${d.left - 9}" y="${cho[0] - 5}" width="600" height="${cho[1] - cho[0] + 12}" rx="7"/>`; cho = null; };
    is.forEach((r, i) => {
      if (!r.line.trim() || i < d.head && !show.includes(i)) return;
      low0 = Math.min(low0, r.y); if (i >= d.head) shade += `<rect data-n="${i - d.head}" x="${d.left}" y="${r.y}" width="1" height="${r.h}" fill="none"/>`;
      if (r.title) { right = Math.max(right, d.left + width(r.line, true) * 1.06); text += `<text x="${d.left}" y="${r.y + 18}" class="t">${esc(r.line)}</text>`; return; }
      const label = i < d.head ? '' : labelOf(r.line);
      if (label) {
        endCho(); if (/^chorus|^refrain|^coro\b|^(final|last) chorus/i.test(label)) cho = [r.y, 0];
        text += `${open ? '</g>' : ''}<g data-l="${esc(label)}">` + t(0, r.y, label, 'h'); open = true;
      }
      if (cho) cho[1] = r.y + r.h; if (label) return;
      const own = i < d.head && /^\s*key\s*:/i.test(r.line), tab = d.own && /\|.*-{3}|-{3}.*\|/.test(r.line);
      r.rows.forEach((row, k) => {
        let last = -9, word = null; const y = r.y + k * r.step * LH, words = [];
        for (const s of row.segs) if (s.c !== undefined) { const c = fn(s.c), x = Math.max(s.x - row.from, last + 3); text += t(x, y, c, Music.isChord(s.c) ? 'c' : 'c said'); last = x + width(c) * 1.08; }
          else if (own || tab) { if (s.t.trim()) text += t(s.x - row.from, y + (r.step - 1) * LH, own ? 'Key: ' + key : s.t, tab ? 'tab' : ''); }
          else { let at = s.x - row.from; for (const w of s.t.match(/\s+|\S+/g) || []) { if (!w.trim()) word = null; else if (word) word.t += w; else words.push(word = { x: at, t: w }); at += width(w); } } // a word split by a chord is put back together
        for (const w of words) text += t(w.x, y + (r.step - 1) * LH, w.t);
      });
    });
    endCho(); if (open) text += '</g>';
    let ink = '', wide = writing ? 612 : right, near = d.left, tall = (is.at(-1)?.y || 0) + 60, m = 0, first = Math.min(low0, d.top + 900); const id = 'e' + Math.random().toString(36).slice(2, 8);
    const col = c => ({ '0000FF': 'var(--pen2)', FFFFFF: 'var(--bg)', '000000': 'var(--ink)' })[c.slice(0, 6)] || (c.startsWith('FF0000') ? 'var(--pen)' : /^[0-9A-F]{6}/i.test(c) ? '#' + c.slice(0, 6) : 'var(--pen)');
    const draw = [];
    for (const [i, s] of d.ink.entries()) {
      if (s.off || !/^[MLQ\d .\-]*$/.test(s.d)) continue;
      const v = (s.d.match(/-?[\d.]+/g) || []).map(Number); if (!v.length) continue;
      let lo = Infinity, hi = -Infinity; for (let i = 0; i < v.length; i += 2) { if (s.k !== 2) wide = Math.max(wide, v[i] + 6), near = Math.min(near, v[i] - 6); lo = Math.min(lo, v[i + 1]); hi = Math.max(hi, v[i + 1]); }
      const dy = (lo + hi) / 2 >= low ? drop : 0; if (s.k !== 2) tall = Math.max(tall, hi + dy + 20), first = Math.min(first, lo + dy);
      draw.push({ k: s.k, p: `<path${s.k === 2 ? '' : ` data-i="${i}"`} d="${s.d}" stroke-width="${+s.w || 2}"${dy ? ` transform="translate(0 ${dy})"` : ''}`, c: s.c });
    }
    // An eraser rubs out only what was drawn before it.
    for (let i = 0; i < draw.length; i++) {
      if (draw[i].k !== 2) { ink += draw[i].p + ` stroke="${col(draw[i].c)}"${draw[i].c.length === 8 ? ` opacity="${(parseInt(draw[i].c.slice(6), 16) / 255).toFixed(2)}"` : ''}/>`; continue; }
      let cut = ''; for (; draw[i]?.k === 2; i++) cut += draw[i].p + ' stroke="#000"/>'; i--;
      if (ink) { const q = id + m++; ink = `<mask id="${q}" maskUnits="userSpaceOnUse" x="-50" y="-50" width="900" height="${Math.ceil(tall) + 3000}"><rect x="-50" y="-50" width="900" height="${Math.ceil(tall) + 3000}" fill="#fff"/>${cut}</mask><g mask="url(#${q})">${ink}</g>`; }
    }
    first = Math.floor(first) - 6; if (writing) { first = Math.min(first, 0); tall += 160; } // room to write above and below
    near = writing ? 0 : Math.floor(near);
    return `<svg class="sheet" viewBox="${near} ${first} ${Math.ceil(wide) - near} ${Math.ceil(tall) - first}" role="img" aria-label="This song with your handwriting">${shade}<g class="words">${text}</g><g class="pen">${ink}</g></svg>`;
  }
  // ---- writing
  const n1 = v => String(+v.toFixed(1)), at = ([x, y]) => n1(x) + ' ' + n1(y);
  // Bakes in any shift from edited words, so new writing and old writing share one page.
  function settle(d, body) {
    const { now, low, drop } = moved(d, body); if (now.length === d.page.length && now.every((l, i) => l === d.page[i])) return d;
    const ink = !drop ? d.ink : d.ink.map(s => {
      const v = (s.d.match(/-?[\d.]+/g) || []).map(Number); let lo = Infinity, hi = -Infinity; for (let i = 1; i < v.length; i += 2) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
      if (!((lo + hi) / 2 >= low)) return s; let n = 0; return { ...s, d: s.d.replace(/-?[\d.]+/g, x => n++ % 2 ? n1(+x + drop) : x) };
    });
    return { ...d, page: now, ink };
  }
  function curve(p) {
    if (p.length < 3) return `M${at(p[0])}L${at(p.at(-1))}`;
    let d = 'M' + at(p[0]); for (let i = 1; i < p.length - 1; i++) d += `Q${at(p[i])} ${at(i === p.length - 2 ? p[i + 1] : [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2])}`; return d;
  }
  const parsed = new WeakMap(); // stroke -> its lines as short steps, and the box around them
  function steps(s) {
    let r = parsed.get(s); if (r) return r;
    const runs = []; let cur, run, box = [Infinity, Infinity, -Infinity, -Infinity];
    const add = p => { run.push(p); box = [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])]; };
    for (const [, op, nums] of s.d.matchAll(/([MLQ])([^MLQ]*)/g)) {
      const v = nums.trim().split(/\s+/).map(Number);
      if (op === 'M') { run = []; runs.push(run); cur = [v[0], v[1]]; add(cur); continue; }
      if (!run) continue; const to = op === 'L' ? [v[0], v[1]] : [v[2], v[3]], c = op === 'L' ? null : [v[0], v[1]], from = cur;
      const k = Math.max(1, Math.ceil((c ? Math.hypot(c[0] - from[0], c[1] - from[1]) + Math.hypot(to[0] - c[0], to[1] - c[1]) : Math.hypot(to[0] - from[0], to[1] - from[1])) / 1.5));
      for (let i = 1; i <= k; i++) { const t = i / k, u = 1 - t; add(c ? [u * u * from[0] + 2 * u * t * c[0] + t * t * to[0], u * u * from[1] + 2 * u * t * c[1] + t * t * to[1]] : [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]); }
      cur = to;
    }
    r = { runs, box }; parsed.set(s, r); return r;
  }
  // Rubs from point a to point b. Gives back the same stroke if untouched, a shorter one, or null when nothing is left.
  function rub(s, a, b, r) {
    r += (+s.w || 2) / 2; const { runs, box } = steps(s);
    if (Math.max(a[0], b[0]) + r < box[0] || Math.min(a[0], b[0]) - r > box[2] || Math.max(a[1], b[1]) + r < box[1] || Math.min(a[1], b[1]) - r > box[3]) return s;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy, hit = p => { const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= r; };
    let any = false; const left = [];
    for (const run of runs) { let part = [], cut = false; for (const p of run) if (hit(p)) { any = cut = true; if (part.length > 1) left.push(part); part = []; } else part.push(p); if (part.length > 1 || part.length && !cut) left.push(part); }
    if (!any) return s; if (!left.length) return null;
    return { ...s, d: left.map(p => 'M' + p.map(at).join('L') + (p.length === 1 ? 'L' + at(p[0]) : '')).join('') };
  }
  const box = s => steps(s).box;
  const shift = (s, dx, dy) => { let n = 0; return { ...s, d: s.d.replace(/-?[\d.]+/g, x => n1(+x + (n++ % 2 ? dy : dx))) }; };
  // What still shows of stroke i once OnSong's own eraser marks after it are applied; null when they cover all of it.
  function shown(ink, i) {
    let s = ink[i]; if (!s || s.off || s.k === 2 || !/^[MLQ\d .\-]*$/.test(s.d) || !steps(s).runs.length) return null;
    for (let j = i + 1; j < ink.length; j++) if (ink[j].k === 2 && !ink[j].off) for (const run of steps(ink[j]).runs) for (let k = 0; k < run.length; k++) if (!(s = rub(s, run[Math.max(0, k - 1)], run[k], ((+ink[j].w || 2) - (+s.w || 2)) / 2))) return null;
    return s;
  }
  const near = (s, p) => { let m = Infinity; for (const run of steps(s).runs) for (const q of run) m = Math.min(m, Math.hypot(q[0] - p[0], q[1] - p[1])); return m - (+s.w || 2) / 2; };
  // The writing around stroke i: strokes close enough to belong to the same words.
  function group(ink, i) {
    const got = new Set([i]), todo = [i], all = ink.map((s, k) => shown(ink, k) && box(shown(ink, k)));
    while (todo.length) { const a = all[todo.pop()]; all.forEach((b, k) => { if (b && !got.has(k) && b[0] - a[2] < 18 && a[0] - b[2] < 18 && b[1] - a[3] < 5 && a[1] - b[3] < 5) { got.add(k); todo.push(k); } }); }
    return [...got];
  }
  function circled(ink, loop) {
    const inside = ([x, y]) => { let c = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const [a, b] = loop[i], [d, e] = loop[j]; if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
    return ink.map((s, i) => i).filter(i => { const s = shown(ink, i); if (!s) return false; const pts = steps(s).runs.flat(); return pts.filter(inside).length > pts.length / 2; });
  }
  // Sets the page to a text size, as large as the screen's width allows, and runs the chorus shading to the edge.
  function size(svg, px, room) {
    svg.dataset.box ||= svg.getAttribute('viewBox'); const [x, y, w, h] = svg.dataset.box.split(' ').map(Number), units = Math.max(w, room * TEXT / px);
    svg.setAttribute('viewBox', `${x} ${y} ${+units.toFixed(1)} ${h}`); svg.querySelectorAll('rect.cho').forEach(r => r.setAttribute('width', x + units + 9 - r.getAttribute('x')));
  }
  return { TEXT, page, size, heads, settle, curve, rub, box, shift, shown, near, group, circled };
})();
