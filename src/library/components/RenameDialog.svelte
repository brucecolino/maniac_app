<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { Filters } from '../api';
  import { ui, selection, refreshFacets, reload, toast, setJob, currentFilters } from '../state.svelte';

  type Scope = 'ids' | 'folder' | 'view' | 'all';
  let { ids = [], scope: initial = 'ids', sourceId = null, folder = '' }: { ids?: number[]; scope?: Scope; sourceId?: number | null; folder?: string } = $props();

  interface Item { id: number; oldName: string; newName: string; status: 'ok' | 'same' | 'nodata'; clash?: boolean }
  interface Plan { items: Item[]; counts: { ok: number; same: number; nodata: number; clash: number; total: number }; ops: { from: string; to: string }[]; truncated: boolean }
  interface FolderRow { sourceId: number; source: string; folder: string; path: string; n: number }

  const PRESETS = [
    { label: 'Studio - Data - Titolo [Performer]', tpl: '{studio} - {date} - {title} [{performers}]' },
    { label: 'Performer - Titolo (Anno)', tpl: '{performers} - {title} ({year})' },
    { label: 'Studio - Titolo', tpl: '{studio} - {title}' },
    { label: 'Data - Studio - Titolo', tpl: '{date} - {studio} - {title}' },
    { label: 'Titolo (Studio, Anno)', tpl: '{title} ({studio}, {year})' },
    { label: 'Codice scena - Titolo', tpl: '{code} - {title}' },
  ];
  const TOKENS = [
    { t: '{title}', l: 'Titolo' }, { t: '{studio}', l: 'Studio' }, { t: '{date}', l: 'Data' }, { t: '{year}', l: 'Anno' },
    { t: '{performers}', l: 'Performer' }, { t: '{performer}', l: 'Primo performer' }, { t: '{code}', l: 'Codice scena' },
    { t: '{category}', l: 'Categoria' }, { t: '{res}', l: 'Risoluzione' }, { t: '{name}', l: 'Nome attuale' },
  ];
  const SAVED = 'maniac.library.rename';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; } })();

  // Valori di partenza: la finestra poi va per conto suo.
  const start = () => ({ scope: (ids.length ? initial : initial === 'ids' ? 'view' : initial) as Scope, folderKey: sourceId != null ? `${sourceId}|${folder}` : '' });
  let scope = $state<Scope>(start().scope);
  let template = $state<string>(saved.template || PRESETS[0].tpl);
  let onlyIdentified = $state<boolean>(saved.onlyIdentified !== false);
  let folders = $state<FolderRow[]>([]);
  let folderKey = $state(start().folderKey);
  let plan = $state<Plan | null>(null);
  let loading = $state(false);
  let busy = $state(false);
  let err = $state('');
  let input = $state<HTMLInputElement | null>(null);
  let box = $state<HTMLElement | null>(null);
  const viewFilters = currentFilters();
  const viewTotal = ui.total;

  const chosenFolder = $derived(folders.find(f => `${f.sourceId}|${f.folder}` === folderKey) || null);
  const filters = $derived.by((): Filters | null => {
    if (scope === 'ids') return { ids: ids.map(Number) };
    if (scope === 'view') return JSON.parse(JSON.stringify(viewFilters));
    if (scope === 'all') return {};
    if (!chosenFolder) return null;
    return chosenFolder.folder ? { sourceId: chosenFolder.sourceId, folder: chosenFolder.folder } : { sourceId: chosenFolder.sourceId };
  });

  onMount(async () => {
    try { folders = await api.call('folderList', {}); } catch { folders = []; }
    if (!folderKey && folders.length) folderKey = `${folders[0].sourceId}|${folders[0].folder}`;
    await tick();
    input?.focus();
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  $effect(() => {
    const f = filters, t = template, o = onlyIdentified;
    clearTimeout(timer);
    if (!f || !t.trim()) { plan = null; return; }
    loading = true;
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const r = await api.call('renamePlan', { filters: f, template: t, onlyIdentified: o, limit: 300 });
        if (my === seq) { plan = r; err = ''; }
      } catch (e) {
        if (my === seq) err = (e as Error).message;
      } finally { if (my === seq) loading = false; }
    }, 250);
  });

  function insert(tok: string) {
    const el = input;
    if (!el) { template += tok; return; }
    const a = el.selectionStart ?? template.length, b = el.selectionEnd ?? template.length;
    const sep = a > 0 && !/[\s\-[(,]$/.test(template.slice(0, a)) ? ' - ' : '';
    template = template.slice(0, a) + sep + tok + template.slice(b);
    tick().then(() => { el.focus(); const p = a + sep.length + tok.length; el.setSelectionRange(p, p); });
  }

  async function run() {
    if (!plan || !plan.ops.length || busy) return;
    busy = true;
    try { localStorage.setItem(SAVED, JSON.stringify({ template, onlyIdentified })); } catch {}
    const ops = plan.ops.map(o => ({ from: o.from, to: o.to }));
    setJob('move', { label: 'Rinomina', text: `${ops.length} file`, done: 0, total: ops.length, finished: false, error: undefined });
    try {
      const r = await api.bridge().move(ops);
      setJob('move', { label: 'Rinomina', text: `${r.moved} rinominati${r.failed ? ` · ${r.failed} non riusciti` : ''}`, finished: true, error: r.ok ? undefined : r.error });
      ui.dialog = null;
      selection.clear();
      await refreshFacets();
      reload(true);
      if (r.moved) {
        const snap = r.snapshot || undefined;
        toast(`${r.moved} video rinominati${r.failed ? ` · ${r.failed} non riusciti` : ''}`, {
          label: 'Annulla',
          run: async () => {
            const u = await api.bridge().undoMove(snap);
            toast(u.ok ? `Rimessi i nomi di prima a ${u.restored ?? 0} video` : 'Non riesco ad annullare: ' + (u.error || ''));
            await refreshFacets();
            reload(true);
          },
        }, 60000);
      } else {
        toast('Nessun file rinominato' + (r.error ? ': ' + r.error : ''));
      }
    } catch (e) {
      setJob('move', { error: (e as Error).message, finished: true });
      toast('Non riesco a rinominare: ' + (e as Error).message);
    } finally { busy = false; }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); ui.dialog = null; }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !busy) ui.dialog = null; }}>
  <div class="dlg" bind:this={box} data-nav-layer role="dialog" aria-label="Rinomina i video">
    <div class="title">Rinomina dai dati della Libreria</div>

    <div class="row scope">
      <span class="lbl">Cosa</span>
      <div class="seg">
        {#if ids.length}<button data-nav class:on={scope === 'ids'} onclick={() => (scope = 'ids')}>{ids.length === 1 ? 'Questo video' : `${ids.length} selezionati`}</button>{/if}
        <button data-nav class:on={scope === 'folder'} onclick={() => (scope = 'folder')}>Una cartella</button>
        <button data-nav class:on={scope === 'view'} onclick={() => (scope = 'view')}>Quelli che vedo ({viewTotal.toLocaleString('it-IT')})</button>
        <button data-nav class:on={scope === 'all'} onclick={() => (scope = 'all')}>Tutta la Libreria</button>
      </div>
    </div>
    {#if scope === 'folder'}
      <div class="row">
        <span class="lbl"></span>
        <select data-nav bind:value={folderKey}>
          {#each folders as f (f.sourceId + '|' + f.folder)}
            <option value={`${f.sourceId}|${f.folder}`}>{f.source}{f.folder ? ' › ' + f.folder.replaceAll('\\', ' › ') : ''} ({f.n})</option>
          {/each}
        </select>
      </div>
      <div class="row"><span class="lbl"></span><span class="l-muted small">Comprese le sottocartelle. I file restano dove sono: cambia solo il nome.</span></div>
    {/if}

    <div class="row">
      <span class="lbl">Modello</span>
      <select data-nav onchange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; if (v) template = v; (e.currentTarget as HTMLSelectElement).value = ''; }}>
        <option value="">Modelli pronti…</option>
        {#each PRESETS as p (p.tpl)}<option value={p.tpl}>{p.label}</option>{/each}
      </select>
    </div>
    <div class="row">
      <span class="lbl"></span>
      <input class="tpl" data-nav bind:this={input} bind:value={template} spellcheck="false" />
    </div>
    <div class="row">
      <span class="lbl"></span>
      <div class="toks">
        {#each TOKENS as k (k.t)}<button class="l-chip" data-nav onclick={() => insert(k.t)} title={k.t}>{k.l}</button>{/each}
      </div>
    </div>
    <div class="row">
      <span class="lbl"></span>
      <label class="chk"><input type="checkbox" data-nav bind:checked={onlyIdentified} /> Solo i video riconosciuti (con titolo da StashDB)</label>
    </div>

    <div class="sum">
      {#if err}<span class="bad">{err}</span>
      {:else if !plan}<span class="l-muted">{scope === 'folder' && !chosenFolder ? 'Scegli una cartella' : 'Preparo l’anteprima…'}</span>
      {:else}
        <span><b>{plan.counts.ok.toLocaleString('it-IT')}</b> da rinominare</span>
        {#if plan.counts.same}<span class="l-muted">{plan.counts.same.toLocaleString('it-IT')} hanno già questo nome</span>{/if}
        {#if plan.counts.nodata}<span class="l-muted">{plan.counts.nodata.toLocaleString('it-IT')} senza dati (restano come sono)</span>{/if}
        {#if plan.counts.clash}<span class="l-muted">{plan.counts.clash} con lo stesso nome: aggiungo (2), (3)…</span>{/if}
        {#if loading}<span class="l-muted">aggiorno…</span>{/if}
      {/if}
    </div>

    <div class="list">
      {#each plan?.items || [] as it (it.id)}
        <div class="it" class:muted={it.status !== 'ok'}>
          <div class="old" title={it.oldName}>{it.oldName}</div>
          {#if it.status === 'ok'}<div class="new" title={it.newName}>→ {it.newName}</div>
          {:else}<div class="why">{it.status === 'same' ? 'già con questo nome' : 'nessun dato per il nome'}</div>{/if}
        </div>
      {/each}
      {#if plan?.truncated}<div class="l-muted small">Mostro i primi {plan.items.length}: rinomino tutti i {plan.counts.ok.toLocaleString('it-IT')}.</div>{/if}
    </div>

    <div class="foot">
      <span class="l-muted small">Si può annullare subito dopo.</span>
      <span class="spacer"></span>
      <button class="l-btn ghost" data-nav disabled={busy} onclick={() => (ui.dialog = null)}>Annulla</button>
      <button class="l-btn primary" data-nav disabled={busy || loading || !plan || !plan.ops.length} onclick={run}>
        {busy ? 'Rinomino…' : plan && plan.ops.length ? `Rinomina ${plan.ops.length.toLocaleString('it-IT')} file` : 'Rinomina'}
      </button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(860px, 94vw); max-height: 90vh; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  .title { font-size: var(--l-fs3); font-weight: 600; margin-bottom: 4px; }
  .row { display: flex; align-items: center; gap: 10px; }
  .lbl { width: 70px; flex: none; color: var(--l-text-2); font-size: var(--l-fs1); }
  .row select, .tpl { flex: 1; min-width: 0; }
  .tpl { font-family: var(--l-mono); }
  .seg { display: flex; flex-wrap: wrap; gap: 4px; }
  .seg button { padding: 6px 10px; border-radius: var(--l-r1); background: var(--l-raise); }
  .seg button.on { background: var(--l-accent); color: #fff; }
  .toks { display: flex; flex-wrap: wrap; gap: 4px; }
  .toks :global(.l-chip) { background: var(--l-raise); padding: 4px 10px; border-radius: var(--l-r1); font-size: var(--l-fs1); }
  .toks :global(.l-chip:hover) { background: var(--l-hover); }
  .chk { display: flex; align-items: center; gap: 6px; font-size: var(--l-fs1); cursor: pointer; }
  .sum { display: flex; flex-wrap: wrap; gap: 14px; font-size: var(--l-fs1); padding: 6px 0 2px; }
  .list { flex: 1; min-height: 160px; max-height: 44vh; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px; }
  .it { font-size: var(--l-fs1); line-height: 1.35; }
  .it .old { color: var(--l-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .it .new { color: var(--l-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .it .why { color: var(--l-text-3); font-style: italic; }
  .it.muted .old { color: var(--l-text-2); }
  .small { font-size: var(--l-fs1); }
  .bad { color: var(--l-bad); }
  .foot { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }
</style>
