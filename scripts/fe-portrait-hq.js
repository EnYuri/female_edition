// fe-portrait-hq.js
// High-quality portrait downscaling.
//
// Foundry's WebGL board puts the whole page in GPU compositing mode, where a 10-15x
// <img> reduction is a single bilinear sample (2x2 texels, no mipmaps) and high-frequency
// detail sparkles. CSS image-rendering has no "high quality downscale" keyword, so the
// only reliable fix is to never hand the browser an oversized bitmap: pre-reduce via
// stepped canvas halving with imageSmoothingQuality "high" down to ~2x the display size
// (HiDPI/zoom headroom), leaving the browser a <=2x reduction it handles well.
//
// Same-origin only — a cross-origin fetch just logs a CORS error, so those keep the
// original src untouched.

const _hqCache = new Map();   // key `${url}|${tw}x${th}` → Promise<dataURL|null>
const _hqValue = new Map();   // key → resolved dataURL|null (sync fast path)
const _HQ_CACHE_MAX = 160;

function _canDownscaleUrl(url) {
  if (!url || typeof url !== "string") return false;
  if (url.startsWith("data:")) return false;
  try {
    const parsed = new URL(url, document.baseURI);
    if (parsed.protocol === "blob:") return true;
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
    return parsed.origin === window.location.origin;
  } catch {
    return !/^[a-z][a-z0-9+.-]*:/i.test(url);
  }
}

// Concurrency cap — keeps a directory full of huge images (3328² and up) from spiking
// memory by decoding all at once. Sheets only ever have one or two, so they are unaffected.
const _MAX_JOBS = 3;
let _running = 0;
const _jobQ = [];
function _pump() {
  while (_running < _MAX_JOBS && _jobQ.length) {
    const task = _jobQ.shift();
    _running++;
    task().finally(() => { _running--; _pump(); });
  }
}
function _enqueue(task) {
  return new Promise(resolve => {
    _jobQ.push(() => Promise.resolve().then(task).then(resolve, () => resolve(null)));
    _pump();
  });
}

// A static HQ srcset would freeze an animated sheet portrait. Check the blob
// already fetched for resizing and let the browser play the original <img>.
// Keep this cache separate from directory snapshots of the same size.
async function _nativePortrait(blob) {
  const bytes = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  if (header.startsWith("GIF")) return true;
  if (header.startsWith("RIFF") && header.slice(8, 16) === "WEBPVP8X") return !!(bytes[20] & 2);
  if (header.slice(4, 8) === "ftyp") return header.includes("avis");
  if (header.slice(1, 4) !== "PNG") return false;
  // APNG's animation control chunk may follow arbitrary metadata before IDAT.
  const view = new DataView(await blob.arrayBuffer());
  for (let offset = 8; offset + 12 <= view.byteLength; offset += 12 + view.getUint32(offset)) {
    const type = view.getUint32(offset + 4);
    if (type === 0x6163544c) return true;  // acTL
    if (type === 0x49444154) break;        // IDAT
  }
  return false;
}

// Fast path: fetch → blob → createImageBitmap({resizeQuality: "high"}). Reduction happens
// during decode, so no full-size canvas is ever allocated. The probe only reads the source
// dimensions and is closed immediately.
async function _viaImageBitmap(url, tw, th, sheet) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("http " + resp.status);
  const blob = await resp.blob();
  if (sheet && await _nativePortrait(blob)) return null;
  const probe = await createImageBitmap(blob);
  const w = probe.width, h = probe.height;
  probe.close?.();
  if (!w || !h) return null;
  const scale = Math.max(tw / w, th / h);
  if (scale >= 1) return null;                          // no downscale needed
  const fw = Math.max(1, Math.round(w * scale));
  const fh = Math.max(1, Math.round(h * scale));
  let bmp;
  try { bmp = await createImageBitmap(blob, { resizeWidth: fw, resizeHeight: fh, resizeQuality: "high" }); }
  catch { bmp = await createImageBitmap(blob); }        // no resize support → drawImage
  return _encodeBitmap(bmp, fw, fh);
}

function _encodeBitmap(bmp, fw, fh) {
  const c = document.createElement("canvas");
  c.width = fw; c.height = fh;
  const x = c.getContext("2d");
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
  try { x.drawImage(bmp, 0, 0, fw, fh); }
  finally { bmp.close?.(); }
  try { return c.toDataURL("image/webp", 0.92); }
  catch { try { return c.toDataURL("image/png"); } catch { return null; } }
}

// Fallback for environments without createImageBitmap: <img> + stepped halving canvas.
// decode() has been seen to hang on a heavy WebGL page, so this waits on onload + a timeout.
async function _viaImg(url, tw, th) {
  const img = new Image();
  img.decoding = "async";
  img.src = url;                                        // no crossOrigin: cross-origin images must still display
  try {
    await new Promise((res, rej) => {
      if (img.complete && img.naturalWidth) return res();
      img.onload = () => res();
      img.onerror = () => rej(new Error("load failed"));
      setTimeout(() => rej(new Error("load timeout")), 15000);
    });
  } catch { return null; }
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) return null;
  const scale = Math.max(tw / w, th / h);
  if (scale >= 1) return null;
  const finalW = Math.max(1, Math.round(w * scale));
  const finalH = Math.max(1, Math.round(h * scale));
  let canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  let ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0);
  let cw = w, ch = h;
  while (cw > finalW * 2) {                             // bilinear is fine at <=2:1 per step
    const nw = Math.max(finalW, Math.round(cw / 2));
    const nh = Math.max(finalH, Math.round(ch * nw / cw));
    const c2 = document.createElement("canvas");
    c2.width = nw; c2.height = nh;
    const x2 = c2.getContext("2d");
    x2.imageSmoothingEnabled = true; x2.imageSmoothingQuality = "high";
    x2.drawImage(canvas, 0, 0, nw, nh);
    canvas = c2; ctx = x2; cw = nw; ch = nh;
  }
  const fc = document.createElement("canvas");
  fc.width = finalW; fc.height = finalH;
  const fx = fc.getContext("2d");
  fx.imageSmoothingEnabled = true; fx.imageSmoothingQuality = "high";
  fx.drawImage(canvas, 0, 0, cw, ch, 0, 0, finalW, finalH);
  try { return fc.toDataURL("image/webp", 0.92); }
  catch { try { return fc.toDataURL("image/png"); } catch { return null; } }
}

async function _produce(url, tw, th, sheet) {
  if (typeof createImageBitmap === "function") {
    try { return await _viaImageBitmap(url, tw, th, sheet); }
    catch { /* CORS/network failure → try the <img> fallback */ }
  }
  // When a sheet image cannot be inspected, keep the real artwork.
  return sheet ? null : _viaImg(url, tw, th);
}

// Evict down to the LRU cap. Both maps MUST be keyed off _hqCache — a key present in only
// one of them would never be evicted (undownscalable URLs used to pile up in _hqValue).
function _hqEvict() {
  while (_hqCache.size > _HQ_CACHE_MAX) {
    const oldest = _hqCache.keys().next().value;
    _hqCache.delete(oldest);
    _hqValue.delete(oldest);
  }
}

// Convert url into a high-quality data URL covering tw x th. null on failure. Queued + cached.
export function feHQImageDownscale(url, tw, th, sheet = false) {
  if (!url || typeof url !== "string") return Promise.resolve(null);
  if (url.startsWith("data:")) return Promise.resolve(null); // already a processed bitmap
  const key = (sheet ? "sheet:" : "") + `${url}|${tw}x${th}`;
  const cached = _hqCache.get(key);
  if (cached) { _hqCache.delete(key); _hqCache.set(key, cached); return cached; } // LRU bump

  // Cache the "cannot downscale" verdict too — into BOTH maps, since eviction walks
  // _hqCache and a _hqValue-only key would never be reclaimed.
  if (!_canDownscaleUrl(url)) {
    const job = Promise.resolve(null);
    _hqValue.set(key, null);
    _hqCache.set(key, job);
    _hqEvict();
    return job;
  }

  const job = _enqueue(() => _produce(url, tw, th, sheet)).then(v => { _hqValue.set(key, v); return v; });
  _hqCache.set(key, job);
  _hqEvict();
  return job;
}

// ─── Editable images (data-edit) — HQ via srcset ─────────────────────────────
// An editable image's src must never be substituted (see the CRITICAL note below), so the
// HQ bitmap rides along in srcset instead:
//     <img src="real/path.webp" srcset="data:image/webp;base64,... 1x">
// A valid srcset candidate wins the paint, while core's only editable-image serialization
// point (form-data-extended.mjs #processEditableHTML) reads getAttribute("src") and never
// touches srcset or currentSrc. V1's eventless _getSubmitData uses the same path.
//
// Because the <img> itself paints, object-fit/border-radius/layout stay native — which is
// what removed the old overlay apparatus (overlay div, parent position mutation,
// ResizeObserver, global scroll listeners, rAF position sync) along with its flicker.
//
// Commas in the data URL are safe: the srcset parser collects non-whitespace characters as
// one URL before reading descriptors, so a whitespace-free base64 URL is a single candidate.

function _clearSrcsetHQ(imgEl) {
  imgEl._feHqRequestKey = null;
  if (!imgEl._feHqSrcset) return;
  imgEl.removeAttribute("srcset");
  imgEl._feHqSrcset = false;
}

// Core's image picker writes `img.src = path` directly on both V1 (_onEditImage) and V2
// (#onEditImage). A stale srcset would keep painting the OLD bitmap over the newly picked
// image, and a V1 sheet without submitOnChange never re-renders, so it would persist until
// the window closes. Watch the src attribute and invalidate the moment it diverges.
function _watchSrcHQ(imgEl) {
  if (imgEl._feHqSrcMO) return;
  const mo = new MutationObserver(() => {
    if (imgEl.getAttribute("src") === imgEl.dataset.feHqSrc) return; // still the path we know
    _clearSrcsetHQ(imgEl);                                            // user picked a new image
  });
  mo.observe(imgEl, { attributes: true, attributeFilter: ["src"] });
  imgEl._feHqSrcMO = mo;
}

function _applyEditableSrcsetHQ(imgEl, url, cssW, cssH) {
  if (!url || url.startsWith("data:")) return _clearSrcsetHQ(imgEl);

  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const k = 2; // oversample factor
  const tw = Math.max(1, Math.ceil((cssW || 98) * dpr * k));
  const th = Math.max(1, Math.ceil((cssH || 80) * dpr * k));
  const key = "sheet:" + `${url}|${tw}x${th}`;

  // Classic keeps this image across item updates. Avoid reselecting the
  // original and resubmitting the same data URL on every sheet render.
  if (imgEl._feHqRequestKey === key && (!imgEl._feHqSrcset || imgEl.hasAttribute("srcset"))) return;
  _clearSrcsetHQ(imgEl);
  imgEl._feHqRequestKey = key;
  _watchSrcHQ(imgEl);
  const show = (dataURL) => {
    if (imgEl._feHqRequestKey !== key || imgEl.getAttribute("src") !== url) return;
    if (!dataURL) {
      imgEl._feHqRequestKey = null; // allow retry after a cached failure expires
      return;
    }
    // The 1x descriptor keeps the bitmap's natural size as the intrinsic size. _produce
    // preserves the aspect ratio, so layout is identical whether the portrait is sized by
    // CSS or by width:100%;height:auto. An unsized image never reaches here at all
    // (display size == source size → scale >= 1 → _produce returns null).
    imgEl.setAttribute("srcset", `${dataURL} 1x`);
    imgEl._feHqSrcset = true;
  };

  if (_hqValue.has(key)) { show(_hqValue.get(key)); return; }
  feHQImageDownscale(url, tw, th, true).then(show);
}

// Show the original immediately, then swap in the downscaled bitmap once ready.
// cssW/cssH are the display size in CSS px; dpr x2 oversampling covers zoom and HiDPI.
// opts.assumeEditable: treat as an editable [data-edit] field even if the attribute is not
// present RIGHT NOW. Needed for sheets whose lock/unlock toggle (e.g. Tidy5e) adds/removes
// data-edit reactively without re-touching `src` — see the CRITICAL note below and the MUST
// KEEP note above _processSheetPortraits.
export function feApplyHQPortrait(imgEl, url, cssW, cssH, opts) {
  if (!imgEl) return;

  // CRITICAL — never substitute the `src` of an editable image.
  // FormDataExtended serializes it straight from the DOM (`element.getAttribute("src")`) on
  // both AppV2 and AppV1 — V1's `_getSubmitData` fires on close with NO DOM event, so event
  // guards cannot help. A data: URL in `src` would be saved as actor.img and uploaded,
  // permanently replacing the real high-res file with a ~300px copy. Editable portraits get
  // HQ through `srcset` instead (see _applyEditableSrcsetHQ). Non-editable images
  // (image-hover, directory thumbnails) are not form fields and keep the src swap below.
  if (imgEl.hasAttribute?.("data-edit") || opts?.assumeEditable) {
    if (imgEl.dataset.feHqSrc !== (url || "")) imgEl.dataset.feHqSrc = url || "";
    _applyEditableSrcsetHQ(imgEl, url, cssW, cssH);
    return;
  }

  if (!url) { imgEl.removeAttribute("src"); imgEl.dataset.feHqSrc = ""; return; }

  // Ignore a repeat request for the same url (re-render dedup)
  if (imgEl.dataset.feHqSrc === url) return;
  imgEl.dataset.feHqSrc = url;

  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const k = 2; // oversample factor
  const tw = Math.max(1, Math.ceil((cssW || 98) * dpr * k));
  const th = Math.max(1, Math.ceil((cssH || 80) * dpr * k));
  const key = `${url}|${tw}x${th}`;

  // Apply an already-computed result synchronously so a re-render does not flash the
  // low-quality original. A null value means keep the original.
  if (_hqValue.has(key)) {
    const v = _hqValue.get(key);
    imgEl.src = v || url;
    return;
  }

  imgEl.src = url; // first sight of this image: show the original, swap when ready
  feHQImageDownscale(url, tw, th).then(dataURL => {
    if (!dataURL) return;
    if (imgEl.dataset.feHqSrc !== url) return; // swapped to another image meanwhile
    imgEl.src = dataURL;
  });
}

// ─── Actor sheet portraits (all systems) ─────────────────────────────────────

function _rootEl(html) {
  // v13 passes a jQuery wrapper, v14 an HTMLElement. Only unwrap when it really is jQuery —
  // on a <form>, html[0] returns the first form control, not the form.
  if (html && html.jquery) return html[0] ?? null;
  if (html instanceof HTMLElement) return html;
  return html?.[0] ?? html ?? null;
}

function _displaySize(imgEl) {
  const r = imgEl.getBoundingClientRect();
  let w = r.width, h = r.height;
  if (!w || !h) {
    const cs = getComputedStyle(imgEl);
    w = parseFloat(cs.width) || 0;
    h = parseFloat(cs.height) || 0;
  }
  return { w: Math.round(w) || 150, h: Math.round(h) || 200 };
}

// Actor sheet portrait selectors, per system: dx3rd uses img.profile-img, Tidy5e
// img.actor-image, stock dnd5e (quadrone) an unclassed [data-action="showArtwork"] img, and
// generic Foundry img.profile / [data-edit="img"]. Chosen to match only large portrait
// images, never small icons.
//
// MUST KEEP — every match here is processed as `assumeEditable` (see _processSheetPortraits),
// never as a plain display image, EVEN THOUGH some of these selectors (showArtwork /
// showPortraitArtwork) exist specifically to catch the LOCKED-sheet state where no
// [data-edit] attribute is present yet. Verified live in Tidy5e's bundled ActorPortrait
// component: `set_attribute(img, "data-edit", context.unlocked ? "img" : null)` — the SAME
// <img> node loses/gains data-edit purely from the lock toggle, a client-side Svelte state
// change that fires NO renderActorSheet(V2) hook. If this function ever substituted `src`
// while locked (data-edit absent), unlocking afterward only flips data-edit back on — Svelte's
// reactive `set_attribute(img, "src", actor.img)` does not re-run (its dependency, actor.img,
// never changed), so the already-corrupted data: URL `src` survives into the now-`[data-edit]`
// element untouched. The next unrelated form submit (any submitOnChange field) then has
// FormDataExtended read that data: URL as the "img" field and Foundry uploads it as a new
// ~300px file, permanently replacing the real portrait — reproduced 2026-09-03, actor.img
// still low-res after closing and reopening the sheet. assumeEditable makes every sheet
// portrait always go through the srcset-safe path regardless of the CURRENT data-edit state.
const FE_SHEET_PORTRAIT_SELECTOR = [
  "img.profile-img",
  "img.actor-image",
  "img.profile",
  'img[data-edit="img"]',
  // On stock dnd5e (quadrone) the data-action sits on the <img> itself, unlike Tidy.
  'img[data-action="showArtwork"]',
  'img[data-action="showPortraitArtwork"]',
  '[data-action="showArtwork"] img',
  '[data-action="showPortraitArtwork"] img',
].join(", ");

function _processSheetPortraits(html) {
  const root = _rootEl(html);
  if (!root?.querySelectorAll) return;
  const seen = new Set();
  for (const img of root.querySelectorAll(FE_SHEET_PORTRAIT_SELECTOR)) {
    if (img.tagName !== "IMG" || seen.has(img)) continue;
    seen.add(img);
    const url = img.getAttribute("src");
    if (!url || url.startsWith("data:")) continue;
    const { w, h } = _displaySize(img);
    feApplyHQPortrait(img, url, w, h, { assumeEditable: true });
  }
}

Hooks.on("renderActorSheet", (app, html) => _processSheetPortraits(html));
Hooks.on("renderActorSheetV2", (app, html) => _processSheetPortraits(html));

// ─── Sidebar directory thumbnails (deferred) ─────────────────────────────────
// Use Foundry's already loaded image. The general HQ path fetches the original and
// decodes a second bitmap just to discover dimensions we already have here.
const _pendingThumbs = new Map();
let _thumbBusy = false;
let _thumbObserver = null;

// Chrome's native lazy loading can still request several screens of full-size
// portraits. Keep the real src for other modules, masking it until the row is visible.
const _blankPixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const _blankThumb = _blankPixel + " 1x";
const _visibleActors = new Map();
let _actorFrame = null;

function _thumbSize(rect) {
  const k = 2 * Math.min(3, window.devicePixelRatio || 1);
  return [Math.ceil(rect.width * k), Math.ceil(rect.height * k)];
}

function _startActorImages() {
  _actorFrame = null;
  let starts = 0;
  for (const [img, rect] of _visibleActors) {
    _visibleActors.delete(img);
    if (!img.isConnected || img.srcset !== _blankThumb) continue;
    const url = img.getAttribute("src");
    const [tw, th] = _thumbSize(rect);
    const cached = _hqValue.get(`${url}|${tw}x${th}`);
    if (cached && !img.hasAttribute("data-edit")) {
      img.dataset.feHqSrc = url;
      img.src = cached;
      _thumbObserver.unobserve(img);
    } else {
      img.addEventListener("load", _thumbLoaded, { once: true });
      starts++;
    }
    img.removeAttribute("srcset");
    if (starts === 2) break;
  }
  if (_visibleActors.size) _actorFrame = requestAnimationFrame(_startActorImages);
}

async function _resizeThumb(img, rect) {
  const url = img.getAttribute("src");
  if (!img.isConnected || !_canDownscaleUrl(url) || img.hasAttribute("data-edit")) return;
  const [tw, th] = _thumbSize(rect);
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!tw || !th || w <= tw || h <= th) return;
  const key = `${url}|${tw}x${th}`;
  let value = _hqValue.get(key);
  if (value === undefined) {
    if (_hqCache.has(key)) value = await _hqCache.get(key);
    else {
      const scale = Math.max(tw / w, th / h);
      const resizeWidth = Math.round(w * scale), resizeHeight = Math.round(h * scale);
      const bmp = await createImageBitmap(img, { resizeWidth, resizeHeight, resizeQuality: "high" });
      if (!img.isConnected || img.getAttribute("src") !== url) { bmp.close(); return; }
      value = _encodeBitmap(bmp, resizeWidth, resizeHeight);
      if (value && !_hqCache.has(key)) {
        _hqCache.set(key, Promise.resolve(value));
        _hqValue.set(key, value);
        _hqEvict();
      }
    }
  }
  if (!value || !img.isConnected || img.getAttribute("src") !== url || img.hasAttribute("data-edit")) return;
  img.dataset.feHqSrc = url;
  img.src = value;
}

function _scheduleThumb() {
  if (_thumbBusy || !_pendingThumbs.size) return;
  _thumbBusy = true;
  const run = async () => {
    try {
      for (const [img, rect] of _pendingThumbs) {
        _pendingThumbs.delete(img);
        _thumbObserver.unobserve(img);
        if (!img.isConnected) continue;
        await _resizeThumb(img, rect);
        break;
      }
    } catch { /* Unsupported bitmap source or decode failure: keep the original. */ }
    finally { _thumbBusy = false; _scheduleThumb(); }
  };
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 500 });
  else setTimeout(run, 32);
}

function _thumbLoaded(event) {
  // Re-observe for current visibility and dimensions after lazy loading.
  const img = event.target;
  _thumbObserver.unobserve(img);
  if (img.isConnected) _thumbObserver.observe(img);
}

function _thumbIO() {
  if (_thumbObserver) return _thumbObserver;
  _thumbObserver = new IntersectionObserver(entries => {
    for (const e of entries) {
      const img = e.target;
      if (!e.isIntersecting) {
        _visibleActors.delete(img);
        _pendingThumbs.delete(img);
        img.removeEventListener("load", _thumbLoaded);
      } else if (img.srcset === _blankThumb) _visibleActors.set(img, e.boundingClientRect);
      else if (img.naturalWidth > 0 && img.currentSrc !== _blankPixel) _pendingThumbs.set(img, e.boundingClientRect);
      else img.addEventListener("load", _thumbLoaded, { once: true });
    }
    if (_visibleActors.size && _actorFrame === null) _actorFrame = requestAnimationFrame(_startActorImages);
    _scheduleThumb();
  });
  return _thumbObserver;
}

function _processDirectoryThumbs(html, actors) {
  const root = _rootEl(html);
  if (!root?.querySelectorAll) return;
  const io = _thumbIO();
  for (const img of root.querySelectorAll("img.thumbnail")) {
    if (img.dataset.feThumbObs) continue;          // already observed in this render
    img.dataset.feThumbObs = "1";
    img.decoding = "async";
    if (actors && img.loading === "lazy" && !img.naturalWidth && !img.srcset
      && !img.hasAttribute("data-edit") && _canDownscaleUrl(img.getAttribute("src"))) {
      img.srcset = _blankThumb;
    }
    io.observe(img);
  }
}

// Only observe directories that shrink a full-resolution source into a small thumbnail:
// Actor (thumbnail === actor.img, a 10-30x reduction) and Scene (background-derived).
// Item/Journal/Cards/RollTable are 64px icons and SVGs — measured over 5424 dnd5e items,
// zero needed downscaling — so observing them would register thousands of useless
// IntersectionObservers and burn work on every scroll.
for (const hook of ["renderActorDirectory", "renderSceneDirectory"]) {
  Hooks.on(hook, (app, html) => _processDirectoryThumbs(html, hook === "renderActorDirectory"));
}
