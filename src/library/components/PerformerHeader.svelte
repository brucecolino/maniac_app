<script lang="ts">
  import * as api from '../api';
  import { ui, setFilters } from '../state.svelte';

  let { id }: { id: number } = $props();
  let p = $state<any>(null);

  $effect(() => {
    const cur = id;
    api.performer(cur).then(r => { if (cur === id) p = r; }).catch(() => (p = null));
  });
</script>

{#if p}
  <div class="ph">
    <div class="avatar">{#if p.image_url}<img src={p.image_url} alt="" referrerpolicy="no-referrer" />{:else}{p.name.slice(0, 1).toUpperCase()}{/if}</div>
    <div class="info">
      <div class="name">{p.name}</div>
      <div class="l-muted">
        {p.count} video{#if p.aliases.length} · anche {p.aliases.slice(0, 4).join(', ')}{/if}{#if p.stash_id} · su StashDB{/if}
      </div>
      {#if p.categories.length}
        <div class="chips">
          {#each p.categories.slice(0, 8) as c (c.name)}<span class="l-chip">{c.name} {c.n}</span>{/each}
        </div>
      {/if}
      {#if p.coStars.length}
        <div class="chips">
          <span class="l-muted small">Spesso con</span>
          {#each p.coStars.slice(0, 8) as c (c.id)}
            <button class="l-chip" data-nav onclick={() => setFilters({ performerId: c.id })}>{c.name} {c.n}</button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .ph { display: flex; gap: 16px; align-items: center; padding: 4px 16px 12px; }
  .avatar { width: 72px; height: 72px; border-radius: 50%; background: var(--l-raise); display: grid; place-items: center; font-size: var(--l-fs4); overflow: hidden; flex-shrink: 0; }
  .avatar img { width: 100%; height: 100%; object-fit: cover; }
  .info { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .name { font-size: var(--l-fs4); font-weight: 600; }
  .chips { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; }
  .small { font-size: var(--l-fs1); margin-right: 4px; }
</style>
