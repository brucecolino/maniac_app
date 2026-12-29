<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from '../api';
  import type { FileRow } from '../api';
  import { ui, selection, rowAt, ensureRange, orderedIds, scrollToTopSignal, selectRange, clampZoom, persistUi } from '../state.svelte';
  import { openMenu } from '../actions';
  import Card from './Card.svelte';

  let { onPlay }: { onPlay: (row: FileRow, playerId?: number) => void } = $props();

  let scroller = $state<HTMLElement | null>(null);
  let width = $state(800);
  let height = $state(600);
  let scrollTop = $state(0);
  let anchor = -1;
  let lastFocus = $state(-1);

  // Lo stesso spazio, sottile, fra le anteprime in ogni direzione e ai bordi.
  const GAP = 3;
  // Sotto questa larghezza restano solo le immagini: è il mosaico.
  const TILE = 150;
  const isList = $derived(ui.view === 'list');
  const inner = $derived(width - (isList ? 32 : GAP * 2));
  const maxCols = $derived(Math.max(1, Math.floor((inner + GAP) / (36 + GAP))));
  const colsAt = (z: number) => Math.max(1, Math.min(maxCols, Math.round((inner + GAP) / ((ui.tv ? Math.max(z, 60) * 1.3 : z) + GAP))));
  const cols = $derived(isList ? 1 : colsAt(ui.zoom));
  const cellW = $derived((inner + GAP) / cols);
  // Misure in pixel interi: gli spazi restano identici anche quando la larghezza non è divisibile.
  const left = (c: number) => GAP + Math.round(c * cellW);
  const cardH = $derived(Math.round((cellW - GAP) * 9 / 16));
  const rowH = $derived(isList ? (ui.tv ? 76 : 58) : cardH + GAP);
  const top0 = $derived(isList ? 0 : GAP);
  const small = $derived(!isList && cellW - GAP < TILE);
  const rowsTotal = $derived(Math.ceil(ui.total / cols));
  const over = $derived(small ? 4 : 2);
  const firstRow = $derived(Math.max(0, Math.floor(scrollTop / rowH) - over));
  const lastRow = $derived(Math.min(rowsTotal - 1, Math.ceil((scrollTop + height) / rowH) + over));

  const items = $derived.by(() => {
    void ui.tick;
    const out: { i: number; row: FileRow | undefined; x: number; y: number; w: number }[] = [];
    if (rowsTotal <= 0) return out;
    for (let r = firstRow; r <= lastRow; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (i >= ui.total) break;
        out.push(isList
          ? { i, row: rowAt(i), x: 16, y: r * rowH, w: inner }
          : { i, row: rowAt(i), x: left(c), y: top0 + r * rowH, w: left(c + 1) - left(c) - GAP });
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
    const el = scroller;
    const ro = new ResizeObserver(() => { width = el.clientWidth; height = el.clientHeight; });
    ro.observe(el);
    // Ctrl+rotella, o due dita sul touchpad (Chromium le consegna come Ctrl+rotella).
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || isList) return;
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomTo(wanted * Math.exp(-Math.max(-60, Math.min(60, d)) * 0.004), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel); stopDrag(); };
  });

  // ─── zoom: l'anteprima sotto il puntatore resta ferma, le altre le scorrono attorno ───
  let wanted = ui.zoom;
  let hold: { x: number; y: number; index: number; inside: number; at: number } | null = null;
  // Oltre questo numero di anteprime l'animazione costerebbe più di quanto si vede.
  const ANIM_MAX = 240;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  export async function zoomTo(z: number, clientX?: number, clientY?: number) {
    if (!scroller || isList) return;
    wanted = clampZoom(z) === ui.zoom ? Math.max(36, Math.min(1600, z)) : clampZoom(z);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistUi, 400);
    const before = cols, after = colsAt(wanted);
    if (before === after) { ui.zoom = clampZoom(wanted); return; }
    const box = scroller.getBoundingClientRect();
    const px = (clientX ?? box.left + box.width / 2) - box.left, py = (clientY ?? box.top + box.height / 2) - box.top;
    // Finché il gesto continua dallo stesso punto si tiene la stessa anteprima: rimpicciolendo
    // e poi ingrandendo si torna esattamente da dove si era partiti.
    if (!hold || performance.now() - hold.at > 900 || Math.abs(hold.x - px) + Math.abs(hold.y - py) > 12) {
      const col = Math.max(0, Math.min(before - 1, Math.floor((px - GAP) / cellW)));
      const rowF = Math.max(0, (scroller.scrollTop + py - top0) / rowH);
      hold = { x: px, y: py, index: Math.min(Math.max(0, ui.total - 1), Math.floor(rowF) * before + col), inside: rowF - Math.floor(rowF), at: 0 };
    }
    hold.at = performance.now();
    const { index, inside } = hold;
    const old = new Map<string, { x: number; y: number; w: number }>();
    const from = scroller.scrollTop;
    const animate = items.length <= ANIM_MAX && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (animate) for (const it of items) old.set(String(it.i), { x: it.x, y: it.y - from, w: it.w });
    ui.zoom = clampZoom(wanted);
    await tick();
    const y = Math.max(0, top0 + (Math.floor(index / cols) + inside) * rowH - py);
    const spacer = scroller.firstElementChild as HTMLElement;
    scroller.scrollTop = Math.min(y, Math.max(0, spacer.offsetHeight - height));
    scrollTop = scroller.scrollTop;
    if (!animate) return;
    await tick();
    if (items.length > ANIM_MAX) return;
    for (const el of Array.from(spacer.children) as HTMLElement[]) {
      const o = el.dataset.index ? old.get(el.dataset.index) : undefined;
      const now = el.style.transform;
      const w = el.offsetWidth || 1;
      el.animate(o
        ? [{ transform: `translate(${o.x}px, ${o.y + scrollTop}px) scale(${o.w / w})` }, { transform: `${now} scale(1)` }]
        : [{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: 'cubic-bezier(.2,.7,.3,1)' });
    }
  }
  // Un passo avanti o indietro: sempre almeno una colonna in più o in meno.
  export function zoomStep(dir: 1 | -1) {
    const n = Math.max(1, Math.min(maxCols, dir > 0 ? cols - Math.max(1, Math.round(cols * 0.2)) : cols + Math.max(1, Math.round(cols * 0.25))));
    zoomTo(((inner + GAP) / n - GAP) / (ui.tv ? 1.3 : 1));
  }

  // ─── selezione continua: si preme su un'anteprima e si trascina, come nelle foto dell'iPhone ───
  interface Drag { from: number; to: number; add: boolean; base: Set<number>; ids: number[]; x: number; y: number; live: boolean }
  let drag: Drag | null = null;
  let autoRaf = 0;
  let swallowClick = false;

  function indexAt(clientX: number, clientY: number): number {
    if (!scroller) return -1;
    const box = scroller.getBoundingClientRect();
    const y = Math.max(0, Math.min(box.height - 1, clientY - box.top)) + scroller.scrollTop - top0;
    const c = isList ? 0 : Math.max(0, Math.min(cols - 1, Math.floor((clientX - box.left - GAP) / cellW)));
    return Math.max(0, Math.min(ui.total - 1, Math.max(0, Math.floor(y / rowH)) * cols + c));
  }

  function pointerDown(e: PointerEvent) {
    swallowClick = false;
    if (!ui.selectMode || e.button !== 0 || e.shiftKey || !ui.total) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-index]');
    if (!card) return;
    const id = +(card.dataset.id || 0);
    drag = { from: +card.dataset.index!, to: -1, add: !selection.has(id), base: new Set(selection), ids: [], x: e.clientX, y: e.clientY, live: false };
    orderedIds().then((l) => { if (drag) { drag.ids = l; if (drag.live) sweep(); } });
    window.addEventListener('pointermove', pointerMove);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
  }
  let last = { x: 0, y: 0 };
  function pointerMove(e: PointerEvent) {
    if (!drag) return;
    last = { x: e.clientX, y: e.clientY };
    if (!drag.live) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.live = true;
      scroller?.classList.add('sweeping');
      autoAt = 0;
      autoRaf = requestAnimationFrame(autoScroll);
    }
    sweep();
  }
  // Applica l'intervallo fra il primo elemento e quello sotto il puntatore: tornando indietro si ridà lo stato di prima.
  function sweep() {
    if (!drag || !drag.ids.length) return;
    const to = indexAt(last.x, last.y);
    if (to === drag.to) return;
    const prev = drag.to < 0 ? drag.from : drag.to;
    const lo = Math.min(drag.from, to), hi = Math.max(drag.from, to);
    for (let i = Math.min(lo, prev); i <= Math.max(hi, prev); i++) {
      const id = drag.ids[i];
      if (id == null) continue;
      const want = i >= lo && i <= hi ? drag.add : drag.base.has(id);
      if (want !== selection.has(id)) want ? selection.add(id) : selection.delete(id);
    }
    drag.to = to;
  }
  // Vicino al bordo la griglia scorre da sola, più veloce quanto più ci si avvicina.
  let autoAt = 0;
  function autoScroll(t: number) {
    if (!drag || !scroller) return;
    // A tempo, non a fotogrammi: stessa velocità su schermi a 60 o 240 Hz.
    const dt = Math.min(50, autoAt ? t - autoAt : 16);
    autoAt = t;
    const box = scroller.getBoundingClientRect(), edge = Math.min(90, box.height / 4);
    const up = box.top + edge - last.y, down = last.y - (box.bottom - edge);
    const v = up > 0 ? -Math.min(1.6, up / edge) : down > 0 ? Math.min(1.6, down / edge) : 0;
    if (v) { scroller.scrollTop += v * dt * 1.1; scrollTop = scroller.scrollTop; sweep(); }
    autoRaf = requestAnimationFrame(autoScroll);
  }
  function stopDrag() {
    window.removeEventListener('pointermove', pointerMove);
    window.removeEventListener('pointerup', stopDrag);
    window.removeEventListener('pointercancel', stopDrag);
    cancelAnimationFrame(autoRaf);
    scroller?.classList.remove('sweeping');
    if (drag?.live) { swallowClick = true; anchor = drag.to; setTimeout(() => (swallowClick = false), 60); }
    drag = null;
  }

  // Modalità "Seleziona": il clic spunta i video. Fuori dalla modalità apre la scheda.
  function click(e: MouseEvent, i: number, row: FileRow) {
    if (swallowClick) { swallowClick = false; return; }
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

<div class="scroller" role="presentation" bind:this={scroller} onscroll={onScroll} onpointerdown={pointerDown} ondragstart={(e) => e.preventDefault()} class:list={isList} class:picking={ui.selectMode}>
  <div class="spacer" style:height={`${top0 + rowsTotal * rowH + (isList ? 24 : 0)}px`}>
    {#each items as it (it.i)}
      {@const row = it.row}
      {#if !row}
        <div class="ph" style:transform={`translate(${it.x}px, ${it.y}px)`} style:width={`${it.w}px`} style:height={`${isList ? rowH - 6 : cardH}px`}>
          <div class="phthumb"></div>
        </div>
      {:else if isList}
        <button
          class="line"
          class:sel={selection.has(row.id)}
          class:active={ui.detailId === row.id}
          class:selmode={ui.selectMode}
          style:transform={`translate(${it.x}px, ${it.y}px)`}
          style:width={`${it.w}px`}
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
          <span class="lthumb">{#if row.thumb === 1}<img src={api.thumbUrl(row.oshash)} alt="" loading="lazy" decoding="async" draggable="false" />{/if}</span>
          <span class="lname">
            <span class="t">{row.title || api.cleanName(row.name)}</span>
            <span class="sub">{row.performers.map(p => p.name).slice(0, 3).join(', ')}{#if row.studio}{row.performers.length ? ' · ' : ''}{row.studio}{/if}</span>
          </span>
          <span class="lcat">{row.categories.filter(c => c.kind === 'primary').map(c => c.name).join(', ')}</span>
          <span class="lnum">{api.fmtDuration(row.duration)}</span>
          <span class="lnum">{api.resLabel(row.height)}</span>
          <span class="lnum">{api.fmtSize(row.size)}</span>
        </button>
      {:else if small}
        <button
          class="tile"
          class:sel={selection.has(row.id)}
          class:active={ui.detailId === row.id}
          style:transform={`translate(${it.x}px, ${it.y}px)`}
          style:width={`${it.w}px`}
          style:height={`${cardH}px`}
          title={row.title || api.cleanName(row.name)}
          data-nav
          data-index={it.i}
          data-id={row.id}
          onfocus={() => (lastFocus = it.i)}
          onclick={(e) => click(e, it.i, row)}
          ondblclick={() => !ui.selectMode && onPlay(row)}
          oncontextmenu={(e) => menu(e, row)}
        >
          {#if row.thumb === 1}<img src={api.thumbUrl(row.oshash)} alt="" decoding="async" draggable="false" />{/if}
          {#if selection.has(row.id)}<span class="tick">✓</span>{/if}
        </button>
      {:else}
        <Card
          {row}
          index={it.i}
          width={it.w}
          height={cardH}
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
  .scroller { flex: 1; overflow-y: scroll; overflow-x: hidden; position: relative; }
  .scroller.picking { touch-action: pan-y; }
  .scroller:global(.sweeping) { cursor: grabbing; }
  .scroller:global(.sweeping) :global(.zone) { display: none; }
  .spacer { position: relative; }
  .ph, .line, .tile { position: absolute; top: 0; left: 0; }
  .spacer > :global(*) { transform-origin: 0 0; }
  .tile { padding: 0; border-radius: 1px !important; overflow: hidden; background: var(--l-surface) !important; }
  .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile:hover img { filter: brightness(1.18); }
  .tile.sel img { opacity: .55; }
  .tile.sel, .tile.active { box-shadow: inset 0 0 0 2px var(--l-accent); }
  .tile:focus { outline-offset: -2px !important; }
  .tick { position: absolute; right: 2px; bottom: 2px; width: min(18px, 60%); aspect-ratio: 1; border-radius: 50%; background: var(--l-accent); color: #fff; display: grid; place-items: center; font-size: 10px; line-height: 1; }
  .phthumb { width: 100%; height: 100%; background: var(--l-surface); animation: pulse 1.4s ease-in-out infinite; }
  .list .phthumb { border-radius: var(--l-r2); }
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
