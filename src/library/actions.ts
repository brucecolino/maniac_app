// Azioni su uno o più video, usate dal menu, dalla barra di selezione e dalla scheda.
import * as api from './api';
import type { FileRow } from './api';
import { ui, selection, findRow, toast, refreshFacets, reload } from './state.svelte';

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
