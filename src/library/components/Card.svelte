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
    onclick,
    ondblclick,
    oncontextmenu,
    onfocus,
  }: {
    row: FileRow;
    index?: number;
    style?: string;
    width?: number;
    onclick: (e: MouseEvent) => void;
    ondblclick: () => void;
    oncontextmenu: (e: MouseEvent) => void;
    onfocus?: () => void;
  } = $props();

  const sel = $derived(selection.has(row.id));
</script>

<button
  class="card"
  class:sel
  class:active={ui.detailId === row.id}
  {style}
  style:width={width ? `${width}px` : undefined}
  data-nav
  data-index={index >= 0 ? index : undefined}
  data-id={row.id}
  {onfocus}
  {onclick}
  {ondblclick}
  {oncontextmenu}
>
  <span class="thumb">
    <Scrub {row} />
    {#if row.duration}<span class="dur">{api.fmtDuration(row.duration)}</span>{/if}
    {#if row.height && !ui.selectMode}<span class="res">{api.resLabel(row.height)}</span>{/if}
    {#if row.favorite}<span class="fav">★</span>{/if}
    {#if ui.selectMode}<span class="check" class:on={sel}>{sel ? '✓' : ''}</span>{/if}
  </span>
  <span class="info">
    <span class="t">{row.title || api.cleanName(row.name)}</span>
    <span class="sub">
      {#if row.performers.length}{row.performers.map(p => p.name).slice(0, 2).join(', ')}{#if row.performers.length > 2} +{row.performers.length - 2}{/if}{:else if row.unsorted}<em>da smistare</em>{/if}
      {#each row.categories.filter(c => c.kind === 'primary').slice(0, 1) as c (c.id)}<span class="cat">{c.name}</span>{/each}
    </span>
  </span>
</button>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0;
    text-align: left;
    border-radius: var(--l-r2);
    flex-shrink: 0;
  }
  .thumb {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: var(--l-surface);
    border-radius: var(--l-r2);
    overflow: hidden;
    display: block;
  }
  .dur, .res {
    position: absolute;
    bottom: 6px;
    right: 6px;
    background: rgba(0, 0, 0, 0.72);
    color: #fff;
    font: 500 var(--l-fs1) / 1 var(--l-mono);
    padding: 3px 5px;
    border-radius: 4px;
    z-index: 1;
    pointer-events: none;
    transition: opacity 0.12s;
  }
  .card:hover .dur { opacity: 0; }
  .res { right: auto; left: 6px; top: 6px; bottom: auto; }
  .fav { position: absolute; top: 4px; right: 8px; color: #f3c34f; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6); z-index: 1; pointer-events: none; }
  .check {
    position: absolute;
    top: 6px;
    left: 6px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    display: grid;
    place-items: center;
    font-size: 13px;
    box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.85);
    z-index: 3;
    pointer-events: none;
  }
  .check.on { background: var(--l-accent); box-shadow: none; }
  .card.sel .thumb { box-shadow: 0 0 0 3px var(--l-accent); }
  .card.active .thumb { box-shadow: 0 0 0 2px var(--l-text-2); }
  .info { display: flex; flex-direction: column; gap: 2px; padding: 0 2px; min-width: 0; }
  .t { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.3; }
  .sub { font-size: var(--l-fs1); color: var(--l-text-3); display: flex; gap: 6px; align-items: center; white-space: nowrap; overflow: hidden; }
  .sub em { font-style: normal; color: var(--l-warn); }
  .cat { margin-left: auto; color: var(--l-text-2); overflow: hidden; text-overflow: ellipsis; }
</style>
