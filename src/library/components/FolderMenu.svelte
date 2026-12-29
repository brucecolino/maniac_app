<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { Filters } from '../api';
  import { ui, refreshFacets, toast } from '../state.svelte';
  import { askAnalyze, askOrganize, askRename } from '../actions';
  import { focusFirst } from '../nav';

  let { onScan, onHide, onRemove }: { onScan: (id: number) => void; onHide: (sourceId: number, folder: string) => void; onRemove: (id: number) => void } = $props();

  let box = $state<HTMLElement | null>(null);
  let pos = $state({ x: 0, y: 0 });
  const m = $derived(ui.folderMenu!);
  const source = $derived(ui.facets?.sources.find(s => s.id === m.sourceId));
  const name = $derived(m.folder ? m.folder.split('\\').pop() || m.folder : source?.name || '');

  onMount(async () => {
    pos = { x: m.x, y: m.y };
    await tick();
    if (!box) return;
    const r = box.getBoundingClientRect();
    pos = { x: Math.max(8, Math.min(m.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(m.y, window.innerHeight - r.height - 8)) };
    focusFirst(box);
  });

  const close = () => { ui.folderMenu = null; };
  function run(fn: (sourceId: number, folder: string, where: Filters) => unknown) {
    const { sourceId, folder } = m;
    close();
    fn(sourceId, folder, folder ? { sourceId, folder } : { sourceId });
  }
  async function toggleAuto() {
    const on = !source?.auto.on, id = m.sourceId, n = source?.name;
    close();
    await api.call('autoSet', { sourceId: id, on });
    await refreshFacets();
    toast(on ? `Analisi continua attiva su ${n}` : `Analisi continua spenta su ${n}`);
  }
</script>

<div class="catch" role="presentation" onclick={close} oncontextmenu={(e) => { e.preventDefault(); close(); }}></div>
<div class="menu" bind:this={box} style:left={`${pos.x}px`} style:top={`${pos.y}px`} data-nav-layer role="menu">
  <div class="hd">{name}</div>
  <button data-nav onclick={() => run((_s, _f, w) => askAnalyze([], w))}>Analizza i video…</button>
  <button data-nav onclick={() => { const t = name; run((_s, _f, w) => askOrganize([], w, t)); }}>Riorganizza nelle cartelle…</button>
  <button data-nav onclick={() => run((s, f) => askRename([], 'folder', { sourceId: s, folder: f || undefined }))}>Rinomina i file…</button>
  <hr />
  {#if !m.folder}
    <button data-nav onclick={toggleAuto}>{source?.auto.on ? '✓ ' : ''}Analisi continua</button>
    <button data-nav onclick={() => run(() => (ui.dialog = { kind: 'auto' }))}>Attività e impostazioni…</button>
    <button data-nav onclick={() => run((s) => onScan(s))}>Riscansiona</button>
    <button data-nav onclick={() => run((s) => (ui.dialog = { kind: 'roles', sourceId: s }))}>Come leggo le sottocartelle…</button>
  {/if}
  <button data-nav onclick={() => { const p = m.path; close(); api.bridge().reveal(p); }}>Apri in Esplora risorse</button>
  <hr />
  <button data-nav onclick={() => run((s, f) => onHide(s, f))}>Nascondi (resta nel catalogo)</button>
  {#if !m.folder}<button data-nav class="bad" onclick={() => run((s) => onRemove(s))}>Togli dalla Libreria</button>{/if}
</div>

<style>
  .catch { position: fixed; inset: 0; z-index: 40; }
  .menu { position: fixed; z-index: 41; min-width: 230px; display: flex; flex-direction: column; background: var(--l-raise); box-shadow: var(--l-shadow); border-radius: var(--l-r2); padding: 6px; }
  .menu > button { text-align: left; padding: 7px 10px; }
  .menu > button:hover { background: var(--l-hover); }
  .hd { font-size: var(--l-fs1); color: var(--l-text-3); padding: 4px 10px 6px; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  hr { border: 0; height: 1px; background: var(--l-line); margin: 5px 4px; }
  .bad { color: var(--l-bad); }
</style>
