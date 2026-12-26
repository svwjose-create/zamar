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
  // The address a recording plays from. Planning Center makes a fresh one each time it is asked.
  async function listen(x) {
    let j; try { j = await read(x.at + '/open', true, 'POST'); } catch (e) { if (e.code !== 'denied' || x.at === 'attachments/' + x.id) throw e; j = await read(`attachments/${x.id}/open`, true, 'POST'); }
    const url = j.data?.attributes?.attachment_url || ''; if (!host(url)) throw fail('denied'); return url;
  }
  async function songsIn(p) {
    const base = `service_types/${p.type}/plans/${p.plan}/`, [list, files] = await Promise.all([all(base + 'items?include=song,arrangement,key'), all(base + 'all_attachments').then(x => x.data, e => { if (e.code !== 'denied') throw e; return []; })]);
    const inc = new Map(list.included.map(x => [x.type + x.id, x])), of = (i, t) => { const id = rel(i, t.toLowerCase()); return inc.get(t + id) || { id, attributes: {} }; };
    return list.data.filter(i => i.attributes.item_type === 'song' && rel(i, 'song')).sort((a, b) => a.attributes.sequence - b.attributes.sequence).map(i => {
      const item = { id: String(i.id), title: i.attributes.title || '', song: of(i, 'Song'), arr: of(i, 'Arrangement'), key: of(i, 'Key') };
      item.sound = Music.validKey(item.key.attributes.starting_key) || Music.validKey((i.attributes.key_name || '').split(/[\s(]/)[0]) || ''; item.practice = pick(files, item, p.part); item.parts = parts(files, item, p.part); return item;
    });
  }
  async function leave() {
    const me = get(); set({ id: me.id }); if (me.refresh) fetch(API + '/oauth/revoke', { method: 'POST', body: new URLSearchParams({ client_id: me.id, token: me.refresh }) }).catch(() => { });
  }
  window.Planning = { home, get, connect, landing, finish, accepted, songsIn, leave, pick, listen, get on() { return !!get().refresh; }, note(x) { set({ ...get(), ...x }); } };
})();
