'use strict';
// Analisi dei volti, lato processo principale: avvia performer_scan.py, passa ogni
// risultato al catalogo appena arriva (fermarla non perde niente) e avvisa la Libreria.
const path = require('path');
const fs = require('fs');

module.exports = function createFacesJob({ call, send, spawnWorker, writeJsonTemp, dataDir }) {
  const db = path.join(dataDir, 'library.sqlite');
  const DEFAULT = 'lvface_b';
  let job = null;

  // Avvia lo script e consegna le righe JSON una alla volta, in ordine.
  function stream(args, onMsg, track) {
    return new Promise((resolve) => {
      const proc = spawnWorker('performer_scan.py', args);
      if (!proc) return resolve({ ok: false, error: 'non trovo Python (cartella venv311)' });
      if (track) track.proc = proc;
      let buf = '', err = '', done = null, chain = Promise.resolve();
      const line = (l) => {
        if (!l.startsWith('{')) return;
        let m; try { m = JSON.parse(l); } catch (_) { return; }
        if (m.type === 'done') { done = m; return; }
        if (onMsg) chain = chain.then(() => onMsg(m)).catch((e) => { err = 'catalogo: ' + e.message; });
      };
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
      });
      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
      proc.on('error', (e) => { err = e.message; });
      proc.on('close', () => { line(buf.trim()); chain.then(() => resolve(done || { ok: false, error: err.trim().split('\n').pop() || 'analisi interrotta' })); });
    });
  }

  async function check({ model = DEFAULT } = {}) {
    const r = await stream(['check', '--model', model]);
    return { ok: r.ok, error: r.error, missing: r.missing || [], running: !!job };
  }

  async function run({ ids, filters, mode = 'scan', model = DEFAULT, detail = 'normal', learn = true, photos = true, redo = false, gpu = true } = {}) {
    if (job) return { ok: false, error: 'c\'è già un\'analisi dei volti in corso' };
    const me = job = { stop: false, proc: null };
    const st = { videos: 0, named: 0, changed: 0, failed: [], people: 0, gpu: null, warn: null };
    const progress = (d) => send('library:event', { event: 'facesJob', data: d });
    let file = null, last = 0, r = { ok: true };
    const read = new Map();  // video -> ha almeno un nome (chi insegna arriva due volte)
    const onMsg = async (m) => {
      switch (m.type) {
        case 'phase': progress(m); break;
        case 'engine': st.gpu = m.gpu; break;
        case 'gallery': st.people = m.people; break;
        case 'warn': st.warn = m.text; break;
        case 'error': st.failed.push({ id: m.id, name: m.name, error: m.error }); break;
        case 'photo': await call('facesIngest', { ...m, model }); break;
        case 'item':
          await call('facesIngest', m);
          read.set(m.id, m.faces.some(f => f.performer && f.conf === 'certain'));
          st.videos = read.size;
          st.named = [...read.values()].filter(Boolean).length;
          send('library:event', { event: 'faces', data: { id: m.id } });
          if (Date.now() - last > 15000) { last = Date.now(); send('library:event', { event: 'changed', data: { reason: 'faces' } }); }
          break;
        case 'match': { const c = await call('facesIngest', m); if (c.changed) st.changed++; break; }
        default: break;
      }
    };
    try {
      if (mode === 'match') {
        r = await stream(['match', '--db', db, '--model', model], onMsg, me);
      } else {
        const list = ids && ids.length ? ids.map(Number).filter(Boolean) : await call('ids', { filters: filters || {} });
        file = writeJsonTemp('maniac-volti', { ids: list, model, detail, learn, photos, redo, gpu });
        r = await stream(['run', '--db', db, '--data', dataDir, '--job', file], onMsg, me);
      }
      if (r.aliases) await call('facesIngest', { type: 'aliases', pairs: r.aliases });
      // I volti senza nome si raggruppano alla fine, anche se l'analisi è stata fermata.
      if (st.videos || st.changed || mode === 'match') {
        progress({ type: 'phase', phase: 'groups' });
        const g = await stream(['groups', '--db', db, '--model', model]);
        if (g.ok) await call('facesIngest', { type: 'groups', groups: g.groups });
      }
    } catch (e) { r = { ok: false, error: e.message }; } finally {
      if (file) fs.unlink(file, () => {});
      job = null;
      progress({ finished: true, stopped: me.stop, error: me.stop ? null : r.error || null });
      send('library:event', { event: 'changed', data: { reason: 'faces' } });
    }
    return { ok: me.stop || r.ok, stopped: me.stop, error: me.stop ? null : r.error || null, ...st };
  }

  function cancel() {
    if (job) { job.stop = true; try { job.proc && job.proc.kill(); } catch (_) {} }
    return { ok: true };
  }

  return { check, run, cancel, running: () => !!job };
};
