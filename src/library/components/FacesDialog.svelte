<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { FacesPlan } from '../api';
  import { ui, currentFilters } from '../state.svelte';
  import { runFaces } from '../actions';

  // Senza ids: tutti i video che si vedono (o la cartella indicata).
  let { ids, filters }: { ids: number[]; filters?: api.Filters } = $props();

  const SAVED = 'maniac.library.faces';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; } })();
  let detail = $state<'normal' | 'fine'>(saved.detail === 'fine' ? 'fine' : 'normal');
  let learn = $state(true);
  let photos = $state(true);
  let redo = $state(false);
  let plan = $state<FacesPlan | null>(null);
  let missing = $state<[string, number][]>([]);
  let err = $state('');
  let goBtn = $state<HTMLButtonElement | null>(null);

  const scope = $derived(ids.length ? { ids } : { filters: filters || currentFilters() });
  const todo = $derived(plan ? (redo ? plan.total : plan.total - plan.done) : 0);
  const teach = $derived(plan && learn ? plan.learn.files : 0);
  const mb = $derived(Math.round(missing.reduce((s, m) => s + m[1], 0) / 1e6));
  // Tempi misurati con la scheda video: un secondo a video, cinque con l'analisi dettagliata.
  const secs = $derived(todo * (detail === 'fine' ? 5 : 1) + teach + (plan && photos ? plan.photos.todo * 0.04 : 0));
  const time = $derived(secs < 90 ? 'circa un minuto' : secs < 5400 ? `circa ${Math.round(secs / 60)} minuti` : `circa ${(secs / 3600).toFixed(1).replace('.', ',')} ore`);

  onMount(async () => {
    try {
      const [p, c] = await Promise.all([api.call<FacesPlan>('facesPlan', { ...scope, model: api.FACE_MODEL }), api.bridge().facesCheck()]);
      plan = p;
      missing = c.missing || [];
      if (c.running) err = 'C’è già un’analisi in corso.';
      else if (!c.ok) err = c.error || 'Il motore di analisi non parte.';
    } catch (e) { err = (e as Error).message; }
    await tick();
    goBtn?.focus();
  });

  function go() {
    try { localStorage.setItem(SAVED, JSON.stringify({ detail })); } catch {}
    const o = { ...scope, detail, learn, photos, redo };
    ui.dialog = null;
    runFaces(o);
  }
  function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); ui.dialog = null; } }
  const n = (v: number) => v.toLocaleString('it-IT');
</script>

<svelte:window onkeydown={onKey} />

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Analizza i performer">
    <div class="title">Analizza i performer{plan ? ` · ${n(plan.total)} video` : ''}</div>
    <p class="l-muted">Cerco i volti nei video e li confronto con i performer che hai già in catalogo: le loro foto, le cartelle con il loro nome, i volti che confermi tu. Video, volti e confronti restano su questo PC.</p>

    <div class="row">
      <span class="lbl">Analisi</span>
      <div class="seg">
        <button data-nav class:on={detail === 'normal'} onclick={() => (detail = 'normal')}>Veloce</button>
        <button data-nav class:on={detail === 'fine'} onclick={() => (detail = 'fine')}>Dettagliata</button>
      </div>
      <span class="l-muted small">{detail === 'fine' ? 'un fotogramma ogni 15 secondi: momenti più precisi, cinque volte più lenta' : 'una quarantina di fotogrammi a video: basta per sapere chi c’è'}</span>
    </div>

    {#if plan}
      <div class="opts">
        {#if plan.learn.files}
          <label class="chk"><input type="checkbox" data-nav bind:checked={learn} /> Impara prima dalle cartelle dei performer <span class="l-muted">({n(plan.learn.files)} video di {n(plan.learn.people)} persone, solo la prima volta)</span></label>
        {/if}
        {#if plan.photos.todo}
          <label class="chk"><input type="checkbox" data-nav bind:checked={photos} /> Scarica da StashDB una foto dei performer in catalogo <span class="l-muted">({n(plan.photos.todo)}, circa {Math.max(1, Math.round(plan.photos.todo * 0.04))} MB)</span></label>
        {/if}
        {#if plan.done}
          <label class="chk"><input type="checkbox" data-nav bind:checked={redo} /> Rileggi anche i {n(plan.done)} video già analizzati</label>
        {/if}
      </div>
      {#if mb}<div class="note">La prima volta scarico anche il riconoscimento volti: {mb} MB, una volta sola.</div>{/if}
      <div class="sum">
        {#if todo || teach}<b>{n(todo)}</b> video da analizzare{#if teach} e {n(teach)} da cui imparare{/if} · {time}
        {:else}<span class="l-muted">Già tutti analizzati. Li confronto di nuovo con i performer, senza rileggerli.</span>{/if}
      </div>
    {:else if !err}<div class="sum l-muted">Conto i video…</div>{/if}
    {#if err}<div class="err">{err}</div>{/if}

    <div class="foot">
      <span class="l-muted small">Puoi fermarla quando vuoi: quello che ha già trovato resta.</span>
      <span class="spacer"></span>
      <button class="l-btn ghost" data-nav onclick={() => (ui.dialog = null)}>Annulla</button>
      <button class="l-btn primary" data-nav bind:this={goBtn} disabled={!plan || !!err || !plan.total} onclick={go}>{mb ? 'Scarica e analizza' : 'Analizza'}</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(680px, 94vw); max-height: 90vh; overflow-y: auto; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  p { margin: 0; font-size: var(--l-fs1); }
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .lbl { color: var(--l-text-2); font-size: var(--l-fs1); }
  .seg { display: flex; gap: 4px; }
  .seg button { padding: 6px 10px; border-radius: var(--l-r1); background: var(--l-raise); }
  .seg button.on { background: var(--l-accent); color: #fff; }
  .opts { display: flex; flex-direction: column; gap: 6px; }
  .chk { display: flex; align-items: center; gap: 6px; font-size: var(--l-fs1); cursor: pointer; flex-wrap: wrap; }
  .note { font-size: var(--l-fs1); color: var(--l-text-2); background: var(--l-raise); border-radius: var(--l-r1); padding: 8px 10px; }
  .sum { font-size: var(--l-fs2); }
  .err { color: var(--l-bad); font-size: var(--l-fs1); }
  .small { font-size: var(--l-fs1); }
  .foot { display: flex; align-items: center; gap: 8px; padding-top: 4px; flex-wrap: wrap; }
  .spacer { flex: 1; }
</style>
