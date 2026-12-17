<script lang="ts">
  import { onMount } from 'svelte';
  import * as api from '../api';
  import type { FileRow, Filters } from '../api';
  import { ui, selection, currentFilters, setFilters, rememberRows } from '../state.svelte';
  import { openMenu } from '../actions';
  import Card from './Card.svelte';

  let { onPlay }: { onPlay: (row: FileRow, playerId?: number) => void } = $props();

  interface Group { key: string; label: string; hint?: string; n: number; filter: Filters }
  const SHELF = 16;

  let groups = $state<Group[]>([]);
  let rows = $state<Record<string, FileRow[]>>({});
  let loading = $state(true);
  let err = $state('');
  let gen = 0;
  const asked = new Set<string>();
  let io: IntersectionObserver | null = null;

  async function load() {
    const g = ++gen;
    loading = true;
    asked.clear();
    rows = {};
    try {
      const r = await api.call<{ groups: Group[] }>('groups', { filters: currentFilters(), by: ui.groupBy });
      if (g !== gen) return;
      groups = r.groups;
      err = '';
    } catch (e) { err = (e as Error).message; groups = []; }
    loading = false;
  }

  async function fill(key: string) {
    if (asked.has(key)) return;
    asked.add(key);
    const grp = groups.find(x => x.key === key);
    if (!grp) return;
    const g = gen;
    try {
      const r = await api.query({ ...currentFilters(), ...grp.filter }, ui.sort, 0, SHELF);
      if (g !== gen) return;
      rows[key] = r.rows;
      rememberRows(rows[key]);
      const missing = r.rows.filter(x => x.oshash && x.thumb === 0).map(x => x.id);
      if (missing.length) api.call('thumbs', { ids: missing }).catch(() => {});
    } catch {}
  }

  function observe(node: HTMLElement, key: string) {
    node.dataset.key = key;
    io?.observe(node);
    return { destroy: () => io?.unobserve(node) };
  }

  onMount(() => {
    io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) fill((e.target as HTMLElement).dataset.key || '');
    }, { rootMargin: '400px 0px' });
    return () => io?.disconnect();
  });

  // Ricarica quando cambiano raggruppamento, filtri, ricerca, ordinamento o il catalogo.
  let lastSig = '';
  $effect(() => {
    const sig = JSON.stringify([ui.groupBy, ui.filters, ui.q, ui.sort, ui.rev]);
    void ui.tick;
    if (sig !== lastSig) { lastSig = sig; load(); }
  });

  function openGroup(grp: Group) {
    const keep = { ...ui.filters };
    ui.groupBy = 'none';
    setFilters({ ...keep, ...grp.filter });
  }

  function click(e: MouseEvent, row: FileRow) {
    if (ui.selectMode) { selection.has(row.id) ? selection.delete(row.id) : selection.add(row.id); return; }
    ui.detailId = row.id;
  }
</script>

<div class="groups">
  {#if loading && !groups.length}
    <div class="l-muted msg">Raggruppo…</div>
  {:else if err}
    <div class="msg err">{err}</div>
  {:else if !groups.length}
    <div class="l-muted msg">Nessun video con questi filtri.</div>
  {/if}
  {#each groups as g (g.key)}
    <section class="shelf" use:observe={g.key}>
      <header>
        <button class="title" data-nav onclick={() => openGroup(g)}>
          <span class="lbl">{g.label}</span>
          {#if g.hint}<span class="l-muted hint">{g.hint}</span>{/if}
          <span class="n">{g.n.toLocaleString('it-IT')}</span>
        </button>
        {#if g.n > SHELF}<button class="l-btn ghost all" data-nav onclick={() => openGroup(g)}>Vedi tutti</button>{/if}
      </header>
      <div class="row" class:tv={ui.tv}>
        {#if rows[g.key]}
          {#each rows[g.key] as r (r.id)}
            <Card
              row={r}
              width={ui.tv ? 300 : 240}
              onclick={(e) => click(e, r)}
              ondblclick={() => !ui.selectMode && onPlay(r)}
              oncontextmenu={(e) => { e.preventDefault(); openMenu(e, r.id); }}
            />
          {/each}
        {:else}
          {#each Array.from({ length: Math.min(g.n, 6) }) as _, i (i)}<div class="ph" style:width={ui.tv ? '300px' : '240px'}></div>{/each}
        {/if}
      </div>
    </section>
  {/each}
</div>

<style>
  .groups { flex: 1; overflow-y: auto; padding: 0 0 24px; }
  .msg { padding: 40px; text-align: center; }
  .err { color: var(--l-bad); }
  .shelf { margin-bottom: 18px; }
  header { display: flex; align-items: center; gap: 8px; padding: 0 16px 8px; }
  .title { display: flex; align-items: baseline; gap: 10px; padding: 2px 6px; margin-left: -6px; }
  .title:hover .lbl { color: var(--l-accent); }
  .lbl { font-size: var(--l-fs3); font-weight: 600; }
  .hint, .n { font-size: var(--l-fs1); color: var(--l-text-3); }
  .all { margin-left: auto; }
  .row { display: flex; gap: 14px; overflow-x: auto; padding: 2px 16px 8px; scroll-padding: 16px; }
  .row::-webkit-scrollbar { height: 6px; }
  .ph { flex-shrink: 0; aspect-ratio: 16 / 9; background: var(--l-surface); border-radius: var(--l-r2); }
</style>
