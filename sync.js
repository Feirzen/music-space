/* =========================================================
   sync.js — keeps your private stuff (imported songs, PDFs,
   progress) in your PRIVATE GitHub repo, and in this device's
   storage so it all works offline.
   The token only ever lives on this device.
   ========================================================= */

/* ---------- IndexedDB: holds PDF files on the device ---------- */
const IDB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open("music-space", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files");
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async get(key) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const q = db.transaction("files").objectStore("files").get(key);
      q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error);
    });
  },
  async put(key, val) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put(val, key);
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
  async del(key) {
    const db = await this.open();
    return new Promise(res => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").delete(key);
      tx.oncomplete = () => res(); tx.onerror = () => res();
    });
  },
};

/* ---------- helpers ---------- */
function b64FromText(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function textFromB64(b64) {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
async function b64FromBlob(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/* ---------- GitHub API ---------- */
const GH = {
  cfg() {
    const s = App.state.sync || {};
    let token = "";
    try { token = localStorage.getItem("ms.token") || ""; } catch (e) {}
    return { owner: s.owner, repo: s.repo, token };
  },
  ready() { const c = this.cfg(); return !!(c.owner && c.repo && c.token); },
  url(path) { const c = this.cfg(); return `https://api.github.com/repos/${c.owner}/${c.repo}/contents/${path}`; },
  headers(extra = {}) {
    return { Authorization: "Bearer " + this.cfg().token, "X-GitHub-Api-Version": "2022-11-28", ...extra };
  },
  async getJSON(path) {
    const r = await fetch(this.url(path) + "?t=" + Date.now(), { headers: this.headers({ Accept: "application/vnd.github+json" }), cache: "no-store" });
    if (r.status === 404) return { data: null, sha: null };
    if (!r.ok) throw new Error(r.status === 401 ? "Sync token is wrong or expired" : r.status === 404 ? "Can't find that private repo. Check the name in Settings" : "GitHub said " + r.status);
    const j = await r.json();
    let content = j.content;
    if (!content && j.download_url) {
      const raw = await fetch(this.url(path), { headers: this.headers({ Accept: "application/vnd.github.raw+json" }), cache: "no-store" });
      return { data: JSON.parse(await raw.text()), sha: j.sha };
    }
    return { data: JSON.parse(textFromB64(content)), sha: j.sha };
  },
  async getBlob(path) {
    const r = await fetch(this.url(path), { headers: this.headers({ Accept: "application/vnd.github.raw+json" }), cache: "no-store" });
    if (!r.ok) throw new Error("Couldn't download " + path);
    return await r.blob();
  },
  async sha(path) {
    const r = await fetch(this.url(path) + "?t=" + Date.now(), { method: "GET", headers: this.headers({ Accept: "application/vnd.github+json" }), cache: "no-store" });
    if (!r.ok) return null;
    return (await r.json()).sha;
  },
  async put(path, b64, sha, message) {
    const body = { message, content: b64 };
    if (sha) body.sha = sha;
    const r = await fetch(this.url(path), { method: "PUT", headers: this.headers({ "Content-Type": "application/json" }), body: JSON.stringify(body) });
    if (!r.ok) throw new Error("Save failed (" + r.status + ")");
    return (await r.json()).content.sha;
  },
};

/* ---------- merge logic (two devices never lose each other's work) ---------- */
function newest(a, b) { if (!a) return b; if (!b) return a; return (a.at || 0) >= (b.at || 0) ? a : b; }
function mergeById(a = [], b = []) {
  const m = new Map();
  [...b, ...a].forEach(x => m.set(x.id, newest(x, m.get(x.id))));
  return [...m.values()];
}
/* older devices sent one person's progress at the top level: that's the first profile's */
function asV3(p) {
  if (!p || p.byProfile) return p || {};
  const per = {}; PER_PROFILE.forEach(k => { if (p[k] !== undefined) per[k] = p[k]; });
  return { profiles: p.profiles, people: p.people, lists: p.lists, takes: p.takes, spotify: p.spotify, byProfile: { "p-naverog": per } };
}
function mergeProgress(a = {}, b = {}) {
  a = asV3(a); b = asV3(b);
  const out = { v: 3 };
  out.profiles = mergeById(a.profiles, b.profiles);
  out.people = mergeById(a.people, b.people);
  out.lists = mergeById(a.lists, b.lists);
  out.takes = {};
  for (const src of [b.takes || {}, a.takes || {}]) for (const id in src) out.takes[id] = newest(src[id], out.takes[id]);
  out.spotify = newest(a.spotify, b.spotify) || { clientId: "", playlistId: "", at: 0 };
  out.byProfile = {};
  const ids = new Set([...Object.keys(a.byProfile || {}), ...Object.keys(b.byProfile || {})]);
  for (const id of ids) out.byProfile[id] = mergeProfileData((a.byProfile || {})[id] || {}, (b.byProfile || {})[id] || {});
  return out;
}
function mergeProfileData(a = {}, b = {}) {
  const out = {};
  out.xp = Math.max(a.xp || 0, b.xp || 0);
  const sa = a.streak || {}, sb = b.streak || {};
  out.streak = (sa.last || "") >= (sb.last || "") ? sa : sb;
  for (const k of ["lessonsDone", "goalSkips", "lessonDays"]) out[k] = { ...(b[k] || {}), ...(a[k] || {}) };
  out.best = {};
  for (const src of [a.best || {}, b.best || {}]) for (const k in src) out.best[k] = Math.max(out.best[k] || 0, src[k]);
  out.songPrefs = {};
  for (const src of [b.songPrefs || {}, a.songPrefs || {}]) for (const k in src) out.songPrefs[k] = newest(src[k], out.songPrefs[k]);
  out.chordMarks = {};
  for (const src of [b.chordMarks || {}, a.chordMarks || {}]) for (const k in src) out.chordMarks[k] = newest(src[k], out.chordMarks[k]);
  out.mastery = {};
  for (const src of [b.mastery || {}, a.mastery || {}]) for (const k in src) {
    const cur = out.mastery[k] || { best: 0, sessions: [] }, add = src[k];
    const seen = new Set(cur.sessions.map(x => x.d + "|" + x.score));
    const sessions = [...cur.sessions, ...(add.sessions || []).filter(x => !seen.has(x.d + "|" + x.score))].sort((x, y) => x.d < y.d ? -1 : 1).slice(-40);
    out.mastery[k] = { best: Math.max(cur.best || 0, add.best || 0), sessions };
  }
  out.vocals = {};
  for (const src of [b.vocals || {}, a.vocals || {}]) for (const id in src) out.vocals[id] = newest(src[id], out.vocals[id]);
  out.days = {};
  for (const src of [b.days || {}, a.days || {}]) for (const d in src) { const c = out.days[d] || { p: 0, l: 0 }; out.days[d] = { p: Math.max(c.p || 0, src[d].p || 0), l: Math.max(c.l || 0, src[d].l || 0) }; }
  out.lastSong = newest(a.lastSong, b.lastSong);
  out.campfire = mergeCampfire(a.campfire, b.campfire);
  out.chordStars = {};
  for (const src of [b.chordStars || {}, a.chordStars || {}]) for (const k in src) out.chordStars[k] = newest(src[k], out.chordStars[k]);
  return out;
}
/* campfire progress: lessons and steps add up, chord levels keep the higher one, practice minutes keep the bigger day */
function mergeCampfire(a = {}, b = {}) {
  a = a || {}; b = b || {};
  const out = {};
  for (const k of ["done", "steps", "passes"]) out[k] = { ...(b[k] || {}), ...(a[k] || {}) };
  out.plan = { ...(b.plan || {}), ...(a.plan || {}) };
  out.lvl = {};
  for (const src of [b.lvl || {}, a.lvl || {}]) for (const c in src) {
    const x = src[c], cur = out.lvl[c];
    if (!cur) { out.lvl[c] = x; continue; }
    const seen = new Set((cur.hist || []).map(h => h.d + h.lv + h.miss));
    const hist = [...(cur.hist || []), ...(x.hist || []).filter(h => !seen.has(h.d + h.lv + h.miss))].slice(-30);
    out.lvl[c] = { l: Math.max(cur.l || 0, x.l || 0), at: Math.max(cur.at || 0, x.at || 0), hist };
  }
  out.from = {};
  for (const src of [b.from || {}, a.from || {}]) for (const c in src) { out.from[c] = out.from[c] || {}; for (const f in src[c]) out.from[c][f] = Math.max(out.from[c][f] || 0, src[c][f]); }
  out.pat = {};
  for (const src of [b.pat || {}, a.pat || {}]) for (const p in src) { const cur = out.pat[p]; out.pat[p] = !cur ? src[p] : { best: Math.max(cur.best || 0, src[p].best || 0), at: Math.max(cur.at || 0, src[p].at || 0) }; }
  out.days = {};
  for (const src of [b.days || {}, a.days || {}]) for (const d in src) { const cur = out.days[d] || { ms: 0, n: 0 }; out.days[d] = { ms: Math.max(cur.ms || 0, src[d].ms || 0), n: Math.max(cur.n || 0, src[d].n || 0) }; }
  const starts = [a.start, b.start].filter(Boolean).sort();
  if (starts.length) out.start = starts[0];
  out.sum = newest(a.sum, b.sum);
  out.at = Math.max(a.at || 0, b.at || 0);
  return out;
}
function mergeSongs(a = {}, b = {}) {
  const out = { ...b };
  for (const id in a) if (!out[id] || (a[id].updatedAt || 0) >= (out[id].updatedAt || 0)) out[id] = a[id];
  return out;
}

/* ---------- the main sync ---------- */
const Sync = {
  busy: false, timer: 0,
  info: { st: "off", err: "", failed: [] },   // what the last run did, shown when you tap the sync dot
  soon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.run(true), 4000); },
  async run(quiet) {
    if (!GH.ready() || !navigator.onLine || this.busy) return;
    this.busy = true;
    App.setSyncStatus("syncing");
    const failed = [];   // items that couldn't download this time; the next sync tries them again
    try {
      const { data, sha } = await GH.getJSON("library.json");
      const remote = data || { songs: {}, progress: {} };
      const local = App.state;
      const songs = mergeSongs(local.userSongs, remote.songs);
      const progress = mergeProgress(App.progressSnapshot(), remote.progress);

      // download any PDFs we don't have yet
      for (const id in songs) {
        const s = songs[id];
        if (s.file && !s.deleted && !(await IDB.get(s.file))) {
          try { await IDB.put(s.file, await GH.getBlob(s.file)); } catch (e) { console.warn(e); failed.push(`PDF for "${s.title || s.file}"`); }
        }
      }
      // upload any PDFs that only live here
      for (const id in songs) {
        const s = songs[id];
        if (s.file && !s.uploaded && !s.deleted) {
          const blob = await IDB.get(s.file);
          if (blob) {
            const existing = await GH.sha(s.file);
            await GH.put(s.file, await b64FromBlob(blob), existing, "Add " + s.title);
            s.uploaded = true; s.updatedAt = Date.now();
          }
        }
      }

      App.applySynced(songs, progress);
      // vocal sheet music: small, so every device keeps a copy
      for (const k in App.state.vocals) {
        const v = App.state.vocals[k];
        if (!v || !v.file) continue;
        if (!v.uploaded) {
          const blob = await IDB.get(v.file);
          if (blob) { await GH.put(v.file, await b64FromBlob(blob), await GH.sha(v.file), "Add sheet music"); v.uploaded = true; v.at = Date.now(); }
        } else if (!(await IDB.get(v.file))) { try { await IDB.put(v.file, await GH.getBlob(v.file)); } catch (e) { console.warn(e); failed.push("vocal sheet music (" + v.file + ")"); } }
      }
      // recorded takes back up to the repo; other devices download one when you press play
      if (App.state.takesBackup !== false) for (const id in App.state.takes) {
        const t = App.state.takes[id];
        if (!t || t.deleted || t.uploaded || !t.file) continue;
        const blob = await IDB.get(t.file);
        if (blob) { await GH.put(t.file, await b64FromBlob(blob), await GH.sha(t.file), "Add take"); t.uploaded = true; t.at = Date.now(); }
      }
      const next = { songs, progress: App.progressSnapshot(), updatedAt: Date.now() };
      const changed = JSON.stringify({ s: next.songs, p: next.progress }) !== JSON.stringify({ s: remote.songs, p: remote.progress });
      if (changed) await GH.put("library.json", b64FromText(JSON.stringify(next, null, 1)), sha, "Sync from " + (navigator.platform || "device"));
      App.state.sync.lastSync = Date.now();
      App.save(true);
      if (failed.length) {
        // everything else synced, but some files didn't come down: say so, even on a background sync
        this.info = { st: "partial", err: "", failed };
        App.setSyncStatus("partial");
        App.toast(`Synced, but couldn't download ${failed.length === 1 ? failed[0] : failed.length + " files"}. Tap the dot to retry.`);
      } else {
        this.info = { st: "ok", err: "", failed: [] };
        App.setSyncStatus("ok");
        if (!quiet) App.toast("Synced ✓");
      }
    } catch (e) {
      console.warn(e);
      const msg = e instanceof TypeError ? "Couldn't reach GitHub. Check your connection." : (e.message || "Sync failed");
      this.info = { st: "error", err: msg, failed };
      App.setSyncStatus("error");
      if (!quiet) App.toast(msg);
    } finally {
      this.busy = false;
    }
  },
};

window.IDB = IDB; window.GH = GH; window.Sync = Sync;
