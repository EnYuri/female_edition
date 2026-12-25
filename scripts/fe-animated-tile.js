import { feLocalize, feFormat } from "./fe-i18n.js";
import { feRegisterSetting } from "./fe-settings-data.js";
// Female-cupwhi: Animated tile and token textures (gif / animated webp / apng / animated avif).
//
// WHY THIS EXISTS
// ---------------
// `CONST.IMAGE_FILE_EXTENSIONS` (common/constants.mjs) lists gif/webp/apng/avif, so Foundry
// happily *stores* them in `TileDocument#texture.src`. But the render path builds ONE static
// `PIXI.BaseTexture` via `loadTexture()` -> `PIXI.Assets.load()` (client/canvas/loader.mjs),
// and the only thing core recognises as animated is a `<video>`:
//
//     get isVideo() { return this.sourceElement?.tagName === "VIDEO"; }   // placeables/tile.mjs
//
// So webm/mp4 play and gif/webp render as a frozen first frame. This module decodes the real
// frames with WebCodecs `ImageDecoder`, paints them into a canvas-backed BaseTexture, and
// advances that texture on the PIXI ticker.
//
// A token ring can supply different artwork. Animate its displayed mesh in place,
// leaving the token's source texture, detection filters and ring shader with core.

// v14 NOTE: we never touch geometry. A Tile's x,y is a texture ANCHOR on v14 (center) but the
// top-left on v13 — swapping only `mesh.texture`, at identical pixel dimensions, sidesteps that
// difference entirely. Do not "improve" this by repositioning anything.
//
// OWNERSHIP: `Tile#_destroy` only destroys a base texture when `#unlinkedVideo` is set, which is
// never true for an image source. So core will NOT free our per-tile BaseTexture — `feAtDetach`
// must, and it must also restore the original texture so core's own cached asset survives.
//
// Self-contained except for fe-constants.js. Canvas-only (no CSS, no HTML).

import { MODULE_ID, S, FE_DEFAULTS } from "./fe-constants.js";

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

function feAtSetting(key) {
  try { return game.settings.get(MODULE_ID, key); }
  catch { return FE_DEFAULTS[key]; }
}

function feAtEnabled() {
  return !!feAtSetting(S.ANIMATED_TILE_ENABLED);
}

/* -------------------------------------------- */
/*  Constants                                   */
/* -------------------------------------------- */

// Extensions that CAN carry animation, mapped to the mime `ImageDecoder` accepts — which is NOT
// always core's mime. Core lists apng as "image/apng" (constants.mjs:1621) but Chrome's WebCodecs
// decoder only registers "image/png", and it animates APNG through that type. Do not "correct"
// this back to CONST.IMAGE_FILE_EXTENSIONS: isTypeSupported("image/apng") is false and every
// .apng tile would silently fall back to a still frame.
//
// A plain .png can also be an APNG, but it is deliberately absent: including it would mean a
// fetch + decode probe for every png tile on every scene, to catch a file the user could simply
// name .apng.
const FE_AT_MIME_BY_EXT = Object.freeze({
  gif: "image/gif",
  webp: "image/webp",
  apng: "image/png",
  avif: "image/avif",
});

// GIF frame delays of 0 (and the legacy 10ms) are rendered by every browser as 100ms. Match that
// rather than spinning the ticker on a delay no real viewer honours.
const FE_AT_MIN_DELAY_MS = 20;
const FE_AT_ZERO_DELAY_MS = 100;
const FE_AT_DEFAULT_DELAY_MS = 100;

/* -------------------------------------------- */
/*  Decoded-animation cache                     */
/* -------------------------------------------- */

// Decode once per URL. Tokens share a looping player. Each tile needs
// its own player because loop and autoplay can differ between tiles.
const _feAtCache = new Map();
const _feAtPlayers = new Set();
const _feAtActive = new Map();
let _feAtRequests = new WeakMap();

function feAtExtOf(src) {
  if (typeof src !== "string" || !src) return "";
  const clean = src.split("?")[0].split("#")[0];
  const dot = clean.lastIndexOf(".");
  return dot < 0 ? "" : clean.slice(dot + 1).toLowerCase();
}

function feAtMimeOf(src) {
  return FE_AT_MIME_BY_EXT[feAtExtOf(src)] ?? null;
}

/* -------------------------------------------- */
/*  Decoding                                    */
/* -------------------------------------------- */

/**
 * Fully decode every frame of an animated image.
 *
 * Frames are decoded eagerly and kept as ImageBitmaps with NO size or frame-count ceiling — a
 * deliberate choice: playback must be smooth and predictable, and a decode-on-demand scheme
 * drops frames whenever the decoder lags. The cost is bounded only by what the GM actually
 * places on the scene.
 *
 * Each decoded frame is already fully composed (the decoder applies GIF disposal/blending), so
 * playback is a plain clear+draw per frame, not a delta composite.
 *
 * @param {string} src
 * @returns {Promise<object|null>} null when the file is static, undecodable, or unreachable.
 */
async function feAtDecodeAnimation(src, signal) {
  const type = feAtMimeOf(src);
  if (!type) return null;
  if (typeof globalThis.ImageDecoder !== "function") return null;

  let decoder = null;
  const frames = [];
  try {
    if (!(await globalThis.ImageDecoder.isTypeSupported(type))) return null;

    // Resolve exactly the way the loader/<img> would. A bare relative fetch resolves against the
    // current URL, which is /game (or /join) — NOT the app root — so "worlds/x/a.gif" would 404.
    const url = new URL(src, document.baseURI).href;
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    signal.throwIfAborted();

    decoder = new globalThis.ImageDecoder({ data, type });
    // BOTH awaits are required and they are not interchangeable: `completed` says the encoded
    // bytes are buffered (so frameCount is final, not a streaming estimate), `tracks.ready` says
    // the track list is populated. Without the latter `selectedTrack` can still be undefined and
    // every animation silently decodes to null.
    await decoder.completed;
    await decoder.tracks.ready;

    const track = decoder.tracks?.selectedTrack;
    // Gate on frameCount, not `track.animated` — some encoders leave `animated` false on a file
    // that genuinely carries multiple frames, and frameCount is the thing we actually need.
    const frameCount = track?.frameCount ?? 0;
    if (frameCount < 2) return null;

    const delays = [];
    for (let i = 0; i < frameCount; i++) {
      signal.throwIfAborted();
      const { image } = await decoder.decode({ frameIndex: i });
      // `duration` is in microseconds and MUST be read before close().
      const micro = image.duration;
      let ms = Number.isFinite(micro) ? micro / 1000 : FE_AT_DEFAULT_DELAY_MS;
      if (ms <= 10) ms = FE_AT_ZERO_DELAY_MS;
      delays.push(Math.max(FE_AT_MIN_DELAY_MS, ms));
      try { frames.push(await createImageBitmap(image)); }
      finally { image.close(); }
    }

    const width = frames[0].width;
    const height = frames[0].height;
    if (!width || !height) throw new Error("decoded frame has no dimensions");

    return {
      frames,
      delays,
      width,
      height,
      totalMs: delays.reduce((a, b) => a + b, 0),
    };
  } catch (err) {
    if (!signal.aborted) console.warn(feFormat("FE.Diagnostics.AnimatedTile.feAtDecodeAnimation", { MODULE_ID: MODULE_ID, src: src }), err);
    for (const bitmap of frames) { try { bitmap.close(); } catch (_) {} }
    return null;
  } finally {
    try { decoder?.close(); } catch (_) {}
  }
}

function feAtAcquire(src) {
  let resource = _feAtCache.get(src);
  if (!resource) {
    const controller = new AbortController();
    resource = { controller, promise: feAtDecodeAnimation(src, controller.signal), refs: 0, tokenPlayer: null };
    _feAtCache.set(src, resource);
  }
  resource.refs++;
  return resource;
}

function feAtDispose(src, resource) {
  if (_feAtCache.get(src) !== resource) return;
  _feAtCache.delete(src);
  resource.controller.abort();
  resource.promise.then(anim => {
    for (const frame of anim?.frames ?? []) frame.close();
  });
}

/* -------------------------------------------- */
/*  Attach / detach                             */
/* -------------------------------------------- */

function feAtSource(placeable) {
  const doc = placeable.document;
  return (doc?.ring?.enabled && doc.ring.subject?.texture) || doc?.texture?.src;
}

function feAtCreatePlayer(anim, playback) {
  const surface = document.createElement("canvas");
  surface.width = anim.width;
  surface.height = anim.height;
  const ctx = surface.getContext("2d", { alpha: true, willReadFrequently: false });
  if (!ctx) return;

  // No mipmaps: the texture is re-uploaded every frame, and regenerating a mip chain per frame
  // costs far more than the sharpness it buys on a tile that is usually near 1:1.
  // alphaMode is left unset ON PURPOSE — PIXI auto-detects UNPACK (premultiply on upload) for a
  // canvas resource. Forcing PMA claims the canvas is already premultiplied and paints dark
  // fringes around every transparent edge, which is exactly what a cut-out tile is made of.
  const baseTexture = new PIXI.BaseTexture(surface, {
    mipmap: PIXI.MIPMAP_MODES.OFF,
    scaleMode: PIXI.SCALE_MODES.LINEAR,
  });
  const texture = new PIXI.Texture(baseTexture);

  const player = {
    anim, ctx, surface, texture, baseTexture, users: new Set(),
    index: 0, paintedIndex: -1, elapsed: 0, ...playback,
  };
  feAtPaintFrame(player, 0);
  _feAtPlayers.add(player);
  return player;
}

function feAtAttach(placeable, request, anim) {
  const { mesh, original, resource } = request;
  const token = placeable.document.documentName === "Token";
  const player = token
    ? (resource.tokenPlayer ??= feAtCreatePlayer(anim, { playing: true, loop: true }))
    : feAtCreatePlayer(anim, feAtPlaybackOf(placeable.document));
  if (!player) return;

  player.users.add(placeable);
  _feAtActive.set(placeable, { mesh, original, player, sourceTexture: placeable.texture });
  // Core clones Token.texture for drag previews. Replace only the live mesh.
  if (!token) placeable.texture = player.texture;
  mesh.texture = player.texture;
  if (player.playing) feAtEnsureTicker();
}

function feAtDetach(placeable) {
  const request = _feAtRequests.get(placeable);
  _feAtRequests.delete(placeable);
  const resource = request?.resource;
  if (resource && --resource.refs === 0) {
    // A redraw may acquire the same file again within this hook.
    queueMicrotask(() => {
      if (!resource.refs) feAtDispose(request.src, resource);
    });
  }
  const entry = _feAtActive.get(placeable);
  if (!entry) return;
  _feAtActive.delete(placeable);
  const { mesh, player, original, sourceTexture } = entry;
  if (!placeable.destroyed && placeable.texture === player.texture) placeable.texture = sourceTexture;
  if (!mesh.destroyed && mesh.texture === player.texture) mesh.texture = original;
  player.users.delete(placeable);
  if (player.users.size) return;

  if (resource?.tokenPlayer === player) resource.tokenPlayer = null;
  _feAtPlayers.delete(player);
  player.texture.destroy(true);
  player.surface.width = player.surface.height = 0;
  if (!_feAtPlayers.size) feAtReleaseTicker();
}

/**
 * Playback flags for a tile.
 *
 * These reuse core's OWN `video.loop` / `video.autoplay` fields rather than module flags. They are
 * on the schema of every TileDocument (common/documents/tile.mjs, both default `true`) and their
 * form inputs already exist in templates/scene/tile/appearance.hbs — core only hides that fieldset
 * behind `hasVideo`. So an animated gif reuses the exact control a webm gets, and a tile authored
 * before this module existed already carries sane values. `volume` is meaningless here (no audio
 * track) and is left alone.
 */
function feAtPlaybackOf(doc) {
  const video = doc?.video ?? {};
  return { loop: video.loop !== false, playing: video.autoplay !== false };
}

function feAtPaintFrame(entry, index) {
  if (entry.paintedIndex === index) return;
  const bitmap = entry.anim.frames[index];
  if (!bitmap) return;
  entry.paintedIndex = index;
  entry.ctx.clearRect(0, 0, entry.anim.width, entry.anim.height);
  entry.ctx.drawImage(bitmap, 0, 0);
  entry.baseTexture.update();
}

/* -------------------------------------------- */
/*  Playback ticker                             */
/* -------------------------------------------- */

let _feAtTickerBound = false;
let _feAtLastTime = 0;

function feAtEnsureTicker() {
  if (_feAtTickerBound) return;
  const ticker = canvas?.app?.ticker;
  if (!ticker) return;
  _feAtLastTime = performance.now();
  // NORMAL, not LOW: PIXI.Application registers its own render at UPDATE_PRIORITY.LOW, and a
  // same-priority listener added later runs AFTER it — every frame would paint one frame stale.
  ticker.add(feAtTick, null, PIXI.UPDATE_PRIORITY.NORMAL);
  _feAtTickerBound = true;
}

function feAtReleaseTicker() {
  if (!_feAtTickerBound) return;
  try { canvas?.app?.ticker?.remove(feAtTick, null); } catch (_) {}
  _feAtTickerBound = false;
}

// Foundry visibility includes vision and elevation but not screen bounds.
// Use the last render transform so this check never forces a scene traversal.
function feAtOnScreen(placeable, mesh) {
  if (!placeable.visible || !placeable.renderable || mesh.visible === false || mesh.renderable === false) return false;
  const screen = canvas?.app?.screen;
  if (!screen || !mesh.getBounds) return true;
  const b = mesh.getBounds(true);
  return b.x < screen.width && b.y < screen.height && b.x + b.width > 0 && b.y + b.height > 0;
}

function feAtTick() {
  const now = performance.now();
  // A backgrounded tab resumes with an enormous gap; clamp so we advance one step, not hundreds.
  const dt = Math.min(250, now - _feAtLastTime);
  _feAtLastTime = now;
  if (!_feAtActive.size) { feAtReleaseTicker(); return; }

  let stillPlaying = false;
  for (const entry of _feAtPlayers) {
    if (!entry.playing) continue;
    entry.elapsed += dt;
    const { delays } = entry.anim;
    const last = delays.length - 1;
    let index = entry.index;
    let guard = delays.length + 1;
    while (entry.elapsed >= delays[index] && guard-- > 0) {
      entry.elapsed -= delays[index];
      if (index === last && !entry.loop) {
        // No "반복" (loop): hold the final frame instead of wrapping, and stop consuming ticks.
        entry.elapsed = 0;
        entry.playing = false;
        break;
      }
      index = (index + 1) % delays.length;
    }
    if (guard <= 0) entry.elapsed = 0;  // pathologically long frame: resync instead of spinning
    entry.index = index;
    // Upload a finished clip's final frame even if hidden: no further ticker will paint it.
    if (index !== entry.paintedIndex) {
      for (const placeable of entry.users) {
        const { mesh } = _feAtActive.get(placeable);
        if (placeable.destroyed || mesh.destroyed) { feAtDetach(placeable); continue; }
        if (!entry.playing || feAtOnScreen(placeable, mesh)) {
          feAtPaintFrame(entry, index);
          break;
        }
      }
    }
    if (entry.playing) stillPlaying = true;
  }
  if (!stillPlaying) feAtReleaseTicker();
}

/* -------------------------------------------- */
/*  Tile and token lifecycle                    */
/* -------------------------------------------- */

async function feAtConsider(placeable) {
  if (!feAtEnabled() || !placeable || placeable.destroyed || (placeable.isPreview && placeable.document.documentName === "Token")) return;
  const src = feAtSource(placeable);
  const mesh = placeable.mesh;
  if (!mesh?.texture || mesh.destroyed) return;
  if (_feAtActive.has(placeable) || _feAtRequests.has(placeable)) return;

  // Decode is shared by URL, but each draw owns a separate attachment. Never
  // attach an old completion to the next draw, even if the same URL was reused.
  const request = { mesh, src, original: mesh.texture };
  _feAtRequests.set(placeable, request);
  if (!feAtMimeOf(src)) return;
  request.resource = feAtAcquire(src);
  const anim = await request.resource.promise;
  if (_feAtRequests.get(placeable) !== request) return;
  // Keep the source and mesh identity on static images too. A refresh can
  // then detect a new source without probing on every token movement.
  if (!anim || placeable.destroyed || placeable.mesh !== mesh || mesh.destroyed) return;
  if (feAtSource(placeable) !== src || !feAtEnabled()) return;
  if (mesh.texture !== request.original) return;
  feAtAttach(placeable, request, anim);
}

function feAtClear() {
  for (const placeable of [..._feAtActive.keys()]) feAtDetach(placeable);
  _feAtRequests = new WeakMap();
  feAtReleaseTicker();
  for (const [src, resource] of _feAtCache) feAtDispose(src, resource);
}

function feAtRefreshAll() {
  if (!feAtEnabled()) return feAtClear();
  for (const layer of [canvas?.tiles, canvas?.tokens]) {
    for (const placeable of layer?.placeables ?? []) feAtConsider(placeable);
  }
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

Hooks.once("init", () => {
  feRegisterSetting(S.ANIMATED_TILE_ENABLED, () => feAtRefreshAll());
});

for (const type of ["Tile", "Token"]) {
  Hooks.on("draw" + type, placeable => {
    feAtDetach(placeable);
    feAtConsider(placeable);
  });
  Hooks.on("destroy" + type, feAtDetach);
  Hooks.on("refresh" + type, placeable => {
    const request = _feAtRequests.get(placeable);
    if (!request) return;
    if (request.mesh !== placeable.mesh || request.src !== feAtSource(placeable)) {
      feAtDetach(placeable);
      feAtConsider(placeable);
      return;
    }
    const entry = _feAtActive.get(placeable);
    if (!entry) return;
    // Ring reconfiguration can put its cached subject back on the same mesh.
    if (placeable.document.ring?.enabled && entry.mesh.texture === entry.original) {
      entry.mesh.texture = entry.player.texture;
    }
  });
}

Hooks.on("canvasTearDown", feAtClear);
Hooks.on("canvasReady", () => { feAtRefreshAll(); });

// Loop/autoplay are live-editable: apply them without forcing a redraw (a redraw would drop and
// re-attach the texture, restarting the animation for a change that should not restart it).
Hooks.on("updateTile", (doc, changed) => {
  if (!changed?.video) return;
  const entry = _feAtActive.get(doc.object)?.player;
  if (!entry) return;
  const next = feAtPlaybackOf(doc);
  entry.loop = next.loop;
  // Only autoplay's own transitions move the play state — do not resume a clip the user paused
  // by clearing "반복" (loop) on a finished non-looping animation.
  if ("autoplay" in changed.video) {
    entry.playing = next.playing;
    if (entry.playing) entry.elapsed = 0;
    else feAtPaintFrame(entry, entry.index);
  }
  if (entry.playing) feAtEnsureTicker();
});

/* -------------------------------------------- */
/*  Tile Config: reveal the playback controls   */
/* -------------------------------------------- */

// Core hides `fieldset[data-video-options]` unless `VideoHelper.hasVideoExtension(src)` and marks
// every input inside it `disabled` (templates/scene/tile/appearance.hbs:24-28) — and a disabled
// input is NOT submitted, so un-hiding alone would silently save nothing. `TileConfig#_onChangeForm`
// re-hides it on every form change, hence the deferred re-apply below.
function feAtSyncTileConfig(app, root) {
  const form = root?.querySelector?.("form") ?? (root?.tagName === "FORM" ? root : null);
  const fieldset = root?.querySelector?.("fieldset[data-video-options]");
  if (!fieldset) return;

  const srcInput = root.querySelector('[name="texture.src"]');
  const src = srcInput?.value ?? app?.document?._source?.texture?.src ?? "";
  const animated = !!feAtMimeOf(src);

  const legend = fieldset.querySelector("legend");
  if (legend && !("feAtLegend" in legend.dataset)) legend.dataset.feAtLegend = legend.textContent;

  // Volume has no meaning without an audio track, so its group is hidden. Core (14.370+) also
  // renders it disabled when the src is not a video; we leave that alone — `video` is a plain
  // SchemaField, so a submit without `video.volume` keeps the stored value.
  const volume = fieldset.querySelector('[name="video.volume"]');
  const volumeGroup = volume?.closest(".form-group");

  if (animated) {
    fieldset.hidden = false;
    for (const name of ["video.loop", "video.autoplay"]) {
      const input = fieldset.querySelector(`[name="${name}"]`);
      if (input) input.disabled = false;
    }
    if (legend) legend.textContent = feLocalize("FE.AnimatedTile.textContent");
    if (volumeGroup) volumeGroup.hidden = true;
    fieldset.dataset.feAnimatedTile = "1";
  } else if (fieldset.dataset.feAnimatedTile) {
    // Reverted to a still image (or to a real video): hand the fieldset back to core untouched.
    delete fieldset.dataset.feAnimatedTile;
    if (legend && legend.dataset.feAtLegend) legend.textContent = legend.dataset.feAtLegend;
    if (volumeGroup) volumeGroup.hidden = false;
  }
  return form;
}

Hooks.on("renderTileConfig", (app, element) => {
  const root = element instanceof HTMLElement ? element : app?.element;
  if (!root) return;
  feAtSyncTileConfig(app, root);
  if (root.dataset.feAnimatedTileBound) return;
  root.dataset.feAnimatedTileBound = "1";
  // Deferred: core's own _onChangeForm also toggles this fieldset, and we must land after it
  // regardless of which element each listener is bound to.
  root.addEventListener("change", () => {
    requestAnimationFrame(() => { try { feAtSyncTileConfig(app, root); } catch (_) {} });
  });
});

/* -------------------------------------------- */
/*  Diagnostics                                 */
/* -------------------------------------------- */

// One-line live check: feAnimatedTileDebug() in the console.
globalThis.feAnimatedTileDebug = function feAnimatedTileDebug() {
  const inspect = layer => (layer?.placeables ?? []).map(t => {
    const e = _feAtActive.get(t)?.player;
    const row = {
      id: t.id,
      src: feAtSource(t),
      candidate: !!feAtMimeOf(feAtSource(t)),
      animating: !!e,
    };
    if (!e) return row;
    return Object.assign(row, {
      // Call this twice a second apart: `index` MUST differ. If it does not, playback is stalled;
      // if it does but the canvas looks frozen, the texture upload is the problem, not the clock.
      index: e.index,
      frames: e.anim.frames.length,
      totalMs: e.anim.totalMs,
      playing: e.playing,
      loop: e.loop,
      // Painting is skipped while the tile is not drawn — a false here explains a frozen tile.
      visible: feAtOnScreen(t, t.mesh),
      textureSwapped: t.mesh?.texture === e.texture,
      dirtyId: e.baseTexture.dirtyId,
    });
  });
  return {
    enabled: feAtEnabled(),
    hasImageDecoder: typeof globalThis.ImageDecoder === "function",
    tickerBound: _feAtTickerBound,
    tickerStarted: !!canvas?.app?.ticker?.started,
    active: _feAtActive.size,
    players: _feAtPlayers.size,
    cached: [..._feAtCache.keys()],
    tiles: inspect(canvas?.tiles),
    tokens: inspect(canvas?.tokens),
  };
};
