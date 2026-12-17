<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { ui, reload, selection } from '../state.svelte';
  import { focusFirst } from '../nav';

  const ROWS = ['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm-.'];
  let box = $state<HTMLElement | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function changed() {
    clearTimeout(timer);
    timer = setTimeout(() => { selection.clear(); reload(); }, 250);
  }
  function type(ch: string) { ui.q += ch; changed(); }
  function del() { ui.q = ui.q.slice(0, -1); changed(); }
  function clear() { ui.q = ''; changed(); }

  onMount(() => { tick().then(() => box && focusFirst(box, '[data-k="q"]')); });
</script>

<div class="veil" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) ui.dialog = null; }}>
  <div class="osk" bind:this={box} data-nav-layer role="dialog" aria-label="Tastiera a schermo">
    <div class="field">{ui.q || ' '}<span class="caret"></span></div>
    {#each ROWS as row (row)}
      <div class="row">
        {#each row.split('') as ch (ch)}
          <button class="key" data-nav data-k={ch} onclick={() => type(ch)}>{ch}</button>
        {/each}
      </div>
    {/each}
    <div class="row">
      <button class="key wide" data-nav onclick={() => type(' ')}>Spazio</button>
      <button class="key" data-nav onclick={del} title="Cancella l'ultima">⌫</button>
      <button class="key" data-nav onclick={clear}>Svuota</button>
      <button class="key ok" data-nav onclick={() => (ui.dialog = null)}>Fatto</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.45); display: flex; align-items: flex-end; justify-content: center; z-index: 25; }
  .osk { background: var(--l-surface); border-radius: var(--l-r2) var(--l-r2) 0 0; box-shadow: var(--l-shadow); padding: 18px; display: flex; flex-direction: column; gap: 8px; }
  .field { font-size: var(--l-fs4); padding: 8px 12px; background: var(--l-bg); border-radius: var(--l-r1); min-height: 1.6em; }
  .caret { display: inline-block; width: 2px; height: 1em; background: var(--l-accent); vertical-align: middle; margin-left: 2px; animation: b 1s steps(1) infinite; }
  @keyframes b { 50% { opacity: 0; } }
  .row { display: flex; gap: 6px; justify-content: center; }
  .key { min-width: 56px; height: 52px; background: var(--l-raise); font-size: var(--l-fs3); text-transform: uppercase; }
  .key:hover, .key:focus { background: var(--l-hover); }
  .wide { min-width: 260px; text-transform: none; }
  .ok { background: var(--l-accent); color: #fff; text-transform: none; min-width: 110px; }
</style>
