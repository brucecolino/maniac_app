<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import * as api from '../api';
  import type { PlanItem } from '../api';
  import { ui, toast } from '../state.svelte';
  import { moveOps } from '../actions';

  // Senza ids: i video della vista o della cartella indicata.
  let { ids, filters, title = '' }: { ids: number[]; filters?: api.Filters; title?: string } = $props();

  const CONF: Record<string, string> = { certain: 'Sicuro', probable: 'Probabile', uncertain: 'Da verificare' };
  const RANK: Record<string, number> = { certain: 3, probable: 2, uncertain: 1 };
  const LAYOUTS: [string, string][] = [
    ['current', 'Come sono ora: cartella del performer se c’è, altrimenti la categoria'],
    ['category_performer', 'Categoria › Performer'],
    ['performer_category', 'Performer › Categoria'],
  ];
  const SHOW = 40;

  let items = $state<PlanItem[]>([]);
  let picked = $state<Record<number, boolean>>({});
  let open = $state<Record<string, boolean>>({});
  let more = $state<Record<string, boolean>>({});
  let phase = $state('Leggo la libreria…');
  let bar = $state({ done: 0, total: 0 });
  let working = $state(true);
  let moving = $state(false);
  let err = $state('');
  let note = $state('');
  let rules = $state(api.organizeRules());
  let sorted = $state(false);
  let showStay = $state(false);
  let gone = false;

  const movable = $derived(items.filter(i => i.dest && !i.dup));
  const stay = $derived(items.filter(i => !i.dest || i.dup));
  const groups = $derived.by(() => {
    const m = new Map<string, { key: string; rel: string; root: string; fresh: boolean; list: PlanItem[] }>();
    for (const i of movable) {
      const key = i.sourceId + '|' + i.destRel;
      if (!m.has(key)) m.set(key, { key, rel: i.destRel || '', root: i.root, fresh: i.newFolder, list: [] });
      m.get(key)!.list.push(i);
    }
    return [...m.values()].map(g => ({ ...g, list: g.list.sort((a, b) => (RANK[b.conf] || 0) - (RANK[a.conf] || 0) || a.name.localeCompare(b.name)) }))
      .sort((a, b) => b.list.length - a.list.length || a.rel.localeCompare(b.rel));
  });
  const count = $derived(movable.filter(i => picked[i.id]).length);
  const byConf = $derived({ certain: movable.filter(i => i.conf === 'certain').length, probable: movable.filter(i => i.conf === 'probable').length });

  function pick(min: number) {
    const next: Record<number, boolean> = {};
    for (const i of movable) if ((RANK[i.conf] || 0) >= min && (i.unsorted || ids.length)) next[i.id] = true;
    picked = next;
  }

  async function load() {
    working = true; err = ''; note = ''; items = [];
    try {
      // Su una cartella intera si parte dai video da smistare: gli altri un posto ce l'hanno già.
      const scope = ids.length ? { ids: ids.map(Number) } : { filters: { ...(filters || {}), ...(sorted ? {} : { unsorted: true }) } };
      const r = await api.bridge().identify(JSON.parse(JSON.stringify(scope)));
      if (gone) return;
      if (!r.ok) err = r.busy ? 'C’è già un’analisi in corso: riprova quando ha finito.' : r.error || 'Non riesco a preparare le proposte.';
      else if (r.stopped) { ui.dialog = null; return; }
      items = r.items;
      if (r.stash && r.stash.disabled) note = 'StashDB non è disponibile (' + r.stash.disabled + '): uso nomi, cartelle e volti già riconosciuti.';
      pick(3);
      open = Object.fromEntries(groups.slice(0, 6).map(g => [g.key, true]));
    } catch (e) { err = (e as Error).message; } finally { working = false; }
  }

  let off: (() => void) | undefined;
  onMount(() => {
    off = api.bridge().onEvent(({ event, data }) => {
      if (event !== 'identifyJob' || data.finished) return;
      if (data.text) phase = data.text;
      bar = { done: data.done || 0, total: data.total || 0 };
    });
    load();
  });
  onDestroy(() => { gone = true; off?.(); if (working) api.bridge().identifyCancel(); });

  function setRule(patch: Partial<api.OrganizeRules>) {
    rules = { ...rules, ...patch };
    api.saveOrganizeRules(rules);
    load();
  }
  function toggleGroup(list: PlanItem[]) {
    const all = list.every(i => picked[i.id]);
    for (const i of list) picked[i.id] = !all;
  }

  async function go() {
    if (!count || moving) return;
    moving = true;
    const list = movable.filter(i => picked[i.id]);
    try {
      const folders = new Set(list.map(i => i.destRel)).size;
      if (await moveOps(list.map(i => ({ from: i.path, to: i.dest! })), folders === 1 ? list[0].destRel! : `${folders} cartelle`)) ui.dialog = null;
      else toast('Nessun file spostato: forse sono aperti in un player.');
    } finally { moving = false; }
  }
</script>

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget && !moving) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Riorganizza nelle cartelle">
    <div class="title">Riorganizza nelle cartelle{title ? ` · ${title}` : ''}</div>

    {#if working}
      <div class="wait">
        <span>{phase}{bar.total ? ` ${bar.done.toLocaleString('it-IT')} di ${bar.total.toLocaleString('it-IT')}` : ''}</span>
        <span class="pb"><i style:width={`${bar.total ? Math.min(100, (bar.done / bar.total) * 100) : 0}%`}></i></span>
        <span class="l-muted small">Riconosco i video e cerco la cartella giusta. Non sposto niente finché non confermi.</span>
      </div>
    {:else if err}
      <div class="err">{err}</div>
    {:else}
      <div class="tools">
        <span><b>{movable.length.toLocaleString('it-IT')}</b> video {movable.length === 1 ? 'ha' : 'hanno'} una cartella giusta · {byConf.certain} {byConf.certain === 1 ? 'sicuro' : 'sicuri'}, {byConf.probable} {byConf.probable === 1 ? 'probabile' : 'probabili'}</span>
        <span class="spacer"></span>
        <button class="l-btn ghost" data-nav onclick={() => pick(3)}>Solo i sicuri</button>
        <button class="l-btn ghost" data-nav onclick={() => pick(2)}>Anche i probabili</button>
        <button class="l-btn ghost" data-nav onclick={() => (picked = {})}>Nessuno</button>
      </div>
      {#if note}<div class="note">{note}</div>{/if}
      <div class="list">
        {#each groups as g (g.key)}
          {@const on = g.list.filter(i => picked[i.id]).length}
          <div class="grp">
            <div class="gh">
              <input type="checkbox" data-nav checked={on === g.list.length} indeterminate={on > 0 && on < g.list.length} aria-label={`Tutti i video per ${g.rel}`} onchange={() => toggleGroup(g.list)} />
              <button class="gn" data-nav onclick={() => (open[g.key] = !open[g.key])} title={g.root + '\\' + g.rel}>
                <span>{g.rel.split('\\').join(' › ')}</span>{#if g.fresh}<span class="l-chip">cartella nuova</span>{/if}
                <span class="l-muted">{on ? `${on} di ` : ''}{g.list.length}</span><span class="l-muted">{open[g.key] ? '▾' : '▸'}</span>
              </button>
            </div>
            {#if open[g.key]}
              {#each more[g.key] ? g.list : g.list.slice(0, SHOW) as i (i.id)}
                <label class="it">
                  <input type="checkbox" data-nav checked={!!picked[i.id]} onchange={() => (picked[i.id] = !picked[i.id])} />
                  <span class="nm" title={i.path}>{i.scene?.title || api.cleanName(i.name)}</span>
                  <span class="why l-muted" title={i.reason}>{i.reason}</span>
                  <span class="cf {i.conf}">{CONF[i.conf] || ''}</span>
                </label>
              {/each}
              {#if !more[g.key] && g.list.length > SHOW}<button class="l-btn ghost" data-nav onclick={() => (more[g.key] = true)}>Mostra gli altri {g.list.length - SHOW}</button>{/if}
            {/if}
          </div>
        {:else}
          <div class="l-muted">Nessuna proposta per questi video.</div>
        {/each}
        {#if stay.length}
          <button class="gn stay" data-nav onclick={() => (showStay = !showStay)}><span>Restano dove sono</span><span class="l-muted">{stay.length.toLocaleString('it-IT')} {showStay ? '▾' : '▸'}</span></button>
          {#if showStay}
            {#each stay.slice(0, 200) as i (i.id)}
              <div class="it"><span class="nm" title={i.path}>{i.scene?.title || api.cleanName(i.name)}</span><span class="why l-muted" title={i.reason}>{i.reason}</span></div>
            {/each}
            {#if stay.length > 200}<div class="l-muted small">…e altri {(stay.length - 200).toLocaleString('it-IT')}</div>{/if}
          {/if}
        {/if}
      </div>
    {/if}

    <details class="rules">
      <summary data-nav>Regole</summary>
      <div class="row">
        <select value={rules.layout} disabled={working} data-nav aria-label="Come ordinare" onchange={(e) => setRule({ layout: (e.currentTarget as HTMLSelectElement).value })}>
          {#each LAYOUTS as [k, l] (k)}<option value={k}>{l}</option>{/each}
        </select>
        <label class="chk"><input type="checkbox" data-nav disabled={working} checked={rules.createPerformerFolders} onchange={() => setRule({ createPerformerFolders: !rules.createPerformerFolders })} /> Crea la cartella di un performer da</label>
        <input class="num" type="number" min="1" max="99" data-nav disabled={working || !rules.createPerformerFolders} value={rules.minPerformerFiles} aria-label="Video minimi" onchange={(e) => setRule({ minPerformerFiles: Math.max(1, +(e.currentTarget as HTMLInputElement).value || 5) })} /><span class="small">video in su</span>
        {#if !ids.length}<label class="chk"><input type="checkbox" data-nav disabled={working} bind:checked={sorted} onchange={load} /> Guarda anche i video già in una cartella tua</label>{/if}
      </div>
    </details>

    <div class="foot">
      <span class="l-muted small">Si annulla con un clic. I doppioni restano dove sono.</span>
      <span class="spacer"></span>
      <button class="l-btn ghost" data-nav disabled={moving} onclick={() => (ui.dialog = null)}>{working ? 'Ferma' : 'Annulla'}</button>
      <button class="l-btn primary" data-nav disabled={!count || moving || working} onclick={go}>{moving ? 'Sposto…' : count ? `Sposta ${count.toLocaleString('it-IT')} video` : 'Sposta'}</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(960px, 94vw); max-height: 90vh; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  .wait { display: flex; flex-direction: column; gap: 10px; padding: 24px 0; }
  .pb { height: 4px; background: var(--l-raise); border-radius: 4px; overflow: hidden; }
  .pb i { display: block; height: 100%; background: var(--l-accent); transition: width 0.2s; }
  .tools, .foot, .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .spacer { flex: 1; }
  .small { font-size: var(--l-fs1); }
  .list { overflow-y: auto; min-height: 120px; flex: 1; display: flex; flex-direction: column; gap: 6px; }
  .grp { flex-shrink: 0; }
  .gh { display: flex; align-items: center; gap: 8px; background: var(--l-raise); border-radius: var(--l-r1); padding: 0 8px; }
  .gn { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 7px 0; text-align: left; font-weight: 500; }
  .gn > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gn .l-muted { font-weight: 400; font-size: var(--l-fs1); }
  .stay { flex: none; padding: 7px 8px; color: var(--l-text-2); }
  .it { display: grid; grid-template-columns: auto minmax(0, 1.2fr) minmax(0, 1fr) 84px; align-items: center; gap: 8px; padding: 4px 8px; font-size: var(--l-fs1); }
  div.it { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
  label.it:hover { background: var(--l-raise); }
  .nm, .why { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cf { text-align: right; color: var(--l-text-3); }
  .cf.certain { color: var(--l-ok); }
  .cf.uncertain { color: var(--l-warn); }
  .rules summary { cursor: pointer; color: var(--l-text-2); font-size: var(--l-fs1); }
  .rules .row { padding-top: 8px; }
  .rules select { width: auto; max-width: 100%; }
  .chk { display: flex; align-items: center; gap: 6px; font-size: var(--l-fs1); }
  .num { width: 62px; }
  .note { font-size: var(--l-fs1); color: var(--l-text-2); background: var(--l-raise); border-radius: var(--l-r1); padding: 8px 10px; }
  .err { color: var(--l-bad); }
  @media (max-width: 640px) { .it { grid-template-columns: auto minmax(0, 1fr) 84px; } .it .why { display: none; } div.it { grid-template-columns: 1fr; } }
</style>
