'use strict';
// Riconoscimento della scena e proposta della cartella giusta, per i video scelti nella
// Libreria: fa lavorare library_organizer.py su quell'elenco e passa i risultati al catalogo.
// Non sposta niente: restituisce le destinazioni, che poi passano da library:move.

module.exports = function createIdentifyJob({ call, send, spawnWorker, writeJsonTemp, unlink, cachePath, ffmpeg, readConfig }) {
  let job = null;

  // Le regole di sistemazione sono quelle dell'Organizer (S.libOrgCfg nella configurazione).
  function rules(root) {
    let c = {};
    try { c = (readConfig() || {}).libOrgCfg || {}; } catch (_) {}
    const flag = (k, def) => (typeof c[k] === 'boolean' ? c[k] : def);
    const stash = flag('useStashdb', true);
    const extra = (c.extraCategoriesByRoot || {})[root];
    return {
      layout: ['current', 'category_performer', 'performer_category'].includes(c.layout) ? c.layout : 'current',
      minPerformerFiles: c.minPerformerFiles >= 1 ? c.minPerformerFiles : 5,
      createPerformerFolders: flag('createPerformerFolders', true),
      performerContainer: c.performerContainer || null,
      extraCategories: Array.isArray(extra) ? extra : [],
      duplicatesFolder: '',
      useStashdb: stash, usePhash: stash && flag('usePhash', true), useSearch: stash && flag('useSearch', true),
      useVisual: flag('useVisual', false), visualDownload: false,
    };
  }

  function analyze(cfg, me, onPhase) {
    return new Promise((resolve) => {
      const fp = writeJsonTemp('maniac-scena', cfg);
      const args = ['analyze', '--config', fp, '--cache', cachePath];
      if (ffmpeg) args.push('--ffmpeg', ffmpeg);
      const proc = spawnWorker('library_organizer.py', args);
      if (!proc) { unlink(fp); return resolve({ error: 'non trovo Python (cartella venv311)' }); }
      me.proc = proc;
      let buf = '', err = '', done = null, fail = null, warn = null;
      const line = (l) => {
        if (!l.startsWith('{')) return;
        let m; try { m = JSON.parse(l); } catch (_) { return; }
        if (m.type === 'done') done = m;
        else if (m.type === 'error') fail = m.error;
        else if (m.type === 'warn' || m.type === 'warning') warn = m.error || warn;
        else onPhase(m);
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
      proc.on('close', () => {
        line(buf.trim());
        unlink(fp);
        me.proc = null;
        resolve(done ? { done, warn } : { error: fail || err.trim().split('\n').pop() || 'analisi interrotta' });
      });
    });
  }

  // ingest: scrive nel catalogo scena, nomi sicuri e categoria proposta.
  async function run({ ids, filters, ingest = true, auto = false } = {}) {
    if (job) return { ok: false, busy: true, error: 'c\'è già un\'analisi in corso' };
    const me = job = { stop: false, proc: null };
    const out = { items: [], scenes: 0, people: 0, categories: 0, stash: null, warn: null };
    const progress = (d) => send('library:event', { event: 'identifyJob', data: { auto, plan: !ingest, ...d } });
    let error = null;
    try {
      const sources = await call('identifyInput', { ids, filters });
      for (const s of sources) {
        if (me.stop) break;
        const idOf = new Map(s.files.map(f => [f.path.toLowerCase(), f.id]));
        const r = await analyze({
          ...rules(s.root), root: s.root, roles: s.roles, files: s.files.map(f => f.path),
          people: s.people, rejected: s.rejected, catalog: true,
        }, me, (m) => progress({ source: s.name, phase: m.phase, text: m.text, done: m.current || 0, total: m.total || 0, name: m.file || '' }));
        if (me.stop) break;
        if (r.error) { error = r.error; break; }
        if (r.warn) out.warn = r.warn;
        out.stash = r.done.summary && r.done.summary.stash;
        const items = r.done.items.map(i => ({ ...i, id: idOf.get(i.path.toLowerCase()) })).filter(i => i.id);
        if (ingest) {
          for (let i = 0; i < items.length; i += 200) {
            const n = await call('identifyIngest', { items: items.slice(i, i + 200) });
            for (const k of ['scenes', 'people', 'categories']) out[k] += n[k];
          }
        }
        for (const i of items) {
          out.items.push({
            id: i.id, sourceId: s.sourceId, root: s.root, path: i.path, name: i.name, size: i.size, oshash: i.oshash,
            dest: i.dest, destRel: i.destRel, newFolder: i.newFolder, conf: i.conf, reason: i.reason, unsorted: i.unsorted,
            who: i.primary, performers: i.performers.map(p => p.name), category: i.category ? i.category.name : null,
            scene: i.scene ? { title: i.scene.title, studio: i.scene.studio, conf: i.scene.conf } : null,
            dup: i.dup ? { kind: i.dup.kind, of: i.dup.ofName } : null,
          });
        }
      }
    } catch (e) { error = e.message; } finally {
      job = null;
      progress({ finished: true, stopped: me.stop, error: me.stop ? null : error });
      if (ingest && !me.stop) send('library:event', { event: 'changed', data: { reason: 'identify' } });
    }
    return { ok: !error || me.stop, stopped: me.stop, error: me.stop ? null : error, ...out };
  }

  function cancel() {
    if (job) { job.stop = true; try { job.proc && job.proc.kill(); } catch (_) {} }
    return { ok: true };
  }

  return { run, cancel, running: () => !!job };
};
