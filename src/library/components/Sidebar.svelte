<script lang="ts">
  import * as api from '../api';
  import type { Filters, FolderNode, HiddenFolder } from '../api';
  import { ui, setFilters, refreshFacets, toast } from '../state.svelte';
  import { askRename, askFaces } from '../actions';

  let { onAddFolder, onScan }: { onAddFolder: () => void; onScan: (id?: number) => void } = $props();

  const COLLECTIONS: [string, string][] = [
    ['all', 'Tutti i video'], ['recent', 'Aggiunti di recente'], ['favorites', 'Preferiti'],
    ['unsorted', 'Da smistare'], ['unanalyzed', 'Volti da analizzare'], ['faceCheck', 'Volti da confermare'], ['noPerformer', 'Senza performer'],
    ['noCategory', 'Senza categoria'], ['suggested', 'Con suggerimenti'], ['identified', 'Riconosciuti su StashDB'],
    ['duplicates', 'Duplicati'], ['missing', 'Non più trovati'],
  ];

  let open = $state<Record<string, boolean>>({ sources: true, categories: true, performers: true, tags: false, studios: false });
  let perfLimit = $state(25);
  let menuFor = $state<number | null>(null);
  let folders = $state<FolderNode[]>([]);
  let expanded = $state<Record<string, boolean>>({});
  let showHiddenList = $state(false);

  const hiddenList = $derived<HiddenFolder[]>(ui.facets?.hidden || []);
  const hiddenSources = $derived(new Set(hiddenList.filter(h => !h.folder).map(h => h.sourceId)));
  const SEP = /[\\/]/;
  const parentOf = (folder: string) => { const i = Math.max(folder.lastIndexOf('\\'), folder.lastIndexOf('/')); return i < 0 ? '' : folder.slice(0, i); };
  const leaf = (folder: string) => folder.split(SEP).pop() || folder;
  const keyOf = (sourceId: number, folder: string) => `${sourceId}|${folder}`;
  // Figli visibili di una cartella (le nascoste e il loro contenuto non compaiono).
  const kids = $derived.by(() => {
    const m = new Map<string, FolderNode[]>();
    for (const fd of folders) {
      if (!fd.folder || fd.hidden || !fd.nv) continue;
      const k = keyOf(fd.sourceId, parentOf(fd.folder));
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(fd);
    }
    return m;
  });

  // Si ricarica quando cambiano i conteggi (scansione, spostamenti, cartelle nascoste).
  $effect(() => {
    if (!ui.facets) return;
    api.call('folderList', {}).then((r: FolderNode[]) => { folders = r || []; }).catch(() => {});
  });

  async function setHidden(sourceId: number, folder: string, hidden: boolean) {
    menuFor = null;
    await api.call('setHidden', { sourceId, folder, hidden });
    await refreshFacets();
    const name = (ui.facets?.sources.find(s => s.id === sourceId)?.name || '') + (folder ? ' › ' + folder.split(SEP).join(' › ') : '');
    // Se stavo guardando proprio quella cartella (o una sua sottocartella), torno a tutti i video.
    const cur = f.folder || '';
    if (hidden && f.sourceId === sourceId && (!folder || cur === folder || cur.startsWith(folder + '\\'))) setFilters({});
    else setFilters({ ...f });
    if (hidden) toast(`Nascosta: ${name}`, { label: 'Annulla', run: () => setHidden(sourceId, folder, false) }, 8000);
    else toast(`Di nuovo visibile: ${name}`);
  }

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

{#snippet eye()}
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-2.6 3.4M6.6 6.6C3.9 8.4 2.5 12 2.5 12S6 19 12 19c1.9 0 3.5-.6 4.9-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>
  </svg>
{/snippet}

{#snippet tree(sourceId: number, parent: string, depth: number)}
  {#each kids.get(keyOf(sourceId, parent)) || [] as fd (fd.folder)}
    {@const k = keyOf(sourceId, fd.folder)}
    {@const sub = kids.get(k) || []}
    <div class="row" style:padding-left={`${depth * 14}px`}>
      <button class="tog" class:none={!sub.length} data-nav={sub.length ? '' : undefined} tabindex={sub.length ? 0 : -1} aria-label={expanded[k] ? 'Chiudi' : 'Apri le sottocartelle'} onclick={() => (expanded[k] = !expanded[k])}>{sub.length ? (expanded[k] ? '▾' : '▸') : ''}</button>
      <button class="item" class:active={isActive({ sourceId, folder: fd.folder })} data-nav onclick={() => pick({ sourceId, folder: fd.folder })} title={fd.path}>
        <span class="name">{leaf(fd.folder)}</span><span class="n">{fd.nv.toLocaleString('it-IT')}</span>
      </button>
      <button class="hide" data-nav title="Nascondi questa cartella dalla Libreria" aria-label={`Nascondi ${leaf(fd.folder)}`} onclick={() => setHidden(sourceId, fd.folder, true)}>{@render eye()}</button>
    </div>
    {#if expanded[k]}{@render tree(sourceId, fd.folder, depth + 1)}{/if}
  {/each}
{/snippet}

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
      {#each (ui.facets?.sources || []).filter(s => !hiddenSources.has(s.id)) as s (s.id)}
        {@const k = keyOf(s.id, '')}
        {@const sub = kids.get(k) || []}
        <div class="row">
          <button class="tog" class:none={!sub.length} data-nav={sub.length ? '' : undefined} tabindex={sub.length ? 0 : -1} aria-label={expanded[k] ? 'Chiudi' : 'Apri le sottocartelle'} onclick={() => (expanded[k] = !expanded[k])}>{sub.length ? (expanded[k] ? '▾' : '▸') : ''}</button>
          <button class="item" class:active={isActive({ sourceId: s.id })} data-nav onclick={() => pick({ sourceId: s.id })} title={s.path}>
            <span class="name">{s.name}</span><span class="n">{(s.visible ?? s.files).toLocaleString('it-IT')}</span>
          </button>
          <button class="more" data-nav title="Opzioni cartella" onclick={() => (menuFor = menuFor === s.id ? null : s.id)}>⋯</button>
        </div>
        {#if menuFor === s.id}
          <div class="menu" data-nav-layer>
            <button data-nav onclick={() => { menuFor = null; onScan(s.id); }}>Riscansiona</button>
            <button data-nav onclick={() => { menuFor = null; ui.dialog = { kind: 'roles', sourceId: s.id }; }}>Come leggo le sottocartelle…</button>
            <button data-nav onclick={() => { menuFor = null; api.bridge().reveal(s.path); }}>Apri in Esplora risorse</button>
            <button data-nav onclick={() => { menuFor = null; askFaces([], { sourceId: s.id }); }}>Analizza i performer…</button>
            <button data-nav onclick={() => { menuFor = null; askRename([], 'folder', { sourceId: s.id }); }}>Rinomina i file…</button>
            <button data-nav onclick={() => setHidden(s.id, '', true)}>Nascondi (resta nel catalogo)</button>
            <button data-nav class="bad" onclick={() => removeSource(s.id)}>Togli dalla Libreria</button>
          </div>
        {/if}
        {#if expanded[k]}{@render tree(s.id, '', 1)}{/if}
      {/each}
      {#if hiddenList.length}
        <button class="item add" data-nav onclick={() => (showHiddenList = !showHiddenList)}>
          <span class="name">{showHiddenList ? '▾' : '▸'} Nascoste</span><span class="n">{hiddenList.length}</span>
        </button>
        {#if showHiddenList}
          {#each hiddenList as h (keyOf(h.sourceId, h.folder))}
            <div class="row hid">
              <button class="item" class:active={isActive(h.folder ? { sourceId: h.sourceId, folder: h.folder } : { sourceId: h.sourceId })} data-nav title={h.path}
                onclick={() => pick(h.folder ? { sourceId: h.sourceId, folder: h.folder } : { sourceId: h.sourceId })}>
                <span class="name">{h.source}{h.folder ? ' › ' + h.folder.split(SEP).join(' › ') : ''}</span><span class="n">{h.n.toLocaleString('it-IT')}</span>
              </button>
              <button class="show" data-nav title="Mostra di nuovo" onclick={() => setHidden(h.sourceId, h.folder, false)}>Mostra</button>
            </div>
          {/each}
        {/if}
      {/if}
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
  .tog { width: 16px; height: 26px; flex-shrink: 0; color: var(--l-text-3); font-size: 11px; padding: 0; }
  .tog.none { pointer-events: none; }
  .tog:hover { color: var(--l-text); }
  .hide { width: 26px; height: 26px; flex-shrink: 0; display: grid; place-items: center; color: var(--l-text-3); opacity: 0; }
  .row:hover .hide, .hide:focus-visible, :global(.lib-root.tv) .hide { opacity: 1; }
  .hide:hover { background: var(--l-surface); color: var(--l-text); }
  .hid .item { color: var(--l-text-3); }
  .show { flex-shrink: 0; padding: 3px 8px; font-size: var(--l-fs1); color: var(--l-text-2); border-radius: var(--l-r1); }
  .show:hover { background: var(--l-surface); color: var(--l-text); }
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
