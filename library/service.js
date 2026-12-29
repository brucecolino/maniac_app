'use strict';
// Servizio catalogo della Libreria. Gira in un utilityProcess ed è l'unico
// processo che scrive library.sqlite: main.js gli inoltra le richieste del
// renderer e i risultati del motore di analisi.
//
// Protocollo con il processo principale:
//   richiesta  {id, method, params}
//   risposta   {id, ok:true, result} | {id, ok:false, error}
//   evento     {event, data}
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { oshash } = require('./oshash');
const schema = require('./schema');
const createFaces = require('./faces');

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.m4v', '.flv', '.webm', '.ts', '.m2ts',
  '.mpg', '.mpeg', '.3gp', '.ogv', '.vob', '.divx', '.rmvb', '.asf']);
const SKIP_DIRS = new Set(['$recycle.bin', 'system volume information']);
const DEFAULT_UNSORTED = ['nuova cartella', 'new folder', 'senza titolo', 'untitled', 'da ordinare',
  'da smistare', 'unsorted', 'to sort', 'inbox', 'download', 'downloads', 'new', 'nuovi'];
const MEDIA_DIR_NAMES = new Set(['video', 'videos', 'clip', 'clips', 'immagini', 'images', 'image', 'pics', 'pic',
  'photos', 'photo', 'foto', 'hd', 'sd', '4k', 'full']);
// Cartelle "miscellanea" dentro i contenitori di performer: non sono persone.
const NOT_PERFORMER = new Set(['various', 'varie', 'vari', 'misc', 'mix', 'altri', 'altre', 'others', 'other',
  'compilation', 'compilations', 'random', 'sconosciuti', 'unknown', 'amateur', 'amatoriali']);
const PAGE_MAX = 500;

let db = null;
let cfg = {};
const busy = { scan: null };

// ─── messaggi ──────────────────────────────────────────────────────────
const port = process.parentPort;
function emit(event, data) { try { port.postMessage({ event, data }); } catch (_) {} }
function reply(id, ok, payload) {
  try { port.postMessage(ok ? { id, ok: true, result: payload } : { id, ok: false, error: String(payload && payload.message || payload) }); } catch (_) {}
}
if (port) {
  port.on('message', async (e) => {
    const msg = e.data || {};
    const fn = METHODS[msg.method];
    if (!fn) return reply(msg.id, false, 'metodo sconosciuto: ' + msg.method);
    try { reply(msg.id, true, await fn(msg.params || {})); }
    catch (err) { reply(msg.id, false, err); }
  });
}

// ─── utilità ───────────────────────────────────────────────────────────
const now = () => Math.floor(Date.now() / 1000);
function norm(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const UNSORTED_SUFFIX = /\s*\(?\d+\)?$/;
function isUnsortedName(name, names) {
  const n = norm(String(name || '').replace(UNSORTED_SUFFIX, ''));
  return !!n && names.has(n);
}
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { try { db.exec('ROLLBACK'); } catch (_) {} throw e; }
}
function jparse(s, dflt) { try { return s ? JSON.parse(s) : dflt; } catch (_) { return dflt; } }
function sep() { return path.sep; }
const faces = createFaces({ db: () => db, tx: (f) => tx(f), refreshFts: (l) => refreshFts(l), setStage: (...a) => setStage(...a), ids: (p) => ids(p), jparse, now });

// Contesto di un file nella struttura delle cartelle: stesse regole di
// _context in python/library_organizer.py, più le sottocartelle che raccolgono
// a loro volta performer (es. DILDOSTAR\DEEP PEGGING\<performer>): lì il
// performer è al terzo livello e la sottocartella è una tipologia in più.
function isPerformerDir(name, unsortedNames) {
  const n = norm(name);
  return !isUnsortedName(name, unsortedNames) && !MEDIA_DIR_NAMES.has(n) && !NOT_PERFORMER.has(n);
}
function context(parts, roles, unsortedNames, isContainer) {
  if (!parts.length) return { role: 'root', unsorted: 1, category: null, perfFolder: null, subCategory: null };
  const top = parts[0];
  const role = roles[top] || 'category';
  if (role === 'ignore') return null;
  const unsorted = role === 'unsorted' || parts.slice(1).some(p => isUnsortedName(p, unsortedNames));
  const category = (role === 'category' || role === 'category_performers') ? top : null;
  let perfFolder = null, subCategory = null;
  if ((role === 'performers' || role === 'category_performers') && parts.length >= 2
      && !isUnsortedName(parts[1], unsortedNames) && !MEDIA_DIR_NAMES.has(norm(parts[1]))) {
    const sub = parts[0] + sep() + parts[1];
    if (isContainer && isContainer(sub)) {
      subCategory = sub;
      if (parts.length >= 3 && isPerformerDir(parts[2], unsortedNames)) perfFolder = sub + sep() + parts[2];
    } else if (!NOT_PERFORMER.has(norm(parts[1]))) perfFolder = sub;
  }
  return { role, unsorted: unsorted ? 1 : 0, category, perfFolder, subCategory };
}

// Una cartella è un contenitore di performer se ha almeno 3 sottocartelle con
// video e quasi nessun video suo.
function containerTest(files, unsortedNames) {
  const count = new Map(), direct = new Map(), kids = new Map();
  for (const f of files) {
    if (!f.dir) continue;
    const parts = f.dir.split(path.sep);
    direct.set(f.dir, (direct.get(f.dir) || 0) + 1);
    let acc = '';
    for (let i = 0; i < parts.length; i++) {
      const parent = acc;
      acc = acc ? acc + path.sep + parts[i] : parts[i];
      count.set(acc, (count.get(acc) || 0) + 1);
      if (parent) { if (!kids.has(parent)) kids.set(parent, new Set()); kids.get(parent).add(parts[i]); }
    }
  }
  const memo = new Map();
  return (rel) => {
    if (memo.has(rel)) return memo.get(rel);
    const n = count.get(rel) || 0;
    const named = [...(kids.get(rel) || [])].filter(k => !isUnsortedName(k, unsortedNames) && !MEDIA_DIR_NAMES.has(norm(k)));
    const r = named.length >= 3 && (direct.get(rel) || 0) <= Math.max(2, Math.floor(0.1 * n));
    memo.set(rel, r);
    return r;
  };
}

// ─── apertura database ─────────────────────────────────────────────────
function open(params) {
  cfg = {
    dataDir: params.dataDir,
    ffmpeg: params.ffmpeg || null,
    organizerCache: params.organizerCache || null,
    thumbsDir: path.join(params.dataDir, 'thumbs'),
  };
  fs.mkdirSync(cfg.thumbsDir, { recursive: true });
  db = new DatabaseSync(path.join(cfg.dataDir, 'library.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(schema.BASE);
  const row = db.prepare("SELECT value FROM meta WHERE key='version'").get();
  let v = row ? +row.value : 0;
  while (v < schema.VERSION) {
    v += 1;
    if (schema.MIGRATIONS[v]) db.exec(schema.MIGRATIONS[v]);
  }
  db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES('version', ?)").run(String(schema.VERSION));
  hidden = null;
  applyHidden();
  return { ok: true, version: schema.VERSION, files: db.prepare('SELECT COUNT(*) n FROM files WHERE missing=0').get().n };
}

// ─── cartelle nascoste ─────────────────────────────────────────────────
// I file restano nel catalogo: spariscono solo da griglia, gruppi, ricerca e
// conteggi. files.hidden si ricalcola dall'elenco dopo ogni scansione e spostamento.
let hidden = null;
function hiddenList() {
  if (!hidden) {
    const r = db.prepare("SELECT value FROM meta WHERE key = 'hiddenFolders'").get();
    hidden = jparse(r && r.value, []).filter(h => h && h.sourceId);
  }
  return hidden;
}
const likePrefix = (folder) => folder.replace(/[!%_]/g, '!$&') + path.sep + '%';
function hiddenSql(list) {
  const parts = [], params = [];
  for (const h of list) {
    if (h.folder) { parts.push("(source_id = ? AND (folder = ? OR folder LIKE ? ESCAPE '!'))"); params.push(h.sourceId, h.folder, likePrefix(h.folder)); }
    else { parts.push('(source_id = ?)'); params.push(h.sourceId); }
  }
  return { sql: parts.join(' OR '), params };
}
function applyHidden() {
  const list = hiddenList();
  if (!list.length) { db.prepare('UPDATE files SET hidden = 0 WHERE hidden <> 0').run(); return; }
  const { sql, params } = hiddenSql(list);
  db.prepare(`UPDATE files SET hidden = (CASE WHEN ${sql} THEN 1 ELSE 0 END) WHERE hidden <> (CASE WHEN ${sql} THEN 1 ELSE 0 END)`).run(...params, ...params);
}
const inside = (folder, parent) => !parent || folder === parent || folder.startsWith(parent + path.sep);
// Aprendo proprio una cartella nascosta (dall'elenco "Nascoste") se ne vede il contenuto.
function targetsHidden(fl) {
  if (!fl.sourceId) return false;
  return hiddenList().some(h => h.sourceId === +fl.sourceId && inside(fl.folder || '', h.folder));
}
function setHidden({ sourceId, folder = '', hidden: hide = true } = {}) {
  sourceId = +sourceId;
  folder = String(folder || '');
  let list = hiddenList().filter(h => !(h.sourceId === sourceId && h.folder === folder));
  // Nascondendo una cartella, le sue sottocartelle già nascoste non servono più nell'elenco.
  if (hide) list = list.filter(h => !(h.sourceId === sourceId && h.folder !== folder && inside(h.folder, folder))).concat([{ sourceId, folder }]);
  db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES('hiddenFolders', ?)").run(JSON.stringify(list));
  hidden = list;
  applyHidden();
  emit('changed', { reason: 'hidden' });
  return hiddenFolders();
}
function hiddenFolders() {
  const sources = new Map(listSources().map(s => [s.id, s]));
  return {
    hidden: hiddenList().filter(h => sources.has(h.sourceId)).map(h => {
      const s = sources.get(h.sourceId);
      const n = h.folder
        ? db.prepare("SELECT COUNT(*) n FROM files WHERE missing = 0 AND source_id = ? AND (folder = ? OR folder LIKE ? ESCAPE '!')").get(h.sourceId, h.folder, likePrefix(h.folder)).n
        : s.files;
      return { sourceId: h.sourceId, folder: h.folder, source: s.name, path: h.folder ? path.join(s.path, h.folder) : s.path, n };
    }),
  };
}

// ─── sorgenti ──────────────────────────────────────────────────────────
// ─── analisi continua ──────────────────────────────────────────────────
// Per ogni cartella: attiva o no, e fin dove può spostare da sola i video nuovi
// ('certain' solo i riconoscimenti sicuri, 'probable' anche i probabili, 'no' mai).
const AUTO_DEFAULT = { on: true, move: 'certain', faces: true };
const metaGet = (key, def) => { const r = db.prepare('SELECT value FROM meta WHERE key = ?').get(key); return r ? jparse(r.value, def) : def; };
const metaSet = (key, v) => db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)').run(key, JSON.stringify(v));
function autoOf(sourceId) { return { ...AUTO_DEFAULT, ...(metaGet('auto', {})[sourceId] || {}) }; }
function autoSet({ sourceId, ...patch }) {
  const all = metaGet('auto', {});
  const next = { ...autoOf(sourceId) };
  for (const k of ['on', 'faces']) if (typeof patch[k] === 'boolean') next[k] = patch[k];
  if (['certain', 'probable', 'no'].includes(patch.move)) next.move = patch.move;
  all[sourceId] = next;
  metaSet('auto', all);
  // Spenta: quello che era in attesa non riparte da solo quando si riaccende.
  if (!next.on) db.prepare("UPDATE files SET stages = json_remove(stages, '$.auto') WHERE source_id = ? AND json_extract(stages, '$.auto') = 0").run(sourceId);
  emit('changed', { reason: 'auto' });
  return next;
}
function autoPending() {
  const on = new Map(listSources().filter(s => s.auto.on).map(s => [s.id, s]));
  return db.prepare("SELECT id, path, name, size, mtime, source_id, duration FROM files WHERE missing = 0 AND hidden = 0 AND json_extract(stages, '$.auto') = 0 ORDER BY added_at, id LIMIT 2000").all()
    .filter(f => on.has(f.source_id)).map(f => ({ ...f, auto: on.get(f.source_id).auto }));
}
// Chiude un gruppo di file esaminati e tiene il registro di cosa è successo.
function autoDone({ ids: list, log }) {
  tx(() => { for (const id of list || []) setStage(id, 'auto', now()); });
  if (log && log.length) metaSet('autoLog', [...log, ...metaGet('autoLog', [])].slice(0, 300));
  return { ok: true };
}
function autoLog() {
  const log = metaGet('autoLog', []);
  const cur = db.prepare('SELECT path, missing FROM files WHERE id = ?');
  return { log: log.map(l => { const f = cur.get(l.id); return { ...l, path: f && !f.missing ? f.path : null }; }), waiting: autoPending().length };
}
// Annullato lo spostamento: il registro lo dice, e il video non viene rispostato da solo.
function autoUndone({ snapshot }) {
  metaSet('autoLog', metaGet('autoLog', []).map(l => (l.snapshot === snapshot ? { ...l, snapshot: null, undone: true } : l)));
  return { ok: true };
}

// ─── analisi della scena: cosa serve a library_organizer.py e cosa ne torna ───
function identifyInput({ ids: want, filters }) {
  const list = want && want.length ? want.map(Number) : ids({ filters: filters || {} });
  const get = db.prepare('SELECT id, path, source_id, unsorted FROM files WHERE id = ? AND missing = 0');
  const cast = db.prepare(`SELECT p.stash_id, p.name, p.gender, p.aliases, fp.source, fp.conf FROM file_performers fp JOIN performers p ON p.id = fp.performer_id
      WHERE fp.file_id = ? AND fp.source IN ('face','user')`);
  const no = db.prepare("SELECT DISTINCT p.id, p.stash_id, p.name FROM labels l JOIN performers p ON p.id = CAST(l.value AS INTEGER) WHERE l.file_id = ? AND l.kind = 'performer' AND l.verdict = 0");
  const by = new Map(listSources().map(s => [s.id, { sourceId: s.id, name: s.name, root: s.path, roles: s.roles, files: [], people: {}, rejected: {} }]));
  for (const id of list) {
    const f = get.get(id);
    const s = f && by.get(f.source_id);
    if (!s) continue;
    s.files.push({ id: f.id, path: f.path });
    const people = cast.all(id).map(p => ({ id: p.stash_id, name: p.name, gender: p.gender, aliases: jparse(p.aliases, []), conf: p.source === 'user' ? 'certain' : 'probable' }));
    if (people.length) s.people[f.path] = people;
    const out = no.all(id).filter(p => rejected(id, p.id)).map(p => ({ id: p.stash_id, name: p.name }));
    if (out.length) s.rejected[f.path] = out;
  }
  return [...by.values()].filter(s => s.files.length);
}
function identifyIngest({ items }) {
  const n = { scenes: 0, people: 0, categories: 0 };
  const put = db.prepare("INSERT INTO file_performers(file_id, performer_id, source, conf, score) VALUES(?,?,'name','certain',1) ON CONFLICT(file_id, performer_id) DO NOTHING");
  const cat = db.prepare('SELECT id FROM categories WHERE name = ?');
  const own = db.prepare("SELECT 1 FROM file_categories WHERE file_id = ? AND kind = 'primary' AND source IN ('folder','user')");
  const drop = db.prepare("DELETE FROM file_categories WHERE file_id = ? AND source NOT IN ('folder','user')");
  const add = db.prepare("INSERT OR REPLACE INTO file_categories(file_id, category_id, kind, conf, score, source, reason) VALUES(?,?,'primary',?,?,'model',?)");
  const has = db.prepare('SELECT scene_id FROM files WHERE id = ? AND missing = 0');
  const done = [];
  tx(() => {
    for (const it of items || []) {
      const f = has.get(it.id);
      if (!f) continue;
      done.push(it.id);
      if (it.phash || it.duration) db.prepare('UPDATE files SET phash = COALESCE(phash, ?), duration = COALESCE(duration, ?) WHERE id = ?').run(it.phash || null, it.duration || null, it.id);
      if (it.stash && it.stash.id) { if (f.scene_id !== it.stash.id) n.scenes++; setScene(it.id, it.stash, it.sceneSource, 'certain'); }
      // Nomi letti nel file: entrano solo quelli sicuri, come per i volti.
      for (const p of it.cast || []) {
        if (p.conf !== 'certain' || !p.name || !['filename', 'stashdb-name', 'name'].includes(p.source)) continue;
        const pid = upsertStashPerformer(p);
        if (!rejected(it.id, pid) && put.run(it.id, pid).changes) n.people++;
      }
      const c = it.category;
      if (c && c.source !== 'folder' && !own.get(it.id)) {
        const row = cat.get(c.name);
        drop.run(it.id);
        if (row) { add.run(it.id, row.id, c.conf, c.margin ?? c.visual ?? null, it.catReason || null); n.categories++; }
      }
      setStage(it.id, 'identify', now());
    }
  });
  refreshFts(done);
  if (n.scenes) markDuplicates();
  return n;
}

function listSources() {
  return db.prepare(`SELECT s.id, s.path, s.name, s.roles, s.added_at, s.last_scan,
      (SELECT COUNT(*) FROM files f WHERE f.source_id = s.id AND f.missing = 0) AS files,
      (SELECT COUNT(*) FROM files f WHERE f.source_id = s.id AND f.missing = 0 AND f.hidden = 0) AS visible
    FROM sources s ORDER BY s.name COLLATE NOCASE`).all().map(s => ({ ...s, roles: jparse(s.roles, {}), auto: autoOf(s.id) }));
}
function addSource({ path: p, roles }) {
  const abs = path.resolve(String(p || ''));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('cartella non trovata: ' + abs);
  const existing = db.prepare('SELECT id FROM sources WHERE path = ?').get(abs);
  if (existing) {
    if (roles) db.prepare('UPDATE sources SET roles = ? WHERE id = ?').run(JSON.stringify(roles), existing.id);
    return { id: existing.id, existed: true };
  }
  const r = db.prepare('INSERT INTO sources(path, name, roles, added_at) VALUES(?,?,?,?)')
    .run(abs, path.basename(abs) || abs, JSON.stringify(roles || {}), now());
  return { id: Number(r.lastInsertRowid), existed: false };
}
function removeSource({ id }) {
  tx(() => {
    db.prepare('DELETE FROM files_fts WHERE rowid IN (SELECT id FROM files WHERE source_id = ?)').run(id);
    db.prepare('DELETE FROM files WHERE source_id = ?').run(id);
    db.prepare('DELETE FROM categories WHERE source_id = ? AND id NOT IN (SELECT category_id FROM file_categories)').run(id);
    db.prepare('DELETE FROM sources WHERE id = ?').run(id);
    const list = hiddenList().filter(h => h.sourceId !== +id);
    db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES('hiddenFolders', ?)").run(JSON.stringify(list));
    hidden = list;
  });
  return { ok: true };
}
function setRoles({ id, roles }) {
  db.prepare('UPDATE sources SET roles = ? WHERE id = ?').run(JSON.stringify(roles || {}), id);
  return { ok: true };
}

// ─── cache dell'organizer (impronte e scene StashDB già calcolate) ─────
function openLegacyCache() {
  const p = cfg.organizerCache;
  if (!p || !fs.existsSync(p)) return null;
  try { return new DatabaseSync(p, { readOnly: true }); } catch (_) { return null; }
}

// ─── scansione ─────────────────────────────────────────────────────────
async function walk(root, roles, onDir) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    const full = rel ? path.join(root, rel) : root;
    let dir;
    try { dir = await fs.promises.opendir(full); } catch (_) { continue; }
    for await (const ent of dir) {
      const name = ent.name;
      if (ent.isDirectory()) {
        if (name.startsWith('.') || SKIP_DIRS.has(name.toLowerCase())) continue;
        if (!rel && roles[name] === 'ignore') continue;
        stack.push(rel ? path.join(rel, name) : name);
      } else if (ent.isFile() && VIDEO_EXTS.has(path.extname(name).toLowerCase())) {
        out.push({ rel: rel ? path.join(rel, name) : name, dir: rel, name });
      }
    }
    onDir && onDir(out.length);
  }
  return out;
}

async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  });
  await Promise.all(workers);
}

async function scanSource(src, progress) {
  const root = src.path;
  const roles = jparse(src.roles, {});
  const unsortedNames = new Set(DEFAULT_UNSORTED.map(norm));
  progress({ phase: 'walk', text: 'Leggo le cartelle…', done: 0 });
  const found = await walk(root, roles, n => { if (n % 500 === 0) progress({ phase: 'walk', done: n }); });

  progress({ phase: 'stat', text: 'Controllo i file…', done: 0, total: found.length });
  let statted = 0;
  await pool(found, 32, async (f) => {
    try { const st = await fs.promises.stat(path.join(root, f.rel)); f.size = st.size; f.mtime = st.mtimeMs / 1000; f.birth = Math.max(st.birthtimeMs || 0, st.mtimeMs) / 1000; }
    catch (_) { f.size = -1; }
    if (++statted % 1000 === 0) progress({ phase: 'stat', done: statted, total: found.length });
  });
  const files = found.filter(f => f.size > 0);
  const isContainer = containerTest(files, unsortedNames);

  const existing = new Map();
  for (const r of db.prepare('SELECT id, path, size, mtime, oshash FROM files WHERE source_id = ?').all(src.id)) existing.set(r.path, r);

  const legacy = openLegacyCache();
  const legacyHash = legacy ? legacy.prepare('SELECT size, mtime, oshash FROM files WHERE path = ?') : null;
  const needHash = [];
  for (const f of files) {
    f.path = path.join(root, f.rel);
    const ex = existing.get(f.path);
    if (ex && ex.size === f.size && Math.abs((ex.mtime || 0) - f.mtime) < 1e-3 && ex.oshash) { f.id = ex.id; f.oshash = ex.oshash; continue; }
    if (legacyHash) {
      const l = legacyHash.get(f.path);
      if (l && l.size === f.size && Math.abs((l.mtime || 0) - f.mtime) < 1e-3 && l.oshash) { f.oshash = l.oshash; continue; }
    }
    needHash.push(f);
  }
  progress({ phase: 'hash', text: 'Calcolo le impronte dei file nuovi…', done: 0, total: needHash.length });
  let hashed = 0;
  await pool(needHash, 8, async (f) => {
    try { f.oshash = await oshash(f.path, f.size); } catch (_) { f.oshash = null; }
    if (++hashed % 100 === 0) progress({ phase: 'hash', done: hashed, total: needHash.length });
  });

  progress({ phase: 'save', text: 'Aggiorno il catalogo…' });
  const stats = { total: files.length, added: 0, moved: 0, missing: 0, unchanged: 0 };
  const touched = [];
  const subCats = new Map();
  const t = now();
  const seenPaths = new Set(files.map(f => f.path));

  tx(() => {
    const byHashMissing = db.prepare('SELECT id, path FROM files WHERE oshash = ? AND (missing = 1 OR source_id IS NULL OR source_id <> ?) LIMIT 5');
    const upd = db.prepare(`UPDATE files SET path=?, source_id=?, rel=?, folder=?, name=?, ext=?, size=?, mtime=?, oshash=?,
        role=?, ctx_category=?, perf_folder=?, unsorted=?, seen_at=?, missing=0 WHERE id=?`);
    const ins = db.prepare(`INSERT INTO files(path, source_id, rel, folder, name, ext, size, mtime, oshash, role, ctx_category,
        perf_folder, unsorted, added_at, seen_at, stages, missing) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`);
    // La prima lettura di una cartella non mette in coda niente: "nuovo" è ciò che arriva dopo.
    const stages = src.last_scan && autoOf(src.id).on ? '{"auto":0}' : '{}';
    const changed = db.prepare("UPDATE files SET thumb = 0, duration = NULL, width = NULL, height = NULL, stages = json_remove(stages, '$.probe') WHERE id = ?");
    const touch = db.prepare('UPDATE files SET role=?, ctx_category=?, perf_folder=?, unsorted=?, seen_at=?, missing=0 WHERE id=?');

    for (const f of files) {
      const ctx = context(f.dir ? f.dir.split(path.sep) : [], roles, unsortedNames, isContainer) || { role: 'ignore', unsorted: 0, category: null, perfFolder: null, subCategory: null };
      const vals = [ctx.role, ctx.category, ctx.perfFolder, ctx.unsorted];
      if (ctx.subCategory) subCats.set(f.path, ctx.subCategory);
      if (f.id) { touch.run(...vals, t, f.id); stats.unchanged++; touched.push(f.id); continue; }
      const ex = existing.get(f.path);
      if (ex) {
        upd.run(f.path, src.id, f.rel, f.dir, f.name, path.extname(f.name).toLowerCase(), f.size, f.mtime, f.oshash,
          ...vals, t, ex.id);
        // Contenuto diverso (uno scaricamento finito): anteprima e durata vanno rilette.
        if (ex.oshash !== f.oshash) changed.run(ex.id);
        touched.push(ex.id); stats.unchanged++; continue;
      }
      let movedFrom = null;
      if (f.oshash) {
        for (const c of byHashMissing.all(f.oshash, src.id)) {
          if (!seenPaths.has(c.path) && !fs.existsSync(c.path)) { movedFrom = c; break; }
        }
        if (!movedFrom) {
          const local = db.prepare('SELECT id, path FROM files WHERE oshash = ? AND source_id = ? AND missing = 0').all(f.oshash, src.id)
            .find(c => !seenPaths.has(c.path));
          if (local) movedFrom = local;
        }
      }
      if (movedFrom) {
        upd.run(f.path, src.id, f.rel, f.dir, f.name, path.extname(f.name).toLowerCase(), f.size, f.mtime, f.oshash,
          ...vals, t, movedFrom.id);
        touched.push(movedFrom.id); stats.moved++;
        existing.delete(movedFrom.path);
      } else {
        const r = ins.run(f.path, src.id, f.rel, f.dir, f.name, path.extname(f.name).toLowerCase(), f.size, f.mtime,
          f.oshash, ...vals, Math.min(t, Math.floor(f.birth || f.mtime || t)), t, stages);
        touched.push(Number(r.lastInsertRowid)); stats.added++;
      }
    }
    const miss = db.prepare('UPDATE files SET missing = 1 WHERE id = ? AND missing = 0');
    for (const [p, r] of existing) {
      if (!seenPaths.has(p) && miss.run(r.id).changes) stats.missing++;
    }
    applyFolderKnowledge(src, roles, touched, subCats);
    if (legacy) importLegacyScenes(legacy, touched);
    db.prepare('UPDATE sources SET last_scan = ?, file_count = ? WHERE id = ?').run(t, files.length, src.id);
  });
  try { legacy && legacy.close(); } catch (_) {}

  progress({ phase: 'index', text: 'Aggiorno la ricerca…' });
  refreshFts(touched);
  markDuplicates();
  return stats;
}

// Le cartelle dicono già molto: tipologia (cartella di primo livello) e
// performer (sottocartella di un contenitore di performer) sono certi.
function applyFolderKnowledge(src, roles, ids, subCats) {
  const upCat = db.prepare('INSERT INTO categories(name, source_id, folder) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET folder = COALESCE(categories.folder, excluded.folder)');
  const catId = db.prepare('SELECT id FROM categories WHERE name = ?');
  for (const [dir, role] of Object.entries(roles)) {
    if (role === 'category' || role === 'category_performers') upCat.run(dir, src.id, dir);
  }
  const perfByName = db.prepare('SELECT id FROM performers WHERE name = ? COLLATE NOCASE ORDER BY stash_id IS NULL LIMIT 1');
  const perfIns = db.prepare('INSERT INTO performers(name, folder, created_at) VALUES(?,?,?)');
  const perfFolder = db.prepare('UPDATE performers SET folder = COALESCE(folder, ?) WHERE id = ?');
  const delCat = db.prepare("DELETE FROM file_categories WHERE file_id = ? AND source = 'folder'");
  const delPerf = db.prepare("DELETE FROM file_performers WHERE file_id = ? AND source = 'folder'");
  const insCat = db.prepare("INSERT OR REPLACE INTO file_categories(file_id, category_id, kind, conf, score, source, reason) VALUES(?,?,'primary','certain',1,'folder','È già in questa cartella')");
  const insPerf = db.prepare("INSERT INTO file_performers(file_id, performer_id, source, conf, score) VALUES(?,?,'folder','certain',1) ON CONFLICT(file_id, performer_id) DO NOTHING");
  const get = db.prepare('SELECT ctx_category, perf_folder, path FROM files WHERE id = ?');
  const insSub = db.prepare("INSERT OR REPLACE INTO file_categories(file_id, category_id, kind, conf, score, source, reason) VALUES(?,?,'complementary','certain',1,'folder','È in questa sottocartella')");
  const perfCache = new Map();
  for (const id of ids) {
    const f = get.get(id);
    delCat.run(id); delPerf.run(id);
    if (f.ctx_category) {
      const c = catId.get(f.ctx_category);
      if (c) {
        db.prepare("DELETE FROM file_categories WHERE file_id = ? AND kind = 'primary' AND source <> 'user'").run(id);
        insCat.run(id, c.id);
      }
    }
    const sub = subCats && subCats.get(f.path);
    if (sub) {
      const subName = sub.split(path.sep).pop();
      upCat.run(subName, src.id, sub);
      const c = catId.get(subName);
      if (c) insSub.run(id, c.id);
    }
    if (f.perf_folder) {
      const name = f.perf_folder.split(path.sep).pop();
      let pid = perfCache.get(name.toLowerCase());
      if (!pid) {
        const joined = faces.mergedInto('n:' + name.toLowerCase());
        const p = joined ? { id: joined } : perfByName.get(name);
        pid = p ? p.id : Number(perfIns.run(name, f.perf_folder, now()).lastInsertRowid);
        if (p) perfFolder.run(f.perf_folder, p.id);
        perfCache.set(name.toLowerCase(), pid);
      }
      insPerf.run(id, pid);
    }
  }
}

// Scene già riconosciute dall'organizer (OSHASH o PHASH su StashDB).
function importLegacyScenes(legacy, ids) {
  let lookup, vhash;
  try {
    lookup = legacy.prepare('SELECT value FROM lookup WHERE kind = ? AND key = ?');
    vhash = legacy.prepare('SELECT phash, duration FROM vhash WHERE oshash = ?');
  } catch (_) { return; }
  const get = db.prepare('SELECT id, oshash, scene_id FROM files WHERE id = ?');
  for (const id of ids) {
    const f = get.get(id);
    if (!f || !f.oshash) continue;
    const vh = vhash.get(f.oshash);
    if (vh) db.prepare('UPDATE files SET phash = COALESCE(phash, ?), duration = COALESCE(duration, ?) WHERE id = ?')
      .run(vh.phash || null, vh.duration || null, id);
    if (f.scene_id) continue;
    let sc = null, source = null;
    const a = lookup.get('fp:OSHASH', f.oshash);
    if (a && a.value && a.value !== 'null') { sc = jparse(a.value, null); source = 'oshash'; }
    if (!sc && vh && vh.phash) {
      const b = lookup.get('fp:PHASH', vh.phash);
      if (b && b.value && b.value !== 'null') { sc = jparse(b.value, null); source = 'phash'; }
    }
    if (sc && sc.id) setScene(id, sc, source, 'certain');
  }
}

function setScene(fileId, sc, source, conf) {
  db.prepare(`INSERT INTO scenes(stash_id, title, code, release_date, studio, duration, tags, performers, updated)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(stash_id) DO UPDATE SET title=excluded.title, code=excluded.code,
      release_date=excluded.release_date, studio=excluded.studio, duration=excluded.duration, tags=excluded.tags,
      performers=excluded.performers, updated=excluded.updated`)
    .run(sc.id, sc.title || '', sc.code || '', sc.date || '', sc.studio || '', sc.duration || null,
      JSON.stringify(sc.tags || []), JSON.stringify(sc.performers || []), now());
  db.prepare('UPDATE files SET scene_id=?, title=?, studio=?, release_date=?, scene_code=? WHERE id=?')
    .run(sc.id, sc.title || null, sc.studio || null, sc.date || null, sc.code || null, fileId);
  for (const p of sc.performers || []) {
    if (!p.name) continue;
    const pid = upsertStashPerformer(p);
    if (rejected(fileId, pid)) continue;
    db.prepare(`INSERT INTO file_performers(file_id, performer_id, source, conf, score) VALUES(?,?,?,?,1)
        ON CONFLICT(file_id, performer_id) DO UPDATE SET source = CASE WHEN file_performers.source = 'folder' THEN file_performers.source ELSE excluded.source END`)
      .run(fileId, pid, source, conf);
  }
}

// L'ultima parola dell'utente su un performer in un video: vero se lo ha escluso.
function rejected(fileId, pid) {
  const r = db.prepare("SELECT verdict FROM labels WHERE file_id = ? AND kind = 'performer' AND value = ? ORDER BY id DESC LIMIT 1").get(fileId, String(pid));
  return !!r && r.verdict === 0;
}

function upsertStashPerformer(p) {
  if (p.id) {
    const byId = db.prepare('SELECT id FROM performers WHERE stash_id = ?').get(p.id);
    if (byId) return byId.id;
    const joined = faces.mergedInto('s:' + p.id);
    if (joined) return joined;
    const byName = db.prepare('SELECT id FROM performers WHERE stash_id IS NULL AND name = ? COLLATE NOCASE LIMIT 1').get(p.name);
    if (byName) {
      db.prepare('UPDATE performers SET stash_id=?, aliases=?, gender=? WHERE id=?')
        .run(p.id, JSON.stringify(p.aliases || []), p.gender || null, byName.id);
      return byName.id;
    }
  } else {
    const byName = db.prepare('SELECT id FROM performers WHERE name = ? COLLATE NOCASE LIMIT 1').get(p.name);
    if (byName) return byName.id;
  }
  return Number(db.prepare('INSERT INTO performers(name, stash_id, aliases, gender, created_at) VALUES(?,?,?,?,?)')
    .run(p.name, p.id || null, JSON.stringify(p.aliases || []), p.gender || null, now()).lastInsertRowid);
}

// Duplicati: stessa scena StashDB o stessa impronta OSHASH su file diversi.
function markDuplicates() {
  tx(() => {
    db.exec('UPDATE files SET dup_group = NULL WHERE dup_group IS NOT NULL');
    db.exec(`UPDATE files SET dup_group = (SELECT MIN(g.id) FROM files g WHERE g.missing = 0 AND
        ((g.oshash = files.oshash AND files.oshash IS NOT NULL) OR (g.scene_id = files.scene_id AND files.scene_id IS NOT NULL)))
      WHERE missing = 0 AND (
        (oshash IS NOT NULL AND (SELECT COUNT(*) FROM files o WHERE o.oshash = files.oshash AND o.missing = 0) > 1) OR
        (scene_id IS NOT NULL AND (SELECT COUNT(*) FROM files s WHERE s.scene_id = files.scene_id AND s.missing = 0) > 1))`);
  });
}

function refreshFts(ids) {
  const del = db.prepare('DELETE FROM files_fts WHERE rowid = ?');
  const ins = db.prepare('INSERT INTO files_fts(rowid, name, title, performers, tags, studio, folder) VALUES(?,?,?,?,?,?,?)');
  const get = db.prepare(`SELECT f.id, f.name, f.title, f.studio, f.folder, f.missing,
      (SELECT group_concat(p.name || ' ' || p.aliases, ' ') FROM file_performers fp JOIN performers p ON p.id = fp.performer_id WHERE fp.file_id = f.id) AS perf,
      (SELECT group_concat(t.label, ' ') FROM file_tags ft JOIN tags t ON t.id = ft.tag_id WHERE ft.file_id = f.id) AS tg,
      (SELECT group_concat(c.name, ' ') FROM file_categories fc JOIN categories c ON c.id = fc.category_id WHERE fc.file_id = f.id) AS cat
    FROM files f WHERE f.id = ?`);
  tx(() => {
    for (const id of ids) {
      del.run(id);
      const f = get.get(id);
      if (!f || f.missing) continue;
      const perf = String(f.perf || '').replace(/[[\]",]/g, ' ');
      ins.run(id, f.name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' '), f.title || '', perf,
        [f.tg, f.cat].filter(Boolean).join(' '), f.studio || '', String(f.folder || '').replace(/[\\/]+/g, ' '));
    }
  });
}

async function scan({ sourceId } = {}) {
  if (busy.scan) throw new Error('scansione già in corso');
  const sources = sourceId ? listSources().filter(s => s.id === sourceId) : listSources();
  const results = [];
  busy.scan = true;
  try {
    for (const s of sources) {
      const src = db.prepare('SELECT * FROM sources WHERE id = ?').get(s.id);
      if (!fs.existsSync(src.path)) { results.push({ sourceId: s.id, error: 'cartella non raggiungibile' }); continue; }
      const stats = await scanSource(src, p => emit('scan', { sourceId: s.id, name: s.name, ...p }));
      results.push({ sourceId: s.id, ...stats });
      emit('scan', { sourceId: s.id, name: s.name, phase: 'done', stats });
    }
  } finally { busy.scan = null; }
  applyHidden();
  emit('changed', { reason: 'scan' });
  probeMissing();
  return { results };
}

// Durata, risoluzione e codec letti dall'intestazione del file (ffmpeg -i):
// servono a filtri, ordinamenti e gruppi. Non è analisi del contenuto.
let probing = false;
async function probeMissing() {
  if (probing || !cfg.ffmpeg) return;
  probing = true;
  try {
    const todo = db.prepare("SELECT id, path FROM files WHERE missing = 0 AND (height IS NULL OR duration IS NULL) AND json_extract(stages, '$.probe') IS NULL ORDER BY added_at DESC").all();
    if (!todo.length) return;
    const upd = db.prepare('UPDATE files SET duration = COALESCE(?, duration), width = COALESCE(?, width), height = COALESCE(?, height), vcodec = COALESCE(?, vcodec), acodec = COALESCE(?, acodec) WHERE id = ?');
    let done = 0;
    emit('probe', { done, total: todo.length });
    await pool(todo, 3, async (f) => {
      const r = await runFfmpeg(['-hide_banner', '-i', f.path], 20000);
      const info = parseProbe(r.stderr);
      upd.run(info.duration || null, info.width || null, info.height || null, info.vcodec || null, info.acodec || null, f.id);
      setStage(f.id, 'probe', 1);
      done++;
      if (done % 50 === 0) emit('probe', { done, total: todo.length });
      if (done % 1000 === 0) emit('changed', { reason: 'probe' });
    });
    emit('probe', { done, total: todo.length, finished: true });
    emit('changed', { reason: 'probe' });
  } finally { probing = false; }
}

// ─── interrogazioni ────────────────────────────────────────────────────
function ftsQuery(q) {
  const toks = String(q || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter(t => t.length >= 2).slice(0, 8);
  return toks.length ? toks.map(t => `"${t}"*`).join(' AND ') : null;
}

const SORTS = {
  added: 'f.added_at', name: 'f.name COLLATE NOCASE', duration: 'f.duration', size: 'f.size',
  played: 'f.last_played', plays: 'f.play_count', resolution: 'f.height', date: 'f.release_date',
  folder: 'f.folder COLLATE NOCASE', studio: 'f.studio COLLATE NOCASE', title: 'COALESCE(f.title, f.name) COLLATE NOCASE',
  random: null,
};
// "Casuale" ha un seme: pagine diverse della stessa vista devono seguire lo stesso ordine.
function sortSql(sort) {
  if (sort.by === 'random') { const s = 100003 + (Math.abs(+sort.seed | 0) % 899000); return `((f.id + 17) * ${s}) % 1000003`; }
  return SORTS[sort.by] || SORTS.added;
}
const TOP_FOLDER = "CASE WHEN instr(f.folder, '\\') > 0 THEN substr(f.folder, 1, instr(f.folder, '\\') - 1) ELSE f.folder END";
const RES_BUCKET = "CASE WHEN f.height >= 2000 THEN '4k' WHEN f.height >= 1000 THEN '1080' WHEN f.height >= 700 THEN '720' WHEN f.height > 0 THEN 'sd' ELSE 'unknown' END";
const DUR_BUCKET = "CASE WHEN f.duration IS NULL THEN 'unknown' WHEN f.duration < 600 THEN 'lt10' WHEN f.duration < 1800 THEN '10to30' WHEN f.duration < 3600 THEN '30to60' ELSE 'gt60' END";
const RES_RANGE = { '4k': [2000, null], '1080': [1000, 1999], '720': [700, 999], sd: [1, 699] };
const DUR_RANGE = { lt10: [null, 599.99], '10to30': [600, 1799.99], '30to60': [1800, 3599.99], gt60: [3600, null] };

function buildWhere(fl) {
  const w = [], p = [];
  if (fl.collection === 'missing') w.push('f.missing = 1'); else w.push('f.missing = 0');
  if (!fl.showHidden && !(fl.ids && fl.ids.length) && !targetsHidden(fl)) w.push('f.hidden = 0');
  if (fl.sourceId) { w.push('f.source_id = ?'); p.push(fl.sourceId); }
  if (fl.folder) { w.push("(f.folder = ? OR f.folder LIKE ? ESCAPE '!')"); p.push(fl.folder, fl.folder.replace(/[!%_]/g, '!$&') + path.sep + '%'); }
  if (fl.performerId) { w.push('f.id IN (SELECT fp.file_id FROM file_performers fp WHERE fp.performer_id = ?)'); p.push(fl.performerId); }
  if (fl.categoryId) {
    w.push('f.id IN (SELECT fc.file_id FROM file_categories fc WHERE fc.category_id = ?' + (fl.categoryKind ? ' AND fc.kind = ?' : '') + ')');
    p.push(fl.categoryId); if (fl.categoryKind) p.push(fl.categoryKind);
  }
  if (fl.tagId) { w.push('f.id IN (SELECT ft.file_id FROM file_tags ft WHERE ft.tag_id = ?)'); p.push(fl.tagId); }
  if (fl.studio) { w.push('f.studio = ?'); p.push(fl.studio); }
  if (fl.minDuration) { w.push('f.duration >= ?'); p.push(fl.minDuration); }
  if (fl.maxDuration) { w.push('f.duration <= ?'); p.push(fl.maxDuration); }
  if (fl.minHeight) { w.push('f.height >= ?'); p.push(fl.minHeight); }
  if (fl.maxHeight) { w.push('f.height <= ?'); p.push(fl.maxHeight); }
  if (fl.resUnknown) w.push('(f.height IS NULL OR f.height = 0)');
  if (fl.durUnknown) w.push('f.duration IS NULL');
  if (fl.minSize) { w.push('f.size >= ?'); p.push(fl.minSize); }
  if (fl.maxSize) { w.push('f.size <= ?'); p.push(fl.maxSize); }
  if (fl.exts && fl.exts.length) { w.push(`f.ext IN (${fl.exts.map(() => '?').join(',')})`); p.push(...fl.exts.map(e => (e.startsWith('.') ? e : '.' + e).toLowerCase())); }
  if (fl.addedDays) { w.push('f.added_at >= ?'); p.push(now() - fl.addedDays * 86400); }
  if (fl.addedMonth) { w.push("strftime('%Y-%m', f.added_at, 'unixepoch') = ?"); p.push(fl.addedMonth); }
  if (fl.year) { w.push('substr(f.release_date, 1, 4) = ?'); p.push(String(fl.year)); }
  if (fl.noYear) w.push("(f.release_date IS NULL OR f.release_date = '')");
  if (fl.topFolder != null) { w.push(`${TOP_FOLDER} = ?`); p.push(fl.topFolder); }
  if (fl.noStudio) w.push("(f.studio IS NULL OR f.studio = '')");
  if (fl.favorite) w.push('f.favorite = 1');
  if (fl.unsorted) w.push('f.unsorted = 1');
  if (fl.duplicates) w.push('f.dup_group IS NOT NULL');
  if (fl.watched === 'yes') w.push('f.play_count > 0');
  if (fl.watched === 'no') w.push('(f.play_count IS NULL OR f.play_count = 0)');
  if (fl.identified === 'yes') w.push('f.scene_id IS NOT NULL');
  if (fl.identified === 'no') w.push('f.scene_id IS NULL');
  if (fl.hasPerformer === 'yes') w.push('EXISTS (SELECT 1 FROM file_performers fp WHERE fp.file_id = f.id)');
  if (fl.hasPerformer === 'no') w.push('NOT EXISTS (SELECT 1 FROM file_performers fp WHERE fp.file_id = f.id)');
  if (fl.noCategory) w.push("NOT EXISTS (SELECT 1 FROM file_categories fc WHERE fc.file_id = f.id AND fc.kind = 'primary')");
  if (fl.ids && fl.ids.length) { w.push(`f.id IN (${fl.ids.map(() => '?').join(',')})`); p.push(...fl.ids); }
  switch (fl.collection) {
    case 'unsorted': w.push('f.unsorted = 1'); break;
    case 'unanalyzed': w.push("json_extract(f.stages, '$.faces') IS NULL"); break;
    case 'faceCheck': w.push("EXISTS (SELECT 1 FROM faces fa WHERE fa.file_id = f.id AND fa.source = 'auto' AND fa.performer_id IS NOT NULL AND fa.conf IN ('probable','possible'))"); break;
    case 'noPerformer': w.push('NOT EXISTS (SELECT 1 FROM file_performers fp WHERE fp.file_id = f.id)'); break;
    case 'noCategory': w.push("NOT EXISTS (SELECT 1 FROM file_categories fc WHERE fc.file_id = f.id AND fc.kind = 'primary')"); break;
    case 'duplicates': w.push('f.dup_group IS NOT NULL'); break;
    case 'recent': w.push('f.added_at >= ?'); p.push(now() - 14 * 86400); break;
    case 'favorites': w.push('f.favorite = 1'); break;
    case 'identified': w.push('f.scene_id IS NOT NULL'); break;
    case 'suggested': w.push("EXISTS (SELECT 1 FROM file_categories fc WHERE fc.file_id = f.id AND fc.source NOT IN ('folder','user'))"); break;
    default: break;
  }
  const fq = ftsQuery(fl.q);
  if (fq) { w.push('f.id IN (SELECT rowid FROM files_fts WHERE files_fts MATCH ?)'); p.push(fq); }
  return { where: w.join(' AND '), params: p };
}

function enrich(rows) {
  if (!rows.length) return rows;
  const ids = rows.map(r => r.id);
  const qs = ids.map(() => '?').join(',');
  const perfs = db.prepare(`SELECT fp.file_id, p.id, p.name, fp.conf, fp.source FROM file_performers fp
      JOIN performers p ON p.id = fp.performer_id WHERE fp.file_id IN (${qs}) ORDER BY p.name`).all(...ids);
  const cats = db.prepare(`SELECT fc.file_id, c.id, c.name, fc.kind, fc.conf, fc.source FROM file_categories fc
      JOIN categories c ON c.id = fc.category_id WHERE fc.file_id IN (${qs}) ORDER BY fc.kind, fc.score DESC`).all(...ids);
  const by = (list) => { const m = new Map(); for (const x of list) { if (!m.has(x.file_id)) m.set(x.file_id, []); m.get(x.file_id).push(x); } return m; };
  const pm = by(perfs), cm = by(cats);
  return rows.map(r => ({
    ...r,
    performers: (pm.get(r.id) || []).map(({ id, name, conf, source }) => ({ id, name, conf, source })),
    categories: (cm.get(r.id) || []).map(({ id, name, kind, conf, source }) => ({ id, name, kind, conf, source })),
  }));
}

function query({ filters = {}, sort = {}, offset = 0, limit = 100 } = {}) {
  const { where, params } = buildWhere(filters);
  const total = db.prepare(`SELECT COUNT(*) n FROM files f WHERE ${where}`).get(...params).n;
  const by = sortSql(sort);
  const dir = sort.dir === 'asc' ? 'ASC' : 'DESC';
  const lim = Math.max(1, Math.min(PAGE_MAX, limit | 0));
  const rows = db.prepare(`SELECT f.id, f.oshash, f.path, f.name, f.folder, f.size, f.duration, f.width, f.height,
      f.title, f.studio, f.release_date, f.scene_id, f.favorite, f.thumb, f.unsorted, f.dup_group, f.added_at
    FROM files f WHERE ${where} ORDER BY ${by} ${dir} NULLS LAST, f.id DESC LIMIT ? OFFSET ?`)
    .all(...params, lim, Math.max(0, offset | 0));
  return { total, offset, rows: enrich(rows) };
}

// Raggruppamento: ogni gruppo porta con sé il filtro che lo apre.
function groups({ filters = {}, by = 'category', limit = 300 } = {}) {
  const { where, params } = buildWhere(filters);
  const lim = Math.max(1, Math.min(1000, limit | 0));
  const all = (sql, ...extra) => db.prepare(sql).all(...params, ...extra);
  const count = (extraWhere) => db.prepare(`SELECT COUNT(*) n FROM files f WHERE ${where} AND ${extraWhere}`).get(...params).n;
  let out = [];
  switch (by) {
    case 'category': {
      out = all(`SELECT c.id, c.name, COUNT(*) n FROM files f JOIN file_categories fc ON fc.file_id = f.id AND fc.kind = 'primary'
          JOIN categories c ON c.id = fc.category_id WHERE ${where} GROUP BY c.id ORDER BY n DESC LIMIT ?`, lim)
        .map(r => ({ key: 'c' + r.id, label: r.name, n: r.n, filter: { categoryId: r.id, categoryKind: 'primary' } }));
      const none = count("NOT EXISTS (SELECT 1 FROM file_categories fc WHERE fc.file_id = f.id AND fc.kind = 'primary')");
      if (none) out.push({ key: 'c-none', label: 'Senza categoria', n: none, filter: { noCategory: true } });
      break;
    }
    case 'performer': {
      out = all(`SELECT p.id, p.name, COUNT(*) n FROM files f JOIN file_performers fp ON fp.file_id = f.id
          JOIN performers p ON p.id = fp.performer_id WHERE ${where} GROUP BY p.id ORDER BY n DESC, p.name COLLATE NOCASE LIMIT ?`, lim)
        .map(r => ({ key: 'p' + r.id, label: r.name, n: r.n, filter: { performerId: r.id } }));
      const none = count('NOT EXISTS (SELECT 1 FROM file_performers fp WHERE fp.file_id = f.id)');
      if (none) out.push({ key: 'p-none', label: 'Senza performer', n: none, filter: { hasPerformer: 'no' } });
      break;
    }
    case 'studio': {
      out = all(`SELECT f.studio, COUNT(*) n FROM files f WHERE ${where} AND f.studio IS NOT NULL AND f.studio <> ''
          GROUP BY f.studio ORDER BY n DESC LIMIT ?`, lim)
        .map(r => ({ key: 's' + r.studio, label: r.studio, n: r.n, filter: { studio: r.studio } }));
      const none = count("(f.studio IS NULL OR f.studio = '')");
      if (none) out.push({ key: 's-none', label: 'Studio sconosciuto', n: none, filter: { noStudio: true } });
      break;
    }
    case 'folder': {
      out = all(`SELECT f.source_id, s.name AS source, ${TOP_FOLDER} AS top, COUNT(*) n FROM files f LEFT JOIN sources s ON s.id = f.source_id
          WHERE ${where} GROUP BY f.source_id, top ORDER BY s.name COLLATE NOCASE, top COLLATE NOCASE LIMIT ?`, lim)
        .map(r => ({ key: 'f' + r.source_id + ':' + r.top, label: r.top || '(radice)', hint: r.source, n: r.n, filter: { sourceId: r.source_id, topFolder: r.top || '' } }));
      break;
    }
    case 'year': {
      out = all(`SELECT substr(f.release_date, 1, 4) y, COUNT(*) n FROM files f WHERE ${where} AND f.release_date IS NOT NULL AND f.release_date <> ''
          GROUP BY y ORDER BY y DESC LIMIT ?`, lim)
        .map(r => ({ key: 'y' + r.y, label: r.y, n: r.n, filter: { year: r.y } }));
      const none = count("(f.release_date IS NULL OR f.release_date = '')");
      if (none) out.push({ key: 'y-none', label: 'Anno sconosciuto', n: none, filter: { noYear: true } });
      break;
    }
    case 'resolution': {
      const labels = { '4k': '4K', '1080': '1080p', '720': '720p', sd: 'Sotto i 720p', unknown: 'Non ancora letta' };
      const order = ['4k', '1080', '720', 'sd', 'unknown'];
      out = all(`SELECT ${RES_BUCKET} b, COUNT(*) n FROM files f WHERE ${where} GROUP BY b`)
        .sort((a, b) => order.indexOf(a.b) - order.indexOf(b.b))
        .map(r => {
          const rg = RES_RANGE[r.b];
          const filter = rg ? { minHeight: rg[0], ...(rg[1] ? { maxHeight: rg[1] } : {}) } : { resUnknown: true };
          return { key: 'r' + r.b, label: labels[r.b], n: r.n, filter };
        });
      break;
    }
    case 'duration': {
      const labels = { lt10: 'Meno di 10 minuti', '10to30': '10–30 minuti', '30to60': '30–60 minuti', gt60: 'Più di un\'ora', unknown: 'Durata non ancora letta' };
      const order = ['lt10', '10to30', '30to60', 'gt60', 'unknown'];
      out = all(`SELECT ${DUR_BUCKET} b, COUNT(*) n FROM files f WHERE ${where} GROUP BY b`)
        .sort((a, b) => order.indexOf(a.b) - order.indexOf(b.b))
        .map(r => {
          const rg = DUR_RANGE[r.b];
          const filter = rg ? { ...(rg[0] ? { minDuration: rg[0] } : {}), ...(rg[1] ? { maxDuration: rg[1] } : {}) } : { durUnknown: true };
          return { key: 'd' + r.b, label: labels[r.b], n: r.n, filter };
        });
      break;
    }
    case 'added': {
      out = all(`SELECT strftime('%Y-%m', f.added_at, 'unixepoch') m, COUNT(*) n FROM files f WHERE ${where} GROUP BY m ORDER BY m DESC LIMIT ?`, lim)
        .map(r => ({ key: 'm' + r.m, label: r.m, n: r.n, filter: { addedMonth: r.m } }));
      break;
    }
    default: throw new Error('raggruppamento sconosciuto: ' + by);
  }
  return { groups: out };
}

// Valori disponibili per i filtri (estensioni presenti, anni).
function filterOptions() {
  const exts = db.prepare("SELECT ext, COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND ext IS NOT NULL GROUP BY ext ORDER BY n DESC").all();
  const years = db.prepare("SELECT substr(release_date, 1, 4) y, COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND release_date IS NOT NULL AND release_date <> '' GROUP BY y ORDER BY y DESC").all();
  return { exts, years };
}

function ids({ filters = {}, sort = {} } = {}) {
  const { where, params } = buildWhere(filters);
  const by = sortSql(sort);
  return db.prepare(`SELECT f.id FROM files f WHERE ${where} ORDER BY ${by} ${sort.dir === 'asc' ? 'ASC' : 'DESC'} NULLS LAST, f.id DESC`)
    .all(...params).map(r => r.id);
}

function facets() {
  const count = (sql, ...p) => db.prepare(sql).get(...p).n;
  const collections = {
    all: count('SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0'),
    unsorted: count('SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND unsorted = 1'),
    unanalyzed: count("SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND json_extract(stages, '$.faces') IS NULL"),
    faceCheck: count("SELECT COUNT(DISTINCT fa.file_id) n FROM faces fa JOIN files f ON f.id = fa.file_id WHERE f.missing = 0 AND f.hidden = 0 AND fa.source = 'auto' AND fa.performer_id IS NOT NULL AND fa.conf IN ('probable','possible')"),
    noPerformer: count('SELECT COUNT(*) n FROM files f WHERE missing = 0 AND hidden = 0 AND NOT EXISTS (SELECT 1 FROM file_performers fp WHERE fp.file_id = f.id)'),
    noCategory: count("SELECT COUNT(*) n FROM files f WHERE missing = 0 AND hidden = 0 AND NOT EXISTS (SELECT 1 FROM file_categories fc WHERE fc.file_id = f.id AND fc.kind = 'primary')"),
    duplicates: count('SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND dup_group IS NOT NULL'),
    recent: count('SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND added_at >= ?', now() - 14 * 86400),
    favorites: count('SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND favorite = 1'),
    identified: count('SELECT COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND scene_id IS NOT NULL'),
    suggested: count("SELECT COUNT(DISTINCT fc.file_id) n FROM file_categories fc JOIN files f ON f.id = fc.file_id WHERE f.missing = 0 AND f.hidden = 0 AND fc.source NOT IN ('folder','user')"),
    missing: count('SELECT COUNT(*) n FROM files WHERE missing = 1'),
  };
  const performers = db.prepare(`SELECT p.id, p.name, p.stash_id, p.image_url, p.folder, COUNT(fp.file_id) n
      FROM performers p JOIN file_performers fp ON fp.performer_id = p.id JOIN files f ON f.id = fp.file_id AND f.missing = 0 AND f.hidden = 0
      GROUP BY p.id ORDER BY n DESC, p.name COLLATE NOCASE`).all();
  const categories = db.prepare(`SELECT c.id, c.name, c.folder,
      SUM(CASE WHEN fc.kind = 'primary' AND f.id IS NOT NULL THEN 1 ELSE 0 END) n,
      SUM(CASE WHEN fc.kind = 'complementary' AND f.id IS NOT NULL THEN 1 ELSE 0 END) also
      FROM categories c LEFT JOIN file_categories fc ON fc.category_id = c.id
      LEFT JOIN files f ON f.id = fc.file_id AND f.missing = 0 AND f.hidden = 0
      GROUP BY c.id ORDER BY c.name COLLATE NOCASE`).all();
  const tags = db.prepare(`SELECT t.id, t.label, t.color, COUNT(ft.file_id) n FROM tags t
      JOIN file_tags ft ON ft.tag_id = t.id JOIN files f ON f.id = ft.file_id AND f.missing = 0 AND f.hidden = 0
      GROUP BY t.id ORDER BY n DESC, t.label COLLATE NOCASE`).all();
  const studios = db.prepare(`SELECT studio AS name, COUNT(*) n FROM files WHERE missing = 0 AND hidden = 0 AND studio IS NOT NULL AND studio <> ''
      GROUP BY studio ORDER BY n DESC LIMIT 300`).all();
  return { sources: listSources(), collections, performers, categories, tags, studios, hidden: hiddenFolders().hidden };
}

function fileDetail({ id }) {
  const f = db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  if (!f) throw new Error('file non trovato');
  const [row] = enrich([f]);
  row.stages = jparse(f.stages, {});
  row.scene = f.scene_id ? db.prepare('SELECT * FROM scenes WHERE stash_id = ?').get(f.scene_id) : null;
  if (row.scene) { row.scene.tags = jparse(row.scene.tags, []); row.scene.performers = jparse(row.scene.performers, []); }
  row.tags = db.prepare('SELECT t.id, t.label, t.color, ft.source FROM file_tags ft JOIN tags t ON t.id = ft.tag_id WHERE ft.file_id = ? ORDER BY t.label').all(id);
  row.appearances = db.prepare(`SELECT a.performer_id, p.name, a.t_start, a.t_end, a.score FROM appearances a
      JOIN performers p ON p.id = a.performer_id WHERE a.file_id = ? ORDER BY a.t_start`).all(id);
  row.faces = faces.facesOf(id);
  row.segments = db.prepare('SELECT t, labels FROM segments WHERE file_id = ? ORDER BY t').all(id).map(s => ({ t: s.t, labels: jparse(s.labels, []) }));
  row.reasons = db.prepare(`SELECT c.name, fc.kind, fc.conf, fc.score, fc.source, fc.reason FROM file_categories fc
      JOIN categories c ON c.id = fc.category_id WHERE fc.file_id = ? ORDER BY fc.kind, fc.score DESC`).all(id);
  row.duplicates = f.dup_group ? db.prepare('SELECT id, path, size, width, height, duration FROM files WHERE dup_group = ? AND id <> ? AND missing = 0').all(f.dup_group, id) : [];
  return row;
}

function performerDetail({ id }) {
  const p = db.prepare('SELECT * FROM performers WHERE id = ?').get(id);
  if (!p) throw new Error('performer non trovato');
  p.aliases = jparse(p.aliases, []);
  p.count = db.prepare('SELECT COUNT(*) n FROM file_performers fp JOIN files f ON f.id = fp.file_id AND f.missing = 0 WHERE fp.performer_id = ?').get(id).n;
  p.categories = db.prepare(`SELECT c.name, COUNT(*) n FROM file_performers fp JOIN file_categories fc ON fc.file_id = fp.file_id AND fc.kind = 'primary'
      JOIN categories c ON c.id = fc.category_id WHERE fp.performer_id = ? GROUP BY c.id ORDER BY n DESC`).all(id);
  p.coStars = db.prepare(`SELECT p2.id, p2.name, COUNT(*) n FROM file_performers a JOIN file_performers b ON b.file_id = a.file_id AND b.performer_id <> a.performer_id
      JOIN performers p2 ON p2.id = b.performer_id WHERE a.performer_id = ? GROUP BY p2.id ORDER BY n DESC LIMIT 12`).all(id);
  return p;
}

// ─── modifiche dall'interfaccia ────────────────────────────────────────
function setFavorite({ ids: list, value }) {
  const st = db.prepare('UPDATE files SET favorite = ? WHERE id = ?');
  tx(() => { for (const id of list || []) st.run(value ? 1 : 0, id); });
  return { ok: true };
}
function ensureTag(label, color, kind) {
  db.prepare('INSERT INTO tags(label, color, kind) VALUES(?,?,?) ON CONFLICT(label) DO UPDATE SET color = COALESCE(excluded.color, tags.color)')
    .run(label, color || null, kind || null);
  return db.prepare('SELECT id FROM tags WHERE label = ?').get(label).id;
}
function addTag({ ids: list, label, color, source }) {
  const lbl = String(label || '').trim();
  if (!lbl) throw new Error('etichetta vuota');
  const tid = ensureTag(lbl, color);
  const st = db.prepare('INSERT OR IGNORE INTO file_tags(file_id, tag_id, source) VALUES(?,?,?)');
  tx(() => { for (const id of list || []) st.run(id, tid, source || 'user'); });
  refreshFts(list || []);
  return { ok: true, tagId: tid };
}
function removeTag({ ids: list, tagId }) {
  const st = db.prepare('DELETE FROM file_tags WHERE file_id = ? AND tag_id = ?');
  tx(() => { for (const id of list || []) st.run(id, tagId); });
  refreshFts(list || []);
  return { ok: true };
}
function played({ id }) {
  db.prepare('UPDATE files SET play_count = play_count + 1, last_played = ? WHERE id = ?').run(now(), id);
  return { ok: true };
}
// Dopo uno spostamento eseguito da organizer.py: il catalogo segue i file.
function relocate({ moves }) {
  const sources = listSources();
  const srcOf = p => sources.filter(s => p.toLowerCase().startsWith(s.path.toLowerCase() + path.sep)).sort((a, b) => b.path.length - a.path.length)[0];
  const st = db.prepare('UPDATE files SET path=?, source_id=?, rel=?, folder=?, name=?, ext=?, unsorted=?, role=?, ctx_category=?, perf_folder=?, seen_at=?, missing=0 WHERE path=?');
  const touched = [];
  const subCats = new Map();
  const unsortedNames = new Set(DEFAULT_UNSORTED.map(norm));
  const tests = new Map();
  const testFor = (src, extraDirs) => {
    if (!tests.has(src.id)) {
      const dirs = db.prepare('SELECT folder AS dir FROM files WHERE source_id = ? AND missing = 0').all(src.id);
      tests.set(src.id, containerTest(dirs.concat(extraDirs.filter(d => d.src === src.id)), unsortedNames));
    }
    return tests.get(src.id);
  };
  const plan = (moves || []).map(m => {
    const src = srcOf(m.to);
    const rel = src ? path.relative(src.path, m.to) : null;
    const dir = rel ? path.dirname(rel) : null;
    return { m, src, rel, dir: dir === '.' ? '' : dir };
  });
  const extra = plan.filter(x => x.src && x.dir).map(x => ({ dir: x.dir, src: x.src.id }));
  tx(() => {
    for (const { m, src, rel, dir } of plan) {
      const parts = dir ? dir.split(path.sep) : [];
      const ctx = src ? (context(parts, src.roles, unsortedNames, testFor(src, extra)) || {}) : {};
      if (ctx.subCategory) subCats.set(m.to, ctx.subCategory);
      const r = db.prepare('SELECT id FROM files WHERE path = ?').get(m.from);
      st.run(m.to, src ? src.id : null, rel, dir, path.basename(m.to), path.extname(m.to).toLowerCase(),
        ctx.unsorted || 0, ctx.role || null, ctx.category || null, ctx.perfFolder || null, now(), m.from);
      if (r) touched.push(r.id);
    }
    const bySrc = new Map();
    for (const id of touched) {
      const f = db.prepare('SELECT source_id FROM files WHERE id = ?').get(id);
      if (!f || !f.source_id) continue;
      if (!bySrc.has(f.source_id)) bySrc.set(f.source_id, []);
      bySrc.get(f.source_id).push(id);
    }
    for (const [sid, list] of bySrc) {
      const s = sources.find(x => x.id === sid);
      applyFolderKnowledge(s, s.roles, list, subCats);
    }
  });
  refreshFts(touched);
  applyHidden();
  emit('changed', { reason: 'relocate', ids: touched });
  return { ok: true, updated: touched.length };
}

// ─── migrazione dei dati del player ────────────────────────────────────
function importLegacy({ sourceId, fileTags, favorites }) {
  const key = 'legacy:' + (sourceId || 'all');
  if (db.prepare('SELECT 1 FROM meta WHERE key = ?').get(key)) return { skipped: true };
  const byPath = db.prepare('SELECT id FROM files WHERE path = ? COLLATE NOCASE');
  let tagged = 0, fav = 0;
  const touched = [];
  tx(() => {
    for (const [p, list] of Object.entries(fileTags || {})) {
      const f = byPath.get(path.resolve(p));
      if (!f || !Array.isArray(list)) continue;
      for (const t of list) {
        if (!t || !t.label) continue;
        const tid = ensureTag(String(t.label), t.color);
        db.prepare("INSERT OR IGNORE INTO file_tags(file_id, tag_id, source) VALUES(?,?,'player')").run(f.id, tid);
        tagged++;
      }
      touched.push(f.id);
    }
    // I preferiti del player sono per nome file, non per percorso.
    const byName = db.prepare('UPDATE files SET favorite = 1 WHERE name = ? AND missing = 0');
    for (const n of favorites || []) fav += Number(byName.run(String(n)).changes || 0);
  });
  refreshFts(touched);
  db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)').run(key, String(now()));
  return { tagged, favorites: fav };
}

// ─── risultati del motore di analisi ───────────────────────────────────
function setStage(fileId, stage, value) {
  db.prepare("UPDATE files SET stages = json_set(stages, '$.' || ?, ?) WHERE id = ?").run(stage, value, fileId);
}
function ingest({ kind, fileId, data }) {
  switch (kind) {
    case 'probe': {
      db.prepare('UPDATE files SET duration=COALESCE(?, duration), width=?, height=?, vcodec=?, acodec=? WHERE id=?')
        .run(data.duration || null, data.width || null, data.height || null, data.vcodec || null, data.acodec || null, fileId);
      setStage(fileId, 'probe', 1);
      break;
    }
    case 'scene': {
      tx(() => { setScene(fileId, data.scene, data.source, data.conf || 'certain'); setStage(fileId, 'identify', data.version || 1); });
      refreshFts([fileId]);
      break;
    }
    case 'identifyNone': setStage(fileId, 'identify', data.version || 1); break;
    case 'segments': {
      tx(() => {
        db.prepare('DELETE FROM segments WHERE file_id = ?').run(fileId);
        const st = db.prepare('INSERT INTO segments(file_id, t, labels) VALUES(?,?,?)');
        for (const s of data.segments || []) st.run(fileId, s.t, JSON.stringify(s.labels || []));
        setStage(fileId, 'vision', data.version || 1);
      });
      break;
    }
    case 'categories': {
      tx(() => {
        db.prepare("DELETE FROM file_categories WHERE file_id = ? AND source NOT IN ('folder','user')").run(fileId);
        for (const c of data.categories || []) {
          const cat = db.prepare('SELECT id FROM categories WHERE name = ?').get(c.name);
          if (!cat) continue;
          if (c.kind === 'primary' && db.prepare("SELECT 1 FROM file_categories WHERE file_id = ? AND kind = 'primary' AND source IN ('folder','user')").get(fileId)) continue;
          db.prepare('INSERT OR REPLACE INTO file_categories(file_id, category_id, kind, conf, score, source, reason) VALUES(?,?,?,?,?,?,?)')
            .run(fileId, cat.id, c.kind, c.conf, c.score, c.source || 'model', c.reason || null);
        }
        setStage(fileId, 'categories', data.version || 1);
      });
      refreshFts([fileId]);
      break;
    }
    default: throw new Error('tipo di risultato sconosciuto: ' + kind);
  }
  return { ok: true };
}

// Correzioni dell'utente: diventano etichette per il riaddestramento.
function feedback({ fileId, kind, value, verdict }) {
  db.prepare('INSERT INTO labels(file_id, kind, value, verdict, created_at) VALUES(?,?,?,?,?)').run(fileId, kind, String(value), verdict ? 1 : 0, now());
  if (kind === 'category') {
    const cat = db.prepare('SELECT id FROM categories WHERE name = ?').get(value);
    if (cat) {
      if (verdict) {
        db.prepare("DELETE FROM file_categories WHERE file_id = ? AND kind = 'primary' AND source NOT IN ('folder')").run(fileId);
        db.prepare("INSERT OR REPLACE INTO file_categories(file_id, category_id, kind, conf, score, source, reason) VALUES(?,?,'primary','certain',1,'user','Confermato da te')").run(fileId, cat.id);
      } else {
        db.prepare("DELETE FROM file_categories WHERE file_id = ? AND category_id = ? AND source NOT IN ('folder')").run(fileId, cat.id);
      }
    }
  } else if (kind === 'performer') {
    const pid = +value;
    if (verdict) db.prepare("INSERT INTO file_performers(file_id, performer_id, source, conf, score) VALUES(?,?,'user','certain',1) ON CONFLICT(file_id, performer_id) DO UPDATE SET source='user', conf='certain'").run(fileId, pid);
    else db.prepare("DELETE FROM file_performers WHERE file_id = ? AND performer_id = ? AND source <> 'folder'").run(fileId, pid);
    faces.onVerdict(fileId, pid, !!verdict);
  }
  refreshFts([fileId]);
  return { ok: true };
}

// Elenco per il motore: cosa va analizzato e con quali dati già noti.
function workList({ ids: list, filters, stages }) {
  const fileIds = list && list.length ? list : ids({ filters: filters || {} });
  const get = db.prepare('SELECT id, path, oshash, phash, duration, name, folder, stages, scene_id, ctx_category, perf_folder, unsorted FROM files WHERE id = ? AND missing = 0');
  const out = [];
  for (const id of fileIds) {
    const f = get.get(id);
    if (!f) continue;
    out.push({ ...f, stages: jparse(f.stages, {}) });
  }
  return { files: out, stages: stages || [] };
}

// Dati di addestramento: file già nelle cartelle tipologia / performer.
function trainingSet() {
  const cats = db.prepare(`SELECT f.id, f.oshash, f.name, c.name AS category FROM files f
      JOIN file_categories fc ON fc.file_id = f.id AND fc.kind = 'primary' AND fc.source IN ('folder','user')
      JOIN categories c ON c.id = fc.category_id WHERE f.missing = 0`).all();
  const perfs = db.prepare(`SELECT f.id, f.oshash, f.path, p.id AS performer_id, p.name FROM files f
      JOIN file_performers fp ON fp.file_id = f.id AND fp.source IN ('folder','user','oshash','phash')
      JOIN performers p ON p.id = fp.performer_id WHERE f.missing = 0`).all();
  const scenes = db.prepare(`SELECT f.id, f.oshash, s.tags FROM files f JOIN scenes s ON s.stash_id = f.scene_id WHERE f.missing = 0`).all()
    .map(r => ({ ...r, tags: jparse(r.tags, []) }));
  const negatives = db.prepare("SELECT file_id, kind, value FROM labels WHERE verdict = 0").all();
  return { categories: cats, performers: perfs, scenes, negatives };
}

// ─── miniature ─────────────────────────────────────────────────────────
const thumbQueue = [];
const thumbPending = new Set();
let thumbRunning = 0;
const THUMB_PARALLEL = 4;

function thumbPath(hash) { return path.join(cfg.thumbsDir, hash.slice(0, 2), hash + '.jpg'); }

function requestThumbs({ ids: list }) {
  // Le ultime richieste (le card visibili adesso) passano davanti.
  for (const id of (list || []).slice().reverse()) {
    if (thumbPending.has(id)) { const i = thumbQueue.indexOf(id); if (i > 0) { thumbQueue.splice(i, 1); thumbQueue.unshift(id); } continue; }
    thumbPending.add(id); thumbQueue.unshift(id);
  }
  if (thumbQueue.length > 4000) for (const id of thumbQueue.splice(4000)) thumbPending.delete(id);
  pumpThumbs();
  return { queued: thumbQueue.length };
}

function pumpThumbs() {
  while (thumbRunning < THUMB_PARALLEL && thumbQueue.length) {
    const id = thumbQueue.shift();
    thumbRunning++;
    makeThumb(id).catch(() => {}).finally(() => { thumbRunning--; thumbPending.delete(id); pumpThumbs(); });
  }
}

function runFfmpeg(args, timeoutMs = 30000) {
  return new Promise((resolve) => {
    if (!cfg.ffmpeg) return resolve({ code: -1, stderr: 'ffmpeg non trovato' });
    let stderr = '';
    const p = spawn(cfg.ffmpeg, args, { windowsHide: true });
    const timer = setTimeout(() => { try { p.kill(); } catch (_) {} }, timeoutMs);
    p.stderr.on('data', d => { if (stderr.length < 20000) stderr += d.toString(); });
    p.on('error', () => { clearTimeout(timer); resolve({ code: -1, stderr }); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, stderr }); });
  });
}

function parseProbe(text) {
  const out = {};
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (d) out.duration = Math.round((+d[1] * 3600 + +d[2] * 60 + +d[3]) * 100) / 100;
  const v = /Stream #\d+:\d+[^:]*: Video: (\w+)[^\n]*?, (\d{2,5})x(\d{2,5})/.exec(text);
  if (v) { out.vcodec = v[1]; out.width = +v[2]; out.height = +v[3]; }
  const a = /Stream #\d+:\d+[^:]*: Audio: (\w+)/.exec(text);
  if (a) out.acodec = a[1];
  return out;
}

async function makeThumb(id) {
  const f = db.prepare('SELECT id, path, oshash, duration, thumb FROM files WHERE id = ?').get(id);
  if (!f || !f.oshash) return;
  const out = thumbPath(f.oshash);
  if (fs.existsSync(out)) {
    if (f.thumb !== 1) db.prepare('UPDATE files SET thumb = 1 WHERE id = ?').run(id);
    emit('thumb', { id, oshash: f.oshash });
    return;
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  let dur = f.duration;
  const probe = await runFfmpeg(['-hide_banner', '-i', f.path], 20000);
  const info = parseProbe(probe.stderr);
  if (info.duration) dur = info.duration;
  db.prepare('UPDATE files SET duration = COALESCE(?, duration), width = COALESCE(?, width), height = COALESCE(?, height), vcodec = COALESCE(?, vcodec), acodec = COALESCE(?, acodec) WHERE id = ?')
    .run(info.duration || null, info.width || null, info.height || null, info.vcodec || null, info.acodec || null, id);
  const at = dur ? Math.max(1, Math.min(dur * 0.2, dur - 1)) : 5;
  const tmp = out + '.tmp.jpg';
  let r = await runFfmpeg(['-hide_banner', '-loglevel', 'error', '-ss', at.toFixed(2), '-i', f.path, '-frames:v', '1',
    '-vf', 'scale=480:-2', '-q:v', '5', '-y', tmp]);
  if (r.code !== 0 || !fs.existsSync(tmp)) {
    r = await runFfmpeg(['-hide_banner', '-loglevel', 'error', '-i', f.path, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', '-y', tmp]);
  }
  if (fs.existsSync(tmp)) {
    fs.renameSync(tmp, out);
    db.prepare('UPDATE files SET thumb = 1 WHERE id = ?').run(id);
    emit('thumb', { id, oshash: f.oshash, duration: dur || null, width: info.width || null, height: info.height || null });
  } else {
    db.prepare('UPDATE files SET thumb = -1 WHERE id = ?').run(id);
    emit('thumb', { id, oshash: f.oshash, failed: true });
  }
}

// Striscia di 16 fotogrammi per scorrere l'anteprima dei formati che
// Chromium non apre (wmv, avi, flv…).
async function makeSprite({ id }) {
  const f = db.prepare('SELECT id, path, oshash, duration FROM files WHERE id = ?').get(id);
  if (!f || !f.oshash) return { ok: false };
  const out = path.join(cfg.thumbsDir, f.oshash.slice(0, 2), f.oshash + '_s16.jpg');
  if (fs.existsSync(out)) return { ok: true, frames: 16 };
  if (!f.duration) return { ok: false };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const n = 16, args = ['-hide_banner', '-loglevel', 'error'];
  for (let i = 0; i < n; i++) args.push('-ss', (f.duration * (i + 0.5) / n).toFixed(2), '-i', f.path);
  const chains = [];
  for (let i = 0; i < n; i++) chains.push(`[${i}:v]select=eq(n\\,0),scale=240:135:force_original_aspect_ratio=decrease,crop=min(iw\\,240):min(ih\\,135),pad=240:135:(ow-iw)/2:(oh-ih)/2,setsar=1[v${i}]`);
  const filter = chains.join(';') + ';' + Array.from({ length: n }, (_, i) => `[v${i}]`).join('') + `hstack=inputs=${n}[out]`;
  const tmp = out + '.tmp.jpg';
  const r = await runFfmpeg([...args, '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', '-q:v', '6', '-y', tmp], 90000);
  if (r.code === 0 && fs.existsSync(tmp)) { fs.renameSync(tmp, out); return { ok: true, frames: n }; }
  try { fs.unlinkSync(tmp); } catch (_) {}
  return { ok: false };
}

// Fotogramma grande per le anteprime ingrandite al massimo dello zoom.
async function makeBigThumb({ id }) {
  const f = db.prepare('SELECT path, oshash, duration FROM files WHERE id = ?').get(id);
  if (!f || !f.oshash) return { ok: false };
  const out = path.join(cfg.thumbsDir, f.oshash.slice(0, 2), f.oshash + '_l.jpg');
  if (fs.existsSync(out)) return { ok: true };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const at = f.duration ? Math.max(1, Math.min(f.duration * 0.2, f.duration - 1)) : 5;
  const tmp = out + '.tmp.jpg';
  await runFfmpeg(['-hide_banner', '-loglevel', 'error', '-ss', at.toFixed(2), '-i', f.path, '-frames:v', '1',
    '-vf', "scale='min(1600,iw)':-2", '-q:v', '4', '-y', tmp]);
  if (!fs.existsSync(tmp)) return { ok: false };
  fs.renameSync(tmp, out);
  return { ok: true };
}

// Dove si può spostare: per ogni cartella della Libreria, le sue tipologie
// (cartelle di primo livello e sottocartelle-tipologia) e le cartelle performer.
function destinations() {
  const sources = listSources();
  const byId = new Map(sources.map(s => [s.id, s]));
  const multi = sources.length > 1;
  const out = [];
  const seen = new Set();
  const push = (d) => { const k = d.path.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(d); } };
  for (const s of sources) {
    for (const [dir, role] of Object.entries(s.roles || {})) {
      if (role === 'category' || role === 'category_performers') {
        push({ kind: 'category', name: dir, rel: dir, source: multi ? s.name : null, path: path.join(s.path, dir) });
      }
    }
  }
  const subs = db.prepare(`SELECT DISTINCT c.name, c.folder, f.source_id FROM file_categories fc JOIN categories c ON c.id = fc.category_id
      JOIN files f ON f.id = fc.file_id WHERE fc.kind = 'complementary' AND fc.source = 'folder' AND f.missing = 0`).all();
  for (const r of subs) {
    const s = byId.get(r.source_id);
    if (s && r.folder) push({ kind: 'category', name: r.name, rel: r.folder, source: multi ? s.name : null, path: path.join(s.path, r.folder) });
  }
  const perf = db.prepare(`SELECT f.perf_folder AS rel, f.source_id, COUNT(*) n FROM files f
      WHERE f.perf_folder IS NOT NULL AND f.missing = 0 GROUP BY f.source_id, f.perf_folder ORDER BY n DESC`).all();
  for (const r of perf) {
    const s = byId.get(r.source_id);
    if (s) push({ kind: 'performer', name: r.rel.split(path.sep).pop(), rel: r.rel, n: r.n, source: multi ? s.name : null, path: path.join(s.path, r.rel) });
  }
  return { sources: sources.map(s => ({ id: s.id, name: s.name, path: s.path })), destinations: out };
}

// Percorsi e cartella sorgente dei file (per eliminare o inviare al player).
function pathsFor({ ids: list }) {
  const st = db.prepare('SELECT f.id, f.path, f.name, f.rel, f.size, s.path AS source FROM files f LEFT JOIN sources s ON s.id = f.source_id WHERE f.id = ?');
  return (list || []).map(id => st.get(id)).filter(Boolean);
}
// File mandati nel cestino: escono dal catalogo visibile (missing = 2) ma
// tengono tag e riconoscimenti, così se tornano al loro posto riappaiono uguali.
function trashed({ ids: list }) {
  const st = db.prepare('UPDATE files SET missing = 2 WHERE id = ?');
  tx(() => { for (const id of list || []) st.run(id); });
  refreshFts(list || []);
  markDuplicates();
  emit('changed', { reason: 'trash', ids: list });
  return { ok: true };
}

// ─── rinomina dai dati del catalogo ─────────────────────────────────────
// Il nome nuovo nasce da un modello con segnaposti ({studio}, {title}…); i
// segnaposti vuoti spariscono insieme ai loro separatori. Non rinomina niente:
// restituisce il piano, che il processo principale esegue con organizer.py
// (istantanea per annullare) come uno spostamento nella stessa cartella.
const RENAME_TOKENS = ['title', 'studio', 'date', 'year', 'performers', 'performer', 'code', 'category', 'res', 'name'];
const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function resLabelOf(h) {
  if (!h) return '';
  if (h >= 2000) return '4K';
  if (h >= 1400) return '1440p';
  if (h >= 1000) return '1080p';
  if (h >= 700) return '720p';
  if (h >= 470) return '480p';
  return h + 'p';
}

function cleanFileTitle(name) {
  return String(name || '').replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function tidyName(s) {
  s = s.replace(/\[\s*[,;]?\s*\]|\(\s*[,;]?\s*\)|\{\s*\}/g, ' ');
  s = s.replace(/\s*-\s*(?:-\s*)+/g, ' - ');
  s = s.replace(/\s*,\s*(?:,\s*)+/g, ', ');
  s = s.replace(/\s{2,}/g, ' ');
  s = s.replace(/^[\s\-_.,·]+|[\s\-_,·]+$/g, '');
  return s.trim();
}

function safeFileName(s, maxLen) {
  s = String(s || '').normalize('NFC')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s*:\s*/g, ' - ')
    .replace(/[<>"/\\|?*]/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[\s\-_.,]+$/, '').trim();
  if (WIN_RESERVED.test(s)) s = s + ' _';
  return s;
}

function renderTemplate(template, data) {
  const out = String(template || '').replace(/\{(\w+)\}/g, (m, k) => (RENAME_TOKENS.includes(k) ? (data[k] || '') : m));
  return tidyName(out);
}

// Se il nome viene troppo lungo si accorcia il titolo (a parola intera), poi
// l'elenco dei performer: le parentesi e il resto del modello restano interi.
function fitName(template, data, maxLen) {
  let name = safeFileName(renderTemplate(template, data), 1000);
  if (name.length <= maxLen) return name;
  const d = { ...data };
  const over = name.length - maxLen;
  if (d.title && d.title.length > 24) {
    const cut = d.title.slice(0, Math.max(20, d.title.length - over - 1));
    d.title = cut.replace(/\s+\S*$/, '').replace(/[\s,;\-]+$/, '') + '…';
    name = safeFileName(renderTemplate(template, d), 1000);
  }
  if (name.length > maxLen && d.performers && d.performers.includes(',')) {
    const list = data.performers.split(/,\s*/);
    d.performers = list[0] + ' +' + (list.length - 1);
    name = safeFileName(renderTemplate(template, d), 1000);
  }
  return name.length > maxLen ? safeFileName(name, maxLen) : name;
}

function renamePlan({ filters = {}, template = '{studio} - {date} - {title} [{performers}]', onlyIdentified = true, limit = 0 } = {}) {
  const { where, params } = buildWhere(filters);
  const rows = db.prepare(`SELECT f.id, f.path, f.name, f.ext, f.title, f.studio, f.release_date, f.scene_code, f.height,
      (SELECT c.name FROM file_categories fc JOIN categories c ON c.id = fc.category_id
        WHERE fc.file_id = f.id AND fc.kind = 'primary' ORDER BY fc.score DESC LIMIT 1) AS category
      FROM files f WHERE ${where} ORDER BY f.folder COLLATE NOCASE, f.name COLLATE NOCASE`).all(...params);
  const perfStmt = db.prepare(`SELECT p.name FROM file_performers fp JOIN performers p ON p.id = fp.performer_id
      WHERE fp.file_id = ? ORDER BY CASE WHEN p.gender IN ('FEMALE','TRANSGENDER_FEMALE') THEN 0 WHEN p.gender IS NULL THEN 1 ELSE 2 END,
        CASE fp.source WHEN 'stashdb' THEN 0 WHEN 'folder' THEN 1 ELSE 2 END, p.name`);
  const taken = new Map();
  const items = [], rest = [];
  const ops = [];
  const keep = (arr, it) => { if (!limit || arr.length < limit) arr.push(it); };
  const counts = { ok: 0, same: 0, nodata: 0, clash: 0, total: rows.length };
  for (const f of rows) {
    const dir = path.dirname(f.path);
    const ext = path.extname(f.path);
    const oldBase = path.basename(f.path, ext);
    if (onlyIdentified && !f.title) {
      counts.nodata++;
      keep(rest, { id: f.id, from: f.path, oldName: f.name, newName: f.name, status: 'nodata' });
      continue;
    }
    const perfs = perfStmt.all(f.id).map(r => r.name);
    const data = {
      title: f.title || cleanFileTitle(f.name),
      studio: f.studio || '',
      date: f.release_date || '',
      year: (f.release_date || '').slice(0, 4),
      performers: perfs.length > 3 ? perfs.slice(0, 3).join(', ') + ' +' + (perfs.length - 3) : perfs.join(', '),
      performer: perfs[0] || '',
      code: f.scene_code || '',
      category: f.category || '',
      res: resLabelOf(f.height),
      name: oldBase,
    };
    const maxLen = Math.max(40, Math.min(180, 245 - dir.length - ext.length));
    let base = fitName(template, data, maxLen);
    if (!base) {
      counts.nodata++;
      keep(rest, { id: f.id, from: f.path, oldName: f.name, newName: f.name, status: 'nodata' });
      continue;
    }
    if (base.toLowerCase() === oldBase.toLowerCase()) {
      counts.same++;
      keep(rest, { id: f.id, from: f.path, oldName: f.name, newName: f.name, status: 'same' });
      continue;
    }
    // Nome già usato (sul disco o da un altro file di questo piano): " (2)", " (3)"…
    let cand = base, n = 1, clash = false;
    for (;;) {
      const to = path.join(dir, cand + ext);
      const key = to.toLowerCase();
      if (!taken.has(key) && (key === f.path.toLowerCase() || !fs.existsSync(to))) break;
      n++; clash = true;
      cand = base + ' (' + n + ')';
    }
    const to = path.join(dir, cand + ext);
    taken.set(to.toLowerCase(), f.id);
    counts.ok++;
    if (clash) counts.clash++;
    ops.push({ from: f.path, to });
    keep(items, { id: f.id, from: f.path, to, oldName: f.name, newName: cand + ext, status: 'ok', clash });
  }
  // Le operazioni sono sempre tutte, anche quando l'elenco da mostrare è tagliato.
  // Prima quelli da rinominare, poi gli altri.
  const shown = limit ? items.concat(rest).slice(0, limit) : items.concat(rest);
  return { items: shown, counts, ops, truncated: rows.length > shown.length };
}

// Cartelle della Libreria (con quanti video contengono, sottocartelle comprese).
function folderList() {
  const rows = db.prepare(`SELECT f.source_id, s.name AS source, s.path AS root, f.folder, COUNT(*) n, SUM(f.hidden = 0) nv FROM files f
      JOIN sources s ON s.id = f.source_id WHERE f.missing = 0 GROUP BY f.source_id, f.folder`).all();
  const hid = hiddenList();
  const agg = new Map();
  for (const r of rows) {
    const parts = r.folder ? r.folder.split(path.sep) : [];
    for (let i = 0; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join(path.sep);
      const key = r.source_id + '|' + folder;
      if (!agg.has(key)) agg.set(key, { sourceId: r.source_id, source: r.source, folder, path: folder ? path.join(r.root, folder) : r.root, n: 0, nv: 0,
        hidden: hid.some(h => h.sourceId === r.source_id && inside(folder, h.folder)) });
      const a = agg.get(key);
      a.n += r.n; a.nv += r.nv;
    }
  }
  return [...agg.values()].sort((a, b) => a.source.localeCompare(b.source) || a.folder.localeCompare(b.folder, undefined, { sensitivity: 'base' }));
}

// ─── conversione in MP4 (H.264 + AAC) ──────────────────────────────────
// Se video e audio vanno già bene si cambia solo il contenitore (copia, senza
// perdita, pochi secondi); altrimenti si ricodifica, con la scheda video AMD
// (h264_amf) quando c'è e il processore (libx264) come ripiego.
const OK_V = new Set(['h264']);
const OK_A = new Set(['aac', 'mp3']);
const QUALITY = { high: { crf: 18, qp: 20 }, normal: { crf: 21, qp: 23 }, small: { crf: 26, qp: 28 } };
let convProc = null;
let convCanceled = false;

async function probeFile(p) {
  const r = await runFfmpeg(['-hide_banner', '-i', p], 20000);
  return parseProbe(r.stderr);
}

function convertMode(info, ext, opts) {
  const downscale = opts.maxHeight && info.height && info.height > opts.maxHeight;
  const vOk = OK_V.has(info.vcodec) && !downscale && !opts.reencode;
  const aOk = !info.acodec || OK_A.has(info.acodec);
  if (vOk && aOk && (ext === '.mp4' || ext === '.m4v')) return 'skip';
  if (vOk && aOk) return 'remux';
  if (vOk) return 'audio';
  return 'video';
}

async function convertInfo({ ids = [], opts = {} } = {}) {
  const out = [];
  for (const id of ids) {
    const f = db.prepare('SELECT id, path, name, ext, size, vcodec, acodec, height, duration FROM files WHERE id = ?').get(id);
    if (!f) continue;
    let info = { vcodec: f.vcodec, acodec: f.acodec, height: f.height, duration: f.duration };
    if (!info.vcodec && fs.existsSync(f.path)) info = { ...info, ...(await probeFile(f.path)) };
    out.push({ id: f.id, name: f.name, size: f.size, ...info, mode: info.vcodec ? convertMode(info, (f.ext || '').toLowerCase(), opts) : 'video' });
  }
  return { items: out };
}

function convertTarget(src, keepOriginal) {
  const dir = path.dirname(src), base = path.basename(src, path.extname(src));
  let to = path.join(dir, base + '.mp4');
  const same = to.toLowerCase() === src.toLowerCase();
  if ((same && keepOriginal) || (!same && fs.existsSync(to))) {
    let n = 1;
    do { to = path.join(dir, base + (n === 1 ? ' (convertito)' : ' (convertito ' + n + ')') + '.mp4'); n++; } while (fs.existsSync(to));
  }
  return to;
}

async function convertRun({ id, opts = {} } = {}) {
  const f = db.prepare('SELECT id, path, name, ext, duration FROM files WHERE id = ?').get(id);
  if (!f || !fs.existsSync(f.path)) return { ok: false, error: 'file non trovato' };
  const info = await probeFile(f.path);
  if (!info.vcodec) return { ok: false, error: 'nessuna traccia video leggibile' };
  const mode = convertMode(info, (f.ext || '').toLowerCase(), opts);
  if (mode === 'skip') return { ok: true, skipped: true };
  const final = convertTarget(f.path, !!opts.keepOriginal);
  const tmp = final + '.maniac-conv.part';
  const q = QUALITY[opts.quality] || QUALITY.normal;
  const dur = info.duration || f.duration || 0;
  const vf = opts.maxHeight && info.height > opts.maxHeight ? ['-vf', `scale=-2:${opts.maxHeight}`] : [];
  const audio = !info.acodec ? [] : OK_A.has(info.acodec) && mode !== 'video' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'];
  const base = ['-hide_banner', '-y', '-i', f.path, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '0'];
  const tail = [...audio, '-movflags', '+faststart', '-max_muxing_queue_size', '2048', '-f', 'mp4', tmp];
  const attempts = [];
  if (mode === 'remux' || mode === 'audio') attempts.push({ enc: 'copia', args: [...base, '-c:v', 'copy', ...tail] });
  else {
    if (opts.gpu !== false) attempts.push({ enc: 'scheda video', args: [...base, ...vf, '-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp',
      '-qp_i', String(q.qp - 2), '-qp_p', String(q.qp), '-qp_b', String(q.qp + 2), '-pix_fmt', 'yuv420p', ...tail] });
    attempts.push({ enc: 'processore', args: [...base, ...vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(q.crf), '-pix_fmt', 'yuv420p', ...tail] });
  }
  convCanceled = false;
  let last = '';
  for (const a of attempts) {
    const code = await new Promise((resolve) => {
      let p;
      try { p = spawn(cfg.ffmpeg, a.args, { windowsHide: true }); } catch (e) { last = e.message; return resolve(-1); }
      convProc = p;
      let err = '', lastPct = -1;
      p.stderr.on('data', (d) => {
        const t = d.toString();
        err = (err + t).slice(-4000);
        const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(t);
        if (m && dur > 0) {
          const pct = Math.min(99, Math.floor(((+m[1] * 3600 + +m[2] * 60 + +m[3]) / dur) * 100));
          if (pct !== lastPct) { lastPct = pct; emit('convert', { id, pct, enc: a.enc }); }
        }
      });
      p.on('error', (e) => { last = e.message; resolve(-1); });
      p.on('close', (c) => { convProc = null; if (c !== 0) last = err.split(/\r?\n/).filter(Boolean).slice(-1)[0] || ('ffmpeg ' + c); resolve(c); });
    });
    if (code === 0 && fs.existsSync(tmp) && fs.statSync(tmp).size > 0) return { ok: true, tmp, final, src: f.path, mode, enc: a.enc };
    try { fs.unlinkSync(tmp); } catch (_) {}
    if (convCanceled) return { ok: false, canceled: true, error: 'fermata' };
  }
  return { ok: false, error: last || 'conversione non riuscita' };
}

function convertCancel() {
  convCanceled = true;
  if (convProc) { try { convProc.kill(); } catch (_) {} }
  return { ok: true };
}

// Dopo la conversione: il file nuovo prende il posto del vecchio nel catalogo
// (performer, categorie, tag, scena restano), oppure ne diventa una copia.
async function convertDone({ id, tmp, final, originalGone } = {}) {
  if (!fs.existsSync(tmp)) return { ok: false, error: 'file convertito sparito' };
  if (fs.existsSync(final)) throw new Error('esiste già ' + path.basename(final));
  fs.renameSync(tmp, final);
  const st = fs.statSync(final);
  let hash = null;
  try { hash = await oshash(final, st.size); } catch (_) {}
  const info = await probeFile(final);
  const orig = db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  if (!orig) return { ok: true, path: final };
  const name = path.basename(final), ext = '.mp4';
  const rel = orig.rel ? path.join(path.dirname(orig.rel), name) : name;
  let newId = id;
  tx(() => {
    if (originalGone) {
      db.prepare(`UPDATE files SET path=?, rel=?, name=?, ext=?, size=?, mtime=?, oshash=?, phash=NULL, thumb=0,
          duration=COALESCE(?, duration), width=COALESCE(?, width), height=COALESCE(?, height), vcodec=?, acodec=?, missing=0, seen_at=? WHERE id=?`)
        .run(final, rel, name, ext, st.size, st.mtimeMs / 1000, hash, info.duration || null, info.width || null, info.height || null,
          info.vcodec || null, info.acodec || null, now(), id);
    } else {
      const cols = ['source_id', 'folder', 'role', 'ctx_category', 'perf_folder', 'unsorted', 'title', 'studio', 'release_date',
        'scene_id', 'scene_code', 'favorite', 'rating', 'stages', 'added_at'];
      const r = db.prepare(`INSERT INTO files(path, rel, name, ext, size, mtime, oshash, duration, width, height, vcodec, acodec, seen_at, ${cols.join(', ')})
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?, ${cols.map(() => '?').join(', ')})`)
        .run(final, rel, name, ext, st.size, st.mtimeMs / 1000, hash, info.duration || orig.duration, info.width || null, info.height || null,
          info.vcodec || null, info.acodec || null, now(), ...cols.map(c => (c === 'added_at' ? now() : orig[c])));
      newId = Number(r.lastInsertRowid);
      db.prepare('INSERT OR IGNORE INTO file_performers(file_id, performer_id, source, conf, score) SELECT ?, performer_id, source, conf, score FROM file_performers WHERE file_id = ?').run(newId, id);
      db.prepare('INSERT OR IGNORE INTO file_categories(file_id, category_id, kind, conf, score, source, reason) SELECT ?, category_id, kind, conf, score, source, reason FROM file_categories WHERE file_id = ?').run(newId, id);
      db.prepare('INSERT OR IGNORE INTO file_tags(file_id, tag_id, source) SELECT ?, tag_id, source FROM file_tags WHERE file_id = ?').run(newId, id);
    }
  });
  refreshFts([newId]);
  markDuplicates();
  applyHidden();
  emit('changed', { reason: 'convert', ids: [newId] });
  return { ok: true, id: newId, path: final };
}

const METHODS = {
  renamePlan,
  folderList,
  setHidden,
  hiddenFolders,
  convertInfo,
  convertRun,
  convertCancel,
  convertDone,
  groups,
  filterOptions,
  pathsFor,
  trashed,
  destinations,
  init: open,
  'sources.list': listSources,
  'sources.add': addSource,
  'sources.remove': removeSource,
  'sources.setRoles': setRoles,
  scan,
  query,
  ids,
  facets,
  file: fileDetail,
  performer: performerDetail,
  favorite: setFavorite,
  'tags.add': addTag,
  'tags.remove': removeTag,
  played,
  relocate,
  importLegacy,
  ingest,
  feedback,
  ...faces.METHODS,
  workList,
  trainingSet,
  autoSet, autoPending, autoDone, autoLog, autoUndone, identifyInput, identifyIngest,
  thumbs: requestThumbs,
  sprite: makeSprite,
  bigThumb: makeBigThumb,
  thumbPath: ({ oshash: h, sprite }) => ({ path: h ? path.join(cfg.thumbsDir, h.slice(0, 2), h + (sprite ? '_s16' : '') + '.jpg') : null }),
};

module.exports = { METHODS, context, parseProbe, _test: { open, scan, query, facets } };
