// Azioni su uno o più video, usate dal menu, dalla barra di selezione e dalla scheda.
import * as api from './api';
import type { FileRow, Filters, Person } from './api';
import { ui, selection, currentFilters, findRow, toast, refreshFacets, reload, reloadSoon, setJob } from './state.svelte';

export async function rowsFor(ids: number[]): Promise<FileRow[]> {
  const known = ids.map(id => findRow(id));
  if (known.every(Boolean)) return known as FileRow[];
  const out: FileRow[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const r = await api.query({ ids: ids.slice(i, i + 500) } as any, { by: 'name', dir: 'asc' }, 0, 500);
    out.push(...r.rows);
  }
  const byId = new Map(out.map(r => [r.id, r]));
  return ids.map(id => byId.get(id)).filter(Boolean) as FileRow[];
}

// Il primo parte subito, gli altri vanno in coda nello stesso player.
export async function sendToPlayer(ids: number[], playerId: number, onStarted?: () => void) {
  const rows = await rowsFor(ids);
  if (!rows.length) return;
  rows.forEach((r, i) => api.play(r, playerId, i === 0));
  api.call('played', { id: rows[0].id }).catch(() => {});
  if (rows.length > 1) api.hostToast(`${rows.length} video nel player ${playerId + 1}`);
  onStarted && onStarted();
}

export async function queueToPlayer(ids: number[], playerId: number) {
  const rows = await rowsFor(ids);
  rows.forEach(r => api.play(r, playerId, false));
  toast(rows.length === 1 ? `In coda nel player ${playerId + 1}` : `${rows.length} video in coda nel player ${playerId + 1}`);
}

export async function reveal(id: number) {
  const [r] = await rowsFor([id]);
  if (r) api.bridge().reveal(r.path);
}

export function askMove(ids: number[]) {
  ui.menu = null;
  if (ids.length) ui.dialog = { kind: 'move', ids };
}

// Sposta e propone subito di annullare. Vero se almeno un file si è mosso.
export async function moveOps(ops: { from: string; to: string }[], where: string): Promise<boolean> {
  setJob('move', { label: 'Spostamento', text: `${ops.length} file`, finished: false, error: undefined });
  try {
    const r = await api.bridge().move(JSON.parse(JSON.stringify(ops)));
    setJob('move', { text: `${r.moved} spostati${r.failed ? ` · ${r.failed} non riusciti` : ''}`, finished: true, error: r.ok ? undefined : r.error });
    if (!r.moved) return false;
    selection.clear();
    await refreshFacets();
    reload(true);
    const snap = r.snapshot || undefined;
    toast(`${r.moved} video ${r.moved === 1 ? 'spostato' : 'spostati'} in ${where}${r.failed ? ` · ${r.failed} non riusciti` : ''}`, { label: 'Annulla', run: () => undoMove(snap) }, 30000);
    return true;
  } catch (e) { setJob('move', { error: (e as Error).message, finished: true }); return false; }
}
export async function undoMove(snapshot?: string) {
  const u = await api.bridge().undoMove(snapshot);
  toast(u.ok && u.restored ? `Rimessi a posto ${u.restored} video` : 'Non riesco ad annullare: ' + (u.error || 'i file non sono più lì'));
  await refreshFacets();
  reload(true);
}

export function askTrash(ids: number[]) {
  ui.menu = null;
  if (ids.length) ui.dialog = { kind: 'trash', ids };
}

export function askRename(ids: number[], scope?: 'ids' | 'folder' | 'view' | 'all', where?: { sourceId: number; folder?: string }) {
  ui.menu = null;
  ui.dialog = { kind: 'rename', ids: ids.map(Number), scope: scope || (ids.length ? 'ids' : 'view'), sourceId: where?.sourceId, folder: where?.folder };
}

export function askConvert(ids: number[]) {
  ui.menu = null;
  if (ids.length) ui.dialog = { kind: 'convert', ids: ids.map(Number) };
}

// ─── performer e volti ───────────────────────────────────────────────────
export function askAnalyze(ids: number[], filters?: Filters) {
  ui.menu = null;
  ui.dialog = { kind: 'analyze', ids: ids.map(Number), filters };
}
export function askOrganize(ids: number[], filters?: Filters, title?: string) {
  ui.menu = null;
  ui.dialog = { kind: 'organize', ids: ids.map(Number), filters: filters || (ids.length ? undefined : currentFilters()), title };
}

// Analisi completa: prima la scena (dà titolo e cast), poi i volti, alla fine le cartelle.
export async function runAnalysis(o: { scope: Record<string, unknown>; scene: boolean; faces: Record<string, unknown> | null }) {
  const scope = JSON.parse(JSON.stringify(o.scope));
  const parts: string[] = [];
  let ids: number[] = scope.ids || [];
  try {
    if (!ids.length) ids = await api.ids(scope.filters || {}, ui.sort);
    if (o.scene) {
      setJob('identify', { label: 'Scena e categoria', text: 'Avvio…', done: 0, total: 0, finished: false, error: undefined });
      const r = await api.bridge().identify({ ids });
      if (!r.ok) { setJob('identify', { error: r.error || 'analisi non riuscita', finished: true }); toast('Analisi non riuscita: ' + (r.error || '')); return; }
      if (r.stopped) { setJob('identify', { text: 'Fermata', finished: true }); return; }
      const known = r.items.filter(i => i.scene).length;
      parts.push(known === 1 ? '1 scena riconosciuta' : `${known} scene riconosciute`);
      if (r.categories) parts.push(`${r.categories} con una categoria proposta`);
      if (r.stash?.disabled) parts.push('StashDB non disponibile: ' + r.stash.disabled);
      setJob('identify', { text: parts.join(' · '), finished: true });
      await refreshFacets();
      reload(true);
    }
    if (o.faces) {
      const t = await runFaces({ ids, ...o.faces }, true);
      if (t == null) return;
      parts.push(...t);
    }
    toast(parts.join(' · '), { label: 'Riorganizza nelle cartelle…', run: () => askOrganize(ids) }, 20000);
  } catch (e) {
    setJob('identify', { label: 'Scena e categoria', error: (e as Error).message, finished: true });
  }
}

export function askWho(faceIds: number[], imgs: string[], candidates: Person[]) {
  ui.dialog = { kind: 'who', faceIds: faceIds.map(Number), imgs: [...imgs], candidates: JSON.parse(JSON.stringify(candidates)) };
}

// quiet: il riepilogo lo mostra chi l'ha chiamata.
export async function runFaces(o: Record<string, unknown>, quiet = false): Promise<string[] | null> {
  const label = o.mode === 'match' ? 'Confronto i volti' : 'Performer nei video';
  setJob('faces', { label, text: 'Avvio…', done: 0, total: 0, finished: false, error: undefined });
  try {
    const r = await api.bridge().facesRun(JSON.parse(JSON.stringify(o)));
    if (!r.ok) { setJob('faces', { error: r.error || 'analisi non riuscita', finished: true }); toast('Analisi non riuscita: ' + (r.error || '')); return null; }
    const parts: string[] = [];
    if (r.videos) parts.push(`${r.videos} video analizzati, ${r.named} con almeno un nome`);
    if (r.changed) parts.push(`${r.changed} video aggiornati`);
    if (!parts.length) parts.push(r.stopped ? 'Fermata' : 'Nessuna novità');
    else if (r.stopped) parts.push('fermata');
    if (r.failed.length) parts.push(`${r.failed.length} non letti (${r.failed[0].name}: ${r.failed[0].error})`);
    if (r.gpu === false) parts.push('la scheda video non è disponibile: ho usato il processore, più lento');
    if (r.warn) parts.push(r.warn);
    setJob('faces', { label, text: parts.join(' · '), finished: true, error: undefined });
    ui.facesRev++;
    await refreshFacets();
    reload(true);
    if (!quiet) toast(parts.join(' · '), ui.view === 'faces' ? undefined : { label: 'Rivedi i volti', run: () => { ui.detailId = null; ui.view = 'faces'; } }, 15000);
    return parts;
  } catch (e) {
    setJob('faces', { error: (e as Error).message, finished: true });
    return null;
  }
}

function facesChanged() {
  ui.facesRev++;
  refreshFacets();
  reloadSoon();
}
function undoFaces(prev: unknown) {
  return { label: 'Annulla', run: () => { api.call('faceRestore', { prev }).then(facesChanged).catch((e) => toast(e.message)); } };
}
export async function nameFaces(faceIds: number[], who: { performerId?: number; name?: string }) {
  try {
    const r = await api.call('faceName', { faceIds: faceIds.map(Number), ...who });
    facesChanged();
    toast(`${r.performer.name}: salvato in ${r.files === 1 ? '1 video' : r.files + ' video'}`, undoFaces(r.prev), 9000);
  } catch (e) { toast((e as Error).message); }
}
export async function rejectFaces(faceIds: number[]) {
  try {
    const r = await api.call('faceReject', { faceIds: faceIds.map(Number) });
    facesChanged();
    toast('Tolto: per questo video non lo propongo più', undoFaces(r.prev), 9000);
  } catch (e) { toast((e as Error).message); }
}
export async function ignoreFaces(faceIds: number[]) {
  try {
    const r = await api.call('faceIgnore', { faceIds: faceIds.map(Number) });
    facesChanged();
    toast('Volto ignorato', undoFaces(r.prev), 9000);
  } catch (e) { toast((e as Error).message); }
}

export async function trash(ids: number[]) {
  // Copia semplice: un array reattivo di Svelte non passa tra i processi.
  ids = ids.map(Number);
  const r = await api.bridge().trash(ids);
  for (const id of ids) selection.delete(id);
  if (ui.detailId != null && ids.includes(ui.detailId)) ui.detailId = null;
  await refreshFacets();
  reload(true);
  const where = r.ownTrash && !r.recycled ? 'nel cestino di Maniac' : r.ownTrash ? 'nel Cestino (alcuni nel cestino di Maniac)' : 'nel Cestino di Windows';
  const msg = r.trashed ? `${r.trashed} video ${where}` : 'Nessun video eliminato';
  const fail = r.failed.length ? ` · ${r.failed.length} non riusciti (${r.failed[0].error})` : '';
  if (r.undo) {
    const token = r.undo;
    toast(msg + fail, {
      label: 'Annulla',
      run: async () => {
        const u = await api.bridge().untrash(token);
        toast(u.ok ? `Rimessi a posto ${u.restored ?? 0} video` : 'Non riesco a ripristinare: ' + (u.error || ''));
        await refreshFacets();
        reload(true);
      },
    }, 30000);
  } else {
    toast(msg + fail + (r.recycled ? ' · si recuperano dal Cestino' : ''), undefined, 7000);
  }
}

export async function setFavorite(ids: number[], value: boolean) {
  await api.call('favorite', { ids, value });
  for (const id of ids) { const r = findRow(id); if (r) r.favorite = value ? 1 : 0; }
  ui.tick++;
  refreshFacets();
}

export function openMenu(e: MouseEvent | { clientX: number; clientY: number }, id: number) {
  const ids = selection.has(id) && selection.size > 1 ? [...selection] : [id];
  ui.menu = { x: e.clientX, y: e.clientY, ids, id };
}
