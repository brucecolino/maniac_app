// Ponte verso window.maniac.library (preload) e verso il player di index.html.

export interface PerfRef { id: number; name: string; conf?: string; source?: string }
export interface CatRef { id: number; name: string; kind: 'primary' | 'complementary'; conf?: string; source?: string }

export interface FileRow {
  id: number;
  oshash: string | null;
  path: string;
  name: string;
  folder: string | null;
  size: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  title: string | null;
  studio: string | null;
  release_date: string | null;
  scene_id: string | null;
  favorite: number;
  thumb: number;
  unsorted: number;
  dup_group: number | null;
  added_at: number;
  performers: PerfRef[];
  categories: CatRef[];
}

// Persone e volti (analisi dei performer)
export const FACE_MODEL = 'lvface_b';
export interface Person { id: number; name: string; image_url?: string | null; n?: number; score?: number; folder?: string | null; stash_id?: string | null }
export interface Face { id: number; img: string; n: number; q: number; t: number; source: 'auto' | 'user' | 'ignored'; conf: string | null; score: number | null; performer: Person | null; candidates: Person[] }
interface FaceFile { id: number; name: string; title: string | null; path: string }
export interface FacePending { id: number; img: string; t: number; n: number; conf: string; score: number; performer: Person | null; file: FaceFile }
export interface FaceGroup { grp: number; files: number; n: number; faceIds: number[]; candidates: Person[]; faces: { id: number; img: string; t: number; file: FaceFile }[] }
export interface FaceTwin { a: Person; b: Person; score: number }
export interface FacesPlan { total: number; done: number; learn: { people: number; files: number }; photos: { have: number; todo: number } }
export interface FacesResult { ok: boolean; stopped: boolean; error: string | null; videos: number; named: number; changed: number; failed: { id: number; name: string; error: string }[]; people: number; gpu: boolean | null; warn: string | null }

export interface FileDetail extends FileRow {
  stages: Record<string, number>;
  scene: null | { stash_id: string; title: string; code: string; release_date: string; studio: string; tags: string[]; performers: { id: string; name: string }[] };
  tags: { id: number; label: string; color: string | null; source: string }[];
  appearances: { performer_id: number; name: string; t_start: number; t_end: number; score: number | null }[];
  faces: Face[];
  segments: { t: number; labels: string[] }[];
  reasons: { name: string; kind: string; conf: string; score: number; source: string; reason: string | null }[];
  duplicates: { id: number; path: string; size: number; width: number | null; height: number | null; duration: number | null }[];
  vcodec: string | null;
  acodec: string | null;
  play_count: number;
}

export interface Source { id: number; path: string; name: string; roles: Record<string, string>; last_scan: number | null; files: number; visible?: number; auto: AutoSettings }
// Analisi continua di una cartella e registro di cosa ha fatto
export interface AutoSettings { on: boolean; move: 'certain' | 'probable' | 'no'; faces: boolean }
export interface AutoEntry { at: number; id: number; sourceId: number; name: string; path: string | null; who: string[]; scene: string | null; category: string | null; to: string | null; proposed: string | null; conf: string; reason: string; snapshot: string | null; undone?: boolean }
// Un video riconosciuto e la cartella dove starebbe bene
export interface PlanItem {
  id: number; sourceId: number; root: string; path: string; name: string; size: number; oshash: string | null;
  dest: string | null; destRel: string | null; newFolder: boolean; conf: string; reason: string; unsorted: boolean;
  who: string | null; performers: string[]; category: string | null;
  scene: { title: string; studio: string; conf: string } | null; dup: { kind: string; of: string } | null;
}
export interface IdentifyResult { ok: boolean; busy?: boolean; stopped: boolean; error: string | null; items: PlanItem[]; scenes: number; people: number; categories: number; warn: string | null; stash: { enabled: boolean; requests: number; disabled: string | null } | null }
export interface OrganizeRules { layout: string; createPerformerFolders: boolean; minPerformerFiles: number }
export interface Facets {
  sources: Source[];
  collections: Record<string, number>;
  performers: { id: number; name: string; stash_id: string | null; image_url: string | null; folder: string | null; n: number }[];
  categories: { id: number; name: string; folder: string | null; n: number; also: number }[];
  tags: { id: number; label: string; color: string | null; n: number }[];
  studios: { name: string; n: number }[];
  hidden?: HiddenFolder[];
}

export interface HiddenFolder { sourceId: number; folder: string; source: string; path: string; n: number }
export interface FolderNode { sourceId: number; source: string; folder: string; path: string; n: number; nv: number; hidden: boolean }

export interface Filters {
  q?: string;
  collection?: string;
  sourceId?: number;
  folder?: string;
  performerId?: number;
  categoryId?: number;
  categoryKind?: 'primary' | 'complementary';
  tagId?: number;
  studio?: string;
  minDuration?: number;
  maxDuration?: number;
  minHeight?: number;
  maxHeight?: number;
  resUnknown?: boolean;
  durUnknown?: boolean;
  minSize?: number;
  maxSize?: number;
  exts?: string[];
  addedDays?: number;
  addedMonth?: string;
  year?: string;
  noYear?: boolean;
  topFolder?: string;
  noStudio?: boolean;
  favorite?: boolean;
  unsorted?: boolean;
  duplicates?: boolean;
  noCategory?: boolean;
  watched?: 'yes' | 'no';
  identified?: 'yes' | 'no';
  hasPerformer?: 'yes' | 'no';
  ids?: number[];
}
export interface Sort { by: string; dir: 'asc' | 'desc'; seed?: number }

export interface Destination { kind: 'category' | 'performer'; name: string; rel: string; path: string; n?: number; source?: string | null }

interface LibraryBridge {
  call(method: string, params?: unknown): Promise<any>;
  addSource(opts?: { folder?: string; roles?: Record<string, string> }): Promise<any>;
  detect(dir: string): Promise<any>;
  reveal(p: string): Promise<any>;
  pickFolder(): Promise<string | null>;
  move(ops: { from: string; to: string }[]): Promise<{ ok: boolean; moved: number; failed: number; snapshot: string | null; error?: string }>;
  undoMove(snapshot?: string): Promise<{ ok: boolean; restored?: number; error?: string }>;
  cancelMove(): Promise<any>;
  trash(ids: number[]): Promise<{ ok: boolean; trashed: number; recycled: number; ownTrash: number; failed: { id: number; name: string; error: string }[]; undo: string | null }>;
  untrash(token: string): Promise<{ ok: boolean; restored?: number; error?: string }>;
  convert(ids: number[], opts: Record<string, unknown>): Promise<{ ok: boolean; converted: number; skipped: number; failed: { id: number; name: string; error: string }[]; recycled: number; ownTrash: number; undo: string | null; error?: string }>;
  convertCancel(): Promise<any>;
  facesCheck(o?: Record<string, unknown>): Promise<{ ok: boolean; error?: string; missing: [string, number][]; running: boolean }>;
  facesRun(o: Record<string, unknown>): Promise<FacesResult>;
  facesCancel(): Promise<any>;
  identify(o: Record<string, unknown>): Promise<IdentifyResult>;
  identifyCancel(): Promise<any>;
  onEvent(cb: (msg: { event: string; data: any }) => void): () => void;
  onMove(cb: (msg: any) => void): () => void;
}

interface Host {
  maniac?: { library?: LibraryBridge };
  addFileByPath?: (path: string, name?: string, opts?: Record<string, unknown>) => void;
  toast?: (msg: string) => void;
  maniacHost?: { S?: any };
  togglePlay?: (pid: number) => void;
  setMulti?: (n: number) => void;
  saveConfig?: () => void;
  openPanel?: (name: string) => void;
  openLibOrganizer?: () => void;
  openAnalyzeWizard?: (path: string) => void;
  openAutoTagWizard?: (path: string) => void;
}

const host = window as unknown as Host;
const hostS = (): any => host.maniacHost && host.maniacHost.S;

export const bridge = (): LibraryBridge => {
  const b = host.maniac && host.maniac.library;
  if (!b) throw new Error('Libreria disponibile solo dentro Maniac');
  return b;
};

// Lo stato di Svelte è fatto di Proxy, che l'IPC non sa clonare: si manda una copia semplice.
const plain = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export async function call<T = any>(method: string, params?: unknown): Promise<T> {
  const r = await bridge().call(method, plain(params));
  if (r && typeof r === 'object' && 'error' in r && r.error) throw new Error(r.error);
  return r as T;
}

export const query = (filters: Filters, sort: Sort, offset: number, limit: number) =>
  call<{ total: number; offset: number; rows: FileRow[] }>('query', { filters, sort, offset, limit });
export const ids = (filters: Filters, sort: Sort) => call<number[]>('ids', { filters, sort });
export const facets = () => call<Facets>('facets');
export const fileDetail = (id: number) => call<FileDetail>('file', { id });
export const performer = (id: number) => call<any>('performer', { id });

export const thumbUrl = (h: string | null, kind: 't' | 's' | 'l' = 't') => (h ? `maniac-thumb://${kind}/${h}.jpg` : '');

export function players(): number {
  const S = hostS();
  const n = S && +S.multi;
  return n > 0 ? n : 1;
}

// Se il player scelto non è aperto, apre la griglia fino a quel player
// con la funzione del menu multi-player di Maniac (il player resta quello di sempre).
export function ensurePlayer(playerId: number) {
  const S = hostS();
  if (!S || playerId < (+S.multi || 1)) return;
  if (typeof host.setMulti === 'function') host.setMulti(playerId + 1);
}

export function play(row: { path: string; name: string }, playerId = 0, now = true, at = 0) {
  if (!host.addFileByPath) return;
  ensurePlayer(playerId);
  host.addFileByPath(row.path, row.name, { playNow: now, playerId });
  if (now && at > 0) seekWhenReady(playerId, row.path, at);
}

// Il player carica il file da solo: appena è pronto lo porta al momento scelto.
let seekTimer: ReturnType<typeof setInterval> | undefined;
function seekWhenReady(playerId: number, path: string, at: number) {
  clearInterval(seekTimer);
  const until = Date.now() + 15000;
  seekTimer = setInterval(() => {
    if (Date.now() > until) { clearInterval(seekTimer); return; }
    const p = hostS()?.players?.[playerId];
    const v: HTMLVideoElement | undefined = p?.vidEl;
    if (!v || p.playlist?.[p.idx]?.path !== path || v.readyState < 1 || !v.duration) return;
    clearInterval(seekTimer);
    v.currentTime = Math.min(at, Math.max(0, v.duration - 1));
  }, 120);
}

export function hostToast(msg: string) {
  if (host.toast) host.toast(msg);
}

// Regole di sistemazione condivise con l'Organizer di Maniac (S.libOrgCfg).
export function organizeRules(): OrganizeRules {
  const c = hostS()?.libOrgCfg || {};
  return {
    layout: ['current', 'category_performer', 'performer_category'].includes(c.layout) ? c.layout : 'current',
    createPerformerFolders: c.createPerformerFolders !== false,
    minPerformerFiles: c.minPerformerFiles >= 1 ? c.minPerformerFiles : 5,
  };
}
export function saveOrganizeRules(r: OrganizeRules) {
  const S = hostS();
  if (!S) return;
  S.libOrgCfg = { ...(S.libOrgCfg || {}), ...r };
  host.saveConfig?.();
}

// Gli strumenti di sempre (volti/luoghi/oggetti, organizer passo passo e classico).
export function openTool(t: 'elements' | 'wizard' | 'autotag' | 'liborg' | 'classic') {
  if (t === 'elements') host.openPanel?.('ai');
  else if (t === 'classic') host.openPanel?.('organizer');
  else if (t === 'wizard') host.openAnalyzeWizard?.('');
  else if (t === 'autotag') host.openAutoTagWizard?.('');
  else host.openLibOrganizer?.();
}

export function legacyData() {
  const S = hostS() || {};
  return { fileTags: S._fileTags || {}, favorites: S.favorites || [] };
}

export function fmtDuration(s: number | null | undefined): string {
  if (!s || s <= 0) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function fmtSize(b: number | null | undefined): string {
  if (!b) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return v.toFixed(v >= 100 || i === 0 ? 0 : 1) + ' ' + u[i];
}

export function resLabel(h: number | null | undefined): string {
  if (!h) return '';
  if (h >= 2000) return '4K';
  if (h >= 1400) return '1440p';
  if (h >= 1000) return '1080p';
  if (h >= 700) return '720p';
  return h + 'p';
}

export function cleanName(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function basename(p: string): string {
  return p.split(/[\\/]/).pop() || p;
}

export function joinPath(dir: string, name: string): string {
  return dir.replace(/[\\/]+$/, '') + '\\' + name;
}
