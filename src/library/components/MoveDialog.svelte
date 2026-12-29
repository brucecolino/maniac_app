<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { Destination, FileRow } from '../api';
  import { ui, toast, selection, refreshFacets, reload, setJob } from '../state.svelte';
  import { focusFirst } from '../nav';

  let { ids }: { ids: number[] } = $props();

  let files = $state<FileRow[]>([]);
  let dests = $state<Destination[]>([]);
  let filter = $state('');
  let chosen = $state<Destination | { kind: 'custom'; name: string; path: string; rel: string } | null>(null);
  let busy = $state(false);
  let box = $state<HTMLElement | null>(null);

  onMount(async () => {
    try {
      const all: FileRow[] = [];
      for (let i = 0; i < ids.length; i += 500) {
        const r = await api.query({ ids: ids.slice(i, i + 500) } as any, { by: 'name', dir: 'asc' }, 0, 500);
        all.push(...r.rows);
      }
      files = all;
      const d = await api.call<{ destinations: Destination[] }>('destinations');
      dests = d.destinations;
    } catch (e) { toast((e as Error).message); }
    await tick();
    if (box) focusFirst(box, 'input');
  });

  const shown = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? dests.filter(d => d.name.toLowerCase().includes(q) || d.rel.toLowerCase().includes(q)) : dests;
    return list.slice(0, 80);
  });

  const ops = $derived.by(() => {
    if (!chosen) return [];
    const seen = new Set<string>();
    return files.map(f => {
      const to = api.joinPath(chosen!.path, f.name);
      const same = f.path.toLowerCase() === to.toLowerCase();
      const clash = seen.has(to.toLowerCase());
      seen.add(to.toLowerCase());
      return { from: f.path, to, same, clash, name: f.name };
    });
  });
  const todo = $derived(ops.filter(o => !o.same && !o.clash));

  async function custom() {
    const p = await api.bridge().pickFolder();
    if (p) chosen = { kind: 'custom', name: api.basename(p), path: p, rel: p };
  }

  async function run() {
    if (!todo.length || busy) return;
    busy = true;
    setJob('move', { label: 'Spostamento', text: `${todo.length} file`, finished: false, error: undefined });
    try {
      const r = await api.bridge().move(todo.map(o => ({ from: o.from, to: o.to })));
      setJob('move', { text: `${r.moved} spostati${r.failed ? ` · ${r.failed} non riusciti` : ''}`, finished: true, error: r.ok ? undefined : r.error });
      ui.dialog = null;
      selection.clear();
      await refreshFacets();
      reload(true);
      if (r.moved) {
        const snap = r.snapshot || undefined;
        toast(`${r.moved} video spostati in ${chosen?.name}`, {
          label: 'Annulla',
          run: async () => {
            const u = await api.bridge().undoMove(snap);
            toast(u.ok ? `Rimessi a posto ${u.restored ?? 0} video` : 'Non riesco ad annullare: ' + (u.error || ''));
            await refreshFacets();
            reload(true);
          },
        }, 30000);
      } else if (r.failed) {
        toast('Nessun file spostato: forse esistono già nella destinazione.');
      }
    } catch (e) {
      setJob('move', { error: (e as Error).message, finished: true });
    } finally { busy = false; }
  }
</script>

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="dlg" bind:this={box} data-nav-layer role="dialog" aria-label="Sposta i video">
    <div class="title">Sposta {files.length || ids.length} video</div>
    <div class="cols">
      <div class="col">
        <input bind:value={filter} placeholder="Cerca una categoria o un performer" data-nav />
        <div class="dests">
          {#each shown as d (d.kind + d.path)}
            <button class="dest" class:on={chosen?.path === d.path} data-nav onclick={() => (chosen = d)} title={d.path}>
              <span class="k">{d.kind === 'category' ? 'Categoria' : 'Performer'}</span>
              <span class="n">{d.name}</span>
              {#if d.source || d.rel.includes('\\')}<span class="r l-muted">{[d.source, ...d.rel.split('\\').slice(0, -1)].filter(Boolean).join(' › ')}</span>{/if}
            </button>
          {/each}
        </div>
        <button class="l-btn ghost" data-nav onclick={custom}>Un'altra cartella…</button>
      </div>
      <div class="col preview">
        {#if !chosen}
          <div class="l-muted">Scegli dove spostarli. Vedrai qui cosa succede prima di confermare.</div>
        {:else}
          <div class="where">In <b>{chosen.path}</b></div>
          <div class="ops">
            {#each ops.slice(0, 200) as o (o.from)}
              <div class="op" class:skip={o.same || o.clash}>
                <span class="on">{o.name}</span>
                {#if o.same}<span class="why">è già qui</span>{:else if o.clash}<span class="why">stesso nome di un altro</span>{/if}
              </div>
            {/each}
            {#if ops.length > 200}<div class="l-muted">…e altri {ops.length - 200}</div>{/if}
          </div>
        {/if}
      </div>
    </div>
    <div class="foot">
      <span class="l-muted">Puoi annullare subito dopo. I file con lo stesso nome nella destinazione non vengono toccati.</span>
      <button class="l-btn ghost" data-nav onclick={() => (ui.dialog = null)}>Annulla</button>
      <button class="l-btn primary" data-nav disabled={!todo.length || busy} onclick={run}>{busy ? 'Sposto…' : `Sposta ${todo.length}`}</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 20; }
  .dlg { width: min(900px, 92vw); max-height: 84vh; display: flex; flex-direction: column; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; gap: 14px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; min-height: 0; flex: 1; }
  @media (max-width: 640px) { .cols { grid-template-columns: 1fr; overflow-y: auto; } }
  .col { display: flex; flex-direction: column; gap: 8px; min-height: 0; min-width: 0; }
  .where { font-size: var(--l-fs1); color: var(--l-text-2); word-break: break-all; }
  .where b { font-weight: 500; color: var(--l-text); }
  .dests, .ops { overflow-y: auto; flex: 1; min-height: 240px; max-height: 52vh; display: flex; flex-direction: column; gap: 2px; }
  .dest { display: grid; grid-template-columns: 80px 1fr; gap: 0 10px; padding: 6px 8px; text-align: left; }
  .dest:hover { background: var(--l-raise); }
  .dest.on { background: var(--l-accent-soft); }
  .k { font-size: var(--l-fs1); color: var(--l-text-3); grid-row: span 2; align-self: center; }
  .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .r { font-size: var(--l-fs1); }
  .op { display: flex; gap: 8px; font-size: var(--l-fs1); padding: 3px 0; }
  .op .on { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
  .op.skip { color: var(--l-text-3); text-decoration: line-through; }
  .why { color: var(--l-warn); text-decoration: none; white-space: nowrap; }
  .foot { display: flex; align-items: center; gap: 8px; }
  .foot .l-muted { flex: 1; font-size: var(--l-fs1); }
</style>
