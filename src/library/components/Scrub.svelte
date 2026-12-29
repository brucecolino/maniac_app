<script lang="ts" module>
  // File che Chromium non riesce ad aprire: per loro si usa la striscia di fotogrammi.
  const badVideo = new Set<number>();
  const spriteOk = new Set<number>();
  const PLAYABLE = /\.(mp4|m4v|webm|mov|mkv|ogv)$/i;
  export const SPRITE_FRAMES = 16;

  export function fileUrl(p: string): string {
    const parts = p.replace(/\\/g, '/').split('/');
    const drive = parts.shift() || '';
    return 'file:///' + drive + '/' + parts.map(encodeURIComponent).join('/');
  }
</script>

<script lang="ts">
  import * as api from '../api';

  interface Row { id: number; oshash: string | null; path: string; name: string; duration: number | null; thumb: number }
  // `large`: anteprima mostrata molto grande, si usa un fotogramma a risoluzione piena.
  let { row, big = false, large = false }: { row: Row; big?: boolean; large?: boolean } = $props();

  let hovering = $state(false);
  let scrubbing = $state(false);
  let ratio = $state(0);
  let video = $state<HTMLVideoElement | null>(null);
  let frameReady = $state(false);
  let sprite = $state(false);
  let videoFailed = $state(false);
  let videoDur = $state(0);
  let seeking = false;
  let pending: number | null = null;
  let spriteAsked = false;

  // La stessa card può ricevere un altro video quando la griglia scorre o si riordina.
  let shownId = -1;
  $effect.pre(() => {
    const id = row.id;
    if (id === shownId) return;
    shownId = id;
    sprite = spriteOk.has(id);
    videoFailed = badVideo.has(id);
    videoDur = 0;
    spriteAsked = false;
    frameReady = false;
    scrubbing = false;
  });

  let sharp = $state(0);
  $effect(() => {
    const id = row.id;
    if (!large || row.thumb !== 1 || sharp === id) return;
    api.call<{ ok: boolean }>('bigThumb', { id }).then((r) => { if (r.ok && row.id === id) sharp = id; }).catch(() => {});
  });

  const useVideo = $derived(PLAYABLE.test(row.name) && !videoFailed);
  const duration = $derived(videoDur || row.duration || 0);
  const t = $derived(ratio * duration);
  const frame = $derived(Math.min(SPRITE_FRAMES - 1, Math.floor(ratio * SPRITE_FRAMES)));

  async function askSprite() {
    if (spriteAsked || sprite) return;
    spriteAsked = true;
    try {
      const r = await api.call<{ ok: boolean }>('sprite', { id: row.id });
      if (r.ok) { spriteOk.add(row.id); sprite = true; }
    } catch {}
  }

  function seekVideo(time: number) {
    if (!video || video.readyState < 1) { pending = time; return; }
    if (seeking) { pending = time; return; }
    seeking = true;
    try { video.currentTime = Math.max(0, Math.min(time, (video.duration || time) - 0.2)); } catch { seeking = false; }
  }

  function onMove(e: MouseEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    scrubbing = true;
    if (useVideo) seekVideo(ratio * (video?.duration || row.duration || 0));
    else askSprite();
  }

  function onLeaveBar() {
    scrubbing = false;
    frameReady = false;
    pending = null;
    seeking = false;
  }

  function onMeta() {
    if (!video) return;
    videoDur = video.duration || 0;
    const target = pending != null ? pending : ratio * videoDur;
    pending = null;
    seekVideo(target);
  }

  function onSeeked() {
    frameReady = true;
    seeking = false;
    if (pending != null && video && Math.abs(pending - video.currentTime) > 0.1) {
      const p = pending;
      pending = null;
      seekVideo(p);
    } else pending = null;
  }

  function onError() {
    badVideo.add(row.id);
    videoFailed = true;
    frameReady = false;
    askSprite();
  }
</script>

<span
  class="scrub"
  class:big
  class:scrubbing
  role="presentation"
  onmouseenter={() => (hovering = true)}
  onmouseleave={() => { hovering = false; onLeaveBar(); }}
>
  {#if row.thumb === 1}
    <img src={api.thumbUrl(row.oshash, large && sharp === row.id ? 'l' : 't')} alt="" loading="lazy" decoding="async" draggable="false" />
  {:else}
    <span class="noimg">{row.thumb === -1 ? 'Anteprima non disponibile' : ''}</span>
  {/if}

  {#if scrubbing && useVideo}
    <video
      bind:this={video}
      class:show={frameReady}
      src={fileUrl(row.path)}
      muted
      preload="metadata"
      playsinline
      disablepictureinpicture
      onloadedmetadata={onMeta}
      onseeked={onSeeked}
      onerror={onError}
    ></video>
  {:else if scrubbing && sprite}
    <span
      class="sprite"
      style:background-image={`url("${api.thumbUrl(row.oshash, 's')}")`}
      style:background-position={`${(frame / (SPRITE_FRAMES - 1)) * 100}% 0`}
    ></span>
  {/if}

  {#if hovering && duration}
    <span class="zone" role="presentation" onmousemove={onMove} onmouseleave={onLeaveBar}>
      <span class="track">
        <i class="fill" style:width={`${ratio * 100}%`} class:on={scrubbing}></i>
      </span>
      {#if scrubbing}
        <span class="time" style:left={`${ratio * 100}%`}>{api.fmtDuration(t) || '0:00'}</span>
      {/if}
    </span>
  {/if}
</span>

<style>
  .scrub { position: absolute; inset: 0; display: block; overflow: hidden; }
  img, video, .sprite { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
  video { opacity: 0; background: #000; object-fit: contain; }
  video.show { opacity: 1; }
  .sprite { background-size: 1600% 100%; background-repeat: no-repeat; background-color: #000; }
  .noimg { position: absolute; inset: 0; display: grid; place-items: center; font-size: var(--l-fs1); color: var(--l-text-3); }
  /* Zona sensibile: la fascia bassa dell'anteprima, con la barra in fondo. */
  .zone { position: absolute; left: 0; right: 0; bottom: 0; height: 42%; cursor: ew-resize; z-index: 2; }
  .big .zone { height: 30%; }
  .track { position: absolute; left: 8px; right: 8px; bottom: 8px; height: 4px; border-radius: 4px; background: rgba(255, 255, 255, 0.28); overflow: hidden; }
  .big .track { height: 6px; bottom: 12px; left: 12px; right: 12px; }
  .fill { display: block; height: 100%; width: 0; background: rgba(255, 255, 255, 0.6); }
  .fill.on { background: var(--l-accent); }
  .time {
    position: absolute;
    bottom: 18px;
    transform: translateX(-50%);
    background: rgba(0, 0, 0, 0.78);
    color: #fff;
    font: 500 var(--l-fs1) / 1 var(--l-mono);
    padding: 4px 6px;
    border-radius: 4px;
    pointer-events: none;
    white-space: nowrap;
  }
  .big .time { bottom: 26px; }
</style>
