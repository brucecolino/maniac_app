import { mount } from 'svelte';
import App from './App.svelte';
import './theme.css';
import { ui } from './state.svelte';

let mounted = false;

// La Libreria sta sotto la barra del titolo di Maniac: menu, riduci a icona,
// ingrandisci e chiudi restano sempre visibili e usabili.
function placeBelowTitlebar() {
  const tb = document.querySelector<HTMLElement>('.tb');
  const r = tb ? tb.getBoundingClientRect() : null;
  const top = r && r.height > 0 ? Math.max(0, Math.round(r.bottom)) : 0;
  document.documentElement.style.setProperty('--lib-top', top + 'px');
}

function ensure() {
  if (mounted) return;
  const host = document.createElement('div');
  host.id = 'maniacLibrary';
  document.body.appendChild(host);
  mount(App, { target: host });
  mounted = true;
  const tb = document.querySelector<HTMLElement>('.tb');
  window.addEventListener('resize', placeBelowTitlebar);
  if (tb) {
    new ResizeObserver(placeBelowTitlebar).observe(tb);
    // Un'altra voce del menu (File, Impostazioni, Esplora, multi-player…) lascia la Libreria.
    tb.addEventListener('mousedown', (e) => {
      if (!ui.open) return;
      const t = e.target as HTMLElement;
      if (t.closest('.wctrl, #btnTheme, #mbLibrary')) return;
      // Menu "Altre voci" delle finestre strette: lo lascia solo scegliendo una voce.
      if (t.closest('#tbMore') && !t.closest('.dd-item:not([data-keep])')) return;
      if (t.closest('.mb, .ib')) ui.open = false;
    }, true);
  }
}

export function open() {
  ensure();
  placeBelowTitlebar();
  ui.open = true;
}

export function close() {
  ui.open = false;
}

export function toggle() {
  if (ui.open) close(); else open();
}

export function isOpen() {
  return ui.open;
}
