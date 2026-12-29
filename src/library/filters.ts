import type { Facets, Filters } from './api';

export const DURATIONS: { label: string; min?: number; max?: number }[] = [
  { label: 'Meno di 5 min', max: 299.99 },
  { label: '5–15 min', min: 300, max: 899.99 },
  { label: '15–30 min', min: 900, max: 1799.99 },
  { label: '30–60 min', min: 1800, max: 3599.99 },
  { label: "Più di un'ora", min: 3600 },
];
export const RESOLUTIONS: { label: string; min?: number; max?: number }[] = [
  { label: 'Sotto i 720p', min: 1, max: 699 },
  { label: '720p', min: 700, max: 999 },
  { label: '1080p', min: 1000, max: 1999 },
  { label: '4K', min: 2000 },
];
const MB = 1024 * 1024, GB = 1024 * MB;
export const SIZES: { label: string; min?: number; max?: number }[] = [
  { label: 'Meno di 500 MB', max: 500 * MB },
  { label: '500 MB – 2 GB', min: 500 * MB, max: 2 * GB },
  { label: '2–5 GB', min: 2 * GB, max: 5 * GB },
  { label: 'Più di 5 GB', min: 5 * GB },
];
export const ADDED: { label: string; days: number }[] = [
  { label: 'Ultimi 7 giorni', days: 7 },
  { label: 'Ultimi 30 giorni', days: 30 },
  { label: 'Ultimi 3 mesi', days: 90 },
  { label: "Ultimo anno", days: 365 },
];

const COLLECTIONS: Record<string, string> = {
  unsorted: 'Da smistare', unanalyzed: 'Volti da analizzare', faceCheck: 'Volti da confermare', noPerformer: 'Senza performer', noCategory: 'Senza categoria',
  duplicates: 'Duplicati', recent: 'Aggiunti di recente', favorites: 'Preferiti', identified: 'Riconosciuti su StashDB',
  suggested: 'Con suggerimenti', missing: 'Non più trovati',
};

const rangeLabel = (list: { label: string; min?: number; max?: number }[], min?: number, max?: number) =>
  list.find(x => (x.min || undefined) === (min || undefined) && (x.max || undefined) === (max || undefined))?.label;

export interface Chip { label: string; remove: (f: Filters) => Filters }

const without = (...keys: (keyof Filters)[]) => (f: Filters) => {
  const out: any = { ...f };
  for (const k of keys) delete out[k];
  return out as Filters;
};

// Un'etichetta per ogni filtro attivo, con il modo di toglierlo.
export function chips(f: Filters, fc: Facets | null): Chip[] {
  const out: Chip[] = [];
  const any = f as any;
  if (f.collection && COLLECTIONS[f.collection]) out.push({ label: COLLECTIONS[f.collection], remove: without('collection') });
  if (f.sourceId) {
    const name = fc?.sources.find(s => s.id === f.sourceId)?.name || 'Cartella';
    out.push({ label: f.folder ? `${name} › ${f.folder.split(/[\\/]/).join(' › ')}` : name, remove: without('sourceId', 'folder', 'topFolder' as any) });
  }
  if (any.topFolder != null) out.push({ label: '› ' + (any.topFolder || '(radice)'), remove: without('topFolder' as any) });
  if (f.performerId) out.push({ label: fc?.performers.find(p => p.id === f.performerId)?.name || 'Performer', remove: without('performerId') });
  if (f.categoryId) out.push({ label: (fc?.categories.find(c => c.id === f.categoryId)?.name || 'Categoria') + (f.categoryKind === 'complementary' ? ' (anche)' : ''), remove: without('categoryId', 'categoryKind') });
  if (f.tagId) out.push({ label: '#' + (fc?.tags.find(t => t.id === f.tagId)?.label || 'tag'), remove: without('tagId') });
  if (f.studio) out.push({ label: f.studio, remove: without('studio') });
  if (any.noStudio) out.push({ label: 'Studio sconosciuto', remove: without('noStudio' as any) });
  if (f.minDuration || f.maxDuration) out.push({ label: rangeLabel(DURATIONS, f.minDuration, f.maxDuration) || 'Durata', remove: without('minDuration', 'maxDuration') });
  if (any.durUnknown) out.push({ label: 'Durata non letta', remove: without('durUnknown' as any) });
  if (f.minHeight || any.maxHeight) out.push({ label: rangeLabel(RESOLUTIONS, f.minHeight, any.maxHeight) || (f.minHeight ? `≥ ${f.minHeight}p` : 'Risoluzione'), remove: without('minHeight', 'maxHeight') });
  if (any.resUnknown) out.push({ label: 'Risoluzione non letta', remove: without('resUnknown' as any) });
  if (any.minSize || any.maxSize) out.push({ label: rangeLabel(SIZES, any.minSize, any.maxSize) || 'Peso', remove: without('minSize' as any, 'maxSize' as any) });
  if (any.exts?.length) out.push({ label: any.exts.map((e: string) => e.replace('.', '')).join(', '), remove: without('exts' as any) });
  if (any.addedDays) out.push({ label: ADDED.find(a => a.days === any.addedDays)?.label || 'Aggiunti di recente', remove: without('addedDays' as any) });
  if (any.addedMonth) out.push({ label: 'Aggiunti ' + any.addedMonth, remove: without('addedMonth' as any) });
  if (any.year) out.push({ label: 'Anno ' + any.year, remove: without('year' as any) });
  if (any.noYear) out.push({ label: 'Anno sconosciuto', remove: without('noYear' as any) });
  if (any.favorite) out.push({ label: 'Preferiti', remove: without('favorite' as any) });
  if (any.unsorted) out.push({ label: 'Da smistare', remove: without('unsorted' as any) });
  if (any.duplicates) out.push({ label: 'Duplicati', remove: without('duplicates' as any) });
  if (any.noCategory) out.push({ label: 'Senza categoria', remove: without('noCategory' as any) });
  if (any.watched) out.push({ label: any.watched === 'yes' ? 'Già visti' : 'Mai visti', remove: without('watched' as any) });
  if (any.identified) out.push({ label: any.identified === 'yes' ? 'Riconosciuti' : 'Non riconosciuti', remove: without('identified' as any) });
  if (any.hasPerformer) out.push({ label: any.hasPerformer === 'yes' ? 'Con performer' : 'Senza performer', remove: without('hasPerformer' as any) });
  return out;
}
