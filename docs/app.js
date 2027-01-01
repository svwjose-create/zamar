{
const M = window.Music, $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('wsb.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('wsb.' + k, JSON.stringify(v)); } catch { } } };
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), n => 'abcdefghijklmnopqrstuvwxyz234567'[n % 32]).join('');
const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = { play: 'M8 5v14l11-7z', stop: 'M7 7h10v10H7z', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', back: 'M15 5l-7 7 7 7', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', x: 'M6 6l12 12M18 6L6 18', wide: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', more: 'M5 12h.01M12 12h.01M19 12h.01' };

const prefs = Object.assign({ size: 18, cols: 1, mode: 'shapes', speed: 5, sort: 'title', dark: false, stage: false, click: true, hand: true, glide: 1.8 }, store.get('prefs', {}));
if (!prefs.page) prefs.page = prefs.dark ? 'dark' : 'auto'; // was a dark on/off switch before
// Fitting a song to the screen used to overwrite the reader's own text size; it is now remembered per song, apart from it.
if (!prefs.fits) { prefs.fits = {}; if (prefs.size < 16) prefs.size = 18; }
const paintPage = () => { document.body.classList.toggle('darkpage', prefs.page === 'dark'); document.body.classList.toggle('whitepage', prefs.page === 'white'); };
const savePrefs = () => store.set('prefs', prefs);
let ov = store.get('ov', {});            // key and capo tried on this device but not saved: {context:{key,capo}}
let db = null, dl = null, songs = new Map(), sets = new Map(), loaded = { songs: false, sets: false }, gotAny = false, slow = false, dead = '';
let route = { v: 'songs' }, mounted = '', draft = null;

// ---------- saving ----------
const queue = {};
function write(path, op, data) {
  const run = async () => {
    for (let i = 0; ; i++) {
      try { return await (op === 'delete' ? db.doc(path).delete() : db.doc(path).set(data)); }
      catch (e) { if (i < 4 && ['unavailable', 'resource_exhausted'].includes(e?.code)) await new Promise(r => setTimeout(r, 1200 * (i + 1) + Math.random() * 500)); else throw e; }
    }
  };
  const p = (queue[path] || Promise.resolve()).catch(() => { }).then(run);
  queue[path] = p; return p;
}
function why(e) {
  return e?.code === 'invalid_argument' ? 'Not saved. You may only have permission to view this songbook, or the song is too long.'
    : e?.code === 'quota_exceeded' ? 'Not saved. This iPad is out of space. Free some up and try again.'
      : 'Not saved. Close Zamar, open it again and retry.';
}
const canSave = () => { if (db && !dead) return true; toast('Songs can’t be saved right now. Close Zamar and open it again.'); return false; };
async function put(kind, id, data, quiet) {
  if (!canSave()) return false;
  const map = kind === 'songs' ? songs : sets, was = map.get(id), doc = { ...data, updated: Date.now() }; delete doc.id; delete doc._hay;
  map.set(id, { ...doc, id }); render();
  try { await write(kind + '/' + id, 'set', doc); return true; }
  catch (e) { was ? map.set(id, was) : map.delete(id); render(); if (!quiet) toast(why(e)); return false; }
}
async function del(kind, id) {
  if (!canSave()) return;
  const map = kind === 'songs' ? songs : sets, was = map.get(id); if (!was) return;
  map.delete(id); go(kind);
  try { await write(kind + '/' + id, 'delete'); toast(`Deleted “${was.title || was.name}”.`, 'Undo', () => put(kind, id, was)); }
  catch (e) { map.set(id, was); render(); toast(why(e)); }
}
let toastT;
function toast(msg, label, fn) {
  const t = $('toast'); t.textContent = ''; t.append(Object.assign(document.createElement('span'), { textContent: msg }));
  if (label) t.append(Object.assign(document.createElement('button'), { textContent: label, onclick() { t.hidden = true; fn(); } }));
  t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, label ? 9000 : 4500);
}
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); } catch { sheet('Copy this', '', `<textarea id="copybox" rows="12" readonly>${esc(text)}</textarea>`); $('copybox').select(); } }

// ---------- routes ----------
function parseHash() {
  const h = location.hash.slice(1), m = /^(song|edit|set)-([a-z0-9]+)$/.exec(h), p = /^play-([a-z0-9]+)-(\d+)$/.exec(h);
  return m ? { v: m[1], id: m[2] } : p ? { v: 'play', id: p[1], n: +p[2] } : { v: ['sets', 'new'].includes(h) ? h : 'songs' };
}
const hashOf = r => r.v === 'play' ? `play-${r.id}-${r.n}` : r.id ? `${r.v}-${r.id}` : r.v;
function go(h) {
  const m = '#' + h; if (location.hash !== m) location.hash = h;
  const old = hashOf(route); route = parseHash(); if (hashOf(route) !== h) { const [v, id, n] = h.split('-'); route = { v, id, n: +n }; }
  if (old !== hashOf(route)) { stopScroll(); mounted = ''; } render();
}
addEventListener('hashchange', () => { const r = parseHash(); if (hashOf(r) !== hashOf(route)) { route = r; stopScroll(); mounted = ''; closeSheet(); render(); } });

// ---------- list pane ----------
const keyLabel = (k, c) => esc(k) + (c ? `<br><small>capo ${+c}</small>` : '');
const inSets = () => ['sets', 'set', 'play'].includes(route.v);
const sortedSets = () => [...sets.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updated || 0) - (a.updated || 0));
const fmtDate = d => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'No date'; };
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
// Songs whose title, artist or tags match, the closest titles first. Songs with it only in their lyrics are kept apart, in .lyrics
const loose = t => (t || '').toLowerCase().replace(/['’‘`]/g, '').replace(/(\d),(?=\d)/g, '$1').replace(/[^\p{L}\p{N}#]+/gu, ' ').trim();
function findSongs(q, tag, sort) {
  const ask = loose(q), words = ask.split(' ').filter(Boolean), all = t => words.every(w => (' ' + t).includes(' ' + w)); // words match from their start
  const hay = s => s._hay ||= [loose(s.title), loose([s.title, s.artist, (s.tags || []).join(' ')].join(' ')), loose((s.body || '').replace(/\[[^\]]*\]/g, ''))];
  const by = (f) => (a, b) => String(f(a) || '~').localeCompare(String(f(b) || '~'), undefined, { sensitivity: 'base' }) || a.title.localeCompare(b.title);
  const list = [...songs.values()].filter(s => !tag || (s.tags || []).includes(tag)).sort(sort === 'new' ? (a, b) => (b.updated || 0) - (a.updated || 0) : by(s => sort === 'artist' ? s.artist : sort === 'key' ? s.key : s.title));
  if (!words.length) return Object.assign(list, { lyrics: [] });
  const rank = s => { const [t, who] = hay(s); return t === ask || loose(s.title.replace(/\([^)]*\)/g, ' ')) === ask ? 0 : t.startsWith(ask) ? 1 : (' ' + t).includes(' ' + ask) ? 2 : all(t) ? 3 : all(who) ? 4 : 9; };
  const got = list.map(s => [rank(s), s]), lyrics = got.filter(([n, s]) => n === 9 && all(hay(s)[1] + ' ' + hay(s)[2])).map(x => x[1]);
  return Object.assign(got.filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]), { lyrics });
}
let lyricsFor = null; // the search whose lyric matches were opened
function renderList() {
  const S = inSets();
  $('tab-songs').toggleAttribute('aria-current', !S); $('tab-sets').toggleAttribute('aria-current', S);
  $('tools-songs').hidden = $('foot-songs').hidden = S; $('foot-sets').hidden = !S;
  const tags = [...new Set([...songs.values()].flatMap(s => s.tags || []))].sort(), cur = $('tag').value;
  $('tag').innerHTML = '<option value="">All tags</option>' + tags.map(t => `<option>${esc(t)}</option>`).join(''); if (tags.includes(cur)) $('tag').value = cur;
  let html = '', st = '';
  if (S) {
    html = sortedSets().map(s => `<li><button data-go="set-${s.id}" ${route.id === s.id ? 'aria-current="true"' : ''}><b>${esc(s.name)}</b><small>${esc(fmtDate(s.date))}</small><i>${(s.items || []).length}</i></button></li>`).join('');
    if (!sets.size && loaded.sets) st = 'No setlists yet.';
  } else {
    const r = findSongs($('search').value, $('tag').value, prefs.sort);
    const row = s => `<li><button data-go="song-${s.id}" ${route.id === s.id ? 'aria-current="true"' : ''}><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small><i>${keyLabel(s.key, s.capo)}</i></button></li>`, q = $('search').value, n = r.lyrics.length, open = n && (!r.length || lyricsFor === q);
    html = r.map(row).join('') + (n ? r.length ? `<li><button class="more" data-act="lyrics" aria-expanded="${!!open}">${open ? 'In the lyrics' : `Show ${n} more with this in the lyrics`}</button></li>` : '<li class="more">Not in any title. Found in the lyrics:</li>' : '') + (open ? r.lyrics.map(row).join('') : '');
    if (loaded.songs) st = !songs.size ? 'No songs yet.' : !r.length && !n ? 'No songs match.' : '';
  }
  if (dead) st = dead; else if (!loaded.songs) st = slow ? (gotAny ? 'Can’t reach your songbook. This copy may be out of date.' : 'Can’t reach your songbook yet. Still trying.') : gotAny ? '' : 'Opening your songs…';
  $('status').textContent = st; $('list').innerHTML = html; if (loaded.songs && loaded.sets) ZamarLocal.status(songs, sets);
}

// ---------- current song, key and capo ----------
function current() {
  if (route.v === 'song') { const s = songs.get(route.id); return s && ctxOf(s, null, 'song-' + s.id); }
  if (route.v === 'play') { const st = sets.get(route.id), it = st?.items?.[route.n]; const s = it && songs.get(it.sid); return s && { ...ctxOf(s, it, 'set-' + st.id + '-' + it.uid), set: st, item: it }; }
}
function ctxOf(song, item, ctx) {
  const ok = k => k && M.isMinor(k) === M.isMinor(song.typed) ? k : '';
  const base = { key: ok(item?.key) || ok(song.key) || song.typed, capo: item?.capo ?? song.capo ?? 0 }, o = ov[ctx] || {};
  const key = ok(o.key) || base.key, capo = o.capo ?? base.capo;
  return { song, ctx, base, key, capo, shape: M.shapeKey(key, capo), changed: key !== base.key || capo !== base.capo };
}
function openKC(on) { if (!$('kcmenu')) return; $('kcmenu').hidden = !on; $('b-kc').setAttribute('aria-expanded', on); }
// A tap anywhere else closes the key and capo menu; on the song itself that tap does nothing more, so it can't turn the page.
document.addEventListener('click', e => {
  if (!$('kcmenu') || $('kcmenu').hidden || e.target.closest('#kcmenu,#b-kc,#sheet')) return;
  openKC(false); if (e.target.closest('#scroller') && !e.target.closest('button,a')) e.stopPropagation();
}, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && $('kcmenu') && !$('kcmenu').hidden && !$('sheet').open) { openKC(false); $('b-kc').focus(); } });
function setKC(key, capo) {
  const c = current(); if (!c) return;
  if (key === c.base.key && capo === c.base.capo) delete ov[c.ctx]; else ov[c.ctx] = { key, capo };
  store.set('ov', ov); renderChart();
}
const shown = c => ch => !M.isChord(ch) ? ch : prefs.mode === 'numbers' ? M.numbers(ch, c.song.typed) : M.transpose(ch, c.song.typed, prefs.mode === 'concert' ? c.key : c.shape);

// ---------- chart ----------
function lineHtml(l, fn) {
  const ch = c => `<b${M.isChord(c) ? '' : ' class="said"'}>${esc(fn(c))}</b>`;
  if (l.type === 'gap') return '<div class="gap"></div>';
  if (l.type === 'tab') return `<div class="tab">${esc(l.text)}</div>`;
  if (l.type === 'note') return `<div class="note">${esc(l.text)}</div>`;
  if (l.type === 'chords') return `<div class="only">${l.segs.map(s => (s.c ? ch(s.c) : '') + (s.t.trim() ? esc(s.t) : '')).join('')}</div>`;
  if (l.type === 'text') return `<div class="ln">${esc(l.segs.map(s => s.t).join(''))}</div>`;
  let out = '', word = ''; // keep a word whole when a chord falls inside it
  const end = () => { if (word) out += `<span class="w">${word}</span>`; word = ''; };
  l.segs.forEach(s => {
    const bits = s.t.match(/\s+|\S+\s*/g) || [''];
    if (s.c && /^\s/.test(s.t)) end();
    bits.forEach((b, i) => { word += `<span class="p">${i === 0 && s.c ? ch(s.c) : '<b></b>'}${esc(b) || '&#8203;'}</span>`; if (/\s$/.test(b)) end(); });
  });
  end(); return `<div class="ln">${out}</div>`;
}
const abbr = l => { const m = /^(pre|post)?-?\s*([a-z]+)\s*(\d*)/i.exec(l || ''); return m ? ((m[1] ? 'P' : '') + m[2][0] + m[3]).toUpperCase() : ''; };
function orderOf(s) { const w = (s || '').trim().split(/\s+/); return (/[,;]/.test(s) ? s.split(/[,;]/) : w.every(x => /^[A-Z]{1,2}\d*$/.test(x)) ? w : [s || '']).map(x => x.trim()).filter(Boolean); }
// A section's name without how many times it is played: "Intro (2x)" and "Intro x 2" are both "intro".
const once = l => (l || '').trim().toLowerCase().replace(/\s*\(?(?:\bx\s*\d+|\b\d+\s*x)\)?\s*$/, '');
// Planning Center runs "Chorus 2, twice" together as "Chorus x 22". Put right only when the song has a Chorus 2 to go to.
function tidyOrder(list, body) {
  if (!list.some(o => /x\s*\d\d$/i.test(o))) return list; const have = M.parse(body).map(s => once(s.label));
  return list.map(o => { const m = /^(.*\S)\s+x\s*(\d)([2-9])$/i.exec(o); return m && have.includes(`${m[1]} ${m[2]}`.toLowerCase()) ? `${m[1]} ${m[2]} x ${m[3]}` : o; });
}
function jumpTo(tok) {
  const t = once(tok), ab = /^[a-z]{1,2}\d*$/.test(t) ? t : abbr(t).toLowerCase(), hs = [...document.querySelectorAll('#chart section,#chart [data-l]')];
  const f = hs.find(s => s.dataset.l.toLowerCase() === tok.trim().toLowerCase()) || hs.find(s => once(s.dataset.l) === t) || hs.find(s => abbr(s.dataset.l).toLowerCase() === ab) || hs.find(s => abbr(s.dataset.l).replace(/\d+$/, '').toLowerCase() === ab.replace(/\d+$/, ''));
  if (f) f.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
}
function mountSong(c) {
  const p = route.v === 'play', n = p && c.set.items.length, nx = p && c.set.items[route.n + 1], order = tidyOrder(orderOf(c.song.order), c.song.body);
  $('main').innerHTML = `<div class="top">
    <button class="icon bare ${p ? '' : 'narrow'}" data-go="${p ? 'set-' + c.set.id : 'songs'}" aria-label="${p ? 'Back to setlist' : 'Back to songs'}">${ico(I.back)}</button>
    <div><h2>${esc(c.song.title)}</h2><p>${p ? `${route.n + 1} of ${n}${nx ? ' · Next: ' + esc(songs.get(nx.sid)?.title || nx.title) : ' · Last song'}` : esc([c.song.artist, c.song.tempo && c.song.tempo + ' bpm', c.song.time].filter(Boolean).join(' · '))}</p></div>
    <button id="b-kc" data-act="kc" aria-expanded="false" aria-controls="kcmenu" title="Change key or capo"><span><strong id="s-key"></strong><small id="s-capo"></small></span>${ico(I.down)}</button>
    ${p ? `<button class="icon" data-act="prev" aria-label="Previous song" ${route.n ? '' : 'disabled'}>${ico(I.prev)}</button><button class="icon" data-act="next" aria-label="Next song" ${nx ? '' : 'disabled'}>${ico(I.next)}</button>` : '<button class="wide" data-act="addto">Add to setlist</button>'}
    <button class="icon bare wide" data-act="stage" aria-label="Show or hide the song list" title="Show or hide the song list">${ico(I.wide)}</button>
    <button class="icon bare" data-act="more" aria-label="Song options">${ico(I.more)}</button></div>
    <div id="kcwrap"><div id="kcmenu" role="group" aria-label="Key and capo" hidden><div id="keys">
      <div class="step"><button class="pm" data-act="key-" aria-label="Key down a half step">−</button><button class="val" data-act="keys"><span>Key</span><strong id="v-key"></strong></button><button class="pm" data-act="key+" aria-label="Key up a half step">+</button></div>
      <div class="step"><button class="pm" data-act="capo-" aria-label="Capo down one fret">−</button><button class="val" data-act="capos"><span>Capo</span><strong id="v-capo"></strong></button><button class="pm" data-act="capo+" aria-label="Capo up one fret">+</button></div></div></div></div>
    ${order.length ? `<div id="order" aria-label="Song order">${order.map(o => `<button data-jump="${esc(o)}">${esc(o)}</button>`).join('')}</div>` : ''}
    ${p && c.item.ask ? `<p id="ask" aria-label="Note for this service">${esc(c.item.ask)}</p>` : ''}
    <div id="flash" hidden></div>
    <div id="scroller" class="scrolls" tabindex="0" aria-label="Chord chart"><div id="paper"><div id="chart"></div><div id="notes"></div></div></div>
    <div id="changed" hidden><span></span><button data-act="resetkc">Reset</button><button class="solid" data-act="savekc">${p ? 'Save to setlist' : 'Save to song'}</button></div>
    <div id="player" role="group" aria-label="Practice recording" hidden></div>
    <div id="dock">      <div id="play"><button id="b-scroll" data-act="scroll" aria-pressed="false">Scroll</button><span class="duo"><button id="b-metro" data-act="metrogo" aria-pressed="false"><i></i><span id="v-bpm"></span></button><button id="b-tempo" data-act="metro" aria-label="Tempo and metronome settings" title="Tempo and metronome settings">${ico(I.down)}</button></span><button data-act="display">Display</button><button class="roomy" data-act="addnote">Note</button><button data-act="write">Write</button><a class="btn" id="b-prac" role="button" tabindex="0" data-act="practice" target="_blank" rel="noopener">Practice</a></div><div id="pens" role="toolbar" aria-label="Writing tools" hidden></div></div>`;
  if (metro.id !== c.ctx) { if (!metro.ear) metro.stop(); metro.id = c.ctx; metro.mine = ''; metro.bpm = c.song.tempo || 80; metro.shift = 0; metro.heard = false; metro.ear?.tracker.reset(c.song.tempo || 0); }
  metro.beats = parseInt(c.song.time, 10) || 4;
  metro.draw();
  if (p) {
    // Tap the right side for the next song, the left side for the one before; swipes and the middle do nothing.
    const sc = $('scroller'), born = performance.now(); let moved = 0;
    sc.addEventListener('scroll', () => { if (!auto) moved = performance.now(); });
    sc.addEventListener('click', e => {
      const now = performance.now(), b = sc.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, d = x > .7 ? 1 : x < .3 ? -1 : 0;
      if (pen || !d || !e.detail || e.target.closest('button,a') || String(getSelection()) || now - born < 400 || now - moved < 250) return;
      if (d > 0 ? nx : route.n) { $('toast').hidden = true; step(d); } else toast(d > 0 ? 'This is the last song.' : 'This is the first song.');
    });
    if (!store.get('taphint', false)) { store.set('taphint', true); toast('Tap the right side of the song for the next one, or the left side to go back.'); }
  }
  fitWatch.disconnect(); fitWatch.observe($('scroller'));
  $('scroller').addEventListener('pointerdown', () => { if (auto) auto.hold = true; }); $('scroller').addEventListener('scroll', () => { if (auto && Math.abs($('scroller').scrollTop - auto.y) > 3) auto.y = $('scroller').scrollTop; });
}
// Handwriting lives beside its song (ink/{id}) and is fetched when the song is opened, or ahead of time in a setlist.
const inks = new Map(), inkWait = new Map(), inkBad = new Set();
function getInk(id) {
  if (inks.has(id) || inkWait.has(id) || inkBad.has(id) || !db) return;
  const read = db.doc('ink/' + id).get().then(s => { const d = s.data?.(); if (Array.isArray(d?.ink) && Array.isArray(d.page)) { inks.set(id, d); inkBad.delete(id); inkCame(id); } });
  const late = new Promise((_, no) => setTimeout(no, 12000));
  inkWait.set(id, Promise.race([read, late]).catch(() => { }).then(() => { inkWait.delete(id); if (!inks.has(id)) { inkBad.add(id); inkCame(id); } }));
}
function inkCame(id) { if (current()?.song.ink === id && $('chart')) { const y = $('scroller').scrollTop; renderChart(); $('scroller').scrollTop = y; } }
const inkOn = c => !!c.song.ink && prefs.hand !== false;
function inkBar(c) {
  if (!c.song.ink) return '';
  const on = inkOn(c), have = inks.has(c.song.ink), bad = inkBad.has(c.song.ink);
  return `<div class="inkbar">${on && !have ? `<span>${bad ? 'Your handwriting for this song didn’t open. It is still saved.' : 'Opening your handwriting…'}</span>${bad ? '<button data-act="inkretry">Try again</button>' : ''}` : `<button data-act="hand">${on ? 'Hide handwriting' : 'Show handwriting'}</button>`}</div>`;
}
const fitWatch = new ResizeObserver(() => applyFit()); // turning the iPad, or the metronome bar opening, refits the song
// ---------- writing by hand ----------
// One finished stroke is one save. What was there before a writing session is kept too, so nothing is ever only in one place.
let pen = null;
const PENS = [['FF0000', 'Red pen', 'var(--pen)'], ['0000FF', 'Blue pen', 'var(--pen2)'], ['000000', 'Black pen', 'var(--ink)'], ['FFE60080', 'Highlighter', '#ffe600']];
prefs.pen = { tool: 'FF0000', big: false, finger: true, ...prefs.pen };
const seen = d => (d?.ink || []).some(s => !s.off && s.k !== 2);
function startWrite() {
  const c = current(); if (!c || !canSave()) return; const s = c.song; let id = s.ink, doc = id && inks.get(id);
  if (id && !doc) { inkBad.delete(id); getInk(id); return toast('Your handwriting for this song is still opening. Try again in a moment.'); }
  const was = doc || null, body = s.body.replace(/\s+$/, '').split('\n');
  if (doc) doc = { ...Ink.settle(doc, s.body), show: doc.show || Ink.heads(doc) };
  else { const head = [s.title, s.artist, 'Key: ' + (s.key || s.typed || ''), ''].filter((x, i) => x || i === 3); doc = { page: [...head, ...body], head: head.length, top: 39, left: 54, own: 1, show: [], ink: [] }; }
  id = newId(); // each session writes a new page, so the stored one from before is never written over
  if (['rub', 'move'].includes(prefs.pen.tool)) prefs.pen.tool = prefs.pen.ink || 'FF0000'; // never start with the eraser in hand
  stopScroll(); openKC(false); prefs.hand = true; savePrefs();
  pen = { song: s.id, id, doc, was, at: hashOf(route), undo: [], redo: [], first: true, touched: false };
  penBar(); renderChart();
  const ch = $('chart'); for (const [n, f] of penEvents) ch.addEventListener(n, f, { passive: false });
  if (!store.get('penhint', false)) { store.set('penhint', true); toast('Write anywhere on the page. Every stroke is saved as you go. Scroll with two fingers.'); }
}
function penBar() {
  if (!$('pens')) return; $('play').hidden = !!pen; $('pens').hidden = !pen; if (!pen) return; const P = prefs.pen;
  $('pens').innerHTML = PENS.map(([c, name, css]) => `<button data-pen="${c}" aria-pressed="${P.tool === c}" aria-label="${name}" title="${name}"><i class="${c.length > 6 ? 'hl' : ''}" style="background:${css}"></i></button>`).join('')
    + `<button data-pen="rub" aria-pressed="${P.tool === 'rub'}">Eraser</button><button data-pen="move" aria-pressed="${P.tool === 'move'}">Move</button><button data-act="pensize">${P.big ? 'Thick' : 'Thin'}</button><button data-act="undo" ${pen.undo.length ? '' : 'disabled'} aria-label="Undo" title="Undo">${ico(I.undo)}</button><button data-act="redo" ${pen.redo.length ? '' : 'disabled'} aria-label="Redo" title="Redo">${ico(I.redo)}</button><button data-act="finger">${P.finger ? 'Finger: on' : 'Finger: off'}</button><span id="pensaved" role="status"></span><button class="done" data-act="endwrite">Done</button>`;
  penSaved();
}
function penSaved() { if ($('pensaved') && pen) $('pensaved').textContent = pen.unsaved ? 'Not saved yet' : pen.busy ? 'Saving…' : pen.touched ? 'Saved' : ''; }
function penChange(ink) {
  if (!songs.has(pen.song)) return;
  pen.doc = { ...pen.doc, ink }; pen.touched = true; inks.set(pen.id, pen.doc);
  songs.set(pen.song, { ...songs.get(pen.song), ink: pen.id, updated: Date.now() }); savePen(pen);
}
async function earlier(id) { return (await db.doc('inkold/' + id).get()).data()?.list || []; }
const keepOld = (list, doc) => { const l = [...list, { at: Date.now(), doc }]; return { list: l.length > 10 ? [l[0], ...l.slice(-9)] : l }; }; // the first one ever is never dropped
function savePen(p) {
  p.dirty = true; if (p.busy) return p.busy;
  return p.busy = (async () => {
    for (let tries = 0; p.dirty; ) {
      p.dirty = false; if (pen === p) penSaved();
      try {
        const { id, _hay, ...song } = songs.get(p.song), list = [['ink/' + p.id, p.doc], ['songs/' + p.song, song]];
        if (p.first && seen(p.was)) list.push(['inkold/' + p.song, keepOld(await earlier(p.song), p.was)]);
        await db.bulk(list, true); p.first = false; p.unsaved = false; tries = 0;
      } catch (e) { p.unsaved = true; if (pen === p) penSaved(); if (++tries === 1) toast(why(e).replace('Not saved.', 'Your last strokes are not saved yet.')); if (tries < 6) { p.dirty = true; await new Promise(r => setTimeout(r, 800 * tries)); } }
    }
  })().finally(() => { p.busy = null; if (pen === p) penSaved(); });
}
async function endWrite(leaving) {
  const p = pen; if (!p) return; liftPen(); if (p.unsaved) savePen(p); if (!leaving) { await p.busy; if (p.unsaved) return toast('Your last strokes are not saved yet. Keep Zamar open and tap Done again.'); if (pen !== p) return; }
  pen = null; const ch = $('chart'), y = $('scroller')?.scrollTop || 0; if (ch) for (const [n, f] of penEvents) ch.removeEventListener(n, f);
  if (p.touched && !seen(p.doc)) { await p.busy; const s = songs.get(p.song); if (s?.ink === p.id) await put('songs', p.song, { ...s, ink: '' }, true); }
  if (leaving) return; mounted = ''; render(); if ($('scroller')) $('scroller').scrollTop = y;
}
function undoPen(from, to) { liftPen(); if (!pen[from].length) return; pen.sel = []; pen[to].push(pen.doc.ink); penChange(pen[from].pop()); renderChart(); penBar(); }
// ---- the pencil or finger itself
let live = null, two = null;
const place = e => { const v = document.querySelector('#chart svg.sheet'), b = v.getBoundingClientRect(), q = v.viewBox.baseVal, m = 3; return [Math.min(q.x + q.width - m, Math.max(q.x + m, q.x + (e.clientX - b.left) * q.width / b.width)), Math.min(q.y + q.height - m, Math.max(q.y + m, q.y + (e.clientY - b.top) * q.height / b.height))]; };
const mine = e => e.pointerType !== 'touch' || prefs.pen.finger;
function penDown(e) {
  if (!pen || e.button > 0 || !e.target.closest('svg.sheet')) return;
  if (e.pointerType === 'pen' && prefs.pen.finger && !store.get('pencil', false)) { store.set('pencil', true); prefs.pen.finger = false; savePrefs(); penBar(); toast('Pencil found, so your finger now scrolls. Tap “Finger: off” to write with a finger too.'); }
  if (!mine(e) || live) return; e.preventDefault();
  const v = document.querySelector('#chart svg.sheet'), p = place(e), T = prefs.pen.tool, big = prefs.pen.big; try { v.setPointerCapture(e.pointerId); } catch { }
  live = { id: e.pointerId, pts: [p], was: pen.doc.ink, ink: pen.doc.ink };
  if (T === 'move') return moveDown(v, p);
  if (T === 'rub') { live.r = big ? 14 : 6; live.el = document.createElementNS(v.namespaceURI, 'circle'); live.el.setAttribute('r', live.r); live.el.setAttribute('class', 'rub'); v.append(live.el); rubTo(p, p); }
  else { live.s = { c: T, w: T.length > 6 ? (big ? 20 : 13) : big ? 4 : 2.2, k: T.length > 6 ? 1 : 0, d: '' }; live.el = document.createElementNS(v.namespaceURI, 'path'); live.el.setAttribute('stroke', PENS.find(x => x[0] === T)?.[2] || 'var(--pen)'); live.el.setAttribute('stroke-width', live.s.w); if (T.length > 6) live.el.setAttribute('opacity', .5); v.querySelector('.pen').append(live.el); live.el.setAttribute('d', Ink.curve(live.pts)); }
}
// ---- moving: touch writing to pick it up, or circle it first
function pick(list) { if (!pen) return; pen.sel = list; drawPick(); }
function drawPick(dx = 0, dy = 0) {
  const v = document.querySelector('#chart svg.sheet'); if (!v) return; v.querySelector('.pick')?.remove(); if (!pen?.sel?.length) return;
  const b = pickBox(), r = document.createElementNS(v.namespaceURI, 'rect'); r.setAttribute('class', 'pick'); r.setAttribute('x', b[0] - 6 + dx); r.setAttribute('y', b[1] - 6 + dy); r.setAttribute('width', b[2] - b[0] + 12); r.setAttribute('height', b[3] - b[1] + 12); r.setAttribute('rx', 6); v.append(r);
}
const pickBox = () => pen.sel.map(i => Ink.box(Ink.shown(pen.doc.ink, i))).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
function moveDown(v, p) {
  const ink = pen.doc.ink, b = pen.sel?.length ? pickBox() : null; live.move = true;
  if (!b || p[0] < b[0] - 12 || p[0] > b[2] + 12 || p[1] < b[1] - 12 || p[1] > b[3] + 12) {
    let best = -1, d = 12; ink.forEach((s, i) => { const w = Ink.shown(ink, i), n = w ? Ink.near(w, p) : 99; if (n < d) { d = n; best = i; } });
    pick(best < 0 ? [] : Ink.group(ink, best));
  }
  if (pen.sel.length) { live.box = pickBox(); live.page = v.viewBox.baseVal; live.by = [0, 0]; }
  else { live.el = document.createElementNS(v.namespaceURI, 'path'); live.el.setAttribute('class', 'loop'); v.append(live.el); }
}
function moveTo(p) {
  if (!live.box) return live.el.setAttribute('d', Ink.curve(live.pts));
  const [x, y] = live.pts[0], b = live.box, g = live.page, hold = (n, lo, hi) => Math.max(Math.min(lo, 0), Math.min(Math.max(hi, 0), n)); // never off the page
  live.by = [hold(p[0] - x, g.x + 3 - b[0], g.x + g.width - 3 - b[2]), hold(p[1] - y, g.y + 3 - b[1], g.y + g.height - 3 - b[3])];
  for (const i of pen.sel) document.querySelector(`#chart .pen [data-i="${i}"]`)?.setAttribute('transform', `translate(${live.by})`); drawPick(...live.by);
}
function moveUp(l) {
  if (!l.box) { l.el.remove(); return pick(l.pts.length > 5 ? Ink.circled(pen.doc.ink, l.pts) : []); }
  if (Math.hypot(...l.by) < 1.5) { renderChart(); return; }
  // Moved strokes go last, so an old OnSong eraser mark can't hide them in their new place.
  const set = new Set(pen.sel), rest = l.was.filter((s, i) => !set.has(i)), gone = [...set].sort((a, b) => a - b).map(i => Ink.shift(Ink.shown(l.was, i), ...l.by));
  pen.undo.push(l.was); if (pen.undo.length > 200) pen.undo.shift(); pen.redo = []; pen.sel = gone.map((s, i) => rest.length + i); penChange([...rest, ...gone]); renderChart(); penBar();
}
function rubTo(a, b) {
  live.el.setAttribute('cx', b[0]); live.el.setAttribute('cy', b[1]);
  live.ink = live.ink.map((s, i) => { if (!s || s.off || s.k === 2) return s; const n = Ink.rub(s, a, b, live.r); if (n !== s) { const el = document.querySelector(`#chart .pen [data-i="${i}"]`); if (n) el?.setAttribute('d', n.d); else el?.remove(); live.hit = true; } return n; });
}
function penMove(e) {
  if (!live || e.pointerId !== live.id) return; e.preventDefault();
  for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = place(q), l = live.pts.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) < .7) continue; live.pts.push(p); if (live.r) rubTo(l, p); if (live.move) moveTo(p); }
  if (live.s) live.el.setAttribute('d', Ink.curve(live.pts));
}
function penUp(e) { if (live && (!e || e.pointerId === live.id)) liftPen(); }
// Ends the stroke in hand and keeps it. An interrupted stroke is kept as well.
function liftPen() {
  const l = live; if (!l || !pen) { live = null; return; } live = null;
  if (l.move) return moveUp(l);
  if (l.r) { l.el.remove(); if (!l.hit) return; }
  const ink = l.s ? [...l.was, { ...l.s, d: Ink.curve(l.pts) }] : l.ink.filter(Boolean);
  pen.undo.push(l.was); if (pen.undo.length > 200) pen.undo.shift(); pen.redo = []; penChange(ink);
  if (l.s) l.el.setAttribute('data-i', ink.length - 1); else renderChart(); penBar();
}
function dropLive() { if (!live) return; const l = live; live = null; l.el?.remove(); if (l.hit || l.move) renderChart(); }
// Two fingers scroll while a finger writes. The Pencil never scrolls, and a resting hand can't move the page mid-stroke.
function penTouch(e) {
  if (!pen) return; const t = [...e.touches];
  if (prefs.pen.finger && t.length >= 2) { const y = (t[0].clientY + t[1].clientY) / 2; if (e.type === 'touchstart' || two === null) { if (live && live.pts.length < 12) dropLive(); else liftPen(); two = y; } else { $('scroller').scrollTop += two - y; two = y; } e.preventDefault(); return; }
  two = null; if (prefs.pen.finger && e.target.closest('svg.sheet') || live || [...e.changedTouches].some(x => x.touchType === 'stylus')) { if (e.cancelable && e.target.closest('svg.sheet')) e.preventDefault(); }
}
const penEvents = [['pointerdown', penDown], ['pointermove', penMove], ['pointerup', penUp], ['pointercancel', penUp], ['touchstart', penTouch], ['touchmove', penTouch]];
addEventListener('pagehide', () => liftPen()); document.addEventListener('visibilitychange', () => { if (document.hidden) liftPen(); });
// ---- earlier versions
async function oldInk() {
  const c = current(), list = await earlier(c.song.id).catch(() => []);
  sheet('Earlier handwriting', c.song.title, list.length ? `<p class="mute">Choose one to bring back. What’s on the song now is kept in this list too.</p><div class="pick">${list.map((x, i) => `<button data-oldink="${i}"><span>${i ? 'Before changes on' : 'The first version, before'}<br><small>${esc(new Date(x.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</small></span></button>`).reverse().join('')}</div>` : '<p>Nothing here yet. Each time you change the handwriting on a song, the version from before is kept here.</p>');
}
async function bringBack(i) {
  const s = current().song, list = await earlier(s.id), pick = list[i]?.doc; if (!pick) return; const cur = s.ink && inks.get(s.ink); if (s.ink && !cur) return toast('Your handwriting for this song is still opening. Try again in a moment.');
  const id = newId(), { id: _, _hay, ...song } = s, out = [['ink/' + id, pick], ['songs/' + s.id, { ...song, ink: id, updated: Date.now() }]]; if (seen(cur)) out.push(['inkold/' + s.id, keepOld(list, cur)]);
  try { inks.set(id, pick); await db.bulk(out); prefs.hand = true; savePrefs(); closeSheet(); toast('That handwriting is back.'); } catch (e) { toast(why(e)); }
}

function renderChart() {
  const c = current(); if (!c || !$('chart')) return;
  const fn = shown(c), ch = $('chart');
  ch.style.setProperty('--size', prefs.size + 'px'); if (c.song.ink) getInk(c.song.ink); c.set?.items.forEach(x => { const k = songs.get(x.sid)?.ink; if (k) getInk(k); });
  const writing = pen?.song === c.song.id, sheetOf = writing ? pen.doc : inkOn(c) && inks.get(c.song.ink), note = topNote(c.song);
  ch.className = sheetOf ? writing ? 'hand writing' + (prefs.pen.finger ? ' finger' : '') : 'hand' : prefs.cols === 2 ? 'two' : '';
  ch.innerHTML = (writing ? '' : inkBar(c)) + (sheetOf ? note + Ink.page(sheetOf, c.song.body, ch => M.isChord(ch) ? fn(ch) : ch, prefs.mode === 'shapes' && c.capo ? `${c.key} (capo ${c.capo}, play ${c.shape})` : c.key, writing) : (!M.chordsOf(c.song.body).length ? `<p class="nochords"><span>${c.song.body.trim() ? 'This song has lyrics but no chords yet.' : 'This song has no words or chords yet.'}</span><button data-go="edit-${c.song.id}">Add chords</button></p>` : '') + note + M.parse(c.song.body).map(s => `<section data-l="${esc(s.label)}" class="${/^chorus|^refrain|^coro\b|^(final|last) chorus/i.test(s.label) ? 'cho' : ''}">${s.label ? `<h3 data-n="${s.n}">${esc(s.label)}</h3>` : ''}${s.lines.map(l => l.type === 'gap' ? lineHtml(l, fn) : lineHtml(l, fn).replace('<div', `<div data-n="${l.n}"`)).join('')}</section>`).join(''))
    + (c.song.copyright || c.song.ccli ? `<p class="cr">${esc([c.song.copyright, c.song.ccli && 'CCLI ' + c.song.ccli].filter(Boolean).join(' · '))}</p>` : '');
  $('v-key').textContent = $('s-key').textContent = c.key; $('v-capo').textContent = c.capo || 'None'; $('s-capo').textContent = c.capo ? 'Capo ' + c.capo : 'No capo'; metro.show();
  drawPractice(c); if (writing) drawPick(); drawNotes(); applyFit(); $('changed').hidden = !c.changed;
  $('changed').firstElementChild.textContent = `Changed on this device only. Saved as ${c.base.key}${c.base.capo ? ', capo ' + c.base.capo : ', no capo'}.`;
  document.querySelector('[data-act="capo-"]').disabled = c.capo <= 0; document.querySelector('[data-act="capo+"]').disabled = c.capo >= 11;
}

// ---------- sticky notes ----------
// Each song has any number of them. A note is pinned to a line of the song (n: which one, k: its words) and sits x, y
// away from it, measured in letters, so it stays by its words at any size, in any key, with or without handwriting.
// song.notes is the older kind that sits above the song; moving it makes it one of these.
const TINTS = [['', 'Yellow'], ['pink', 'Pink'], ['blue', 'Blue'], ['green', 'Green']];
const tint = c => TINTS.some(x => x[0] && x[0] === c) ? ' ' + c : '';
const topNote = s => s.notes ? `<section data-l=""><button class="sticky${tint(s.notesc)}" data-note="top">${esc(s.notes)}</button></section>` : '';
const lineKey = l => (l || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
let held = null, dropped = 0, noteTint = '';
// The lines on screen now, and how big a letter is.
function noteLines() {
  const svg = document.querySelector('#chart svg.sheet'), ch = $('chart');
  return svg ? { em: Ink.TEXT * svg.getBoundingClientRect().width / svg.viewBox.baseVal.width, list: [...svg.querySelectorAll('rect[data-n]')].map(el => { const b = el.getBoundingClientRect(); return { n: +el.dataset.n, x: b.left, y: b.top, b: b.bottom, l: -1e9, r: 1e9 }; }) }
    : { em: parseFloat(getComputedStyle(ch).fontSize), list: [...ch.querySelectorAll('[data-n]')].map(el => { const b = el.getBoundingClientRect(); return { n: +el.dataset.n, x: b.left, y: b.top, b: b.bottom, l: b.left, r: b.right }; }) };
}
function drawNotes() {
  const c = current(), box = $('notes'); if (!box || !c || held?.on) return;
  box.innerHTML = (c.song.stickies || []).map(x => `<button class="sticky${tint(x.c)}" data-note="${esc(x.id)}">${esc(x.t)}</button>`).join('');
  box.classList.toggle('off', !!pen); placeNotes();
}
function placeNotes() {
  const c = current(), box = $('notes'), all = c?.song.stickies; if (!box || !all?.length || held?.on) return;
  const { em, list } = noteLines(), p = box.getBoundingClientRect(), body = (c.song.body || '').split('\n').map(lineKey), tall = $('chart').offsetHeight;
  box.style.setProperty('--note', Math.max(13, em * .85) + 'px');
  const spots = [...box.children].map(el => {
    const x = all.find(q => q.id === el.dataset.note); if (!x) return;
    let n = x.n; if (body[n] !== x.k) { const to = body.flatMap((k, i) => k === x.k ? [i] : []).sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0]; if (to !== undefined) n = to; } // the words were edited since
    const at = list.reduce((a, b) => !a || Math.abs(b.n - n) < Math.abs(a.n - n) ? b : a, null) || { x: p.left, y: p.top };
    return [el, Math.max(4, Math.min(p.width - el.offsetWidth - 4, at.x - p.left + x.x * em)), Math.max(0, Math.min(tall - el.offsetHeight - 2, at.y - p.top + x.y * em))];
  });
  for (const s of spots) if (s) { s[0].style.left = s[1] + 'px'; s[0].style.top = s[2] + 'px'; }
}
document.fonts?.ready.then(() => placeNotes());
// Pins a spot on the page to the closest line of words.
function pinAt(left, top) {
  const { em, list } = noteLines(), p = $('notes').getBoundingClientRect(), x = p.left + left, y = p.top + top, body = (current().song.body || '').split('\n').map(lineKey);
  const far = l => Math.hypot(Math.max(l.l - x, 0, x - l.r), Math.max(l.y - y, 0, y - l.b)), at = list.reduce((a, b) => !a || far(b) < far(a) ? b : a, null) || { n: 0, x: p.left, y: p.top }, r = v => +v.toFixed(2);
  return { n: at.n, k: body[at.n] ?? '', x: r((x - at.x) / em), y: r((y - at.y) / em) };
}
// Saves notes without rebuilding the page, so scrolling and a practice recording carry on.
async function saveNotes(id, change, said) {
  if (!canSave()) return false; const was = songs.get(id); if (!was) return false;
  const old = { notes: was.notes || '', notesc: was.notesc || '', stickies: was.stickies || [] }, doc = { ...was, ...change, updated: Date.now() }; delete doc.id; delete doc._hay;
  const set = s => { const on = mounted === sigOf(route, current()); songs.set(id, s); if (on) mounted = sigOf(route, current()); if (current()?.song.id === id && $('chart')) { const y = $('scroller').scrollTop; renderChart(); $('scroller').scrollTop = y; } renderList(); };
  set({ ...doc, id });
  try { await write('songs/' + id, 'set', doc); if (said) toast(said, 'Undo', () => saveNotes(id, old)); return true; }
  catch (e) { set(was); toast(why(e)); return false; }
}
// A clear place on the screen for a new note: beside the words if there is room, never on another note.
function clearSpot(el) {
  const sc = $('scroller').getBoundingClientRect(), p = $('notes').getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, x = p.width - w - 16;
  const notes = [...document.querySelectorAll('#paper .sticky')].filter(q => q !== el), words = [...document.querySelectorAll('#chart .p,#chart h3,#chart .only,#chart .tab,#chart .note,#chart .sheet text,#chart .pen path,#chart .inkbar button')];
  const boxes = l => l.map(q => q.getBoundingClientRect()), N = boxes(notes), W = boxes(words), hit = (l, t) => l.some(b => b.right > p.left + x - 6 && b.left < p.left + x + w + 6 && b.bottom > t - 6 && b.top < t + h + 6);
  let spare = null; for (let t = sc.top + 16; t + h < sc.bottom - 8; t += 14) if (!hit(N, t)) { spare ??= t; if (!hit(W, t)) { spare = t; break; } }
  return [Math.max(4, x), Math.max(0, (spare ?? sc.top + 16) - p.top)];
}
function noteSheet(id) {
  const c = current(); if (!c || pen || !canSave()) return; const top = id === 'top', x = top ? { t: c.song.notes, c: c.song.notesc } : (c.song.stickies || []).find(q => q.id === id); noteTint = x?.c || ''; stopScroll();
  sheet(x ? 'Sticky note' : 'New sticky note', c.song.title, `<label>Note<textarea id="n-text" rows="4" maxlength="2000">${esc(x?.t)}</textarea></label>
  <div class="seg" id="n-tints">${TINTS.map(([v, t]) => `<button class="tint${tint(v)}" data-tint="${v}" aria-pressed="${v === noteTint}">${t}</button>`).join('')}</div>
  <p class="mute">To move a note, press and hold it until it lifts, then drag it.</p>
  <div class="row"><button class="solid" id="n-save">${x ? 'Save note' : 'Add note'}</button>${x ? '<button id="n-del">Delete note</button>' : ''}</div>`);
  const song = c.song.id, now = () => songs.get(song), drop = said => saveNotes(song, top ? { notes: '', notesc: '' } : { stickies: (now().stickies || []).filter(q => q.id !== id) }, said);
  $('n-tints').onclick = e => { const b = e.target.closest('[data-tint]'); if (!b) return; noteTint = b.dataset.tint; [...$('n-tints').children].forEach(q => q.setAttribute('aria-pressed', q === b)); };
  if (x) $('n-del').onclick = () => { closeSheet(); drop('Note deleted.'); }; else $('n-text').focus();
  $('n-save').onclick = () => {
    const t = $('n-text').value.trim(); if (!t && !x) return toast('Type your note first.'); closeSheet();
    if (!t) return drop('Note deleted.');
    if (top) return saveNotes(song, { notes: t, notesc: noteTint });
    if (x) return saveNotes(song, { stickies: now().stickies.map(q => q.id === id ? { ...q, t, c: noteTint } : q) });
    const el = Object.assign(document.createElement('button'), { className: 'sticky', textContent: t }); $('notes').style.setProperty('--note', Math.max(13, noteLines().em * .85) + 'px'); $('notes').append(el);
    const at = clearSpot(el); el.remove(); saveNotes(song, { stickies: [...(now().stickies || []), { id: newId(), t, c: noteTint, ...pinAt(...at) }] });
  };
}
// Press and hold lifts a note; a quick swipe over it still scrolls the song. A mouse lifts it as soon as it moves.
function liftNote() {
  const h = held, r = h.el.getBoundingClientRect(), p = $('notes').getBoundingClientRect(); h.on = true; stopScroll();
  if (h.el.dataset.note === 'top') { const el = h.el.cloneNode(true); h.el.style.visibility = 'hidden'; $('notes').style.setProperty('--note', getComputedStyle(h.el).fontSize); $('notes').append(el); h.el = el; el.style.width = Math.ceil(r.width) + 'px'; }
  h.dx = h.x - r.left; h.dy = h.y - r.top; h.el.style.left = r.left - p.left + 'px'; h.el.style.top = r.top - p.top + 'px'; h.el.classList.add('up'); requestAnimationFrame(dragNote);
}
function dragNote() {
  const h = held; if (!h?.on) return; const sc = $('scroller'), b = sc.getBoundingClientRect(), edge = 70;
  const up = b.top + edge - h.y, down = h.y - (b.bottom - edge); if (h.far && (up > 0 || down > 0)) sc.scrollTop += up > 0 ? -Math.min(14, 2 + up / 5) : Math.min(14, 2 + down / 5); // near the top or bottom, the song scrolls along
  const p = $('notes').getBoundingClientRect(); h.left = Math.max(4, Math.min(p.width - h.el.offsetWidth - 4, h.x - h.dx - p.left)); h.top = Math.max(0, Math.min($('chart').offsetHeight - h.el.offsetHeight - 2, h.y - h.dy - p.top));
  h.el.style.left = h.left + 'px'; h.el.style.top = h.top + 'px'; h.raf = requestAnimationFrame(dragNote);
}
function letGo(e) {
  const h = held; if (!h || e.pointerId !== h.id) return; clearTimeout(h.timer); if (h.on) dragNote(); cancelAnimationFrame(h.raf); held = null; if (!h.on) return; dropped = performance.now();
  const s = songs.get(h.song); if (e.type === 'pointercancel' || !h.far || !s || current()?.song.id !== h.song) { if ($('chart')) renderChart(); return; }
  const at = pinAt(h.left, h.top), list = s.stickies || [];
  saveNotes(h.song, h.key === 'top' ? { notes: '', notesc: '', stickies: [...list, { id: newId(), t: s.notes, c: s.notesc || '', ...at }] } : { stickies: list.map(x => x.id === h.key ? { ...x, ...at } : x) }, 'Note moved.');
}
document.addEventListener('pointerdown', e => {
  const el = e.target.closest?.('#paper .sticky'); if (!el || pen || held || e.button > 0 || !canSave()) return;
  const h = held = { id: e.pointerId, el, key: el.dataset.note, song: current().song.id, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, mouse: e.pointerType === 'mouse' };
  if (!h.mouse) h.timer = setTimeout(() => { if (held === h) liftNote(); }, 280);
});
document.addEventListener('pointermove', e => {
  const h = held; if (!h || e.pointerId !== h.id) return; h.x = e.clientX; h.y = e.clientY; const far = Math.hypot(h.x - h.x0, h.y - h.y0);
  if (h.on) { if (far > 4) h.far = true; } else if (h.mouse && far > 4) { h.far = true; h.x = h.x0; h.y = h.y0; liftNote(); h.x = e.clientX; h.y = e.clientY; } else if (!h.mouse && far > 10) { clearTimeout(h.timer); held = null; }
});
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, letGo);
document.addEventListener('touchmove', e => { if (held?.on && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => { if (e.target.closest?.('#paper .sticky')) e.preventDefault(); });
addEventListener('hashchange', () => { if (held) { clearTimeout(held.timer); cancelAnimationFrame(held.raf); held = null; } });

// ---------- setlist page ----------
const uidItem = (s) => ({ uid: newId(), sid: s.id, title: s.title });
function mountSet(st) {
  $('main').innerHTML = `<div class="top"><button class="icon bare narrow" data-go="sets" aria-label="Back to setlists">${ico(I.back)}</button><div><h2>Setlist</h2></div><button class="icon bare" data-act="setmore" aria-label="Setlist options">${ico(I.more)}</button><button class="solid" id="b-start" data-go="play-${st.id}-0">Start</button></div>
    <div class="scrolls"><div class="page"><div class="two-up"><label>Name<input id="s-name" maxlength="120"></label><label>Date<input id="s-date" type="date"></label></div><ul class="items" id="items"></ul><div class="row" style="margin-top:16px"><button class="solid" data-act="pick">Add songs</button></div></div></div>`;
  $('s-name').value = st.name; $('s-date').value = st.date || '';
  $('s-name').onchange = e => put('sets', st.id, { ...sets.get(st.id), name: e.target.value.trim() || 'Untitled setlist' });
  $('s-date').onchange = e => put('sets', st.id, { ...sets.get(st.id), date: e.target.value });
}
function renderItems(st) {
  const f = document.activeElement; if (f !== $('s-name')) $('s-name').value = st.name; if (f !== $('s-date')) $('s-date').value = st.date || '';
  const items = st.items || []; $('b-start').disabled = !items.length;
  const again = f?.dataset?.mv && [f.dataset.mv, f.dataset.uid];
  $('items').innerHTML = items.map((it, i) => {
    const s = songs.get(it.sid), c = s && ctxOf(s, it, 'set-' + st.id + '-' + it.uid), t = esc(s?.title || it.title || 'Song');
    return `<li><button class="open" data-go="play-${st.id}-${i}"><span class="k">${c ? esc(c.key) : '?'}</span><span><strong>${t}</strong><small>${c ? esc([c.capo ? `Capo ${c.capo}, ${c.shape} shapes` : 'No capo', s.tempo && s.tempo + ' bpm'].filter(Boolean).join(' · ')) : loaded.songs ? 'This song was deleted' : ''}</small>${it.ask ? `<span class="ask">${esc(it.ask)}</span>` : ''}</span></button>
    <span class="mv"><button class="icon bare" data-mv="-1" data-uid="${esc(it.uid)}" aria-label="Move ${t} up" ${i ? '' : 'disabled'}>${ico(I.up)}</button><button class="icon bare" data-mv="1" data-uid="${esc(it.uid)}" aria-label="Move ${t} down" ${i < items.length - 1 ? '' : 'disabled'}>${ico(I.down)}</button><button class="icon bare" data-mv="0" data-uid="${esc(it.uid)}" aria-label="Remove ${t}">${ico(I.x)}</button></span></li>`;
  }).join('') || '<li><p class="mute" style="padding:12px 0">Add the songs for this service. Each one can have its own key and capo here without changing the song itself.</p></li>';
  if (again) [...$('items').querySelectorAll('[data-mv]')].find(b => b.dataset.mv === again[0] && b.dataset.uid === again[1])?.focus();
}
function moveItem(uid, d) {
  const st = sets.get(route.id), items = [...st.items], i = items.findIndex(x => x.uid === uid); if (i < 0) return;
  const [it] = items.splice(i, 1); if (d) items.splice(i + d, 0, it);
  put('sets', st.id, { ...st, items }); if (!d) toast('Removed from setlist.', 'Undo', () => put('sets', st.id, { ...sets.get(st.id), items: st.items }));
}

// ---------- editor ----------
const keyOpts = (list, v) => list.map(k => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('');
const blank = () => ({ title: '', artist: '', typed: '', key: '', capo: 0, tempo: '', time: '4/4', tags: [], order: '', ccli: '', copyright: '', notes: '', body: '' });
function mountEdit() {
  const id = route.id || 'new', s = draft?.id === id ? draft.d : { ...blank(), ...(route.id ? songs.get(route.id) : {}) };
  $('main').innerHTML = `<div class="top"><div><h2>${route.id ? 'Edit song' : 'New song'}</h2></div><button data-act="canceledit">Cancel</button><button class="solid" data-act="saveedit">Save</button></div>
  <div class="scrolls"><form class="page" id="edit" autocomplete="off">
    <div class="two-up"><label>Title<input id="e-title" maxlength="200"></label><label>Artist<input id="e-artist" maxlength="200"></label></div>
    <label for="e-body"><span>Words and chords</span><small>Paste chords above lyrics, or type them inside the line like [G]Amazing [C]grace. Start sections with “Verse 1:” or “Chorus:”.</small></label>
    <textarea id="e-body" spellcheck="false" autocapitalize="sentences"></textarea>
    <div class="two-up"><label>Key<select id="e-key"></select><small>The key you play it in and people hear</small></label>
    <label>Capo<select id="e-capo">${Array.from({ length: 12 }, (_, i) => `<option value="${i}">${i || 'None'}</option>`).join('')}</select><small>Chords adjust to the right shapes</small></label></div>
    <p class="mute" id="e-shows" aria-live="polite"></p>
    <details id="e-fix"><summary>Every chord showing wrong?</summary><label>The chords typed above are in the key of<select id="e-typed"><option value="">Detect</option>${keyOpts(M.ALL_KEYS)}</select><small>This doesn’t change the key you play in. Leave it alone unless every chord is off by the same amount.</small></label><p id="e-guess"></p></details>
    <div class="two-up"><label>Tempo (bpm)<input id="e-tempo" type="number" inputmode="numeric" min="30" max="260"></label><label>Time<select id="e-time">${['4/4', '3/4', '6/8', '2/4', '12/8', '2/2', '5/4', '7/8', '9/8'].map(t => `<option>${t}</option>`).join('')}</select></label><label>Tags<input id="e-tags"><small>Separate with commas</small></label></div>
    <div class="two-up"><label>Song order<input id="e-order" placeholder="V1, C, V2, C, B, C"><small>Shows as buttons that jump to each part</small></label><label>CCLI song number<input id="e-ccli"></label></div>
    <label>Copyright<input id="e-copyright"></label><label>Sticky note<textarea id="e-notes" rows="4"></textarea><small>Shown at the top of the song. To put notes anywhere else, open the song and tap Note.</small></label>
  </form></div>`;
  const F = ['title', 'artist', 'body', 'typed', 'capo', 'tempo', 'time', 'order', 'ccli', 'copyright', 'notes'];
  const fill = d => { F.forEach(k => $('e-' + k).value = d[k] ?? ''); $('e-tags').value = (d.tags || []).join(', '); if (!$('e-time').value) $('e-time').value = '4/4'; keys(d.key); };
  const typed = () => $('e-typed').value || M.guessKey($('e-body').value) || 'C';
  // Song key and typed key are separate: changing one never moves the other. Only a new song's key follows its chords, until one is picked.
  let picked = !!route.id;
  function keys(want) {
    const t = typed(), keep = want && M.isMinor(want) === M.isMinor(t), list = M.keysLike(t), k = keep ? want : t;
    if (keep) list[M.keysLike(want).indexOf(want)] = want; // same pitch, the player's own spelling
    $('e-key').innerHTML = keyOpts(list, k); $('e-key').value = k; shows();
  }
  function shows() {
    const t = typed(), k = $('e-key').value, capo = +$('e-capo').value, sh = M.shapeKey(k, capo), cs = M.chordsOf($('e-body').value).filter(M.isChord), g = cs.length ? M.guessKey($('e-body').value) : '';
    $('e-shows').textContent = cs.length ? `Shows as ${sh} ${capo ? `shapes with capo ${capo}, sounds in ${k}` : 'with no capo'}. First chords: ${cs.slice(0, 4).map(c => M.transpose(c, t, sh)).join('  ')}` : '';
    $('e-guess').textContent = !g ? '' : !$('e-typed').value ? `Detected: ${g}.` : g !== t ? `These chords look like they’re typed in ${g}, not ${t}.` : '';
  }
  mountEdit.read = () => { const d = {}; F.forEach(k => d[k] = $('e-' + k).value); d.capo = +d.capo; d.tags = $('e-tags').value.split(',').map(x => x.trim()).filter(Boolean); d.key = $('e-key').value; return d; };
  mountEdit.typed = typed;
  fill(s);
  const keep = () => { draft = { id, d: mountEdit.read() }; store.set('draft', draft); };
  $('edit').addEventListener('input', e => { if (e.target.id === 'e-key') picked = true; if (['e-body', 'e-typed'].includes(e.target.id)) keys(picked ? $('e-key').value : ''); else shows(); keep(); });
  $('edit').onsubmit = e => e.preventDefault();
  $('e-body').addEventListener('paste', () => { if ($('e-body').value.trim() || route.id) return; setTimeout(() => { // pasted a whole song: fill the fields from it
    if (!$('e-body')) return; const x = M.extract($('e-body').value), d = mountEdit.read();
    fill({ ...d, title: d.title || x.title, artist: d.artist || x.artist, body: x.title && !d.title || !x.title ? x.body : $('e-body').value, typed: x.typed, key: x.key, capo: x.capo || d.capo, tempo: x.tempo || d.tempo, time: x.time || d.time, tags: d.tags.length ? d.tags : x.tags, order: d.order || x.order, ccli: d.ccli || x.ccli, copyright: d.copyright || x.copyright, notes: d.notes || x.notes }); keep();
  }, 0); });
}
async function saveEdit() {
  if (!canSave()) return;
  const d = mountEdit.read(); d.typed = mountEdit.typed(); d.key = d.key || d.typed; d.tempo = +d.tempo || 0; d.title = d.title.trim();
  if (M.chordsOf(d.body).length) d.tags = d.tags.filter(t => t !== 'Needs chords');
  if (!d.title) { toast('Give the song a title first.'); $('e-title').focus(); return; }
  const id = route.id || newId(), held = draft; delete ov['song-' + id]; store.set('ov', ov);
  draft = null; go('song-' + id);
  if (await put('songs', id, { ...(songs.get(id) || {}), _hay: undefined, ...d })) { store.set('draft', null); render(); }
  else { draft = { ...(held || {}), id: route.id ? id : 'new', d }; draft.id = songs.has(id) ? id : 'new'; store.set('draft', draft); go(songs.has(id) ? 'edit-' + id : 'new'); }
}

// ---------- empty page ----------
function mountEmpty() {
  const S = inSets(), first = !songs.size && loaded.songs;
  if (first) {
    $('main').innerHTML = ZamarLocal.needsInstall ? `<div class="empty"><h2>Put Zamar on your home screen</h2><ol><li>Tap the Share button in Safari, the square with an arrow pointing up.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open Zamar from its new icon and bring in your songs there.</li></ol><p>Songs added here in Safari would not show up in the home screen app.</p></div>`
      : `<div class="empty"><h2>Bring in your songs</h2><p>Choose your Zamar backup file. Your songs, setlists, handwriting and sticky notes are copied onto this device and stay here. Nothing is sent over the internet.</p><div class="row"><button class="solid" data-act="files">Choose backup file</button><button data-go="new">New song</button></div></div>`;
    return;
  }
  $('main').innerHTML = first ? `<div class="empty"><h2>Every song, in the key you need</h2><p>Add a song by pasting its chords, or import ChordPro, OnSong text or plain text files. Then change key or capo while you play.</p><div class="row"><button class="solid" data-go="new">New song</button><button data-act="import">Import files</button><button data-act="hymns">Add three hymns to try</button></div></div>`
    : `<div class="empty"><h2>${S ? 'Pick a setlist' : loaded.songs || gotAny ? 'Pick a song' : 'Opening your songbook'}</h2></div>`;
}

// ---------- render ----------
let bulk = false, lastR = 0;
const sigOf = (r, c) => c ? r.v + (r.id || '') + (r.n ?? '') + (c.song.updated || 0) + (c.set?.updated || 0) + (c.set ? songs.get(c.set.items[r.n + 1]?.sid)?.title : '') : '';
function render() {
  if (bulk && Date.now() - lastR < 2000) return; lastR = Date.now();
  let r = route; const c = current(), st = ['set', 'play'].includes(r.v) && sets.get(r.id);
  paintPage(); if (pen && pen.at !== hashOf(r)) endWrite(true);
  document.body.classList.toggle('stage', prefs.stage && !!c);
  const firstRun = !songs.size && loaded.songs && r.v === 'songs';
  document.body.classList.toggle('inmain', !['songs', 'sets'].includes(r.v) || firstRun);
  renderList();
  let want = r.v + (r.id || '') + (r.n ?? '');
  if (r.v === 'new' || r.v === 'edit' && (songs.has(r.id) || draft?.id === r.id)) { if (mounted !== want) { mounted = want; mountEdit(); } return; }
  if (pen) return; // never redraw under the pencil
  if (c) { // rebuild only when this song or setlist changed
    const sig = sigOf(r, c);
    if (mounted !== sig) { const same = mounted.startsWith(want), y = $('scroller')?.scrollTop; stopScroll(); mounted = sig; mountSong(c); renderChart(); if (same && y) $('scroller').scrollTop = y; }
    return;
  }
  if (st && r.v === 'set') { if (mounted !== want) { mounted = want; mountSet(st); } renderItems(st); return; }
  metro.stop(); metro.id = '';
  if (['songs', 'sets'].includes(r.v) || !(loaded.songs && loaded.sets)) { mounted = ''; mountEmpty(); }
  else { mounted = ''; $('main').innerHTML = `<div class="empty"><h2>That isn’t here any more</h2><div class="row"><button class="solid" data-go="${st ? 'set-' + st.id : 'songs'}">${st ? 'Back to the setlist' : 'Back to songs'}</button></div></div>`; }
}

// ---------- sheets ----------
function sheet(title, sub, html) { const d = $('sheet'); d.innerHTML = `<div class="row"><div class="grow"><h2>${esc(title)}</h2>${sub ? `<p class="mute">${esc(sub)}</p>` : ''}</div><button class="icon bare" data-act="close" aria-label="Close">${ico(I.x)}</button></div><div class="body">${html}</div>`; if (!d.open) d.showModal(); d.scrollTop = 0; }
function closeSheet() { if ($('sheet').open) $('sheet').close(); }
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
function displaySheet() {
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-pref="${k}" data-v="${v}" aria-pressed="${String(prefs[k]) === String(v)}">${t}</button>`).join('')}</div>`;
  sheet('Display', '', `<div><b>Chords</b>${seg('mode', [['shapes', 'Capo shapes'], ['concert', 'Concert key'], ['numbers', 'Numbers']])}</div>
  ${current()?.song.ink ? `<div><b>Handwriting</b>${seg('hand', [[true, 'Show'], [false, 'Hide']])}</div>` : ''}<div><b>Text size: <span id="d-size"></span></b>${$('chart')?.classList.contains('hand') ? '<p class="mute">With handwriting showing, words can grow until the longest line fills the screen, and the song stays in one column.</p>' : ''}<div class="seg"><button data-act="size-">Smaller</button><button data-act="size+">Larger</button><button data-act="sizenormal">Normal</button></div><button id="d-fit" data-act="fit" aria-pressed="false">Fit on one screen</button><p class="mute">Fit changes only this song. Your text size stays the same for the rest.</p></div>
  <div><b>Columns</b>${seg('cols', [[1, 'One'], [2, 'Two']])}</div><div><b>Background</b>${seg('page', [['white', 'White, black words'], ['dark', 'Dark for stage'], ['auto', 'Match device']])}</div>
  <div><b>Foot pedal</b>${seg('glide', GLIDES)}<p class="mute">How quickly the song moves when you press the pedal.</p></div>
  <label>Scroll speed<input id="speed" type="range" min="1" max="20" value="${prefs.speed}"></label>`); sizeLabel();
}
const fitted = () => { const c = current(); return !!c && !!prefs.fits[c.song.id] && !pen; };
function applyFit() { const box = $('notes'); if (box) box.hidden = true; const ok = fitNow(); if (box) { box.hidden = false; placeNotes(); } return ok; } // notes never decide the size
// Shrinks or grows this one song to fill the screen. Says false, and leaves the normal size, when it can't fit.
function fitNow() {
  const ch = $('chart'), sc = $('scroller'); if (!ch) return false;
  const svg = ch.querySelector('svg.sheet'), set = s => { ch.style.setProperty('--size', s + 'px'); if (svg) { const p = getComputedStyle(ch); Ink.size(svg, s, pen ? 0 : ch.clientWidth - parseFloat(p.paddingLeft) - parseFloat(p.paddingRight)); } };
  if (!fitted()) { set(prefs.size); return false; }
  ch.classList.add('fit');
  for (let s = 44; s >= 11; s--) { set(s); if (sc.scrollHeight <= sc.clientHeight + 1 && ch.scrollWidth <= ch.clientWidth + 1) return true; }
  ch.classList.remove('fit'); set(prefs.size); return false;
}
function fit() {
  const id = current().song.id; if (pen) return;
  if (prefs.fits[id]) { delete prefs.fits[id]; toast('Back to your normal text size.'); }
  else { prefs.fits[id] = 1; if (!applyFit()) { delete prefs.fits[id]; toast('This song is too long for one screen, even at the smallest size. Try two columns.'); } }
  savePrefs(); renderChart(); $('scroller').scrollTop = 0;
}
function resize(n) {
  if (fitted()) delete prefs.fits[current().song.id]; else prefs.size = Math.min(44, Math.max(12, n)); // from a fitted song, the first tap returns to the normal size
  savePrefs(); renderChart(); sizeLabel();
}
function sizeLabel() { if (!$('d-size')) return; $('d-size').textContent = fitted() ? 'Fitted to the screen' : prefs.size; $('d-fit').textContent = fitted() ? 'Turn off fit' : 'Fit on one screen'; $('d-fit').setAttribute('aria-pressed', fitted()); }
function metroSheet() {
  const c = current(), b = Math.round(metro.bpm), known = !metro.ear || metro.heard || metro.known();
  sheet('Metronome', '', `<div class="row"><button data-act="bpm-" aria-label="Slower">−</button><strong class="grow" id="m-bpm" style="font-size:32px;text-align:center">${b} bpm</strong><button data-act="bpm+" aria-label="Faster">+</button></div>
  <div class="seg"><button class="solid" id="m-go" data-act="metrogo">${metro.on ? 'Stop' : 'Start'}</button><button data-act="tap">Tap tempo</button></div>
  ${metro.ear ? `<div class="seg"><button data-act="half">Half speed</button><button data-act="double">Double speed</button></div><p class="mute">Listening. If the beat is wrong, tap the tempo a few times. The click is off so the microphone doesn’t hear it.</p>`
    : `<div class="seg"><button data-act="listen">Listen and follow</button></div><p class="mute">Uses the microphone to match the tempo you’re playing. ${c?.song.tempo ? '' : 'This song has no saved tempo, so tap the tempo first for the best result. '}Nothing is recorded.</p>
  <div class="seg"><button data-pref="click" data-v="true" aria-pressed="${prefs.click}">Sound and flash</button><button data-pref="click" data-v="false" aria-pressed="${!prefs.click}">Flash only</button></div>`}
  ${known && c ? `<div class="seg"><button data-act="savetempo">Save this tempo to the song</button></div>` : ''}`);
}
const pickRows = q => { const r = findSongs(q, '', 'title'), row = s => `<button data-add="${s.id}"><span>${esc(s.title)}<br><small>${esc(s.artist || '')}</small></span><small>${esc(s.key)}</small></button>`; return r.map(row).join('') + (r.lyrics.length ? '<p class="mute">In the lyrics</p>' + r.lyrics.map(row).join('') : '') || '<p class="mute">No songs match.</p>'; };

// ---------- auto-scroll, pages and metronome ----------
let auto = null, wake = null;
// Holds the screen on while the song scrolls or the metronome runs, with one hold at a time so none is left behind.
async function keepAwake() {
  if (keepAwake.busy) return; keepAwake.busy = true;
  try {
    for (;;) {
      const want = !!auto || metro.on, has = !!wake && !wake.released; if (want === has) break;
      if (want) { wake = await navigator.wakeLock?.request('screen') || null; if (!wake) break; } else { const w = wake; wake = null; await w.release(); }
    }
  } catch { } keepAwake.busy = false;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
function stopScroll() { if (!auto) return; cancelAnimationFrame(auto.raf); auto = null; $('b-scroll')?.setAttribute('aria-pressed', 'false'); if ($('b-scroll')) $('b-scroll').textContent = 'Scroll'; keepAwake(); }
function startScroll() {
  const sc = $('scroller'); if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) sc.scrollTop = 0;
  auto = { y: sc.scrollTop, t: performance.now(), hold: false }; $('b-scroll').setAttribute('aria-pressed', 'true'); $('b-scroll').textContent = 'Stop'; keepAwake();
  const tick = now => { if (!auto) return; const dt = Math.min(100, now - auto.t); auto.t = now; if (glide) auto.y = sc.scrollTop; else if (!auto.hold) { auto.y += prefs.speed * 5 * dt / 1000; sc.scrollTop = auto.y; if (auto.y + sc.clientHeight >= sc.scrollHeight) return stopScroll(); } auto.raf = requestAnimationFrame(tick); };
  auto.raf = requestAnimationFrame(tick);
}
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { if (auto) { auto.hold = false; auto.y = $('scroller')?.scrollTop ?? 0; } });
function page(d) {
  const sc = $('scroller'), end = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
  if (glide?.sc === sc && (d > 0 ? glide.to >= sc.scrollHeight - sc.clientHeight - 4 : glide.to <= 2) && Math.sign(glide.to - glide.from) === d) return; // still on its way to the end, so this press can't turn to another song
  if (route.v === 'play') { if (d > 0 && end) return step(1); if (d < 0 && sc.scrollTop <= 2) return step(-1); }
  glideTo(sc, d);
}
// A pedal press moves the song up smoothly, so the eye can follow. Another press on the way carries it further; a touch stops it.
const GLIDES = [[3.2, 'Slow'], [1.8, 'Medium'], [.7, 'Fast'], [0, 'Instant']];
let glide = null;
function glideTo(sc, d) {
  const now = performance.now(), from = sc.scrollTop, max = sc.scrollHeight - sc.clientHeight, base = glide?.sc === sc && Math.sign(glide.to - glide.from) === d ? glide.to : from, to = Math.max(0, Math.min(max, base + d * sc.clientHeight * .8));
  if (glide) cancelAnimationFrame(glide.raf); glide = null; if (!prefs.glide) { sc.scrollTop = to; return; }
  const ms = 1000 * prefs.glide * Math.max(.35, Math.min(1.5, Math.abs(to - from) / (sc.clientHeight * .8))), g = glide = { sc, from, to };
  const tick = t => { if (glide !== g) return; const k = Math.min(1, Math.max(0, t - now) / ms); sc.scrollTop = from + (to - from) * (1 - Math.cos(Math.PI * k)) / 2; if (k < 1 && sc.isConnected) g.raf = requestAnimationFrame(tick); else glide = null; };
  g.raf = requestAnimationFrame(tick);
}
for (const t of ['pointerdown', 'wheel']) addEventListener(t, e => { if (glide && e.target.closest?.('#scroller')) { cancelAnimationFrame(glide.raf); glide = null; } }, { passive: true });
function step(d) { const n = route.n + d; if (route.v === 'play' && n >= 0 && n < sets.get(route.id).items.length) go(`play-${route.id}-${n}`); }
const metro = {
  on: false, bpm: 80, beats: 4, id: '', ac: null, taps: [],
  // One tap: always from the song's own tempo, unless it was set by hand since the song was opened.
  begin() {
    const t = current()?.song.tempo; if (this.mine !== this.id) this.bpm = t || 80; this.start(); if (prefs.follow) return this.listen();
    if (!this.known()) toast('This song has no saved tempo, so it’s starting at 80. Tap the arrow next to the tempo to set it.');
  },
  known() { return this.mine === this.id || !!current()?.song.tempo; },
  // The iPad's sound is on only while there are clicks to play.
  sound() {
    try { if (this.on && prefs.click && !this.ear) { this.ac ||= new (window.AudioContext || webkitAudioContext)(); this.ac.resume().catch(() => { }); } else if (this.ac?.state === 'running') this.ac.suspend().catch(() => { }); } catch { this.ac = null; }
  },
  start() { this.on = true; this.sound(); this.run_id = (this.run_id || 0) + 1; this.n = this.shift = 0; this.cur = -1; this.draw(); keepAwake(); this.next = performance.now() + 60; this.t = setInterval(() => this.run(), 25); },
  stop() { if (!this.on) return; this.on = false; clearInterval(this.t); this.deaf(); this.draw(); keepAwake(); this.sound(); },
  // The beat banner: the whole bar lights on every beat, in yellow on beat 1.
  draw() {
    const f = $('flash'); if (!f) return;
    f.hidden = !this.on; f.className = ''; $('b-metro').setAttribute('aria-pressed', this.on); $('b-metro').setAttribute('aria-label', this.on ? 'Stop metronome' : 'Start metronome'); $('b-metro').firstChild.innerHTML = ico(this.on ? I.stop : I.play);
    f.innerHTML = this.on ? `<button id="beats" data-act="one" aria-label="Make this beat 1">${Array.from({ length: this.beats }, (x, i) => `<b>${i + 1}</b>`).join('')}</button>${this.ear && current()?.song.tempo ? `<span id="f-song"><strong>${Math.round(current().song.tempo)}</strong><small>Song</small></span>` : ''}<button id="hear" data-act="hear" aria-pressed="${!!this.ear}" title="Listen to the band and follow its tempo">${this.ear ? '<strong id="f-bpm"></strong><small id="f-state"></small>' : 'Listen'}</button><button data-act="metrostop">Stop</button>` : '';
    this.show();
  },
  show() {
    if (!(Math.abs(this.seen - this.bpm) < .8)) this.seen = Math.round(this.bpm); // no flicker between two numbers
    const b = this.seen + ' bpm'; if ($('m-bpm')) $('m-bpm').textContent = b; if ($('v-bpm')) $('v-bpm').textContent = this.on || this.known() ? b : 'No tempo';
    if ($('f-bpm')) { $('f-bpm').textContent = this.heard || this.known() ? this.seen : '…'; $('f-state').textContent = !this.heard ? 'Listening' : this.ear.tracker.sure > .15 ? 'Following' : 'Holding'; }
  },
  // ---- listening: the microphone's sound is measured on this device and never kept
  async listen() {
    if (this.ear || this.asking) return; const id = this.id; let s; this.asking = true;
    if (!navigator.mediaDevices?.getUserMedia) return toast('The microphone isn’t available here. Check that Zamar may use it in Settings.');
    store.set('micask', Date.now());
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch (e) {
      this.asking = false; prefs.follow = false; savePrefs();
      setTimeout(() => store.set('micask', 0), 4000);
      return toast(e.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone isn’t available. If you just allowed it, tap Listen again.');
    }
    store.set('micask', 0); this.asking = false;
    const quit = () => s.getTracks().forEach(t => t.stop());
    if (!this.on || this.id !== id || !current()) return quit();
    try {
      const C = window.AudioContext || webkitAudioContext, ctx = new C(), src = ctx.createMediaStreamSource(s), node = ctx.createScriptProcessor(4096, 1, 1), tracker = new TempoTracker(ctx.sampleRate);
      tracker.reset(this.known() ? this.bpm : 0);
      node.onaudioprocess = e => { if (tracker.push(e.inputBuffer.getChannelData(0), performance.now())) this.follow(); };
      src.connect(node); node.connect(ctx.destination); ctx.resume();
      this.heard = false; this.off = 0; this.ear = { quit, ctx, node, src, tracker }; this.sound();
      s.getTracks()[0].onended = () => { if (this.ear?.quit === quit) { this.deaf(); this.draw(); toast('The microphone was turned off, so the metronome is keeping the last tempo.'); } };
      prefs.follow = true; savePrefs(); this.draw(); // the beat keeps going at the song's tempo until the band is heard
    } catch { quit(); this.deaf(); this.draw(); toast('Listening couldn’t start. Try again.'); }
  },
  deaf() { const e = this.ear; if (!e) return; this.ear = null; this.heard = false; e.node.onaudioprocess = null; e.src.disconnect(); e.node.disconnect(); e.quit(); e.ctx.close(); this.bpm = Math.round(this.bpm); this.sound(); },
  follow() {
    const k = this.ear?.tracker; if (!k) return;
    if (k.locked) {
      this.bpm = k.bpm; const p = 60000 / k.bpm, late = 25; let e = (k.beatAt - late - this.next) % p; if (e > p / 2) e -= p; if (e < -p / 2) e += p;
      if (!this.heard) { this.heard = true; if (!this.known()) { this.n = this.shift = 0; this.cur = -1; } this.next += e; while (this.next < performance.now()) this.next += p; }
      else if (k.sure > .15) { this.off = Math.abs(e) > p * .25 ? (this.off || 0) + 1 : 0; if (this.off >= 4) { this.next += e; this.off = 0; } else if (!this.off) this.next += e * .3; }
    }
    this.show();
  },
  // The player taps the banner on the first beat of a bar
  one() { if (!this.on || this.cur < 0) return; const early = performance.now() - this.at > 30000 / this.bpm; this.shift = this.cur + (early ? 1 : 0); if (!early) this.hit(0); },
  hit(i) {
    const f = $('flash'); if (!f || !$('beats')) return;
    [...$('beats').children].forEach((b, k) => b.classList.toggle('now', k === i));
    // Past 180 bpm a full-bar flash would exceed three a second, which can trigger seizures, so only the number moves.
    f.className = 'hit' + (i ? '' : ' one') + (this.bpm > 180 ? ' fast' : '');
    const id = this.hitId = (this.hitId || 0) + 1; setTimeout(() => { if (id === this.hitId) f.classList.remove('hit'); }, Math.min(200, 27000 / this.bpm));
  },
  run() {
    const now = performance.now(); if (now - this.next > 1000) this.next = now;
    if (this.ear && !this.heard && !this.known()) return;
    while (this.next < now + 100) {
      const wait = Math.max(0, this.next - now), n = this.n, one = (n - this.shift) % this.beats === 0, id = this.run_id;
      if (prefs.click && !this.ear && this.ac?.state === 'running') { const o = this.ac.createOscillator(), g = this.ac.createGain(), at = this.ac.currentTime + wait / 1000; o.frequency.value = one ? 1500 : 1000; g.gain.setValueAtTime(.35, at); g.gain.exponentialRampToValueAtTime(.001, at + .05); o.connect(g).connect(this.ac.destination); o.start(at); o.stop(at + .06); }
      setTimeout(() => { if (this.on && id === this.run_id) { this.cur = n; this.at = performance.now(); this.hit((((n - this.shift) % this.beats) + this.beats) % this.beats); } }, wait);
      this.n++; this.next += 60000 / this.bpm;
    }
  },
  set(b) { this.bpm = Math.max(30, Math.min(260, Math.round(b))); this.ear?.tracker.steer(this.bpm); this.show(); }
};

// ---------- practice ----------
// Each song can keep one link to its rehearsal recording. These pages were looked up ahead of time; a link saved on the song wins.
const MT = 'https://www.multitracks.com/songs/', PRACTICE = {
  'hark the herald': MT + 'Jeremy-Camp/Christmas-God-With-Us/Hark-The-Herald-Angels-Sing/rehearsalmix/',
  'savior of the world': MT + 'Mack-Brock/Savior-of-the-World/Savior-of-the-World/rehearsalmix/',
  'crowns down': MT + 'Gateway-Worship/Crowns-Down-(Live)/Crowns-Down/rehearsalmix/',
  'what a beautiful name': MT + 'Hillsong-Worship/Let-There-Be-Light/What-a-Beautiful-Name/rehearsalmix/'
};
const webLink = t => { try { const u = new URL((/https?:\/\/\S+/i.exec(t) || [/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t.trim()) ? 'https://' + t.trim() : ''])[0]); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
// MultiTracks' search leads to a song's sales page; its practice page is the same address ending in rehearsalmix.
const practicePage = u => { try { const x = new URL(u), m = /(^|\.)multitracks\.com$/.test(x.hostname) && /^\/songs\/[^/]+\/[^/]+\/(?!(?:rehearsalmix|multitracks|overview|propresenter)(?:\/|$))[^/]+(?=\/|$)/i.exec(x.pathname); return m ? x.origin + m[0] + '/rehearsalmix/' : u; } catch { return u; } };
// A link saved by hand comes first, then the one attached to the song in Planning Center, for this setlist or the newest one that has it.
const planLink = (s, it) => it?.practice || sortedSets().flatMap(x => x.items || []).find(x => x.sid === s.id && x.practice)?.practice;
function practiceLink(s, it) { const p = planLink(s, it), own = webLink(s.practice || ''), found = PRACTICE[s.title.trim().toLowerCase()] || ''; return practicePage(own || p?.kind === 'mt' && webLink(p.url) || found || webLink(p?.url || '')); }
function drawPractice(c) {
  const a = $('b-prac'), url = practiceLink(c.song, c.item); if (!a) return;
  if (url && !partsOf(c) && !unknown(c)) a.href = url; else a.removeAttribute('href');
  if (player.ctx && player.ctx !== c.ctx) player.close();
}
// The recordings Planning Center has for this song, from this setlist or the newest one that has them.
function partsOf(c) { const it = c.item?.parts?.length ? c.item : sortedSets().flatMap(x => x.items || []).find(x => x.sid === c.song.id && x.parts?.length); return !linked() ? null : it ? { list: it.parts, key: it.pkey } : looked.get(c.song.id + c.key) || null; }
// Songs that were never scheduled are looked up in the church's Planning Center library when Practice is tapped.
const linked = () => !!window.Planning?.on && !Planning.get().lost, looked = new Map();
function sameSong(s) {
  const full = t => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), used = new Set(sortedSets().flatMap(x => x.items || []).filter(i => i.sid === s.id && i.psong).map(i => i.psong)); if (/^pc\d+$/.test(s.id)) used.add(s.id.slice(2));
  return list => list.map(x => ({ ...x, n: used.has(x.id) ? 9 : s.ccli && x.ccli === String(s.ccli) ? 6 : !plain(s.title) || plain(x.title) !== plain(s.title) ? 0 : full(x.title) === full(s.title) ? 3 : 1 })).filter(x => x.n).sort((a, b) => b.n - a.n);
}
// Worth a look unless it was already looked up, or the plan it came from has only a link for it.
const unknown = c => linked() && !looked.has(c.song.id + c.key) && !(c.item?.parts && practiceLink(c.song, c.item));
let looking = '';
async function lookUp(c) {
  const id = c.song.id + c.key, b = $('b-prac'); if (looking === id) return; looking = id; if (b) b.textContent = 'Looking…'; let r = null, bad = '';
  try { r = await Planning.find(sameSong(c.song), { who: words(c.song.artist), key: c.key }); looked.set(id, r); } catch (e) { bad = e.code; }
  if (looking === id) looking = ''; if ($('b-prac')) $('b-prac').textContent = 'Practice';
  const now = current(); if (!now || now.ctx !== c.ctx || now.key !== c.key || pen || $('sheet').open) return; drawPractice(now);
  if (r) return player.open(now);
  const link = practiceLink(now.song, now.item), why = bad === 'offline' ? 'Planning Center didn’t answer. Check the internet and try again.' : bad === 'signin' ? 'Planning Center needs you to sign in again. Go to Setlists, then Planning Center.' : 'Your church has no recordings of this song in Planning Center.';
  if (!link && !bad) { practiceSheet(); return toast(why); }
  sheet('Practice', now.song.title, `<p>${why}</p>${link ? `<div class="row"><a class="btn solid" target="_blank" rel="noopener" href="${esc(link)}">Open the practice page</a></div>` : ''}`);
}
// Plays a recording under the chart, so the music and the words are on screen together.
const player = {
  ctx: '', el: null, list: [], n: 0, a: null, b: null, tries: 0, job: 0,
  open(c) {
    const p = partsOf(c); this.close(); this.ctx = c.ctx; this.list = p.list; this.key = p.key; this.src = p.from || ''; this.link = practiceLink(c.song, c.item);
    const last = store.get('part', ''), own = this.list.findIndex(x => /acoustic|\bAG\b/i.test(x.name)); this.n = Math.max(0, last ? this.list.findIndex(x => x.name === last) : own);
    const el = this.el = new Audio(); el.preload = 'auto'; el.preservesPitch = el.webkitPreservesPitch = true;
    for (const t of ['play', 'pause', 'timeupdate', 'durationchange', 'waiting', 'playing', 'canplay', 'ended']) el.addEventListener(t, () => { if (this.el === el) this.draw(t); });
    el.addEventListener('error', () => { if (this.el === el && el.getAttribute('src')) this.failed(); });
    $('player').hidden = false;
    $('player').innerHTML = `<div class="r"><button id="pl-go" data-act="plgo" aria-label="Play">${ico(I.play)}</button><select id="pl-part" aria-label="Which recording">${this.list.map((x, i) => `<option value="${i}" ${i === this.n ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button data-act="plback" aria-label="Back 5 seconds">−5s</button><button id="pl-loop" data-act="plloop" aria-pressed="false">Loop</button><button id="pl-rate" data-act="plrate" aria-label="Speed">100%</button><button class="icon" data-act="plclose" aria-label="Close player">${ico(I.x)}</button></div>
      <div class="r"><span id="pl-at">0:00</span><input id="pl-bar" type="range" min="0" max="1000" value="0" aria-label="Place in the song"><span id="pl-end"></span></div><p id="pl-msg" role="status"></p>`;
    $('pl-part').onchange = e => { this.n = +e.target.value; store.set('part', this.list[this.n].name); this.tries = 0; this.load(!el.paused); };
    $('pl-bar').oninput = e => { if (el.duration) el.currentTime = e.target.value / 1000 * el.duration; };
    this.tries = 0; this.load(false);
  },
  say(html) { if ($('pl-msg')) { $('pl-msg').innerHTML = html; $('pl-msg').hidden = !html; } },
  async load(play, at = this.el.currentTime || 0) {
    const el = this.el, job = ++this.job; this.ready = false; el.pause(); this.say('Getting the recording…'); $('pl-go').disabled = true; let url;
    try { url = await Planning.listen(this.list[this.n]); } catch (e) { if (job === this.job) this.stuck(e.code === 'offline' ? 'The recording needs the internet.' : e.code === 'signin' ? 'Planning Center needs you to sign in again. Go to Setlists, then Planning Center.' : 'Planning Center wouldn’t open this recording.'); return; }
    if (job !== this.job || this.el !== el) return; this.from = new URL(url).hostname;
    el.src = url; el.defaultPlaybackRate = el.playbackRate = this.rate || 1; $('pl-go').disabled = false;
    if (at) el.addEventListener('loadedmetadata', () => { el.currentTime = Math.min(at, el.duration || at); }, { once: true });
    this.say(this.key && this.key !== current()?.key ? `This recording is in ${esc(this.key)}. Your chart is in ${esc(current()?.key)}.` : this.src ? `From Planning Center: ${esc(this.src)}` : '');
    if (play) el.play().catch(() => { }); else el.load();
  },
  failed() { if (this.ready && this.tries++ < 1) return this.load(true); this.stuck(`This one doesn’t play inside Zamar (${esc(this.from)}).`); }, // an address can run out part way through
  stuck(t) { $('pl-go') && ($('pl-go').disabled = true); this.say(`${t} Try another part${this.link ? `, or <a target="_blank" rel="noopener" href="${esc(this.link)}">open the practice page</a>` : ''}.`); },
  draw(t) {
    const el = this.el, f = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; if (!$('pl-go')) return;
    if (t === 'canplay') this.ready = true;
    if (this.b !== null && !el.paused && (el.currentTime >= this.b || el.currentTime < this.a - .5)) el.currentTime = this.a;
    if (t === 'ended' && this.b !== null) { el.currentTime = this.a; el.play().catch(() => { }); }
    if (t !== 'timeupdate') { $('pl-go').innerHTML = ico(el.paused ? I.play : 'M7 5h4v14H7zM13 5h4v14h-4z'); $('pl-go').setAttribute('aria-label', el.paused ? 'Play' : 'Pause'); }
    $('pl-at').textContent = f(el.currentTime); if (isFinite(el.duration)) { $('pl-end').textContent = f(el.duration); if (document.activeElement !== $('pl-bar') || !el.paused) $('pl-bar').value = el.currentTime / el.duration * 1000; }
  },
  go() { const el = this.el; if (el.paused) el.play().catch(() => { }); else el.pause(); },
  loop() {
    const t = this.el.currentTime, b = $('pl-loop');
    if (this.a === null) { this.a = t; b.textContent = 'Set end'; toast('Loop starts here. Tap Set end where it should stop.'); }
    else if (this.b === null) { if (t < this.a + 1) return toast('Play a little further first, then tap Set end.'); this.b = t; b.textContent = 'Looping'; b.setAttribute('aria-pressed', 'true'); this.el.currentTime = this.a; }
    else { this.a = this.b = null; b.textContent = 'Loop'; b.setAttribute('aria-pressed', 'false'); }
  },
  speed() { const s = [1, .9, .8, .7, .6, .5]; this.rate = s[(s.indexOf(this.rate || 1) + 1) % s.length]; this.el.playbackRate = this.el.defaultPlaybackRate = this.rate; $('pl-rate').textContent = Math.round(this.rate * 100) + '%'; },
  close() { this.job++; const el = this.el; this.el = null; this.ctx = ''; this.a = this.b = null; this.rate = 1; if (el) { el.pause(); el.removeAttribute('src'); el.load(); } if ($('player')) { $('player').hidden = true; $('player').innerHTML = ''; } }
};
addEventListener('hashchange', () => { if (player.ctx && current()?.ctx !== player.ctx) player.close(); });
function practiceSheet() {
  const c = current(), s = c.song, url = practiceLink(s, c.item);
  sheet('Practice link', s.title, `<p class="mute">Tap Search MultiTracks, open this song, copy its address, and paste it here. Zamar takes you to its practice page from then on.</p>
  <label>Link<input id="p-link" type="url" inputmode="url" autocapitalize="off" autocomplete="off" placeholder="https://www.multitracks.com/songs/…" value="${esc(url)}"></label>
  <div class="row"><button class="solid" data-act="savepractice">Save link</button><a class="btn" target="_blank" rel="noopener" href="${esc(MT + '?s=' + encodeURIComponent(s.title.replace(/\s*\(.*?\)/g, '')))}">Search MultiTracks</a></div>`);
}

// ---------- accepted plans from Planning Center ----------
const PL = window.Planning, plans = { busy: false, last: 0, news: [] };
const words = t => new Set((t || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2 && !['and', 'the', 'worship', 'music', 'feat'].includes(w)));
// The songbook's own copy of a Planning Center song: the one used for it before, or the best match by title, artist and CCLI number.
function ownSong(x) {
  const a = x.song.attributes, id = x.song.id, used = sortedSets().flatMap(s => s.items || []).find(i => i.psong === id && songs.has(i.sid)); if (used) return songs.get(used.sid);
  const full = t => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), title = a.title || x.title, who = words([a.author, x.arr.attributes.name, ...(title.match(/\([^)]*\)/g) || [])].join(' '));
  let best = null, top = 0;
  for (const s of songs.values()) {
    const same = a.ccli_number && String(s.ccli) === String(a.ccli_number); if (!same && plain(s.title) !== plain(title)) continue;
    const n = 1 + (M.chordsOf(s.body).length ? 8 : 0) + (s.ink ? 4 : 0) + (same ? 6 : 0) + ([...words(s.artist)].some(w => who.has(w)) ? 6 : 0) + (full(s.title) === full(title) ? 3 : 0) + (s.id === 'pc' + id ? 1 : 0);
    if (n > top) { top = n; best = s; }
  }
  return best;
}
// Turns one accepted plan into its setlist. A setlist already here keeps every choice made on it: keys, capo, added and removed songs.
function planSet(p, list) {
  const id = 'pcplan' + p.plan, old = sets.get(id), seen = new Set(old?.pc?.seen), sig = JSON.stringify(list.map(x => [x.id, x.song.id, x.sound])), fresh = [], taken = new Set();
  let items = list.map(x => {
    let was = old?.items.find(i => i.pci === x.id && i.psong === x.song.id), s = was && songs.get(was.sid) || !was && (ownSong(x) || fresh.find(f => f.id === 'pc' + x.song.id));
    if (!was && s) was = old?.items.find(i => !i.pci && i.sid === s.id && !taken.has(i.uid));
    if (was) { taken.add(was.uid); const moved = was.pkey && x.sound && was.pkey !== x.sound; return { ...was, ...(moved ? { key: x.sound, capo: s && x.sound === s.key ? s.capo || 0 : 0 } : {}), pci: x.id, psong: x.song.id, pkey: x.sound, ask: x.ask || '', practice: x.practice || was.practice || null, parts: x.parts?.length ? x.parts : was.parts || [] }; }
    if (seen.has(x.id) && old?.items.every(i => i.pci !== x.id)) return null; // taken off by hand
    if (!s) { s = { ...blank(), ...M.planningCenterSong(x.song, { data: [{ attributes: x.arr.attributes, relationships: { keys: { data: [{ id: x.key.id }] } } }], included: [{ type: 'Key', id: x.key.id, attributes: x.key.attributes }] }), id: 'pc' + x.song.id }; fresh.push(s); }
    const key = x.sound || s.key; return { uid: newId(), sid: s.id, title: s.title, key, capo: key === s.key ? s.capo || 0 : 0, pci: x.id, psong: x.song.id, pkey: x.sound, ask: x.ask || '', practice: x.practice || null, parts: x.parts || [] };
  }).filter(Boolean);
  if (old && old.pc?.sig === sig) items = old.items.map(i => items.find(n => n.uid === i.uid) || i); // same plan as before, so the order here stands
  else if (old) old.items.forEach((i, n) => { if (i.pci || taken.has(i.uid)) return; const at = items.findIndex(x => x.uid === old.items[n - 1]?.uid); items.splice(at < 0 && n ? items.length : at + 1, 0, i); });
  const set = { ...(old || { name: p.name }), date: p.date, items, pc: { sig, seen: [...new Set([...seen, ...list.map(x => x.id)])] } }; delete set.id;
  return { id, set, fresh, isNew: !old, changed: !old || JSON.stringify([old.date, old.items, old.pc]) !== JSON.stringify([set.date, set.items, set.pc]) };
}
async function syncPlans(asked) {
  if (!PL?.on || plans.busy || !loaded.songs || !loaded.sets || !db?.bulk) return;
  if (!asked && (pen || route.v === 'play' || ['new', 'edit'].includes(route.v) || !navigator.onLine || PL.get().lost || Date.now() - plans.last < 600000)) return; // never while playing, writing or editing
  plans.busy = true; plans.last = Date.now(); plans.news = []; planBar(); let bad = '', skipped = 0; const made = [], gone = store.get('plansdone', {});
  try {
    for (const p of await PL.accepted()) {
      if (gone[p.plan] && !sets.has('pcplan' + p.plan)) continue; // its setlist was deleted here on purpose
      let list; try { list = await PL.songsIn(p); } catch (e) { if (e.code !== 'denied') throw e; skipped++; continue; }
      if (!list.length) { plans.news.push(`${p.name}, ${fmtDate(p.date)}: no songs chosen yet`); continue; }
      if (pen || !asked && route.v === 'play') { plans.last = 0; break; }
      const r = planSet(p, list), now = Date.now(), none = r.set.items.filter(i => songs.has(i.sid) ? !practiceLink(songs.get(i.sid), i) : !i.practice).length;
      if (r.changed) { await db.bulk([...r.fresh.map(({ id, _hay, ...s }) => ['songs/' + id, { ...s, updated: now }]), ['sets/' + r.id, { ...r.set, updated: now }]]); made.push(r);
        const bare = r.fresh.filter(s => /^pc\d+$/.test(s.id) && !M.chordsOf(s.body).length); if (bare.length) { const mem = store.get('newsongs', {}); store.set('newsongs', { ...mem, wait: { ...mem.wait, ...Object.fromEntries(bare.map(s => [s.id.slice(2), now])) } }); } }
      gone[p.plan] = 1; store.set('plansdone', gone);
      plans.news.push(`${r.set.name}, ${fmtDate(p.date)}: ${r.set.items.length} ${r.set.items.length === 1 ? 'song' : 'songs'} ready${r.fresh.length ? `, ${r.fresh.length} new to Zamar` : ''}${none ? `, ${none} without a practice link` : ''}`);
    }
    if (pen || !asked && route.v === 'play') plans.last = 0; else await newSongs(asked).catch(e => { if (e.code !== 'denied') throw e; });
    if (skipped) plans.news.push(`${skipped === 1 ? 'One plan' : skipped + ' plans'} couldn’t be opened with your Planning Center login`);
    PL.note({ checked: Date.now() });
  } catch (e) { bad = planWhy(e); if (e.code === 'offline') plans.last = 0; }
  plans.busy = false; planBar(bad);
  const one = made.find(r => r.isNew) || made[0]; if (one && !$('p-plans')) toast(`${one.set.name}, ${fmtDate(one.set.date)} ${one.isNew ? 'is ready' : 'was updated'}.`, 'Open', () => go('set-' + one.id));
}
// A song with its words and chords taken from a ChartBuilder PDF.
const withChart = (x, r) => ({ ...x, body: r.body, typed: r.key, key: x.key && M.isMinor(x.key) === M.isMinor(r.key) ? x.key : r.key, tempo: x.tempo || Math.round(r.tempo) || '', time: r.time || x.time || '4/4', artist: x.artist || r.artist, copyright: x.copyright || r.copyright || '', notes: [x.notes, r.doubt].filter(Boolean).join(' · '), tags: (x.tags || []).filter(t => t !== 'Needs chords') });
// Songs the church adds to its library go into the setlist called New Songs. One taken off that setlist stays off.
async function newSongs(asked) {
  const mem = { since: Date.now() - 60 * 864e5, seen: [], wait: {}, pdf: {}, ...store.get('newsongs', {}) }, fresh = (await PL.added(mem.since)).filter(s => !mem.seen.includes(String(s.id))), out = [], adds = [], names = [];
  const make = (s, res) => { const { id, ...x } = { ...blank(), ...M.planningCenterSong(s, res) }; return x; };
  // The chart from a ChartBuilder PDF, for a song whose chords aren't typed in. A PDF that can't be read isn't tried again; one that can't be reached is, a day later.
  const fromPdf = async (id, title, x, res) => {
    if (!window.Chart || !PL.charts) return null; let shut = false;
    for (const f of (await PL.charts(id, res)).slice(0, 4)) {
      const was = mem.pdf[f.tag]; if (!asked && (was === 'no' + Chart.knows || Date.now() - was < 864e5)) continue;
      let data; try { data = await PL.file(f); } catch (e) { if (e.code === 'blocked' || e.code === 'denied') { mem.pdf[f.tag] = Date.now(); shut = true; continue; } throw e; }
      let r; try { r = await Chart.open(data); } catch { } if (!r?.chords) { mem.pdf[f.tag] = r === undefined ? Date.now() : 'no' + Chart.knows; continue; }
      delete mem.pdf[f.tag]; const y = withChart(x, r); if (!(res.included || []).some(k => k.attributes?.starting_key)) y.key = y.typed; return y;
    }
    if (shut) { const t = `${title} has a chart PDF that Zamar can’t open by itself. Save the PDF to Files, then use Import`; plans.news.push(t); if (!$('p-plans')) toast(t + '.'); }
    return null;
  };
  for (const s of fresh) {
    const id = String(s.id), res = await PL.versions(id), own = ownSong({ song: { id, attributes: s.attributes }, title: s.attributes.title, arr: { attributes: res.data[0]?.attributes || {} } }), now = Date.now();
    if (!own) { let x = make(s, res); if (!M.chordsOf(x.body).length) x = await fromPdf(id, x.title, x, res) || x; out.push(['songs/pc' + id, { ...x, updated: now }]); if (!M.chordsOf(x.body).length) mem.wait[id] = now; }
    adds.push({ uid: newId(), sid: own?.id || 'pc' + id, title: own?.title || s.attributes.title, psong: id }); mem.seen.push(id); names.push(s.attributes.title);
  }
  // A song that came without chords is looked at again for half a year, and filled in only if its words weren't changed here and nothing is handwritten on it.
  const bare = s => s && !M.chordsOf(s.body).length && !s.ink, today = new Date(Date.now() - 864e5).toLocaleDateString('sv');
  for (const set of sets.values()) if (set.date >= today) for (const i of set.items || []) if (i.psong && i.sid === 'pc' + i.psong && !mem.wait[i.psong] && bare(songs.get(i.sid))) mem.wait[i.psong] = Date.now();
  for (const [id, at] of Object.entries(mem.wait)) {
    if (fresh.some(s => String(s.id) === id)) continue; const s = songs.get('pc' + id); if (!bare(s) || Date.now() - at > 180 * 864e5) { delete mem.wait[id]; continue; }
    const res = await PL.versions(id); let x = make({ attributes: { title: s.title, author: s.artist, ccli_number: s.ccli, copyright: s.copyright } }, res), got = M.chordsOf(x.body).length;
    if (s.updated !== at) { const same = b => (b || '').replace(/\s+/g, ' ').trim(), was = same(x.body); if (s.body && !got && same(s.body) !== was) { delete mem.wait[id]; continue; } if (s.body && got) { delete mem.wait[id]; continue; } const { id: _, ...mine } = strip(s); x = { ...mine, body: x.body, typed: x.typed }; }
    if (!got) { const y = await fromPdf(id, s.title, x, res); if (y) { x = y; got = true; } } if (!got && (s.body || !x.body)) continue;
    const now = Date.now(); out.push(['songs/pc' + id, { ...strip(s), id: undefined, ...x, tags: [...(s.tags || []).filter(t => t !== 'Needs chords'), ...(got ? [] : ['Needs chords'])], updated: now }]); if (got) delete mem.wait[id]; else mem.wait[id] = now; plans.news.push(`${s.title} now has ${got ? 'chords' : 'words'}`);
  }
  for (const [, d] of out) delete d.id;
  if (pen || route.v === 'play') { plans.last = 0; return; } // came back to the stage meanwhile; next time will do
  if (adds.length) {
    const old = sortedSets().find(x => /^new songs?$/i.test((x.name || '').trim())), { id = newId(), ...set } = old || { name: 'New Songs', date: '', items: [] }, items = set.items || [], more = adds.filter(a => !items.some(i => i.sid === a.sid));
    if (more.length) { out.push(['sets/' + id, { ...set, items: [...items, ...more], updated: Date.now() }]); plans.news.push(`${names.join(', ')} added to ${set.name}`); }
    if (more.length && !$('p-plans')) toast(more.length === 1 ? `${more[0].title} was added to ${set.name}.` : `${more.length} songs were added to ${set.name}.`, 'Open', () => go('set-' + id));
  }
  if (out.length) await db.bulk(out);
  store.set('newsongs', mem);
}
const planWhy = e => ({ offline: 'Planning Center couldn’t be reached. Check the internet and try again.', client: 'Planning Center didn’t accept that Client ID. Check that you copied all of it, and that the application type is Public.', declined: 'You didn’t give Zamar permission, so nothing was connected.', signin: 'Planning Center needs you to sign in again.', denied: 'Your Planning Center login can’t open your schedule.' }[e?.code] || (e?.code ? why(e) : 'Something went wrong. Try again.'));
function planBar(bad) {
  const el = $('p-plans'); if (!el) return; const at = PL.get().checked;
  el.innerHTML = plans.busy ? 'Checking your schedule…' : (bad ? `<b>${esc(bad)}</b><br>` : plans.news.length ? plans.news.map(esc).join('<br>') + '<br>' : at ? 'No accepted plans are coming up.<br>' : '') + (at ? `<small>Last checked ${esc(new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</small>` : '');
}
function planSheet(bad, code) {
  const me = PL.get();
  if (code) return sheet('Almost connected', '', `<p>You’re signed in to Planning Center. Copy this code, open Zamar from your home screen, tap <b>Setlists</b>, then <b>Planning Center</b>, and paste it there.</p><textarea id="copybox" rows="3" readonly>${esc(code)}</textarea><div class="row"><button class="solid" data-act="plancopy">Copy code</button></div>`);
  if (PL.on && !me.lost) { sheet('Planning Center', 'Connected', `<p>When you accept an invite, Zamar makes its setlist and practice links the next time you open the app with internet. Songs your church adds to its library go into your New Songs setlist.</p><p id="p-plans" role="status"></p><div class="row"><button class="solid" data-act="plancheck">Check now</button><button data-act="planleave">Disconnect</button></div>`); return planBar(bad); }
  sheet('Planning Center', me.lost ? 'Sign in again' : 'Not connected', `${bad ? `<p><b>${esc(bad)}</b></p>` : ''}<p>Connect once, and each plan you accept becomes a setlist here. Zamar only reads your schedule and songs. Your sign-in stays on this device.</p>
  <label>Client ID<input id="p-client" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" value="${esc(me.id || '')}"></label><div class="row"><button class="solid" data-act="planjoin">Sign in to Planning Center</button></div>
  ${me.pend ? `<label>Code, if you were given one<input id="p-code" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></label><div class="row"><button data-act="plancode">Use code</button></div>` : ''}
  <p class="mute">The Client ID comes from Planning Center’s developer page. When it asks for a redirect or callback address, use:<br><b style="user-select:all;-webkit-user-select:all">${esc(PL.home)}</b></p>`);
}
async function planLanding() {
  if (!PL) return; let r; try { r = await PL.landing(); } catch (e) { return planSheet(planWhy(e)); }
  if (r?.code) return planSheet('', r.code); if (r) { go('sets'); planSheet(); for (let i = 0; i < 40 && !(loaded.songs && loaded.sets); i++) await new Promise(ok => setTimeout(ok, 250)); return syncPlans(true); }
  setTimeout(syncPlans, 2500);
}
if (PL) { document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(syncPlans, 1500); }); addEventListener('online', () => setTimeout(syncPlans, 1500)); addEventListener('hashchange', () => setTimeout(syncPlans, 1500)); }

// ---------- import and backup ----------
// A tempo file ({ songId: [bpm, time] }) fills in songs that have no tempo and touches nothing else.
async function addTempos(list) {
  const out = []; let kept = 0;
  for (const [id, [b, t]] of Object.entries(list || {})) {
    const s = songs.get(id); if (!s || !(b >= 30 && b <= 260)) continue; if (+s.tempo) { kept++; continue; }
    const { id: _, _hay, ...song } = s; out.push(['songs/' + id, { ...song, tempo: Math.round(b), time: t && (!s.time || s.time === '4/4') ? t : s.time, updated: Date.now() }]);
  }
  if (out.length) try { if (db.bulk) await db.bulk(out); else for (const [p, d] of out) await write(p, 'set', d); } catch (e) { return toast('The tempos were not added. ' + why(e).replace(/^Not saved\. /, '')); }
  go('songs'); sheet(out.length ? 'Tempos added' : 'No tempos to add', '', `<p>${out.length ? `${out.length} ${out.length === 1 ? 'song now has a tempo' : 'songs now have a tempo'}. ` : ''}${kept ? `${kept} already had one and ${kept === 1 ? 'was' : 'were'} left alone. ` : ''}Nothing else was changed.</p><div class="row"><button class="solid" data-act="close">Done</button></div>`);
}
async function importFiles(files) {
  if (!canSave()) return;
  if (!loaded.songs) { toast('Your songbook is still opening. Try again in a moment.'); return; }
  let added = 0, same = 0, other = 0, whole = false; const bad = [], jobs = [], pages = []; let filled = 0, words = 0, last = '';
  for (const f of files) {
    try {
      if (window.Chart && (/\.pdf$/i.test(f.name) || f.type === 'application/pdf')) {
        toast('Reading the PDF…'); const r = await Chart.open(await f.arrayBuffer()); if (!r) throw 0; if (!r.chords) { words++; continue; }
        // A song that is here without chords gets them, unless something was written on it. Any other song is left alone and the PDF becomes its own song.
        const all = [...songs.values()], t = plain(r.title), kin = all.filter(s => plain(s.title) === t), bare = kin.filter(s => !M.chordsOf(s.body).length && !s.ink && !s.stickies?.length && !jobs.some(j => j[1] === s.id));
        const twin = kin.find(s => s.body === r.body) || jobs.find(j => j[2].title === r.title && j[2].body === r.body)?.[2]; if (twin) { same++; continue; }
        const old = bare.find(s => /^pc/.test(s.id)) || bare[0]; last = old?.id || newId();
        if (old) { const x = withChart(strip(old), r); if (old.key === 'C' && old.typed === 'C') x.key = r.key; delete x.id; jobs.push(['songs', last, x]); filled++; }
        else jobs.push(['songs', last, withChart({ ...blank(), title: r.title || f.name.replace(/\.pdf$/i, '') }, r)]);
        continue;
      }
      const text = await f.text();
      if (/\.json$/i.test(f.name)) {
        const j = JSON.parse(text); if (j.app === 'zamar-tempos') return addTempos(j.tempos); if (j.app !== 'worship-songbook') throw 0;
        for (const x of j.ink || []) if (/^[a-z0-9]+$/.test(x.id) && Array.isArray(x.ink) && !(await db.has('ink/' + x.id))) { const { id, ...d } = x; pages.push(['ink/' + id, d]); }
        // Handwriting for songs already here is never swapped in by itself; a different page goes to that song's earlier versions.
        const has = new Set((j.songs || []).map(x => x.id).filter(id => songs.has(id))), fresh = new Set(pages.map(p => p[0].slice(4)));
        for (const x of j.old || []) if (/^[a-z0-9]+$/.test(x.id) && Array.isArray(x.list) && !has.has(x.id) && !songs.has(x.id)) pages.push(['inkold/' + x.id, { list: x.list }]);
        for (const x of j.songs || []) if (has.has(x.id) && x.ink && fresh.has(x.ink) && x.ink !== songs.get(x.id).ink) { const d = pages.find(p => p[0] === 'ink/' + x.ink)?.[1]; if (seen(d)) { pages.push(['inkold/' + x.id, keepOld(await earlier(x.id), d)]); other++; } }
        whole = true;
        for (const [kind, map] of [['songs', songs], ['sets', sets]]) for (const x of j[kind] || []) { if (!/^[a-z0-9]+$/.test(x.id)) continue; if (map.has(x.id)) same++; else jobs.push([kind, x.id, x]); }
      } else {
        if (text.includes('\0') || /^%PDF|^PK/.test(text)) throw 0;
        const s = M.extract(text, f.name); if (!s.body.trim()) throw 0;
        if ([...songs.values(), ...jobs.map(j => j[2])].some(x => x.title === s.title && x.body === s.body)) same++; else jobs.push(['songs', newId(), { ...s, time: s.time || '4/4' }]);
      }
    } catch { bad.push(f.name); }
  }
  if (whole) {
    toast('Saving your songs on this device…'); ZamarLocal.protect();
    const n = k => jobs.filter(j => j[0] === k).length, many = (x, w) => x ? `${x} ${w}${x === 1 ? '' : 's'}` : '', fresh = !songs.size;
    try { await db.bulk([...pages, ...jobs.map(([kind, id, { id: _, _hay, ...x }]) => [kind + '/' + id, kind === 'songs' ? { ...blank(), ...x, title: String(x.title || 'Untitled'), body: String(x.body || '') } : { ...x, name: String(x.name || 'Setlist'), items: Array.isArray(x.items) ? x.items : [] }])]); }
    catch (e) { return toast('Nothing was added. ' + why(e).replace(/^Not saved\. /, '')); }
    if (fresh) ZamarLocal.backed();
    const got = [many(n('songs'), 'song'), many(n('sets'), 'setlist'), many(pages.filter(p => p[0].startsWith('ink/')).length - other, 'handwriting page')].filter(Boolean);
    go('songs'); return sheet(got.length ? 'Your songs are on this device' : other ? 'Different handwriting found' : 'Nothing new to add', '', `<p>${got.length ? 'Added ' + got.join(', ') + '.' : other ? '' : 'Everything in that file is already here.'}${same ? ` ${same} already here were left as they are.` : ''}${other ? ` The file has different handwriting for ${many(other, 'song')} you already have. Yours was not changed. To see the other, open the song, tap the three dots, then Earlier handwriting.` : ''}${bad.length ? ' Couldn’t read ' + esc(bad.join(', ')) + '.' : ''}</p>`);
  }
  for (const [kind, id, x] of jobs) { if (jobs.length > 3) toast(`Adding ${added + 1} of ${jobs.length}…`); if (!await put(kind, id, x, true)) { toast(`Stopped after ${added} of ${jobs.length}. The rest were not saved. Import the files again to finish.`); return; } added++; }
  if (jobs.length === 1 && last) { go('song-' + last); return toast(filled ? 'The chords were added to this song.' : 'Song added.'); }
  go('songs'); toast([words && 'That PDF has only the words. Choose the one called Chord Chart.', filled && `${filled} given chords.`, `Added ${added - filled}.`, same && `${same} already here.`, bad.length && `Couldn’t read ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? ' and ' + (bad.length - 3) + ' more' : ''}.`].filter(Boolean).join(' '));
}
const strip = ({ _hay, ...x }) => x;
async function backup() {
  if (pen) { await endWrite(); if (pen) return; }
  // A backup without the handwriting would be a trap, so it is all there or there is no file.
  const need = [...new Set([...songs.values()].map(s => s.ink).filter(Boolean))], ink = [];
  if (need.length) {
    toast('Gathering your songs and handwriting…');
    for (let i = 0; i < need.length; i += 8) {
      need.slice(i, i + 8).forEach(k => { inkBad.delete(k); getInk(k); }); await Promise.all(need.slice(i, i + 8).map(k => inkWait.get(k)));
    }
    for (const k of need) { const d = inks.get(k); if (!d) return toast('No backup was made, because some handwriting could not be read. Close Zamar, open it again and retry.'); ink.push({ ...d, id: k }); }
  }
  let old = []; try { old = (await Promise.all([...songs.keys()].map(async id => ({ id, list: await earlier(id) })))).filter(x => x.list.length); } catch { return toast('No backup was made, because some earlier handwriting could not be read. Close Zamar, open it again and retry.'); }
  const data = JSON.stringify({ app: 'worship-songbook', version: 1, songs: [...songs.values()].map(strip), sets: [...sets.values()], ink, old });
  if (!songs.size) return toast('There are no songs to back up yet.');
  $('toast').hidden = true; const name = `zamar-${today()}.json`;
  sheet('Your backup is ready', '', `<p>${songs.size} songs, ${sets.size} setlists and ${ink.length} handwriting pages. Choose <b>Save to Files</b>, then a folder such as iCloud Drive or Dropbox, so you have it if anything happens to this iPad.</p><div class="row"><button class="solid" id="b-save">Save backup</button></div>`);
  $('b-save').onclick = async () => { if (await ZamarLocal.save(name, data)) { ZamarLocal.backed(); closeSheet(); toast('Check that the backup is in the folder you chose.'); } }; return;
  try { await dl.save({ filename: `zamar-${today()}.json`, data }); toast('Backup saved. Use Import to bring it back.'); } catch (e) { if (e?.code !== 'declined') toast('The backup could not be saved here. Try from a computer.'); }
}
const HYMNS = [
  { title: 'Amazing Grace', artist: 'John Newton', typed: 'G', key: 'G', capo: 0, tempo: 84, time: '3/4', tags: ['Hymn', 'Grace'], order: 'V1, V2, V3', copyright: 'Public domain', body: 'Verse 1:\nA[G]mazing grace! How [C]sweet the [G]sound\nThat saved a wretch like [D]me\nI [G]once was lost, but [C]now am [G]found\nWas [Em]blind, but [D]now I [G]see\n\nVerse 2:\n’Twas [G]grace that taught my [C]heart to [G]fear\nAnd grace my fears re[D]lieved\nHow [G]precious did that [C]grace ap[G]pear\nThe [Em]hour I [D]first be[G]lieved\n\nVerse 3:\nThrough [G]many dangers, [C]toils and [G]snares\nI have already [D]come\n’Tis [G]grace hath brought me [C]safe thus [G]far\nAnd [Em]grace will [D]lead me [G]home' },
  { title: 'Come Thou Fount', artist: 'Robert Robinson', typed: 'D', key: 'D', capo: 0, tempo: 92, time: '3/4', tags: ['Hymn', 'Praise'], order: 'V1, V2', copyright: 'Public domain', body: 'Verse 1:\n[D]Come, Thou Fount of [A]every [D]blessing\nTune my [G]heart to [A]sing Thy [D]grace\nStreams of mercy, [A]never [D]ceasing\nCall for [G]songs of [A]loudest [D]praise\nTeach me [A]some me[Bm]lodious [G]sonnet\n[D]Sung by [A]flaming [Bm]tongues a[G]bove\n[D]Praise the mount! I’m [A]fixed up[D]on it\nMount of [G]Thy re[A]deeming [D]love\n\nVerse 2:\n[D]O to grace how [A]great a [D]debtor\nDaily [G]I’m con[A]strained to [D]be\nLet Thy goodness, [A]like a [D]fetter\nBind my [G]wandering [A]heart to [D]Thee\nProne to [A]wander, [Bm]Lord, I [G]feel it\n[D]Prone to [A]leave the [Bm]God I [G]love\n[D]Here’s my heart, O [A]take and [D]seal it\nSeal it [G]for Thy [A]courts a[D]bove' },
  { title: 'Holy, Holy, Holy', artist: 'Reginald Heber', typed: 'D', key: 'D', capo: 0, tempo: 88, time: '4/4', tags: ['Hymn', 'Holiness'], order: '', copyright: 'Public domain', body: 'Verse 1:\n[D]Holy, [Bm]holy, [A]ho[D]ly! [G]Lord God Al[D]mighty!\n[A]Early in the [Bm]morning our [E]song shall rise to [A]Thee\n[D]Holy, [Bm]holy, [A]ho[D]ly! [G]Merciful and [D]mighty!\n[Bm]God in three [D]Persons, [G]blessed [A]Trini[D]ty!' }];

// ---------- Planning Center ----------
const PC = 'Planning Center', pco = { list: null, sel: new Set(), q: '', when: 'year', busy: false, stop: false };
let mcp;
async function pcoCall(tool, input) {
  mcp ||= await window.claude?.use('mcp').catch(() => null); if (!mcp) throw { code: 'not_granted' };
  for (let i = 0; ; i++) {
    try { const r = await mcp.callTool(PC, tool, input, { cache: false }), p = r.payload; const v = typeof p === 'string' ? JSON.parse(p) : p; if (!Array.isArray(v?.data)) throw { code: 'upstream_error' }; return v; }
    catch (e) { if (e?.retryable && i < 2) await new Promise(r => setTimeout(r, Math.min(e.retryAfterMs || 1500 * (i + 1), 20000) + Math.random() * 400)); else throw e; }
  }
}
function pcoWhy(e) {
  return { needs_reauth: 'Planning Center needs you to sign in again. Reconnect it in Claude’s connector settings, then try again.', server_not_connected: 'Planning Center isn’t connected to your Claude account. Connect it in Claude’s connector settings, then try again.',
    approval_required: 'Planning Center needs your approval. Try again and choose Allow.', not_in_manifest: 'This page isn’t allowed to use Planning Center. Allow it when asked, or reload the page and try again.', consent_required: 'This page isn’t allowed to use Planning Center yet. Try again and choose Allow.',
    blocked_by_policy: 'Planning Center’s song tools are turned off for your account.', tool_error: 'Planning Center refused the request. Your login may not have access to songs.',
    not_granted: 'Planning Center can’t be reached in this view. Open the songbook in a web browser signed in to claude.ai.', capability_disabled: 'Planning Center can’t be reached in this view. Open the songbook in a web browser signed in to claude.ai.', held_export: 'Planning Center can’t be reached in this view.' }[e?.code] || 'Planning Center didn’t answer. Wait a moment and try again.';
}
async function openPco() {
  if (!canSave()) return; if (!loaded.songs) return toast('Your songbook is still opening. Try again in a moment.');
  if (pco.busy) return drawPcoSheet();
  sheet('Planning Center', '', '<p id="pcomsg" role="status">Reading your song library…</p>');
  try {
    if (!pco.list) {
      const out = []; let after;
      do { const r = await pcoCall('services_songs', { per_page: 100, order_by: 'title', hidden: false, output_fields: ['id', 'title', 'author', 'copyright', 'ccli_number', 'themes', 'last_scheduled_at'], ...(after ? { page_after: after } : {}) }); out.push(...r.data); after = r.has_more && r.next_page_token; if ($('pcomsg')) $('pcomsg').textContent = `Reading your song library… ${out.length} of ${r.meta?.total_count || '?'}`; } while (after);
      pco.list = out.filter(s => /^\d+$/.test(s.id));
    }
    if ($('pcomsg')) drawPcoSheet();
  } catch (e) { if ($('pcomsg')) { $('pcomsg').textContent = pcoWhy(e); $('pcomsg').insertAdjacentHTML('afterend', '<button data-act="pco">Try again</button>'); } }
}
const plain = t => (t || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
let have = null; // songs already here from elsewhere, by CCLI number and by title
const index = () => { have = { ccli: new Map(), title: new Set() }; for (const x of songs.values()) { if (x.ccli) have.ccli.set(String(x.ccli), x); if (!x.id.startsWith('pc')) have.title.add(plain(x.title)); } };
const here = s => songs.get('pc' + s.id) || s.attributes.ccli_number && have.ccli.get(String(s.attributes.ccli_number));
const twin = s => !here(s) && have.title.has(plain(s.attributes.title));
const pcoDone = s => { const x = here(s); return x && M.chordsOf(x.body).length > 0; };
function pcoShown() {
  if (!have) index();
  const w = pco.q.toLowerCase().split(/\s+/).filter(Boolean), cut = Date.now() - 366 * 864e5;
  return pco.list.filter(s => !pcoDone(s) && (pco.when === 'all' || !twin(s)) && (pco.when !== 'year' || Date.parse(s.attributes.last_scheduled_at) > cut) && (pco.when !== 'new' || !here(s)) && w.every(x => (s.attributes.title + ' ' + (s.attributes.author || '')).toLowerCase().includes(x)));
}
function drawPcoSheet() {
  index();
  sheet('Planning Center', `${pco.list.length} songs in your church’s library`, `<input id="pcoq" type="search" placeholder="Search title or author" aria-label="Search Planning Center songs"><select id="pcowhen" aria-label="Which songs to show"><option value="year">Used in the last 12 months</option><option value="all">All songs</option><option value="new">Not in my songbook yet</option></select>
    <div class="row"><span class="grow" id="pcocount" role="status"></span><button data-act="pcoall" id="pcoall"></button></div><div id="pcolist"></div><div id="pcobar"></div>`);
  $('pcoq').value = pco.q; $('pcowhen').value = pco.when; $('pcoq').oninput = e => { pco.q = e.target.value; drawPco(); }; $('pcowhen').onchange = e => { pco.when = e.target.value; drawPco(); };
  $('pcolist').onchange = e => { e.target.checked ? pco.sel.add(e.target.value) : pco.sel.delete(e.target.value); pcoBar(); }; drawPco();
}
function drawPco() {
  if (!$('pcolist')) return; const l = pcoShown();
  $('pcolist').innerHTML = l.map(s => `<label><input type="checkbox" value="${esc(s.id)}" ${pco.sel.has(s.id) ? 'checked' : ''}><span>${esc(s.attributes.title)}<small>${esc([here(s) ? 'In your songbook without chords' : twin(s) && 'You have a song with this title', s.attributes.author].filter(Boolean).join(' · '))}</small></span></label>`).join('') || '<p class="mute">Nothing left to import here.</p>';
  pcoBar();
}
function pcoBar(msg) {
  if (!$('pcobar')) return; const l = pcoShown(), n = pco.sel.size;
  $('pcocount').textContent = `${l.length} shown, ${n} selected`; $('pcoall').textContent = l.length && l.every(x => pco.sel.has(x.id)) ? 'Clear these' : 'Select these'; $('pcoall').disabled = pco.busy || !l.length;
  $('pcobar').innerHTML = pco.busy ? `<p role="status">${esc(msg || 'Importing…')}</p><button data-act="pcostop">Stop</button>` : `<button class="solid" data-act="pcogo" ${n ? '' : 'disabled'}>Import ${n || ''} ${n === 1 ? 'song' : 'songs'}</button>`;
}
async function importPco() {
  if (pco.busy) return; const todo = pco.list.filter(s => pco.sel.has(s.id)), total = todo.length; let done = 0, chords = 0, fail = null; const missed = [];
  if (!total) return; pco.busy = true; pco.stop = false; bulk = true; pcoBar(`Importing 0 of ${total}…`);
  const worker = async () => {
    for (let s; !pco.stop && !fail && (s = todo.shift());) {
      try {
        const x = M.planningCenterSong(s, await pcoCall('services_arrangements', { song_id: s.id, per_page: 25, include: ['keys'], output_fields: ['id', 'name', 'bpm', 'meter', 'sequence', 'chord_chart_key', 'chord_chart', 'notes'] })), has = M.chordsOf(x.body).length > 0, old = here(s);
        // Never replace chords already here. A song without them is only touched when Planning Center now has some.
        if (!old || has && !M.chordsOf(old.body).length) { if (!await put('songs', old?.id || 'pc' + s.id, old ? { ...x, key: x.key, tags: [...new Set([...(old.tags || []).filter(t => t !== 'Needs chords'), ...x.tags])] } : x, true)) { fail = { save: true }; break; } }
        done++; if (has) chords++; pco.sel.delete(s.id);
      } catch (e) { if (['tool_error', 'upstream_error', 'server_unavailable', 'response_too_large'].includes(e?.code) && missed.length < 10) missed.push(s.attributes.title); else fail = e; }
      pcoBar(`Importing ${done} of ${total}…`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  pco.busy = false; bulk = false; render();
  const msg = `Imported ${done} of ${total}. ${chords} with chords, ${done - chords} with lyrics only.` + (missed.length ? ` Couldn’t read ${missed.slice(0, 3).join(', ')}${missed.length > 3 ? ` and ${missed.length - 3} more` : ''}.` : '');
  if ($('pcolist')) { sheet(pco.stop || fail ? 'Import stopped' : 'Import finished', '', `<p>${esc(msg)}</p>${fail ? `<p>${esc(fail.save ? 'Songs could not be saved. Check your connection and that you can edit this songbook.' : pcoWhy(fail))}</p>` : ''}${done > chords ? '<p class="mute">Songs without chords are tagged “Needs chords”.</p>' : ''}<div class="row"><button class="solid" data-act="close">Done</button><button data-act="pco">Import more</button></div>`); }
  else toast(msg);
}

// ---------- actions ----------
const act = {
  close: closeSheet, prev: () => step(-1), next: () => step(1),
  'key-': () => { const c = current(); setKC(M.shift(c.key, -1), c.capo); }, 'key+': () => { const c = current(); setKC(M.shift(c.key, 1), c.capo); },
  'capo-': () => { const c = current(); setKC(c.key, Math.max(0, c.capo - 1)); }, 'capo+': () => { const c = current(); setKC(c.key, Math.min(11, c.capo + 1)); },
  keys() { const c = current(); sheet('Key', 'The key people hear. Your capo stays where it is.', `<div class="keys">${M.keysLike(c.key).map(k => `<button data-key="${k}" aria-pressed="${k === c.key}">${k}</button>`).join('')}</div>`); },
  capos() { const c = current(); sheet('Capo', `The song stays in ${c.key}. Only the shapes change.`, `<div class="pick">${Array.from({ length: 10 }, (_, i) => { const s = M.shapeKey(c.key, i); return `<button data-capo="${i}" aria-pressed="${i === c.capo}"><span>${i ? 'Capo ' + i : 'No capo'}</span><span>${s} shapes${M.OPEN.has(s) ? ' <small>· open chords</small>' : ''}</span></button>`; }).join('')}</div>`); },
  resetkc() { const c = current(); setKC(c.base.key, c.base.capo); },
  async savekc() {
    const c = current(), { key, capo } = c; if (!canSave()) return;
    const ok = c.set ? await put('sets', c.set.id, { ...c.set, items: c.set.items.map(x => x.uid === c.item.uid ? { ...x, key, capo } : x) }) : await put('songs', c.song.id, { ...strip(c.song), key, capo });
    if (ok) { delete ov[c.ctx]; store.set('ov', ov); renderChart(); toast(`Saved in ${key}${capo ? ', capo ' + capo : ''}.`); }
  },
  scroll: () => auto ? stopScroll() : startScroll(), metro: metroSheet, display: displaySheet, fit() { closeSheet(); fit(); },
  'size-'() { resize(prefs.size - 2); }, 'size+'() { resize(prefs.size + 2); }, sizenormal() { delete prefs.fits[current().song.id]; prefs.size = 18; savePrefs(); renderChart(); sizeLabel(); },
  'bpm-'() { metro.mine = metro.id; metro.set(metro.bpm - 1); }, 'bpm+'() { metro.mine = metro.id; metro.set(metro.bpm + 1); },
  metrogo() { if (metro.on) { metro.stop(); if ($('m-go')) $('m-go').textContent = 'Start'; } else { closeSheet(); metro.begin(); } },
  hear() { if (metro.ear) { metro.deaf(); prefs.follow = false; savePrefs(); metro.draw(); } else metro.listen(); }, metrostop: () => metro.stop(),
  tap() { const n = performance.now(), t = metro.taps; if (n - t[t.length - 1] > 2000) t.length = 0; t.push(n); if (t.length > 8) t.shift(); if (t.length > 1) { metro.mine = metro.id; metro.set(60000 * (t.length - 1) / (n - t[0])); } },
  listen() { closeSheet(); prefs.follow = true; if (metro.on) metro.listen(); else metro.begin(); }, half: () => metro.set(metro.bpm / 2), double: () => metro.set(metro.bpm * 2), one: () => metro.one(),
  async savetempo() { const c = current(), b = Math.round(metro.bpm); closeSheet(); if (await put('songs', c.song.id, { ...songs.get(c.song.id), tempo: b })) toast(`Saved. This song is now ${b} bpm.`); },
  kc() { openKC($('kcmenu').hidden); },
  addnote() { noteSheet(''); }, write: startWrite, endwrite() { endWrite(); }, undo() { undoPen('undo', 'redo'); }, redo() { undoPen('redo', 'undo'); }, pensize() { prefs.pen.big = !prefs.pen.big; savePrefs(); penBar(); }, oldink: oldInk,
  finger() { prefs.pen.finger = !prefs.pen.finger; store.set('pencil', true); savePrefs(); renderChart(); penBar(); },
  hand() { prefs.hand = prefs.hand === false; savePrefs(); renderChart(); $('scroller').scrollTop = 0; }, inkretry() { const k = current().song.ink; inkBad.delete(k); getInk(k); renderChart(); },
  plgo() { player.go(); }, plback() { player.el.currentTime = Math.max(player.a || 0, player.el.currentTime - 5); }, plloop() { player.loop(); }, plrate() { player.speed(); }, plclose() { player.close(); },
  practice() { const c = current(); if (player.ctx) return player.close(); if (partsOf(c)) { if (navigator.onLine === false) return toast('Practice recordings need the internet.'); if (auto) stopScroll(); return player.open(c); } if (unknown(c) && navigator.onLine !== false) { if (auto) stopScroll(); return lookUp(c); } const url = practiceLink(c.song, c.item); if (!url) return practiceSheet(); if (auto) stopScroll(); toast(navigator.onLine === false ? 'Practice recordings need the internet.' : /multitracks\.com/.test(url) ? `On MultiTracks, choose the key of ${c.key}.` : `You’re playing this in ${c.key}.`); },
  practicelink: practiceSheet,
  plans() { planSheet(); }, plancheck() { syncPlans(true); }, async planleave() { await PL.leave(); plans.news = []; planSheet(); toast('Disconnected. Your setlists are still here.'); },
  async planjoin() { const id = $('p-client').value.trim(); if (!/^[\w-]{20,}$/.test(id)) return toast('Paste the whole Client ID first.'); if (navigator.onLine === false) return toast('Signing in needs the internet.'); await PL.connect(id); },
  async plancode() { try { await PL.finish($('p-code').value); } catch (e) { return planSheet(planWhy(e)); } planSheet(); syncPlans(true); },
  async plancopy() { const t = $('copybox'); try { await navigator.clipboard.writeText(t.value); toast('Copied. Now open Zamar from your home screen.'); } catch { t.select(); } },
  async savepractice() { const c = current(), t = $('p-link').value.trim(), url = webLink(t); if (t && !url) return toast('That doesn’t look like a web link. Copy the whole address and try again.'); const { practice, ...s } = c.song; if (await put('songs', c.song.id, url ? { ...s, practice: url } : s)) { closeSheet(); toast(url ? 'Saved. Tap Practice to open it.' : practiceLink(s, c.item) ? 'Back to the link that came with Zamar.' : 'Link removed.'); } },
  stage() { prefs.stage = !prefs.stage; savePrefs(); render(); },
  more() { const c = current(); sheet(c.song.title, c.song.artist, `<div class="pick"><button data-go="edit-${c.song.id}">Edit song</button><button data-act="addnote">Add a sticky note</button><button data-act="addto">Add to a setlist</button><button data-act="oldink">Earlier handwriting</button><button data-act="practicelink">Practice link</button><button data-act="copychart">Copy chart in this key</button>${c.set ? '' : '<button data-act="dupsong">Duplicate song</button><button data-act="delsong">Delete song</button>'}</div>`); },
  copychart() { const c = current(), sh = prefs.mode === 'concert' ? c.key : c.shape; closeSheet(); copy(M.toText(c.song, shown(c), [c.song.title, c.song.artist, prefs.mode === 'numbers' ? 'Numbers' : 'Key: ' + sh + (sh !== c.key ? ` (capo ${c.capo}, sounds in ${c.key})` : ''), c.song.tempo && 'Tempo: ' + c.song.tempo].filter(Boolean).join('\n')), 'Chart copied.'); },
  async dupsong() { const c = current(), id = newId(); closeSheet(); if (await put('songs', id, { ...strip(c.song), title: c.song.title + ' (copy)' })) go('song-' + id); },
  delsong() { closeSheet(); del('songs', route.id); },
  addto() { const c = current(); sheet('Add to a setlist', `${c.song.title} in ${c.key}${c.capo ? ', capo ' + c.capo : ''}`, `<div class="pick">${sortedSets().map(s => `<button data-addset="${s.id}"><span>${esc(s.name)}</span><small>${esc(fmtDate(s.date))}</small></button>`).join('')}<button data-addset="">New setlist</button></div>`); },
  async newset() { const id = newId(); if (await put('sets', id, { name: 'New setlist', date: '', items: [] })) { go('set-' + id); $('s-name')?.select(); } },
  setmore() { sheet(sets.get(route.id).name, '', '<div class="pick"><button data-act="copyset">Copy list for the team</button><button data-act="dupset">Duplicate setlist</button><button data-act="delset">Delete setlist</button></div>'); },
  copyset() { const st = sets.get(route.id); closeSheet(); copy([st.name, st.date && fmtDate(st.date), '', ...(st.items || []).map((it, i) => { const s = songs.get(it.sid), c = s && ctxOf(s, it, ''); return `${i + 1}. ${s?.title || it.title}${c ? ` (${c.key}${c.capo ? ', capo ' + c.capo : ''})` : ''}`; })].filter(x => x !== false && x != null).join('\n'), 'Setlist copied.'); },
  async dupset() { const st = sets.get(route.id), id = newId(); closeSheet(); if (await put('sets', id, { ...st, name: st.name + ' (copy)', date: '', items: (st.items || []).map(({ ask, ...x }) => ({ ...x, uid: newId() })) })) go('set-' + id); },
  delset() { closeSheet(); del('sets', route.id); },
  pick() { sheet('Add songs', 'Tap each song to add it.', `<input id="pickq" type="search" placeholder="Search songs" aria-label="Search songs"><div class="pick" id="picks">${pickRows('')}</div>`); $('pickq').oninput = e => $('picks').innerHTML = pickRows(e.target.value); },
  lyrics() { const q = $('search').value; lyricsFor = lyricsFor === q ? null : q; renderList(); },
  import() { act.files(); }, importmenu() { sheet('Import songs', '', '<div class="pick"><button data-act="pco"><span>From Planning Center<br><small>Choose songs from your church’s library</small></span></button><button data-act="files"><span>From files<br><small>ChartBuilder, SongSelect or Worship Online PDF, ChordPro, OnSong text, plain text or a backup</small></span></button></div>'); },
  files() { closeSheet(); $('file').value = ''; $('file').click(); }, backup, pco: openPco, pcogo: importPco, pcostop() { pco.stop = true; },
  pcoall() { const l = pcoShown(), on = l.some(x => !pco.sel.has(x.id)); l.forEach(x => on ? pco.sel.add(x.id) : pco.sel.delete(x.id)); drawPco(); },
  async hymns() { for (const h of HYMNS) if (!await put('songs', newId(), h)) return; const s = [...songs.values()].find(x => x.title === 'Amazing Grace'); if (s) go('song-' + s.id); },
  saveedit: saveEdit, canceledit() { draft = null; store.set('draft', null); go(route.id ? 'song-' + route.id : 'songs'); }
};
document.addEventListener('click', async e => {
  const b = e.target.closest('button,a[data-act]'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.go) { closeSheet(); go(d.go); }
  else if (d.act) act[d.act]?.();
  else if (d.note) { if (performance.now() - dropped > 400) noteSheet(d.note); }
  else if (d.jump) jumpTo(d.jump); else if (d.pen) { prefs.pen.tool = d.pen; if (PENS.some(x => x[0] === d.pen)) prefs.pen.ink = d.pen; pick([]); if (d.pen === 'move' && !store.get('movehint', false)) { store.set('movehint', true); toast('Touch your writing and drag it. To move only part of it, or more of it, draw a circle around that first.'); } savePrefs(); penBar(); } else if (d.oldink) bringBack(+d.oldink);
  else if (d.key) { closeSheet(); setKC(d.key, current().capo); }
  else if (d.capo) { closeSheet(); setKC(current().key, +d.capo); }
  else if (d.mv) moveItem(d.uid, +d.mv);
  else if (d.pref) { prefs[d.pref] = d.v === 'true' ? true : d.v === 'false' ? false : ['cols', 'glide'].includes(d.pref) ? +d.v : d.v; savePrefs(); b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); paintPage(); metro.sound(); renderChart(); }
  else if (d.add) { const st = sets.get(route.id), s = songs.get(d.add); if (await put('sets', st.id, { ...st, items: [...(st.items || []), uidItem(s)] })) toast(`Added ${s.title}.`); }
  else if ('addset' in d) {
    const c = current(), it = { ...uidItem(c.song), key: c.key, capo: c.capo }, st = sets.get(d.addset), id = st?.id || newId(); closeSheet();
    if (await put('sets', id, st ? { ...st, items: [...(st.items || []), it] } : { name: 'New setlist', date: '', items: [it] })) toast('Added to ' + (st?.name || 'New setlist') + '.', 'Open', () => go('set-' + id));
  }
});
$('file').onchange = e => importFiles([...e.target.files]);
$('search').oninput = $('tag').onchange = () => { lyricsFor = null; renderList(); };
$('sort').value = prefs.sort; $('sort').onchange = e => { prefs.sort = e.target.value; savePrefs(); renderList(); };
document.addEventListener('input', e => { if (e.target.id === 'speed') { prefs.speed = +e.target.value; savePrefs(); } });
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });
// Bluetooth page-turn pedals send arrow or page keys.
addEventListener('keydown', e => {
  if (!$('scroller') || $('sheet').open || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const on = e.target.tagName === 'BUTTON', k = e.key;
  if (['PageDown', 'ArrowRight', 'ArrowDown'].includes(k)) { if (!e.repeat) page(1); } else if (['PageUp', 'ArrowLeft', 'ArrowUp'].includes(k)) { if (!e.repeat) page(-1); }
  else if (k === ' ' && !on) act.scroll(); else return; e.preventDefault();
});

// ---------- start ----------
async function connect() {
  const timer = setTimeout(() => { slow = true; renderList(); }, 10000);
  window.claude?.use('downloads').then(d => dl = d, () => { });
  db = await window.claude?.use('db').catch(() => null) ?? null;
  if (!db) { clearTimeout(timer); dead = 'Your songs can’t be opened. Close Zamar and open it again.'; render(); return; }
  // Songs load in title ranges, so a big library never depends on one oversized read.
  const C = db.collection('songs'), cuts = ['F', 'J', 'P', 'T'];
  const parts = [C.where('title', '<', cuts[0]), ...cuts.map((c, i) => i < cuts.length - 1 ? C.where('title', '>=', c).where('title', '<', cuts[i + 1]) : C.where('title', '>=', c))].map(q => ['songs', songs, q.limit(1000)]);
  parts.push(['sets', sets, db.collection('sets')]);
  const seen = parts.map(() => new Set()), sure = parts.map(() => false);
  parts.forEach(([kind, map, q], n) => q.onSnapshot(sn => {
    const now = new Set(sn.docs.map(d => d.id));
    for (const id of seen[n]) if (!now.has(id) && !seen.some((x, m) => m !== n && parts[m][0] === kind && x.has(id))) map.delete(id);
    seen[n] = now; sn.docs.forEach(d => map.set(d.id, { ...d.data(), id: d.id })); if (sn.docs.length) gotAny = true;
    if (!sn.metadata.fromCache) { sure[n] = true; loaded[kind] = parts.every((x, m) => x[0] !== kind || sure[m]); if (sure.every(Boolean)) { clearTimeout(timer); slow = false; } }
    render();
  }, () => { clearTimeout(timer); dead = 'Your songs can’t be opened. Close Zamar and open it again.'; render(); }));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) metro.ear?.ctx.resume(); }); addEventListener('pagehide', () => metro.stop());
if (Date.now() - store.get('micask', 0) < 60000) { store.set('micask', 0); setTimeout(() => toast('If you allowed the microphone, start the metronome and tap Listen again.'), 1200); }
const start = d => { draft = d?.draft || store.get('draft', null); route = parseHash(); render(); connect(); planLanding(); };
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ draft })); hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
