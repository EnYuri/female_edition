import { feLocalize, feFormat } from "./fe-i18n.js";
import { feRegisterSetting } from "./fe-settings-data.js";

// Chat Images integration (ported from chat-images, adapted for female_edition)
// Features:
//  - Upload button + preview tray in chat form
//  - Paste / drag&drop images into chat
//  - Convert !ci|...! shortcode into image embeds
//  - Click to open image popout

import { MODULE_ID, feSetting } from "./fe-chat-enhance.js";
import { feChatInputCreateOptions } from "./fe-util.js";
import { FE_CONFLICT_FEATURE, feIsConflictFeatureSuppressed } from "./fe-conflict-state.js";
import {
  CI_MAX_UPLOAD_MB_KEY,
  ciMaxUploadMB,
  ciMaxUploadBytes,
  ciNormalizeUploadDirectory,
  ciCanUploadDirect,
  ciHasUploadAuthorityOnline,
  ciEnsureUploadDirectory,
  ciUploadImageDirect,
  ciUploadImageViaAuthority,
  ciRegisterImageUploadSocket,
} from "./fe-chat-image-upload.js";

const CI = Object.freeze({
  ENABLED: "chatImagesEnabled",
  SHOW_BUTTON: "chatImagesShowButton",
  UPLOAD_LOCATION: "chatImagesUploadLocation",
  MAX_UPLOAD_MB: CI_MAX_UPLOAD_MB_KEY,
});

const CI_STATE = {
  pending: [],
  busy: false,
};

const CI_SHORTCODE_RE = /!\s*ci\s*\|\s*(.+?)\s*!/gi;
const CI_IMAGE_FILE_RE = /\.(gif|png|jpe?g|webp|svg|bmp|tif|tiff|avif)(\?.*)?$/i;
const CI_HTML_IGNORES = ["static.wikia"];

function ciGet(key) {
  return feSetting(key);
}

function ciConflictSuppressed() {
  return feIsConflictFeatureSuppressed(FE_CONFLICT_FEATURE.CHAT_IMAGES);
}

function ciEnabled() {
  try {
    return !!ciGet(CI.ENABLED) && !ciConflictSuppressed();
  } catch {
    return false;
  }
}

function ciShowButton() {
  try {
    return !!ciGet(CI.SHOW_BUTTON);
  } catch {
    return false;
  }
}

function ciUploadLocation() {
  try {
    return ciNormalizeUploadDirectory(ciGet(CI.UPLOAD_LOCATION)) || "uploaded-chat-images";
  } catch {
    return "uploaded-chat-images";
  }
}

function ciRandomId() {
  try {
    return foundry?.utils?.randomID?.() || Math.random().toString(36).slice(2);
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

// Routes through core foundry.utils.escapeHTML (& < > " ') with a self-contained
// fallback, matching the module-wide HTML-escape convention.
function ciEscapeHtml(str) {
  const s = String(str ?? "");
  return globalThis.foundry?.utils?.escapeHTML?.(s)
    ?? s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
}

function ciGetImagePopoutClass() {
  return foundry?.applications?.apps?.ImagePopout || globalThis.ImagePopout;
}

function ciRevokeObjectUrl(src) {
  try {
    if (typeof src === "string" && src.startsWith("blob:")) URL.revokeObjectURL(src);
  } catch {}
}

function ciGetPendingArea(root = document) {
  return root.querySelector?.("#ci-chat-upload-area") || null;
}

function ciGetPendingStrip(root = document) {
  return ciGetPendingArea(root)?.querySelector?.(".ci-upload-area-images") || null;
}

function ciFind(root = document, selector) {
  try {
    return root?.querySelector?.(selector) || null;
  } catch {
    return null;
  }
}

function ciGetTextarea(root = document) {
  const sel = "#chat-message, textarea#chat-message, .chat-message-input, .chat-form textarea";
  let all;
  try { all = Array.from(root?.querySelectorAll?.(sel) ?? []); } catch { all = []; }
  if (!all.length) return null;
  // v14 renders a chat input BOTH in the open sidebar (chat tab) and in the
  // #chat-notifications column (collapsed / notification view). The notifications
  // input precedes the sidebar one in DOM order, so a naive first-match anchors
  // the preview tray to the LEFT of the open sidebar. Prefer a VISIBLE input
  // docked in #sidebar; fall back to any visible input, then the first.
  const visible = all.filter((el) => { try { return el.getClientRects().length > 0; } catch { return false; } });
  const pool = visible.length ? visible : all;
  return pool.find((el) => el.closest?.("#sidebar")) || pool[0] || null;
}

function ciGetChatForm(root = document) {
  return ciFind(root, ".chat-form, #chat-form, form.chat-form") || null;
}

function ciGetChatControls(root = document) {
  return ciFind(root, ".chat-controls, #chat-controls") || null;
}

function ciGetPendingItems() {
  return CI_STATE.pending;
}

function ciSetAreaVisibility(root = document) {
  const area = ciGetPendingArea(root);
  if (!area) return;
  area.classList.toggle("hidden", ciGetPendingItems().length === 0);
}

function ciRemovePendingById(id, root = document) {
  const idx = CI_STATE.pending.findIndex((p) => p.id === id);
  if (idx >= 0) {
    const [item] = CI_STATE.pending.splice(idx, 1);
    ciRevokeObjectUrl(item?.previewUrl);
  }
  const tile = root.querySelector?.(`#ci-chat-upload-area [data-ci-pending-id="${CSS.escape(String(id))}"]`);
  tile?.remove?.();
  ciSetAreaVisibility(root);
}

function ciClearPending(root = document) {
  while (CI_STATE.pending.length) {
    const item = CI_STATE.pending.pop();
    ciRevokeObjectUrl(item?.previewUrl);
  }
  const strip = ciGetPendingStrip(root);
  if (strip) strip.textContent = "";
  ciSetAreaVisibility(root);
}

function ciAddPendingTile(item, root = document) {
  const strip = ciGetPendingStrip(root);
  if (!strip) return;
  const doc = strip.ownerDocument || document;
  const tile = doc.createElement("div");
  tile.className = "ci-upload-area-image";
  tile.dataset.ciPendingId = String(item.id);

  const remove = doc.createElement("i");
  remove.className = "ci-remove-image-icon fa-regular fa-circle-xmark";
  remove.title = feLocalize("FE.Common.Remove");
  remove.addEventListener("click", () => ciRemovePendingById(item.id, root));

  const img = doc.createElement("img");
  img.className = "ci-image-preview";
  img.src = item.previewUrl || item.src || item.imageSrc || "";
  img.alt = item.name || "image";
  img.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    ciOpenImagePopout(img.currentSrc || img.src);
  });

  tile.append(remove, img);
  strip.appendChild(tile);
}

function ciNormalizePendingItem(raw) {
  const id = raw?.id || ciRandomId();
  const file = raw?.file || null;
  const src = String(raw?.src || raw?.imageSrc || "").trim();
  if (!file && !src) return null;
  const previewUrl = file ? (raw.previewUrl || URL.createObjectURL(file)) : src;
  return {
    id,
    file,
    src,
    previewUrl,
    name: String(raw?.name || file?.name || "image"),
    type: String(raw?.type || file?.type || "image/*"),
  };
}

function ciPushPending(raw, root = document) {
  const item = ciNormalizePendingItem(raw);
  if (!item) return;
  CI_STATE.pending.push(item);
  ciAddPendingTile(item, root);
  ciSetAreaVisibility(root);
}

function ciExtractClipboardHtmlImages(dataTransfer) {
  try {
    const html = dataTransfer?.getData?.("text/html");
    if (!html) return [];
    const doc = new DOMParser().parseFromString(html, "text/html");
    const imgs = Array.from(doc.querySelectorAll("img[src]"));
    return imgs
      .map((img) => String(img.getAttribute("src") || "").trim())
      .filter((src) => src && !CI_HTML_IGNORES.some((frag) => src.includes(frag)));
  } catch {
    return [];
  }
}

function ciExtractFiles(dataTransfer) {
  const files = [];
  try {
    const items = Array.from(dataTransfer?.items || []);
    for (const item of items) {
      if (item?.kind !== "file") continue;
      const file = item.getAsFile?.();
      if (file?.type?.startsWith?.("image/")) files.push(file);
    }
    if (files.length) return files;
  } catch {}

  try {
    const list = Array.from(dataTransfer?.files || []);
    return list.filter((file) => file?.type?.startsWith?.("image/"));
  } catch {
    return [];
  }
}

// data: URL → blob: URL. Current Chromium blocks top-level navigation to a data: URL but
// allows blob:, so embedded base64 images are converted before opening a browser window.
function ciDataUrlToBlobUrl(dataUrl) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(dataUrl));
  if (!m) return null;
  const mime = m[1] || "application/octet-stream";
  const body = m[3] ?? "";
  let bytes;
  if (m[2]) {
    const bin = atob(body);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(body));
  }
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

// Screen-centred popup features. window.open's third argument MUST be non-empty: with no
// window features the UA decides, and Chromium always picks a tab. popup=yes plus
// width/height is what actually produces a separate OS window. (feOpenChatArchiveWindow in
// fe-chat-archive.js passes features for the same reason.)
function ciBuildPopupFeatures() {
  try {
    const availW = Math.max(320, Number(window.screen?.availWidth) || 1280);
    const availH = Math.max(320, Number(window.screen?.availHeight) || 800);
    const width = Math.round(Math.min(1280, availW - 80));
    const height = Math.round(Math.min(900, availH - 80));
    const left = Math.max(0, Math.round((availW - width) / 2));
    const top = Math.max(0, Math.round((availH - height) / 2));
    return `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;
  } catch {
    return "popup=yes,width=1100,height=800";
  }
}

// Open the image in a real browser window (the "새 창으로 보기" = "open in new window"
// ImagePopout header button).
// Relative paths are absolutised; data: is converted to blob: to dodge the navigation block.
function ciOpenImageInBrowser(src) {
  if (!src) return;
  let url = String(src);
  let ownedBlobUrl = null;
  let browserWin = null;
  try {
    if (url.startsWith("data:")) {
      ownedBlobUrl = ciDataUrlToBlobUrl(url);
      url = ownedBlobUrl || url;
    }
    else url = new URL(url, document.baseURI).href;
  } catch {}
  try {
    // Open a same-origin blank page first so popup blocking remains detectable,
    // sever its access to the Foundry window, then navigate to the image URL.
    browserWin = window.open("about:blank", "_blank", ciBuildPopupFeatures());
    if (!browserWin) {
      if (ownedBlobUrl) URL.revokeObjectURL(ownedBlobUrl);
      ui?.notifications?.warn?.(feLocalize("FE.ChatImages.ciOpenImageInBrowser"));
      return;
    }
    browserWin.opener = null;
    browserWin.location.replace(url);
    // The new document only needs the object URL while loading. Delay revocation
    // enough for large embedded images and slow local clients to finish.
    if (ownedBlobUrl) setTimeout(() => URL.revokeObjectURL(ownedBlobUrl), 60_000);
  } catch {
    try { browserWin?.close?.(); } catch { /* no-op */ }
    if (ownedBlobUrl) URL.revokeObjectURL(ownedBlobUrl);
    ui?.notifications?.warn?.(feLocalize("FE.ChatImages.ciOpenImageInBrowser2"));
  }
}

// Currently open image windows: src → app. Drives ciOpenImagePopout's toggle decision.
const _ciOpenPopouts = new Map();

// ImagePopout (AppV2) subclass that adds an "open in browser" frame button immediately left
// of the close button.
let _ciImagePopoutSub = null;
function ciGetImagePopoutSubclass() {
  if (_ciImagePopoutSub) return _ciImagePopoutSub;
  const Base = foundry?.applications?.apps?.ImagePopout;
  if (!Base) return null; // legacy (v11/v12): no AppV2 ImagePopout → use the fallback path
  _ciImagePopoutSub = class FeChatImagePopout extends Base {
    static DEFAULT_OPTIONS = {
      // Deep-merges with the parent's actions (shareImage).
      actions: { feOpenInBrowser: function () { ciOpenImageInBrowser(this.options?.src); } },
    };
    _getFrameButtons(options) {
      const buttons = super._getFrameButtons(options);
      buttons.push({ // last in the array = immediately left of close
        icon: "fa-solid fa-up-right-from-square",
        action: "feOpenInBrowser",
        label: feLocalize("FE.ChatImages.label"),
      });
      return buttons;
    }
    // Clicking the enlarged image closes the window, same as the X button.
    _onRender(context, options) {
      super._onRender?.(context, options);
      try {
        const img = this.element?.querySelector?.(".window-content img") ?? this.element?.querySelector?.("img");
        if (img && img.dataset.feClickClose !== "1") {
          img.dataset.feClickClose = "1";
          img.classList.add("fe-ci-zoom-out");
          img.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this.close();
          });
        }
      } catch {}
    }
    // Drop the tracking entry however the window closes (X, ESC, …) so the next click
    // reopens it. _preClose, NOT _onClose: core's #close awaits the close animation
    // (_awaitTransition, up to 1000ms) before calling _onClose, and a click during that
    // window would find the stale entry and be spent closing instead of opening.
    async _preClose(options) {
      await super._preClose?.(options);
      if (_ciOpenPopouts.get(this.options?.src) === this) _ciOpenPopouts.delete(this.options.src);
    }
  };
  return _ciImagePopoutSub;
}

// Open a chat image enlarged in an in-app ImagePopout. Clicking the same image again closes
// the existing window (click = toggle); otherwise windows would pile up without limit.
function ciOpenImagePopout(src) {
  try {
    // Present in the map = open OR opening → always close. Do NOT test `rendered`:
    // render(true) is async, so a still-rendering window reports false and a rapid second
    // click would build another window instead of closing this one.
    const open = _ciOpenPopouts.get(src);
    if (open) { _ciOpenPopouts.delete(src); open.close(); return; }

    const Sub = ciGetImagePopoutSubclass();
    let app = null;
    if (Sub) app = new Sub({ src, editable: false, shareable: true });
    else {
      // Legacy fallback (v11/v12): the (src, options) signature.
      const Popout = ciGetImagePopoutClass();
      if (Popout) app = new Popout(src, { editable: false, shareable: true });
      // AppV1 has no _onClose hook, so wrap the instance's close to clear the entry.
      if (app) {
        const close = app.close.bind(app);
        app.close = (...args) => { _ciOpenPopouts.delete(src); return close(...args); };
      }
    }
    if (!app) return;
    _ciOpenPopouts.set(src, app);
    app.render(true);
  } catch {}
}

// Bind click-to-enlarge on every image inside .message-content — uploads, embeds, markdown
// and card art alike. Header portraits live outside .message-content and are image-hover's
// job. Images inside interactive card elements (a/button/[data-action]) are left alone,
// since those already have their own click behaviour.
// One <i> builder for the three icon-only controls this file creates. `doc` matters:
// the chat input can live in a popout, and these nodes must belong to that document.
function ciIconEl(doc, className) {
  const i = doc.createElement("i");
  i.className = className;
  return i;
}

function ciBindRenderedImages(root) {
  if (!root?.querySelectorAll) return;
  for (const img of root.querySelectorAll(".message-content img")) {
    if (img.dataset.feCiBound === "1") continue;
    if (img.closest("a, button, [data-action]")) continue;
    img.dataset.feCiBound = "1";
    img.classList.add("fe-ci-zoom-in");
    img.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const src = img.dataset?.feHqSrc || img.currentSrc || img.getAttribute("src") || img.src;
      if (src) ciOpenImagePopout(src);
    });
  }
}

function ciShortcodeToHtml(text) {
  return String(text ?? "").replace(CI_SHORTCODE_RE, (_m, raw) => {
    const src = String(raw || "").trim();
    if (!src || !CI_IMAGE_FILE_RE.test(src)) return _m;
    const safeSrc = ciEscapeHtml(src);
    return `<div class="ci-message"><div class="ci-message-image"><img src="${safeSrc}" alt="image"></div></div>`;
  });
}

function ciGetMessageStyleOOC() {
  const styles = CONST?.CHAT_MESSAGE_STYLES;
  return styles?.OOC ?? 1;
}

// The data-URL fallback (used when neither a direct nor a proxied upload is
// available) shares the SAME limit as the upload paths — deliberately, and it is
// the stricter of the two needs: a data URL is stored inside ChatMessage content
// in the database and re-sent to every client on every render, so it must never be
// allowed to exceed what an actual upload would have been.

async function ciFileToDataUrl(file) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("File read failed"));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

async function ciResolvePendingSource(item) {
  if (!item?.file) return item?.src || item?.previewUrl || "";

  if (ciCanUploadDirect()) {
    try {
      return await ciUploadImageDirect(item.file, ciUploadLocation());
    } catch (error) {
      console.warn(feLocalize("FE.Diagnostics.ChatImages.ciResolvePendingSource"), error);
    }
  }

  if (ciHasUploadAuthorityOnline()) {
    try {
      return await ciUploadImageViaAuthority(item.file);
    } catch (error) {
      console.warn(feLocalize("FE.Diagnostics.ChatImages.ciResolvePendingSource2"), error);
      ui?.notifications?.warn?.(feFormat("FE.ChatImages.ciResolvePendingSource", { value1: item.name || "image" }));
    }
  }

  // Fallback: embed as data URL so players without upload permission can still send images.
  // Guard against excessively large files — they bloat the DB and every client's network traffic.
  if ((item.file.size ?? 0) > ciMaxUploadBytes()) {
    const mb = (item.file.size / 1024 / 1024).toFixed(1);
    ui?.notifications?.error?.(
      feFormat("FE.ChatImages.ciResolvePendingSource2", { value1: item.name || "image", mb: mb, value3: ciMaxUploadMB() }),
      { permanent: false }
    );
    return "";
  }

  try {
    return await ciFileToDataUrl(item.file);
  } catch {
    return item.previewUrl || "";
  }
}

function ciBuildMessageHtml(items, note) {
  const images = items
    .map((item) => {
      const src = ciEscapeHtml(item.src || "");
      const alt = ciEscapeHtml(item.name || "image");
      return `<div class="ci-message-image"><img src="${src}" alt="${alt}"></div>`;
    })
    .join("");

  const notes = String(note || "").trim();
  const noteHtml = notes
    ? `<div class="ci-notes">${ciEscapeHtml(notes).replace(/\n/g, "<br>")}</div>`
    : "";
  return `<div class="ci-message">${images}</div>${noteHtml}`;
}

async function ciHandleSubmit(ev, root = document) {
  if (!ciEnabled()) return;
  if (!ciGetPendingItems().length) return;
  ev?.preventDefault?.();
  ev?.stopPropagation?.();
  try { ev?.stopImmediatePropagation?.(); } catch {}
  await ciSendPending(root);
}

function ciEnsureUploadArea(root = document) {
  const textarea = ciGetTextarea(root);
  const chatForm = ciGetChatForm(root);
  const controls = ciGetChatControls(root);
  if (!textarea && !chatForm && !controls) return null;

  // Find the existing tray ANYWHERE (it may have been left in a different chat
  // container after the input reparented), not just under `root`.
  let area = ciGetPendingArea(root) || ciGetPendingArea(document);
  if (!area) {
    const anchor = textarea || chatForm || controls;
    const doc = anchor?.ownerDocument || document;
    area = doc.createElement("div");
    area.id = "ci-chat-upload-area";
    area.className = "hidden";

    const strip = doc.createElement("div");
    strip.className = "ci-upload-area-images";
    const actions = doc.createElement("div");
    actions.className = "ci-upload-area-actions";

    const send = doc.createElement("a");
    send.className = "ci-send-all";
    send.title = feLocalize("FE.ChatImages.title");
    send.append(ciIconEl(doc, "fa-solid fa-paper-plane"));
    send.addEventListener("click", async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      try { ev.stopImmediatePropagation?.(); } catch {}
      await ciSendPending(root);
    });

    const clear = doc.createElement("a");
    clear.className = "ci-clear-all";
    clear.title = feLocalize("FE.ChatImages.title2");
    clear.append(ciIconEl(doc, "fa-solid fa-trash"));
    clear.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      try { ev.stopImmediatePropagation?.(); } catch {}
      ciClearPending(root);
    });

    actions.append(send, clear);
    area.append(strip, actions);
  }

  // Dock the tray immediately before the CURRENT chat input every refresh,
  // relocating it if the input reparented (v14 moves the input between the open
  // sidebar and the #chat-notifications column). Without this the tray gets
  // stranded left of the open sidebar where the notification input lives.
  const ref = textarea || controls || chatForm;
  if (ref?.parentNode && area.nextElementSibling !== ref) {
    ref.parentNode.insertBefore(area, ref);
  }

  const strip = ciGetPendingStrip(root);
  if (strip) {
    // Only rebuild if the strip's tiles don't match the current pending list.
    // ciRefreshUi is called on every renderChatLog (= every new message), so rebuilding
    // unconditionally would destroy and recreate all tiles for every chat message received.
    const pendingIds = ciGetPendingItems().map((p) => String(p.id));
    const domIds = Array.from(strip.querySelectorAll("[data-ci-pending-id]"))
      .map((el) => String(el.dataset.ciPendingId ?? ""));
    const alreadyInSync = pendingIds.length === domIds.length
      && pendingIds.every((id, i) => id === domIds[i]);
    if (!alreadyInSync) {
      strip.textContent = "";
      for (const item of ciGetPendingItems()) ciAddPendingTile(item, root);
    }
  }
  ciSetAreaVisibility(root);
  return area;
}

function ciEnsureUploadButton(root = document) {
  const controls = ciGetChatControls(root);
  if (!controls) return;

  const existingBtn = root.querySelector?.("#ci-upload-image");
  const existingInput = root.querySelector?.("#ci-upload-image-hidden-input");

  if (!ciEnabled() || !ciShowButton()) {
    existingBtn?.remove?.();
    existingInput?.remove?.();
    return;
  }

  let btn = existingBtn;
  let input = existingInput;
  const doc = controls.ownerDocument || document;

  if (!btn) {
    btn = doc.createElement("a");
    btn.id = "ci-upload-image";
    btn.title = feLocalize("FE.ChatImages.title3");
    btn.setAttribute("role", "button");
    btn.append(ciIconEl(doc, "fas fa-images"));
    const target = controls.querySelector?.(".control-buttons") || controls;
    target.appendChild(btn);
  }

  if (!input) {
    input = doc.createElement("input");
    input.id = "ci-upload-image-hidden-input";
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    controls.appendChild(input);
  }

  if (btn.dataset.feCiBound !== "1") {
    btn.dataset.feCiBound = "1";
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      input?.click?.();
    });
  }

  if (input.dataset.feCiBound !== "1") {
    input.dataset.feCiBound = "1";
    input.addEventListener("change", () => {
      const files = Array.from(input.files || []).filter((file) => file?.type?.startsWith?.("image/"));
      for (const file of files) ciPushPending({ file, name: file.name, type: file.type }, root);
      input.value = "";
    });
  }
}

function ciHandleTransfer(event, root = document) {
  if (!ciEnabled()) return false;
  const data = event?.clipboardData || event?.dataTransfer;
  if (!data) return false;

  const stop = () => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    try { event?.stopImmediatePropagation?.(); } catch {}
  };

  const files = ciExtractFiles(data);
  if (files.length) {
    stop();
    for (const file of files) ciPushPending({ file, name: file.name, type: file.type }, root);
    try { ciGetTextarea(root)?.focus?.(); } catch {}
    return true;
  }

  const urls = ciExtractClipboardHtmlImages(data);
  if (urls.length) {
    stop();
    for (const src of urls) ciPushPending({ src, name: src.split("/").pop() || "image" }, root);
    try { ciGetTextarea(root)?.focus?.(); } catch {}
    return true;
  }
  return false;
}

async function ciSendPending(root = document) {
  if (!ciEnabled()) return false;
  if (CI_STATE.busy) return false;
  // Snapshot before the first await, including private-command resolution.
  const pending = [...ciGetPendingItems()];
  if (!pending.length) return false;

  CI_STATE.busy = true;
  const textarea = ciGetTextarea(root);

  try {
    const original = textarea?.value ?? "";
    let note = original;
    if (note && textarea.localName === "prose-mirror") {
      const doc = foundry.prosemirror.dom.parseString(note);
      note = doc.textBetween(0, doc.content.size, "\n", node => node.type.name === "hard_break" ? "\n" : "");
    }
    // The attachment tray consumes Enter before ChatLog sees it. Resolve only
    // explicit whisper commands through core, including permissions and /reply,
    // before uploading. Never send a failed command as a public caption.
    const chatData = {};
    const text = note.trimStart();
    const privateCommand = /^\/(?:w(?:hisper)?|gm|players|reply)(?:\s|$)/i.test(text);
    const createOptions = privateCommand ? {} : feChatInputCreateOptions();
    if (privateCommand) {
      const chat = ui.chat;
      // A bare /gm or /reply with an image has no caption. Core's patterns
      // still require a space after the command.
      const [command, match, handler] = chat?.constructor?.parse?.(text + " ") ?? [];
      if (!["whisper", "gm", "players", "reply"].includes(command) || typeof handler !== "function") {
        ui.notifications?.warn?.(feLocalize("FE.ChatImages.whisperUnavailable"));
        return false;
      }
      const result = await handler.call(chat, command, match, chatData, createOptions);
      if (result === false || !Array.isArray(chatData.whisper) || !chatData.whisper.length) {
        ui.notifications?.warn?.(feLocalize("FE.ChatImages.whisperUnavailable"));
        return false;
      }
      note = String(chatData.content ?? "").replace(/<br>/g, "\n").trimEnd();
    }
    const resolved = [];
    for (const item of pending) {
      if (!ciEnabled() || !ciGetPendingItems().includes(item)) return false;
      const src = await ciResolvePendingSource(item);
      if (!src) continue;
      resolved.push({ ...item, src });
    }
    if (resolved.length !== pending.length) {
      ui?.notifications?.warn?.(feLocalize("FE.ChatImages.ciSendPending"));
      return false;
    }

    // Removing an attachment while uploading cancels the batch. New items
    // belong to the next message, even if they use the same file.
    if (!ciEnabled() || pending.some(item => !ciGetPendingItems().includes(item))) return false;
    const created = await ChatMessage.create({
      ...chatData,
      content: ciBuildMessageHtml(resolved, note),
      // v14 uses `style`, v13 uses `type` (same OOC value). Set the right field.
      ...(CONST?.CHAT_MESSAGE_STYLES ? { style: ciGetMessageStyleOOC() } : { type: ciGetMessageStyleOOC() }),
      // v13+: author replaces the deprecated user field. Keep user as fallback for v12.
      author: game.user?.id,
    }, createOptions);
    if (!created) return false;

    if (textarea && textarea.value === original) textarea.value = "";
    for (const item of pending) {
      if (ciGetPendingItems().includes(item)) ciRemovePendingById(item.id, root);
    }
    return true;
  } catch (err) {
    console.error(feLocalize("FE.Diagnostics.ChatImages.ciSendPending"), err);
    ui?.notifications?.error?.(feLocalize("FE.ChatImages.ciSendPending2"));
    return false;
  } finally {
    CI_STATE.busy = false;
  }
}

function ciBindChatForm(root = document) {
  const chatForm = ciGetChatForm(root);
  const textarea = ciGetTextarea(root);
  const controls = ciGetChatControls(root);
  if (!chatForm && !textarea && !controls) return;

  const bindTransfer = (el) => {
    if (!el || el.dataset?.feCiTransferBound === "1") return;
    el.dataset.feCiTransferBound = "1";
    el.addEventListener("paste", (ev) => { ciHandleTransfer(ev, root); }, true);
    el.addEventListener("drop", (ev) => { ciHandleTransfer(ev, root); }, true);
    el.addEventListener("dragover", (ev) => {
      if (!ciEnabled()) return;
      if ((ev.dataTransfer?.types || []).length) {
        ev.preventDefault();
        ev.stopPropagation();
        try { ev.stopImmediatePropagation?.(); } catch {}
      }
    }, true);
  };

  const bindSubmitKey = (el) => {
    if (!el || el.dataset?.feCiKeyBound === "1") return;
    el.dataset.feCiKeyBound = "1";
    el.addEventListener("keydown", async (ev) => {
      if (!ciEnabled() || !ciGetPendingItems().length) return;
      if (ev.key !== "Enter") return;
      if (ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey || ev.isComposing || ev.keyCode === 229) return;
      ev.preventDefault();
      ev.stopPropagation();
      try { ev.stopImmediatePropagation?.(); } catch {}
      if (!ev.repeat) await ciSendPending(root);
    }, true);
  };

  if (chatForm && chatForm.dataset.feCiBound !== "1") {
    chatForm.dataset.feCiBound = "1";
    chatForm.addEventListener("submit", (ev) => ciHandleSubmit(ev, root), true);
  }

  bindTransfer(chatForm);
  bindTransfer(textarea);
  bindTransfer(controls);
  bindSubmitKey(textarea);
}

const _ciRefreshTimers = new WeakMap();

function ciScheduleRefreshUi(rootLike = document, delay = 0) {
  try {
    const root = rootLike?.[0] ?? rootLike ?? document;
    if (!root) return;
    const existing = _ciRefreshTimers.get(root);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      try { ciRefreshUi(root); } catch {}
      finally {
        const cur = _ciRefreshTimers.get(root);
        if (cur === t) _ciRefreshTimers.delete(root);
      }
    }, Math.max(0, Number(delay) || 0));
    _ciRefreshTimers.set(root, t);
  } catch {}
}

function ciRefreshUi(root = document) {
  // The standalone original uses the same legacy #ci-* identifiers. When it
  // owns the feature, do not touch those nodes at all.
  if (ciConflictSuppressed()) return;
  ciEnsureUploadArea(root);
  ciEnsureUploadButton(root);
  ciBindChatForm(root);
  ciBindRenderedImages(root);
  if (!ciEnabled()) ciClearPending(root);
}

function ciRegisterSettings() {
  feRegisterSetting(CI.ENABLED, () => ciScheduleRefreshUi(document, 0));

  feRegisterSetting(CI.SHOW_BUTTON, () => ciScheduleRefreshUi(document, 0));

  feRegisterSetting(CI.UPLOAD_LOCATION, async (value) => {
      const cleaned = ciNormalizeUploadDirectory(value) || "uploaded-chat-images";
      // A world-setting onChange runs on every client. Directory creation and any
      // canonicalizing re-write belong only to the active GM; players may still use
      // this shared path through the bounded GM upload proxy.
      if (game.user !== game.users.activeGM) return;
      if (cleaned !== value) await game.settings.set(MODULE_ID, CI.UPLOAD_LOCATION, cleaned);
      try { await ciEnsureUploadDirectory(cleaned); } catch { /* retry on first upload */ }
    });

  feRegisterSetting(CI.MAX_UPLOAD_MB);
}

Hooks.once("init", () => {
  ciRegisterSettings();
});

Hooks.once("ready", async () => {
  ciRegisterImageUploadSocket({
    getUploadDirectory: ciUploadLocation,
    // The requester's chatImagesEnabled setting owns use of the feature. The
    // authority only enforces conflict suppression plus transport validation;
    // its own personal UI toggle must not disable another user's upload.
    isFeatureEnabled: () => !ciConflictSuppressed(),
  });
  if (!ciEnabled()) return;
  if (game.user?.isGM) {
    try { await ciEnsureUploadDirectory(ciUploadLocation()); } catch { /* retry on first upload */ }
  }
  ciScheduleRefreshUi(document, 0);
});

Hooks.on("renderChatLog", (app, html) => {
  // The input form UI does not need a whole-document refresh every time the log renders.
  // Keep this root-scoped so new/popped-out chat apps get their controls bound without
  // re-scanning the entire document on every log update.
  ciScheduleRefreshUi(app?.element || html || document, 0);
});

// v14: fires when the shared chat-input/controls block is created or reparented.
Hooks.on("renderChatInput", () => {
  ciScheduleRefreshUi(document, 0);
});

Hooks.on("activateChatLog", (app) => {
  ciScheduleRefreshUi(app?.element || document, 0);
});

Hooks.on("collapseSidebar", (_app, collapsed) => {
  if (collapsed) return;
  ciScheduleRefreshUi(document, 0);
});


Hooks.on("renderChatMessageHTML", (_message, html) => {
  if (!ciEnabled()) return;
  const root = html?.ownerDocument ? (html.closest?.("li.chat-message") || html) : document;
  ciBindRenderedImages(root);
});

Hooks.on("preCreateChatMessage", (message, data) => {
  if (!ciEnabled()) return;
  try {
    // Prefer message.content over data.content: feApplyMarkdownOnPreCreate (which runs
    // in an earlier preCreateChatMessage hook in fe-chat-enhance.js) writes its result
    // via message.updateSource(), which updates message.content but NOT data.content.
    // Reading data.content would discard markdown formatting entirely.
    const current = String(message?.content ?? data?.content ?? "");
    const next = ciShortcodeToHtml(current);
    if (next !== current) {
      if (typeof message?.updateSource === "function") message.updateSource({ content: next });
      else if (data) data.content = next;
    }
  } catch {}
});
