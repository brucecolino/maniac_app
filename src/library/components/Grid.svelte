<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { FileRow } from '../api';
  import { ui, selection, rowAt, ensureRange, scrollToTopSignal, selectRange } from '../state.svelte';
  import { openMenu } from '../actions';
  import Card from './Card.svelte';

  let { onPlay }: { onPlay: (row: FileRow, playerId?: number) => void } = $props();

  let scroller = $state<HTMLElement | null>(null);
  let width = $state(800);
  let height = $state(600);
  let scrollTop = $state(0);
  let anchor = -1;
  let lastFocus = $state(-1);

  const GAP = 14;
  const minCard = $derived(ui.tv ? 320 : ui.size === 's' ? 180 : ui.size === 'l' ? 340 : 250);
  const isList = $derived(ui.view === 'list');
  const cols = $derived(isList ? 1 : Math.max(1, Math.floor((width - 32 + GAP) / (minCard + GAP))));
  const cardW = $derived(isList ? width - 32 : (width - 32 - GAP * (cols - 1)) / cols);
  const rowH = $derived(isList ? (ui.tv ? 76 : 58) : Math.round(cardW * 9 / 16) + (ui.tv ? 74 : 58) + GAP);
  const rowsTotal = $derived(Math.ceil(ui.total / cols));
  const firstRow = $derived(Math.max(0, Math.floor(scrollTop / rowH) - 2));
  const lastRow = $derived(Math.min(rowsTotal - 1, Math.ceil((scrollTop + height) / rowH) + 2));

  const items = $derived.by(() => {
    void ui.tick;
    const out: { i: number; row: FileRow | undefined; x: number; y: number }[] = [];
    if (rowsTotal <= 0) return out;
    for (let r = firstRow; r <= lastRow; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (i >= ui.total) break;
        out.push({ i, row: rowAt(i), x: 16 + c * (cardW + GAP), y: r * rowH });
      }
    }
    return out;
  });

  // Carica le pagine che servono e chiede le miniature mancanti di ciò che si vede.
  let thumbTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const from = firstRow * cols, to = Math.min(ui.total - 1, (lastRow + 1) * cols - 1);
    void ui.tick;
    if (to >= from) ensureRange(from, to);
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => {
      const missing: number[] = [];
      for (let i = from; i <= to; i++) { const r = rowAt(i); if (r && r.oshash && r.thumb === 0) missing.push(r.id); }
      if (missing.length) api.call('thumbs', { ids: missing }).catch(() => {});
    }, 120);
  });

  $effect(() => {
    void scrollToTopSignal.n;
    if (scroller) { scroller.scrollTop = 0; scrollTop = 0; }
  });

  let raf = 0;
  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (scroller) scrollTop = scroller.scrollTop; });
  }

  onMount(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(() => { if (scroller) { width = scroller.clientWidth; height = scroller.clientHeight; } });
    ro.observe(scroller);
    return () => ro.disconnect();
  });

  // Modalità "Seleziona": il clic spunta i video. Fuori dalla modalità apre la scheda.
  function click(e: MouseEvent, i: number, row: FileRow) {
    if (ui.selectMode) {
      if (e.shiftKey && anchor >= 0) { selectRange(anchor, i); return; }
      selection.has(row.id) ? selection.delete(row.id) : selection.add(row.id);
      anchor = i;
      return;
    }
    anchor = i;
    ui.detailId = row.id;
  }

  function menu(e: MouseEvent, row: FileRow) {
    e.preventDefault();
    openMenu(e, row.id);
  }

  export function focusedIndex(): number {
    const el = document.activeElement as HTMLElement | null;
    return el && el.dataset.index ? +el.dataset.index : lastFocus;
  }
  export async function focusIndex(i: number) {
    if (!scroller || ui.total === 0) return;
    i = Math.max(0, Math.min(ui.total - 1, i));
    const r = Math.floor(i / cols);
    const y = r * rowH;
    if (y < scroller.scrollTop || y + rowH > scroller.scrollTop + height) scroller.scrollTop = Math.max(0, y - height / 3);
    scrollTop = scroller.scrollTop;
    await ensureRange(i, i);
    await tick();
    const el = scroller.querySelector<HTMLElement>(`[data-index="${i}"]`);
    el?.focus({ preventScroll: true });
  }
  export function page(dir: 1 | -1) {
    const cur = Math.max(0, focusedIndex());
    const perPage = Math.max(1, Math.floor(height / rowH)) * cols;
    focusIndex(cur + dir * perPage);
  }
</script>

<div class="scroller" bind:this={scroller} onscroll={onScroll} class:list={isList}>
  <div class="spacer" style:height={`${rowsTotal * rowH + 24}px`}>
    {#each items as it (it.i)}
      {@const row = it.row}
      {#if !row}
        <div class="ph" style:transform={`translate(${it.x}px, ${it.y}px)`} style:width={`${cardW}px`} style:height={isList ? `${rowH - 6}px` : undefined}>
          <div class="phthumb"></div>
        </div>
      {:else if isList}
        <button
          class="line"
          class:sel={selection.has(row.id)}
          class:active={ui.detailId === row.id}
          class:selmode={ui.selectMode}
          style:transform={`translate(${it.x}px, ${it.y}px)`}
          style:width={`${cardW}px`}
          style:height={`${rowH - 6}px`}
          data-nav
          data-index={it.i}
          data-id={row.id}
          onfocus={() => (lastFocus = it.i)}
          onclick={(e) => click(e, it.i, row)}
          ondblclick={() => !ui.selectMode && onPlay(row)}
          oncontextmenu={(e) => menu(e, row)}
        >
          {#if ui.selectMode}<span class="lcheck" class:on={selection.has(row.id)}>{selection.has(row.id) ? '✓' : ''}</span>{/if}
          <span class="lthumb">{#if row.thumb === 1}<img src={api.thumbUrl(row.oshash)} alt="" loading="lazy" decoding="async" />{/if}</span>
          <span class="lname">
            <span class="t">{row.title || api.cleanName(row.name)}</span>
            <span class="sub">{row.performers.map(p => p.name).slice(0, 3).join(', ')}{#if row.studio}{row.performers.length ? ' · ' : ''}{row.studio}{/if}</span>
          </span>
          <span class="lcat">{row.categories.filter(c => c.kind === 'primary').map(c => c.name).join(', ')}</span>
          <span class="lnum">{api.fmtDuration(row.duration)}</span>
          <span class="lnum">{api.resLabel(row.height)}</span>
          <span class="lnum">{api.fmtSize(row.size)}</span>
        </button>
      {:else}
        <Card
          {row}
          index={it.i}
          width={cardW}
          style={`position:absolute;top:0;left:0;transform:translate(${it.x}px, ${it.y}px)`}
          onfocus={() => (lastFocus = it.i)}
          onclick={(e) => click(e, it.i, row)}
          ondblclick={() => !ui.selectMode && onPlay(row)}
          oncontextmenu={(e) => menu(e, row)}
        />
      {/if}
    {/each}
  </div>
  {#if ui.total === 0 && !ui.loading}
    <div class="none l-muted">Nessun video con questi filtri.</div>
  {/if}
</div>

<style>
  .scroller { flex: 1; overflow-y: auto; overflow-x: hidden; position: relative; }
  .spacer { position: relative; }
  .ph, .line { position: absolute; top: 0; left: 0; will-change: transform; }
  .phthumb { width: 100%; aspect-ratio: 16 / 9; background: var(--l-surface); border-radius: var(--l-r2); animation: pulse 1.4s ease-in-out infinite; }
  .list .phthumb { aspect-ratio: auto; height: 100%; }
  @keyframes pulse { 50% { opacity: 0.55; } }
  .t { display: -webkit-box; -webkit-line-clamp: 1; line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.3; }
  .sub { font-size: var(--l-fs1); color: var(--l-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .line {
    display: grid;
    grid-template-columns: auto 1fr 180px 70px 60px 74px;
    gap: 14px;
    align-items: center;
    padding: 4px 10px 4px 4px;
    text-align: left;
  }
  .line.selmode { grid-template-columns: auto auto 1fr 180px 70px 60px 74px; padding-left: 10px; }
  .line:hover { background: var(--l-surface); }
  .line.sel { background: var(--l-accent-soft); }
  .line.active { background: var(--l-raise); }
  .lcheck { width: 20px; height: 20px; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--l-text-3); display: grid; place-items: center; font-size: 12px; }
  .lcheck.on { background: var(--l-accent); box-shadow: none; color: #fff; }
  .lthumb { height: 100%; aspect-ratio: 16 / 9; background: var(--l-surface); border-radius: var(--l-r1); overflow: hidden; display: block; }
  .lthumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .lname { min-width: 0; display: flex; flex-direction: column; }
  .lcat { color: var(--l-text-2); font-size: var(--l-fs1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lnum { font: var(--l-fs1) var(--l-mono); color: var(--l-text-3); text-align: right; }
  .none { position: absolute; top: 40%; left: 0; right: 0; text-align: center; }
</style>
