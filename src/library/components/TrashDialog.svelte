<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { FileRow } from '../api';
  import { ui, toast } from '../state.svelte';
  import { rowsFor, trash } from '../actions';

  let { ids }: { ids: number[] } = $props();
  let rows = $state<FileRow[]>([]);
  let busy = $state(false);
  let cancelBtn = $state<HTMLButtonElement | null>(null);
  const total = $derived(rows.reduce((a, r) => a + (r.size || 0), 0));

  onMount(async () => {
    rows = await rowsFor(ids);
    await tick();
    cancelBtn?.focus();
  });

  async function go() {
    busy = true;
    try { await trash(ids); }
    catch (e) { toast('Non riesco a eliminare: ' + (e as Error).message); }
    finally { busy = false; ui.dialog = null; }
  }
</script>

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !busy) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="alertdialog" aria-label="Elimina i video">
    <div class="title">Eliminare {ids.length === 1 ? 'questo video' : `${ids.length} video`}?</div>
    <p class="l-muted">Vanno nel Cestino di Windows ({api.fmtSize(total)}), da cui puoi recuperarli. Sui dischi senza Cestino li metto in una cartella <code>.maniac-cestino</code> della Libreria e puoi annullare subito.</p>
    <div class="list">
      {#each rows.slice(0, 12) as r (r.id)}<div class="it">{r.name}</div>{/each}
      {#if rows.length > 12}<div class="l-muted">…e altri {rows.length - 12}</div>{/if}
    </div>
    <div class="foot">
      <button class="l-btn ghost" data-nav bind:this={cancelBtn} disabled={busy} onclick={() => (ui.dialog = null)}>Annulla</button>
      <button class="l-btn danger" data-nav disabled={busy || !rows.length} onclick={go}>{busy ? 'Elimino…' : 'Elimina'}</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(560px, 92vw); background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  p { margin: 0; font-size: var(--l-fs1); }
  code { font-family: var(--l-mono); }
  .list { max-height: 220px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; font-size: var(--l-fs1); }
  .it { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--l-text-2); }
  .foot { display: flex; justify-content: flex-end; gap: 8px; }
  .danger { background: var(--l-bad) !important; color: #fff; }
</style>
