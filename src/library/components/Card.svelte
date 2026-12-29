<script lang="ts">
  import * as api from '../api';
  import type { FileRow } from '../api';
  import { ui, selection } from '../state.svelte';
  import Scrub from './Scrub.svelte';

  let {
    row,
    index = -1,
    style = '',
    width,
    height,
    onclick,
    ondblclick,
    oncontextmenu,
    onfocus,
  }: {
    row: FileRow;
    index?: number;
    style?: string;
    width?: number;
    height?: number;
    onclick: (e: MouseEvent) => void;
    ondblclick: () => void;
    oncontextmenu: (e: MouseEvent) => void;
    onfocus?: () => void;
  } = $props();

  const sel = $derived(selection.has(row.id));
  const large = $derived((width || 0) * (window.devicePixelRatio || 1) > 620);
</script>

<button
  class="card"
  class:sel
  class:active={ui.detailId === row.id}
  class:compact={(width || 240) < 210}
  class:large={(width || 0) > 460}
  {style}
  style:width={width ? `${width}px` : undefined}
  style:height={height ? `${height}px` : undefined}
  data-nav
  data-index={index >= 0 ? index : undefined}
  data-id={row.id}
  {onfocus}
  {onclick}
  {ondblclick}
  {oncontextmenu}
>
  <span class="thumb">
    <Scrub {row} {large} />
    {#if row.height && !ui.selectMode && (width || 240) >= 210}<span class="res">{api.resLabel(row.height)}</span>{/if}
    {#if row.favorite}<span class="fav">★</span>{/if}
    {#if ui.selectMode}<span class="check" class:on={sel}>{sel ? '✓' : ''}</span>{/if}
  </span>
  <span class="info">
    <span class="t">{row.title || api.cleanName(row.name)}</span>
    <span class="sub">
      {#if row.performers.length || row.unsorted}<span class="who">{#if row.performers.length}{row.performers.map(p => p.name).slice(0, 2).join(', ')}{#if row.performers.length > 2} +{row.performers.length - 2}{/if}{:else}<em>da smistare</em>{/if}</span>{/if}
      {#each row.categories.filter(c => c.kind === 'primary').slice(0, 1) as c (c.id)}<span class="cat">{c.name}</span>{/each}
      {#if row.duration}<span class="dur">{api.fmtDuration(row.duration)}</span>{/if}
    </span>
  </span>
</button>

<style>
  /* Tutta la card è l'anteprima: titolo e nomi stanno sopra l'immagine, così lo spazio fra
     le card è lo stesso in ogni direzione. */
  .card { position: relative; display: block; padding: 0; text-align: left; border-radius: 4px !important; flex-shrink: 0; overflow: hidden; background: var(--l-surface) !important; }
  .card:not([style*="height"]) { aspect-ratio: 16 / 9; }
  .thumb { position: absolute; inset: 0; display: block; }
  .res { position: absolute; left: 6px; top: 6px; background: rgba(0, 0, 0, 0.6); color: #fff; font: 500 10px / 1 var(--l-mono); padding: 3px 5px; border-radius: 4px; z-index: 1; pointer-events: none; opacity: 0; transition: opacity 0.12s; }
  .card:hover .res, .card:focus-visible .res { opacity: 1; }
  .fav { position: absolute; top: 4px; right: 8px; color: #f3c34f; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6); z-index: 1; pointer-events: none; }
  .check {
    position: absolute; bottom: 8px; right: 8px; width: 22px; height: 22px; border-radius: 50%; background: rgba(0, 0, 0, 0.4); color: #fff;
    display: grid; place-items: center; font-size: 12px; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.85); z-index: 4; pointer-events: none;
  }
  .check.on { background: var(--l-accent); }
  .card.sel :global(.scrub) { opacity: .6; }
  .card.sel::after, .card.active::after { content: ''; position: absolute; inset: 0; box-shadow: inset 0 0 0 3px var(--l-accent); border-radius: inherit; z-index: 3; pointer-events: none; }
  .card.active::after { box-shadow: inset 0 0 0 2px #fff; }
  .card:focus { outline-offset: -2px !important; }
  .info {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 1; pointer-events: none; color: #fff;
    display: flex; flex-direction: column; gap: 1px; min-width: 0; padding: 26px 9px 8px;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.78), rgba(0, 0, 0, 0.45) 55%, transparent);
    transition: opacity 0.12s, transform 0.12s;
  }
  .card:hover .info { transform: translateY(-10px); }
  .card:hover .info::after { content: ''; position: absolute; left: 0; right: 0; top: 100%; height: 10px; background: rgba(0, 0, 0, 0.78); }
  .thumb:has(:global(.scrubbing)) ~ .info { opacity: 0; }
  .t { display: -webkit-box; -webkit-line-clamp: 1; line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.3; font-weight: 500; }
  .large .t { font-size: var(--l-fs3); }
  .sub { font-size: var(--l-fs1); color: rgba(255, 255, 255, 0.78); display: flex; gap: 8px; align-items: center; white-space: nowrap; overflow: hidden; }
  .who { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .sub em { font-style: normal; color: #f0c67a; }
  .cat { overflow: hidden; text-overflow: ellipsis; color: rgba(255, 255, 255, 0.62); }
  .dur { margin-left: auto; font: 500 var(--l-fs1) / 1.3 var(--l-mono); }
  .compact .t { font-size: var(--l-fs1); }
  .compact .cat { display: none; }
  .compact .info { padding: 18px 6px 5px; }
  :global(.picking) .sub { padding-right: 26px; }
</style>
