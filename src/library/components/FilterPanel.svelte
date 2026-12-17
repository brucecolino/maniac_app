<script lang="ts">
  import { onMount } from 'svelte';
  import * as api from '../api';
  import type { Filters } from '../api';
  import { ui, reload, selection } from '../state.svelte';
  import { DURATIONS, RESOLUTIONS, SIZES, ADDED } from '../filters';

  let opts = $state<{ exts: { ext: string; n: number }[]; years: { y: string; n: number }[] }>({ exts: [], years: [] });
  let perfText = $state('');
  let studioText = $state('');

  onMount(async () => {
    try { opts = await api.call('filterOptions'); } catch {}
    const f = ui.filters;
    if (f.performerId) perfText = ui.facets?.performers.find(p => p.id === f.performerId)?.name || '';
    if (f.studio) studioText = f.studio;
  });

  const f = $derived(ui.filters);

  function apply(next: Filters) {
    const clean: any = {};
    for (const [k, v] of Object.entries(next)) if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) clean[k] = v;
    ui.filters = clean;
    selection.clear();
    reload();
  }
  function setRange(minKey: keyof Filters, maxKey: keyof Filters, r: { min?: number; max?: number }) {
    const cur = f as any;
    const same = (cur[minKey] || undefined) === (r.min || undefined) && (cur[maxKey] || undefined) === (r.max || undefined);
    apply({ ...f, [minKey]: same ? undefined : r.min, [maxKey]: same ? undefined : r.max, ...(minKey === 'minHeight' ? { resUnknown: undefined } : {}), ...(minKey === 'minDuration' ? { durUnknown: undefined } : {}) } as Filters);
  }
  const isRange = (minKey: string, maxKey: string, r: { min?: number; max?: number }) => {
    const cur = f as any;
    return (cur[minKey] || undefined) === (r.min || undefined) && (cur[maxKey] || undefined) === (r.max || undefined) && (r.min || r.max);
  };
  function toggleExt(e: string) {
    const cur = f.exts || [];
    apply({ ...f, exts: cur.includes(e) ? cur.filter(x => x !== e) : [...cur, e] });
  }
  function tri(key: 'watched' | 'identified' | 'hasPerformer', v: 'yes' | 'no') {
    apply({ ...f, [key]: f[key] === v ? undefined : v });
  }
  function flag(key: 'favorite' | 'unsorted' | 'duplicates' | 'noCategory') {
    apply({ ...f, [key]: f[key] ? undefined : true });
  }
  function pickPerformer() {
    const p = ui.facets?.performers.find(x => x.name.toLowerCase() === perfText.trim().toLowerCase());
    apply({ ...f, performerId: p ? p.id : undefined });
  }
  function pickStudio() {
    apply({ ...f, studio: studioText.trim() || undefined, noStudio: undefined });
  }
</script>

<div class="panel">
  <div class="grp">
    <div class="l-label">Durata</div>
    <div class="chips">
      {#each DURATIONS as d (d.label)}<button class="l-chip" class:on={isRange('minDuration', 'maxDuration', d)} data-nav onclick={() => setRange('minDuration', 'maxDuration', d)}>{d.label}</button>{/each}
    </div>
  </div>
  <div class="grp">
    <div class="l-label">Risoluzione</div>
    <div class="chips">
      {#each RESOLUTIONS as r (r.label)}<button class="l-chip" class:on={isRange('minHeight', 'maxHeight', r)} data-nav onclick={() => setRange('minHeight', 'maxHeight', r)}>{r.label}</button>{/each}
    </div>
  </div>
  <div class="grp">
    <div class="l-label">Peso</div>
    <div class="chips">
      {#each SIZES as r (r.label)}<button class="l-chip" class:on={isRange('minSize', 'maxSize', r)} data-nav onclick={() => setRange('minSize', 'maxSize', r)}>{r.label}</button>{/each}
    </div>
  </div>
  <div class="grp">
    <div class="l-label">Aggiunti</div>
    <div class="chips">
      {#each ADDED as a (a.days)}<button class="l-chip" class:on={f.addedDays === a.days} data-nav onclick={() => apply({ ...f, addedDays: f.addedDays === a.days ? undefined : a.days })}>{a.label}</button>{/each}
    </div>
  </div>
  {#if opts.exts.length > 1}
    <div class="grp">
      <div class="l-label">Formato</div>
      <div class="chips">
        {#each opts.exts as e (e.ext)}<button class="l-chip" class:on={(f.exts || []).includes(e.ext)} data-nav onclick={() => toggleExt(e.ext)}>{e.ext.replace('.', '')} <span class="n">{e.n}</span></button>{/each}
      </div>
    </div>
  {/if}
  <div class="grp">
    <div class="l-label">Stato</div>
    <div class="chips">
      <button class="l-chip" class:on={!!f.favorite} data-nav onclick={() => flag('favorite')}>Preferiti</button>
      <button class="l-chip" class:on={!!f.unsorted} data-nav onclick={() => flag('unsorted')}>Da smistare</button>
      <button class="l-chip" class:on={!!f.duplicates} data-nav onclick={() => flag('duplicates')}>Duplicati</button>
      <button class="l-chip" class:on={!!f.noCategory} data-nav onclick={() => flag('noCategory')}>Senza categoria</button>
      <span class="sep"></span>
      <button class="l-chip" class:on={f.watched === 'no'} data-nav onclick={() => tri('watched', 'no')}>Mai visti</button>
      <button class="l-chip" class:on={f.watched === 'yes'} data-nav onclick={() => tri('watched', 'yes')}>Già visti</button>
      <span class="sep"></span>
      <button class="l-chip" class:on={f.identified === 'yes'} data-nav onclick={() => tri('identified', 'yes')}>Riconosciuti</button>
      <button class="l-chip" class:on={f.identified === 'no'} data-nav onclick={() => tri('identified', 'no')}>Non riconosciuti</button>
      <span class="sep"></span>
      <button class="l-chip" class:on={f.hasPerformer === 'yes'} data-nav onclick={() => tri('hasPerformer', 'yes')}>Con performer</button>
      <button class="l-chip" class:on={f.hasPerformer === 'no'} data-nav onclick={() => tri('hasPerformer', 'no')}>Senza performer</button>
    </div>
  </div>
  <div class="grp selects">
    <label>
      <span class="l-label">Categoria</span>
      <select value={f.categoryId || ''} onchange={(e) => apply({ ...f, categoryId: +(e.currentTarget as HTMLSelectElement).value || undefined, categoryKind: undefined })} data-nav>
        <option value="">Tutte</option>
        {#each ui.facets?.categories || [] as c (c.id)}{#if c.n || c.also}<option value={c.id}>{c.name}</option>{/if}{/each}
      </select>
    </label>
    <label>
      <span class="l-label">Performer</span>
      <input list="lib-perf-list" bind:value={perfText} onchange={pickPerformer} placeholder="Nome" data-nav />
      <datalist id="lib-perf-list">{#each (ui.facets?.performers || []).slice(0, 3000) as p (p.id)}<option value={p.name}></option>{/each}</datalist>
    </label>
    <label>
      <span class="l-label">Studio</span>
      <input list="lib-studio-list" bind:value={studioText} onchange={pickStudio} placeholder="Nome" data-nav />
      <datalist id="lib-studio-list">{#each ui.facets?.studios || [] as s (s.name)}<option value={s.name}></option>{/each}</datalist>
    </label>
    <label>
      <span class="l-label">Tag</span>
      <select value={f.tagId || ''} onchange={(e) => apply({ ...f, tagId: +(e.currentTarget as HTMLSelectElement).value || undefined })} data-nav>
        <option value="">Tutti</option>
        {#each ui.facets?.tags || [] as t (t.id)}<option value={t.id}>{t.label}</option>{/each}
      </select>
    </label>
    <label>
      <span class="l-label">Anno</span>
      <select value={f.year || ''} onchange={(e) => apply({ ...f, year: (e.currentTarget as HTMLSelectElement).value || undefined, noYear: undefined })} data-nav>
        <option value="">Tutti</option>
        {#each opts.years as y (y.y)}<option value={y.y}>{y.y} ({y.n})</option>{/each}
      </select>
    </label>
    <label>
      <span class="l-label">Cartella</span>
      <select value={f.sourceId || ''} onchange={(e) => apply({ ...f, sourceId: +(e.currentTarget as HTMLSelectElement).value || undefined, topFolder: undefined })} data-nav>
        <option value="">Tutte</option>
        {#each ui.facets?.sources || [] as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
      </select>
    </label>
  </div>
  <div class="foot">
    <button class="l-btn ghost" data-nav onclick={() => { perfText = ''; studioText = ''; apply({}); }}>Azzera i filtri</button>
    <button class="l-btn" data-nav onclick={() => (ui.showFilters = false)}>Chiudi</button>
  </div>
</div>

<style>
  .panel { margin: 0 16px 12px; padding: 14px 16px; background: var(--l-surface); border-radius: var(--l-r2); display: flex; flex-direction: column; gap: 12px; max-height: 52vh; overflow-y: auto; }
  .grp { display: grid; grid-template-columns: 110px 1fr; gap: 10px; align-items: start; }
  .grp .l-label { padding-top: 4px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .chips .l-chip { padding: 4px 10px; }
  .n { color: var(--l-text-3); }
  .sep { width: 1px; height: 18px; background: var(--l-line); margin: 0 4px; }
  .selects { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
  .selects label { display: flex; flex-direction: column; gap: 4px; }
  .selects select, .selects input { width: 100%; }
  .foot { display: flex; justify-content: flex-end; gap: 8px; }
</style>
