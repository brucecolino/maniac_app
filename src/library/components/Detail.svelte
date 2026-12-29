<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import * as api from '../api';
  import type { FileDetail, FileRow } from '../api';
  import { ui, toast, refreshFacets, patchRow, setFilters, reloadSoon } from '../state.svelte';
  import { focusFirst } from '../nav';
  import { askTrash, askRename, askConvert, askAnalyze, askOrganize, askWho, nameFaces, rejectFaces, ignoreFaces } from '../actions';
  import Scrub from './Scrub.svelte';

  let { id, onPlay }: { id: number; onPlay: (row: FileRow, playerId?: number, at?: number) => void } = $props();

  let d = $state<FileDetail | null>(null);
  let err = $state('');
  let newTag = $state('');
  let panel = $state<HTMLElement | null>(null);

  async function load() {
    try { d = await api.fileDetail(id); err = ''; } catch (e) { err = (e as Error).message; d = null; }
  }

  // Riletta quando arrivano i volti o cambia un nome.
  $effect(() => { if (ui.facesRev) untrack(() => { load(); }); });
  $effect(() => { void id; load().then(() => tick()).then(() => { if (ui.tv && panel) focusFirst(panel); }); });

  onMount(() => {
    const h = (e: Event) => { if (d) onPlay(d, (e as CustomEvent).detail?.playerId || 0); };
    document.addEventListener('lib-play-detail', h);
    return () => document.removeEventListener('lib-play-detail', h);
  });

  async function fav() {
    if (!d) return;
    const v = !d.favorite;
    await api.call('favorite', { ids: [d.id], value: v });
    d.favorite = v ? 1 : 0;
    patchRow(d.id, { favorite: d.favorite });
    refreshFacets();
  }

  async function addTag() {
    const label = newTag.trim();
    if (!d || !label) return;
    await api.call('tags.add', { ids: [d.id], label });
    newTag = '';
    await load();
    refreshFacets();
  }
  async function removeTag(tagId: number) {
    if (!d) return;
    await api.call('tags.remove', { ids: [d.id], tagId });
    await load();
    refreshFacets();
  }

  async function verdict(kind: 'category' | 'performer', value: string | number, ok: boolean) {
    if (!d) return;
    await api.call('feedback', { fileId: d.id, kind, value, verdict: ok });
    toast(ok ? 'Confermato: lo uso per imparare' : 'Tolto: lo uso per imparare');
    await load();
    refreshFacets();
    reloadSoon();
  }

  const CONF: Record<string, string> = { certain: 'certo', probable: 'probabile', possible: 'possibile' };
  const SOURCE: Record<string, string> = {
    folder: 'dalla cartella', user: 'confermato da te', oshash: 'impronta del file su StashDB', phash: 'impronta visiva su StashDB',
    face: 'volto riconosciuto', title: 'titolo e durata su StashDB', name: 'nome nel file', model: 'modello', player: 'dal player',
  };

  const timeline = $derived.by(() => {
    if (!d || !d.duration) return [];
    const dur = d.duration;
    return d.appearances.map(a => ({ ...a, left: (a.t_start / dur) * 100, width: Math.max(0.6, ((a.t_end - a.t_start) / dur) * 100) }));
  });
  const perfNames = $derived([...new Set(timeline.map(a => a.name))]);
  const shownFaces = $derived((d?.faces || []).filter(f => f.source !== 'ignored'));
  const sure = (f: api.Face) => f.source === 'user' || f.conf === 'certain';
  let openFace = $state<number | null>(null);
  // Una persona ripresa in modi diversi dà più volti: se ne mostra uno, gli altri si aprono con un clic.
  let spread = $state<number | null>(null);
  const tiles = $derived.by(() => {
    const out: (api.Face & { more: number })[] = [];
    for (const f of shownFaces) {
      const same = f.performer && sure(f) && f.performer.id !== spread ? out.find(o => sure(o) && o.performer?.id === f.performer?.id) : null;
      if (same) same.more++; else out.push({ ...f, more: 0 });
    }
    return out;
  });
  function pickFace(f: api.Face & { more: number }) {
    if (f.more && f.performer) { spread = f.performer.id; openFace = f.id; } else openFace = openFace === f.id ? null : f.id;
  }
  $effect(() => { void id; openFace = null; spread = null; });
</script>

<aside class="detail" bind:this={panel} data-nav-layer={ui.tv ? "" : undefined} aria-label="Scheda del video">
  <div class="head">
    <button class="l-btn ghost icon" data-nav onclick={() => (ui.detailId = null)} title="Chiudi (Esc)">✕</button>
  </div>
  {#if err}
    <div class="pad err">{err}</div>
  {:else if d}
    <div class="hero">
      <Scrub row={d} big />
    </div>
    <div class="pad">
      <h2>{d.title || api.cleanName(d.name)}</h2>
      {#if d.title}<div class="file l-muted">{d.name}</div>{/if}

      <div class="actions">
        <button class="l-btn primary" data-nav onclick={() => d && onPlay(d, 0)}>Riproduci</button>
        {#each [1, 2, 3] as p (p)}
          <button class="l-btn" data-nav onclick={() => d && onPlay(d, p)} title={`Riproduci nel player ${p + 1}`}>P{p + 1}</button>
        {/each}
        <button class="l-btn" data-nav onclick={() => d && api.play(d, 0, false)} title="Aggiungi alla playlist del player 1">In coda</button>
        <button class="l-btn" data-nav class:on={!!d.favorite} onclick={fav}>{d.favorite ? '★' : '☆'}</button>
        <button class="l-btn" data-nav onclick={() => d && (ui.dialog = { kind: 'move', ids: [d.id] })}>Sposta…</button>
        <button class="l-btn ghost" data-nav onclick={() => d && api.bridge().reveal(d.path)}>Apri cartella</button>
        <button class="l-btn ghost" data-nav onclick={() => d && askAnalyze([d.id])}>Analizza…</button>
        <button class="l-btn ghost" data-nav onclick={() => d && askOrganize([d.id])}>Cartella giusta…</button>
        <button class="l-btn ghost" data-nav onclick={() => d && askRename([d.id])}>Rinomina…</button>
        <button class="l-btn ghost" data-nav onclick={() => d && askConvert([d.id])}>Converti in MP4…</button>
        <button class="l-btn ghost bad" data-nav onclick={() => d && askTrash([d.id])}>Elimina…</button>
      </div>

      <dl class="meta">
        {#if d.duration}<dt>Durata</dt><dd>{api.fmtDuration(d.duration)}</dd>{/if}
        {#if d.height}<dt>Video</dt><dd>{d.width}×{d.height}{d.vcodec ? ' · ' + d.vcodec : ''}{d.acodec ? ' · ' + d.acodec : ''}</dd>{/if}
        <dt>Peso</dt><dd>{api.fmtSize(d.size)}</dd>
        <dt>Cartella</dt><dd class="path" title={d.path}>{d.folder || '(radice)'}</dd>
        {#if d.play_count}<dt>Visto</dt><dd>{d.play_count} volte</dd>{/if}
      </dl>

      {#if d.scene}
        <section>
          <div class="l-label">Scena · StashDB</div>
          <div class="scene">
            <div>{d.scene.title}</div>
            <div class="l-muted">{[d.scene.studio, d.scene.release_date, d.scene.code].filter(Boolean).join(' · ')}</div>
            {#if d.scene.tags.length}
              <div class="chips">{#each d.scene.tags.slice(0, 24) as t (t)}<span class="l-chip">{t}</span>{/each}</div>
            {/if}
          </div>
        </section>
      {/if}

      <section>
        <div class="l-label">Performer</div>
        {#if d.performers.length}
          <div class="list">
            {#each d.performers as p (p.id)}
              <div class="li">
                <button class="link" data-nav onclick={() => setFilters({ performerId: p.id })}>{p.name}</button>
                <span class="why">{SOURCE[p.source || ''] || p.source}{p.conf && p.conf !== 'certain' ? ' · ' + (CONF[p.conf] || p.conf) : ''}</span>
                {#if p.source !== 'folder' && p.source !== 'user'}
                  <button class="mini" data-nav title="Giusto" onclick={() => verdict('performer', p.id, true)}>✓</button>
                  <button class="mini" data-nav title="Sbagliato" onclick={() => verdict('performer', p.id, false)}>✕</button>
                {/if}
              </div>
            {/each}
          </div>
        {:else}
          <div class="l-muted">{d.stages.faces ? 'Nessuno riconosciuto: puoi dare tu un nome ai volti qui sotto.' : 'Nessuno ancora.'}</div>
        {/if}
        {#if !d.stages.faces}
          <div><button class="l-btn" data-nav onclick={() => d && askAnalyze([d.id])}>Cerca i performer nel video…</button></div>
        {/if}
        {#if timeline.length}
          <div class="tl">
            {#each perfNames as name (name)}
              <div class="tl-row">
                <span class="tl-name">{name}</span>
                <span class="tl-track">
                  {#each timeline.filter(a => a.name === name) as a (a.t_start)}
                    <button class="tl-seg" style:left={`${a.left}%`} style:width={`${a.width}%`} title={`${api.fmtDuration(a.t_start)} – ${api.fmtDuration(a.t_end)}`} onclick={() => d && onPlay(d, 0, a.t_start)}></button>
                  {/each}
                </span>
              </div>
            {/each}
          </div>
        {/if}
      </section>

      {#if shownFaces.length}
        <section>
          <div class="l-label">Volti nel video</div>
          <div class="faces">
            {#each tiles as f (f.id)}
              <button class="fc" class:open={openFace === f.id} data-nav aria-expanded={openFace === f.id} title={f.more ? `Altri ${f.more} volti di ${f.performer?.name}` : ''} onclick={() => pickFace(f)}>
                <img src={f.img} alt="" loading="lazy" />
                {#if f.more}<i class="more">+{f.more}</i>{/if}
                <span class:ask={!sure(f)}>{f.performer ? f.performer.name + (sure(f) ? '' : '?') : 'Chi è?'}</span>
              </button>
            {/each}
          </div>
          {#each shownFaces.filter(f => f.id === openFace) as f (f.id)}
            <div class="fbar">
              {#if f.performer && !sure(f)}
                <button class="l-btn" data-nav onclick={() => f.performer && nameFaces([f.id], { performerId: f.performer.id })}>Sì, è {f.performer.name}</button>
              {/if}
              {#if f.performer}<button class="l-btn" data-nav onclick={() => rejectFaces([f.id])}>Non è {f.performer.name}</button>{/if}
              {#if !f.performer}{#each f.candidates.slice(0, 2) as p (p.id)}<button class="l-btn" data-nav onclick={() => nameFaces([f.id], { performerId: p.id })}>È {p.name}</button>{/each}{/if}
              <button class="l-btn" data-nav onclick={() => askWho([f.id], [f.img], f.candidates)}>{f.performer ? 'Altro nome…' : 'Dai un nome…'}</button>
              <button class="l-btn ghost" data-nav onclick={() => d && onPlay(d, 0, Math.max(0, f.t - 2))}>Guarda ({api.fmtDuration(f.t) || '0:00'})</button>
              {#if !f.performer}<button class="l-btn ghost" data-nav onclick={() => ignoreFaces([f.id])}>Ignora</button>{/if}
            </div>
          {/each}
        </section>
      {/if}

      <section>
        <div class="l-label">Categorie</div>
        {#if d.reasons.length}
          <div class="list">
            {#each d.reasons as r (r.name + r.kind)}
              <div class="li">
                <span class="cat" class:also={r.kind === 'complementary'}>{r.kind === 'complementary' ? 'anche ' : ''}{r.name}</span>
                <span class="why">{r.reason || SOURCE[r.source] || r.source}{r.conf && r.conf !== 'certain' ? ' · ' + (CONF[r.conf] || r.conf) : ''}</span>
                {#if r.source !== 'folder' && r.source !== 'user'}
                  <button class="mini" data-nav title="Giusta" onclick={() => verdict('category', r.name, true)}>✓</button>
                  <button class="mini" data-nav title="Sbagliata" onclick={() => verdict('category', r.name, false)}>✕</button>
                {/if}
              </div>
            {/each}
          </div>
        {:else}
          <div class="l-muted">Nessuna. È fuori dalle cartelle tipologia.</div>
        {/if}
      </section>

      {#if d.segments.length && d.duration}
        <section>
          <div class="l-label">Cosa succede</div>
          <div class="segs">
            {#each d.segments as s (s.t)}
              <span class="seg" title={`${api.fmtDuration(s.t)} · ${s.labels.join(', ')}`} style:left={`${(s.t / (d.duration || 1)) * 100}%`}></span>
            {/each}
          </div>
          <div class="chips">{#each [...new Set(d.segments.flatMap(s => s.labels))].slice(0, 16) as l (l)}<span class="l-chip">{l}</span>{/each}</div>
        </section>
      {/if}

      <section>
        <div class="l-label">Tag</div>
        <div class="chips">
          {#each d.tags as t (t.id)}
            <span class="l-chip on">{#if t.color}<i class="dot" style:background={t.color}></i>{/if}{t.label}<button class="x" data-nav onclick={() => removeTag(t.id)} title="Togli">✕</button></span>
          {/each}
        </div>
        <form class="addtag" onsubmit={(e) => { e.preventDefault(); addTag(); }}>
          <input bind:value={newTag} placeholder="Nuovo tag" data-nav />
          <button class="l-btn" data-nav type="submit">Aggiungi</button>
        </form>
      </section>

      {#if d.duplicates.length}
        <section>
          <div class="l-label">Stessa scena in altri file</div>
          <div class="list">
            {#each d.duplicates as x (x.id)}
              <div class="li">
                <button class="link" data-nav onclick={() => (ui.detailId = x.id)} title={x.path}>{api.basename(x.path)}</button>
                <span class="why">{api.resLabel(x.height)} · {api.fmtSize(x.size)}</span>
              </div>
            {/each}
          </div>
        </section>
      {/if}
    </div>
  {:else}
    <div class="pad l-muted">Carico…</div>
  {/if}
</aside>

<style>
  .detail {
    width: 440px;
    flex-shrink: 0;
    overflow-y: auto;
    background: var(--l-surface);
    position: relative;
  }
  :global(.lib-root.tv) .detail { width: 560px; }
  .head { position: absolute; top: 8px; right: 8px; z-index: 2; }
  .icon { width: 32px; justify-content: center; padding: 6px 0; background: rgba(0,0,0,.45) !important; color: #fff; }
  .hero { position: relative; aspect-ratio: 16 / 9; background: var(--l-raise); overflow: hidden; }
  .bad { color: var(--l-bad); }
  .pad { padding: 14px 18px 28px; }
  h2 { font-size: var(--l-fs3); font-weight: 600; margin: 0 0 4px; line-height: 1.3; }
  .file { font-size: var(--l-fs1); word-break: break-all; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0; }
  .on { color: #f3c34f; }
  .meta { display: grid; grid-template-columns: 80px 1fr; gap: 4px 10px; margin: 0 0 8px; font-size: var(--l-fs1); }
  .meta dt { color: var(--l-text-3); }
  .meta dd { margin: 0; color: var(--l-text-2); }
  .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  section { margin-top: 18px; display: flex; flex-direction: column; gap: 8px; }
  .scene { display: flex; flex-direction: column; gap: 4px; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .list { display: flex; flex-direction: column; gap: 2px; }
  .li { display: flex; align-items: center; gap: 8px; min-height: 28px; }
  .link { padding: 2px 4px; margin-left: -4px; color: var(--l-text); text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 60%; }
  .link:hover { color: var(--l-accent); }
  .cat { white-space: nowrap; }
  .cat.also { color: var(--l-text-2); }
  .why { font-size: var(--l-fs1); color: var(--l-text-3); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mini { width: 26px; height: 26px; color: var(--l-text-3); flex-shrink: 0; }
  .mini:hover { background: var(--l-hover); color: var(--l-text); }
  .tl { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
  .tl-row { display: grid; grid-template-columns: 100px 1fr; gap: 8px; align-items: center; font-size: var(--l-fs1); }
  .tl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--l-text-2); }
  .tl-track { position: relative; height: 10px; background: var(--l-raise); border-radius: 5px; }
  .tl-seg { position: absolute; top: 0; height: 100%; background: var(--l-accent); border-radius: 5px; padding: 0; }
  .faces { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 8px; }
  .fc { position: relative; display: flex; flex-direction: column; gap: 4px; padding: 0; min-width: 0; font-size: var(--l-fs1); text-align: center; }
  .fc img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: var(--l-r1); background: var(--l-raise); display: block; }
  .fc span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--l-text-2); }
  .fc span.ask { color: var(--l-text-3); }
  .fc .more { position: absolute; top: 4px; right: 4px; font-style: normal; font-family: var(--l-mono); background: rgba(0, 0, 0, .6); color: #fff; border-radius: var(--l-r1); padding: 0 5px; }
  .fc:hover span, .fc.open span { color: var(--l-text); }
  .fc.open img { outline: 2px solid var(--l-accent); }
  .fbar { display: flex; flex-wrap: wrap; gap: 6px; }
  .segs { position: relative; height: 10px; background: var(--l-raise); border-radius: 5px; }
  .seg { position: absolute; top: 2px; width: 3px; height: 6px; background: var(--l-text-2); border-radius: 2px; }
  .x { margin-left: 2px; padding: 0 2px; color: var(--l-text-3); }
  .x:hover { color: var(--l-text); }
  .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
  .addtag { display: flex; gap: 6px; }
  .addtag input { flex: 1; }
  .err { color: var(--l-bad); }
</style>
