// Navigazione spaziale (frecce e controller) e lettura del gamepad.
// Gli elementi navigabili hanno l'attributo data-nav; un livello in primo piano
// (dialogo, tastiera a schermo, scheda) ha data-nav-layer e cattura il focus.

export type Dir = 'up' | 'down' | 'left' | 'right';

function visible(el: HTMLElement) {
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function activeLayer(root: HTMLElement): HTMLElement {
  const layers = Array.from(root.querySelectorAll<HTMLElement>('[data-nav-layer]')).filter(visible);
  return layers.length ? layers[layers.length - 1] : root;
}

export function focusables(scope: HTMLElement): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>('[data-nav]')).filter(el => visible(el) && !(el as HTMLButtonElement).disabled);
}

export function focusFirst(scope: HTMLElement, selector?: string) {
  const list = focusables(scope);
  const el = (selector && scope.querySelector<HTMLElement>(selector)) || list[0];
  if (el) { el.focus({ preventScroll: false }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

export function move(root: HTMLElement, dir: Dir): boolean {
  const scope = activeLayer(root);
  const list = focusables(scope);
  if (!list.length) return false;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !scope.contains(cur) || !cur.hasAttribute('data-nav')) { focusFirst(scope); return true; }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    let main: number, cross: number;
    switch (dir) {
      case 'right': if (b.left < a.right - 2 && dx <= 4) continue; main = dx; cross = Math.abs(dy); break;
      case 'left': if (b.right > a.left + 2 && dx >= -4) continue; main = -dx; cross = Math.abs(dy); break;
      case 'down': if (b.top < a.bottom - 2 && dy <= 4) continue; main = dy; cross = Math.abs(dx); break;
      default: if (b.bottom > a.top + 2 && dy >= -4) continue; main = -dy; cross = Math.abs(dx); break;
    }
    if (main <= 0) continue;
    // Preferisce gli elementi allineati: la distanza laterale pesa il doppio.
    const overlap = dir === 'left' || dir === 'right'
      ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const score = main + cross * (overlap > 0 ? 0.3 : 2);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (!best) return false;
  best.focus({ preventScroll: true });
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

// ─── gamepad ───
export type PadButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'back' | 'start' | Dir;
const BUTTONS: Record<number, PadButton> = {
  0: 'a', 1: 'b', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 8: 'back', 9: 'start',
  12: 'up', 13: 'down', 14: 'left', 15: 'right',
};
const REPEATABLE = new Set<PadButton>(['up', 'down', 'left', 'right', 'lt', 'rt']);

export function startGamepad(onPress: (b: PadButton) => void, active: () => boolean): () => void {
  let raf = 0;
  const held = new Map<PadButton, number>();
  let stop = false;
  const loop = (t: number) => {
    if (stop) return;
    raf = requestAnimationFrame(loop);
    if (!active()) { held.clear(); return; }
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const now = new Set<PadButton>();
    for (const p of pads) {
      if (!p || !p.connected) continue;
      p.buttons.forEach((b, i) => { const n = BUTTONS[i]; if (n && (b.pressed || b.value > 0.5)) now.add(n); });
      const [x = 0, y = 0] = p.axes;
      if (x < -0.55) now.add('left'); else if (x > 0.55) now.add('right');
      if (y < -0.55) now.add('up'); else if (y > 0.55) now.add('down');
    }
    for (const b of now) {
      const since = held.get(b);
      if (since === undefined) { held.set(b, t); onPress(b); }
      else if (REPEATABLE.has(b) && t - since > 380) { held.set(b, t - 380 + 95); onPress(b); }
    }
    for (const b of [...held.keys()]) if (!now.has(b)) held.delete(b);
  };
  const onConnect = () => { if (!raf) raf = requestAnimationFrame(loop); };
  window.addEventListener('gamepadconnected', onConnect);
  raf = requestAnimationFrame(loop);
  return () => { stop = true; cancelAnimationFrame(raf); window.removeEventListener('gamepadconnected', onConnect); };
}

// Nel player il controller non cambia nulla del player: preme le stesse
// scorciatoie da tastiera che l'utente ha impostato in Maniac.
const DEFAULT_KEYS: Record<string, string> = {
  playPause: 'Space', fwd10: 'ArrowRight', back10: 'ArrowLeft', volUp: 'Ctrl+ArrowUp', volDown: 'Ctrl+ArrowDown',
  next: 'PageDown', prev: 'PageUp', fullscreen: 'f', mute: 'm',
};
export function pressShortcut(name: string) {
  const S = (window as any).maniacHost?.S;
  const spec: string = (S && S.shortcuts && S.shortcuts[name]) || DEFAULT_KEYS[name];
  if (!spec) return;
  const parts = spec.split('+');
  const key = parts.pop() || '';
  const mods = new Set(parts.map(p => p.toLowerCase()));
  const k = key === 'Space' ? ' ' : key;
  const code = key === 'Space' ? 'Space' : key.length === 1 ? 'Key' + key.toUpperCase() : key;
  const ev = new KeyboardEvent('keydown', {
    key: k, code, bubbles: true, cancelable: true,
    ctrlKey: mods.has('ctrl'), shiftKey: mods.has('shift'), altKey: mods.has('alt'),
  });
  (document.activeElement && document.activeElement !== document.body ? document.activeElement : document).dispatchEvent(ev);
}
