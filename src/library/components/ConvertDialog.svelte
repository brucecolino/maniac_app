<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import { ui, selection, refreshFacets, reload, toast, setJob } from '../state.svelte';

  let { ids }: { ids: number[] } = $props();

  interface Info { id: number; name: string; size: number; vcodec?: string; acodec?: string; height?: number; duration?: number; mode: 'skip' | 'remux' | 'audio' | 'video' }
  const SAVED = 'maniac.library.convert';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED) || '{}'); } catch { return {}; } })();

  let items = $state<Info[]>([]);
  let loading = $state(true);
  let quality = $state<'high' | 'normal' | 'small'>(saved.quality || 'normal');
  let maxHeight = $state<number>(saved.maxHeight || 0);
  let keepOriginal = $state<boolean>(!!saved.keepOriginal);
  let gpu = $state<boolean>(saved.gpu !== false);
  let goBtn = $state<HTMLButtonElement | null>(null);

  const opts = $derived({ quality, maxHeight, keepOriginal, gpu });
  const todo = $derived(items.filter(i => i.mode !== 'skip'));
  const counts = $derived({
    remux: items.filter(i => i.mode === 'remux' || i.mode === 'audio').length,
    video: items.filter(i => i.mode === 'video').length,
    skip: items.filter(i => i.mode === 'skip').length,
  });
  const MODE: Record<Info['mode'], string> = {
    skip: 'è già MP4 H.264',
    remux: 'cambio contenitore, senza perdita',
    audio: 'video copiato, audio in AAC',
    video: 'ricodifica in H.264',
  };

  let seq = 0;
  $effect(() => {
    const o = { maxHeight, reencode: false };
    const my = ++seq;
    loading = true;
    api.call('convertInfo', { ids: ids.map(Number), opts: o }).then((r) => {
      if (my === seq) { items = r.items || []; loading = false; }
    }).catch(() => { if (my === seq) loading = false; });
  });

  onMount(async () => { await tick(); goBtn?.focus(); });

  async function run() {
    if (!todo.length) return;
    try { localStorage.setItem(SAVED, JSON.stringify({ quality, maxHeight, keepOriginal, gpu })); } catch {}
    const list = todo.map(i => i.id);
    ui.dialog = null;
    selection.clear();
    setJob('convert', { label: 'Conversione', text: `${list.length} video`, done: 0, total: list.length, finished: false, error: undefined });
    try {
      const r = await api.bridge().convert(list, JSON.parse(JSON.stringify(opts)));
      if (r.error) { setJob('convert', { error: r.error, finished: true }); toast(r.error); return; }
      const parts = [`${r.converted} video convertiti`];
      if (r.skipped) parts.push(`${r.skipped} già a posto`);
      if (r.failed?.length) parts.push(`${r.failed.length} non riusciti (${r.failed[0].name}: ${r.failed[0].error})`);
      if (!keepOriginal && r.converted) parts.push(r.ownTrash ? 'originali nel cestino di Maniac' : 'originali nel Cestino');
      await refreshFacets();
      reload(true);
      if (r.undo) {
        const token = r.undo;
        toast(parts.join(' · '), {
          label: 'Riprendi gli originali',
          run: async () => {
            const u = await api.bridge().untrash(token);
            toast(u.ok ? `Rimessi a posto ${u.restored ?? 0} originali` : 'Non riesco a ripristinare: ' + (u.error || ''));
            await refreshFacets();
            reload(true);
          },
        }, 30000);
      } else {
        toast(parts.join(' · '), undefined, 9000);
      }
    } catch (e) {
      setJob('convert', { error: (e as Error).message, finished: true });
      toast('Conversione non riuscita: ' + (e as Error).message);
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.stopPropagation(); ui.dialog = null; }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Converti in MP4">
    <div class="title">Converti in MP4 {ids.length === 1 ? '' : `· ${ids.length} video`}</div>
    <p class="l-muted">MP4 con video H.264 e audio AAC: si apre ovunque (telefono, TV, browser) e in Maniac parte subito. Se video e audio vanno già bene cambio solo il contenitore, in pochi secondi e senza perdere qualità.</p>

    <div class="row">
      <span class="lbl">Qualità</span>
      <div class="seg">
        <button data-nav class:on={quality === 'high'} onclick={() => (quality = 'high')}>Alta</button>
        <button data-nav class:on={quality === 'normal'} onclick={() => (quality = 'normal')}>Normale</button>
        <button data-nav class:on={quality === 'small'} onclick={() => (quality = 'small')}>File piccolo</button>
      </div>
    </div>
    <div class="row">
      <span class="lbl">Risoluzione</span>
      <div class="seg">
        <button data-nav class:on={maxHeight === 0} onclick={() => (maxHeight = 0)}>Come l'originale</button>
        <button data-nav class:on={maxHeight === 1080} onclick={() => (maxHeight = 1080)}>Al massimo 1080p</button>
        <button data-nav class:on={maxHeight === 720} onclick={() => (maxHeight = 720)}>Al massimo 720p</button>
      </div>
    </div>
    <div class="row">
      <span class="lbl">Originale</span>
      <div class="seg">
        <button data-nav class:on={!keepOriginal} onclick={() => (keepOriginal = false)}>Nel Cestino</button>
        <button data-nav class:on={keepOriginal} onclick={() => (keepOriginal = true)}>Tienilo accanto</button>
      </div>
    </div>
    <div class="row">
      <span class="lbl"></span>
      <label class="chk"><input type="checkbox" data-nav bind:checked={gpu} /> Usa la scheda video quando serve ricodificare (molto più veloce)</label>
    </div>

    <div class="sum">
      {#if loading}<span class="l-muted">Leggo i formati…</span>
      {:else}
        {#if counts.remux}<span><b>{counts.remux}</b> solo cambio di contenitore</span>{/if}
        {#if counts.video}<span><b>{counts.video}</b> da ricodificare</span>{/if}
        {#if counts.skip}<span class="l-muted">{counts.skip} già MP4 H.264 (li salto)</span>{/if}
      {/if}
    </div>
    <div class="list">
      {#each items.slice(0, 200) as it (it.id)}
        <div class="it" class:muted={it.mode === 'skip'}>
          <span class="nm" title={it.name}>{it.name}</span>
          <span class="meta">{(it.vcodec || '?')}{it.acodec ? ' + ' + it.acodec : ''}{it.height ? ' · ' + it.height + 'p' : ''} · {api.fmtSize(it.size)}</span>
          <span class="mode">{MODE[it.mode]}</span>
        </div>
      {/each}
    </div>

    <div class="foot">
      <span class="l-muted small">{keepOriginal ? 'Il nuovo file si chiama come l’originale, con “(convertito)”.' : 'Performer, categorie, tag e preferiti passano al nuovo file.'}</span>
      <span class="spacer"></span>
      <button class="l-btn ghost" data-nav onclick={() => (ui.dialog = null)}>Annulla</button>
      <button class="l-btn primary" data-nav bind:this={goBtn} disabled={loading || !todo.length} onclick={run}>{todo.length ? `Converti ${todo.length} video` : 'Niente da convertire'}</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 30; }
  .dlg { width: min(760px, 94vw); max-height: 90vh; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  p { margin: 0 0 4px; font-size: var(--l-fs1); }
  .row { display: flex; align-items: center; gap: 10px; }
  .lbl { width: 86px; flex: none; color: var(--l-text-2); font-size: var(--l-fs1); }
  .seg { display: flex; flex-wrap: wrap; gap: 4px; }
  .seg button { padding: 6px 10px; border-radius: var(--l-r1); background: var(--l-raise); }
  .seg button.on { background: var(--l-accent); color: #fff; }
  .chk { display: flex; align-items: center; gap: 6px; font-size: var(--l-fs1); cursor: pointer; }
  .sum { display: flex; flex-wrap: wrap; gap: 14px; font-size: var(--l-fs1); padding-top: 4px; }
  .list { max-height: 34vh; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
  .it { display: grid; grid-template-columns: 1fr auto; column-gap: 10px; font-size: var(--l-fs1); }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--l-text-3); font-family: var(--l-mono); }
  .mode { grid-column: 1 / -1; color: var(--l-text-3); }
  .it.muted .nm { color: var(--l-text-3); }
  .small { font-size: var(--l-fs1); }
  .foot { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
  .spacer { flex: 1; }
</style>
