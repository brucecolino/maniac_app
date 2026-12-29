'use strict';
// Volti della Libreria, lato catalogo. Li trova python/performer_scan.py; qui si
// salvano, si trasformano in "chi c'è e quando" e si raccolgono le correzioni.
// Un volto = una persona dentro un video, con la sua impronta e gli istanti in cui compare.

const TEACH_FILES = 4;                       // quanti video a performer bastano per imparare
// Nel catalogo entrano da soli solo i nomi certi: i probabili aspettano una conferma.
const COUNTS = "(source = 'user' OR conf = 'certain')";

module.exports = function createFaces(x) {
  const db = () => x.db();
  const all = (sql, ...p) => db().prepare(sql).all(...p);
  const get = (sql, ...p) => db().prepare(sql).get(...p);
  const run = (sql, ...p) => db().prepare(sql).run(...p);
  const jparse = x.jparse;
  const meta = (k, d) => { const r = get('SELECT value FROM meta WHERE key = ?', k); return r ? jparse(r.value, d) : d; };
  const setMeta = (k, v) => run('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)', k, JSON.stringify(v));
  const marks = (l) => l.map(() => '?').join(',');
  const nums = (l) => [...new Set((l || []).map(Number).filter(Boolean))];
  const imgUrl = (img, id) => (img ? `maniac-thumb://f/${img}.jpg?v=${id}` : null);

  // Istanti in cui il volto è stato visto -> intervalli.
  function spans(times, step) {
    const out = [], s = step || 30;
    for (const t of [...times].sort((a, b) => a - b)) {
      const last = out[out.length - 1];
      if (last && t - last[1] <= s * 1.1 + 0.5) last[1] = t + s / 2;
      else out.push([Math.max(0, t - s / 2), t + s / 2]);
    }
    return out;
  }

  // Dai volti di un video ai suoi performer e ai momenti in cui compaiono.
  function apply(fileId) {
    run("DELETE FROM file_performers WHERE file_id = ? AND source = 'face'", fileId);
    run('DELETE FROM appearances WHERE file_id = ?', fileId);
    const dur = (get('SELECT duration FROM files WHERE id = ?', fileId) || {}).duration;
    const by = new Map();
    for (const f of all(`SELECT * FROM faces WHERE file_id = ? AND performer_id IS NOT NULL AND ${COUNTS}`, fileId)) {
      const p = by.get(f.performer_id) || { score: 0, user: false, times: new Set(), step: 0 };
      p.score = Math.max(p.score, f.score || 0);
      if (f.source === 'user') p.user = true;
      for (const t of jparse(f.times, [])) p.times.add(t);
      p.step = Math.max(p.step, f.step || 0);
      by.set(f.performer_id, p);
    }
    const ins = db().prepare(`INSERT INTO file_performers(file_id, performer_id, source, conf, score) VALUES(?,?,?,?,?)
      ON CONFLICT(file_id, performer_id) DO UPDATE SET score = MAX(COALESCE(file_performers.score, 0), excluded.score),
        source = CASE WHEN excluded.source = 'user' AND file_performers.source <> 'folder' THEN 'user' ELSE file_performers.source END,
        conf = CASE WHEN excluded.source = 'user' THEN 'certain' ELSE file_performers.conf END`);
    const app = db().prepare('INSERT INTO appearances(file_id, performer_id, t_start, t_end, score) VALUES(?,?,?,?,?)');
    for (const [pid, p] of by) {
      ins.run(fileId, pid, p.user ? 'user' : 'face', 'certain', p.score);
      for (const [a, b] of spans(p.times, p.step)) app.run(fileId, pid, a, dur ? Math.min(b, dur) : b, p.score);
    }
  }

  const personExists = (id) => !!(id && get('SELECT 1 FROM performers WHERE id = ?', id));

  // Risultati del motore, uno alla volta.
  function facesIngest(m) {
    if (m.type === 'photo') {
      if (!personExists(m.id)) return { ok: true };
      run('INSERT OR REPLACE INTO performer_photos(performer_id, model, emb, updated) VALUES(?,?,?,?)',
        m.id, m.model, m.emb ? Buffer.from(m.emb, 'base64') : null, x.now());
      if (m.image) run('UPDATE performers SET image_url = ? WHERE id = ?', `maniac-thumb://p/${m.id}.jpg`, m.id);
      return { ok: true };
    }
    if (m.type === 'item') {
      if (!get('SELECT 1 FROM files WHERE id = ?', m.id)) return { ok: true };
      x.tx(() => {
        run('DELETE FROM faces WHERE file_id = ?', m.id);
        const ins = db().prepare(`INSERT INTO faces(file_id, idx, model, emb, img, n, q, t, step, times, performer_id, conf, score, source, candidates)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        (m.faces || []).forEach((f, i) => ins.run(m.id, i, m.model, Buffer.from(f.emb, 'base64'), f.img || null, f.n, f.q, f.t, m.step || null,
          JSON.stringify(f.times || []), personExists(f.performer) ? f.performer : null, f.conf || null, f.score ?? null, f.source || 'auto', JSON.stringify(f.candidates || [])));
        x.setStage(m.id, 'faces', m.model);
        apply(m.id);
      });
      x.refreshFts([m.id]);
      return { ok: true };
    }
    if (m.type === 'match') {
      let changed = 0;
      x.tx(() => {
        const up = db().prepare(`UPDATE faces SET performer_id = ?, conf = ?, score = ?, candidates = ? WHERE id = ? AND source = 'auto'
          AND (performer_id IS NOT ? OR conf IS NOT ?)`);
        for (const f of m.faces || []) {
          const pid = personExists(f.performer) ? f.performer : null;
          changed += Number(up.run(pid, f.conf || null, f.score ?? null, JSON.stringify(f.candidates || []), f.id, pid, f.conf || null).changes);
        }
        if (changed) apply(m.id);
      });
      if (changed) x.refreshFts([m.id]);
      return { ok: true, changed };
    }
    if (m.type === 'groups') {
      x.tx(() => {
        run('UPDATE faces SET grp = NULL WHERE grp IS NOT NULL');
        const up = db().prepare('UPDATE faces SET grp = ? WHERE id = ?');
        (m.groups || []).forEach((g, i) => { for (const id of g) up.run(i + 1, id); });
      });
      return { ok: true };
    }
    if (m.type === 'aliases') { setMeta('faceAliases', m.pairs || []); return { ok: true }; }
    throw new Error('risultato sconosciuto: ' + m.type);
  }

  // Cosa farebbe l'analisi, prima di partire.
  function facesPlan({ ids, filters, model }) {
    const list = ids && ids.length ? nums(ids) : x.ids({ filters: filters || {} });
    const done = new Set(all("SELECT id FROM files WHERE json_extract(stages, '$.faces') = ?", model).map(r => r.id));
    const gone = new Set(all('SELECT id FROM files WHERE missing = 1').map(r => r.id));
    const live = list.filter(i => !gone.has(i));
    const own = new Map();
    for (const r of all(`SELECT fp.performer_id p, fp.file_id f FROM file_performers fp JOIN files f ON f.id = fp.file_id
        WHERE f.missing = 0 AND fp.source IN ('folder','user')`)) {
      if (!own.has(r.p)) own.set(r.p, []);
      own.get(r.p).push(r.f);
    }
    let people = 0, files = 0;
    for (const l of own.values()) {
      if (l.length < 2) continue;
      people++;
      const have = l.filter(f => done.has(f)).length;
      files += Math.max(0, Math.min(TEACH_FILES, l.length) - have);
    }
    return {
      total: live.length, done: live.filter(i => done.has(i)).length,
      learn: { people, files },
      photos: {
        have: get('SELECT COUNT(*) n FROM performer_photos WHERE model = ? AND emb IS NOT NULL', model).n,
        todo: get(`SELECT COUNT(*) n FROM performers p LEFT JOIN performer_photos ph ON ph.performer_id = p.id
          WHERE p.stash_id IS NOT NULL AND (ph.performer_id IS NULL OR ph.model <> ?)`, model).n,
      },
    };
  }

  function facesOf(fileId) {
    const names = db().prepare('SELECT id, name, image_url FROM performers WHERE id = ?');
    return all('SELECT * FROM faces WHERE file_id = ? ORDER BY idx', fileId).map(f => ({
      id: f.id, img: imgUrl(f.img, f.id), n: f.n, q: f.q, t: f.t, source: f.source, conf: f.conf, score: f.score,
      performer: f.performer_id ? names.get(f.performer_id) || null : null,
      candidates: jparse(f.candidates, []).map(([id, s]) => ({ ...(names.get(id) || {}), score: s })).filter(c => c.id && c.id !== f.performer_id),
    }));
  }

  // ─── correzioni ───────────────────────────────────────────────────────
  const snapshot = (ids) => all(`SELECT id, performer_id, conf, score, source, candidates, grp FROM faces WHERE id IN (${marks(ids)})`, ...ids);
  const label = (fileId, pid, ok) => run("INSERT INTO labels(file_id, kind, value, verdict, created_at) VALUES(?, 'performer', ?, ?, ?)", fileId, String(pid), ok ? 1 : 0, x.now());
  // Chi non ha più un volto nel video esce, se ci era entrato per il volto o per una conferma sul volto.
  function dropIfFaceless(fileId, pid) {
    if (!pid || get(`SELECT 1 FROM faces WHERE file_id = ? AND performer_id = ? AND ${COUNTS}`, fileId, pid)) return;
    run("DELETE FROM file_performers WHERE file_id = ? AND performer_id = ? AND source IN ('face','user')", fileId, pid);
  }

  // Un nome scritto e subito annullato non deve lasciare una scheda vuota.
  function dropIfEmpty(pid) {
    run(`DELETE FROM performers WHERE id = ? AND stash_id IS NULL AND folder IS NULL AND NOT EXISTS (SELECT 1 FROM file_performers WHERE performer_id = performers.id)
      AND NOT EXISTS (SELECT 1 FROM faces WHERE performer_id = performers.id)`, pid);
  }

  function resolvePerson({ performerId, name }) {
    if (performerId) { if (!personExists(performerId)) throw new Error('performer non trovato'); return +performerId; }
    const n = String(name || '').replace(/\s+/g, ' ').trim();
    if (!n) throw new Error('manca il nome');
    const ex = get('SELECT id FROM performers WHERE name = ? COLLATE NOCASE ORDER BY stash_id IS NULL LIMIT 1', n);
    if (ex) return ex.id;
    return Number(run('INSERT INTO performers(name, created_at) VALUES(?,?)', n, x.now()).lastInsertRowid);
  }

  // "Questo volto è…": vale per uno o più volti (un gruppo intero).
  function faceName({ faceIds, performerId, name }) {
    const ids = nums(faceIds);
    if (!ids.length) throw new Error('nessun volto scelto');
    const prev = snapshot(ids);
    let pid;
    const files = new Set();
    x.tx(() => {
      pid = resolvePerson({ performerId, name });
      const rows = all(`SELECT id, file_id, performer_id FROM faces WHERE id IN (${marks(ids)})`, ...ids);
      run(`UPDATE faces SET performer_id = ?, conf = 'certain', score = 1, source = 'user', grp = NULL WHERE id IN (${marks(ids)})`, pid, ...ids);
      for (const r of rows) {
        files.add(r.file_id);
        label(r.file_id, pid, true);
        if (r.performer_id && r.performer_id !== pid) dropIfFaceless(r.file_id, r.performer_id);
      }
      for (const f of files) apply(f);
    });
    x.refreshFts([...files]);
    const p = get('SELECT id, name FROM performers WHERE id = ?', pid);
    return { ok: true, performer: p, files: files.size, prev };
  }

  // "Non è lei/lui": il nome sparisce da quel video e non viene riproposto.
  function faceReject({ faceIds }) {
    const ids = nums(faceIds), files = new Set();
    if (!ids.length) return { ok: true, files: 0, prev: [] };
    const prev = snapshot(ids);
    x.tx(() => {
      for (const r of all(`SELECT id, file_id, performer_id, candidates FROM faces WHERE id IN (${marks(ids)})`, ...ids)) {
        files.add(r.file_id);
        const cand = jparse(r.candidates, []).filter(c => c[0] !== r.performer_id);
        run("UPDATE faces SET performer_id = NULL, conf = NULL, score = NULL, source = 'auto', candidates = ? WHERE id = ?", JSON.stringify(cand), r.id);
        if (r.performer_id) { label(r.file_id, r.performer_id, false); dropIfFaceless(r.file_id, r.performer_id); }
      }
      for (const f of files) apply(f);
    });
    x.refreshFts([...files]);
    return { ok: true, files: files.size, prev };
  }

  function faceIgnore({ faceIds }) {
    const ids = nums(faceIds), files = new Set();
    if (!ids.length) return { ok: true, prev: [] };
    const prev = snapshot(ids);
    x.tx(() => {
      const rows = all(`SELECT file_id, performer_id FROM faces WHERE id IN (${marks(ids)})`, ...ids);
      run(`UPDATE faces SET performer_id = NULL, conf = NULL, score = NULL, source = 'ignored', grp = NULL WHERE id IN (${marks(ids)})`, ...ids);
      for (const r of rows) { files.add(r.file_id); dropIfFaceless(r.file_id, r.performer_id); }
      for (const f of files) apply(f);
    });
    x.refreshFts([...files]);
    return { ok: true, files: files.size, prev };
  }

  // Annulla: rimette i volti com'erano e toglie i giudizi dati nel frattempo.
  function faceRestore({ prev }) {
    const list = (prev || []).filter(p => p && p.id), files = new Set(), left = new Set();
    x.tx(() => {
      for (const p of list) {
        const cur = get('SELECT file_id, performer_id FROM faces WHERE id = ?', p.id);
        if (!cur) continue;
        files.add(cur.file_id);
        const pid = personExists(p.performer_id) ? p.performer_id : null;
        run('UPDATE faces SET performer_id = ?, conf = ?, score = ?, source = ?, candidates = ?, grp = ? WHERE id = ?',
          pid, p.conf ?? null, p.score ?? null, p.source || 'auto', p.candidates || '[]', p.grp ?? null, p.id);
        for (const who of new Set([cur.performer_id, pid].filter(Boolean))) {
          run(`DELETE FROM labels WHERE id = (SELECT id FROM labels WHERE file_id = ? AND kind = 'performer' AND value = ? ORDER BY id DESC LIMIT 1)`, cur.file_id, String(who));
        }
        if (cur.performer_id && cur.performer_id !== pid) { left.add(cur.performer_id); dropIfFaceless(cur.file_id, cur.performer_id); }
      }
      for (const f of files) apply(f);
      for (const p of left) dropIfEmpty(p);
    });
    x.refreshFts([...files]);
    return { ok: true, files: files.size };
  }

  // ✓ / ✕ accanto al nome nella scheda: vale anche per i volti di quel performer.
  function onVerdict(fileId, pid, ok) {
    const ids = all('SELECT id FROM faces WHERE file_id = ? AND performer_id = ?', fileId, pid).map(r => r.id);
    if (ids.length) {
      if (ok) run(`UPDATE faces SET source = 'user', conf = 'certain', grp = NULL WHERE id IN (${marks(ids)})`, ...ids);
      else run(`UPDATE faces SET performer_id = NULL, conf = NULL, score = NULL, source = 'auto' WHERE id IN (${marks(ids)})`, ...ids);
    }
    if (get('SELECT 1 FROM faces WHERE file_id = ? LIMIT 1', fileId)) apply(fileId);
  }

  // ─── revisione ────────────────────────────────────────────────────────
  const VISIBLE = 'f.missing = 0 AND f.hidden = 0';
  const pending = `SELECT fa.id FROM faces fa JOIN files f ON f.id = fa.file_id WHERE ${VISIBLE} AND fa.source = 'auto' AND fa.performer_id IS NOT NULL AND fa.conf IN ('probable','possible')`;

  function aliasPairs() {
    const no = new Set(meta('faceAliasesNo', []));
    const p = db().prepare(`SELECT p.id, p.name, p.image_url, p.stash_id, p.folder, (SELECT COUNT(*) FROM file_performers fp WHERE fp.performer_id = p.id) n FROM performers p WHERE p.id = ?`);
    const seen = new Set(), out = [];
    for (const [a, b, s] of meta('faceAliases', [])) {
      const k = [a, b].sort((m, n) => m - n).join('-');
      if (no.has(k) || seen.has(k)) continue;
      seen.add(k);
      const x1 = p.get(a), x2 = p.get(b);
      if (!x1 || !x2) continue;
      const face = (id) => { const r = get(`SELECT id, img FROM faces WHERE performer_id = ? AND ${COUNTS} ORDER BY q DESC LIMIT 1`, id); return r ? imgUrl(r.img, r.id) : null; };
      out.push({ a: { ...x1, image_url: x1.image_url || face(a) }, b: { ...x2, image_url: x2.image_url || face(b) }, score: s });
    }
    return out;
  }

  function facesReview({ tab = 'confirm', offset = 0, limit = 60 } = {}) {
    const lim = Math.max(1, Math.min(200, limit | 0)), off = Math.max(0, offset | 0);
    const counts = {
      analyzed: get("SELECT COUNT(*) n FROM files f WHERE f.missing = 0 AND f.hidden = 0 AND json_extract(f.stages, '$.faces') IS NOT NULL").n,
      confirm: get(`SELECT COUNT(*) n FROM (${pending})`).n,
      unknown: get(`SELECT COUNT(DISTINCT fa.grp) n FROM faces fa JOIN files f ON f.id = fa.file_id WHERE ${VISIBLE} AND fa.grp IS NOT NULL AND fa.performer_id IS NULL`).n,
      same: aliasPairs().length,
    };
    const who = db().prepare('SELECT id, name, image_url FROM performers WHERE id = ?');
    let rows = [];
    if (tab === 'confirm') {
      rows = all(`SELECT fa.id, fa.img, fa.t, fa.n, fa.conf, fa.score, fa.performer_id, f.id AS file_id, f.name, f.title, f.path FROM faces fa JOIN files f ON f.id = fa.file_id
          WHERE fa.id IN (${pending}) ORDER BY fa.conf = 'possible', fa.score DESC, fa.id LIMIT ? OFFSET ?`, lim, off)
        .map(r => ({ id: r.id, img: imgUrl(r.img, r.id), t: r.t, n: r.n, conf: r.conf, score: r.score, performer: who.get(r.performer_id), file: { id: r.file_id, name: r.name, title: r.title, path: r.path } }));
    } else if (tab === 'unknown') {
      const gs = all(`SELECT fa.grp, COUNT(DISTINCT fa.file_id) files, SUM(fa.n) n, MAX(fa.q) q FROM faces fa JOIN files f ON f.id = fa.file_id
          WHERE ${VISIBLE} AND fa.grp IS NOT NULL AND fa.performer_id IS NULL GROUP BY fa.grp ORDER BY files DESC, n DESC LIMIT ? OFFSET ?`, lim, off);
      rows = gs.map(g => {
        const fs = all(`SELECT fa.id, fa.img, fa.t, fa.candidates, fa.q, f.id AS file_id, f.name, f.title, f.path FROM faces fa JOIN files f ON f.id = fa.file_id
            WHERE fa.grp = ? AND fa.performer_id IS NULL AND ${VISIBLE} ORDER BY fa.q DESC`, g.grp);
        const c = new Map();
        for (const f of fs) for (const [id, s] of jparse(f.candidates, [])) { const o = c.get(id) || { n: 0, s: 0 }; o.n++; o.s = Math.max(o.s, s); c.set(id, o); }
        const cand = [...c].sort((a, b) => b[1].n * b[1].s - a[1].n * a[1].s).slice(0, 3).map(([id, o]) => ({ ...(who.get(id) || {}), score: o.s })).filter(o => o.id);
        return {
          grp: g.grp, files: g.files, n: g.n, faceIds: fs.map(f => f.id), candidates: cand,
          faces: fs.slice(0, 8).map(f => ({ id: f.id, img: imgUrl(f.img, f.id), t: f.t, file: { id: f.file_id, name: f.name, title: f.title, path: f.path } })),
        };
      });
    } else if (tab === 'same') rows = aliasPairs();
    return { counts, rows };
  }

  function performerSearch({ q, limit = 8 }) {
    const s = String(q || '').trim();
    if (s.length < 2) return [];
    const like = '%' + s.replace(/[!%_]/g, '!$&') + '%', start = s.replace(/[!%_]/g, '!$&') + '%';
    return all(`SELECT p.id, p.name, p.image_url, (SELECT COUNT(*) FROM file_performers fp WHERE fp.performer_id = p.id) n FROM performers p
        WHERE p.name LIKE ? ESCAPE '!' OR p.aliases LIKE ? ESCAPE '!' ORDER BY p.name LIKE ? ESCAPE '!' DESC, n DESC, p.name COLLATE NOCASE LIMIT ?`, like, like, start, Math.min(30, limit | 0));
  }

  function aliasDismiss({ a, b }) {
    const no = meta('faceAliasesNo', []);
    no.push([+a, +b].sort((m, n) => m - n).join('-'));
    setMeta('faceAliasesNo', [...new Set(no)]);
    return { ok: true };
  }

  // Due schede, una persona: tutto passa a `into`. I nomi uniti restano ricordati,
  // così la prossima scansione non ricrea il doppione dalla cartella o da StashDB.
  function performerMerge({ from, into }) {
    from = +from; into = +into;
    const a = get('SELECT * FROM performers WHERE id = ?', from), b = get('SELECT * FROM performers WHERE id = ?', into);
    if (!a || !b || from === into) throw new Error('performer non trovato');
    const files = all('SELECT file_id FROM file_performers WHERE performer_id = ?', from).map(r => r.file_id);
    x.tx(() => {
      run(`INSERT INTO file_performers(file_id, performer_id, source, conf, score) SELECT file_id, ?, source, conf, score FROM file_performers WHERE performer_id = ?
        ON CONFLICT(file_id, performer_id) DO UPDATE SET source = CASE WHEN excluded.source = 'folder' THEN 'folder' ELSE file_performers.source END,
          conf = CASE WHEN excluded.conf = 'certain' THEN 'certain' ELSE file_performers.conf END`, into, from);
      run('DELETE FROM file_performers WHERE performer_id = ?', from);
      run('UPDATE appearances SET performer_id = ? WHERE performer_id = ?', into, from);
      run('UPDATE faces SET performer_id = ? WHERE performer_id = ?', into, from);
      run("UPDATE labels SET value = ? WHERE kind = 'performer' AND value = ?", String(into), String(from));
      const names = [...jparse(b.aliases, []), a.name, ...jparse(a.aliases, [])];
      const uniq = [...new Map(names.filter(n => n && n.toLowerCase() !== b.name.toLowerCase()).map(n => [n.toLowerCase(), n])).values()];
      const merged = meta('mergedPerformers', {});
      for (const k of Object.keys(merged)) if (merged[k] === from) merged[k] = into;
      merged['n:' + a.name.toLowerCase()] = into;
      if (a.stash_id && b.stash_id) merged['s:' + a.stash_id] = into;
      setMeta('mergedPerformers', merged);
      run('DELETE FROM performers WHERE id = ?', from);
      run('UPDATE performers SET aliases = ?, folder = COALESCE(folder, ?), stash_id = COALESCE(stash_id, ?), gender = COALESCE(gender, ?) WHERE id = ?',
        JSON.stringify(uniq), a.folder, a.stash_id, a.gender, into);
    });
    x.refreshFts(files);
    return { ok: true, files: files.length, name: b.name };
  }

  // Usato dalla scansione: nome o id StashDB di una scheda già unita a un'altra.
  function mergedInto(key) {
    const id = meta('mergedPerformers', {})[key];
    return personExists(id) ? id : null;
  }

  return {
    METHODS: { facesIngest, facesPlan, facesReview, faceName, faceReject, faceIgnore, faceRestore, performerSearch, 'performer.merge': performerMerge, aliasDismiss },
    PUBLIC: ['facesPlan', 'facesReview', 'faceName', 'faceReject', 'faceIgnore', 'faceRestore', 'performerSearch', 'performer.merge', 'aliasDismiss'],
    facesOf, onVerdict, mergedInto,
  };
};
