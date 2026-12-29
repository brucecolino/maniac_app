<script lang="ts">
  import * as api from '../api';
  import type { FaceGroup, FacePending, FaceTwin, FileRow, Person } from '../api';
  import { ui, refreshFacets, toast } from '../state.svelte';
  import { askFaces, askWho, ignoreFaces, nameFaces, rejectFaces, runFaces } from '../actions';

  let { onPlay }: { onPlay: (row: FileRow, playerId?: number, at?: number) => void } = $props();

  type Tab = 'confirm' | 'unknown' | 'same';
  const PAGE = 60;
  let tab = $state<Tab>('confirm');
  let counts = $state({ analyzed: 0, confirm: 0, unknown: 0, same: 0 });
  let rows = $state<any[]>([]);
  let loading = $state(true);
  let more = $state(false);
  let first = true;
  let seq = 0;

  // Le righe di una scheda hanno una forma diversa da quelle delle altre: si parte da vuoto.
  function pick(t: Tab) { if (t === tab) return; rows = []; more = false; loading = true; tab = t; }

  async function load(append = false) {
    const my = ++seq;
    loading = true;
    try {
      const r = await api.call('facesReview', { tab, offset: append ? rows.length : 0, limit: PAGE });
      if (my !== seq) return;
      counts = r.counts;
      rows = append ? [...rows, ...r.rows] : r.rows;
      more = r.rows.length === PAGE && tab !== 'same';
      // La prima volta apre la sezione che ha qualcosa da fare.
      if (first) { first = false; if (!counts.confirm && counts.unknown) pick('unknown'); }
    } catch (e) { toast((e as Error).message); } finally { if (my === seq) loading = false; }
  }
  $effect(() => { void tab; void ui.facesRev; load(); });

  const n = (v: number) => v.toLocaleString('it-IT');
  const title = (f: { title: string | null; name: string }) => f.title || api.cleanName(f.name);
  const at = (f: { path: string; name: string; id: number }, t: number) => onPlay(f as unknown as FileRow, 0, Math.max(0, t - 2));

  async function merge(from: Person, into: Person) {
    if (!confirm(`Unire "${from.name}" in "${into.name}"?\n\nI video, i volti e la cartella passano a "${into.name}". I file non si spostano. L'unione non si annulla.`)) return;
    try {
      const r = await api.call('performer.merge', { from: from.id, into: into.id });
      toast(`${from.name} ora è ${r.name} (${r.files} video)`);
      await refreshFacets();
      ui.facesRev++;
    } catch (e) { toast((e as Error).message); }
  }
  async function twoPeople(t: FaceTwin) {
    await api.call('aliasDismiss', { a: t.a.id, b: t.b.id });
    ui.facesRev++;
  }
</script>

{#snippet avatar(p: Person | null)}
  <span class="av">{#if p?.image_url}<img src={p.image_url} alt="" loading="lazy" />{:else}{(p?.name || '?').slice(0, 1).toUpperCase()}{/if}</span>
{/snippet}

<div class="wrap">
  <div class="tabs">
    <button data-nav class:on={tab === 'confirm'} onclick={() => pick('confirm')}>Da confermare <em>{n(counts.confirm)}</em></button>
    <button data-nav class:on={tab === 'unknown'} onclick={() => pick('unknown')}>Senza nome <em>{n(counts.unknown)}</em></button>
    <button data-nav class:on={tab === 'same'} onclick={() => pick('same')}>Forse la stessa persona <em>{n(counts.same)}</em></button>
    <span class="spacer"></span>
    <span class="l-muted small">{n(counts.analyzed)} video analizzati</span>
    {#if counts.analyzed}<button class="l-btn ghost" data-nav title="Confronta di nuovo tutti i volti già trovati con i nomi che hai dato: nessun video viene riletto" onclick={() => runFaces({ mode: 'match' })}>Cerca i nomi negli altri video</button>{/if}
    <button class="l-btn" data-nav onclick={() => askFaces([], {})}>Analizza i performer…</button>
  </div>

  <div class="scroll">
    {#if !counts.analyzed && !loading}
      <div class="empty">
        <div class="big">Chi c’è nei tuoi video?</div>
        <p class="l-muted">L’analisi trova i volti, riconosce i performer che hai in catalogo e segna i momenti in cui compaiono. Quelli che non riconosce li raccoglie qui: dai un nome una volta e vale per tutti i loro video.</p>
      </div>
    {:else if !rows.length && !loading}
      <div class="empty l-muted">{tab === 'confirm' ? 'Niente da confermare.' : tab === 'unknown' ? 'Nessun volto senza nome.' : 'Nessun doppione trovato.'}</div>
    {:else if tab === 'confirm'}
      <div class="grid">
        {#each rows as FacePending[] as r (r.id)}
          <div class="card">
            <div class="pair">
              <button class="face" data-nav title={`Guarda il momento (${api.fmtDuration(r.t)})`} onclick={() => at(r.file, r.t)}><img src={r.img} alt="Volto nel video" loading="lazy" /></button>
              <span class="face ref">{@render avatar(r.performer)}</span>
            </div>
            <div class="q">È <b>{r.performer?.name}</b>?</div>
            <button class="file" data-nav title={r.file.name} onclick={() => (ui.detailId = r.file.id)}>{title(r.file)}</button>
            <div class="btns">
              <button class="l-btn" data-nav onclick={() => r.performer && nameFaces([r.id], { performerId: r.performer.id })}>Sì</button>
              <button class="l-btn" data-nav onclick={() => rejectFaces([r.id])}>No</button>
              <button class="l-btn ghost" data-nav onclick={() => askWho([r.id], [r.img], [])}>Altro nome…</button>
            </div>
          </div>
        {/each}
      </div>
    {:else if tab === 'unknown'}
      <div class="col">
        {#each rows as FaceGroup[] as g (g.grp)}
          <div class="group">
            <div class="strip">
              {#each g.faces as f (f.id)}
                <button class="face" data-nav title={`${title(f.file)} · ${api.fmtDuration(f.t)}`} onclick={() => at(f.file, f.t)}><img src={f.img} alt="Volto nel video" loading="lazy" /></button>
              {/each}
            </div>
            <div class="info">
              <span class="l-muted">{g.files === 1 ? '1 video' : `${n(g.files)} video`}</span>
              {#each g.candidates as p (p.id)}
                <button class="l-chip" data-nav title={`Somiglianza ${Math.round((p.score || 0) * 100)}%: tocca per confermare`} onclick={() => nameFaces(g.faceIds, { performerId: p.id })}>È {p.name}?</button>
              {/each}
              <span class="spacer"></span>
              <button class="l-btn" data-nav onclick={() => askWho(g.faceIds, g.faces.map(f => f.img), g.candidates)}>Dai un nome…</button>
              <button class="l-btn ghost" data-nav title="Non mi interessa: non lo propongo più" onclick={() => ignoreFaces(g.faceIds)}>Ignora</button>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="col">
        {#each rows as FaceTwin[] as t (t.a.id + '-' + t.b.id)}
          <div class="twin">
            {#each [t.a, t.b] as p (p.id)}
              <div class="who">{@render avatar(p)}<div><div>{p.name}</div><div class="l-muted small">{n(p.n || 0)} video{p.folder ? ' · ha una cartella' : ''}{p.stash_id ? ' · su StashDB' : ''}</div></div></div>
            {/each}
            <span class="spacer"></span>
            <button class="l-btn" data-nav onclick={() => merge(t.b, t.a)}>Unisci in {t.a.name}</button>
            <button class="l-btn" data-nav onclick={() => merge(t.a, t.b)}>Unisci in {t.b.name}</button>
            <button class="l-btn ghost" data-nav onclick={() => twoPeople(t)}>Sono due persone</button>
          </div>
        {/each}
      </div>
    {/if}
    {#if more}<div class="more"><button class="l-btn" data-nav disabled={loading} onclick={() => load(true)}>Mostra altri</button></div>{/if}
  </div>
</div>

<style>
  .wrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .tabs { display: flex; align-items: center; gap: 4px; padding: 4px 16px 10px; flex-wrap: wrap; }
  .tabs > button:not(.l-btn) { padding: 6px 10px; color: var(--l-text-2); }
  .tabs > button:not(.l-btn):hover { background: var(--l-surface); }
  .tabs > button.on { background: var(--l-accent-soft); color: var(--l-text); }
  .tabs em { font-style: normal; font-family: var(--l-mono); font-size: var(--l-fs1); color: var(--l-text-3); margin-left: 4px; }
  .spacer { flex: 1; }
  .small { font-size: var(--l-fs1); }
  .scroll { flex: 1; overflow-y: auto; padding: 0 16px 24px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
  .card { background: var(--l-surface); border-radius: var(--l-r2); padding: 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .pair { display: flex; gap: 8px; }
  .face { width: 92px; height: 92px; border-radius: var(--l-r1); overflow: hidden; background: var(--l-raise); padding: 0; flex: none; }
  .face img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .face.ref .av { width: 100%; height: 100%; border-radius: 0; font-size: var(--l-fs4); }
  .av { width: 48px; height: 48px; border-radius: 50%; overflow: hidden; background: var(--l-raise); display: grid; place-items: center; color: var(--l-text-2); flex: none; }
  .av img { width: 100%; height: 100%; object-fit: cover; }
  .q { overflow: hidden; text-overflow: ellipsis; }
  .file { font-size: var(--l-fs1); color: var(--l-text-3); text-align: left; padding: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file:hover { color: var(--l-text); }
  .btns { display: flex; gap: 6px; flex-wrap: wrap; }
  .col { display: flex; flex-direction: column; gap: 10px; }
  .group { background: var(--l-surface); border-radius: var(--l-r2); padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .strip { display: flex; gap: 6px; flex-wrap: wrap; }
  .info { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .twin { background: var(--l-surface); border-radius: var(--l-r2); padding: 12px; display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
  .who { display: flex; align-items: center; gap: 10px; }
  .empty { max-width: 520px; margin: 12vh auto 0; text-align: center; }
  .big { font-size: var(--l-fs4); font-weight: 600; margin-bottom: 8px; }
  .more { text-align: center; padding: 16px; }
</style>
