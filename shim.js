/* Ardeo Fire Door Survey: GitHub runtime.
   Gives the app the same db / assets / downloads calls it had on claude.ai, but saves
   everything into Jenner's private GitHub repository (the "data repo").
   Each phone holds a Jenner key (a GitHub token that can only reach the data repo).
   The key is typed in once per phone and never stored in the app's code. */
(() => {
  const CONF = window.JENNER_GH || {};               // owner, repo, branch, api: written by build.py (no secrets)
  const API = (CONF.api || "https://api.github.com").replace(/\/$/, "");
  const OWNER = CONF.owner, REPO = CONF.repo, BRANCH = CONF.branch || "main";
  const KEY = "jgh-key";
  const getKey = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
  const err = (code, message) => Object.assign(new Error(message || code), { code });
  const enc = encodeURIComponent, sleep = ms => new Promise(r => setTimeout(r, ms));
  const RP = `${API}/repos/${enc(OWNER)}/${enc(REPO)}`;

  /* ---------- small on-phone store (IndexedDB): file cache, and the key for the photo loader ---------- */
  const idb = (() => {
    let op = null;
    const open = () => op || (op = new Promise((res, rej) => { const r = indexedDB.open("jenner-gh", 1); r.onupgradeneeded = () => { r.result.createObjectStore("files"); r.result.createObjectStore("conf"); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = (store, mode, fn) => open().then(d => new Promise((res, rej) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
    return { get: (s, k) => tx(s, "readonly", o => o.get(k)), put: (s, k, v) => tx(s, "readwrite", o => o.put(v, k)), del: (s, k) => tx(s, "readwrite", o => o.delete(k)) };
  })();
  const saveKey = async k => { localStorage.setItem(KEY, k); try { await idb.put("conf", "gh", { api: API, owner: OWNER, repo: REPO, branch: BRANCH, key: k }); } catch {} };
  if (getKey()) idb.put("conf", "gh", { api: API, owner: OWNER, repo: REPO, branch: BRANCH, key: getKey() }).catch(() => {});

  /* ---------- the Jenner key: once per phone ---------- */
  async function tryKey(k) {
    const r = await fetch(RP, { headers: { authorization: "Bearer " + k, accept: "application/vnd.github+json" }, cache: "no-store" });
    if (!r.ok) return false;
    return true;
  }
  function keyFromHash() {
    const m = location.hash.match(/^#key=([^&]+)/);
    if (!m) return null;
    history.replaceState(null, "", location.pathname);    // take the key straight back out of the address bar
    return decodeURIComponent(m[1]);
  }
  function showSetup(msg) {
    if (document.getElementById("jsetup")) return;
    const w = document.createElement("div");
    w.id = "jsetup";
    w.innerHTML = `<style>#jsetup{position:fixed;inset:0;z-index:9999;background:#1d2320;color:#fff;display:grid;place-items:center;padding:24px;font-family:"IBM Plex Sans",system-ui,sans-serif}
#jsetup .box{width:100%;max-width:380px}#jsetup .mk{width:56px;height:56px;border-radius:12px;background:#16191a;display:grid;place-items:center;font:700 26px "IBM Plex Mono",monospace;margin-bottom:18px}
#jsetup h1{font-size:22px;margin:0 0 6px}#jsetup p{color:#c9cfcb;margin:0 0 18px;font-size:15px;line-height:1.4}
#jsetup input{width:100%;box-sizing:border-box;font-size:16px;padding:14px;border-radius:10px;border:0;margin-bottom:12px;font-family:"IBM Plex Mono",monospace}
#jsetup button{width:100%;font-size:17px;font-weight:700;padding:15px;border-radius:10px;border:0;background:#b3261e;color:#fff}
#jsetup .err{color:#ffb4ab;min-height:20px;font-size:14px;margin-top:10px}</style>
<form class="box"><div class="mk"><svg viewBox="22 10 66 90" width="40" height="40"><path d="M55 14 L30 62 L55 52 Z" fill="#f5a623"/><path d="M55 14 L80 62 L55 52 Z" fill="#e2461c"/><path d="M30 62 L55 52 L55 96 Z" fill="#c8281e"/><path d="M80 62 L55 52 L55 96 Z" fill="#9e1d16"/><path d="M30 62 L55 96 L36 84 Z" fill="#e2461c"/><path d="M80 62 L55 96 L74 84 Z" fill="#c8281e"/></svg></div><h1>Ardeo Fire Door Survey</h1><p>Paste the Jenner key from the office. You only need to do this once on this device.</p>
<input id="jkey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Jenner key"><button>Start</button><div class="err" id="jerr"></div></form>`;
    document.body.appendChild(w);
    if (msg) w.querySelector("#jerr").textContent = msg;
    w.querySelector("form").addEventListener("submit", async e => {
      e.preventDefault();
      const k = w.querySelector("#jkey").value.trim(), er = w.querySelector("#jerr");
      if (!k) return;
      er.textContent = "Checking…";
      try { if (await tryKey(k)) { await saveKey(k); location.reload(); } else er.textContent = "That key isn't right, or it has expired. Check it with the office."; }
      catch { er.textContent = "This device needs signal the first time. Try again when you're connected."; }
    });
  }
  async function boot() {
    if (!OWNER || !REPO) { showSetup("This copy of the app isn't linked to the Jenner data store yet."); return; }
    const k = keyFromHash();
    if (k) { try { if (await tryKey(k)) { await saveKey(k); location.reload(); return; } } catch {} }
    if (!getKey()) showSetup();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();

  /* ---------- GitHub calls ---------- */
  async function gh(method, path, body, extra) {
    if (!getKey()) throw err("not_granted", "Jenner key needed");
    const headers = { authorization: "Bearer " + getKey(), accept: "application/vnd.github+json", ...(extra || {}) };
    if (body !== undefined) headers["content-type"] = "application/json";
    // Poor signal can leave a request hanging for ever, which used to stop the app sending anything until it was closed.
    // So every call gives up after a while (longer for bigger uploads) and is treated as "no signal" to retry later.
    const txt = body === undefined ? undefined : JSON.stringify(body);
    const ac = new AbortController(), ms = 25000 + (txt ? Math.round(txt.length / 40) : 0), tm = setTimeout(() => ac.abort(), ms);
    let r;
    try { r = await fetch(RP + path, { method, headers, body: txt, cache: "no-store", signal: ac.signal }); }
    catch (e) { throw err("unavailable", ac.signal.aborted ? "Signal too weak (timed out)" : "No signal"); }
    finally { clearTimeout(tm); }
    if (r.status === 401) { showSetup("This device's Jenner key has stopped working. Enter the new one."); throw err("not_granted", "Jenner key needed"); }
    return r;
  }
  const b64 = {
    fromText: s => { const u = new TextEncoder().encode(s); let b = ""; for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(b); },
    toText: s => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, "")), c => c.charCodeAt(0))),
    fromBlob: async blob => { const u = new Uint8Array(await blob.arrayBuffer()); let b = ""; for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(b); },
  };
  const docPath = (coll, id) => `db/${coll}/${id}.json`;
  const safeId = id => String(id).replace(/[^A-Za-z0-9_.-]/g, "_");

  // Read one file's text and its version (sha). Missing file: { sha: null }.
  async function readFile(path) {
    const r = await gh("GET", `/contents/${path.split("/").map(enc).join("/")}?ref=${enc(BRANCH)}`);
    if (r.status === 404) return { sha: null, text: null };
    if (!r.ok) throw err("server", `GitHub error ${r.status}`);
    const j = await r.json();
    let text = j.content ? b64.toText(j.content) : null;
    if (text == null && j.sha) text = await blobText(j.sha);      // files over 1 MB come back without content
    return { sha: j.sha, text };
  }
  async function blobText(sha) {
    const hit = await idb.get("files", sha).catch(() => null);
    if (hit != null) return hit;
    const r = await gh("GET", `/git/blobs/${sha}`);
    if (!r.ok) throw err("server", `GitHub error ${r.status}`);
    const j = await r.json(), t = b64.toText(j.content);
    idb.put("files", sha, t).catch(() => {});
    return t;
  }
  // Write a file. Retries if someone else changed it (or the branch) at the same moment.
  async function writeFile(path, content64, msg, makeContent) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const cur = await readFile(path).catch(e => { if (e.code === "not_granted") throw e; return null; });
      if (!cur) throw err("unavailable", "No signal");
      const content = makeContent ? makeContent(cur.text) : content64;
      if (content === null) return;                                  // nothing to do (e.g. delete of a missing file)
      const body = { message: msg, content, branch: BRANCH };
      if (cur.sha) body.sha = cur.sha;
      const r = await gh("PUT", `/contents/${path.split("/").map(enc).join("/")}`, body);
      if (r.ok) { treeEtag = null; return await r.json(); }
      if ([409, 422].includes(r.status)) { await sleep(400 + Math.random() * 900 * (attempt + 1)); continue; }
      if (r.status === 403 || r.status === 404) throw err("not_granted", "This key can't save to the data store");
      throw err("server", `GitHub error ${r.status}`);
    }
    throw err("server", "Couldn't save after several tries");
  }

  /* ---------- the list of every file (one call, re-used by all collections) ---------- */
  let treeEtag = null, tree = null, treeAt = 0, treeWait = null;
  async function loadTree(force) {
    if (treeWait) return treeWait;
    if (!force && tree && Date.now() - treeAt < 3000) return tree;
    treeWait = (async () => {
      try {
        const r = await gh("GET", `/git/trees/${enc(BRANCH)}?recursive=1`, undefined, treeEtag ? { "if-none-match": treeEtag } : {});
        if (r.status === 304 && tree) { treeAt = Date.now(); return tree; }
        if (r.status === 404 || r.status === 409) { tree = { changed: true, items: [] }; treeAt = Date.now(); return tree; }   // empty repository
        if (!r.ok) throw err("server", `GitHub error ${r.status}`);
        treeEtag = r.headers.get("etag");
        const j = await r.json();
        tree = { changed: true, items: (j.tree || []).filter(x => x.type === "blob").map(x => ({ path: x.path, sha: x.sha })) };
        treeAt = Date.now();
        return tree;
      } finally { treeWait = null; }
    })();
    return treeWait;
  }
  async function listColl(coll) {
    const t = await loadTree();
    const pre = `db/${coll}/`, items = t.items.filter(x => x.path.startsWith(pre) && x.path.endsWith(".json"));
    const docs = [];
    // fetch changed files a few at a time
    for (let i = 0; i < items.length; i += 8) {
      const part = await Promise.all(items.slice(i, i + 8).map(async x => {
        try { return { id: x.path.slice(pre.length, -5), data: JSON.parse(await blobText(x.sha)) }; } catch { return null; }
      }));
      part.forEach(p => p && docs.push(p));
    }
    const sig = items.map(x => x.sha).join(",");
    idb.put("conf", "list:" + coll, docs).catch(() => {});
    return { docs, sig };
  }

  /* ---------- db: the same calls the app used on claude.ai ---------- */
  const clean = v => JSON.parse(JSON.stringify(v ?? {}));
  const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  function docSnap(id, data) { return { id, exists: data != null, data: () => data == null ? undefined : data }; }
  function DocRef(coll, id) {
    const path = docPath(coll, safeId(id));
    return {
      id,
      async get() { const f = await readFile(path); return docSnap(id, f.text == null ? null : JSON.parse(f.text)); },
      async set(data) { const t = b64.fromText(JSON.stringify(clean(data), null, 1)); await writeFile(path, t, `${coll}: save ${id}`); },
      async update(data) {
        await writeFile(path, null, `${coll}: update ${id}`, cur => { if (cur == null) throw err("not_found", "No such record"); return b64.fromText(JSON.stringify({ ...JSON.parse(cur), ...clean(data) }, null, 1)); });
      },
      async delete() {
        for (let attempt = 0; attempt < 5; attempt++) {
          const cur = await readFile(path); if (!cur.sha) return;
          const r = await gh("DELETE", `/contents/${path.split("/").map(enc).join("/")}`, { message: `${coll}: delete ${id}`, sha: cur.sha, branch: BRANCH });
          if (r.ok || r.status === 404) { treeEtag = null; return; }
          if ([409, 422].includes(r.status)) { await sleep(500 * (attempt + 1)); continue; }
          throw err("server", `GitHub error ${r.status}`);
        }
      },
    };
  }
  function cmp(a, b) { return a == null ? (b == null ? 0 : -1) : b == null ? 1 : a < b ? -1 : a > b ? 1 : 0; }
  function setLive(coll, ok) {
    if (coll !== "surveys" || ok) return;
    const el = document.getElementById("live");
    if (el) { el.className = "live"; el.innerHTML = "<i></i><span>No signal · showing saved copy</span>"; }
  }
  function Query(coll, opts = {}) {
    const q = {
      doc: id => DocRef(coll, id),
      async add(data) { const id = genId(); await DocRef(coll, id).set(data); return DocRef(coll, id); },
      orderBy: (f, dir = "asc") => Query(coll, { ...opts, order: [f, dir] }),
      limit: n => Query(coll, { ...opts, limit: n }),
      where: (f, op, v) => Query(coll, { ...opts, where: [...(opts.where || []), [f, op, v]] }),
      shape(list) {
        let docs = list.map(x => ({ id: x.id, data: x.data }));
        for (const [f, op, v] of opts.where || []) docs = docs.filter(d => {
          const a = d.data?.[f];
          return op === "==" ? a === v : op === "!=" ? a !== v : op === "<" ? a < v : op === "<=" ? a <= v : op === ">" ? a > v : op === ">=" ? a >= v : op === "in" ? v.includes(a) : op === "array-contains" ? (a || []).includes(v) : true;
        });
        if (opts.order) { const [f, dir] = opts.order; docs.sort((x, y) => cmp(x.data?.[f], y.data?.[f]) * (dir === "desc" ? -1 : 1)); }
        if (opts.limit) docs = docs.slice(0, opts.limit);
        const snapDocs = docs.map(d => docSnap(d.id, d.data));
        return { docs: snapDocs, size: snapDocs.length, empty: !snapDocs.length, forEach: fn => snapDocs.forEach(fn) };
      },
      async get() { return q.shape((await listColl(coll)).docs); },
      onSnapshot(cb, onErr) {
        let stop = false, timer = null, lastSig = null, shownCache = false;
        // show the copy saved on this device straight away (works with no signal)
        idb.get("conf", "list:" + coll).then(d => { if (d && !stop && lastSig == null) { shownCache = true; cb(q.shape(d)); setLive(coll, false); } }).catch(() => {});
        const tick = async () => {
          if (stop) return;
          try {
            if (getKey() && navigator.onLine) {
              const { docs, sig } = await listColl(coll);
              if (sig !== lastSig) { lastSig = sig; cb(q.shape(docs)); }
              else if (coll === "surveys") { const el = document.getElementById("live"); if (el && !/Live/.test(el.textContent)) cb(q.shape(docs)); }
            } else setLive(coll, false);
          } catch (e) { setLive(coll, false); if (e.code === "not_granted" && onErr && !shownCache) onErr(e); }
          if (!stop) timer = setTimeout(tick, document.hidden ? 90000 : 20000);
        };
        tick();
        const wake = () => { if (!document.hidden && !stop) { clearTimeout(timer); tick(); } };
        document.addEventListener("visibilitychange", wake);
        window.addEventListener("online", wake);
        return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
      },
    };
    return q;
  }
  const db = {
    collection: c => Query(c),
    doc: path => { const [c, id] = path.split("/"); return DocRef(c, id); },
  };

  /* ---------- photos and files: saved under files/ in the data repo ---------- */
  function shrinkImage(blob, max, q) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(b => b ? res(b) : rej(err("encode")), "image/jpeg", q);
        URL.revokeObjectURL(img.src);
      };
      img.onerror = () => rej(err("encode"));
      img.src = URL.createObjectURL(blob);
    });
  }
  const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf", "video/mp4": "mp4", "video/quicktime": "mov" };
  const assets = {
    async upload(blob) {
      let b = blob;
      if (/^image\/(jpeg|png|webp|heic|heif)/.test(b.type) && b.size > 1500000) { try { b = await shrinkImage(b, 2000, 0.82); } catch {} }
      if (b.size > 20 * 1024 * 1024) throw err("too_large", "File is over 20 MB");
      const id = genId() + "." + (EXT[b.type] || "bin");
      await writeFile(`files/${id}`, await b64.fromBlob(b), `photo ${id}`);
      try { const c = await caches.open("fds-blobs"); await c.put(new URL("_blob/" + id, location.href).href, new Response(b, { headers: { "content-type": b.type || "application/octet-stream" } })); } catch {}
      return { id, url: "_blob/" + id, sizeBytes: b.size, contentType: b.type };
    },
    async list() { return { assets: [], usage: {} }; },
    async delete() {},
  };
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
  };

  /* ---------- drop box: any file for Dave's door schedules, saved under dropbox/<Building>/<Block>/ ---------- */
  const clean1 = s => String(s || "").replace(/[\\/:*?"<>|#%]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);
  window.JennerRepo = {
    // GitHub takes about 40 MB per upload from a browser, so files over 20 MB go up in 20 MB pieces
    // (<name>.parts/001.part …, then manifest.json last); Dave's register builder joins them back together.
    maxBytes: 200 * 1024 * 1024, partBytes: 20 * 1024 * 1024,
    // Each phone's health report (what's waiting to send, and any errors), and rescue copies of surveys that wouldn't save,
    // kept under status/ so the office can check every phone without having it in hand. Not part of the register.
    async putStatus(name, obj) {
      if (!navigator.onLine) throw err("unavailable", "No signal");
      await writeFile(`status/${safeId(name)}.json`, b64.fromText(JSON.stringify(obj, null, 1)), `status: ${safeId(name)}`);
    },
    async uploadDrop(building, block, file, onProgress) {
      if (!navigator.onLine) throw err("unavailable", "No signal");
      if (file.size > this.maxBytes) throw err("too_large", "Files over 200 MB are too big for the drop box");
      const dir = ["dropbox", clean1(building), clean1(building) ? clean1(block) : ""].filter(Boolean).join("/");   // no building: straight into the drop box
      const name0 = clean1(file.name) || "file", dot = name0.lastIndexOf("."), stem = dot > 0 ? name0.slice(0, dot) : name0, ext = dot > 0 ? name0.slice(dot) : "";
      const t = await loadTree(true), taken = new Set(t.items.map(x => x.path)), used = nm => taken.has(`${dir}/${nm}`) || t.items.some(x => x.path.startsWith(`${dir}/${nm}.parts/`));
      let name = name0, n = 2;
      while (used(name)) name = `${stem} (${n++})${ext}`;
      const shown = `${dir}/${name}`.slice(8);   // path inside dropbox/, as the register lists it   // path inside dropbox/, as the register lists it
      if (file.size <= this.partBytes) { onProgress && onProgress(0, 1); await writeFile(`${dir}/${name}`, await b64.fromBlob(file), `drop box: ${shown}`); return shown; }
      const parts = Math.ceil(file.size / this.partBytes), pdir = `${dir}/${name}.parts`;
      for (let i = 0; i < parts; i++) {
        onProgress && onProgress(i, parts);
        const piece = file.slice(i * this.partBytes, Math.min(file.size, (i + 1) * this.partBytes));
        await writeFile(`${pdir}/${String(i + 1).padStart(3, "0")}.part`, await b64.fromBlob(piece), `drop box: ${shown} part ${i + 1} of ${parts}`);
      }
      const man = JSON.stringify({ name, size: file.size, parts, type: file.type || "" });
      await writeFile(`${pdir}/manifest.json`, b64.fromText(man), `drop box: ${shown} (all ${parts} parts)`);
      return shown;
    },
    async dropStatus() {
      const r = await gh("GET", `/contents/out/dropbox.csv?ref=${enc(BRANCH)}`, undefined, { accept: "application/vnd.github.raw" });
      if (r.status === 404) return "";
      if (!r.ok) throw err("server", `GitHub error ${r.status}`);
      return (await r.text()).replace(/^﻿/, "");
    },
  };

  const caps = { db, assets, downloads };
  window.claude = { use: name => Promise.resolve(caps[name] || null) };

  /* ---------- keep data safe and work offline ---------- */
  try { navigator.storage?.persist?.(); } catch {}
  /* One-time notice to every phone (shown once per device; change NOTICE.id to send a new one) */
  const NOTICE = { id: "ardeo-2026-12-04", title: "Welcome to Ardeo Fire Door Survey",
    body: ["The app has a new name and a new logo. Your surveys, sites and settings are unchanged.",
           "To get the new icon on your home screen: press and hold the old icon \u2192 Remove App \u2192 Delete from Home Screen. Then open this page in Safari and tap Share \u2192 Add to Home Screen.",
           "From now on, when an update is ready you'll see a button at the bottom of the screen \u2013 just tap it."] };
  function showNotice() {
    try { if (localStorage.getItem("jnotice") === NOTICE.id || !getKey() || document.getElementById("jsetup")) return; } catch { return; }
    const w = document.createElement("div"); w.id = "jnotice";
    w.style.cssText = "position:fixed;inset:0;z-index:9998;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px";
    const box = document.createElement("div");
    box.style.cssText = "background:#fff;color:#1d2320;border-radius:14px;max-width:420px;width:100%;padding:22px;font:15px/1.5 system-ui,-apple-system,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.35)";
    const h = document.createElement("h2"); h.textContent = NOTICE.title; h.style.cssText = "margin:0 0 10px;font-size:19px";
    box.append(h);
    for (const t of NOTICE.body) { const p = document.createElement("p"); p.textContent = t; p.style.margin = "0 0 10px"; box.append(p); }
    const ok = document.createElement("button"); ok.type = "button"; ok.textContent = "Got it";
    ok.style.cssText = "margin-top:6px;width:100%;padding:12px;border:0;border-radius:10px;background:#c8281e;color:#fff;font:600 16px system-ui,-apple-system,sans-serif";
    ok.onclick = () => { try { localStorage.setItem("jnotice", NOTICE.id); } catch {} w.remove(); };
    box.append(ok); w.append(box); document.body.append(w);
  }
  window.addEventListener("load", () => setTimeout(showNotice, 800));

  /* Updates: look for a new version whenever the app is opened or brought back from the background
     (iPhones often resume the app instead of restarting it), then offer a one-tap update. */
  if ("serviceWorker" in navigator) window.addEventListener("load", async () => {
    let reg; try { reg = await navigator.serviceWorker.register("sw.js"); } catch { return; }
    const hadController = !!navigator.serviceWorker.controller;
    /* Update by itself when it is safe: just after the app is opened or brought back, with nothing being
       typed and no photo being taken in the last 2 minutes. Surveys and doors are saved on the phone as you go. */
    let shownAt = Date.now(), camAt = 0;
    document.addEventListener("click", e => { const t = e.target; if (t && t.closest && (t.closest('input[type="file"]') || t.closest("label")?.querySelector('input[type="file"]'))) camAt = Date.now(); }, true);
    document.addEventListener("change", e => { if (e.target && e.target.type === "file") camAt = Date.now(); }, true);
    const safe = () => { const a = document.activeElement, busy = a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["button", "checkbox", "radio", "file"].includes(a.type)) || a.isContentEditable);
      return !busy && Date.now() - camAt > 120000 && Date.now() - shownAt < 15000 && document.visibilityState === "visible"; };
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { shownAt = Date.now(); check();
      if (document.getElementById("jupd")) setTimeout(() => { if (safe()) location.reload(); }, 1500); } });   // update waiting from before: take it now
    setInterval(check, 30 * 60 * 1000);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || document.getElementById("jupd")) return;     // first install: nothing to refresh
      if (safe()) { location.reload(); return; }
      const b = document.createElement("button"); b.id = "jupd"; b.type = "button";
      b.textContent = "A new version of Ardeo is ready \u2013 tap to update";
      b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));z-index:9999;background:#16191a;color:#fff;border:1px solid #e2461c;border-radius:99px;padding:11px 18px;font:600 14px system-ui,-apple-system,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:92vw";
      b.onclick = () => location.reload();
      document.body.append(b);
    });
  });
})();
