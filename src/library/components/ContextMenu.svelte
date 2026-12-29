<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ui, selection, findRow } from '../state.svelte';
  import { sendToPlayer, queueToPlayer, reveal, askMove, askTrash, askRename, askConvert, askAnalyze, askOrganize, setFavorite } from '../actions';
  import { focusFirst } from '../nav';

  let { onPlayed }: { onPlayed: () => void } = $props();

  let box = $state<HTMLElement | null>(null);
  let pos = $state({ x: 0, y: 0 });
  const m = $derived(ui.menu!);
  const many = $derived(m.ids.length > 1);
  const row = $derived(findRow(m.id));
  const fav = $derived(!!row?.favorite);

  onMount(async () => {
    pos = { x: m.x, y: m.y };
    await tick();
    if (!box) return;
    const r = box.getBoundingClientRect();
    pos = {
      x: Math.max(8, Math.min(m.x, window.innerWidth - r.width - 8)),
      y: Math.max(8, Math.min(m.y, window.innerHeight - r.height - 8)),
    };
    focusFirst(box);
  });

  function close() { ui.menu = null; }
  // Legge i video scelti prima di chiudere il menu: dopo, ui.menu non c'è più.
  function run(fn: (ids: number[], id: number) => unknown) {
    const ids = [...m.ids], id = m.id;
    close();
    fn(ids, id);
  }
</script>

<div class="catch" role="presentation" onclick={close} oncontextmenu={(e) => { e.preventDefault(); close(); }}></div>
<div class="menu" bind:this={box} style:left={`${pos.x}px`} style:top={`${pos.y}px`} data-nav-layer role="menu">
  {#if many}<div class="hd">{m.ids.length} video selezionati</div>{/if}
  <div class="players">
    <span class="lbl">{many ? 'Riproduci nel player' : 'Riproduci nel player'}</span>
    {#each [0, 1, 2, 3] as p (p)}
      <button data-nav class="pl" onclick={() => run((ids) => sendToPlayer(ids, p, onPlayed))} title={`Player ${p + 1}`}>{p + 1}</button>
    {/each}
  </div>
  <div class="players">
    <span class="lbl">Metti in coda nel player</span>
    {#each [0, 1, 2, 3] as p (p)}
      <button data-nav class="pl" onclick={() => run((ids) => queueToPlayer(ids, p))} title={`Coda del player ${p + 1}`}>{p + 1}</button>
    {/each}
  </div>
  <hr />
  {#if !many}
    <button data-nav onclick={() => run((_, id) => (ui.detailId = id))}>Scheda del video</button>
    <button data-nav onclick={() => run((_, id) => reveal(id))}>Apri la cartella del file</button>
  {/if}
  <button data-nav onclick={() => run((ids) => askAnalyze(ids))}>{many ? `Analizza ${m.ids.length} video…` : 'Analizza…'}</button>
  <button data-nav onclick={() => run((ids) => askOrganize(ids))}>{many ? `Riorganizza ${m.ids.length} video nelle cartelle…` : 'Metti nella cartella giusta…'}</button>
  <button data-nav onclick={() => run((ids) => askMove(ids))}>{many ? `Sposta ${m.ids.length} video…` : 'Sposta…'}</button>
  <button data-nav onclick={() => run((ids) => askRename(ids))}>{many ? `Rinomina ${m.ids.length} video…` : 'Rinomina dai dati…'}</button>
  <button data-nav onclick={() => run((ids) => askConvert(ids))}>{many ? `Converti ${m.ids.length} video in MP4…` : 'Converti in MP4…'}</button>
  <button data-nav onclick={() => run((ids) => setFavorite(ids, !fav || ids.length > 1))}>{many ? 'Aggiungi ai preferiti' : fav ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}</button>
  {#if !ui.selectMode}
    <button data-nav onclick={() => run((_, id) => { ui.selectMode = true; selection.add(id); })}>Seleziona più video</button>
  {:else if !many}
    <button data-nav onclick={() => run((_, id) => (selection.has(id) ? selection.delete(id) : selection.add(id)))}>{selection.has(m.id) ? 'Togli dalla selezione' : 'Aggiungi alla selezione'}</button>
  {/if}
  <hr />
  <button data-nav class="bad" onclick={() => run((ids) => askTrash(ids))}>{many ? `Elimina ${m.ids.length} video…` : 'Elimina…'}</button>
</div>

<style>
  .catch { position: absolute; inset: 0; z-index: 40; }
  .menu {
    position: fixed;
    z-index: 41;
    min-width: 240px;
    display: flex;
    flex-direction: column;
    background: var(--l-raise);
    box-shadow: var(--l-shadow);
    border-radius: var(--l-r2);
    padding: 6px;
  }
  .menu > button { text-align: left; padding: 7px 10px; }
  .menu > button:hover { background: var(--l-hover); }
  .hd { font-size: var(--l-fs1); color: var(--l-text-3); padding: 4px 10px 6px; }
  .players { display: flex; align-items: center; gap: 4px; padding: 4px 6px 4px 10px; }
  .lbl { flex: 1; color: var(--l-text-2); white-space: nowrap; margin-right: 6px; }
  .pl { width: 30px; height: 28px; background: var(--l-surface) !important; font-family: var(--l-mono); }
  .pl:hover { background: var(--l-accent) !important; color: #fff; }
  hr { border: 0; height: 1px; background: var(--l-line); margin: 5px 4px; }
  .bad { color: var(--l-bad); }
</style>
