<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { Person } from '../api';
  import { ui } from '../state.svelte';
  import { nameFaces } from '../actions';

  let { faceIds, imgs, candidates }: { faceIds: number[]; imgs: string[]; candidates: Person[] } = $props();

  let q = $state('');
  let found = $state<Person[]>([]);
  let input = $state<HTMLInputElement | null>(null);
  let seq = 0;

  onMount(async () => { await tick(); input?.focus(); });

  function search() {
    const my = ++seq, s = q.trim();
    if (s.length < 2) { found = []; return; }
    api.call<Person[]>('performerSearch', { q: s }).then(r => { if (my === seq) found = r; }).catch(() => {});
  }
  const exact = $derived(found.some(p => p.name.toLowerCase() === q.trim().toLowerCase()));

  function choose(p: { performerId?: number; name?: string }) {
    // Copiati prima di chiudere: dopo, la finestra non ha più i suoi dati.
    const ids = faceIds.map(Number);
    ui.dialog = null;
    nameFaces(ids, p);
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    const s = q.trim();
    if (!s) return;
    const same = found.find(p => p.name.toLowerCase() === s.toLowerCase());
    choose(same ? { performerId: same.id } : { name: s });
  }
  function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); ui.dialog = null; } }
</script>

<svelte:window onkeydown={onKey} />

{#snippet person(p: Person, hint: string)}
  <button class="p" data-nav onclick={() => choose({ performerId: p.id })}>
    <span class="av">{#if p.image_url}<img src={p.image_url} alt="" />{:else}{p.name.slice(0, 1).toUpperCase()}{/if}</span>
    <span class="nm">{p.name}</span><span class="l-muted small">{hint}</span>
  </button>
{/snippet}

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Chi è?">
    <div class="title">Chi è?</div>
    <div class="imgs">{#each imgs.slice(0, 6) as s (s)}<img src={s} alt="Volto trovato nel video" />{/each}</div>
    <form onsubmit={submit}>
      <input bind:this={input} bind:value={q} oninput={search} placeholder="Nome del performer" data-nav spellcheck="false" />
    </form>
    <div class="list">
      {#if q.trim().length >= 2}
        {#each found as p (p.id)}{@render person(p, `${p.n || 0} video`)}{/each}
        {#if !exact}<button class="p new" data-nav onclick={() => choose({ name: q.trim() })}>Aggiungi “{q.trim()}” come nuovo performer</button>{/if}
      {:else if candidates.length}
        <div class="l-muted small">Gli somigliano</div>
        {#each candidates as p (p.id)}{@render person(p, `somiglianza ${Math.round((p.score || 0) * 100)}%`)}{/each}
      {/if}
    </div>
    <div class="foot"><button class="l-btn ghost" data-nav onclick={() => (ui.dialog = null)}>Annulla</button></div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 32; }
  .dlg { width: min(420px, 94vw); max-height: 88vh; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  .imgs { display: flex; gap: 6px; flex-wrap: wrap; }
  .imgs img { width: 72px; height: 72px; border-radius: var(--l-r1); object-fit: cover; background: var(--l-raise); }
  input { width: 100%; }
  .list { display: flex; flex-direction: column; gap: 2px; overflow-y: auto; min-height: 40px; }
  .p { display: flex; align-items: center; gap: 10px; padding: 5px 6px; text-align: left; }
  .p:hover { background: var(--l-hover); }
  .new { color: var(--l-accent); padding: 9px 6px; }
  .av { width: 34px; height: 34px; border-radius: 50%; overflow: hidden; background: var(--l-raise); display: grid; place-items: center; flex: none; color: var(--l-text-2); }
  .av img { width: 100%; height: 100%; object-fit: cover; }
  .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .small { font-size: var(--l-fs1); }
  .foot { display: flex; justify-content: flex-end; }
</style>
