# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install         # bootstrap node_modules (Electron + webtorrent)
npm start           # launch app (Electron main → loads src/index.html)
npm run dev         # same with --dev flag
npm run build       # build NSIS installer → dist/Maniac Setup x.x.x.exe
```

The Python venv `venv311/` is bundled (extraResource) and required for AI features. Diagnose with:

```bash
"venv311/Scripts/python.exe" python/bootstrap.py --check     # JSON status of every module + ML weight
```

There is **no test runner**. Smoke tests for the Python pipeline live at `python/test_*_smoke.py`.

After editing the renderer, **always verify the inline `<script>` parses** — one syntax error blanks the whole UI:

```bash
node -e "const fs=require('fs');const m=fs.readFileSync('src/index.html','utf8').match(/<script>([\s\S]*?)<\/script>/);try{new Function(m[1]);console.log('JS OK')}catch(e){console.log('ERR:',e.message)}"
```

`main.js`/`preload.js`/`py-bridge.js` are also pure CommonJS — `node --check <file>` works for syntax-only validation.

## Architecture

### Three-tier process model

```
┌──────────── renderer (src/index.html) ────────────┐
│  ONE 10k-line HTML file with inline <script>       │
│  Global state object  S  · re-rendered by          │
│  renderPanel() → render<Panel>() helpers           │
│  Calls IPC via window.maniac.*                     │
└────────────────────────┬───────────────────────────┘
                         │ contextBridge (preload.js)
┌────────────────────────▼───────────────────────────┐
│  main.js (Electron main process)                   │
│  ipcMain.handle('<scope>:<action>', …) surface     │
│  Spawns Python sidecars via py-bridge.js           │
│  Hidden BrowserWindow for SC anti-bot warmup       │
└────────────────────────┬───────────────────────────┘
                         │ child_process.spawn
┌────────────────────────▼───────────────────────────┐
│  python/  (venv311 sidecar)                        │
│  analyze.py · subtitles.py · organizer.py          │
│  sc_search.py · sc_domain.py · facedb.py           │
│  entitydb.py · musicid.py                          │
│  Workers emit JSONL on stdout (one event per line) │
└────────────────────────────────────────────────────┘
```

### Multiple instances (max 4)

- The first process holds Electron's single-instance lock (instance 1, the primary): it receives magnet/URL launches, watches the clipboard, owns the tray, Smart Library watchers and yt-dlp self-update. Launching Maniac again without a payload starts an extra instance 2-4 (`_instance` at the top of `main.js`): slot claimed via `userData/instances/slot-N.pid` (PID liveness, `wx` to avoid races), `app.setPath('sessionData', instances/N/session)` because Chromium's LevelDB/cookies can't be shared, and its own `instances/N/maniac-config.json`. On first creation both are seeded from the primary (Local Storage, `Partitions/maniac-x`, config) and the copied download list is dropped. Extras never watch the clipboard and don't run auto-organize. With 4 running, a new launch focuses the primary. Renderer: `window.maniac.instance()` → `{n,max,fresh}`, badge `#instBadge`.

### Renderer (`src/index.html`)

Everything is a single HTML file with one `<script>` block (~9k lines of JS).

- **Global state**: a single `S` object (~line 1080) holds players, panels, settings, tags, AI history. Treat all panel state mutations as "set value, then call `renderPanel()`".
- **Render entry point**: `renderPanel()` switches on `S.panel` ('file', 'playlist', 'ai', 'downloader', 'settings', 'webcam', 'audioin', 'subtitles', 'info') and dispatches to dedicated `render<Name>()` functions.
- **Persistence**: `saveConfig()` / `loadConfig()` (~line 9020) serialise `S` slice → `config-load`/`config-save` IPC → `%APPDATA%/maniac-player/maniac-config.json`. When you add a new persistent field, **add it to BOTH** save and load.
- **Reusable UI helpers** (defined near the top of the script): `iconBtn`, `pchipBtn`, `viewModeCycleBtn`, `elementSelector`, `mediaOptionsCtx`, `tagOptionsCtx`, `panelPlayerBtn`, `panelCloseBtn`, `renderSearchBar`, `renderPlayerCycleBtn`. New panels should compose these for visual consistency.
- **Standard panel header**: `[panelPlayerBtn (in #spMulti)] [search flex:1] [elementSelector] [viewModeCycleBtn] [hideListEye] [hideThumbs]` — applied to Playlist, Tags, AI. The Playlist panel holds three collapsible sections: saved playlists, queue, history (there is no separate History or Explore panel).
- **Panel header injection**: the title bar `<div class="sp-head">` contains `#spMulti` (filled at panel open) + `#spTitle` + close X. `openPanel(name)` (~line 3940) decides what goes in `#spMulti` per panel.

### IPC conventions (preload.js)

- All IPC bound to `window.maniac.*` via `contextBridge`. Never reach `ipcRenderer` directly from the renderer.
- Naming pattern: `<scope>:<action>` for handlers (e.g. `subs:generate`, `download:start`, `wizard:scSearch`).
- Long-running operations stream progress as `<scope>:progress` events, and the renderer hooks `onProgress(cb)` once.
- `S._workers.<scope>` flags drive the topbar `#aiLoader` spinner so background jobs don't block the UI.

### Python sidecars

- `py-bridge.js` exposes `resolvePython()`, `runScript(name, args)`, `spawnWorker(name, args)`, `venvCheck()`, `installOptionalPackages([])`.
- Every CLI prints **one final line** of JSON `{ok, ...}` via `print(json.dumps(...))`. Long-running ones additionally emit JSONL progress events on intermediate lines.
- `bootstrap.py --check` is the single source of truth for "what's installed". It only checks presence + version (`importlib.util.find_spec` / `importlib.metadata`), ~0.5 s; importing TF/torch/DeepFace took 8-9 s and ~600 MB on every app start. `--check --deep` really imports them (used by the "Ricontrolla" button, `ai:venv-check {force:true}`). Renderer's `initVenvCheck()` (~line 9460) auto-installs `mutagen`/`pyacoustid` once per 24h via `ai:install-optional`.
- ML weights (`yolov8n.pt`, `resnet18_places365.pth.tar`) live in `models/ml/` and are lazy-downloaded by `analyze.py` on first use.
- External binaries in `tools/` (`ffmpeg`, `exiftool`, `mediainfo`) are bundled as `extraResources`; `bootstrap.py probe_external_tools()` resolves them.

### Libreria video (v2)

- UI in Svelte 5 under `src/library/`, built by Vite into `src/library-dist/` (gitignored: `npm run build:library`, check with `npm run check:library`). IPC params must be plain JSON: Svelte proxies can't be structured-cloned (`ids.map(Number)`, `JSON.parse(JSON.stringify(...))`).
- `library/service.js` runs in a utilityProcess and is the only writer of `userData/library/library.sqlite` (identity = OSHASH, bit-exact with Stash). `library/ipc.js` forwards `library:call` for the methods in `PUBLIC`; schema changes bump `VERSION` in `library/schema.js` and add a `MIGRATIONS` step.
- Moves and renames never touch files in the service: `renamePlan` only computes `{from,to}`; `library:move` runs `organizer.py execute` (snapshot for undo) then `relocate`. Delete is always recoverable (`shell.trashItem`, or `.maniac-cestino` on disks without a Recycle Bin).
- Convert (`library:convert`): one file at a time, remux when H.264 + AAC/MP3, else `h264_amf` with `libx264` fallback, output to `*.maniac-conv.part` then renamed; `convertDone` keeps the same row (performers, categories, tags) when the original went to the trash.
- Hidden folders: list in `meta.hiddenFolders`, materialised in `files.hidden` by `applyHidden()` after scans, relocations and conversions. `buildWhere` excludes them unless the filter targets that folder or passes explicit `ids`.
- Extra instances (2-4) share the catalog but don't watch folders (`extraInstance`).
- Grid (`Grid.svelte`): one continuous `ui.zoom` (cell width, log slider), `GAP` 3 px everywhere, integer-pixel cells, plain images below `TILE`. `zoomTo` keeps the item under the pointer for the whole gesture (`hold`). In select mode a drag paints the range and going back restores the previous state; auto-scroll is time-based.
- Analyze/Organizer have no title bar entry: the Library's "Strumenti" menu opens the old panels and wizards through `openTool()` in `api.ts`. `openPanel('ai')` / `openPanel('organizer')` still work and must stay.

### Analyze, reorganize, continuous analysis (Library)

- `library/identify-job.js` runs `library_organizer.py analyze` with `files` (only those videos are examined, the rest of the library is just training data), `people` (catalog performers: user = `certain`, faces = `probable`) and `rejected`. With `files` set, StashDB is asked only about the chosen videos and cached answers of any age serve the others.
- `OrganizeDialog.svelte` shows the plan and moves through `moveOps` → `library:move` (undo snapshot). Rules are shared with the wizard (`S.libOrgCfg`).
- `library/auto.js`: a file inserted after the source's first scan gets `stages.auto = 0`; once unchanged for 60 s (`MANIAC_AUTO_QUIET_MS` in tests) and without zero-filled blocks (unfinished torrents) it is identified, faces are searched if the models are present, and it is moved only if it is unsorted, not a duplicate and at least as confident as `meta.auto[sourceId].move` (default `certain`). Files that were already in the catalog are never queued. Log in `meta.autoLog`. Primary instance only.
- Face-only matches stay `probable`: on 50 held-out videos they gave 24 right folders, 1 wrong, 25 no answer.
- **Never run a test profile on a copy of a real catalog with continuous analysis on**: it points at the real folders and moves files. Set `meta.auto` to `{"on":false}` for every source first.

### Performers from the videos (Library)

- `library/faces-job.js` spawns `python/performer_scan.py` (`check`, `run`, `match`, `groups`), which opens the catalog read-only and streams JSONL; `library/faces.js` (methods spread into the service) is the only code that writes `faces`, `performer_photos` and `appearances`. Results are stored video by video, so stopping keeps what was found.
- Pipeline in `python/engine/`: `frames.py` (one key packet per instant, 21-90 ms/frame) → `faces.py` (SCRFD-10G, 5-point alignment, embedding) → `performers.py` (clusters inside the video, then `Gallery`: StashDB photos, recurring face of the performer's folder, faces confirmed by the user).
- `models.py` pins every download (Hugging Face revision, size, SHA-256) and unpacks the DirectML runtime next to the weights, not in the venv. Thresholds live in `EMBEDDERS` and were measured per model on the user's own library: **never reuse one model's thresholds for another**. The model id is stored with each face, so changing `DEFAULT` (and `FACE_MODEL` in `src/library/api.ts`) makes videos "to analyse" again.
- Only `certain` matches (or the user's) reach `file_performers`; `probable`/`possible` wait in the Faces view. A face the user decided is never touched by a re-match. `labels` keeps rejections. `meta.mergedPerformers` remembers merged names so a rescan doesn't recreate them.
- Smoke test: `python/test_performers_smoke.py` (no model, no video).

### Library organizer (performer + category)

- `python/library_organizer.py`: `detect` assigns a role to every top-level folder (`category`, `category_performers`, `performers`, `unsorted`, `ignore`); `analyze` streams JSONL and ends with `{type:"done", items, summary, targets}`. It never moves files: the renderer sends the approved ops to `organizer:execute`, which writes the undo snapshot.
- Identification order: OSHASH → scene code in the name → PHASH → StashDB title search (accepted only if the duration matches) → names in the filename (user performer folders, cast already seen in the library, then StashDB exact name/alias). Categories come from a naive Bayes classifier trained on the files the user already sorted, with confidence thresholds calibrated by cross-validation on that same library.
- `python/videohash.py` reproduces Stash's OSHASH/PHASH bit for bit, including goimagehash's quickselect median and nfnt/resize's 8-bit bilinear. Don't "simplify" either: StashDB lookups stop matching.
- `python/visualtag.py` turns a video into a 512-d CLIP embedding (8 frames, ViT-B/32 ONNX, model lazy-downloaded to `models/ml/clip/`). `Analyzer.visual()` trains a logistic regression on the user's *own* sorted folders and only speaks above thresholds calibrated by cross-validation - measured on a real library: 67% overall, 97% precision on the ~30% it is confident about. Off by default (`useVisual`); `visualDownload:false` uses the model only if already present (background runs, offline tests).
- Duplicates: `find_duplicates()` groups by oshash (identical), phash within hamming 4 (re-encode) and same StashDB scene id from a strong match; keeper is the already-sorted or biggest file, the rest get `dup` and optionally go to `duplicatesFolder`.
- Cache in `userData/library_organizer.sqlite` (hashes keyed by oshash, StashDB answers with TTL, CLIP embeddings in `clipemb`), so re-analysis is incremental.
- Renderer: `openLibOrganizer()` wizard (`_lo*` functions, config in `S.libOrgCfg`, roles and hand-added categories saved per library root). Every preview row is selectable — rows without a destination included, so `_loBulkDest()` can send them somewhere, `tagAll` tags the ones that stay, and `addPerformers` registers unknown performers as analysis elements with their StashDB photo. `_loAutoInit/_loAutoRun` is the unattended pass (off by default, 'certain' only, never duplicates). Smoke test: `python/test_library_organizer_smoke.py` (no network, no ffmpeg, no model).
- Workers emit JSONL with `ensure_ascii=False`: the app passes `PYTHONIOENCODING=utf-8`, and `library_organizer.py` also reconfigures stdout itself, so a hand-launched CLI doesn't emit cp1252 on Windows.

### StreamingCommunity flow

The site has a JS anti-bot challenge that ordinary `requests.get()` can't solve. Architecture:

1. `_resolveScDomain()` calls `python/sc_domain.py` (cached 6h) to get the current rotating domain.
2. `_scEnsureShell()` opens a **hidden Electron BrowserWindow** at that domain → waits for the JS challenge to set cookies + Inertia state (retry probe up to ~11s).
3. `_scFetchJSON(relPath)` runs `fetch()` *inside* that window via `executeJavaScript`, reusing its cookies and fingerprint.
4. Cookie header is exported to `SCWIZ_COOKIE` env so `python/sc_search.py` can also be invoked directly for downloads.

If the wizard returns nothing, the warmup probably timed out — see `_scEnsureShell` retry budget.

### X (Twitter) downloads

- Sensitive (NSFW) posts need a logged-in session, and browser cookies are unusable (Chrome/Edge lock the DB while open and use app-bound encryption). Maniac keeps its own session in partition `persist:maniac-x`: `xauth:login` opens x.com's login page (the user types the password into X; Maniac never reads it) and waits for `auth_token` + `ct0`. For X URLs `_baseDownloadArgs` skips `--cookies-from-browser` (unless the user picked a browser explicitly) and `download:start` passes `--cookies <temp file>` built by `_xCookieFile()`, deleted in `finally`.
- `_xFriendlyError` maps X errors to actionable text and `needXLogin`; the session is never cleared automatically (`xauth:login {force}` reopens the login page instead).
- Profiles: yt-dlp can't list a timeline, so `xprofile:scan` loads `x.com/<name>/media` in a hidden window of that partition, reads the page's own GraphQL responses (`UserMedia`/`UserTweets`) through `webContents.debugger`, and `_xCollectVideos` walks them generically. The renderer (`xProfileDialog`, `_dlQueueBatch`) queues the chosen posts honouring `maxConcurrent`.
- yt-dlp always runs with `--encoding utf-8` and stdout decoded as a UTF-8 stream: otherwise Windows prints filenames in the console code page and emoji titles end in "file non trovato".

### Download pipeline (yt-dlp)

- `download:start` (`main.js` ~600) builds args via `_baseDownloadArgs` (UA + `--cookies-from-browser <detected>` + per-host extractor tweaks).
- Failure path: classify error via `_isExtractorError` / `_isBotOrAuthError`. Recovery cascade:
  1. force-update yt-dlp + retry
  2. cycle through other browsers (`edge`, `chrome`, `firefox`, `brave`, `opera`, `vivaldi`)
  3. `_copyChromeCookies()` to a private sqlite copy → `--cookies <path>`
  4. final attempt **without cookies** (many videos still work)
- Renderer-side: each download item is a row in `S.downloads`; `_dlRenderList` lays them out in a fixed grid (`thumb 56 | info 1fr | size 90 | actions 124`). Status mapping in `STATUS_LABEL`. Retry with `resumeId` reuses the same row + `--continue`.

### Config & data paths

| Path | Content |
|------|---------|
| `userData/maniac-config.json` | UI state, settings, tags, recents, favorites. History snapshots are stored compactly: each distinct playlist once in `historyPlaylists`, entries point to it via `filesRef` (`_histPack`/`_histUnpack`); in memory `S.history` keeps full `files` arrays |
| renderer `localStorage.downloads` | download rows (pending rows are never trimmed; last 300 finished kept) |
| `userData/maniac-file-tags.json` | per-file tags keyed by absolute path |
| `userData/maniac-analysis-history.json` | analyzed elements (faces/places/objects) |
| `userData/faces.db` (SQLite) | face/entity embeddings for `match`/`add` |
| `userData/thumbnails/` | per-file thumbnail cache (sha1 of path) |
| `userData/saved-playlists.json` | playlists saved inside Maniac, with their cover (`playlists:*` IPC) |
| `userData/playlists/` | exported M3U/JSON |
| `userData/library/faces/`, `userData/library/performers/` | face crops and performer photos, served as `maniac-thumb://f/…` and `maniac-thumb://p/…` |
| `userData/unspokentitles_Faces.txt` | name blocklist for face naming |

### Light mode

Override-driven: every dark surface needs an explicit `[data-theme="light"] .selector { … }` rule. When introducing a new component, add **both** themes in the same CSS block. The Streamline icon set (`<img class="mi">`) is dark-by-default — light mode applies `filter:invert()` globally; pure SVG with `fill="currentColor"` follows text colour automatically.

### Narrow windows (Windows snap layouts)

- `minWidth` is 400: anything larger than a snap zone makes Windows push the window off-screen and the window controls disappear. The full title bar needs ~1075 px, so `_tbFit()` moves the items that don't fit into `#tbMore` (last ones first) and always keeps `.wctrl` plus a draggable strip. A new title bar item only has to be a `.mb` child of `.tb`. The side panel is never narrower than `SP_MIN` (460 px, or the window if smaller), so rows inside it must wrap instead of overflowing. The Library uses media queries (1100 px: detail over the grid; 760 px: folder list behind the "Cartelle" button).

### Maniac Vision

- Double click = one player alone in full screen (`_mvSolo`, keyed by player id through `body[data-mvsolo]`, because cells are rebuilt on every file change). `_mvSoloOwnFs` remembers whether full screen was entered by the double click, so going back restores the previous view.

### Webcam pitfall

`refreshWebcamDevices()` must NOT call `getUserMedia({audio:true, video:true})` at boot: if any webcam is locked by another app you get `MFT hardware 0xC00D3704` before the UI mounts. Permissions are now requested lazily, only when the user opens Settings → Webcam or starts a stream.

## Repository layout (top-level)

```
main.js                 Electron main process (IPC + spawn + window mgmt)
preload.js              contextBridge → window.maniac.*
py-bridge.js            venv resolver + script runner
src/index.html          renderer (UI + state + render functions, all inline)
src/locales/<lang>/     i18n JSON (it / en / es / de / ja / zh)
src/worklets/lufs-processor.js  AudioWorklet for LUFS metering
python/                 sidecar workers (analyze, subtitles, sc_search, organizer, …)
models/ml/              yolov8n.pt, places365 weights, argos lang packs
tools/                  bundled exiftool, mediainfo, ffmpeg
venv311/                Python 3.11 venv (extraResource at build)
StreamingCommunity_api-main/  vendored downloader used by sc_search.py download cmd
docs/SUBTITLES_AUTOGEN.md     subtitle pipeline reference
AI_ROADMAP.md           face/scene roadmap
```
