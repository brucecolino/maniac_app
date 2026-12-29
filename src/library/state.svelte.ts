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
  | { kind: 'faces'; ids: number[]; filters?: Filters }
  | { kind: 'who'; faceIds: number[]; imgs: string[]; candidates: api.Person[] };

export interface Menu { x: number; y: number; ids: number[]; id: number }

export interface Job { id: string; label: string; text?: string; done?: number; total?: number; finished?: boolean; error?: string }
export interface Toast { id: number; text: string; action?: { label: string; run: () => void }; ttl: number }

const SAVED_KEY = 'maniac.library.ui';
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '{}'); } catch { return {}; } })();

export const ui = $state({
  open: false,
  tv: !!saved.tv,
  view: (saved.view || 'grid') as View,
  size: (saved.size || 'm') as 's' | 'm' | 'l',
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
  try { localStorage.setItem(SAVED_KEY, JSON.stringify({ tv: ui.tv, view: ui.view, size: ui.size, sort: ui.sort, groupBy: ui.groupBy })); } catch {}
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
  ui.sort = { by, dir: dir || (by === 'name' ? 'asc' : 'desc') };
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

export async function selectAll() {
  const all = await api.ids(currentFilters(), ui.sort);
  selection.clear();
  for (const id of all) selection.add(id);
}

export async function selectRange(fromIndex: number, toIndex: number) {
  const a = Math.min(fromIndex, toIndex), b = Math.max(fromIndex, toIndex);
  await ensureRange(a, b);
  for (let i = a; i <= b; i++) { const r = rowAt(i); if (r) selection.add(r.id); }
}
