<script lang="ts">
  import { onMount } from 'svelte';
  import * as api from '../api';
  import { ui, refreshFacets, toast } from '../state.svelte';

  let { sourceId, onSaved }: { sourceId: number; onSaved: (id: number) => void } = $props();

  const ROLES: [string, string][] = [
    ['category', 'Categoria'],
    ['category_performers', 'Categoria con cartelle performer'],
    ['performers', 'Solo cartelle performer'],
    ['unsorted', 'Da smistare'],
    ['ignore', 'Ignora'],
  ];

  let folders = $state<{ name: string; role: string; videos: number; performerFolders: number; children: string[]; childCount: number }[]>([]);
  let roles = $state<Record<string, string>>({});
  let err = $state('');
  let loading = $state(true);
  const source = $derived(ui.facets?.sources.find(s => s.id === sourceId));

  onMount(async () => {
    const s = ui.facets?.sources.find(x => x.id === sourceId);
    if (!s) { err = 'Cartella non trovata'; loading = false; return; }
    try {
      const d = await api.bridge().detect(s.path);
      if (!d || !d.ok) throw new Error(d?.error || 'lettura non riuscita');
      folders = d.folders;
      const saved = s.roles || {};
      roles = Object.fromEntries(d.folders.map((f: any) => [f.name, saved[f.name] || f.role]));
    } catch (e) { err = (e as Error).message; }
    loading = false;
  });

  async function save() {
    await api.call('sources.setRoles', { id: sourceId, roles: $state.snapshot(roles) });
    await refreshFacets();
    ui.dialog = null;
    toast('Parto con la scansione');
    onSaved(sourceId);
  }
</script>

<div class="veil" role="presentation">
  <div class="dlg" data-nav-layer role="dialog" aria-label="Come leggo le sottocartelle">
    <div class="title">Come leggo {source?.name || 'la cartella'}</div>
    <p class="l-muted">Ho guardato le sottocartelle di primo livello. Correggi dove ho sbagliato: le categorie diventano tipologie, le cartelle con i nomi dei performer diventano performer, quelle "da smistare" sono i video che ti aiuterò a mettere a posto.</p>
    {#if loading}
      <div class="l-muted">Leggo le cartelle…</div>
    {:else if err}
      <div class="err">{err}</div>
    {:else}
      <div class="rows">
        {#each folders as f (f.name)}
          <div class="row">
            <div class="nm">
              <span>{f.name}</span>
              <span class="l-muted">{f.videos} video{f.childCount ? ` · ${f.childCount} sottocartelle` : ''}{f.children.length ? ': ' + f.children.slice(0, 4).join(', ') + (f.childCount > 4 ? '…' : '') : ''}</span>
            </div>
            <select bind:value={roles[f.name]} data-nav>
              {#each ROLES as [k, label] (k)}<option value={k}>{label}</option>{/each}
            </select>
          </div>
        {/each}
      </div>
    {/if}
    <div class="foot">
      <button class="l-btn ghost" data-nav onclick={() => (ui.dialog = null)}>Più tardi</button>
      <button class="l-btn primary" data-nav disabled={loading || !!err} onclick={save}>Salva e scansiona</button>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 20; }
  .dlg { width: min(760px, 92vw); max-height: 86vh; display: flex; flex-direction: column; background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 18px; gap: 12px; }
  .title { font-size: var(--l-fs3); font-weight: 600; }
  p { margin: 0; font-size: var(--l-fs1); }
  .rows { overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
  .row { display: flex; align-items: center; gap: 12px; padding: 4px 0; }
  .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .nm .l-muted { font-size: var(--l-fs1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  select { width: 270px; max-width: 50%; }
  .foot { display: flex; justify-content: flex-end; gap: 8px; }
  .err { color: var(--l-bad); }
</style>
