import { feLocalize, feFormat } from "./fe-i18n.js";
import { feRegisterSetting, FE_DEFAULTS } from "./fe-settings-data.js";
import { feRegisterTemplates, feRenderTemplate } from "./fe-template.js";
/**
 * fe-narrator.js — Narrator overlay + styled narrator chat
 *
 * Adapted from "Narrator Tools" (elizeuangelo, MIT) for FVTT v13/v14, vanilla
 * (no jQuery) + Web Animations API. Folded into female_edition so it is a
 * first-class chat channel.
 *
 * FOUR DISTINCT CHAT CHANNELS — all typed into the one sidebar chatbox, all
 * routed independently:
 *   1. ordinary sidebar chat   - Foundry default
 *   2. stage chat (fe-theatre) - speakingAs a staged actor (flags.female_edition.stageId)
 *   3. narrator chat (this)    - /narrate /describe /note (flags.female_edition.isNarrator)
 *   4. raw / plain             - anything else
 *
 * Narrator messages carry `flags.female_edition.isNarrator = true`. This is the
 * SAME flag fe-render-state.js already reads (fe-render-state.js:201), so merge
 * exclusion + archive styling are automatic. fe-theatre.js has guards that bail
 * the moment a message carries this flag, so stage routing never hijacks a
 * narrator message.
 *
 * Features:
 *  - /narrate|/narration  → full-screen cinematic scrolling overlay + chat line
 *  - /describe|/desc|/description → centered italic "description" chat line
 *  - /note|/notify|/notification  → GM-whispered "notification" chat line
 *  - /as <name>           → speak as a plain alias (no portrait); empty /as clears
 *  - Overlay state synced via a WORLD setting (persists; no socket races). GM owns
 *    the auto-close timer. Pause/Close/Copy buttons.
 */

import { feMarkdownToHTML } from "./fe-markdown.js";
import { FE_CONFLICT_FEATURE, feIsConflictFeatureSuppressed } from "./fe-conflict-state.js";
import { feCgMode } from "./fe-conflict-guard.js";
import { feChatInputCreateOptions, feIsCatNpcAutomation } from "./fe-util.js";

const _FN_MODULE   = "female_edition";
const _FN_MD_ENABLED_KEY = "ceMarkdownEnabled";  // shared markdown toggle (fe-chat-enhance)
const _FN_STATE    = "narratorState";   // world-scope shared overlay state
const _FN_NARRATOR_FLAG = "isNarrator"; // flags.female_edition.isNarrator
const _FN_TYPE_FLAG     = "narratorType";

// ── Settings cache ───────────────────────────────────────────────────────────
let _fnEnabled       = FE_DEFAULTS.narratorEnabled;
let _fnDurationMult  = FE_DEFAULTS.narratorDurationMult;
let _fnShowCopyButton = FE_DEFAULTS.narratorShowCopyButton;
let _fnPermNarrate   = FE_DEFAULTS.narratorPermNarrate; // CONST.USER_ROLES.GAMEMASTER
let _fnPermDescribe  = FE_DEFAULTS.narratorPermDescribe;
let _fnPermAs        = FE_DEFAULTS.narratorPermAs;

// ── Runtime ────────────────────────────────────────────────────────────────
const _fn = {
  /** custom plain alias set via /as (local client) */
  character: "",
  /** id of the last narration we rendered locally */
  lastId: 0,
  /** DOM refs */
  el: null, bg: null, frameBG: null, box: null, content: null,
  buttons: null, btnPause: null, btnClose: null, btnCopy: null,
  /** active scroll animation (WAAPI) */
  scrollAnim: null,
  /** pausable close timer */
  closeTimer: null,
  /** queued narrate strings (for chatMessage.narrate([..])) */
  queue: [],
  isNarrator: false,
  /** true while the overlay is shown (drives fade-in vs instant-swap) */
  visible: false,
};

// Fade via the Web Animations API rather than a CSS transition. It was chosen
// when the retro theme forced `* { transition: all 1ms !important }` (since
// removed); WAAPI stays immune to any CSS transition override either way.
function _fnAnimate(el, keyframes, duration, easing = "ease-in-out") {
  if (!el) return;
  try { el.animate(keyframes, { duration, easing, fill: "forwards" }); } catch { /* no-op */ }
}

// ── Settings ─────────────────────────────────────────────────────────────────
function _fnRegisterSettings() {
  feRegisterSetting("narratorEnabled", (v) => {
      _fnEnabled = !!v && !feIsConflictFeatureSuppressed(FE_CONFLICT_FEATURE.NARRATOR);
      if (!_fnEnabled) _fnForceClose();
      else _fnOrderChatCommandsWithCgmp();
    });
  feRegisterSetting("narratorDurationMult", (v) => { _fnDurationMult = v; });
  feRegisterSetting("narratorShowCopyButton", (v) => {
    _fnShowCopyButton = v;
    _fn.el?.classList.toggle("fe-nt-no-copy", !v);
  });
  feRegisterSetting("narratorPermNarrate", (v) => { _fnPermNarrate = Number(v); });
  feRegisterSetting("narratorPermDescribe", (v) => { _fnPermDescribe = Number(v); });
  feRegisterSetting("narratorPermAs", (v) => { _fnPermAs = Number(v); });

  // World-scope shared overlay state — drives ALL clients via onChange.
  // (A world setting, not a socket: state persists so a late-joining client
  //  still sees an open narration, and there is no socket/setting race.)
  feRegisterSetting(_FN_STATE, (state) => _fnController(state));
}

async function _fnRemoveOldCopySettings() {
  if (game.user !== game.users.activeGM) return;
  const worldSettings = game.settings.storage.get("world");
  for (const key of ["narratorAllowCopy", "narratorCopyHideMigrated"]) {
    const obsolete = worldSettings.find(setting => setting.key === `${_FN_MODULE}.${key}`);
    if (obsolete) await obsolete.delete();
  }
}

function _fnLoadSettings() {
  _fnEnabled      = game.settings.get(_FN_MODULE, "narratorEnabled")
    && !feIsConflictFeatureSuppressed(FE_CONFLICT_FEATURE.NARRATOR);
  _fnDurationMult = game.settings.get(_FN_MODULE, "narratorDurationMult");
  _fnShowCopyButton = game.settings.get(_FN_MODULE, "narratorShowCopyButton");
  _fnPermNarrate  = Number(game.settings.get(_FN_MODULE, "narratorPermNarrate"));
  _fnPermDescribe = Number(game.settings.get(_FN_MODULE, "narratorPermDescribe"));
  _fnPermAs       = Number(game.settings.get(_FN_MODULE, "narratorPermAs"));
}

// ── Shared state accessors ─────────────────────────────────────────────────
function _fnGetState() {
  return game.settings.get(_FN_MODULE, _FN_STATE) ?? structuredClone(FE_DEFAULTS[_FN_STATE]);
}
function _fnSetNarration(narration) {
  const s = { ...(_fnGetState()), narration };
  // Persist + broadcast to all clients (players react via the setting onChange).
  const p = game.settings.set(_FN_MODULE, _FN_STATE, s);
  // Optimistic local apply for the narrator (GM): the GM already knows the state
  // it just wrote, so there is no reason to wait for the server round-trip before
  // displaying. This removes the GM-side appearance lag. The subsequent onChange
  // re-invokes _fnController with the SAME id → the new-id branch is skipped and
  // the pause/resume branch is idempotent, so the echo is a harmless no-op.
  if (_fn.isNarrator) _fnController(s);
  return p;
}

// ── Style helpers (CHAT_MESSAGE_STYLES on v14, _TYPES on v13) ───────────────
function _fnMsgStyle(name) {
  const S = CONST.CHAT_MESSAGE_STYLES ?? CONST.CHAT_MESSAGE_TYPES ?? {};
  const v = S[name];
  return CONST.CHAT_MESSAGE_STYLES ? { style: v } : { type: v };
}

// Markup lives in templates/fe-narrator-overlay.hbs; preloaded at `init`.
const [FE_NARRATOR_OVERLAY_TEMPLATE] = feRegisterTemplates("fe-narrator-overlay.hbs");

// ── Overlay DOM ──────────────────────────────────────────────────────────────
function _fnBuildOverlay() {
  if (_fn.el) return;
  const el = document.createElement("div");
  el.id = "fe-narrator";
  el.className = "fe-narrator";
  el.innerHTML = feRenderTemplate(FE_NARRATOR_OVERLAY_TEMPLATE);
  document.body.appendChild(el);

  _fn.el       = el;
  _fn.bg       = el.querySelector(".fe-narrator-bg");
  _fn.frame    = el.querySelector(".fe-narrator-frame");
  _fn.box      = el.querySelector(".fe-narrator-box");
  _fn.content  = el.querySelector(".fe-narrator-content");
  _fn.buttons  = el.querySelector(".fe-narrator-buttons");
  _fn.btnPause = el.querySelector(".fe-nt-pause");
  _fn.btnClose = el.querySelector(".fe-nt-close");
  _fn.btnCopy  = el.querySelector(".fe-nt-copy");

  _fn.btnPause.addEventListener("click", () => {
    const n = _fnGetState().narration;
    const paused = !n.paused;
    _fnSetNarration({ ...n, paused });
    _fnUpdatePauseButton(paused);
  });
  _fn.btnClose.addEventListener("click", () => _fnNarrationClose());
  _fn.btnCopy.addEventListener("click", () => {
    try { navigator.clipboard.writeText(_fn.content.innerText); ui.notifications?.info(feLocalize("FE.Narrator._fnBuildOverlay")); } catch {}
  });

  // Only the narrator (GM-level) gets pause/close — a class, so the buttons keep
  // whatever display the stylesheet gives them for everyone else.
  el.classList.toggle("fe-nt-observer", !_fn.isNarrator);
}

// The button's markup comes from the template; only the icon glyph and the label
// change, so swap those two instead of rebuilding innerHTML.
function _fnUpdatePauseButton(paused) {
  if (!_fn.btnPause) return;
  const icon = _fn.btnPause.querySelector("i");
  if (icon) icon.className = paused ? "fas fa-play-circle" : "fas fa-pause-circle";
  const label = _fn.btnPause.querySelector(".fe-nt-label");
  if (label) label.textContent = feLocalize(paused ? "FE.Common.Play" : "FE.Common.Pause");
}

// ── Duration model (ported from narrator-tools) ─────────────────────────────
function _fnMessageDuration(length) {
  const clamp = Math.clamp ?? ((min, v, max) => Math.min(Math.max(v, min), max));
  return (clamp(2000, length * 80, 20000) + 3000) * _fnDurationMult + 500;
}

// ── Pausable close timer (GM owns it) ───────────────────────────────────────
function _fnClearCloseTimer() {
  if (_fn.closeTimer?.handle) clearTimeout(_fn.closeTimer.handle);
  _fn.closeTimer = null;
}
function _fnStartCloseTimer(remaining) {
  _fnClearCloseTimer();
  _fn.closeTimer = { handle: setTimeout(_fnNarrationClose, remaining), startedAt: Date.now(), remaining, paused: false };
}
// Idempotent (pause/resume may be invoked twice: optimistic local apply + the
// setting onChange echo for the same state).
function _fnPauseCloseTimer() {
  const t = _fn.closeTimer;
  if (!t || t.paused) return;
  t.remaining = Math.max(0, t.remaining - (Date.now() - t.startedAt));
  if (t.handle) clearTimeout(t.handle);
  t.handle = null;
  t.paused = true;
}
function _fnResumeCloseTimer() {
  const t = _fn.closeTimer;
  if (!t || !t.paused) return;
  _fnStartCloseTimer(t.remaining);
}

// ── Controller: react to shared-state changes ───────────────────────────────
function _fnController(state) {
  if (!_fn.el) return;
  const n = state?.narration ?? { id: 0, display: false, message: "", paused: false };

  // Narration ended → fade out (WAAPI)
  if (!n.display) {
    _fnStopScroll();
    _fnClearCloseTimer();
    if (_fn.visible) {
      _fnAnimate(_fn.content, [{ opacity: 1 }, { opacity: 0 }], 400);
      _fnAnimate(_fn.bg, [{ height: _fn.bg.style.height || "0px" }, { height: "0px" }], 400);
      _fnAnimate(_fn.buttons, [{ opacity: 1 }, { opacity: 0 }], 280);
    }
    // Visibility is a class (fe-narrator.css); only the measured band height,
    // which no stylesheet can know, stays inline — and the WAAPI keyframes above
    // read it straight back off `style.height`.
    _fn.el.classList.remove("fe-nt-open");
    _fn.bg.style.height = "0px";
    _fn.visible = false;
    return;
  }
  if (!n.message) { _fn.el.classList.add("fe-nt-empty"); return; }

  // New narration id → open immediately (no artificial gap). The text fades in
  // via the CSS opacity transition (content starts at opacity 0 when nothing was
  // showing); when replacing an active narration the content swaps instantly.
  if (n.id !== _fn.lastId) {
    const wasHidden = !_fn.visible;
    _fn.lastId = n.id;
    _fnStopScroll();
    _fn.content.innerHTML = n.message;
    _fn.content.style.top = "0px";
    const h = Math.min(_fn.content.offsetHeight || 0, 310);
    _fn.el.classList.remove("fe-nt-empty");
    _fn.el.classList.toggle("fe-nt-no-copy", !_fnShowCopyButton);
    _fn.buttons.style.top = `calc(50% + ${60 + h / 2}px)`;
    // Fade in via WAAPI only when coming from a hidden state; a back-to-back
    // replacement swaps content instantly (no flash to 0).
    if (wasHidden) {
      _fnAnimate(_fn.content, [{ opacity: 0 }, { opacity: 1 }], 450);
      _fnAnimate(_fn.bg, [{ height: "0px" }, { height: `${h * 3}px` }], 450);
      _fnAnimate(_fn.buttons, [{ opacity: 0 }, { opacity: 1 }], 450);
    }
    _fn.el.classList.add("fe-nt-open");
    _fn.bg.style.height = `${h * 3}px`;
    _fn.visible = true;
    const paused = !!n.paused;
    _fnUpdatePauseButton(paused);
    _fnRunNarration(n, paused);
    return;
  }

  // Same narration, pause/resume toggled (anim + timer already set up at open)
  if (n.paused) {
    _fn.scrollAnim?.pause?.();
    _fnPauseCloseTimer();
  } else {
    _fn.scrollAnim?.play?.();
    _fnResumeCloseTimer();
  }
}

function _fnStopScroll() {
  try { _fn.scrollAnim?.cancel?.(); } catch {}
  _fn.scrollAnim = null;
  if (_fn.content) _fn.content.style.top = "0px";
}

// Set up the scroll animation + close timer for an open narration.
function _fnRunNarration(n, paused) {
  const total = _fnMessageDuration(String(n.message ?? "").length);
  const scroll = (_fn.content.offsetHeight || 0) - 290;

  if (scroll > 20) {
    // delay 3000*mult before scrolling, then linear scroll over scrollDuration
    const delay = 3000 * _fnDurationMult;
    const scrollDuration = Math.max(0, total - 500 - 4500 * _fnDurationMult);
    // WAAPI animates `top`; fill:forwards keeps it parked at the end.
    const anim = _fn.content.animate(
      [{ top: "0px" }, { top: `${-scroll}px` }],
      { duration: scrollDuration, delay, easing: "linear", fill: "forwards" }
    );
    _fn.scrollAnim = anim;
    if (paused) anim.pause();
  }

  // Only the narrator owns the authoritative close (flips shared state).
  if (_fn.isNarrator) {
    _fnStartCloseTimer(total);
    if (paused) _fnPauseCloseTimer();
  }
}

function _fnNarrationClose() {
  const n = _fnGetState().narration;
  Hooks.call("fe-narration-closes", { id: n.id, message: n.message });
  _fnClearCloseTimer();
  // chain any queued /narrate strings
  const next = _fn.queue.shift();
  if (next && _fn.isNarrator) {
    _fnCreateMessage("narration", next);
    return;
  }
  setTimeout(() => {
    const cur = _fnGetState().narration;
    if (cur.id === n.id && _fn.isNarrator) {
      _fnSetNarration({ ...cur, display: false, message: "" });
    }
  }, 250);
}

function _fnForceClose() {
  _fnStopScroll();
  _fnClearCloseTimer();
  _fn.el?.classList.remove("fe-nt-open");
  if (_fn.bg) _fn.bg.style.height = "0px";
}

// Render markdown so BOTH the overlay and the chat line show formatted text.
// Honours the shared `ceMarkdownEnabled` toggle. <br> → newline so feMarkdownToHTML
// (line-based) sees real line breaks. Returns raw text when markdown is off.
function _fnRenderMarkdown(text) {
  try {
    if (!game.settings.get(_FN_MODULE, _FN_MD_ENABLED_KEY)) return text;
    const src = String(text ?? "").replace(/<br\s*\/?>/gi, "\n");
    return feMarkdownToHTML(src);
  } catch {
    return text;
  }
}

// ── Chat message creation ────────────────────────────────────────────────────
function _fnCreateMessage(type, message, options = {}) {
  if (!_fnEnabled || feIsConflictFeatureSuppressed(FE_CONFLICT_FEATURE.NARRATOR)) return;
  if (type === "narration" && game.user.role < _fnPermNarrate) return;
  if (type !== "narration" && game.user.role < _fnPermDescribe) return;

  // The raw flag stores the PLAIN source, with line breaks as \n. It used to store the
  // HTML (\n already turned into <br>), and re-converting that through markdown on edit
  // escaped it to &lt;br&gt;, which then showed up verbatim in chat.
  const plain    = String(message ?? "").replace(/\\n/g, "\n");
  const forRender = plain.replace(/\n/g, "<br>");

  // Render once; reuse for overlay + chat so they stay identical. The chat
  // pre-create markdown pass (fe-markdown.js) sees this as real HTML and bails,
  // so there is no double-processing.
  const rendered = _fnRenderMarkdown(forRender);

  const chatData = {
    content: rendered,
    flags: { [_FN_MODULE]: { [_FN_NARRATOR_FLAG]: true, [_FN_TYPE_FLAG]: type, raw: plain, markdown: true } },
    ..._fnMsgStyle("OTHER"),
    speaker: { scene: game.user.viewedScene, actor: null, token: null, alias: feLocalize("FE.Common.Narrator") },
    whisper: type === "notification" ? game.users.filter((u) => u.isGM).map((u) => u.id) : [],
    ...options,
  };

  if (type === "narration") {
    const prev = _fnGetState().narration;
    _fnSetNarration({ id: (prev.id ?? 0) + 1, display: true, message: rendered, paused: false });
  }
  return ChatMessage.create(chatData, {});
}

// ── Selection helper (for future context-menu hook) ─────────────────────────
function _fnGetSelectionText() {
  let html = "";
  const sel = window.getSelection?.();
  if (sel?.rangeCount && !sel.isCollapsed) {
    const frag = sel.getRangeAt(0).cloneContents();
    frag.childNodes.forEach((nd) => {
      html += nd.nodeType === Node.TEXT_NODE ? nd.wholeText : (nd.outerHTML ?? "");
    });
  }
  return html;
}

// ── Public API ───────────────────────────────────────────────────────────────
const FENarrator = {
  describe: (msg, opts) => _fnCreateMessage("description", msg, opts),
  notify:   (msg, opts) => _fnCreateMessage("notification", msg, opts),
  narrate(msg, opts) {
    const arr = Array.isArray(msg) ? msg : [msg];
    _fn.queue = arr.slice(1);
    return _fnCreateMessage("narration", arr[0], opts);
  },
  getSelectionText: _fnGetSelectionText,
};

// ── Hooks ─────────────────────────────────────────────────────────────────────

async function _fnSendAlias(content) {
  try {
    await ChatMessage.create({
      ..._fnMsgStyle("IC"),
      content,
      speaker: { scene: null, actor: null, token: null, alias: _fn.character },
      // Preserve the alias through theatre and CGMP, with normal text merging.
      flags: { [_FN_MODULE]: { plainAlias: true } },
    }, feChatInputCreateOptions());
  } catch (err) {
    console.error("female_edition | Could not send alias message", err);
    ui.notifications?.error(feLocalize("FE.Narrator.AliasFailed"));
  }
}

// Slash-command parsing. Returning false swallows the raw message. The narrator
// message is then created programmatically with the isNarrator flag, which makes
// fe-theatre.js bail (no stage hijack) and fe-render-state.js skip merge.
function _fnOnChatMessage(_log, message, chatData) {
  if (!_fnEnabled) return;
  // The v14 chat input is ProseMirror and serializes to HTML before
  // processMessage runs (chat-input-plugin.mjs:151), so a typed "/narrate x"
  // arrives as "<p>/narrate x</p>". Strip the paragraph wrapper (mirrors core
  // ChatLog.parse: `message.replace(/^<p>|<\/p>$/gi, "")`) BEFORE matching —
  // otherwise the regexes never match the leading "/" and the command falls
  // through to core's invalid-command throw. Programmatic processMessage(string)
  // calls pass plain text (no wrapper), which is why they matched in testing.
  // Also NFC-normalize (Korean IME/ProseMirror text can arrive NFD-decomposed).
  let content = String(message ?? "").normalize("NFC")
    .replace(/^<p>/i, "")
    .replace(/<\/p>$/i, "")
    .replace(/<\/p>\s*<p>/gi, "<br>")
    .replace(/\n/g, "<br>");

  // English slash commands. The chatMessage hook runs BEFORE Foundry's own
  // command parser (chat.mjs:867), so matching here + returning false swallows
  // the input before the invalid-command throw. Content is OPTIONAL: a bare
  // command shows a usage hint instead of erroring.
  const cmds = {};
  if (game.user.role >= _fnPermAs)       cmds.as = /^\/as(?:\s+([^]*))?$/i;
  if (game.user.role >= _fnPermDescribe) {
    cmds.description  = /^\/desc(?:ribe|ription|)(?:\s+([^]*))?$/i;
    cmds.notification = /^\/not(?:e|ify|ication)(?:\s+([^]*))?$/i;
  }
  if (game.user.role >= _fnPermNarrate)  cmds.narration = /^\/narrat(?:e|ion)(?:\s+([^]*))?$/i;

  const _usage = { narration: "/narrate <text>", description: "/desc <text>", notification: "/note <text>" };

  for (const [c, rgx] of Object.entries(cmds)) {
    const match = content.match(rgx);
    if (!match) continue;
    if (c === "as") {
      const box = document.getElementById("chat-message");
      if (match[1]) {
        _fn.character = match[1];
        if (box) box.placeholder = feFormat("FE.Narrator.placeholder", { character: _fn.character });
      } else {
        _fn.character = "";
        if (box) box.placeholder = "";
      }
      return false;
    }
    const body = (match[1] ?? "").trim();
    if (!body) {
      // Bare command (no text) — swallow and hint, do not error.
      ui.notifications?.info(feFormat("FE.Narrator.Text", { value1: _usage[c] }));
      return false;
    }
    if (c === "narration" && !game.user.hasPermission?.("SETTINGS_MODIFY")) {
      ui.notifications?.error(feLocalize("FE.Narrator.Text2"));
    } else {
      _fnCreateMessage(c, body);
    }
    return false;
  }

  // /as alias for plain messages (only when not a command and a character is set).
  // Skipped if the user is speaking via the theatre stage (that channel owns the speaker).
  if (game.user.role >= _fnPermAs && _fn.character && !/^\//.test(content)) {
    const stageActive = (() => {
      try {
        const v = document.querySelector("#fe-stage-nav select.fe-stage-select")?.value;
        return !!v && v !== "__none__" && v !== "";
      } catch { return false; }
    })();
    if (!stageActive) {
      // Cancel core synchronously even if visibility lookup or creation fails.
      void _fnSendAlias(content);
      return false;
    }
  }
}

Hooks.on("chatMessage", _fnOnChatMessage);

let _fnCgmpOrdered = false;
let _fnCgmpSpeakersProtected = false;

function _fnProtectCgmpSpeakers() {
  if (_fnCgmpSpeakersProtected) return true;
  if (feCgMode() !== "auto" || !game.modules.get("CautiousGamemastersPack")?.active) return false;
  const preCreate = Hooks.events?.preCreateChatMessage;
  const getFn = entry => typeof entry === "function" ? entry : entry?.fn;
  const cgmpPreCreate = preCreate?.find(entry => getFn(entry)?.name === "onPreCreateChatMessage"
    && Function.prototype.toString.call(getFn(entry)).includes("ChatResolver._resolvePCToken"));
  if (!cgmpPreCreate) {
    console.warn("female_edition: Cannot protect narrator messages from CGMP: pre-create handler was not found");
    return false;
  }
  const original = getFn(cgmpPreCreate);
  const wrappedPreCreate = (message, ...args) => {
    const flags = message?.flags?.[_FN_MODULE];
    if (flags?.isNarrator || flags?.plainAlias || flags?.stageId || flags?.stageSpeakAsSelf) return;
    // CGMP's assigned-character modes also rewrite roll-less NPC cards. Let
    // it set hidden-token whispers, then restore only the card's identity.
    // Leave chat commands to CGMP, including hidden-token IC protection.
    let preserveCard = false;
    if (message.speaker?.actor && !message.rolls?.length && game.modules.get("cat")?.active) {
      try {
        preserveCard = feIsCatNpcAutomation(ChatMessage.getSpeakerActor?.(message.speaker), message.style);
      } catch {
        // An unavailable synthetic actor must not prevent CGMP's whisper policy.
      }
    }
    if (preserveCard) {
      const speaker = { ...message.speaker };
      const style = message.style;
      const result = original(message, ...args);
      message.updateSource({ speaker, style });
      return result;
    }
    return original(message, ...args);
  };
  if (typeof cgmpPreCreate === "function") preCreate[preCreate.indexOf(cgmpPreCreate)] = wrappedPreCreate;
  else cgmpPreCreate.fn = wrappedPreCreate;
  _fnCgmpSpeakersProtected = true;
  return true;
}

function _fnOrderChatCommandsWithCgmp() {
  if (_fnCgmpOrdered || feCgMode() !== "auto") return;
  if (!game.modules.get("CautiousGamemastersPack")?.active) return;
  const narratorTools = game.modules.get("narrator-tools")?.active
    && !!CONFIG.ui.chat?.CHAT_COMMANDS?.["narrator-description"];
  if (!_fnEnabled && !narratorTools) return;
  if (!_fnProtectCgmpSpeakers()) return;
  const entries = Hooks.events?.chatMessage;
  if (!Array.isArray(entries)) {
    console.warn("female_edition: Cannot order narrator commands with CGMP: chat hooks are unavailable");
    return;
  }
  const getFn = entry => typeof entry === "function" ? entry : entry?.fn;
  const cgmp = entries.find(entry => getFn(entry)?.name === "onChatMessage"
    && Function.prototype.toString.call(getFn(entry)).includes("ChatResolver._parseChatMessage")
    && Function.prototype.toString.call(getFn(entry)).includes("CHAT_MESSAGE_SUB_TYPES.DESC"));
  if (!cgmp) {
    console.warn("female_edition: Cannot order narrator commands with CGMP: handler was not found");
    return;
  }
  const ownIndex = entries.findIndex(entry => getFn(entry) === _fnOnChatMessage);
  if (ownIndex < 0) {
    console.warn("female_edition: Cannot order narrator commands with CGMP: narrator handler was not found");
    return;
  }
  const cgmpIndex = entries.indexOf(cgmp);
  if (cgmpIndex < ownIndex) {
    entries.splice(cgmpIndex, 1);
    entries.splice(ownIndex, 0, cgmp);
  }
  const onChatMessage = getFn(cgmp);
  const wrappedChatMessage = (...args) => {
    if (!_fnEnabled && narratorTools && /^(?:<p>)?\/(?:desc(?:ribe|ription)?|as)(?:\s|<\/p>|$)/i.test(args[1])) {
      return true;
    }
    return onChatMessage(...args);
  };
  if (typeof cgmp === "function") entries[entries.indexOf(cgmp)] = wrappedChatMessage;
  else cgmp.fn = wrappedChatMessage;
  _fnCgmpOrdered = true;
}

// Tag rendered narrator messages with style classes.
Hooks.on("renderChatMessageHTML", (message, html) => {
  const el = html?.nodeType ? html : (html?.[0] ?? html);
  if (!el?.classList) return;
  const type = message?.getFlag?.(_FN_MODULE, _FN_TYPE_FLAG);
  if (!type) return;
  el.classList.add("fe-narrator-chat", "narrator-chat");
  if (type === "narration")        el.classList.add("fe-narrator-narrative");
  else if (type === "description") el.classList.add("fe-narrator-description");
  else if (type === "notification") el.classList.add("fe-narrator-notification");
});

Hooks.on("init", () => {
  _fnRegisterSettings();
});

Hooks.once("setup", () => {
  queueMicrotask(() => {
    try {
      _fnLoadSettings();
      _fnProtectCgmpSpeakers();
      _fnOrderChatCommandsWithCgmp();
    } catch (err) {
      console.warn("female_edition: Could not prepare narrator chat commands", err);
    }
  });
});

Hooks.on("ready", () => {
  _fnRemoveOldCopySettings().catch(err => console.warn("female_edition: Could not remove obsolete narrator copy settings", err));
  _fnLoadSettings();
  _fn.isNarrator = !!(game.user.hasPermission?.("SETTINGS_MODIFY") && game.user.role >= _fnPermNarrate);
  if (_fnEnabled) {
    _fnBuildOverlay();
    _fnController(_fnGetState());
  }
  // expose API
  const mod = game.modules.get(_FN_MODULE);
  if (mod) { mod.api ??= {}; mod.api.narrator = FENarrator; }
  window.FENarrator = FENarrator;
});

export { FENarrator, _fnCreateMessage };
