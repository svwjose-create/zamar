// Turns a chord chart PDF from ChartBuilder (MultiTracks), Worship Online or SongSelect into a Zamar song.
(root => {
  function finish(meta, out, count, bad, unsure) {
    const body = out.join('\n').trim(), sound = M.validKey(meta.key) || '', why = [];
    if (bad.length) why.push('Couldn’t make out ' + [...new Set(bad)].slice(0, 4).join(', '));
    if (unsure) why.push('Flats are new to Zamar’s PDF reader');
    // A sign that went missing shows up as chords that don't belong to the key.
    const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, home = k => (PC[k[0]] + (k[1] === '#' ? 1 : k[1] === 'b' ? 11 : 0) + (/m$/.test(k) ? 3 : 0)) % 12, guess = count > 3 && M.validKey(M.guessKey(body));
    if (sound && guess && home(sound) !== home(guess)) { const apart = (home(guess) - home(sound) + 12) % 12; if (apart !== 5 && apart !== 7) why.push(`Some chords don’t fit the key of ${sound}`); }
    return { ...meta, key: sound || M.guessKey(body) || 'C', body, chords: count, doubt: why.length ? why.join('. ') + '. Check the chords against the PDF.' : '' };
  }
  // pages: [{ w, items: [{ s, x, y, w, size, bold }], shapes: [{ x, y, w, h, n }] }], y counted up from the bottom.
  function read(pages) {
    if (pages.some(p => p.items.some(i => /worshiponline\.com/i.test(i.s)))) return online(pages);
    if (pages.some(p => p.items.some(i => /^CCLI\s+(Song|License)/i.test(i.s)))) return select(pages);
    const all = pages.flatMap(p => p.items.map(i => ({ ...i, s: i.s.replace(/\u00a0/g, ' ') }))), tally = {};
    if (!all.some(i => /^Page:/.test(i.s))) return null;
    for (const i of all) if (!i.bold && i.s.trim()) { const k = i.size.toFixed(1); tally[k] = (tally[k] || 0) + i.s.length; }
    const base = +(Object.entries(tally).sort((a, b) => b[1] - a[1])[0] || [0])[0]; if (!base) return null;
    const near = (a, r) => Math.abs(a / base - r) < .045, join = l => { let out = '', end = null; for (const i of [...l].sort((a, b) => a.x - b.x)) { if (!i.s.trim()) continue; if (end !== null && i.x - end > base * .13) out += ' '; out += i.s; end = i.x + i.w; } return out.replace(/\s+/g, ' ').trim(); };
    const rows = (l, tol) => { const out = []; for (const i of [...l].sort((a, b) => b.y - a.y)) { const r = out.find(q => Math.abs(q.y - i.y) < tol); if (r) r.l.push(i); else out.push({ y: i.y, l: [i] }); } return out; };
    const one = pages[0], top = rows(one.items.filter(i => i.s.trim() && i.size > base * 1.25), 3).slice(0, 3), title = top.map(r => join(r.l)).join(' '), text = rows(one.items.filter(i => i.s.trim()), 3).map(r => join(r.l));
    const get = re => { for (const t of text) { const m = re.exec(t); if (m) return m[1].trim(); } return ''; }, byline = one.items.filter(i => !i.bold && i.s.trim() && top.length && i.y < top.at(-1).y && i.y > top.at(-1).y - 22 && i.x < one.w * .6);
    const meta = { title, artist: join(byline), key: get(/Key:\s*([A-G][#b♯♭]?m?)/).replace('♯', '#').replace('♭', 'b'), tempo: +get(/Tempo:\s*([\d.]+)/) || 0, time: get(/Time:\s*(\d+\/\d+)/) };
    const foot = all.find(i => /^(©|℗)/.test(i.s.trim())); if (foot) { const p = pages.find(p => p.items.some(i => i.y === foot.y && i.x === foot.x && i.s === foot.s)); meta.copyright = join(p.items.filter(i => Math.abs(i.y - foot.y) < 2 && i.x >= foot.x - 1)).replace(/\s*\/\/.*/, ''); }
    const heads = p => p.items.filter(i => i.bold && near(i.size, 1.09) && i.s.trim() && /^[^a-z]+$/.test(i.s)), two = pages.some(p => heads(p).some(i => i.x > p.w / 2));
    const out = []; let bad = [], count = 0, unsure = 0;
    for (const [n, p] of pages.entries()) {
      const mark = p.items.find(i => /^Page:/.test(i.s)), lid = n ? (mark ? mark.y - 12 : 1e9) : Math.min(...p.items.filter(i => /^(Key|Time|Tempo):/.test(i.s)).map(i => i.y)) - 12;
      const floor = Math.max(0, ...p.items.filter(i => /MultiTracks\.com|^Writers?:|^©/.test(i.s)).map(i => i.y + 12)), body = p.items.filter(i => i.s.trim() && i.y < lid && i.y > floor);
      const signs = p.shapes.filter(q => q.h / base > .28 && q.h / base < .62 && q.w / base > .12 && q.w / base < .4 && q.y < lid && q.y > floor);
      for (const c of two ? [0, 1] : [0]) {
        const here = q => !two || (q.x + 1 < p.w / 2 ? 0 : 1) === c, items = body.filter(here), sg = signs.filter(here);
        const lyric = rows(items.filter(i => !i.bold && near(i.size, 1)), 2), cue = rows(items.filter(i => !i.bold && near(i.size, .92)), 2), chord = rows(items.filter(i => i.bold && near(i.size, 1)), 2);
        const small = items.filter(i => i.bold && near(i.size, .75)), title = rows(items.filter(i => i.bold && near(i.size, 1.09)), 2), lines = [];
        for (const r of title) lines.push({ y: r.y, t: '\n' + join(r.l).toLowerCase().replace(/(^|[\s-])\p{L}/gu, x => x.toUpperCase()) + ':' });
        for (const r of cue) lines.push({ y: r.y, t: `{c: ${join(r.l)}}` });
        for (const r of chord) {
          // letters, raised endings and drawn sharps, put back in reading order
          const bits = [...r.l, ...small.filter(i => i.y > r.y + .5 && i.y < r.y + base * .4), ...sg.filter(q => q.y > r.y - base * .2 && q.y < r.y + base * .7).map(q => ({ x: q.x, w: q.w, s: q.n >= 40 ? '#' : (unsure++, 'b') }))].sort((a, b) => a.x - b.x);
          r.got = []; let end = -99; for (const b of bits) { if (b.x - end > base * .32) r.got.push({ x: b.x, s: '' }); r.got.at(-1).s += b.s.trim(); end = Math.max(end, b.x + b.w); }
          for (const g of r.got) { g.s = g.s.replace(/♯/g, '#').replace(/♭/g, 'b'); count++; if (!M.isChord(g.s) && !/^N\.?C\.?$/i.test(g.s)) bad.push(g.s); }
          const under = lyric.filter(l => r.y - l.y > base * .4 && r.y - l.y < base * 1.15)[0]; if (under) under.got = [...under.got || [], ...r.got]; else lines.push({ y: r.y, t: r.got.map(g => `[${g.s}]`).join(' ') });
        }
        for (const l of lyric) {
          const cs = (l.got || []).sort((a, b) => a.x - b.x), its = l.l.sort((a, b) => a.x - b.x); let t = '', end = null;
          const put = to => { while (cs.length && cs[0].x < to) t += `[${cs.shift().s}]`; };
          for (const i of its) {
            if (end !== null && i.x - end > base * .13) t += ' '; put(i.x + 1.2); const w = i.w / Math.max(1, i.s.length);
            for (const [k, ch] of [...i.s].entries()) { if (k) put(i.x + k * w + w / 2); t += ch; } end = i.x + i.w;
          }
          if (cs.length) t += ' '; put(1e9); lines.push({ y: l.y, t: t.replace(/ {2,}/g, ' ').trim() });
        }
        out.push(...lines.sort((a, b) => b.y - a.y).map(l => l.t));
      }
    }
    return finish(meta, out, count, bad, unsure);
  }
  // Worship Online: typewriter letters, chords in bold on the line above their words.
  function online(pages) {
    const got = pages.map(p => ({ w: p.w, l: p.items.filter(i => i.s.trim()) })), mono = got.flatMap(p => p.l).filter(i => i.mono); if (!mono.length) return null;
    const size = mono.map(i => i.size).sort((a, b) => a - b)[mono.length >> 1], rows = l => { const out = []; for (const i of [...l].sort((a, b) => b.y - a.y || a.x - b.x)) { const r = out.find(q => Math.abs(q.y - i.y) < 2); if (r) r.l.push(i); else out.push({ y: i.y, l: [i] }); } for (const r of out) r.l.sort((a, b) => a.x - b.x); return out; };
    // Letters are spaced out, so only a wide gap is a space.
    const tokens = (l, gap) => { const out = []; let end = -99; for (const i of l) { if (i.x - end > gap) out.push({ x: i.x, s: '' }); out.at(-1).s += i.s.trim(); end = i.x + i.w; } return out; }, say = (l, gap = 1) => tokens(l, gap).map(t => t.s).join(' ');
    const name = t => t.toLowerCase().replace(/(^|[\s(-])\p{L}/gu, x => x.toUpperCase());
    const heads = p => rows(p.l.filter(i => i.bold && !i.mono && Math.abs(i.size - size) < size * .06)).flatMap(r => tokens(r.l, 40).map(t => ({ ...t, y: r.y }))).filter(h => /^[^a-z]+$/.test(h.s) && p.l.some(i => i.mono && i.y < h.y && h.y - i.y < size * 2 && Math.abs(i.x - h.x) < size * 9)), right = Math.min(...got.flatMap(p => heads(p).filter(h => h.x > p.w / 2).map(h => h.x))) - 3;
    const one = got[0], start = Math.max(0, ...heads(one).map(h => h.y)) + size, top = one.l.filter(i => i.y > start), big = Math.max(0, ...top.map(i => i.size)), line = rows(top).map(r => say(r.l)), info = line.find(t => /KEY\s/.test(t) && /BPM|TIME/.test(t)) || '';
    const title = rows(top.filter(i => i.size > big - 1)).map(r => say(r.l)).join(' '), meta = { title: /[a-z]/.test(title) ? title : name(title), artist: info.replace(/\s*KEY\s.*/, '').split('|')[0].trim(), key: /KEY\s+([A-G][#b♯♭]?m?)(?=\s|$)/.exec(info)?.[1].replace('♯', '#').replace('♭', 'b') || '', tempo: +/BPM\s+([\d.]+)/.exec(info)?.[1] || 0, time: /SIG\s+(\d+\/\d+)/.exec(info)?.[1] || '' };
    const out = [], bad = []; let count = 0;
    got.forEach((p, n) => {
      const foot = Math.max(0, ...p.l.filter(i => /worshiponline\.com/i.test(i.s)).map(i => i.y + size)), body = p.l.filter(i => i.y > foot && (n || i.y < start));
      for (const c of [0, 1]) {
        const here = body.filter(i => (i.x >= right) === !!c), lines = []; let held = null;
        const drop = () => { if (held) lines.push(held.got.map(g => `[${g.s}]`).join(' ')); held = null; };
        for (const r of rows(here)) {
          const m = r.l.filter(i => i.mono);
          if (!m.length) { drop(); const t = say(r.l); lines.push(/^[^a-z]+$/.test(t) && r.l[0].bold ? '\n' + name(t).replace(/ (\d+)x$/i, ' ($1x)') + ':' : `{c: ${t}}`); continue; }
          if (m.every(i => i.bold)) {
            drop(); const g = tokens(m, size * .45).map(t => ({ ...t, s: t.s.replace(/♯/g, '#').replace(/♭/g, 'b') }));
            if (!g.some(t => M.isChord(t.s))) { lines.push(`{c: ${say(m, size * .45)}}`); continue; }
            for (const t of g) { count++; if (!M.isChord(t.s) && !/^N\.?C\.?$/i.test(t.s)) bad.push(t.s); } held = { y: r.y, got: g }; continue;
          }
          if (held && held.y - r.y > size * 2) drop();
          const cs = held ? held.got : []; held = null; let t = '', end = null; const put = to => { while (cs.length && cs[0].x < to) t += `[${cs.shift().s}]`; };
          for (const i of m) { if (end !== null && i.x - end > size * .45) { t += ' '; } const w = i.w / i.s.length; [...i.s].forEach((ch, k) => { put(i.x + k * w + w / 2); t += ch; }); end = i.x + i.w; }
          if (cs.length) t += ' '; for (const [k, x] of cs.entries()) t += (k ? ' ' : '') + `[${x.s}]`; lines.push(t);
        }
        drop(); out.push(...lines);
      }
    });
    return finish(meta, out, count, bad, 0);
  }
  // SongSelect: bold chords, with small raised endings, starting right above their syllable.
  function select(pages) {
    const got = pages.map(p => ({ w: p.w, l: p.items.filter(i => i.s.trim()) })), tally = {}; for (const p of got) for (const i of p.l) if (!i.bold) { const k = i.size.toFixed(1); tally[k] = (tally[k] || 0) + i.s.length; }
    const sizes = Object.keys(tally).map(Number), rows = l => { const out = []; for (const i of [...l].sort((a, b) => b.y - a.y || a.x - b.x)) { const r = out.find(q => Math.abs(q.y - i.y) < 2); if (r) r.l.push(i); else out.push({ y: i.y, l: [i] }); } for (const r of out) r.l.sort((a, b) => a.x - b.x); return out; };
    const say = l => { let t = '', end = null; for (const i of l) { if (end !== null && i.x - end > 1) t += ' '; t += i.s; end = i.x + i.w; } return t.replace(/\s+/g, ' ').trim(); }, name = t => t.toLowerCase().replace(/(^|[\s(/-])\p{L}/gu, x => x.toUpperCase());
    const info = rows(got[0].l).map(r => ({ y: r.y, t: say(r.l) })).find(r => /^Key\s*-/.test(r.t)); if (!info || !sizes.length) return null;
    const below = got.flatMap((p, n) => p.l.filter(i => n || i.y < info.y - 2)), size = Math.max(...below.filter(i => !i.bold).map(i => i.size)), near = (i, k) => Math.abs(i.size / size - k) < .07;
    const top = got[0].l.filter(i => i.y > info.y + 2), big = Math.max(...top.map(i => i.size)), by = rows(top.filter(i => i.size < big - 1 && i.x < got[0].w * .7)).map(r => say(r.l))[0] || '';
    const meta = { title: rows(top.filter(i => i.size > big - 1)).map(r => say(r.l)).join(' '), artist: by.replace(/\b([B-HJ-Z]) (?=\p{Ll}{2})/gu, '$1').replace(/\s*\|\s*/g, ', '), key: /^Key\s*-\s*([A-G][#b♯♭]?m?)/.exec(info.t)?.[1].replace('♯', '#').replace('♭', 'b') || '', tempo: +/Tempo\s*-\s*([\d.]+)/.exec(info.t)?.[1] || 0, time: /Time\s*-\s*(\d+\/\d+)/.exec(info.t)?.[1] || '' };
    const feet = got.flatMap(p => rows(p.l.filter(i => i.size < size * .7)).map(r => say(r.l))), c0 = feet.findIndex(t => /^©/.test(t)), c1 = feet.findIndex((t, n) => n > c0 && /^(For use|CCLI)/.test(t)); if (c0 >= 0) meta.copyright = feet.slice(c0, c1 > c0 ? c1 : c0 + 1).join(' ').replace(/\b([B-HJ-Z]) (?=\p{Ll}{2})/gu, '$1').replace(/w (?=(ay|ood)\b)/g, 'w');
    const isHead = r => r.l.every(i => i.bold) && /[A-Z]{3}/.test(say(r.l)) && !/[a-z|]/.test(say(r.l)), full = (p, n) => p.l.filter(i => (near(i, 1) || near(i, .8)) && (n || i.y < info.y - 2));
    const right = Math.min(...got.flatMap((p, n) => full(p, n).filter(i => near(i, 1) && i.bold && i.x > p.w / 2 && isHead({ l: [i] })).map(i => i.x))) - 3, out = [], bad = []; let count = 0;
    got.forEach((p, n) => { for (const c of [0, 1]) {
      const here = full(p, n).filter(i => (i.x >= right) === !!c), small = here.filter(i => near(i, .8)), lines = rows(here.filter(i => near(i, 1))); let held = null;
      const show = t => !t.bold ? `[${t.s}]` : /^[|:]+$/.test(t.s) ? t.s : `[${t.s}]`, drop = () => { if (held) out.push(held.got.map(show).join(' ')); held = null; };
      for (const r of lines) {
        if (isHead(r)) { drop(); out.push('\n' + name(say(r.l)) + ':'); continue; }
        if (r.l.some(i => i.bold)) {
          drop(); const bits = [...r.l, ...small.filter(i => i.y > r.y + 1 && i.y < r.y + size * .5)].sort((a, b) => a.x - b.x), list = []; let end = -99, was = null;
          for (const b of bits) { const t = b.s.trim(), bar = /^[|:]+$/.test(t); if (!was || b.x - end > size * .2 || bar || was.bar || was.bold !== b.bold) list.push(was = { x: b.x, s: '', bold: b.bold, bar }); was.s += t; end = b.x + b.w; }
          for (const t of list) { t.s = t.s.replace(/♯/g, '#').replace(/♭/g, 'b'); const bare = /^\((.+)\)$/.exec(t.s)?.[1]; if (bare && M.isChord(bare)) t.s = bare; if (t.bold && !t.bar && !/^\(?N\.?C\.?\)?$/i.test(t.s)) { if (M.isChord(t.s)) count++; else bad.push(t.s); } }
          held = { y: r.y, got: list, bars: list.some(t => t.bar) }; if (held.bars) drop(); continue;
        }
        if (held && held.y - r.y > size * 1.3) drop();
        const cs = held ? held.got : []; held = null; let t = '', end = null;
        for (const i of r.l) {
          if (end !== null && i.x - end > size * .1) t += ' ';
          while (cs.length && cs[0].x < i.x + 1.5) { const q = cs.shift(); t += show(q) + (Math.min(i.x, cs.length ? cs[0].x : i.x) - q.x > size * .5 ? ' ' : ''); }
          const w = i.w / i.s.length; [...i.s].forEach((ch, k) => { while (k && cs.length && cs[0].x < i.x + k * w + w / 2) t += show(cs.shift()); t += ch; }); end = i.x + i.w;
        }
        if (cs.length) t += ' ' + cs.map(show).join(' ');
        // Syllables are split with a dash where a chord falls or a note is held: "righteous - ness"
        out.push(t.replace(/(\p{L}) +((?:\[[^\]]*\] ?)*) ?- *((?:\[[^\]]*\] ?)*)(?=\p{Ll})/gu, (m, a, b, c) => a + (b + c).replace(/\] (?!\[)/g, ']')).replace(/ {2,}/g, ' ').trim());
      }
      drop();
    } });
    return count ? finish(meta, out, count, bad, 0) : null;
  }
  // Everything needed from the PDF, using pdf.js.
  async function pages(pdfjs, doc) {
    const N = pdfjs.OPS, out = [], mul = (m, t) => [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];
    for (let n = 1; n <= Math.min(doc.numPages, 20); n++) {
      const p = await doc.getPage(n), ops = await p.getOperatorList(), text = await p.getTextContent({ disableNormalization: true }), shapes = new Map(), face = f => { try { return p.commonObjs.get(f).name || ''; } catch { return ''; } };
      let m = [1, 0, 0, 1, 0, 0]; const st = [];
      ops.fnArray.forEach((f, i) => {
        const a = ops.argsArray[i];
        if (f === N.save) st.push(m); else if (f === N.restore) m = st.pop() || m; else if (f === N.transform) m = mul(m, a);
        else if (f === N.constructPath && [N.fill, N.eoFill].includes(ops.fnArray[i + 1])) { const [x0, y0, x1, y1] = a[2], X = [m[0] * x0 + m[4], m[0] * x1 + m[4]], Y = [m[3] * y0 + m[5], m[3] * y1 + m[5]], q = { x: Math.min(...X), y: Math.min(...Y), w: Math.abs(X[1] - X[0]), h: Math.abs(Y[1] - Y[0]), n: a[0].length }; shapes.set([q.x.toFixed(), q.y.toFixed()] + '', q); }
      });
      out.push({ w: p.view[2] - p.view[0], items: text.items.filter(i => i.str).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, size: Math.abs(i.transform[3]), bold: /bold|black|heavy/i.test(face(i.fontName)), mono: /mono|code|courier/i.test(face(i.fontName)) })), shapes: [...shapes.values()] });
    }
    return out;
  }
  // Opens a PDF file. Gives null when it isn't a chart Zamar knows. The PDF reader is big, so it starts only when needed.
  let lib = null;
  async function open(data) {
    lib ||= import(new URL('pdf.js', document.baseURI)).then(m => { m.GlobalWorkerOptions.workerSrc = String(new URL('pdf.worker.js', document.baseURI)); return m; }).catch(e => { lib = null; throw e; });
    const pdfjs = await lib, job = pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
    try { return read(await pages(pdfjs, await job.promise)); } finally { job.destroy().catch(() => { }); }
  }
  const M = root.Music; root.Chart = { read, pages, open, knows: 3 }; // goes up when another kind of chart is learned, so that older tries are repeated
})(typeof window === 'undefined' ? globalThis : window);
