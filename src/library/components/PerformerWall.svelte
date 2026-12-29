<script lang="ts">
  import { ui, setFilters } from '../state.svelte';

  const LIMIT = 600;
  const tile = $derived(Math.round(Math.max(76, Math.min(320, ui.zoom * 0.6)) * (ui.tv ? 1.3 : 1)));
  const list = $derived.by(() => {
    const q = ui.q.trim().toLowerCase();
    const all = ui.facets?.performers || [];
    return (q ? all.filter(p => p.name.toLowerCase().includes(q)) : all).slice(0, LIMIT);
  });

  function open(id: number) {
    setFilters({ performerId: id });
    ui.view = 'grid';
  }
</script>

<div class="wall" style:--tile={`${tile}px`}>
  {#each list as p (p.id)}
    <button class="tile" data-nav onclick={() => open(p.id)}>
      <span class="av">{#if p.image_url}<img src={p.image_url} alt="" loading="lazy" referrerpolicy="no-referrer" />{:else}{p.name.slice(0, 1).toUpperCase()}{/if}</span>
      <span class="nm">{p.name}</span>
      <span class="l-muted n">{p.n} video{p.stash_id ? ' · StashDB' : ''}</span>
    </button>
  {/each}
  {#if (ui.facets?.performers.length || 0) > LIMIT && !ui.q}
    <div class="l-muted more">Ne mostro {LIMIT}: cerca un nome per trovare gli altri.</div>
  {/if}
</div>

<style>
  .wall { flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--tile), 1fr)); gap: 3px; padding: 4px 16px 24px; align-content: start; }
  .tile { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 6px; border-radius: var(--l-r2); }
  .tile:hover { background: var(--l-surface); }
  .av { width: calc(var(--tile) * .62); height: calc(var(--tile) * .62); border-radius: 50%; background: var(--l-raise); display: grid; place-items: center; font-size: var(--l-fs4); overflow: hidden; color: var(--l-text-2); }
  .av img { width: 100%; height: 100%; object-fit: cover; }
  .nm { text-align: center; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .n { font-size: var(--l-fs1); }
  .more { grid-column: 1 / -1; text-align: center; padding: 12px; }
</style>
