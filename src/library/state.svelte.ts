import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import * as api from './api';
import type { Facets, FileRow, Filters, Sort } from './api';

export type View = 'grid' | 'list' | 'performers' | 'faces';
export type Dialog =
  | null
  | { kind: 'move'; ids: number[] }
  | { kind: 'source' }
  | { kind: 'osk' }
  | { kind: 'help' }
  | { kind: 'roles'; sourceId: number }
  | { kind: 'trash'; ids: number[] }
  | { kind: 'rename'; ids: number[]; scope?: 'ids' | 'folder' | 'view' | 'all'; sourceId?: number; folder?: string }
  | { kind: 'convert'; ids: number[] }
  | { kind: 'analyze'; ids: number[]; filters?: Filters }
  | { kind: 'organize'; ids: number[]; filters?: Filters; title?: string }
  | { kind: 'auto' }
  | { kind: 'who'; faceIds: number[]; imgs: string[]; candidates: api.Person[] };

export interface Menu { x: number; y: number; ids: number[]; id: number }

export interface FolderMenu { x: number; y: number; sourceId: number; folder: string; path: string }

export interface Job { id: string; label: string; text?: string; done?: number; total?: number; finished?: boolean; error?: string }
export interface Toast { id: number; text: string; action?: { label: string; run: () => void }; ttl: number }

export const ZOOM_MIN = 36, ZOOM_MAX = 1600;
export function clampZoom(z: number) { return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z))); }

const SAVED_KEY = 'maniac.library.ui';
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '{}'); } catch { return {}; } })();

export const ui = $state({
  open: false,
  tv: !!saved.tv,
  view: (saved.view || 'grid') as View,
  // Larghezza voluta di un'anteprima: da qui nasce il numero di colonne (mosaico … una sola).
  zoom: clampZoom(+saved.zoom || ({ s: 180, m: 250, l: 340 } as Record<string, number>)[saved.size] || 250),
  filters: {} as Filters,
  sort: (saved.sort || { by: 'added', dir: 'desc' }) as Sort,
  q: '',
  total: 0,
  loading: false,
  facets: null as Facets | null,
  detailId: null as number | null,
  dialog: null as Dialog,
  jobs: {} as Record<string, Job>,
  toasts: [] as Toast[],
  tick: 0,
  // Cresce a ogni ricarica della vista (filtri, catalogo cambiato): i gruppi la seguono.
  rev: 0,
  // Cresce quando cambiano i volti (analisi, nomi dati): scheda e revisione si rileggono.
  facesRev: 0,
  error: '',
  selectMode: false,
  menu: null as Menu | null,
  folderMenu: null as FolderMenu | null,
  groupBy: (saved.groupBy || 'none') as GroupBy,
  showFilters: false,
});

export type GroupBy = 'none' | 'category' | 'performer' | 'studio' | 'folder' | 'year' | 'resolution' | 'duration' | 'added';

// Righe mostrate fuori dalla griglia (file dei gruppi): così il menu e gli
// aggiornamenti (miniature, preferiti) le trovano.
const extraRows = new Map<number, FileRow>();
export function rememberRows(rows: FileRow[]) {
  if (extraRows.size > 5000) extraRows.clear();
  for (const r of rows) extraRows.set(r.id, r);
}

export const selection = new SvelteSet<number>();

export function persistUi() {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify({ tv: ui.tv, view: ui.view, zoom: ui.zoom, sort: ui.sort, groupBy: ui.groupBy })); } catch {}
}

// ─── pagine dei risultati (fuori dallo stato reattivo: possono essere decine di migliaia) ───
export const PAGE = 120;
const pages = new Map<number, FileRow[]>();
const loadingPages = new Set<number>();
let generation = 0;

export function rowAt(i: number): FileRow | undefined {
  const p = pages.get(Math.floor(i / PAGE));
  return p ? p[i % PAGE] : undefined;
}

export function findRow(id: number): FileRow | undefined {
  for (const p of pages.values()) { const r = p.find(x => x.id === id); if (r) return r; }
  return extraRows.get(id);
}

export function currentFilters(): Filters {
  const f: Filters = { ...ui.filters };
  if (ui.q.trim()) f.q = ui.q.trim();
  return f;
}

export async function ensureRange(from: number, to: number) {
  const g = generation;
  const first = Math.floor(Math.max(0, from) / PAGE), last = Math.floor(Math.max(0, to) / PAGE);
  const wanted: number[] = [];
  for (let p = first; p <= last; p++) if (!pages.has(p) && !loadingPages.has(p)) wanted.push(p);
  await Promise.all(wanted.map(async (p) => {
    loadingPages.add(p);
    try {
      const r = await api.query(currentFilters(), ui.sort, p * PAGE, PAGE);
      if (g !== generation) return;
      pages.set(p, r.rows);
      ui.total = r.total;
      ui.tick++;
    } catch (e) {
      ui.error = (e as Error).message;
    } finally { loadingPages.delete(p); }
  }));
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined;
export function reload(keepScroll = false) {
  clearTimeout(reloadTimer);
  generation++;
  pages.clear();
  loadingPages.clear();
  ui.loading = true;
  ui.rev = untrack(() => ui.rev) + 1;
  const g = generation;
  return api.query(currentFilters(), ui.sort, 0, PAGE).then((r) => {
    if (g !== generation) return;
    pages.set(0, r.rows);
    ui.total = r.total;
    ui.error = '';
    if (!keepScroll) scrollToTopSignal.n++;
    ui.tick++;
  }).catch((e) => { ui.error = (e as Error).message; }).finally(() => { if (g === generation) ui.loading = false; });
}
export function reloadSoon(ms = 220) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => reload(true), ms);
}
export const scrollToTopSignal = $state({ n: 0 });

export async function refreshFacets() {
  try { ui.facets = await api.facets(); } catch (e) { ui.error = (e as Error).message; }
}

export function setFilters(f: Filters) {
  ui.filters = f;
  selection.clear();
  reload();
}

export function setSort(by: string, dir?: 'asc' | 'desc') {
  // L'ordine casuale ha un seme: resta lo stesso mentre si scorre e si seleziona.
  ui.sort = { by, dir: dir || (by === 'name' ? 'asc' : 'desc'), ...(by === 'random' ? { seed: 1 + Math.floor(Math.random() * 999999) } : {}) };
  persistUi();
  reload();
}

// ─── avvisi ───
let toastSeq = 0;
export function toast(text: string, action?: Toast['action'], ttl = 4500) {
  const t: Toast = { id: ++toastSeq, text, action, ttl };
  ui.toasts = [...ui.toasts, t];
  setTimeout(() => { ui.toasts = ui.toasts.filter(x => x.id !== t.id); }, ttl);
}

export function setJob(id: string, patch: Partial<Job>) {
  const prev = ui.jobs[id] || { id, label: '' };
  ui.jobs = { ...ui.jobs, [id]: { ...prev, ...patch } };
  if (patch.finished) setTimeout(() => { const { [id]: _, ...rest } = ui.jobs; ui.jobs = rest; }, 4000);
}

// Righe toccate da un evento (miniatura pronta, preferito…): aggiorna in loco.
export function patchRow(id: number, patch: Partial<FileRow>) {
  let hit = false;
  for (const p of pages.values()) { const r = p.find(x => x.id === id); if (r) { Object.assign(r, patch); hit = true; } }
  const e = extraRows.get(id);
  if (e) { Object.assign(e, patch); hit = true; }
  if (hit) ui.tick++;
}

export async function selectedIds(): Promise<number[]> {
  return [...selection];
}

// Tutti gli id nell'ordine mostrato: la selezione trascinata non dipende dalle pagine caricate.
let orderGen = -1;
let order: number[] = [];
export async function orderedIds(): Promise<number[]> {
  if (orderGen === generation) return order;
  const g = generation;
  const list = await api.ids(currentFilters(), ui.sort);
  if (g === generation) { order = list; orderGen = g; }
  return list;
}

export async function selectAll() {
  const all = await api.ids(currentFilters(), ui.sort);
  selection.clear();
  for (const id of all) selection.add(id);
}

export async function selectRange(fromIndex: number, toIndex: number) {
  const a = Math.min(fromIndex, toIndex), b = Math.max(fromIndex, toIndex);
  const list = await orderedIds();
  for (let i = a; i <= b && i < list.length; i++) selection.add(list[i]);
}
