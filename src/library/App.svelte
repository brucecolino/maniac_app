<script lang="ts">
  import { onMount, tick } from 'svelte';
  import * as api from './api';
  import type { FileRow } from './api';
  import { ui, selection, reload, refreshFacets, persistUi, setSort, setJob, patchRow, toast, reloadSoon, findRow, selectAll, ZOOM_MIN, ZOOM_MAX, type GroupBy } from './state.svelte';
  import { move, focusFirst, activeLayer, startGamepad, pressShortcut, type PadButton } from './nav';
  import { openMenu, askMove, askTrash, askRename, askConvert, askAnalyze, askOrganize, undoMove, sendToPlayer, setFavorite } from './actions';
  import { chips } from './filters';
  import Sidebar from './components/Sidebar.svelte';
  import Grid from './components/Grid.svelte';
  import Groups from './components/Groups.svelte';
  import Detail from './components/Detail.svelte';
  import MoveDialog from './components/MoveDialog.svelte';
  import TrashDialog from './components/TrashDialog.svelte';
  import RenameDialog from './components/RenameDialog.svelte';
  import ConvertDialog from './components/ConvertDialog.svelte';
  import RolesDialog from './components/RolesDialog.svelte';
  import ContextMenu from './components/ContextMenu.svelte';
  import FilterPanel from './components/FilterPanel.svelte';
  import Osk from './components/Osk.svelte';
  import Help from './components/Help.svelte';
  import PerformerHeader from './components/PerformerHeader.svelte';
  import PerformerWall from './components/PerformerWall.svelte';
  import AnalyzeDialog from './components/AnalyzeDialog.svelte';
  import OrganizeDialog from './components/OrganizeDialog.svelte';
  import AutoDialog from './components/AutoDialog.svelte';
  import FacesView from './components/FacesView.svelte';
  import WhoDialog from './components/WhoDialog.svelte';

  let root = $state<HTMLElement | null>(null);
  let search = $state<HTMLInputElement | null>(null);
  let grid = $state<{ focusIndex: (i: number) => void; page: (dir: 1 | -1) => void; focusedIndex: () => number; zoomTo: (z: number) => void; zoomStep: (dir: 1 | -1) => void } | null>(null);
  // Dopo "riproduci" dalla Libreria il controller guida il player (con le sue scorciatoie).
  let padDrivesPlayer = $state(false);
  let playerMenu = $state(false);
  let toolsMenu = $state(false);
  const TOOLS: ['elements' | 'wizard' | 'autotag' | 'liborg' | 'classic', string, string][] = [
    ['elements', 'Elementi riconosciuti', 'Persone, luoghi, oggetti e collegamenti'],
    ['wizard', 'Analizza una cartella…', 'Volti, luoghi, oggetti e animali, anche nelle foto'],
    ['autotag', 'Tag automatici…', 'Etichette da nomi e contenuti'],
    ['liborg', 'Organizer passo passo…', 'Performer e tipologia, con ogni opzione'],
    ['classic', 'Organizer classico…', 'Foto, musica e altri file; istantanee per annullare'],
  ];
  function tool(t: (typeof TOOLS)[number][0]) { toolsMenu = false; ui.open = false; api.openTool(t); }
  // Elenco delle cartelle nelle finestre strette: chiuso, si apre sopra i video.
  let sideOpen = $state(false);
  const narrow = () => window.matchMedia('(max-width: 760px)').matches;

  const SORTS: [string, string][] = [
    ['added', 'Aggiunti'], ['name', 'Nome file'], ['title', 'Titolo'], ['duration', 'Durata'], ['size', 'Peso'],
    ['resolution', 'Risoluzione'], ['date', 'Data di uscita'], ['studio', 'Studio'], ['folder', 'Cartella'],
    ['played', 'Visti di recente'], ['plays', 'Più visti'], ['random', 'Casuale'],
  ];
  const GROUPS: [GroupBy, string][] = [
    ['none', 'Nessun gruppo'], ['category', 'Per categoria'], ['performer', 'Per performer'], ['studio', 'Per studio'],
    ['folder', 'Per cartella'], ['year', 'Per anno'], ['resolution', 'Per risoluzione'], ['duration', 'Per durata'], ['added', 'Per mese di aggiunta'],
  ];

  const hasSources = $derived(!!ui.facets && ui.facets.sources.length > 0);
  const scanning = $derived(Object.values(ui.jobs).some(j => j.id.startsWith('scan') && !j.finished));
  const active = $derived(chips(ui.filters, ui.facets));

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  function onSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { selection.clear(); reload(); }, 180);
  }

  async function addFolder() {
    try {
      const r = await api.bridge().addSource();
      if (!r || r.canceled) return;
      if (r.error) { toast('Non riesco ad aggiungere la cartella: ' + r.error); return; }
      await refreshFacets();
      if (!r.existed) {
        toast('Cartella aggiunta. Controlla come ho letto le sottocartelle, poi parte la scansione.');
        ui.dialog = { kind: 'roles', sourceId: r.id };
      } else {
        scan(r.id);
      }
    } catch (e) { toast((e as Error).message); }
  }

  async function scan(sourceId?: number) {
    try {
      setJob('scan', { label: 'Scansione', text: 'Avvio…', finished: false, error: undefined });
      await api.call('scan', sourceId ? { sourceId } : {});
    } catch (e) {
      setJob('scan', { error: (e as Error).message, finished: true });
    }
  }

  function close() { ui.open = false; }

  function played() {
    padDrivesPlayer = true;
    ui.open = false;
  }

  function startPlay(row: FileRow, playerId = 0, at = 0) {
    api.play(row, playerId, true, at);
    api.call('played', { id: row.id }).catch(() => {});
    played();
  }

  function focusedId(): number | null {
    const el = document.activeElement as HTMLElement | null;
    return el?.dataset.id ? +el.dataset.id : null;
  }

  function playFocused(playerId = 0) {
    const id = focusedId() ?? ui.detailId;
    const row = id != null ? findRow(id) : null;
    if (row) startPlay(row, playerId);
  }

  function menuAtFocus() {
    const el = document.activeElement as HTMLElement | null;
    const id = focusedId();
    if (!el || id == null) return;
    const r = el.getBoundingClientRect();
    openMenu({ clientX: r.left + r.width / 2, clientY: r.top + Math.min(r.height / 2, 120) }, id);
  }

  function back(): boolean {
    if (ui.menu) { ui.menu = null; return true; }
    if (ui.folderMenu) { ui.folderMenu = null; return true; }
    if (toolsMenu) { toolsMenu = false; return true; }
    if (playerMenu) { playerMenu = false; return true; }
    if (ui.dialog) { ui.dialog = null; return true; }
    if (sideOpen) { sideOpen = false; return true; }
    if (ui.detailId != null) { ui.detailId = null; return true; }
    if (ui.selectMode) { exitSelect(); return true; }
    if (ui.showFilters) { ui.showFilters = false; return true; }
    if (ui.q) { ui.q = ''; reload(); return true; }
    close();
    return true;
  }

  function toggleSelect() {
    if (ui.selectMode) exitSelect();
    else ui.selectMode = true;
  }
  function exitSelect() {
    ui.selectMode = false;
    selection.clear();
    playerMenu = false;
  }

  function onPad(b: PadButton) {
    if (!ui.open) {
      if (!padDrivesPlayer) return;
      switch (b) {
        case 'a': pressShortcut('playPause'); break;
        case 'left': pressShortcut('back10'); break;
        case 'right': pressShortcut('fwd10'); break;
        case 'up': pressShortcut('volUp'); break;
        case 'down': pressShortcut('volDown'); break;
        case 'rb': pressShortcut('next'); break;
        case 'lb': pressShortcut('prev'); break;
        case 'y': pressShortcut('fullscreen'); break;
        case 'x': pressShortcut('mute'); break;
        case 'b': case 'start': ui.open = true; break;
      }
      return;
    }
    if (!root) return;
    switch (b) {
      case 'up': case 'down': case 'left': case 'right': move(root, b); break;
      case 'a': (document.activeElement as HTMLElement | null)?.click(); break;
      case 'b': back(); break;
      case 'x': playFocused(0); break;
      case 'y': if (ui.menu) ui.menu = null; else menuAtFocus(); break;
      case 'lt': grid?.page(-1); break;
      case 'rt': grid?.page(1); break;
      case 'lb': sideOpen = narrow(); tick().then(() => { if (root) focusFirst(root, '.side [data-nav].active'); }); break;
      case 'rb': grid?.focusIndex(Math.max(0, grid.focusedIndex())); break;
      case 'back': ui.dialog = { kind: 'osk' }; break;
      case 'start': ui.dialog = ui.dialog?.kind === 'help' ? null : { kind: 'help' }; break;
    }
  }

  function onKey(e: KeyboardEvent) {
    if (!ui.open) return;
    // La Libreria copre il player: le scorciatoie del player non devono partire.
    e.stopImmediatePropagation();
    const t = e.target as HTMLElement;
    const typing = t && ((t.tagName === 'INPUT' && !/^(checkbox|range)$/.test((t as HTMLInputElement).type)) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    if (e.key === 'Escape') { e.preventDefault(); if (typing && t === search && ui.q) { ui.q = ''; reload(); } else back(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); search?.focus(); search?.select(); return; }
    if (typing) {
      if (t === search && (e.key === 'ArrowDown' || e.key === 'Enter')) { e.preventDefault(); grid?.focusIndex(0); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); ui.selectMode = true; selectAll(); return; }
    if (canZoom && (e.key === '+' || e.key === '=' || e.key === '-')) { e.preventDefault(); zoomStep(e.key === '-' ? -1 : 1); return; }
    if (e.key === '/') { e.preventDefault(); search?.focus(); return; }
    if (e.key === '?') { ui.dialog = { kind: 'help' }; return; }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); menuAtFocus(); return; }
    if (e.key === 'Delete') {
      e.preventDefault();
      const id = focusedId();
      if (selection.size) askTrash([...selection]); else if (id != null) askTrash([id]); else if (ui.detailId != null) askTrash([ui.detailId]);
      return;
    }
    const dirs: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    if (dirs[e.key] && root) { e.preventDefault(); move(root, dirs[e.key]); return; }
    if (e.key === 'PageDown') { e.preventDefault(); grid?.page(1); return; }
    if (e.key === 'PageUp') { e.preventDefault(); grid?.page(-1); return; }
    if (e.key === ' ' && t?.dataset.id) {
      e.preventDefault();
      const id = +t.dataset.id;
      ui.selectMode = true;
      selection.has(id) ? selection.delete(id) : selection.add(id);
      return;
    }
    if (e.key.toLowerCase() === 'p' && t?.dataset.id) { e.preventDefault(); playFocused(0); return; }
  }

  function toggleTv() {
    ui.tv = !ui.tv;
    persistUi();
    tick().then(() => root && focusFirst(activeLayer(root)));
  }
  function setView(v: 'grid' | 'list' | 'performers' | 'faces') { ui.view = v; persistUi(); }
  const left = (s: number) => (s < 60 ? 'meno di un minuto' : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1).replace('.', ',')} ore`);
  function facesText(d: any) {
    const o = { done: d.done || 0, total: d.total || 0, text: '' };
    if (d.phase === 'download') { const f = (d.done || 0) / 1e6; return { done: 0, total: 0, text: `Scarico il riconoscimento volti · ${d.name} · ${Math.round(f)} di ${Math.round((d.total || 0) / 1e6)} MB` }; }
    if (d.phase === 'start') o.text = 'Preparo i modelli';
    else if (d.phase === 'photos') o.text = 'Foto dei performer';
    else if (d.phase === 'match') o.text = 'Confronto i volti';
    else if (d.phase === 'groups') o.text = 'Raggruppo i volti senza nome';
    else o.text = `${d.phase === 'learn' ? 'Imparo dalle cartelle · ' : ''}${d.name ? api.cleanName(d.name) : ''}${d.eta ? ` · mancano ${left(d.eta)}` : ''}`;
    return o;
  }
  function setGroup(g: GroupBy) { ui.groupBy = g; persistUi(); }
  // Il cursore va per rapporti, non per pixel: ogni tratto cambia le anteprime della stessa proporzione.
  const zoomPos = $derived(Math.round((Math.log(ui.zoom / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN)) * 100));
  const canZoom = $derived(ui.view === 'grid' || ui.view === 'performers');
  function setZoom(z: number) {
    if (grid && ui.view === 'grid') { grid.zoomTo(z); return; }
    ui.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z)));
    persistUi();
  }
  function zoomStep(dir: 1 | -1) {
    if (grid && ui.view === 'grid') grid.zoomStep(dir);
    else setZoom(ui.zoom * (dir > 0 ? 1.25 : 0.8));
  }

  onMount(() => {
    const b = api.bridge();
    const offEvent = b.onEvent(({ event, data }) => {
      if (event === 'scan') {
        const label = 'Scansione ' + (data.name || '');
        if (data.phase === 'done') {
          const s = data.stats || {};
          setJob('scan', { label, text: `${s.total ?? 0} video · ${s.added ?? 0} nuovi · ${s.moved ?? 0} spostati · ${s.missing ?? 0} spariti`, finished: true });
          api.call('importLegacy', { sourceId: data.sourceId, ...api.legacyData() }).catch(() => {});
        } else {
          setJob('scan', { label, text: data.text || undefined, done: data.done, total: data.total, finished: false });
        }
      } else if (event === 'probe') {
        setJob('probe', { label: 'Leggo durata e risoluzione', done: data.done, total: data.total, finished: !!data.finished, text: data.finished ? 'fatto' : '' });
      } else if (event === 'convertJob') {
        if (data.finished) {
          const t = `${data.converted ?? 0} convertiti${data.skipped ? ` · ${data.skipped} già a posto` : ''}${data.failed?.length ? ` · ${data.failed.length} non riusciti` : ''}${data.stopped ? ' · fermata' : ''}`;
          setJob('convert', { label: 'Conversione', text: t, done: data.converted ?? 0, finished: true, error: undefined });
        } else {
          setJob('convert', { label: 'Conversione', text: data.name, done: data.index - 1, total: data.total, finished: false });
        }
      } else if (event === 'convert') {
        const j = ui.jobs.convert;
        if (j && !j.finished) setJob('convert', { text: `${(j.text || '').replace(/ · \d+%.*$/, '')} · ${data.pct}% (${data.enc})` });
      } else if (event === 'facesJob') {
        if (!data.finished) setJob('faces', { label: ui.jobs.faces?.label || 'Performer nei video', ...facesText(data), finished: false, error: undefined });
        // Se la pagina è stata ricaricata a lavoro in corso nessuno aspetta la fine: la riga si chiude da qui.
        else if (ui.jobs.faces && !ui.jobs.faces.finished) setJob('faces', { text: data.stopped ? 'Fermata' : 'Finita', error: data.error || undefined, finished: true });
      } else if (event === 'identifyJob') {
        // La finestra "Riorganizza" mostra da sé l'avanzamento.
        if (ui.dialog?.kind === 'organize' && !data.auto) return;
        const label = data.auto ? 'Video nuovi' : 'Scena e categoria';
        if (!data.finished) setJob('identify', { label, text: `${data.text || ''}${data.name ? ' · ' + api.cleanName(data.name) : ''}`, done: data.done, total: data.total, finished: false, error: undefined });
        else if (ui.jobs.identify && !ui.jobs.identify.finished) setJob('identify', { text: data.stopped ? 'Fermata' : 'Fatto', error: data.error || undefined, finished: true });
      } else if (event === 'auto') {
        if (!data.finished) return;
        if (data.error) { if (data.error !== 'fermata') toast('Analisi continua: ' + data.error + '. Riprovo più tardi.'); return; }
        const bits = [data.count === 1 ? '1 video nuovo' : `${data.count} video nuovi`];
        if (data.known) bits.push(`${data.known} riconosciuti`);
        if (data.moved) bits.push(`${data.moved} messi a posto`);
        if (data.toConfirm) bits.push(`${data.toConfirm} da confermare`);
        const snap = data.snapshot;
        toast(bits.join(' · '), data.toConfirm || !snap ? { label: 'Dettagli', run: () => (ui.dialog = { kind: 'auto' }) } : { label: 'Annulla', run: () => undoMove(snap) }, 20000);
      } else if (event === 'faces') {
        if (ui.detailId === data.id) ui.facesRev++;
      } else if (event === 'changed') {
        refreshFacets();
        reloadSoon(300);
      } else if (event === 'thumb') {
        const patch: Partial<FileRow> = { thumb: data.failed ? -1 : 1 };
        if (data.duration) patch.duration = data.duration;
        if (data.height) { patch.height = data.height; patch.width = data.width; }
        patchRow(data.id, patch);
      }
    });
    const offMove = b.onMove((m) => {
      if (m.type === 'done' && ui.jobs.move && !ui.jobs.move.finished) setJob('move', { text: `${m.moved ?? m.restored ?? 0} file`, finished: true, error: undefined });
      else if (m.type === 'progress') setJob('move', { label: ui.jobs.move?.label || 'Spostamento', done: m.current, total: m.total, text: m.file, finished: false });
    });
    const offPad = startGamepad(onPad, () => ui.open || padDrivesPlayer);
    window.addEventListener('keydown', onKey, true);
    refreshFacets().then(() => reload());
    return () => { offEvent(); offMove(); offPad(); window.removeEventListener('keydown', onKey, true); };
  });

  $effect(() => {
    if (ui.open) {
      padDrivesPlayer = false;
      document.body.classList.add('lib-open');
      refreshFacets();
      tick().then(() => { if (root && ui.tv) focusFirst(activeLayer(root)); });
    } else {
      document.body.classList.remove('lib-open');
      ui.menu = null;
    }
  });

  $effect(() => {
    // Quando cambia il filtro chiude la scheda del video aperta.
    void ui.filters;
    ui.detailId = null;
    sideOpen = false;
  });

  function removeChip(i: number) {
    ui.filters = active[i].remove(ui.filters);
    selection.clear();
    reload();
  }
</script>

{#if ui.open}
  <div class="lib-root" class:tv={ui.tv} bind:this={root} role="application" aria-label="Libreria">
    <header class="top">
      <button class="l-btn side-btn lead" class:hot={sideOpen} data-nav aria-expanded={sideOpen} onclick={() => (sideOpen = !sideOpen)}>Cartelle</button>
      <div class="search lead">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M10 4a6 6 0 1 0 3.7 10.7l4.8 4.8 1.4-1.4-4.8-4.8A6 6 0 0 0 10 4Zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/></svg>
        <input bind:this={search} bind:value={ui.q} oninput={onSearch} placeholder="Cerca titolo, performer, studio, tag…" data-nav spellcheck="false" />
        {#if ui.tv}<button class="l-btn ghost" data-nav onclick={() => (ui.dialog = { kind: 'osk' })}>Tastiera</button>{/if}
      </div>
      <button class="l-btn lead" class:hot={ui.showFilters || active.length > 0} data-nav onclick={() => (ui.showFilters = !ui.showFilters)}>Filtri{#if active.length}<span class="nb">{active.length}</span>{/if}</button>
      <select class="lead" value={ui.sort.by} onchange={(e) => setSort((e.currentTarget as HTMLSelectElement).value)} data-nav aria-label="Ordina per" title="Ordina per">
        {#each SORTS as [k, label] (k)}<option value={k}>{label}</option>{/each}
      </select>
      <button class="l-btn ghost icon lead" data-nav title={ui.sort.dir === 'asc' ? 'Crescente' : 'Decrescente'} onclick={() => setSort(ui.sort.by, ui.sort.dir === 'asc' ? 'desc' : 'asc')}>{ui.sort.dir === 'asc' ? '↑' : '↓'}</button>
      {#if ui.view !== 'performers' && ui.view !== 'faces'}
        <select value={ui.groupBy} onchange={(e) => setGroup((e.currentTarget as HTMLSelectElement).value as GroupBy)} data-nav aria-label="Raggruppa" title="Raggruppa">
          {#each GROUPS as [k, label] (k)}<option value={k}>{label}</option>{/each}
        </select>
      {/if}
      <div class="seg">
        <button data-nav class:on={ui.view === 'grid'} onclick={() => setView('grid')}>Griglia</button>
        <button data-nav class:on={ui.view === 'list'} onclick={() => setView('list')}>Elenco</button>
        <button data-nav class:on={ui.view === 'performers'} onclick={() => setView('performers')}>Performer</button>
        <button data-nav class:on={ui.view === 'faces'} onclick={() => setView('faces')}>Volti</button>
      </div>
      {#if canZoom}
        <div class="zoom" title="Dimensione delle anteprime (Ctrl + rotella, o due dita sul touchpad)">
          <button data-nav aria-label="Anteprime più piccole" onclick={() => zoomStep(-1)}>−</button>
          <input type="range" min="0" max="100" value={zoomPos} aria-label="Dimensione delle anteprime"
            oninput={(ev) => setZoom(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, +(ev.currentTarget as HTMLInputElement).value / 100))} />
          <button data-nav aria-label="Anteprime più grandi" onclick={() => zoomStep(1)}>+</button>
        </div>
      {/if}
      <span class="pm">
        <button class="l-btn ghost" data-nav aria-expanded={toolsMenu} onclick={() => (toolsMenu = !toolsMenu)}>Strumenti ▾</button>
        {#if toolsMenu}
          <button class="tools-veil" aria-label="Chiudi il menu" onclick={() => (toolsMenu = false)}></button>
          <span class="pm-list tools" data-nav-layer>
            <button data-nav onclick={() => { toolsMenu = false; ui.dialog = { kind: 'auto' }; }}><b>Analisi continua…</b><small>Video nuovi riconosciuti e messi a posto da soli</small></button>
            {#each TOOLS as [k, label, sub] (k)}<button data-nav onclick={() => tool(k)}><b>{label}</b><small>{sub}</small></button>{/each}
            <button data-nav onclick={() => { toolsMenu = false; toggleTv(); }}><b>{ui.tv ? '✓ ' : ''}Modalità TV</b><small>Caratteri grandi, comandi da controller</small></button>
            <button data-nav onclick={() => { toolsMenu = false; ui.dialog = { kind: 'help' }; }}><b>Comandi</b><small>Tastiera, mouse e controller</small></button>
          </span>
        {/if}
      </span>
      <button class="l-btn ghost icon close lead" data-nav onclick={close} title="Chiudi la Libreria (Esc)">✕</button>
    </header>

    <div class="body" class:side-open={sideOpen}>
      {#if sideOpen}<button class="side-veil" aria-label="Chiudi l'elenco delle cartelle" onclick={() => (sideOpen = false)}></button>{/if}
      <Sidebar onAddFolder={addFolder} onScan={scan} />
      <main class="main">
        {#if !ui.facets}
          <div class="empty l-muted">Apro il catalogo…</div>
        {:else if !hasSources}
          <div class="empty">
            <div class="empty-title">La tua Libreria è vuota</div>
            <p class="l-muted">Aggiungi la cartella dei video: leggo tutte le sottocartelle, riconosco le tipologie e i performer dalle cartelle che hai già, e uso le impronte calcolate dall'Organizer.</p>
            <button class="l-btn primary" data-nav onclick={addFolder}>Aggiungi una cartella</button>
          </div>
        {:else}
          {#if ui.view === 'faces'}<FacesView onPlay={startPlay} />{:else}
          {#if ui.filters.performerId && ui.view !== 'performers'}<PerformerHeader id={ui.filters.performerId} />{/if}
          {#if ui.showFilters}<FilterPanel />{/if}
          <div class="bar">
            <span class="count">{ui.total.toLocaleString('it-IT')} video</span>
            {#each active as c, i (c.label + i)}
              <button class="l-chip on" data-nav onclick={() => removeChip(i)} title="Togli questo filtro">{c.label} ✕</button>
            {/each}
            <span class="spacer"></span>
            {#if ui.selectMode}
              <span class="sel">{selection.size} selezionati</span>
              <button class="l-btn ghost" data-nav onclick={selectAll}>Tutti</button>
                <span class="pm">
                  <button class="l-btn" data-nav disabled={!selection.size} onclick={() => (playerMenu = !playerMenu)}>Invia al player ▾</button>
                  {#if playerMenu}
                    <span class="pm-list" data-nav-layer>
                      {#each [0, 1, 2, 3] as p (p)}
                        <button data-nav onclick={() => { playerMenu = false; sendToPlayer([...selection], p, played); }}>Player {p + 1}</button>
                      {/each}
                    </span>
                  {/if}
                </span>
                <button class="l-btn" data-nav disabled={!selection.size} onclick={() => askAnalyze([...selection])}>Analizza…</button>
                <button class="l-btn" data-nav disabled={!selection.size} onclick={() => askOrganize([...selection])} title="Trova la cartella giusta per questi video">Riorganizza…</button>
                <button class="l-btn" data-nav disabled={!selection.size} onclick={() => askMove([...selection])}>Sposta…</button>
                <button class="l-btn" data-nav disabled={!selection.size} onclick={() => askRename([...selection])}>Rinomina…</button>
                <button class="l-btn" data-nav disabled={!selection.size} onclick={() => askConvert([...selection])}>Converti…</button>
                <button class="l-btn" data-nav disabled={!selection.size} onclick={() => setFavorite([...selection], true).then(() => toast('Aggiunti ai preferiti'))}>Preferiti</button>
                <button class="l-btn bad" data-nav disabled={!selection.size} onclick={() => askTrash([...selection])}>Elimina…</button>
                <button class="l-btn ghost" data-nav disabled={!selection.size} onclick={() => selection.clear()}>Deseleziona</button>
              <button class="l-btn primary" data-nav onclick={exitSelect}>Fine</button>
            {:else}
              <button class="l-btn ghost" data-nav onclick={() => askAnalyze([])} disabled={!ui.total} title="Scena, categoria e performer di tutti i video che vedi">Analizza…</button>
              <button class="l-btn ghost" data-nav onclick={() => askOrganize([])} disabled={!ui.total} title="Porta i video da smistare che vedi nelle cartelle giuste">Riorganizza…</button>
              <button class="l-btn ghost" data-nav onclick={() => askRename([], 'view')} disabled={!ui.total} title="Rinomina tutti i video che vedi, una cartella o tutta la Libreria">Rinomina…</button>
              <button class="l-btn" data-nav onclick={toggleSelect} disabled={!ui.total} title="Modalità selezione: il clic spunta i video">Seleziona</button>
            {/if}
          </div>
          {#if ui.error}<div class="err">{ui.error}</div>{/if}
          {#if ui.view === 'performers'}
            <PerformerWall />
          {:else if ui.groupBy !== 'none'}
            <Groups onPlay={startPlay} />
          {:else}
            <Grid bind:this={grid} onPlay={startPlay} />
          {/if}
          {/if}
        {/if}
      </main>
      {#if ui.detailId != null}<Detail id={ui.detailId} onPlay={startPlay} />{/if}
    </div>

    {#if Object.keys(ui.jobs).length}
      <footer class="jobs">
        {#each Object.values(ui.jobs) as j (j.id)}
          <div class="job" class:done={j.finished} class:bad={!!j.error}>
            <span class="job-label">{j.label}</span>
            {#if j.total}<span class="job-bar"><i style:width={`${Math.min(100, ((j.done || 0) / j.total) * 100)}%`}></i></span>{/if}
            <span class="job-text">{j.error || j.text || ''}{#if j.total && !j.finished} · {j.done || 0}/{j.total}{/if}</span>
            {#if j.id === 'convert' && !j.finished}<button class="l-btn ghost" data-nav onclick={() => api.bridge().convertCancel()}>Ferma</button>{/if}
            {#if j.id === 'identify' && !j.finished}<button class="l-btn ghost" data-nav onclick={() => api.bridge().identifyCancel()}>Ferma</button>{/if}
            {#if j.id === 'faces' && !j.finished}<button class="l-btn ghost" data-nav onclick={() => api.bridge().facesCancel()}>Ferma</button>{/if}
          </div>
        {/each}
        {#if scanning}<span class="l-muted">La Libreria resta utilizzabile durante la scansione.</span>{/if}
      </footer>
    {/if}

    {#if ui.dialog?.kind === 'move'}<MoveDialog ids={ui.dialog.ids} />{/if}
    {#if ui.dialog?.kind === 'trash'}<TrashDialog ids={ui.dialog.ids} />{/if}
    {#if ui.dialog?.kind === 'rename'}<RenameDialog ids={ui.dialog.ids} scope={ui.dialog.scope} sourceId={ui.dialog.sourceId ?? null} folder={ui.dialog.folder || ''} />{/if}
    {#if ui.dialog?.kind === 'convert'}<ConvertDialog ids={ui.dialog.ids} />{/if}
    {#if ui.dialog?.kind === 'analyze'}<AnalyzeDialog ids={ui.dialog.ids} filters={ui.dialog.filters} />{/if}
    {#if ui.dialog?.kind === 'organize'}<OrganizeDialog ids={ui.dialog.ids} filters={ui.dialog.filters} title={ui.dialog.title} />{/if}
    {#if ui.dialog?.kind === 'auto'}<AutoDialog />{/if}
    {#if ui.dialog?.kind === 'who'}<WhoDialog faceIds={ui.dialog.faceIds} imgs={ui.dialog.imgs} candidates={ui.dialog.candidates} />{/if}
    {#if ui.dialog?.kind === 'roles'}<RolesDialog sourceId={ui.dialog.sourceId} onSaved={(id) => scan(id)} />{/if}
    {#if ui.dialog?.kind === 'osk'}<Osk />{/if}
    {#if ui.dialog?.kind === 'help'}<Help />{/if}
    {#if ui.menu}<ContextMenu onPlayed={played} />{/if}

    <div class="toasts">
      {#each ui.toasts as t (t.id)}
        <div class="toast">
          <span>{t.text}</span>
          {#if t.action}<button class="l-btn" data-nav onclick={() => { t.action?.run(); ui.toasts = ui.toasts.filter(x => x.id !== t.id); }}>{t.action.label}</button>{/if}
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px; background: var(--l-bg); }
  .search {
    flex: 1 1 110px;
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 560px;
    background: var(--l-surface);
    border-radius: var(--l-r2);
    padding: 0 6px 0 12px;
    color: var(--l-text-3);
  }
  .search input { flex: 1; min-width: 0; background: transparent; border: 0; padding: 9px 0; }
  .search input:focus { border: 0; outline: none; }
  .search:focus-within { box-shadow: 0 0 0 2px var(--l-accent); }
  .top select { width: auto; flex: none; }
  .seg { display: flex; background: var(--l-surface); border-radius: var(--l-r1); padding: 2px; }
  .seg button { padding: 5px 10px; color: var(--l-text-2); }
  .seg button.on { background: var(--l-raise); color: var(--l-text); }
  .zoom { display: flex; align-items: center; gap: 2px; background: var(--l-surface); border-radius: var(--l-r1); padding: 2px; }
  .zoom button { width: 26px; height: 27px; color: var(--l-text-2); font-size: var(--l-fs3); line-height: 1; }
  .zoom button:hover { background: var(--l-raise); color: var(--l-text); }
  .zoom input { width: 84px; padding: 0; border: 0; background: transparent; accent-color: var(--l-accent); cursor: pointer; }
  .icon { width: 32px; justify-content: center; padding: 6px 0; }
  .on { color: var(--l-accent) !important; }
  .hot { color: var(--l-accent); }
  .nb { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--l-accent); color: #fff; font-size: var(--l-fs1); display: inline-grid; place-items: center; }
  .close { margin-left: 4px; }
  .body { flex: 1; display: flex; min-height: 0; position: relative; }
  .side-btn, .side-veil { display: none; }
  /* Finestra stretta (layout di ancoraggio): la scheda del video e poi anche l'elenco
     delle cartelle si aprono sopra i video invece di togliere loro spazio. */
  @media (max-width: 1100px) {
    .close { margin-left: auto; }
    .body :global(.detail) { position: absolute; top: 0; right: 0; bottom: 0; z-index: 12; max-width: 100%; box-shadow: var(--l-shadow); }
  }
  @media (max-width: 760px) {
    .top > :not(.lead) { order: 1; }
    .side-btn { display: inline-flex; }
    .body :global(.side) { display: none; }
    .body.side-open :global(.side) { display: block; position: absolute; top: 0; left: 0; bottom: 0; z-index: 14; max-width: 86%; background: var(--l-bg); box-shadow: var(--l-shadow); }
    .side-veil { display: block; position: absolute; inset: 0; z-index: 13; border: 0; background: rgba(0, 0, 0, .45); }
  }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .bar { display: flex; align-items: center; gap: 6px; padding: 4px 16px 10px; flex-wrap: wrap; min-height: 42px; }
  .count { font-weight: 600; margin-right: 6px; }
  .spacer { flex: 1; }
  .sel { color: var(--l-text-2); margin-right: 4px; min-width: 122px; font-variant-numeric: tabular-nums; }
  .bad { color: var(--l-bad); }
  .pm { position: relative; }
  .pm-list { position: absolute; top: 110%; left: 0; z-index: 15; display: flex; flex-direction: column; background: var(--l-raise); box-shadow: var(--l-shadow); border-radius: var(--l-r1); padding: 4px; min-width: 130px; }
  .pm-list button { text-align: left; padding: 6px 10px; }
  .pm-list button:hover { background: var(--l-hover); }
  .tools { right: 0; left: auto; min-width: 270px; }
  .tools button { display: flex; flex-direction: column; gap: 1px; }
  .tools b { font-weight: 500; }
  .tools small { color: var(--l-text-3); font-size: var(--l-fs1); }
  .tools-veil { position: fixed; inset: 0; z-index: 14; border: 0; cursor: default !important; }
  .err { margin: 0 16px 8px; color: var(--l-bad); font-size: var(--l-fs1); }
  .empty { margin: auto; max-width: 460px; text-align: center; display: flex; flex-direction: column; gap: 12px; align-items: center; }
  .empty-title { font-size: var(--l-fs4); font-weight: 600; }
  .jobs { display: flex; gap: 18px; align-items: center; padding: 8px 16px; background: var(--l-surface); font-size: var(--l-fs1); flex-wrap: wrap; }
  .job { display: flex; align-items: center; gap: 8px; }
  .job-label { font-weight: 600; }
  .job-bar { width: 140px; height: 4px; background: var(--l-raise); border-radius: 4px; overflow: hidden; }
  .job-bar i { display: block; height: 100%; background: var(--l-accent); }
  .job.done .job-bar i { background: var(--l-ok); }
  .job.bad { color: var(--l-bad); }
  .job-text { color: var(--l-text-2); }
  .toasts { position: absolute; bottom: 48px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; gap: 8px; z-index: 50; }
  .toast { display: flex; align-items: center; gap: 12px; background: var(--l-raise); box-shadow: var(--l-shadow); padding: 10px 14px; border-radius: var(--l-r2); }
</style>
