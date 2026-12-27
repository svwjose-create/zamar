"""Builds the offline Zamar in docs/ from the shared app files plus src/. Run: python3 build.py [path to shared files]"""
import hashlib, json, re, shutil, sys
from pathlib import Path
here = Path(__file__).parent; app = Path(sys.argv[1]) if len(sys.argv) > 1 else here / 'src' / 'app'; out = here / 'docs'
if app != here / 'src' / 'app':
    (here / 'src/app').mkdir(parents=True, exist_ok=True)
    for f in ('index.html', 'app.css', 'music.js', 'tempo.js', 'ink.js', 'app.js'): shutil.copy(app / f, here / 'src/app' / f)
out.mkdir(exist_ok=True)
def swap(s, pairs):
    for a, b in pairs:
        assert s.count(a) == 1, (s.count(a), a[:70])
        s = s.replace(a, b)
    return s
js = swap((app / 'app.js').read_text(), [
    ('Songs can’t be saved in this view. Open the page while signed in to Claude.', 'Songs can’t be saved right now. Close Zamar and open it again.'),
    ('Songs can’t be opened in this view. Sign in to Claude and open the page there.', 'Your songs can’t be opened. Close Zamar and open it again.'),
    ('The connection to your songbook was lost. Reload the page to continue.', 'Your songs can’t be opened. Close Zamar and open it again.'),
    ('Not saved. Storage is full, so remove some songs first.', 'Not saved. This iPad is out of space. Free some up and try again.'),
    ('Not saved. Check your connection and try again.', 'Not saved. Close Zamar, open it again and retry.'),
    ('some handwriting could not be read. Check your connection and try again.', 'some handwriting could not be read. Close Zamar, open it again and retry.'),
    ('Open your songbook in Safari to use it.', 'Check that Zamar may use it in Settings.'),
    (' It doesn’t work inside the Claude app, so use Safari there.', ''),
    ("  $('status').textContent = st; $('list').innerHTML = html;\n", "  $('status').textContent = st; $('list').innerHTML = html; if (loaded.songs && loaded.sets) ZamarLocal.status(songs, sets);\n"),
    ("  import() { sheet(", "  import() { act.files(); }, importmenu() { sheet("),
    ("function mountEmpty() {\n  const S = inSets(), first = !songs.size && loaded.songs;\n", """function mountEmpty() {
  const S = inSets(), first = !songs.size && loaded.songs;
  if (first) {
    $('main').innerHTML = ZamarLocal.needsInstall ? `<div class="empty"><h2>Put Zamar on your home screen</h2><ol><li>Tap the Share button in Safari, the square with an arrow pointing up.</li><li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open Zamar from its new icon and bring in your songs there.</li></ol><p>Songs added here in Safari would not show up in the home screen app.</p></div>`
      : `<div class="empty"><h2>Bring in your songs</h2><p>Choose your Zamar backup file. Your songs, setlists, handwriting and sticky notes are copied onto this device and stay here. Nothing is sent over the internet.</p><div class="row"><button class="solid" data-act="files">Choose backup file</button><button data-go="new">New song</button></div></div>`;
    return;
  }
"""),
    ("let added = 0, same = 0; const bad = [], jobs = [];", "let added = 0, same = 0, other = 0, whole = false; const bad = [], jobs = [], pages = [];"),
    ("!inks.has(x.id) && !(await db.doc('ink/' + x.id).get()).exists) { const { id, ...d } = x; await write('ink/' + id, 'set', d); }", """!(await db.has('ink/' + x.id))) { const { id, ...d } = x; pages.push(['ink/' + id, d]); }
        // Handwriting for songs already here is never swapped in by itself; a different page goes to that song's earlier versions.
        const has = new Set((j.songs || []).map(x => x.id).filter(id => songs.has(id))), fresh = new Set(pages.map(p => p[0].slice(4)));
        for (const x of j.old || []) if (/^[a-z0-9]+$/.test(x.id) && Array.isArray(x.list) && !has.has(x.id) && !songs.has(x.id)) pages.push(['inkold/' + x.id, { list: x.list }]);
        for (const x of j.songs || []) if (has.has(x.id) && x.ink && fresh.has(x.ink) && x.ink !== songs.get(x.id).ink) { const d = pages.find(p => p[0] === 'ink/' + x.ink)?.[1]; if (seen(d)) { pages.push(['inkold/' + x.id, keepOld(await earlier(x.id), d)]); other++; } }
        whole = true;"""),
    ("  for (const [kind, id, x] of jobs) { if (jobs.length > 3)", """  if (whole) {
    toast('Saving your songs on this device…'); ZamarLocal.protect();
    const n = k => jobs.filter(j => j[0] === k).length, many = (x, w) => x ? `${x} ${w}${x === 1 ? '' : 's'}` : '', fresh = !songs.size;
    try { await db.bulk([...pages, ...jobs.map(([kind, id, { id: _, _hay, ...x }]) => [kind + '/' + id, kind === 'songs' ? { ...blank(), ...x, title: String(x.title || 'Untitled'), body: String(x.body || '') } : { ...x, name: String(x.name || 'Setlist'), items: Array.isArray(x.items) ? x.items : [] }])]); }
    catch (e) { return toast('Nothing was added. ' + why(e).replace(/^Not saved\\. /, '')); }
    if (fresh) ZamarLocal.backed();
    const got = [many(n('songs'), 'song'), many(n('sets'), 'setlist'), many(pages.filter(p => p[0].startsWith('ink/')).length - other, 'handwriting page')].filter(Boolean);
    go('songs'); return sheet(got.length ? 'Your songs are on this device' : other ? 'Different handwriting found' : 'Nothing new to add', '', `<p>${got.length ? 'Added ' + got.join(', ') + '.' : other ? '' : 'Everything in that file is already here.'}${same ? ` ${same} already here were left as they are.` : ''}${other ? ` The file has different handwriting for ${many(other, 'song')} you already have. Yours was not changed. To see the other, open the song, tap the three dots, then Earlier handwriting.` : ''}${bad.length ? ' Couldn’t read ' + esc(bad.join(', ')) + '.' : ''}</p>`);
  }
  for (const [kind, id, x] of jobs) { if (jobs.length > 3)"""),
    ("  if (!dl) return copy(data, 'Backup copied. Paste it into a file ending in .json to keep it.');\n", """  $('toast').hidden = true; const name = `zamar-${today()}.json`;
  sheet('Your backup is ready', '', `<p>${songs.size} songs, ${sets.size} setlists and ${ink.length} handwriting pages. Choose <b>Save to Files</b>, then a folder such as iCloud Drive or Dropbox, so you have it if anything happens to this iPad.</p><div class="row"><button class="solid" id="b-save">Save backup</button></div>`);
  $('b-save').onclick = async () => { if (await ZamarLocal.save(name, data)) { ZamarLocal.backed(); closeSheet(); toast('Check that the backup is in the folder you chose.'); } }; return;
"""),
])
html = (app / 'index.html').read_text()
html = re.sub(r'<meta name="claude:search".*?>\n', '', html); html = re.sub(r'<link rel="stylesheet" href="https://fonts.*?>\n', '', html)
html = swap(html, [
    ('<meta name="viewport" content="width=device-width, initial-scale=1">', """<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: https:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="Zamar, a chord and setlist app for worship musicians that works without internet.">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Zamar"><meta name="theme-color" content="#5e1231">
<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-192.png">"""),
    ('<div class="row plat"><claude-people></claude-people><claude-comment></claude-comment><claude-share></claude-share></div>', '<p id="here" role="status"></p><button id="update" hidden>Update ready. Tap to restart Zamar</button>'),
    ('<script src="music.js">', '<script src="local.js"></script>\n<script src="music.js">'),
    ('<script src="ink.js"></script>', '<script src="ink.js"></script>\n<script src="planning.js"></script>\n<script src="chart.js"></script>'),
    ('data-act="newset">New setlist</button>', 'data-act="newset">New setlist</button><button data-act="plans">Planning Center</button>')])
css = (app / 'app.css').read_text() + """
@font-face{font-family:"Hanken Grotesk";font-weight:100 900;src:url(hanken-grotesk.woff2) format("woff2")}
#app{padding:env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);background:var(--wine)}
/* newer iPads fade the strip just under the clock, so start below it */
@media(display-mode:standalone){#app{padding-top:calc(env(safe-area-inset-top) + 32px)}}
#side,#main{background:var(--bg)}#side footer{padding-bottom:max(12px,env(safe-area-inset-bottom))}
#here{font-size:13px;line-height:1.35;color:var(--mute)}#here.due{color:var(--chord);font-weight:600}
.empty ol{padding-left:1.4em;display:grid;gap:10px;font-size:18px;max-width:34em}
"""
put = lambda n, s: (out / n).write_text(s)
put('app.js', js); put('index.html', html); put('app.css', css)
for f in ('music.js', 'tempo.js', 'ink.js'): shutil.copy(app / f, out / f)
for f in ('pdf.js', 'pdf.worker.js'): shutil.copy(here / 'src/pdf' / f, out / f)
for f in ('local.js', 'planning.js', 'chart.js', 'hanken-grotesk.woff2', 'icon-180.png', 'icon-192.png', 'icon-512.png'): shutil.copy(here / 'src' / f, out / f)
put('manifest.webmanifest', json.dumps(dict(id='./', name='Zamar', short_name='Zamar', start_url='./', scope='./', display='standalone', background_color='#5e1231', theme_color='#5e1231', icons=[dict(src=f'icon-{n}.png', sizes=f'{n}x{n}', type='image/png', purpose='any maskable') for n in (192, 512)]), indent=1))
put('.nojekyll', '')
files = sorted(p.name for p in out.iterdir() if p.name not in ('sw.js', 'index.html', '.nojekyll'))
h = hashlib.sha256()
for f in ['index.html', *files]: h.update((out / f).read_bytes())
put('sw.js', (here / 'src/sw.js').read_text().replace('__VERSION__', h.hexdigest()[:12]).replace('__FILES__', json.dumps(['./', *files])))
print('built', h.hexdigest()[:12], files)
