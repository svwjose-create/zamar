// Music logic: chord parsing, transposition, capo, song text parsing. No DOM in this file.
(function (root) {
  const LET = 'CDEFGAB', PC = [0, 2, 4, 5, 7, 9, 11];
  const MAJ = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MIN = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
  const ALL_KEYS = [...MAJ, 'C#', 'Gb', ...MIN, 'D#m', 'Abm'];
  const FLAT = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm', 'Abm']);
  const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const OPEN = new Set(['C', 'G', 'D', 'A', 'E', 'Am', 'Em', 'Dm']);
  const mod = (n, m) => ((n % m) + m) % m;

  const CHORD = /^(\(?)([A-G])([#b♯♭]?)((?:maj|min|dim|aug|sus|add|omit|no|alt|[mM]|[#b♯♭]?\d+|[+\-°øΔ∆]|\((?:maj|min|sus|add|omit|no|[#b♯♭]?\d+|[,+\- ])+\)|\/[#b♯♭]?\d+)*)(?:\/([A-G])([#b♯♭]?))?([)*]*)$/;
  const isChord = s => CHORD.test(s.trim());
  const acc = a => a === '#' || a === '♯' ? 1 : a === 'b' || a === '♭' ? -1 : 0;
  const note = (l, a) => ({ l: LET.indexOf(l), pc: mod(PC[LET.indexOf(l)] + acc(a), 12) });
  const keyNote = k => note(k[0], k[1]);
  const isMinor = k => /m$/.test(k);
  const validKey = k => {
    const m = /^\s*([A-Ga-g])\s*([#b♯♭]?)\s*(m|min|minor|maj|major)?\s*$/.exec((k || '').replace(/[\[\]]/g, ''));
    if (!m) return '';
    const min = m[3] && /^m(in|inor)?$/.test(m[3]);
    const a = acc(m[2]), name = m[1].toUpperCase() + (a > 0 ? '#' : a < 0 ? 'b' : '') + (min ? 'm' : '');
    return ALL_KEYS.includes(name) ? name : (min ? MIN : MAJ)[keyNote(name).pc];
  };

  function moveNote(n, from, to) {
    const a = keyNote(from), b = keyNote(to);
    const l = mod(n.l + b.l - a.l, 7), want = mod(n.pc + b.pc - a.pc, 12);
    let d = mod(want - PC[l], 12); if (d > 6) d -= 12;
    const name = LET[l] + (d === 1 ? '#' : d === -1 ? 'b' : '');
    const odd = Math.abs(d) > 1
      || ((name === 'E#' || name === 'B#') && !['F#', 'C#', 'D#m'].includes(to))
      || ((name === 'Cb' || name === 'Fb') && !['Gb', 'Ebm', 'Abm'].includes(to));
    return odd ? (FLAT.has(to) ? FLATS : SHARPS)[want] : name;
  }
  function transpose(ch, from, to) {
    if (from === to) return ch;
    const m = CHORD.exec(ch.trim()); if (!m) return ch;
    return m[1] + moveNote(note(m[2], m[3]), from, to) + m[4] + (m[5] ? '/' + moveNote(note(m[5], m[6]), from, to) : '') + m[7];
  }
  const NUM = ['1', 'b2', '2', 'b3', '3', '4', '#4', '5', 'b6', '6', 'b7', '7'];
  // Nashville numbers. A minor key counts from its relative major, so its home chord is 6m.
  function numbers(ch, key) {
    const m = CHORD.exec(ch.trim()); if (!m) return ch;
    const tonic = keyNote(key).pc + (isMinor(key) ? 3 : 0);
    const n = (l, a) => NUM[mod(note(l, a).pc - tonic, 12)];
    const suf = /^\d/.test(m[4]) ? '(' + m[4] + ')' : m[4];
    return m[1] + n(m[2], m[3]) + suf + (m[5] ? '/' + n(m[5], m[6]) : '') + m[7];
  }
  const keysLike = k => { // the 12 keys of the same quality, keeping this key's own spelling
    const a = (isMinor(k) ? MIN : MAJ).slice(); a[keyNote(k).pc] = k; return a;
  };
  const shift = (k, semis) => semis % 12 === 0 ? k : (isMinor(k) ? MIN : MAJ)[mod(keyNote(k).pc + semis, 12)];
  const shapeKey = (sound, capo) => shift(sound, -capo);

  const NAMES = 'intro|verse|chorus|pre-?\\s?chorus|post-?\\s?chorus|bridge|tag|ending|outro|interlude|instrumental|refrain|vamp|turnaround|turn|coda|channel|hook|solo|break|breakdown|build|descant|misc|rap|spoken';
  const HEAD = new RegExp('^(?:' + NAMES + ')(?:\\s*\\d+[a-z]?)?(?:\\s*(?:\\(.*\\)|x\\s*\\d+|\\d+x))?\\s*:?$', 'i');
  const HEADMORE = new RegExp('^((?:' + NAMES + ')(?:\\s*\\d+[a-z]?)?)\\s*:\\s*(\\S.*)$', 'i');
  const FILL = /^(?:[|:\-–/%.()]+|x\d+|\d+x|N\.?C\.?)$/i;
  function isChordLine(s) {
    if (/[\[{]/.test(s)) return false;
    const t = s.trim().split(/\s+/).filter(Boolean);
    return t.some(isChord) && t.every(x => isChord(x) || FILL.test(x));
  }
  const isTab = s => /^\s*[A-Ga-g]?[#b]?\s*\|[-\dhpbx~\/\\|\s]*-{2,}/.test(s);
  function chordSegs(s) { // a line of bare chords
    const out = []; let last = 0, m; const re = /\S+/g;
    while ((m = re.exec(s))) if (isChord(m[0])) {
      if (m.index > last || !out.length) out.push({ c: '', t: s.slice(last, m.index) });
      out.push({ c: m[0], t: '' }); last = re.lastIndex;
    }
    if (last < s.length) out.push({ c: '', t: s.slice(last) });
    return out.filter(x => x.c || x.t);
  }
  function inlineSegs(s) {
    const out = []; let c = '', t = '';
    s.split(/(\[[^\]]*\])/).forEach(p => {
      if (/^\[[^\]]*\]$/.test(p)) {
        const x = p.slice(1, -1).trim();
        if (!x) return;
        if (c || t) out.push({ c, t }); c = x.replace(/^\*/, ''); t = '';
      } else t += p;
    });
    if (c || t) out.push({ c, t });
    return out;
  }
  function overLyrics(ch, ly) { // a chord line above a lyric line
    const at = []; let m; const re = /\S+/g;
    while ((m = re.exec(ch))) if (isChord(m[0])) at.push([m.index, m[0]]);
    const pad = ly.padEnd(at[at.length - 1][0]), out = [];
    if (at[0][0] > 0) out.push({ c: '', t: pad.slice(0, at[0][0]) });
    at.forEach(([i, c], n) => out.push({ c, t: pad.slice(i, n + 1 < at.length ? at[n + 1][0] : undefined) }));
    return out;
  }
  const ENV = { v: 'Verse', c: 'Chorus', b: 'Bridge', verse: 'Verse', chorus: 'Chorus', bridge: 'Bridge' };

  // Song text -> [{label, lines:[{type:'chords'|'lyric'|'text'|'note'|'tab', segs, text}]}]
  function parse(body) {
    const secs = []; let cur = null, tab = false, i = 0; // n: which typed line it came from
    const open = label => { cur = { label, lines: [], n: i }; secs.push(cur); };
    const add = x => { if (!cur) open(''); cur.lines.push({ ...x, n: i }); };
    const addSegs = segs => add({ type: segs.some(s => s.c) ? (segs.some(s => /[^\s|:\-–/%.()x\d]/.test(s.t)) ? 'lyric' : 'chords') : 'text', segs });
    const L = (body || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
    for (; i < L.length; i++) {
      const raw = L[i].trimEnd(), s = raw.trim(); let m;
      if (tab && !/^\{\s*(eot|end_of_tab)/i.test(s)) { add({ type: 'tab', text: raw }); continue; }
      if (!s) { if (cur && cur.lines.length) { if (cur.label && !cur.gap) cur.gap = true; add({ type: 'gap' }); } continue; }
      if (s[0] === '#') continue;
      if ((m = /^\{\s*([\w-]+)\s*:?\s*(.*?)\s*\}$/.exec(s))) {
        const d = m[1].toLowerCase(), v = m[2].replace(/^label\s*=\s*"(.*)"$/, '$1'); let e;
        if (/^(sot|start_of_tab)$/.test(d)) { tab = true; continue; }
        if (/^(eot|end_of_tab)$/.test(d)) { tab = false; continue; }
        if ((e = /^(?:so([vcb])|start_of_(\w+))$/.exec(d))) { open(v || ENV[e[1] || e[2]] || e[2][0].toUpperCase() + e[2].slice(1)); continue; }
        if (/^(eo[vcb]|end_of_\w+)$/.test(d)) { cur = null; continue; }
        if (/^(c|comment|ci|cb|comment_italic|comment_box|highlight)$/.test(d) && v) { if (HEAD.test(v)) open(v.replace(/:$/, '')); else add({ type: 'note', text: v }); }
        else if (d === 'chorus') open(v || 'Chorus');
        continue;
      }
      if ((m = /^\[([^\]]+)\]:?$/.exec(s)) && !isChord(m[1]) && !/^\*/.test(m[1])) { open(m[1].trim()); continue; }
      if (HEAD.test(s)) { open(s.replace(/:$/, '')); continue; }
      if ((m = HEADMORE.exec(s))) { open(m[1]); addSegs(isChordLine(m[2]) ? chordSegs(m[2]) : inlineSegs(m[2])); continue; }
      if (/^[^\[\]]{1,36}:$/.test(s)) { open(s.slice(0, -1)); continue; }
      if (isTab(raw)) { add({ type: 'tab', text: raw }); continue; }
      if (isChordLine(raw)) {
        const nx = (L[i + 1] || '').trimEnd();
        if (nx.trim() && !/[\[{]/.test(nx) && !isChordLine(nx) && !HEAD.test(nx.trim()) && !/^[^\[\]]{1,36}:$/.test(nx.trim()) && !isTab(nx)) { add({ type: 'lyric', segs: overLyrics(raw, nx) }); i++; }
        else add({ type: 'chords', segs: chordSegs(raw) });
        continue;
      }
      addSegs(inlineSegs(raw));
    }
    secs.forEach(x => { while (x.lines.length && x.lines[x.lines.length - 1].type === 'gap') x.lines.pop(); });
    return secs.filter(x => x.lines.length || x.label);
  }
  const chordsOf = body => parse(body).flatMap(s => s.lines.flatMap(l => (l.segs || []).map(x => x.c).filter(c => c && isChord(c))));

  function guessKey(body) {
    const all = chordsOf(body).map(c => CHORD.exec(c)); if (!all.length) return '';
    const f = all.map(m => ({ pc: note(m[2], m[3]).pc, min: /^(m(?!aj)|min|-)/.test(m[4]), flat: acc(m[3]) < 0 }));
    const fit = { '0M': 1.2, '2m': 1, '4m': 1, '5M': 1, '7M': 1, '9m': 1, '10M': .4, '2M': .3 };
    let best = 0, top = -1;
    for (let k = 0; k < 12; k++) {
      let s = f.reduce((a, c) => a + (fit[mod(c.pc - k, 12) + (c.min ? 'm' : 'M')] || 0), 0) / f.length;
      const home = c => mod(c.pc - k, 12) === (c.min ? 9 : 0);
      if (home(f[0])) s += .12; if (home(f[f.length - 1])) s += .2;
      if (s > top) { top = s; best = k; }
    }
    const vi = c => c.min && mod(c.pc - best, 12) === 9;
    if (vi(f[0]) && vi(f[f.length - 1])) return MIN[mod(best + 9, 12)];
    return best === 6 && f.some(c => c.flat) ? 'Gb' : MAJ[best];
  }

  // Pull title, artist, key and so on out of a ChordPro, OnSong or plain text file.
  const META = { t: 'title', title: 'title', st: 'artist', subtitle: 'artist', artist: 'artist', author: 'artist', composer: 'artist', key: 'key', capo: 'capo', tempo: 'tempo', bpm: 'tempo', time: 'time', ccli: 'ccli', number: 'ccli', copyright: 'copyright', footer: 'copyright', topic: 'tags', topics: 'tags', tags: 'tags', keywords: 'tags', flow: 'order', order: 'order', notes: 'notes' };
  function extract(text, filename) {
    const o = {}; const keep = []; const L = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    const put = (k, v) => { if (v && !o[k]) o[k] = v; };
    let started = false;
    L.forEach(l => {
      const s = l.trim();
      let m = /^\{\s*([\w-]+)\s*:\s*(.*?)\s*\}$/.exec(s), k = m && m[1].toLowerCase(), v = m && m[2];
      if (m && k === 'meta') { const x = /^(\S+)\s+(.*)$/.exec(v); if (x) { k = x[1].toLowerCase(); v = x[2]; } }
      if (m && META[k]) { put(META[k], v); return; }
      if (!started) {
        m = /^(title|artist|author|key|capo|tempo|bpm|time|time signature|ccli|copyright|topics?|tags|keywords|flow|order|notes)(?:\s*#)?\s*:\s*(.+)$/i.exec(s);
        if (m) { k = m[1].toLowerCase(); put(META[k === 'time signature' ? 'time' : k], m[2].trim()); return; }
        if (/[\[{]/.test(s) || HEAD.test(s) || HEADMORE.test(s) || isChordLine(s) || /^.{1,36}:$/.test(s)) started = true;
      }
      keep.push(l);
    });
    // OnSong style: the first plain lines are the title, then the artist.
    if (!o.title) {
      const first = keep.findIndex(l => l.trim());
      const plain = i => i >= 0 && i < keep.length && keep[i].trim() && keep[i].trim().length < 80 && !/[\[{]/.test(keep[i]) && !HEAD.test(keep[i].trim()) && !HEADMORE.test(keep[i].trim()) && !isChordLine(keep[i]) && !/:$/.test(keep[i].trim());
      const pastes = !filename;
      if (plain(first)) {
        const second = plain(first + 1), ends = i => i >= keep.length || !keep[i].trim() || !plain(i);
        const block = ends(first + 1) ? 1 : second && ends(first + 2) ? 2 : 0;
        if (block && (!pastes || keep.slice(first + block).some(l => l.trim()))) {
          o.title = keep[first].trim(); if (block === 2 && !o.artist) o.artist = keep[first + 1].trim();
          keep.splice(first, block);
        }
      }
    }
    if (!o.title && filename) o.title = filename.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
    const body = keep.join('\n').replace(/^\s*\n/, '').trimEnd();
    const capo = Math.min(11, parseInt(o.capo, 10) || 0), key = validKey(o.key), g = guessKey(body);
    // A file's key can name the shapes or the sounding key. The chords settle it.
    let typed = key || g || 'C', sound = typed;
    if (capo && g) {
      const same = (a, b) => mod(keyNote(a).pc + (isMinor(a) ? 3 : 0) - keyNote(b).pc - (isMinor(b) ? 3 : 0), 12) === 0;
      if (!key) sound = shift(typed, capo);
      else if (same(g, shapeKey(key, capo)) && !same(g, key)) typed = shapeKey(key, capo);
    }
    return { title: o.title || '', artist: o.artist || '', typed, key: sound, capo, tempo: parseInt(o.tempo, 10) || 0, time: (/\d+\/\d+/.exec(o.time || '') || [''])[0], tags: (o.tags || '').split(/[,;]/).map(x => x.trim()).filter(Boolean), order: o.order || '', ccli: o.ccli || '', copyright: o.copyright || '', notes: o.notes || '', body };
  }
  // Write a song out as ChordPro with chords converted by fn.
  function toText(song, fn, head) {
    const line = l => l.type === 'gap' ? '' : l.type === 'tab' ? l.text : l.type === 'note' ? '{comment: ' + l.text + '}' : l.segs.map(s => (s.c ? '[' + (isChord(s.c) ? fn(s.c) : s.c) + ']' : '') + s.t).join('').trimEnd();
    return head + '\n\n' + parse(song.body).map(s => (s.label ? s.label + ':\n' : '') + s.lines.map(line).join('\n')).join('\n\n') + '\n';
  }
  // Planning Center's Lyrics & Chords text -> this songbook's text.
  function fromPlanningCenter(chart) {
    let t = (chart || '').replace(/\r\n?/g, '\n');
    const parts = t.split(/^\s*IMPORTED FROM SONGSELECT\s*$/mi); // lyrics can be followed by a second copy with chords
    if (parts.length > 1) t = parts.filter(p => chordsOf(p).length).pop() || parts.find(p => p.trim()) || '';
    return t.replace(/<\/?(?:b|i|u|em|strong|span|font|br)\b[^>]*>/gi, '')
      .replace(/^[ \t]*(?:COLUMN_BREAK|PAGE_BREAK)[ \t]*$/gm, '')
      .replace(/^[ \t]*\{\{?([^{}:\n]+)\}?\}[ \t]*$/gm, '{comment: $1}').replace(/\{\{([^{}]+)\}\}/g, '($1)')
      .replace(/^[ \t]*Misc(?:[ \t]*\d+)?[ \t]*\n\s*\(([^)\n]+)\)[ \t]*$/gmi, '$1:')
      .split('\n').map(l => /\[[^\]]+\]/.test(l) && /[a-z]{2}/i.test(l.replace(/\[[^\]]*\]/g, '')) ? l.replace(/ {2,}/g, ' ').trim() : l.trimEnd()).join('\n')
      .replace(/^(\S.{0,30})\n\n(?=\S)/gm, (m, h) => HEAD.test(h.trim()) ? h + '\n' : m).replace(/\n{3,}/g, '\n\n').trim();
  }
  function planningCenterSong(song, res) {
    const s = song.attributes, keys = new Map((res.included || []).filter(x => x.type === 'Key').map(k => [String(k.id), k.attributes]));
    const all = (res.data || []).map(a => ({ a: a.attributes, body: fromPlanningCenter(a.attributes.chord_chart), keys: (a.relationships?.keys?.data || []).map(k => keys.get(String(k.id))).filter(Boolean) }));
    const pick = all.find(x => chordsOf(x.body).length) || all.find(x => x.body) || all[0] || { a: {}, body: '', keys: [] };
    const has = chordsOf(pick.body).length > 0, sound = validKey(pick.keys[0]?.starting_key), chart = validKey(pick.a.chord_chart_key);
    const typed = has ? chart || guessKey(pick.body) || 'C' : sound || chart || 'C';
    const more = pick.keys.slice(1).filter(k => k.starting_key).map(k => k.starting_key + (k.name ? ` (${k.name})` : ''));
    return { title: (s.title || 'Untitled').trim(), artist: s.author || '', typed, key: sound && isMinor(sound) === isMinor(typed) ? sound : typed, capo: 0,
      tempo: Math.round(+pick.a.bpm) || 0, time: pick.a.meter || '4/4', tags: [...new Set((s.themes || '').split(',').map(x => x.trim()).filter(Boolean)), ...(has ? [] : ['Needs chords'])],
      order: (pick.a.sequence || []).join(', '), ccli: s.ccli_number ? String(s.ccli_number) : '', copyright: (s.copyright || '').trim(),
      notes: [pick.a.notes, more.length && 'Other keys: ' + more.join(', ')].filter(Boolean).join(' · '), body: pick.body };
  }
  root.Music = { chordsOf, fromPlanningCenter, planningCenterSong, MAJ, MIN, ALL_KEYS, OPEN, isChord, isMinor, validKey, transpose, numbers, keysLike, shift, shapeKey, parse, guessKey, extract, toText, isChordLine };
})(typeof window === 'undefined' ? globalThis : window);
