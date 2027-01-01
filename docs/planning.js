// Zamar's own connection to Planning Center. The person signs in on Planning Center's page; the sign-in stays in this
// browser. Zamar changes nothing there: it reads which plans were accepted, their songs and keys, and opens practice recordings.
(() => {
  const API = 'https://api.planningcenteronline.com', KEY = 'wsb.pc';
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }, set = v => localStorage.setItem(KEY, JSON.stringify(v));
  const home = location.origin + location.pathname.replace(/index\.html$/, '');
  const fail = (code, e) => Object.assign(new Error(String(e?.message || code)), { code });
  const b64 = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''), rand = () => b64(crypto.getRandomValues(new Uint8Array(48)));

  async function connect(id) {
    const verifier = rand(), state = rand(), hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    set({ ...get(), id, pend: { verifier, state, at: Date.now() } });
    location.href = `${API}/oauth/authorize?` + new URLSearchParams({ client_id: id, redirect_uri: home, response_type: 'code', scope: 'services', state, code_challenge: b64(hash), code_challenge_method: 'S256' });
  }
  async function token(body) {
    const me = get(); let r, j;
    try { r = await fetch(API + '/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: me.id, ...body }) }); j = await r.json(); } catch (e) { throw fail(r && r.status < 500 ? 'refused' : 'offline', e); }
    if (!r.ok) throw fail(r.status >= 500 || r.status === 429 ? 'offline' : j.error === 'invalid_client' ? 'client' : 'signin', { message: j.error });
    const { pend, lost, ...keep } = get(); set({ ...keep, access: j.access_token, refresh: j.refresh_token || keep.refresh, until: Date.now() + (j.expires_in || 7200) * 1000 });
  }
  // Coming back from Planning Center's sign-in page. Gives 'done', 'elsewhere' (signed in from another browser window) or ''.
  async function landing() {
    const q = new URLSearchParams(location.search), code = q.get('code'), err = q.get('error'); if (!code && !err) return '';
    history.replaceState(null, '', home + location.hash); if (err) throw fail('declined');
    if (!get().pend) return { code: code + '~' + q.get('state') };
    await finish(code + '~' + q.get('state')); return 'done';
  }
  async function finish(text) {
    const [code, state] = text.trim().split('~'), p = get().pend; if (!p || !state || state !== p.state) throw fail('signin');
    await token({ grant_type: 'authorization_code', code, code_verifier: p.verifier, redirect_uri: home });
  }
  let renewing = null;
  const renew = () => renewing ||= token({ grant_type: 'refresh_token', refresh_token: get().refresh }).catch(e => { if (e.code === 'signin' || e.code === 'client') set({ ...get(), lost: true }); throw e; }).finally(() => { renewing = null; });
  async function read(path, again = true, method = 'GET') {
    const me = get(); if (!me.refresh && !me.access || me.lost) throw fail('signin');
    if (me.until < Date.now() + 60000) await renew();
    let r; try { r = await fetch(API + '/services/v2/' + path, { method, headers: { Authorization: 'Bearer ' + get().access } }); } catch (e) { r = null; }
    // A refused sign-in can look like a lost connection to the browser, so renew once before giving up.
    if (!r || r.status === 401) { if (!again || !navigator.onLine) throw fail(r ? 'signin' : 'offline'); await renew(); return read(path, false, method); }
    if (r.status === 429 && again) { await new Promise(ok => setTimeout(ok, Math.min(20, +r.headers.get('Retry-After') || 5) * 1000)); return read(path, false, method); }
    if (!r.ok) throw fail(r.status === 403 || r.status === 404 ? 'denied' : 'offline'); return r.json();
  }
  async function all(path) {
    const data = [], included = [];
    for (let at = 0; ;) { const j = await read(`${path}${path.includes('?') ? '&' : '?'}per_page=100&offset=${at}`); data.push(...j.data); included.push(...j.included || []); const n = j.meta?.next?.offset; if (!(n > at)) return { data, included }; at = n; }
  }
  const rel = (x, n) => String(x.relationships?.[n]?.data?.id || '');
  async function accepted() {
    let me = get(); if (!me.person) { const j = await read('me'); me = { ...get(), person: String(j.data.id) }; set(me); }
    const seen = new Set(), day = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    return (await all(`people/${me.person}/schedules?filter=future`)).data.filter(s => /^c/i.test(s.attributes.status) && rel(s, 'plan') && !seen.has(rel(s, 'plan')) && seen.add(rel(s, 'plan')))
      .map(s => { const a = s.attributes, said = new Date(a.dates); return { plan: rel(s, 'plan'), type: rel(s, 'service_type'), name: a.service_type_name || 'Setlist', part: a.team_position_name || '', date: day(isNaN(said) ? new Date(a.sort_date) : said) }; });
  }

  const PARTS = [[/acoustic/i, /acoustic|\bAG\b/i], [/electric|lead guitar/i, /electric|\bEG\b/i], [/bass/i, /bass/i], [/drum|cajon|percussion/i, /drum|percussion/i], [/key|piano|synth/i, /key|piano/i], [/guitar/i, /acoustic|\bAG\b/i], [/voc|sing|leader|alto|tenor|soprano/i, /vocal|vox|alto|tenor|soprano|lead/i]];
  const host = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.hostname : ''; } catch { return ''; } }, on = (u, d) => host(u) === d || host(u).endsWith('.' + d);
  // The best recording for this part, in this key: MultiTracks first, then the same recording through Planning Center, then YouTube.
  function pick(files, item, part) {
    const mine = PARTS.find(p => p[0].test(part))?.[1]; let best = null;
    for (const f of files) {
      const a = f.attributes, at = rel(f, 'attachable'), level = at && at === item.key.id ? 3 : at && at === item.arr.id ? 2 : at && at === item.song.id ? 1 : 0; if (!level) continue;
      const links = [a.linked_url, a.remote_link, a.url].filter(Boolean), name = a.filename || a.display_name || '', song = /original|full mix/i.test(name);
      const mt = links.find(u => on(u, 'multitracks.com')), yt = links.find(u => on(u, 'youtube.com') || on(u, 'youtu.be')), pc = (/multi.?track|rehearsal/i.test(a.pco_type) || /^(guitar|bass|drums?|keys?|perc\w*|vocals?|bgvs?|aux|strings?|original mix)\b.*\.m4a$/i.test(name)) && links.find(u => on(u, 'planningcenteronline.com'));
      const url = mt || pc || yt; if (!url) continue;
      const score = (mt ? 200 : pc ? 100 : 0) + (mine?.test(name) ? 40 : song ? 20 : 0) + level; if (!best || score > best.score) best = { url, score, kind: mt ? 'mt' : pc ? 'pc' : 'yt' };
    }
    return best && { url: best.url, kind: best.kind };
  }
  // Every recording that goes with this song in this key, the player's own part first.
  function parts(files, item, part) {
    const mine = PARTS.find(p => p[0].test(part))?.[1], seen = new Set();
    return files.map(f => {
      const a = f.attributes, at = rel(f, 'attachable'), level = at && at === item.key.id ? 2 : at && at === item.arr.id ? 1 : 0, name = a.filename || a.display_name || '';
      if (!level || !(/\.(m4a|mp3|aac|wav)$/i.test(name) || /audio/i.test(`${a.content_type} ${a.filetype}`))) return null;
      const said = Music.validKey(/\(([A-G][b#]?m?)\)/.exec(name)?.[1] || ''), off = said && item.sound && said !== item.sound, self = String(f.links?.self || '');
      return { id: String(f.id), name: name.replace(/\.\w+$/, ''), at: self.startsWith(API + '/services/v2/') ? self.slice(API.length + 13) : 'attachments/' + f.id, score: (off ? -50 : 0) + (mine?.test(name) ? 40 : /original|full mix/i.test(name) ? 20 : 0) + level };
    }).filter(x => x && !seen.has(x.name) && seen.add(x.name)).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, undefined, { numeric: true })).map(({ score, ...x }) => x);
  }
  // The church's whole song list, kept for a day so that finding a song is quick.
  const LIST = 'wsb.pcsongs';
  async function library(newer) {
    let was = null; try { was = JSON.parse(localStorage.getItem(LIST)); } catch { }
    if (was && Date.now() - was.at < (newer ? 600000 : 86400000)) return was.list;
    const list = (await all('songs')).data.map(s => ({ id: String(s.id), title: s.attributes.title || '', ccli: String(s.attributes.ccli_number || '') }));
    try { localStorage.setItem(LIST, JSON.stringify({ at: Date.now(), list })); } catch { } return list;
  }
  // Recordings for any song in the church's library. match(list) gives the songs it could be, best first; q has the artist's words and the key.
  async function find(match, q) {
    const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, pitch = k => k ? (PC[k[0]] + (k[1] === '#' ? 1 : k[1] === 'b' ? 11 : 0)) % 12 + (/m$/.test(k) ? 12 : 0) : -1;
    const kind = e => { if (e.code !== 'denied') throw e; return { data: [], included: [] }; };
    let songs = match(await library()); if (!songs.length) songs = match(await library(true));
    let spare = null;
    for (const song of songs.slice(0, 3)) {
      const base = `songs/${song.id}/arrangements`, got = await all(base + '?include=keys').catch(kind), tries = [];
      for (const [n, arr] of got.data.entries()) {
        const ids = (arr.relationships?.keys?.data || []).map(k => String(k.id)); let keys = got.included.filter(k => k.type === 'Key' && (ids.includes(String(k.id)) || rel(k, 'arrangement') === String(arr.id)));
        if (!keys.length) keys = (await all(`${base}/${arr.id}/keys`).catch(kind)).data;
        const own = (arr.attributes.name || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).some(w => q.who.has(w));
        for (const key of keys) { const sound = Music.validKey(key.attributes.starting_key) || ''; tries.push({ arr, key, sound, score: (own ? 4 : 0) + (pitch(sound) === pitch(q.key) ? 3 : 0) - n / 100 }); }
      }
      const files = new Map(), of = (at, id) => { if (!files.has(at)) files.set(at, all(at + '/attachments').then(x => x.data, e => kind(e).data).then(l => l.map(f => rel(f, 'attachable') ? f : { ...f, relationships: { ...f.relationships, attachable: { data: { id } } } }))); return files.get(at); };
      for (const t of tries.sort((a, b) => b.score - a.score).slice(0, 8)) {
        const at = `${base}/${t.arr.id}`, [whole, keyed] = await Promise.all([of(at, String(t.arr.id)), of(`${at}/keys/${t.key.id}`, String(t.key.id))]);
        const item = { arr: { id: String(t.arr.id) }, key: { id: String(t.key.id) }, sound: t.sound }, made = l => ({ list: parts(l, item, 'Acoustic Guitar'), key: t.sound, from: [song.title, t.arr.attributes.name].filter(Boolean).join(', ') });
        if (parts(keyed, item, '').length) return made([...keyed, ...whole]);
        // Only a full mix, which stays in the key its name gives.
        const mix = made(whole); if (mix.list.length && !spare) { const said = Music.validKey(/\(([A-G][b#]?m?)\)/.exec(mix.list[0].name)?.[1] || ''); spare = { ...mix, key: said || t.sound }; }
      }
    }
    return spare;
  }
  // The address a recording plays from. Planning Center makes a fresh one each time it is asked.
  async function listen(x) {
    let j; try { j = await read(x.at + '/open', true, 'POST'); } catch (e) { if (e.code !== 'denied' || x.at === 'attachments/' + x.id) throw e; j = await read(`attachments/${x.id}/open`, true, 'POST'); }
    const url = j.data?.attributes?.attachment_url || ''; if (!host(url)) throw fail('denied'); return url;
  }
  async function songsIn(p) {
    const base = `service_types/${p.type}/plans/${p.plan}/`, [list, files] = await Promise.all([all(base + 'items?include=song,arrangement,key'), all(base + 'all_attachments').then(x => x.data, e => { if (e.code !== 'denied') throw e; return []; })]);
    const inc = new Map(list.included.map(x => [x.type + x.id, x])), of = (i, t) => { const id = rel(i, t.toLowerCase()); return inc.get(t + id) || { id, attributes: {} }; };
    return list.data.filter(i => i.attributes.item_type === 'song' && rel(i, 'song')).sort((a, b) => a.attributes.sequence - b.attributes.sequence).map(i => {
      const item = { id: String(i.id), title: i.attributes.title || '', ask: (i.attributes.description || '').replace(/\r\n?/g, '\n').trim(), song: of(i, 'Song'), arr: of(i, 'Arrangement'), key: of(i, 'Key') };
      item.sound = Music.validKey(item.key.attributes.starting_key) || Music.validKey((i.attributes.key_name || '').split(/[\s(]/)[0]) || ''; item.practice = pick(files, item, p.part); item.parts = parts(files, item, p.part); return item;
    });
  }
  // Songs put in the church's library after a date, oldest first.
  const added = async since => (await read('songs?order=-created_at&per_page=50')).data.filter(s => Date.parse(s.attributes.created_at) > since && !s.attributes.hidden).reverse();
  const versions = id => read(`songs/${id}/arrangements?include=keys&per_page=100`);
  // Chord chart PDFs that go with a song, the likeliest first.
  async function charts(id, got) {
    const base = `songs/${id}/arrangements`, seen = new Set(), out = [], kind = e => { if (e.code !== 'denied') throw e; return { data: [] }; };
    for (const arr of got.data.slice(0, 4)) {
      const ids = (arr.relationships?.keys?.data || []).slice(0, 6).map(k => String(k.id)), at = `${base}/${arr.id}`;
      const lists = await Promise.all([...ids.map(k => `${at}/keys/${k}`), at].map(p => all(p + '/attachments').then(x => x.data, e => kind(e).data)));
      lists.forEach((l, n) => { for (const f of l) {
        const a = f.attributes, name = a.filename || a.display_name || '', type = `${a.content_type || ''} ${a.filetype || ''}`, self = String(f.links?.self || '');
        if (seen.has(f.id) || !(/pdf/i.test(type) || /\.pdf$/i.test(name) || !/\.\w{2,4}$/.test(name) && !/audio|video|image/i.test(type)) || !/chord|chart/i.test(name) || /lyric|only|number|nashville|stage/i.test(name)) continue; seen.add(f.id);
        out.push({ id: String(f.id), tag: f.id + '@' + (a.updated_at || ''), at: self.startsWith(API + '/services/v2/') ? self.slice(API.length + 13) : 'attachments/' + f.id, score: (/^chord ?chart(\.pdf)?$/i.test(name.trim()) ? 10 : 0) - n / 10 });
      } });
    }
    return out.sort((a, b) => b.score - a.score);
  }
  // A file's contents. Where the file is kept may not let a web app read it; that gives 'blocked'.
  async function file(x) {
    const url = await listen(x);
    try { const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw 0; const b = await r.arrayBuffer(); if (b.byteLength > 2e7) throw 0; return b; } catch (e) { throw fail(navigator.onLine ? 'blocked' : 'offline', e); }
  }
  async function leave() {
    const me = get(); set({ id: me.id }); localStorage.removeItem(LIST); if (me.refresh) fetch(API + '/oauth/revoke', { method: 'POST', body: new URLSearchParams({ client_id: me.id, token: me.refresh }) }).catch(() => { });
  }
  window.Planning = { home, get, connect, landing, finish, accepted, songsIn, leave, pick, listen, find, added, versions, charts, file, get on() { return !!get().refresh; }, note(x) { set({ ...get(), ...x }); } };
})();
