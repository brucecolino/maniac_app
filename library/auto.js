'use strict';
// Analisi continua delle cartelle della Libreria: quando arriva un video nuovo aspetta che il
// file sia completo, riconosce scena e performer e, se il riconoscimento è sicuro, lo porta
// dalla cartella "da smistare" a quella giusta. Ogni spostamento si può annullare.
const fs = require('fs');

const QUIET_MS = 60000;      // il file non deve cambiare da almeno un minuto
const RANK = { certain: 3, probable: 2 };

// Un file scaricato a pezzi (torrent) può avere già la dimensione finale ma dentro buchi di
// zeri: si guardano 64 punti sparsi. Un video vero non ha 4 KB di zeri lì in mezzo.
async function looksComplete(p, size) {
  let fh;
  try {
    fh = await fs.promises.open(p, 'r');
    const buf = Buffer.alloc(4096), n = 64;
    for (let i = 0; i < n; i++) {
      const at = Math.max(0, Math.floor((size - buf.length) * ((i + 0.5) / n)));
      const { bytesRead } = await fh.read(buf, 0, buf.length, at);
      if (bytesRead && buf.subarray(0, bytesRead).every(b => b === 0)) return false;
    }
    return true;
  } catch (_) { return false; } finally { try { await fh?.close(); } catch (_) {} }
}

module.exports = function createAuto({ call, send, identify, faces, move, rescan, quietMs = QUIET_MS }) {
  let timer = null, dueAt = 0, running = false, closed = false, failures = 0;
  const seen = new Map();    // id -> { size, mtime, at } dell'ultima occhiata al file

  // Un giro già previsto prima vale più di uno chiesto dopo.
  function kick(ms = 3000) {
    if (closed) return;
    const at = Date.now() + ms;
    if (timer && dueAt <= at) return;
    clearTimeout(timer);
    dueAt = at;
    timer = setTimeout(() => { timer = null; tick(); }, ms);
  }

  async function ready(f) {
    let st;
    try { st = await fs.promises.stat(f.path); } catch (_) { return 'gone'; }
    const s = seen.get(f.id);
    if (!s || s.size !== st.size || s.mtime !== st.mtimeMs) { seen.set(f.id, { size: st.size, mtime: st.mtimeMs, at: Date.now() }); return 'wait'; }
    if (Date.now() - s.at < quietMs) return 'wait';
    // Cambiato dopo la scansione: impronta e durata nel catalogo sono vecchie.
    if (st.size !== f.size || Math.abs(st.mtimeMs / 1000 - (f.mtime || 0)) > 1e-3) return 'stale';
    return (await looksComplete(f.path, st.size)) ? 'ok' : 'partial';
  }

  async function tick() {
    if (running || closed) return;
    running = true;
    let next = 0;
    try {
      const pending = await call('autoPending', {});
      const ids = new Set(pending.map(f => f.id));
      for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);
      if (!pending.length) return;
      if (identify.running() || faces.running()) { next = 30000; return; }
      const ok = [], stale = new Set();
      for (const f of pending) {
        const r = await ready(f);
        if (r === 'ok') ok.push(f);
        else if (r === 'stale') stale.add(f.source_id);
        else if (r === 'partial') next = Math.max(next, 5 * 60000);
        if (r === 'wait') next = quietMs + 1000;
        if (ok.length >= 60) { next = 2000; break; }
      }
      for (const id of stale) rescan(id);
      const bySource = new Map();
      for (const f of ok) { if (!bySource.has(f.source_id)) bySource.set(f.source_id, []); bySource.get(f.source_id).push(f); }
      for (const files of bySource.values()) if (!closed) await handle(files);
      failures = 0;
    } catch (e) {
      // Un errore (rete, Python) non fa perdere i file: restano in attesa e si riprova più tardi.
      failures++;
      next = Math.min(60, 5 * failures) * 60000;
      send('library:event', { event: 'auto', data: { finished: true, error: e.message } });
    } finally {
      running = false;
      if (next) kick(next);
    }
  }

  async function handle(files) {
    const ids = files.map(f => f.id), auto = files[0].auto;
    send('library:event', { event: 'auto', data: { finished: false, count: ids.length, name: files[0].name } });
    let r = await identify.run({ ids, auto: true });
    if (!r.ok || r.stopped) throw new Error(r.error || 'fermata');
    let noModels = false;
    if (auto.faces) {
      const c = await faces.check();
      noModels = !!(c.ok && c.missing.length);
      if (c.ok && !noModels) {
        const f = await faces.run({ ids, learn: false, photos: true });
        if (f.stopped) throw new Error('fermata');
        if (f.named) r = await identify.run({ ids, ingest: false, auto: true });
        if (!r.ok || r.stopped) throw new Error(r.error || 'fermata');
      }
    }
    const min = RANK[auto.move] || 99;
    const go = r.items.filter(i => i.dest && i.unsorted && !i.dup && (RANK[i.conf] || 0) >= min);
    let snapshot = null;
    const moved = new Set();
    if (go.length) {
      const m = await move(go.map(i => ({ from: i.path, to: i.dest })));
      snapshot = m.snapshot || null;
      for (const o of m.pairs || []) moved.add(o.from.toLowerCase());
    }
    const at = Date.now();
    const log = r.items.map(i => {
      const done = moved.has(i.path.toLowerCase());
      return {
        at, id: i.id, sourceId: i.sourceId, name: i.name, who: i.performers.slice(0, 4), scene: i.scene ? i.scene.title : null, category: i.category,
        to: done ? i.destRel : null, proposed: !done && i.dest && !i.dup ? i.destRel : null, conf: i.conf, reason: i.reason, snapshot: done ? snapshot : null,
      };
    });
    await call('autoDone', { ids, log });
    for (const id of ids) seen.delete(id);
    send('library:event', {
      event: 'auto',
      data: { finished: true, count: ids.length, moved: moved.size, known: r.items.filter(i => i.performers.length).length, toConfirm: log.filter(l => l.proposed).length, snapshot, noModels },
    });
  }

  function stop() { closed = true; clearTimeout(timer); }
  return { kick, stop, _looksComplete: looksComplete };
};
