<script lang="ts">
  import * as api from '../api';
  import type { Filters } from '../api';
  import { ui, setFilters, refreshFacets, toast } from '../state.svelte';

  let { onAddFolder, onScan }: { onAddFolder: () => void; onScan: (id?: number) => void } = $props();

  const COLLECTIONS: [string, string][] = [
    ['all', 'Tutti i video'], ['recent', 'Aggiunti di recente'], ['favorites', 'Preferiti'],
    ['unsorted', 'Da smistare'], ['unanalyzed', 'Non analizzati'], ['noPerformer', 'Senza performer'],
    ['noCategory', 'Senza categoria'], ['suggested', 'Con suggerimenti'], ['identified', 'Riconosciuti su StashDB'],
    ['duplicates', 'Duplicati'], ['missing', 'Non più trovati'],
  ];

  let open = $state<Record<string, boolean>>({ sources: true, categories: true, performers: true, tags: false, studios: false });
  let perfLimit = $state(25);
  let menuFor = $state<number | null>(null);

  const f = $derived(ui.filters);
  const c = $derived(ui.facets?.collections || {});
  const performers = $derived((ui.facets?.performers || []).slice(0, perfLimit));

  function isActive(test: Filters) {
    const keys = Object.keys(test) as (keyof Filters)[];
    const cur = Object.keys(f).filter(k => !['minDuration', 'maxDuration', 'minHeight'].includes(k));
    return keys.length === cur.length && keys.every(k => f[k] === test[k]);
  }
  function pick(test: Filters) {
    const keep: Filters = {};
    if (f.minDuration) keep.minDuration = f.minDuration;
    if (f.maxDuration) keep.maxDuration = f.maxDuration;
    if (f.minHeight) keep.minHeight = f.minHeight;
    setFilters({ ...keep, ...test });
    if (ui.view === 'performers' && !test.performerId) ui.view = 'grid';
    if (test.performerId) ui.view = 'grid';
  }

  async function removeSource(id: number) {
    menuFor = null;
    const s = ui.facets?.sources.find(x => x.id === id);
    if (!s || !confirm(`Togliere "${s.name}" dalla Libreria?\n\nI file restano dove sono: tolgo solo il catalogo.`)) return;
    await api.call('sources.remove', { id });
    toast('Cartella tolta dalla Libreria');
    await refreshFacets();
    setFilters({});
  }
</script>

<nav class="side" aria-label="Sezioni della Libreria">
  <div class="group">
    {#each COLLECTIONS as [key, label] (key)}
      {#if key === 'all' || (c[key] || 0) > 0}
        {@const test = key === 'all' ? {} : { collection: key }}
        <button class="item" class:active={isActive(test)} data-nav onclick={() => pick(test)}>
          <span class="name">{label}</span><span class="n">{(key === 'all' ? c.all : c[key])?.toLocaleString('it-IT')}</span>
        </button>
      {/if}
    {/each}
  </div>

  <div class="group">
    <button class="head" data-nav onclick={() => (open.sources = !open.sources)}><span>Cartelle</span><span class="chev">{open.sources ? '−' : '+'}</span></button>
    {#if open.sources}
      {#each ui.facets?.sources || [] as s (s.id)}
        <div class="row">
          <button class="item" class:active={isActive({ sourceId: s.id })} data-nav onclick={() => pick({ sourceId: s.id })} title={s.path}>
            <span class="name">{s.name}</span><span class="n">{s.files.toLocaleString('it-IT')}</span>
          </button>
          <button class="more" data-nav title="Opzioni cartella" onclick={() => (menuFor = menuFor === s.id ? null : s.id)}>⋯</button>
        </div>
        {#if menuFor === s.id}
          <div class="menu" data-nav-layer>
            <button data-nav onclick={() => { menuFor = null; onScan(s.id); }}>Riscansiona</button>
            <button data-nav onclick={() => { menuFor = null; ui.dialog = { kind: 'roles', sourceId: s.id }; }}>Come leggo le sottocartelle…</button>
            <button data-nav onclick={() => { menuFor = null; api.bridge().reveal(s.path); }}>Apri in Esplora risorse</button>
            <button data-nav class="bad" onclick={() => removeSource(s.id)}>Togli dalla Libreria</button>
          </div>
        {/if}
      {/each}
      <button class="item add" data-nav onclick={onAddFolder}>+ Aggiungi cartella</button>
      {#if (ui.facets?.sources.length || 0) > 0}<button class="item add" data-nav onclick={() => onScan()}>Riscansiona tutto</button>{/if}
    {/if}
  </div>

  {#if ui.facets?.categories.length}
    <div class="group">
      <button class="head" data-nav onclick={() => (open.categories = !open.categories)}><span>Categorie</span><span class="chev">{open.categories ? '−' : '+'}</span></button>
      {#if open.categories}
        {#each ui.facets.categories as cat (cat.id)}
          {#if cat.n || cat.also}
            <button class="item" class:active={isActive({ categoryId: cat.id })} data-nav onclick={() => pick({ categoryId: cat.id })} title={cat.also ? `${cat.n} nella cartella · ${cat.also} anche` : ''}>
              <span class="name">{cat.name}</span><span class="n">{cat.n || ''}{#if cat.also}<em> +{cat.also}</em>{/if}</span>
            </button>
          {/if}
        {/each}
      {/if}
    </div>
  {/if}

  {#if ui.facets?.performers.length}
    <div class="group">
      <button class="head" data-nav onclick={() => (open.performers = !open.performers)}><span>Performer</span><span class="chev">{open.performers ? '−' : '+'}</span></button>
      {#if open.performers}
        {#each performers as p (p.id)}
          <button class="item" class:active={isActive({ performerId: p.id })} data-nav onclick={() => pick({ performerId: p.id })}>
            <span class="name">{p.name}</span><span class="n">{p.n}</span>
          </button>
        {/each}
        {#if ui.facets.performers.length > perfLimit}
          <button class="item add" data-nav onclick={() => (ui.view = 'performers')}>Tutti i {ui.facets.performers.length.toLocaleString('it-IT')} performer</button>
        {/if}
      {/if}
    </div>
  {/if}

  {#if ui.facets?.tags.length}
    <div class="group">
      <button class="head" data-nav onclick={() => (open.tags = !open.tags)}><span>Tag</span><span class="chev">{open.tags ? '−' : '+'}</span></button>
      {#if open.tags}
        {#each ui.facets.tags as t (t.id)}
          <button class="item" class:active={isActive({ tagId: t.id })} data-nav onclick={() => pick({ tagId: t.id })}>
            <span class="name">{#if t.color}<i class="dot" style:background={t.color}></i>{/if}{t.label}</span><span class="n">{t.n}</span>
          </button>
        {/each}
      {/if}
    </div>
  {/if}

  {#if ui.facets?.studios.length}
    <div class="group">
      <button class="head" data-nav onclick={() => (open.studios = !open.studios)}><span>Studi</span><span class="chev">{open.studios ? '−' : '+'}</span></button>
      {#if open.studios}
        {#each ui.facets.studios as s (s.name)}
          <button class="item" class:active={isActive({ studio: s.name })} data-nav onclick={() => pick({ studio: s.name })}>
            <span class="name">{s.name}</span><span class="n">{s.n}</span>
          </button>
        {/each}
      {/if}
    </div>
  {/if}
</nav>

<style>
  .side {
    width: 250px;
    flex-shrink: 0;
    overflow-y: auto;
    padding: 4px 8px 24px 10px;
  }
  :global(.lib-root.tv) .side { width: 320px; }
  .group { margin-bottom: 14px; }
  .head {
    width: 100%;
    display: flex;
    justify-content: space-between;
    padding: 6px 8px;
    font-size: var(--l-fs1);
    color: var(--l-text-3);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .chev { font-size: var(--l-fs2); }
  .row { display: flex; align-items: center; }
  .row .item { flex: 1; min-width: 0; }
  .item {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 8px;
    color: var(--l-text-2);
    text-align: left;
  }
  .item:hover { background: var(--l-surface); color: var(--l-text); }
  .item.active { background: var(--l-accent-soft); color: var(--l-text); }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 6px; }
  .n { font-size: var(--l-fs1); color: var(--l-text-3); font-variant-numeric: tabular-nums; }
  .n em { font-style: normal; color: var(--l-accent); }
  .add { color: var(--l-text-3); }
  .more { width: 26px; height: 26px; color: var(--l-text-3); flex-shrink: 0; }
  .more:hover { background: var(--l-surface); color: var(--l-text); }
  .menu {
    display: flex;
    flex-direction: column;
    background: var(--l-raise);
    box-shadow: var(--l-shadow);
    border-radius: var(--l-r1);
    padding: 4px;
    margin: 2px 0 6px 12px;
  }
  .menu button { text-align: left; padding: 6px 10px; }
  .menu button:hover { background: var(--l-hover); }
  .bad { color: var(--l-bad); }
  .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
</style>
