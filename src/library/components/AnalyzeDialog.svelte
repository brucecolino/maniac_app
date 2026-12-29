<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { FacesPlan } from '../api';
  import { ui, currentFilters } from '../state.svelte';
  import { runAnalysis } from '../actions';

  // Senza ids: tutti i video che si vedono (o la cartella indicata).
  let { ids, filters }: { ids: number[]; filters?: api.Filters } = $props();

  const SAVED = 'maniac.library.faces';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; } })();
  // Due analisi in una: la scena (impronte, nomi, cartelle) e i volti.
  let scene = $state(saved.scene !== false);
  let faces = $state(saved.faces !== false);
  let detail = $state<'normal' | 'fine'>(saved.detail === 'fine' ? 'fine' : 'normal');
  let learn = $state(true);
  let photos = $state(true);
  let redo = $state(false);
  let plan = $state<FacesPlan | null>(null);
  let missing = $state<[string, number][]>([]);
  let err = $state('');
  let noFaces = $state('');
  let goBtn = $state<HTMLButtonElement | null>(null);

  const scope = $derived(ids.length ? { ids } : { filters: filters || currentFilters() });
  const todo = $derived(plan ? (redo ? plan.total : plan.total - plan.done) : 0);
  const teach = $derived(plan && faces && learn ? plan.learn.files : 0);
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
      else if (!c.ok) { faces = false; noFaces = c.error || 'il motore dei volti non parte'; }
    } catch (e) { err = (e as Error).message; }
    await tick();
    goBtn?.focus();
  });

  function go() {
    try { localStorage.setItem(SAVED, JSON.stringify({ detail, scene, faces: noFaces ? saved.faces !== false : faces })); } catch {}
    const o = { scope: { ...scope }, scene, faces: faces ? { detail, learn, photos, redo } : null };
    ui.dialog = null;
    runAnalysis(o);
  }
  function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); ui.dialog = null; } }
  const n = (v: number) => v.toLocaleString('it-IT');
</script>

<svelte:window onkeydown={onKey} />

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Analizza i video">
    <div class="title">Analizza{plan ? ` · ${n(plan.total)} video` : ''}</div>

    <div class="block">
      <label class="big"><input type="checkbox" data-nav bind:checked={scene} /> Scena e categoria</label>
      <p class="l-muted">Titolo, studio e cast da StashDB, più la categoria che somiglia di più alle tue cartelle. A StashDB vanno solo l’impronta del file e i nomi letti dal titolo e dalle cartelle.</p>
    </div>

    <div class="block">
      <label class="big"><input type="checkbox" data-nav bind:checked={faces} disabled={!!noFaces} /> Performer dai volti</label>
      <p class="l-muted">{#if noFaces}Non disponibile: {noFaces}{:else}Confronto i volti con i performer che hai in catalogo: le loro foto, le cartelle con il loro nome, i volti che confermi tu. Video e volti restano su questo PC.{/if}</p>
      {#if faces}
        <div class="row">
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
              <label class="chk"><input type="checkbox" data-nav bind:checked={redo} /> {plan.done === 1 ? 'Rileggi anche il video già analizzato' : `Rileggi anche i ${n(plan.done)} video già analizzati`}</label>
            {/if}
          </div>
          {#if mb}<div class="note">La prima volta scarico anche il riconoscimento volti: {mb} MB, una volta sola.</div>{/if}
          <div class="small">
            {#if todo || teach}<b>{n(todo)}</b> video da guardare{#if teach}{` e ${n(teach)} da cui imparare`}{/if} · {time}
            {:else}<span class="l-muted">Volti già letti: li confronto di nuovo con i performer.</span>{/if}
          </div>
        {/if}
      {/if}
    </div>
    {#if !plan && !err}<div class="l-muted small">Conto i video…</div>{/if}
    {#if err}<div class="err">{err}</div>{/if}

    <div class="foot">
      <span class="l-muted small">Non sposta niente. Puoi fermarla quando vuoi: quello che ha trovato resta.</span>
      <span class="spacer"></span>
      <button class="l-btn ghost" data-nav onclick={() => (ui.dialog = null)}>Annulla</button>
      <button class="l-btn primary" data-nav bind:this={goBtn} disabled={!plan || !!err || !plan.total || (!scene && !faces)} onclick={go}>{mb && faces ? 'Scarica e analizza' : 'Analizza'}</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(680px, 94vw); max-height: 90vh; overflow-y: auto; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  p { margin: 0; font-size: var(--l-fs1); }
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .block { display: flex; flex-direction: column; gap: 8px; background: var(--l-raise); border-radius: var(--l-r1); padding: 12px; }
  .big { display: flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; }
  .seg { display: flex; gap: 4px; }
  .seg button { padding: 6px 10px; border-radius: var(--l-r1); background: var(--l-hover); }
  .seg button.on { background: var(--l-accent); color: #fff; }
  .opts { display: flex; flex-direction: column; gap: 6px; }
  .chk { display: flex; align-items: center; gap: 6px; font-size: var(--l-fs1); cursor: pointer; flex-wrap: wrap; }
  .note { font-size: var(--l-fs1); color: var(--l-text-2); }
  .err { color: var(--l-bad); font-size: var(--l-fs1); }
  .small { font-size: var(--l-fs1); }
  .foot { display: flex; align-items: center; gap: 8px; padding-top: 4px; flex-wrap: wrap; }
  .spacer { flex: 1; }
</style>
