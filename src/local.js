// Zamar on this device. Songs, setlists and handwriting live in this browser's own database (IndexedDB);
// nothing is ever sent anywhere. This file stands in for the online version's storage.
(() => {
  const mem = new Map(), subs = []; let conn = null, loaded = null;
  const fail = (code, e) => Object.assign(new Error(String(e?.message || code)), { code });
  const open = () => conn ||= new Promise((ok, no) => {
    const r = indexedDB.open('zamar', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs');
    r.onsuccess = () => { const d = r.result; d.onclose = () => { conn = null; }; d.onversionchange = () => { d.close(); conn = null; }; ok(d); };
    r.onerror = () => { conn = null; no(r.error); };
  });
  // iPads can drop the database connection while the app sleeps, so a failed step reconnects and tries once more.
  async function tx(mode, work, again = true) {
    try {
      const d = await open();
      return await new Promise((ok, no) => {
        const t = d.transaction('docs', mode, { durability: 'strict' }); let out;
        try { out = work(t.objectStore('docs')); } catch (e) { t.abort(); return no(e); } // undo what this step already wrote
        t.oncomplete = () => ok(out?.result); t.onabort = t.onerror = () => no(t.error || out?.error || new Error('stopped'));
      });
    } catch (e) {
      if (e?.name === 'QuotaExceededError') throw fail('quota_exceeded', e);
      if (!again) throw fail('unavailable', e);
      conn = null; return tx(mode, work, false);
    }
  }
  const snap = (id, data) => ({ id, exists: data !== undefined, data: () => data, metadata: { fromCache: false, hasPendingWrites: false } });
  const range = c => IDBKeyRange.bound(c + '/', c + '/\uffff');
  const load = () => loaded ||= (async () => {
    for (const c of ['songs', 'sets']) {
      const keys = await tx('readonly', s => s.getAllKeys(range(c))), docs = await tx('readonly', s => s.getAll(range(c)));
      keys.forEach((k, i) => mem.set(k, docs[i]));
    }
  })().catch(e => { loaded = null; throw e; });
  const ops = { '<': (a, b) => a < b, '>=': (a, b) => a >= b, '==': (a, b) => a === b };
  const tell = () => subs.forEach(f => f());
  const query = (c, rules) => ({
    where: (k, o, v) => query(c, [...rules, [k, o, v]]), limit: () => query(c, rules),
    onSnapshot(next, bad) {
      const send = () => next({ docs: [...mem].filter(([p, d]) => p.startsWith(c + '/') && rules.every(([k, o, v]) => ops[o](d[k], v))).map(([p, d]) => snap(p.slice(c.length + 1), d)), metadata: { fromCache: false } });
      load().then(() => { subs.push(send); send(); }, bad);
    }
  });
  const keep = p => !p.startsWith('ink'); // handwriting and its earlier versions are read when needed, not held in memory
  const plain = d => JSON.parse(JSON.stringify(d));
  const db = {
    collection: c => query(c, []),
    doc: p => ({
      async get() { return snap(p.split('/')[1], await tx('readonly', s => s.get(p))); },
      async set(d) { d = plain(d); await tx('readwrite', s => { s.put(d, p); }); if (keep(p)) { mem.set(p, d); tell(); } },
      async delete() { await tx('readwrite', s => { s.delete(p); }); if (mem.delete(p)) tell(); }
    }),
    // Everything in one step: either all of it is saved or none of it.
    async bulk(list, quiet) { // quiet: the page already shows it (each pen stroke)
      list = list.map(([p, d]) => [p, plain(d)]);
      await tx('readwrite', s => { for (const [p, d] of list) s.put(d, p); });
      for (const [p, d] of list) if (keep(p)) mem.set(p, d); if (quiet) return;
      const got = new Set(await tx('readonly', s => s.getAllKeys())); if (!list.every(([p]) => got.has(p))) throw fail('unavailable');
      tell();
    },
    async has(p) { return (await tx('readonly', s => s.count(p))) > 0; }
  };
  window.claude = { use: async n => n === 'db' ? db : null };

  const get = (k, d) => { try { return JSON.parse(localStorage.getItem('wsb.' + k)) ?? d; } catch { return d; } }, set = (k, v) => { try { localStorage.setItem('wsb.' + k, JSON.stringify(v)); } catch { } };
  const el = id => document.getElementById(id), day = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const ipad = /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let ready = false, waiting = null, newest = 0, count = 0;
  const L = window.ZamarLocal = {
    needsInstall: ipad && !installed,
    status(songs, sets) { count = songs.size; newest = Math.max(0, ...[...songs.values(), ...sets.values()].map(x => x.updated || 0)); L.paint(); },
    paint() {
      const b = get('backedup', 0), due = count && newest > b;
      el('here').textContent = [ready ? '' : 'Getting ready to work without internet…', !count ? '' : !b ? 'Not backed up yet.' : `Last backup ${day(b)}${due ? '. You’ve made changes since.' : '.'}`].filter(Boolean).join(' ');
      el('here').classList.toggle('due', !!due); el('update').hidden = !waiting;
    },
    backed() { set('backedup', Date.now()); L.paint(); },
    protect() { navigator.storage?.persist?.().catch(() => { }); },
    // Resolves true when the file was handed over, false when the person closed the share window.
    async save(filename, data) {
      const file = new File([data], filename, { type: 'application/json' });
      if (ipad && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e?.name === 'AbortError') return false; } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
    }
  };
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller; let asked = false;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => {
      const see = w => w?.addEventListener('statechange', () => { if (w.state === 'installed' && had) { waiting = w; L.paint(); } });
      if (r.waiting && had) waiting = r.waiting; see(r.installing); r.addEventListener('updatefound', () => see(r.installing)); L.paint();
      document.addEventListener('visibilitychange', () => { if (!document.hidden && navigator.onLine) r.update().catch(() => { }); });
    }, () => { });
    navigator.serviceWorker.ready.then(() => { ready = true; L.paint(); });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
    addEventListener('DOMContentLoaded', () => { el('update').onclick = () => { asked = true; waiting?.postMessage('go'); }; L.paint(); });
  } else addEventListener('DOMContentLoaded', () => { el('here').textContent = 'This browser can’t keep Zamar for use without internet.'; });
})();
