<script lang="ts">
  import { ui } from '../state.svelte';
</script>

<div class="veil" role="presentation" onclick={() => (ui.dialog = null)}>
  <div class="dlg" data-nav-layer role="dialog" aria-label="Comandi">
    <div class="cols">
      <section>
        <div class="l-label">Tastiera</div>
        <dl>
          <dt>Frecce</dt><dd>Muoversi fra card e menu</dd>
          <dt>Invio</dt><dd>Apre la scheda del video</dd>
          <dt>Doppio clic · P</dt><dd>Riproduce nel player</dd>
          <dt>Clic destro · Menu · Maiusc+F10</dt><dd>Menu del video: player 1–4, cartella, sposta, elimina</dd>
          <dt>Seleziona</dt><dd>Modalità selezione: il clic spunta i video</dd>
          <dt>Spazio</dt><dd>Spunta il video (entra in modalità selezione)</dd>
          <dt>Trascina</dt><dd>In modalità selezione spunta tutti i video su cui passi</dd>
          <dt>Maiusc+clic</dt><dd>Spunta un intervallo</dd>
          <dt>Ctrl+A</dt><dd>Seleziona tutti i risultati</dd>
          <dt>Canc</dt><dd>Elimina (chiede conferma, va nel Cestino)</dd>
          <dt>Ctrl+rotella · + −</dt><dd>Anteprime più grandi o più piccole, fino al mosaico</dd>
          <dt>Ctrl+F · /</dt><dd>Cerca</dd>
          <dt>Pag↑ Pag↓</dt><dd>Pagina precedente / successiva</dd>
          <dt>Esc</dt><dd>Indietro, poi chiude la Libreria</dd>
        </dl>
      </section>
      <section>
        <div class="l-label">Controller</div>
        <dl>
          <dt>Croce · stick</dt><dd>Muoversi</dd>
          <dt>A</dt><dd>Apre</dd>
          <dt>B</dt><dd>Indietro</dd>
          <dt>X</dt><dd>Riproduce</dd>
          <dt>Y</dt><dd>Menu del video</dd>
          <dt>LB · RB</dt><dd>Barra laterale · griglia</dd>
          <dt>LT · RT</dt><dd>Pagina su · giù</dd>
          <dt>View</dt><dd>Tastiera a schermo</dd>
          <dt>Menu</dt><dd>Questa guida</dd>
        </dl>
        <div class="l-label sub">Nel player, dopo "riproduci"</div>
        <dl>
          <dt>A</dt><dd>Play / pausa</dd>
          <dt>← →</dt><dd>Indietro / avanti 10 s</dd>
          <dt>↑ ↓</dt><dd>Volume</dd>
          <dt>LB · RB</dt><dd>Video precedente / successivo</dd>
          <dt>Y · X</dt><dd>Schermo intero · muto</dd>
          <dt>B</dt><dd>Torna alla Libreria</dd>
        </dl>
      </section>
    </div>
  </div>
</div>

<style>
  .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; z-index: 25; }
  .dlg { background: var(--l-surface); border-radius: var(--l-r2); box-shadow: var(--l-shadow); padding: 20px 24px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 10px 0 0; }
  dt { color: var(--l-text); font-family: var(--l-mono); font-size: var(--l-fs1); white-space: nowrap; }
  dd { margin: 0; color: var(--l-text-2); }
  .sub { margin-top: 18px; }
</style>
