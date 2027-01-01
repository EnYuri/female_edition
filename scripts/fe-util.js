import { MODULE_ID } from "./fe-constants.js";

function feIsElementNode(node) {
  return !!node && node.nodeType === 1;
}

function feFormatMediaTime(seconds) {
  if (!Number.isFinite(seconds)) return "∞";
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function feExtractHTMLElement(html) {
  if (!html) return null;
  if (feIsElementNode(html)) return html;
  if (html.jquery && feIsElementNode(html[0])) return html[0];
  if (Array.isArray(html) && feIsElementNode(html[0])) return html[0];
  if (feIsElementNode(html[0])) return html[0];
  return null;
}

function feCreateElementFromHTML(doc, html) {
  try {
    const owner = doc ?? document;
    const tpl = owner.createElement("template");
    tpl.innerHTML = String(html ?? "").trim();
    return tpl.content?.firstElementChild ?? null;
  } catch {
    return null;
  }
}

function feEnsureStyleTag(id, cssText, doc = document) {
  let el = doc.getElementById(id);
  if (!el) {
    el = doc.createElement("style");
    el.id = id;
    doc.head?.appendChild(el);
  }
  el.textContent = String(cssText ?? "");
  return el;
}

// Direct sends bypass ChatLog.processMessage. Snapshot its mode at submit time,
// before any upload, and let core apply recipient and blind rules at creation.
function feChatInputCreateOptions() {
  if (game.release?.generation !== 14) return {};
  const messageMode = game.settings.get("core", "messageMode");
  // Keep the explicit IC alias / OOC image style for ordinary public speech.
  if (messageMode === "ic" || messageMode === "public") return {};
  if (!messageMode || !Object.hasOwn(CONFIG.ChatMessage.modes, messageMode)) {
    throw new Error("female_edition | Cannot determine the selected chat visibility");
  }
  return { messageMode };
}

// Old messages retain foreign flags after a module is disabled. Foundry throws
// on getFlag for an inactive scope, even on ordinary messages with no such flag.
function feHasNarratorFlags(flags) {
  const own = flags?.[MODULE_ID];
  return !!(own?.isNarrator || own?.narratorType || flags?.["narrator-tools"]);
}

function feNormalizeChatMessageId(id) {
  if (!id) return null;
  const s = String(id);
  return s.startsWith("ChatMessage.") ? s.slice("ChatMessage.".length) : s;
}

function feGetMessageIdFromElement(el) {
  const li = el?.closest?.("li.chat-message, #chat-notifications .message") ?? el;
  const id =
    li?.dataset?.messageId ||
    li?.dataset?.documentId ||
    li?.getAttribute?.("data-message-id") ||
    li?.getAttribute?.("data-document-id") ||
    null;
  return feNormalizeChatMessageId(id);
}

function feCreateChatMessageOrderContext() {
  const byId = new Map();
  const byDoc = new WeakMap();
  try {
    const messages = game.messages?.contents;
    if (!Array.isArray(messages)) return { byId, byDoc };
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (!msg || typeof msg !== "object") continue;
      byDoc.set(msg, i);
      if (msg.id) byId.set(String(msg.id), i);
      if (msg._id) byId.set(String(msg._id), i);
    }
  } catch {
    /* no-op */
  }
  return { byId, byDoc };
}

function feGetChatMessageElementOrder(el, fallback, orderContext = null) {
  try {
    const styleOrder = Number.parseFloat(el?.style?.order);
    if (Number.isFinite(styleOrder)) return styleOrder;

    const id = feGetMessageIdFromElement(el);
    const msg = id ? game.messages?.get?.(id) : null;
    if (msg && orderContext?.byDoc) {
      const idx = orderContext.byDoc.get(msg);
      if (Number.isFinite(idx)) return idx;
    }
    if (id && orderContext?.byId) {
      const idx = orderContext.byId.get(id);
      if (Number.isFinite(idx)) return idx;
    }
    if (!orderContext) {
      const messages = game.messages?.contents;
      if (msg && Array.isArray(messages)) {
        const idx = messages.indexOf(msg);
        if (idx >= 0) return idx;
      }
      if (id && Array.isArray(messages)) {
        const idx = messages.findIndex((m) => m?.id === id || m?._id === id);
        if (idx >= 0) return idx;
      }
    }
    const dataOrder = Number.parseFloat(el?.dataset?.order);
    if (Number.isFinite(dataOrder)) return dataOrder;

    const ts = Number(msg?.timestamp);
    if (Number.isFinite(ts)) return ts;
  } catch {
    /* no-op */
  }
  return fallback;
}

// v13 stored every open Application in ui.windows (numeric ids → app).
// v14 ApplicationV2 instances live in foundry.applications.instances (Map of id → app).
// Iterate BOTH so popped-out chat logs are found on either core version.
function feIterAllApps() {
  const out = [];
  try {
    for (const app of Object.values(ui?.windows ?? {})) if (app) out.push(app);
  } catch { /* no-op */ }
  try {
    const av2 = globalThis.foundry?.applications?.instances;
    if (av2 && typeof av2.values === "function") {
      for (const app of av2.values()) if (app) out.push(app);
    } else if (av2 && typeof av2[Symbol.iterator] === "function") {
      for (const app of av2) if (app) out.push(app);
    }
  } catch { /* no-op */ }
  return out;
}

function feAppRootElement(app) {
  try {
    const el = app?.element;
    if (!el) return null;
    // jQuery wrapper (v1 Application)
    if (el.jquery && feIsElementNode(el[0])) return el[0];
    // Raw HTMLElement (ApplicationV2)
    if (feIsElementNode(el)) return el;
    if (feIsElementNode(el[0])) return el[0];
  } catch { /* no-op */ }
  return null;
}

function feGetChatLogs() {
  const logs = new Set();
  const scannedDocs = new Set();

  const collect = (root) => {
    try {
      const queryRoot = root?.querySelectorAll ? root : root?.document ?? null;
      if (!queryRoot || scannedDocs.has(queryRoot)) return;
      scannedDocs.add(queryRoot);
      queryRoot.querySelectorAll("ol.chat-log, #chat-log").forEach((el) => {
        if (feIsElementNode(el)) logs.add(el);
      });
    } catch {
      /* no-op */
    }
  };

  collect(document);

  try {
    for (const app of feIterAllApps()) {
      const root = feAppRootElement(app);
      if (root) collect(root);
      const doc = root?.ownerDocument ?? app?.window?.document ?? null;
      if (doc && doc !== document) collect(doc);
    }
  } catch {
    /* no-op */
  }

  return Array.from(logs);
}

function feGetChatLogsInDocument(doc = document) {
  try {
    const rootDoc = doc?.querySelectorAll ? doc : document;
    const logs = new Set();
    rootDoc.querySelectorAll?.("ol.chat-log, #chat-log")?.forEach?.((el) => {
      if (feIsElementNode(el)) logs.add(el);
    });
    return Array.from(logs);
  } catch {
    return feGetChatLogs();
  }
}

function feDedupeChatMessagesInLog(logEl) {
  try {
    if (!logEl?.querySelectorAll) return;
    const seen = new Map();
    const items = Array.from(logEl.querySelectorAll("li.chat-message"));
    for (const el of items) {
      const rawId = feGetMessageIdFromElement(el);
      const id = rawId ? feNormalizeChatMessageId(rawId) : null;
      if (!id) continue;
      const prev = seen.get(id);
      if (prev && prev !== el) {
        try { prev.remove(); } catch {}
      }
      seen.set(id, el);
    }
  } catch {
    /* no-op */
  }
}

function feBindMessageToElement(message, messageEl) {
  try {
    const el = feExtractHTMLElement(messageEl);
    const li = el?.closest?.("li.chat-message, #chat-notifications .message") ?? (el?.matches?.("li.chat-message, #chat-notifications .message") ? el : null);
    if (!li || !message) return;
    li.__feMessage = message;
  } catch {
    /* no-op */
  }
}

function feIsNotificationMessageElement(messageEl) {
  try {
    const el = feExtractHTMLElement(messageEl) ?? messageEl;
    if (!el) return false;
    if (el.matches?.("#chat-notifications > .message, #chat-notifications .message")) return true;
    return !!el.closest?.("#chat-notifications .message");
  } catch {
    return false;
  }
}

function feGetMessageFromElementOrCollection(elOrId) {
  try {
    if (elOrId && typeof elOrId === "object" && (elOrId.id || elOrId._id) && typeof elOrId.getFlag === "function") return elOrId;
    if (feIsElementNode(elOrId)) {
      const direct = elOrId.__feMessage || elOrId.closest?.("li.chat-message, #chat-notifications .message")?.__feMessage;
      if (direct) return direct;
      const id = feGetMessageIdFromElement(elOrId);
      return id ? game.messages?.get?.(id) ?? null : null;
    }
    const id = feNormalizeChatMessageId(elOrId);
    return id ? game.messages?.get?.(id) ?? null : null;
  } catch {
    return null;
  }
}

function feCssEscape(value) {
  try {
    if (globalThis.CSS?.escape) return globalThis.CSS.escape(String(value ?? ""));
  } catch {
    /* no-op */
  }
  // Backslash-escape each non-identifier char. NOTE: the replacement must be
  // "\\$&" (backslash + matched char); "\$&" collapses to "$&" which returns the
  // char unescaped (a no-op). This fallback only runs when CSS.escape is absent.
  return String(value ?? "").replace(/[^a-zA-Z0-9_\-]/g, "\\$&");
}

function feClampInt(value, min, max) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function feHasOwn(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function feValuesEqual(a, b) {
  try {
    if (Object.is(a, b)) return true;
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function feDeferTask(fn) {
  try {
    queueMicrotask(fn);
  } catch {
    Promise.resolve().then(fn);
  }
}

function feWindowRequestFrame(win, fn) {
  try {
    const w = win ?? window;
    if (typeof w?.requestAnimationFrame === "function") return w.requestAnimationFrame(fn);
  } catch {
    /* no-op */
  }
  return setTimeout(fn, 16);
}

function feWindowCancelFrame(win, handle) {
  try {
    const w = win ?? window;
    if (typeof w?.cancelAnimationFrame === "function") {
      w.cancelAnimationFrame(handle);
      return;
    }
  } catch {
    /* no-op */
  }
  clearTimeout(handle);
}

// Tight tolerance for unregistered logs (archive/detached): 2px so a small
// intentional scroll-up is not misclassified as "at bottom".
const FE_STICKY_PIXEL_TOLERANCE = 2;

// Looser tolerance used as a safety net when app.isAtBottom reads false but
// the scroll position is visually at the bottom. Third-party typing-indicator
// modules can shift scrollHeight by ~5-8px, flipping Foundry's #isAtBottom to
// false before the scroll event fires. 16px covers that range with margin.
const FE_STICKY_PIXEL_TOLERANCE_SAFETY = 16;

// In v13 the ChatLog DOM is:
//   <div class="chat-scroll">  ← actual scroll container (overflow-y: auto)
//     <ol class="chat-log">    ← non-scrollable; scrollHeight ≈ clientHeight
//   </div>
// feGetChatLogs() returns the inner <ol>, so any pixel-gap measurement on it
// is meaningless (always ~0). Walk up to find the real scroll container.
function feFindScrollContainer(el) {
  try {
    if (!feIsElementNode(el)) return el;
    const win = el.ownerDocument?.defaultView ?? globalThis;
    const direct = el.closest?.(".chat-scroll");
    if (direct) return direct;
    let cur = el.parentElement;
    const root = el.ownerDocument?.documentElement ?? null;
    while (cur && cur !== root) {
      // Either CSS opts the element into scrolling, or layout tells us it
      // does scroll. Either is sufficient evidence.
      const overflowY = win.getComputedStyle?.(cur)?.overflowY;
      if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return cur;
      if (cur.scrollHeight > cur.clientHeight + 1) return cur;
      cur = cur.parentElement;
    }
  } catch { /* no-op */ }
  return el;
}

// Core ChatLog.waitForImages waits for every incomplete <img> before scrollBottom.
// A lazy image outside the viewport cannot finish loading until scrolling brings
// it into view, so that order can deadlock both initial render and new messages.
// Skip only deferred images in the wait; scrolling starts their original loads.
// Eager images retain the full load wait, with no timeout or quality change.
function feInstallChatImageWaitGuard() {
  const ChatLog = CONFIG?.ui?.chat;
  if (!ChatLog || Object.hasOwn(ChatLog, "_feImageWaitGuard")) return;
  const original = ChatLog.waitForImages;
  if (typeof original !== "function") return;

  ChatLog.waitForImages = function(element) {
    if (!element?.querySelectorAll) return original.call(this, element);
    const pending = Array.from(element.querySelectorAll("img")).filter(img => !img.complete);
    if (!pending.some(img => img.loading === "lazy")) return original.call(this, element);

    const eager = pending.filter(img => img.loading !== "lazy");
    return Promise.all(eager.map(img => new Promise(resolve => {
      if (img.complete) return resolve();
      const done = () => {
        img.removeEventListener("load", done);
        img.removeEventListener("error", done);
        resolve();
      };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      if (img.complete) done();
    })));
  };
  Object.defineProperty(ChatLog, "_feImageWaitGuard", { value: true });
}

// Follow-lock state. Foundry's app.isAtBottom is unreliable during rapid message
// bursts: content grows faster than the scroll catches up, so a scroll event mid-burst
// computes pct < 0.99 and flips #isAtBottom false even though the user never moved.
// Every re-pin is then blocked by the isAtBottom guard and the newest message gets
// stranded below the fold. We therefore track our OWN "following" intent: set when we
// observe/reach the bottom (kept alive across the burst), cleared only by a genuine
// user scroll-up (a scrollTop DECREASE that is not part of our own pin / prune churn).
const _feStickyFollowUntil = new WeakMap(); // scrollEl → timestamp through which we follow
const _feStickyLastTop     = new WeakMap(); // scrollEl → last observed scrollTop
const _feStickyPinTs       = new WeakMap(); // scrollEl → timestamp of our last programmatic pin
const _feStickyWatched     = new WeakSet(); // scrollEls that already have the user-scroll watcher
const _feStickyChecks = new WeakSet(); // one pending bottom check per scroll container
const _feStickyRestores = new WeakSet(); // synchronous mutations sharing a restore
const FE_STICKY_FOLLOW_MS      = 1500;      // how long "following" persists after the last bottom contact
const FE_STICKY_PIN_IGNORE_MS  = 160;       // ignore scrollTop drops this soon after our own pin (prune clamp)

function _feStickyNow() { try { return performance.now(); } catch { return Date.now(); } }

// A scroll container inside a display:none subtree (the inactive sidebar tab —
// core CSS `.app.tab:not(.active,.sidebar-popout){display:none}`) reports
// scrollHeight/scrollTop/clientHeight all 0, so its pixel gap is a meaningless 0
// that masquerades as "at bottom". When hidden we must fall back to the persistent
// intent (app.isAtBottom) instead of trusting the gap, otherwise a reader who
// deliberately scrolled up before hiding the tab gets a fabricated follow window
// and is yanked to the bottom on return.
function _feElementVisible(el) {
  try { return !!el && el.offsetParent !== null && el.clientHeight > 0; }
  catch { return true; }
}

// Install a one-time scroll watcher that drops the follow-lock when the USER scrolls up.
// A scrollTop decrease that is NOT within the post-pin grace window is treated as a
// deliberate upward gesture (wheel, scrollbar drag, keys, touch — all covered).
function _feStickyEnsureWatcher(scrollEl) {
  try {
    if (!scrollEl || _feStickyWatched.has(scrollEl)) return;
    _feStickyWatched.add(scrollEl);
    _feStickyLastTop.set(scrollEl, scrollEl.scrollTop);
    scrollEl.addEventListener("scroll", () => {
      try {
        const cur = scrollEl.scrollTop;
        const last = _feStickyLastTop.get(scrollEl) ?? cur;
        _feStickyLastTop.set(scrollEl, cur);
        // Only treat a scrollTop DECREASE as a user scroll-up when it actually
        // moves us away from the bottom. A content shrink above the viewport (a
        // message deleted by another user, a merge re-collapse, a typing indicator
        // removed, an embed/image reflowing smaller) clamps scrollTop DOWN while
        // keeping us at the bottom (gap stays ~0) — that is NOT a user gesture and
        // must not drop the follow lock. A genuine upward gesture grows the gap
        // past the bottom band.
        if (cur < last - 4
            && (_feStickyNow() - (_feStickyPinTs.get(scrollEl) ?? -Infinity)) > FE_STICKY_PIN_IGNORE_MS
            && scrollEl.scrollHeight - cur - scrollEl.clientHeight > FE_STICKY_PIXEL_TOLERANCE_SAFETY) {
          _feStickyFollowUntil.set(scrollEl, 0); // user scrolled up → stop following
        }
      } catch { /* no-op */ }
    }, { passive: true });
  } catch { /* no-op */ }
}

// Resolve every live chat log <ol> → its owning ChatLog app (main, directory,
// and v13/v14 popouts). Shared by the snapshot/restore path and the
// incoming-message follow path.
function _feBuildChatLogAppMap() {
  const logToApp = new Map();
  const registerApp = (app) => {
    if (!app) return;
    try {
      const root = feAppRootElement(app);
      const appLog = root?.querySelector?.("ol.chat-log, #chat-log")
        ?? app.element?.querySelector?.("ol.chat-log, #chat-log");
      if (appLog && !logToApp.has(appLog)) logToApp.set(appLog, app);
    } catch { /* no-op */ }
  };
  registerApp(ui?.chat);
  registerApp(game?.messages?.directory);
  try {
    // ChatLog popouts on v13 (ui.windows) and v14 (foundry.applications.instances)
    // both expose scrollBottom() — that is our duck-type signal.
    for (const app of feIterAllApps()) {
      if (typeof app?.scrollBottom === "function") registerApp(app);
    }
  } catch { /* no-op */ }
  return logToApp;
}

// Pin a scroll container to the bottom and refresh all follow-lock bookkeeping
// so our own scroll watcher does not read this programmatic move as a user gesture.
function _feStickyPin(scrollEl, app) {
  // Set scrollTop on the actual scroll container (.chat-scroll in v13), not the
  // inner <ol> which is non-scrollable. scrollBottom() also nudges Foundry's
  // private #isAtBottom back to true after our DOM mutations.
  try { scrollEl.scrollTop = scrollEl.scrollHeight; } catch { /* no-op */ }
  try { app?.scrollBottom?.(); } catch { /* no-op */ }
  const t = _feStickyNow();
  _feStickyPinTs.set(scrollEl, t);
  _feStickyLastTop.set(scrollEl, scrollEl.scrollTop); // so the watcher doesn't read our pin as a user move
  _feStickyFollowUntil.set(scrollEl, t + FE_STICKY_FOLLOW_MS); // keep following while actively pinned
}

function _feCheckStickyGap(scrollEl, app) {
  if (scrollEl.isConnected === false || app?.isBrowsingHistory === true) return;
  if (_feStickyNow() >= (_feStickyFollowUntil.get(scrollEl) ?? 0)) return;
  if (scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight > 0) {
    _feStickyPin(scrollEl, app);
  }
}

function _feQueueStickyCheck(scrollEl, app, pending, schedule) {
  if (pending.has(scrollEl)) return;
  pending.add(scrollEl);
  schedule(() => {
    pending.delete(scrollEl);
    try { _feCheckStickyGap(scrollEl, app); } catch { /* window closed */ }
  });
}

function feSnapshotAndRestoreStickyScroll({ log: targetLog, app: targetApp, deferPin = false } = {}) {
  const logToApp = targetLog ? null : _feBuildChatLogAppMap();

  const now = _feStickyNow();
  const states = (targetLog ? [targetLog] : feGetChatLogs()).map((log) => {
    if (!feIsElementNode(log)) return null;
    // Merge refreshes only touch existing messages. In v14 an empty secondary
    // log can lack a scroll ancestor; probing its parents would force layout.
    if (deferPin && !log.firstElementChild) return null;
    const app = targetLog ? targetApp : logToApp.get(log);
    const scrollEl = feFindScrollContainer(log);
    _feStickyEnsureWatcher(scrollEl);
    // When the DOM-pruning ChatLog has forward-pruned its tail, the user is
    // deliberately browsing history — the DOM's bottom is NOT the newest message.
    // Never follow here; pinning would snap the reader back to the latest message.
    if (app?.isBrowsingHistory === true) {
      _feStickyFollowUntil.set(scrollEl, 0);
      return { log, scrollEl, follow: false, app };
    }
    // app.isAtBottom is Foundry's signal but it transiently (and during bursts,
    // stickily) reads false even when the user is following — see the follow-lock
    // note above. We OR it with a pixel-gap safety net for the at-bottom check, then
    // fall back to our own follow window so a burst doesn't strand the newest message.
    // While hidden (display:none) the gap is a meaningless 0 — trust only the
    // persistent intent so a scrolled-up reader is not later yanked to bottom.
    const coreAtBottom = app?.isAtBottom;
    const tolerance = typeof coreAtBottom === "boolean" ? FE_STICKY_PIXEL_TOLERANCE_SAFETY : FE_STICKY_PIXEL_TOLERANCE;
    const atBottom = coreAtBottom === true || (_feElementVisible(scrollEl)
      && scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight <= tolerance);
    if (atBottom) _feStickyFollowUntil.set(scrollEl, now + FE_STICKY_FOLLOW_MS);
    const follow = atBottom || now < (_feStickyFollowUntil.get(scrollEl) ?? 0);
    return { log, scrollEl, follow, app };
  }).filter(Boolean);

  return function feRestoreStickyScroll() {
    for (const { scrollEl, follow, app } of states) {
      // An async MIDI/asset refresh may finish after the reader moved away.
      if (!follow || scrollEl.isConnected === false || app?.isBrowsingHistory === true
          || _feStickyFollowUntil.get(scrollEl) === 0) continue;
      // Core or browser scroll anchoring often already kept the live log at bottom.
      // Prune/merge share a check after their writes. Other callers keep the
      // synchronous restore as well, including unregistered archive views.
      // Reconcile before the browser dispatches the scroll event for a removed
      // head. If the tail also grew, anchoring can lower scrollTop AND leave a
      // gap; waiting until rAF would let the watcher mistake this for user input.
      if (deferPin && app) _feQueueStickyCheck(scrollEl, app, _feStickyRestores, queueMicrotask);
      else _feStickyPin(scrollEl, app);
      const win = scrollEl.ownerDocument?.defaultView ?? window;
      if (win.requestAnimationFrame) {
        _feQueueStickyCheck(scrollEl, app, _feStickyChecks, fn => win.requestAnimationFrame(fn));
      }
    }
  };
}

// Called from the `createChatMessage` hook — which fires BEFORE ChatLog#postOne
// renders and appends the new <li>. At this instant the scroll position still
// reflects the user's genuine intent (untouched by the incoming message), so a
// near-zero gap is the most reliable "user is following the bottom" signal we get.
//
// Why this exists in addition to the snapshot/restore path: core only auto-scrolls
// an incoming message from ANOTHER player when its cached `isAtBottom` is true
// (chat.mjs #postOne). While the user is interacting with another window (e.g. a
// character sheet) and not touching the chat, a prior async reflow (portrait image
// load, merge-class change) can have flipped core's #isAtBottom to false even though
// the user never moved — so core skips the scroll and the new message is stranded
// below the fold. We capture the pre-append bottom state ourselves and guarantee a
// re-pin after portrait injection / merge / late image reflow settle, each gated on
// the follow-lock so a genuine user scroll-up in the meantime cancels it.
function feFollowIncomingChatMessage() {
  try {
    const logToApp = _feBuildChatLogAppMap();
    const now = _feStickyNow();
    const followed = [];
    for (const log of feGetChatLogs()) {
      if (!feIsElementNode(log)) continue;
      const app = logToApp.get(log) ?? null;
      // fe-chat-prune.js defines isBrowsingHistory: true when the newest tail is
      // pruned AND the DOM bottom is NOT the true newest message. Following here
      // would yank a history-browsing reader down to the (incomplete) DOM bottom.
      if (app?.isBrowsingHistory === true) continue;
      const scrollEl = feFindScrollContainer(log);
      _feStickyEnsureWatcher(scrollEl);
      // While hidden the gap is a meaningless 0 → it would fabricate a follow
      // window even for a scrolled-up reader (who would then be yanked down on
      // tab return). When hidden, follow only if the persistent intent says so.
      const gap = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
      const following = _feElementVisible(scrollEl)
        ? (gap <= FE_STICKY_PIXEL_TOLERANCE_SAFETY)
        : (app?.isAtBottom === true);
      if (following) {
        _feStickyFollowUntil.set(scrollEl, now + FE_STICKY_FOLLOW_MS);
        followed.push({ scrollEl, app });
      }
    }
    if (!followed.length) return;
    const pinAll = () => {
      for (const { scrollEl, app } of followed) {
        try {
          if (app?.isBrowsingHistory === true) continue; // history-browsing (pruned tail) → never hijack
          if (_feStickyNow() >= (_feStickyFollowUntil.get(scrollEl) ?? 0)) continue; // user scrolled up
          const gap = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
          if (gap > 0) _feStickyPin(scrollEl, app);
        } catch { /* no-op */ }
      }
    };
    // Staggered pins covering the full settle window: immediate, after the merge
    // RAF + full-merge debounce (~120ms), and after async portrait/image reflow.
    pinAll();
    setTimeout(pinAll, 130);
    setTimeout(pinAll, 280);
  } catch { /* no-op */ }
}

// Re-assert the bottom pin when the chat becomes VISIBLE again after being hidden,
// for readers who were following the bottom. While the chat sidebar tab is inactive
// it is `display:none` (core CSS: `.app.tab:not(.active,.sidebar-popout){display:none}`),
// so scroll measurements read 0 and core's scrollBottom() (scrollTop=0x7fffffbf) clamps
// to nothing — a message arriving meanwhile leaves the log scrolled-up on return, and
// core's `_onActivate` does NOT re-scroll. The user's at-bottom INTENT survives in core's
// persistent `app.isAtBottom` (only a real scroll event flips it, never a tab/visibility
// change), so we gate strictly on it (OR our own still-live follow window) — a reader who
// deliberately scrolled up has isAtBottom=false and is never yanked down. Deferred to the
// next frame because the `.active` class (hence layout) is applied AFTER the
// changeSidebarTab hook fires, so a synchronous read would still see the hidden element.
function feRepinFollowingChatLogs() {
  try {
    const logToApp = _feBuildChatLogAppMap();
    for (const log of feGetChatLogs()) {
      if (!feIsElementNode(log)) continue;
      const app = logToApp.get(log) ?? null;
      if (app?.isBrowsingHistory === true) continue;
      const scrollEl = feFindScrollContainer(log);
      _feStickyEnsureWatcher(scrollEl);
      const following = (app && app.isAtBottom === true)
        || (_feStickyNow() < (_feStickyFollowUntil.get(scrollEl) ?? 0));
      if (!following) continue;
      const win = scrollEl.ownerDocument?.defaultView ?? window;
      const raf = win?.requestAnimationFrame ?? globalThis.requestAnimationFrame;
      const doPin = () => {
        try {
          if (app?.isBrowsingHistory === true) return;
          // Re-check intent at fire time (the user might have scrolled up since).
          if (app && app.isAtBottom === false
              && _feStickyNow() >= (_feStickyFollowUntil.get(scrollEl) ?? 0)) return;
          _feStickyPin(scrollEl, app);
        } catch { /* no-op */ }
      };
      if (typeof raf === "function") raf.call(win ?? globalThis, doPin);
      else setTimeout(doPin, 0);
      setTimeout(doPin, 60); // safety net after the tab's layout/transition settles
    }
  } catch { /* no-op */ }
}

function feGetRoundMarkerFlagValue(source) {
  try {
    const flags = source?.flags ?? source ?? {};
    const namespaces = ["monks-combat-details", "monks-little-details", MODULE_ID];
    const directCandidates = [
      "roundmarker", "roundMarker", "round-message", "roundMessage",
      "roundmessage", "combatRoundMessage", "combatroundmessage", "isRoundMarker",
    ];

    for (const ns of namespaces) {
      const data = flags?.[ns];
      if (!data || typeof data !== "object") continue;
      for (const key of directCandidates) {
        if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
        const value = data[key];
        if (value === true || String(value) === "true") return true;
        if (value && typeof value !== "object") return value;
      }
      for (const [key, value] of Object.entries(data)) {
        if (!/round[-_ ]?(?:marker|message)|combat[-_ ]?round/i.test(String(key))) continue;
        if (value === true || String(value) === "true") return true;
        if (value && typeof value !== "object") return value;
      }
    }
  } catch {
    /* no-op */
  }
  return null;
}

// DX3rd-family combat progress notices: round N, plus the setup / initiative /
// main / cleanup phases. double-cross-3rd additionally gives combat start/end
// their own sibling classes. They are system notices, not anybody's utterance,
// so they are classified as round markers: no user tint, no merge, no portrait —
// and the sender header is hidden outright (fe-chat-portrait.js).
// dx3rd-fvtt adds two more notice kinds of the same nature: `.dx3rd-system`
// (HP/encroachment/condition announcements — speaker alias " ", the system hides
// their header itself and draws the actor portrait INSIDE the box) and
// `.dx3rd-open-scene-msg` (scene open / session end, GM speaker, styled like the
// combat notices). Keep this list, the content regex below and the import-free
// copy in fe-chat-portrait.js in sync.
const FE_SYSTEM_COMBAT_NOTICE_CLASS = "dx3rd-combat-msg";
const FE_SYSTEM_COMBAT_NOTICE_CLASSES = Object.freeze([
  FE_SYSTEM_COMBAT_NOTICE_CLASS,
  "dx3rd-combat-start-msg",
  "dx3rd-combat-end-msg",
  "dx3rd-system",
  "dx3rd-open-scene-msg",
]);
// Root classes only: the lookahead rejects BEM children (`dx3rd-system__body`,
// `dx3rd-open-scene-msg__title`) but accepts a modifier sitting beside the root
// (`dx3rd-system dx3rd-system--hp-damage`).
const FE_SYSTEM_COMBAT_NOTICE_CONTENT_RE =
  /<[^>]*\b(?:dx3rd-combat-(?:msg|start-msg|end-msg)|dx3rd-system|dx3rd-open-scene-msg)(?=["'\s])/i;
const FE_SYSTEM_COMBAT_NOTICE_SELECTOR = FE_SYSTEM_COMBAT_NOTICE_CLASSES
  .map((className) => `.${className}`)
  .join(", ");

function _feIsLegacyDx3rdCombatNoticeContent(content) {
  try {
    if (globalThis.game?.system?.id !== "dx3rd") return false;
    const src = String(content ?? "");
    if (!/<[^>]*\bdx3rd-roll\b/i.test(src)) return false;

    const text = src
      .replace(/<[^>]*>/g, " ")
      .replace(/&(?:nbsp|ensp|emsp);/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const localize = (key) => {
      const value = String(game.i18n?.localize?.(key) ?? "").trim();
      return value && value !== key ? value : "";
    };
    const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const round = localize("DX3rd.Round");
    if (round && new RegExp(`(?:^|\\s)${escapeRe(round)}\\s*\\d+(?:\\s|$)`, "i").test(text)) return true;

    const process = localize("DX3rd.Process");
    if (!process) return false;
    return ["Setup", "Initiative", "Main", "Cleanup"].some((phaseKey) => {
      const phase = localize(`DX3rd.${phaseKey}`);
      return phase && text.includes(`${phase} ${process}`);
    });
  } catch {
    return false;
  }
}

function feIsSystemCombatNoticeContent(content = "") {
  try {
    return FE_SYSTEM_COMBAT_NOTICE_CONTENT_RE.test(String(content ?? ""))
      || _feIsLegacyDx3rdCombatNoticeContent(content);
  } catch {
    return false;
  }
}

// The "main process" notice — a combat notice whose speaker is the acting ACTOR
// rather than the GM. Both the emanim lineage (announceCombatProcess with the
// combatant's actor) and dx3rd-fvtt (speakerForActorOnly) post it that way, while
// every other notice uses a GM speaker with `actor: null`. It stays a round
// marker (dark surface, no tint, no merge) but keeps its header and gets our
// portrait — user decision 2026-11-07, applied to every DX3rd-style system.
// fe-chat-portrait.js keeps an import-free copy (cpIsActorCombatNotice).
const FE_ACTOR_COMBAT_NOTICE_CLASS = "fe-actor-combat-notice";

function feIsActorCombatNoticeMessage(message) {
  try {
    if (!feIsSystemCombatNoticeContent(message?.content ?? "")) return false;
    return !!String(message?.speaker?.actor ?? "").trim();
  } catch {
    return false;
  }
}

// CAT tracks the actor throughout an async callback. During that time the GM
// can still speak as this token. Only OTHER cards need CAT's speaker exception.
function feIsCatNpcAutomation(actor, style) {
  if (actor?.type !== "npc" || !game.modules?.get("cat")?.active) return false;
  const styles = CONST.CHAT_MESSAGE_STYLES ?? CONST.CHAT_MESSAGE_TYPES;
  if (style != null && style !== styles?.OTHER) return false;
  try {
    const event = globalThis.cat?.lib?.Events?.CatEvent;
    return typeof event?.isRunning === "function" && event.isRunning(actor) === true;
  } catch {
    // A failed CAT lookup must still let CGMP apply its normal whisper policy.
    return false;
  }
}

function feLooksLikeRoundMarkerFlavor(flavor = "", content = "") {
  try {
    const f = String(flavor ?? "").replace(/\s+/g, " ").trim();
    if (f && /^(?:round\s*(?:start|end|\d+)|start of round|end of round|combat\s*round\s*\d+|라운드\s*(?:시작|종료|끝|\d+)|전투\s*라운드\s*\d+)/i.test(f)) {
      return true;
    }
  } catch {
    /* no-op */
  }
  try {
    const c = String(content ?? "");
    if (/<[^>]*\bround-marker\b/i.test(c)) return true;
  } catch {
    /* no-op */
  }
  return false;
}

export {
  feIsElementNode,
  feFormatMediaTime,
  feExtractHTMLElement,
  feCreateElementFromHTML,
  feEnsureStyleTag,
  feChatInputCreateOptions,
  feHasNarratorFlags,
  feNormalizeChatMessageId,
  feGetMessageIdFromElement,
  feCreateChatMessageOrderContext,
  feGetChatMessageElementOrder,
  feGetChatLogs,
  feGetChatLogsInDocument,
  feDedupeChatMessagesInLog,
  feBindMessageToElement,
  feIsNotificationMessageElement,
  feGetMessageFromElementOrCollection,
  feCssEscape,
  feClampInt,
  feHasOwn,
  feValuesEqual,
  feDeferTask,
  feWindowRequestFrame,
  feWindowCancelFrame,
  feSnapshotAndRestoreStickyScroll,
  feInstallChatImageWaitGuard,
  feFollowIncomingChatMessage,
  feRepinFollowingChatLogs,
  feGetRoundMarkerFlagValue,
  feLooksLikeRoundMarkerFlavor,
  feIsCatNpcAutomation,
  feIsSystemCombatNoticeContent,
  FE_ACTOR_COMBAT_NOTICE_CLASS,
  feIsActorCombatNoticeMessage,
  FE_SYSTEM_COMBAT_NOTICE_CLASS,
  FE_SYSTEM_COMBAT_NOTICE_CLASSES,
  FE_SYSTEM_COMBAT_NOTICE_SELECTOR,
};
