'use strict';
// Lato processo principale della Libreria: avvia il servizio catalogo
// (utilityProcess), espone library:* al renderer, serve le miniature con
// maniac-thumb://, sorveglia le cartelle e fa gli spostamenti con organizer.py.
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { app, ipcMain, protocol, net, utilityProcess, dialog, shell } = require('electron');

const createFaces = require('./faces');
const createFacesJob = require('./faces-job');
const createIdentifyJob = require('./identify-job');
const createAuto = require('./auto');

const SCHEME = 'maniac-thumb';

// Va chiamata prima di app.whenReady.
function registerSchemes() {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

// Metodi del servizio che il renderer può chiamare direttamente.
const PUBLIC = new Set(['sources.list', 'sources.remove', 'sources.setRoles', 'scan', 'query', 'ids', 'facets',
  'file', 'performer', 'favorite', 'destinations', 'groups', 'filterOptions', 'renamePlan', 'folderList', 'convertInfo', 'setHidden', 'hiddenFolders', 'tags.add', 'tags.remove', 'played', 'thumbs', 'sprite', 'bigThumb', 'feedback', 'importLegacy', 'autoSet', 'autoLog', ...createFaces({}).PUBLIC]);

function setup(opts) {
  const { getWindow, resBase, streamWorker, snapshotsDir, writeJsonTemp } = opts;
  const dataDir = path.join(app.getPath('userData'), 'library');
  const thumbsDir = path.join(dataDir, 'thumbs');
  fs.mkdirSync(thumbsDir, { recursive: true });
  const ffmpeg = [path.join(resBase(), 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe')].find(p => fs.existsSync(p)) || null;

  let child = null;
  let ready = null;
  let seq = 0;
  const pending = new Map();
  const listeners = new Set();

  const send = (channel, data) => { try { const w = getWindow(); if (w && !w.isDestroyed()) w.webContents.send(channel, data); } catch (_) {} };

  function start() {
    if (ready) return ready;
    child = utilityProcess.fork(path.join(__dirname, 'service.js'), [], { serviceName: 'Maniac Library', stdio: 'pipe' });
    child.stdout && child.stdout.on('data', d => process.stdout.write('[library] ' + d));
    child.stderr && child.stderr.on('data', d => process.stderr.write('[library] ' + d));
    child.on('message', (msg) => {
      if (msg && msg.event) {
        send('library:event', msg);
        for (const l of listeners) { try { l(msg); } catch (_) {} }
        return;
      }
      const p = msg && pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
    });
    child.on('exit', (code) => {
      for (const p of pending.values()) p.reject(new Error('servizio Libreria terminato (' + code + ')'));
      pending.clear();
      child = null; ready = null;
    });
    ready = rawCall('init', {
      dataDir, ffmpeg,
      organizerCache: path.join(app.getPath('userData'), 'library_organizer.sqlite'),
    });
    return ready;
  }

  function rawCall(method, params) {
    return new Promise((resolve, reject) => {
      if (!child) return reject(new Error('servizio Libreria non avviato'));
      const id = ++seq;
      pending.set(id, { resolve, reject });
      child.postMessage({ id, method, params });
    });
  }

  async function call(method, params) {
    await start();
    return rawCall(method, params);
  }

  // ── miniature ────────────────────────────────────────────────────────
  protocol.handle(SCHEME, (req) => {
    const u = new URL(req.url);
    // Volti trovati nei video (f) e foto dei performer già in catalogo (p).
    const extra = u.hostname === 'f' ? /^\/(([0-9a-f]{2})[0-9a-f]{14}_\d{1,3})\.jpg$/.exec(u.pathname) : u.hostname === 'p' ? /^\/(\d{1,12})\.jpg$/.exec(u.pathname) : null;
    if (extra) {
      const file = u.hostname === 'f' ? path.join(dataDir, 'faces', extra[2], extra[1] + '.jpg') : path.join(dataDir, 'performers', extra[1] + '_a.jpg');
      return fs.existsSync(file) ? net.fetch(pathToFileURL(file).toString()) : new Response('', { status: 404 });
    }
    const m = /^\/([0-9a-f]{16})\.jpg$/.exec(u.pathname);
    if (!m) return new Response('', { status: 404 });
    const file = path.join(thumbsDir, m[1].slice(0, 2), m[1] + ({ s: '_s16', l: '_l' }[u.hostname] || '') + '.jpg');
    if (!fs.existsSync(file)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // ── sorveglianza cartelle: aggiorna il catalogo; ai file nuovi pensa auto.js ───
  const watchers = new Map();
  const rescanTimers = new Map();
  function scheduleRescan(sourceId) {
    clearTimeout(rescanTimers.get(sourceId));
    rescanTimers.set(sourceId, setTimeout(() => {
      rescanTimers.delete(sourceId);
      // Se c'è già una scansione in corso si riprova: il cambiamento non va perso.
      call('scan', { sourceId }).catch((e) => { if (/in corso/.test(e.message)) scheduleRescan(sourceId); });
    }, 8000));
  }
  async function refreshWatchers() {
    // Le istanze 2-4 di Maniac non fanno lavori automatici: la sorveglianza resta alla principale.
    if (opts.extraInstance) return;
    let sources = [];
    try { sources = await call('sources.list', {}); } catch (_) { return; }
    const ids = new Set(sources.map(s => s.id));
    for (const [id, w] of watchers) if (!ids.has(id)) { try { w.close(); } catch (_) {} watchers.delete(id); }
    for (const s of sources) {
      if (watchers.has(s.id) || !fs.existsSync(s.path)) continue;
      try {
        const w = fs.watch(s.path, { recursive: true }, (_ev, name) => {
          if (!name || /\.(part|tmp|ytdl|crdownload)$/i.test(name)) return;
          scheduleRescan(s.id);
        });
        w.on('error', () => { try { w.close(); } catch (_) {} watchers.delete(s.id); });
        watchers.set(s.id, w);
      } catch (_) {}
    }
  }

  // ── spostamenti (organizer.py, con istantanea per annullare) ─────────
  const moveJobs = new Map();
  function runOrganizer(args, jobId) {
    return new Promise((resolve) => {
      const proc = streamWorker('organizer.py', args, 'library:move', jobId);
      if (!proc) return resolve({ ok: false, error: 'avvio di organizer.py fallito' });
      moveJobs.set(jobId, proc);
      let done = null, buf = '';
      proc.stdout.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (line.startsWith('{')) { try { const o = JSON.parse(line); if (o.type === 'done') done = o; } catch (_) {} }
        }
      });
      proc.on('close', () => { moveJobs.delete(jobId); resolve(done || { ok: false, error: 'spostamento interrotto' }); });
    });
  }
  function readSnapshot(p) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')).operations || []; } catch (_) { return []; }
  }
  const lastMoves = [];

  ipcMain.handle('library:call', async (_e, method, params) => {
    if (!PUBLIC.has(method)) return { error: 'metodo non permesso: ' + method };
    try {
      const r = await call(method, params || {});
      if (method === 'sources.remove') refreshWatchers();
      return r;
    } catch (e) { return { error: e.message }; }
  });

  ipcMain.handle('library:addSource', async (_e, { folder, roles } = {}) => {
    let dir = folder;
    if (!dir) {
      const r = await dialog.showOpenDialog(getWindow(), { title: 'Aggiungi una cartella alla Libreria', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      dir = r.filePaths[0];
    }
    try {
      let detected = roles || null;
      if (!detected) {
        const d = await opts.runOneShot('library_organizer.py', ['detect', '--root', dir]);
        if (d && d.ok) detected = Object.fromEntries((d.folders || []).map(f => [f.name, f.role]));
      }
      const r = await call('sources.add', { path: dir, roles: detected || {} });
      refreshWatchers();
      return { ...r, path: dir, roles: detected || {} };
    } catch (e) { return { error: e.message }; }
  });

  ipcMain.handle('library:detect', async (_e, dir) => opts.runOneShot('library_organizer.py', ['detect', '--root', dir]));

  ipcMain.handle('library:reveal', (_e, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); return { ok: true }; });

  ipcMain.handle('library:pickFolder', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Scegli la cartella di destinazione', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  // ops: [{from, to}] già decisi (e confermati nell'anteprima, o sicuri per l'analisi continua).
  async function moveFiles(ops) {
    const list = (ops || []).filter(o => o && o.from && o.to && o.from !== o.to);
    if (!list.length) return { ok: false, error: 'niente da spostare' };
    const jobId = 'lib_mv_' + Date.now();
    const fp = writeJsonTemp('lib-ops', list);
    let pairs = [];
    try {
      const r = await runOrganizer(['execute', '--ops-json', fp, '--snapshots-dir', snapshotsDir()], jobId);
      if (r.snapshot) {
        const moved = readSnapshot(r.snapshot);
        pairs = moved.map(m => ({ from: m.from, to: m.to }));
        if (moved.length) await call('relocate', { moves: moved });
        if (pairs.length) send('library:event', { event: 'moved', data: { pairs } });
        lastMoves.push(r.snapshot);
        if (lastMoves.length > 20) lastMoves.shift();
      }
      return { ok: !!r.ok, moved: r.moved || 0, failed: r.failed || 0, snapshot: r.snapshot || null, pairs, error: r.error };
    } finally { try { fs.unlinkSync(fp); } catch (_) {} }
  }
  ipcMain.handle('library:move', (_e, { ops } = {}) => moveFiles(ops));

  ipcMain.handle('library:undoMove', async (_e, snapshot) => {
    const snap = snapshot || lastMoves[lastMoves.length - 1];
    if (!snap || !fs.existsSync(snap)) return { ok: false, error: 'niente da annullare' };
    const ops = readSnapshot(snap);
    // Solo i file che sono davvero ancora al posto nuovo tornano indietro.
    const todo = ops.filter(o => fs.existsSync(o.to) && !fs.existsSync(o.from));
    const r = await runOrganizer(['restore', '--snapshot', snap], 'lib_undo_' + Date.now());
    const back = todo.filter(o => fs.existsSync(o.from) && !fs.existsSync(o.to)).map(o => ({ from: o.to, to: o.from }));
    if (back.length) {
      await call('relocate', { moves: back });
      await call('autoUndone', { snapshot: snap });
      send('library:event', { event: 'moved', data: { pairs: back } });
    }
    const i = lastMoves.indexOf(snap); if (i >= 0) lastMoves.splice(i, 1);
    return { ok: !!r.ok, restored: back.length, error: !back.length && ops.length ? 'i file non sono più dove li avevo messi' : undefined };
  });

  // ── eliminazione: sempre recuperabile ────────────────────────────────
  // Cestino di Windows dove il disco lo ha; altrimenti (chiavette, alcuni
  // dischi esterni) una cartella .maniac-cestino nella radice della Libreria,
  // da cui "Annulla" rimette i file al loro posto.
  const TRASH_DIR = '.maniac-cestino';
  const hasRecycleBin = (p) => {
    const root = path.parse(p).root;
    try { return !!root && fs.existsSync(path.join(root, '$RECYCLE.BIN')); } catch (_) { return false; }
  };
  const lastTrash = [];
  // Manda un file nel Cestino di Windows, o nel cestino di Maniac se il disco non ce l'ha.
  // Restituisce lo spostamento da annullare nel secondo caso.
  async function trashOne(it) {
    if (hasRecycleBin(it.path)) { await shell.trashItem(it.path); return { recycled: true }; }
    if (!it.source) throw new Error('cartella della Libreria sconosciuta');
    const dest = path.join(it.source, TRASH_DIR, it.rel || it.name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest)) throw new Error('già presente nel cestino di Maniac');
    fs.renameSync(it.path, dest);
    return { own: { id: it.id, from: dest, to: it.path } };
  }

  ipcMain.handle('library:trash', async (_e, { ids } = {}) => {
    const items = await call('pathsFor', { ids: ids || [] });
    const done = [], failed = [], own = [];
    let recycled = 0;
    for (const it of items) {
      if (!fs.existsSync(it.path)) { done.push(it.id); continue; }
      try {
        const r = await trashOne(it);
        if (r.recycled) recycled++;
        if (r.own) own.push(r.own);
        done.push(it.id);
      } catch (e) {
        failed.push({ id: it.id, name: it.name, error: e.message });
      }
    }
    if (done.length) await call('trashed', { ids: done });
    let token = null;
    if (own.length) {
      token = 'trash_' + Date.now();
      lastTrash.push({ token, moves: own });
      if (lastTrash.length > 20) lastTrash.shift();
    }
    return { ok: failed.length === 0, trashed: done.length, recycled, ownTrash: own.length, failed, undo: token };
  });

  ipcMain.handle('library:untrash', async (_e, token) => {
    const i = lastTrash.findIndex(t => t.token === token);
    if (i < 0) return { ok: false, error: 'niente da ripristinare' };
    const back = [];
    for (const m of lastTrash[i].moves) {
      try {
        if (fs.existsSync(m.to)) continue;
        fs.mkdirSync(path.dirname(m.to), { recursive: true });
        fs.renameSync(m.from, m.to);
        back.push({ from: m.to, to: m.to });
      } catch (_) {}
    }
    lastTrash.splice(i, 1);
    if (back.length) await call('relocate', { moves: back });
    return { ok: true, restored: back.length };
  });

  // ── conversione in MP4, un video alla volta ─────────────────────────
  let convState = null;
  ipcMain.handle('library:convert', async (_e, { ids, opts } = {}) => {
    if (convState) return { ok: false, error: 'c\'è già una conversione in corso' };
    const list = (ids || []).map(Number).filter(Boolean);
    const o = { quality: 'normal', maxHeight: 0, gpu: true, keepOriginal: false, ...(opts || {}) };
    convState = { stop: false };
    const res = { converted: 0, skipped: 0, failed: [], recycled: 0, own: [] };
    const progress = (d) => send('library:event', { event: 'convertJob', data: d });
    try {
      for (let i = 0; i < list.length && !convState.stop; i++) {
        const id = list[i];
        const [it] = await call('pathsFor', { ids: [id] });
        progress({ index: i + 1, total: list.length, name: it ? it.name : '', pct: 0 });
        const r = await call('convertRun', { id, opts: o });
        if (r.canceled) break;
        if (r.skipped) { res.skipped++; continue; }
        if (!r.ok) { res.failed.push({ id, name: it ? it.name : String(id), error: r.error }); continue; }
        let gone = false;
        if (!o.keepOriginal && it) {
          try {
            const t = await trashOne(it);
            if (t.recycled) res.recycled++;
            if (t.own) res.own.push(t.own);
            gone = true;
          } catch (e) {
            res.failed.push({ id, name: it.name, error: 'convertito, ma l\'originale non va nel Cestino: ' + e.message });
          }
        }
        try {
          await call('convertDone', { id, tmp: r.tmp, final: r.final, originalGone: gone });
          res.converted++;
        } catch (e) {
          res.failed.push({ id, name: it ? it.name : String(id), error: e.message });
        }
      }
    } finally {
      const stopped = convState.stop;
      convState = null;
      progress({ finished: true, stopped, ...res, own: undefined });
    }
    let undo = null;
    if (res.own.length) {
      undo = 'trash_' + Date.now();
      lastTrash.push({ token: undo, moves: res.own });
    }
    return { ok: res.failed.length === 0, converted: res.converted, skipped: res.skipped, failed: res.failed, recycled: res.recycled, ownTrash: res.own.length, undo };
  });
  ipcMain.handle('library:convertCancel', async () => {
    if (convState) convState.stop = true;
    await call('convertCancel', {});
    return { ok: true };
  });

  // ── volti: chi c'è nei video ─────────────────────────────────────────
  const facesJob = createFacesJob({ call, send, spawnWorker: opts.spawnWorker, writeJsonTemp, dataDir });
  ipcMain.handle('library:facesCheck', (_e, o) => facesJob.check(o || {}));
  ipcMain.handle('library:facesRun', (_e, o) => facesJob.run(o || {}));
  ipcMain.handle('library:facesCancel', () => facesJob.cancel());

  // ── scena, categoria e cartella giusta dei video scelti ──────────────
  const identifyJob = createIdentifyJob({
    call, send, spawnWorker: opts.spawnWorker, writeJsonTemp, ffmpeg, readConfig: opts.readConfig,
    unlink: (f) => fs.unlink(f, () => {}), cachePath: path.join(app.getPath('userData'), 'library_organizer.sqlite'),
  });
  ipcMain.handle('library:identify', (_e, o) => identifyJob.run(o || {}));
  ipcMain.handle('library:identifyCancel', () => identifyJob.cancel());

  // ── analisi continua (solo nella prima istanza di Maniac) ────────────
  const auto = opts.extraInstance ? null : createAuto({
    call, send, identify: identifyJob, faces: facesJob, move: moveFiles, rescan: scheduleRescan,
    quietMs: +process.env.MANIAC_AUTO_QUIET_MS || undefined,
  });
  // Dopo ogni scansione guarda se è arrivato qualcosa di nuovo.
  if (auto) listeners.add((m) => { if (m.event === 'scan' && m.data.phase === 'done') auto.kick(); });
  // Ciò che è arrivato a Maniac chiuso: una scansione delle cartelle seguite, poco dopo l'avvio.
  async function catchUp() {
    if (!auto) return;
    auto.kick(5000);
    for (const s of await call('sources.list', {})) {
      if (s.auto.on && s.last_scan && fs.existsSync(s.path)) await call('scan', { sourceId: s.id }).catch(() => {});
    }
  }

  ipcMain.handle('library:cancelMove', () => {
    for (const p of moveJobs.values()) { try { p.kill(); } catch (_) {} }
    return { ok: true };
  });

  app.on('before-quit', () => {
    for (const w of watchers.values()) { try { w.close(); } catch (_) {} }
    facesJob.cancel();
    identifyJob.cancel();
    if (auto) auto.stop();
    try { child && child.kill(); } catch (_) {}
  });

  start().then(refreshWatchers).then(() => { setTimeout(() => catchUp().catch(() => {}), 20000); }).catch((e) => console.error('[library] avvio fallito:', e.message));

  return { call, onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
}

module.exports = { registerSchemes, setup, SCHEME };
