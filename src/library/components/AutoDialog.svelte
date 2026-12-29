<script lang="ts">
  import { onMount } from 'svelte';
  import * as api from '../api';
  import type { AutoEntry, Source } from '../api';
  import { ui, refreshFacets, reload, toast } from '../state.svelte';
  import { askOrganize, undoMove } from '../actions';

  let log = $state<AutoEntry[]>([]);
  let waiting = $state(0);
  let missing = $state(0);
  let ready = $state(false);

  async function load() {
    try {
      const r = await api.call<{ log: AutoEntry[]; waiting: number }>('autoLog');
      log = r.log; waiting = r.waiting;
    } catch (e) { toast((e as Error).message); }
    ready = true;
  }
  onMount(() => {
    load();
    api.bridge().facesCheck().then((c) => { missing = Math.round((c.missing || []).reduce((s, m) => s + m[1], 0) / 1e6); }).catch(() => {});
    return api.bridge().onEvent(({ event, data }) => { if (event === 'auto' && data.finished) load(); });
  });

  const review = $derived(log.filter(l => l.proposed && l.path && !l.undone).map(l => l.id));

  async function set(s: Source, patch: Record<string, unknown>) {
    await api.call('autoSet', { sourceId: s.id, ...patch });
    await refreshFacets();
    load();
  }
  async function undo(l: AutoEntry) {
    if (!l.snapshot) return;
    await undoMove(l.snapshot);
    await load();
    reload(true);
  }
  const when = (t: number) => new Date(t).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
</script>

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Analisi continua">
    <div class="title">Analisi continua</div>
    <p class="l-muted">Quando in una cartella arriva un video nuovo, Maniac aspetta che il file sia completo, riconosce scena, performer e categoria, poi lo porta dalla cartella «da smistare» a quella giusta. I video che c’erano già non vengono toccati: per quelli usa «Analizza» e «Riorganizza».</p>

    {#each ui.facets?.sources || [] as s (s.id)}
      <div class="src">
        <label class="chk"><input type="checkbox" data-nav checked={s.auto.on} onchange={() => set(s, { on: !s.auto.on })} /> <b>{s.name}</b></label>
        <select value={s.auto.move} disabled={!s.auto.on} data-nav aria-label="Spostamenti" onchange={(e) => set(s, { move: (e.currentTarget as HTMLSelectElement).value })}>
          <option value="certain">Sposta solo quando è sicuro</option>
          <option value="probable">Sposta anche i probabili</option>
          <option value="no">Riconosci, ma non spostare</option>
        </select>
        <label class="chk"><input type="checkbox" data-nav disabled={!s.auto.on} checked={s.auto.faces} onchange={() => set(s, { faces: !s.auto.faces })} /> Cerca anche i volti</label>
      </div>
    {/each}
    {#if missing}<div class="note">Per i volti mancano i modelli ({missing} MB): si scaricano la prima volta che usi «Analizza». Fino ad allora l’analisi continua usa StashDB, nomi e cartelle.</div>{/if}

    <div class="head"><span class="l-label">Attività</span><span class="spacer"></span>
      {#if waiting}<span class="l-muted small">{waiting} in attesa che il file sia completo</span>{/if}
      {#if review.length}<button class="l-btn" data-nav onclick={() => askOrganize(review)}>Rivedi {review.length} da confermare…</button>{/if}
    </div>
    <div class="list">
      {#each log.slice(0, 120) as l (l.at + '-' + l.id)}
        <div class="it">
          <span class="l-muted small">{when(l.at)}</span>
          <span class="nm" title={l.path || l.name}>{l.scene || api.cleanName(l.name)}{#if l.who.length}<span class="l-muted">{' · ' + l.who.join(', ')}</span>{/if}</span>
          <span class="res small" title={l.reason}>
            {#if l.undone}<span class="l-muted">rimesso dov’era</span>
            {:else if l.to}<span class="ok">→ {l.to.split('\\').join(' › ')}</span>
            {:else if l.proposed}<span class="warn">forse {l.proposed.split('\\').join(' › ')}</span>
            {:else}<span class="l-muted">{l.reason}</span>{/if}
          </span>
          {#if l.snapshot}<button class="l-btn ghost" data-nav onclick={() => undo(l)}>Annulla</button>{:else}<span></span>{/if}
        </div>
      {:else}
        {#if ready}<div class="l-muted small">Ancora niente: qui compaiono i video nuovi, con quello che ho riconosciuto e dove li ho messi.</div>{/if}
      {/each}
    </div>
    <div class="foot"><button class="l-btn primary" data-nav onclick={() => (ui.dialog = null)}>Chiudi</button></div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(860px, 94vw); max-height: 88vh; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  p { margin: 0; font-size: var(--l-fs1); }
  .src { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; background: var(--l-raise); border-radius: var(--l-r1); padding: 8px 10px; }
  .src > :first-child { flex: 1; min-width: 140px; }
  .src select { width: auto; flex: 0 1 auto; }
  .chk { display: flex; align-items: center; gap: 6px; cursor: pointer; }
  .head, .foot { display: flex; align-items: center; gap: 10px; }
  .foot { justify-content: flex-end; }
  .spacer { flex: 1; }
  .small { font-size: var(--l-fs1); }
  .list { overflow-y: auto; min-height: 60px; flex: 1; display: flex; flex-direction: column; }
  .it { display: grid; grid-template-columns: 96px minmax(0, 1.2fr) minmax(0, 1fr) 76px; gap: 10px; align-items: center; min-height: 32px; }
  .nm, .res { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ok { color: var(--l-ok); }
  .warn { color: var(--l-warn); }
  .note { font-size: var(--l-fs1); color: var(--l-text-2); background: var(--l-raise); border-radius: var(--l-r1); padding: 8px 10px; }
  @media (max-width: 640px) { .it { grid-template-columns: minmax(0, 1fr) 76px; } .it > :first-child { display: none; } .it .res { grid-column: 1; grid-row: 2; } }
</style>
