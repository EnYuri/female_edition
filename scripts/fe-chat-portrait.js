import { feFormat } from "./fe-i18n.js";
import { CP } from "./fe-settings-data.js";
import { feRegisterSetting } from "./fe-settings-data.js";
// Chat portrait features (split)
// Implements a small, FVTT v13-safe subset inspired by:
// https://github.com/p4535992/foundryvtt-chat-portrait

import {
  MODULE_ID,
  feSetting,
  feGetChatLogs,
  feGetSpeakerActorFromMessage,
  feGetMessageUserColor,
  feFireChatUiUpdated,
} from "./fe-chat-enhance.js";
import { FE_CONFLICT_FEATURE, feIsConflictFeatureSuppressed } from "./fe-conflict-state.js";
import {
  cpMaybeApplyHQResample,
  cpMayWriteScreenPortraitSource,
  cpShouldUseHQResample,
  cpResampleCacheGet,
} from "./fe-chat-portrait-image.js";



// ChatMessage flag key (stable portrait src, similar to chat-portrait module's flags.chat-portrait.src)
const FE_FLAG_PORTRAIT_SRC = "portraitSrc";

const _cpRefreshRootTimers = new WeakMap();
let _cpRefreshAllTimer = null;

// Cross-window safe DOM checks (avoid instanceof across Window realms).
function cpIsElement(node) {
  return !!node && node.nodeType === 1;
}

function cpIsImageElement(node) {
  return cpIsElement(node) && String(node.tagName || "").toUpperCase() === "IMG";
}


function cpGet(key) {
  return feSetting(key);
}

function cpGetNameAlign() {
  try {
    const value = String(cpGet(CP.NAME_ALIGN) || "center").trim().toLowerCase();
    return value === "left" ? "left" : "center";
  } catch {
    return "center";
  }
}

function cpApplyNameAlignClasses(doc = document) {
  try {
    const body = doc?.body;
    if (!body?.classList) return;
    const align = cpGetNameAlign();
    body.classList.toggle("fe-chat-portrait-name-align-left", align === "left");
    body.classList.toggle("fe-chat-portrait-name-align-center", align !== "left");
  } catch {}
}

function cpExtractHTMLElement(html) {
  if (!html) return null;
  if (cpIsElement(html)) return html;
  // jQuery-like wrappers
  if (html.jquery && cpIsElement(html[0])) return html[0];
  if (Array.isArray(html) && cpIsElement(html[0])) return html[0];
  if (cpIsElement(html[0])) return html[0];
  return null;
}

function cpExtractChatMessageElement(html) {
  const el = cpExtractHTMLElement(html);
  if (!el) return null;

  // Foundry v13 hook passes an HTMLElement for the *message*.
  // Be defensive: some wrappers/modules may pass a child node.
  try {
    if (el.matches?.("li.chat-message, #chat-notifications .message")) return el;
    const closest = el.closest?.("li.chat-message, #chat-notifications .message");
    if (closest) return closest;
    const found = el.querySelector?.("li.chat-message, #chat-notifications .message");
    if (found) return found;
  } catch {
    /* fall through */
  }
  return el;
}

let _cpWarnedChatPortraitActive = false;

function cpWarnIfChatPortraitModuleActive() {
  if (_cpWarnedChatPortraitActive) return;
  if (!cpIsChatPortraitModuleActive()) return;
  _cpWarnedChatPortraitActive = true;
  console.warn(
    feFormat("FE.Diagnostics.ChatPortrait.cpWarnIfChatPortraitModuleActive", { MODULE_ID: MODULE_ID })
  );
}

function cpSetRootVars(doc = document) {
  try {
    const targetDoc = doc?.documentElement ? doc : (doc?.ownerDocument ?? document);
    if (!targetDoc?.documentElement) return;

    const size = Math.max(16, Number(cpGet(CP.SIZE) ?? 64) || 64);
    targetDoc.documentElement.style.setProperty("--fe-chat-portrait-size", `${size}px`);

    const cardIconSize = Math.max(0, Number(cpGet(CP.CARD_ICON_SIZE) ?? 36) || 0);
    targetDoc.documentElement.style.setProperty("--fe-chat-card-icon-size", `${cardIconSize}px`);
    targetDoc.body?.classList?.toggle("fe-chat-card-icon-sizing", cardIconSize > 0);

    const hideWrap = !!cpGet(CP.HIDE_WRAP);
    targetDoc.body?.classList?.toggle("fe-hide-chat-portrait-wrap", hideWrap);

    cpApplyNameAlignClasses(targetDoc);
  } catch {}
}

function cpIsChatPortraitModuleActive() {
  return !!game?.modules?.get?.("chat-portrait")?.active;
}

function cpConflictSuppressed() {
  return feIsConflictFeatureSuppressed(FE_CONFLICT_FEATURE.CHAT_PORTRAIT);
}

function cpEnabled() {
  return !!cpGet(CP.ENABLED) && !cpConflictSuppressed();
}

function cpGetMessageKind(messageEl, message) {
  const cl = messageEl?.classList;

  // Prefer DOM classes (stable across core/system rendering)
  if (cl?.contains?.("whisper")) return "whisper";
  if (cl?.contains?.("emote")) return "emote";
  if (cl?.contains?.("ic")) return "ic";
  if (cl?.contains?.("ooc")) return "ooc";

  // Rolls are not always a class on the root element; try message flags/fields.
  if (message?.isRoll || (Array.isArray(message?.rolls) && message.rolls.length)) return "roll";
  if (messageEl?.querySelector?.(".dice-roll")) return "roll";

  return "other";
}

function cpIsKindAllowed(kind) {
  switch (kind) {
    case "ic":
      return !!cpGet(CP.SHOW_IC);
    case "ooc":
      return !!cpGet(CP.SHOW_OOC);
    case "emote":
      return !!cpGet(CP.SHOW_EMOTE);
    case "whisper":
      return !!cpGet(CP.SHOW_WHISPER);
    case "roll":
      return !!cpGet(CP.SHOW_ROLL);
    default:
      return !!cpGet(CP.SHOW_OTHER);
  }
}

function cpGetTokenDocFromSpeaker(speaker) {
  const tokenId = speaker?.token;
  if (!tokenId) return null;

  // Prefer explicit scene on speaker
  const sceneId = speaker?.scene;
  const scene = sceneId ? game.scenes?.get(sceneId) : canvas?.scene;
  const tokenDoc = scene?.tokens?.get(tokenId);
  if (tokenDoc) return tokenDoc;

  // Fallback: active canvas tokens (if available)
  const tokenObj = canvas?.tokens?.get?.(tokenId);
  return tokenObj?.document ?? null;
}

function cpGetStoredPortraitSrc(message) {
  try {
    const feSrc = message?.flags?.[MODULE_ID]?.[FE_FLAG_PORTRAIT_SRC];
    if (feSrc) return String(feSrc);
  } catch {
    // ignore
  }

  // Compatibility: if chat-portrait module stored src on the message, reuse it.
  try {
    const cpSrc = message?.flags?.["chat-portrait"]?.src;
    if (cpSrc) return String(cpSrc);
  } catch {
    // ignore
  }

  return null;
}

function cpSetStoredPortraitSrcOnPreCreate(message, src) {
  try {
    if (!message || !src) return;
    // preCreate hooks can mutate source data using updateSource.
    message.updateSource({
      flags: {
        [MODULE_ID]: {
          ...(message.flags?.[MODULE_ID] ?? {}),
          [FE_FLAG_PORTRAIT_SRC]: String(src),
        },
      },
    });
  } catch {
    /* no-op */
  }
}

function cpGetPortraitSrc(message) {
  // Prefer a stored, stable portrait source (mirrors chat-portrait's approach)
  const stored = cpGetStoredPortraitSrc(message);
  if (stored) return stored;

  const useToken = !!cpGet(CP.USE_TOKEN);
  const actor = feGetSpeakerActorFromMessage(message);
  const speaker = message?.speaker;

  if (useToken) {
    const tokenDoc = cpGetTokenDocFromSpeaker(speaker);
    const tokenSrc = tokenDoc?.texture?.src || tokenDoc?.img;
    if (tokenSrc) return tokenSrc;

    // Prototype token fallback
    const proto = actor?.prototypeToken;
    const protoSrc = proto?.texture?.src || proto?.img;
    if (protoSrc) return protoSrc;
  }

  const actorSrc = actor?.img;
  if (actorSrc) return actorSrc;

  // As a last resort, show the message author's avatar
  const user = message?.author ?? game?.users?.get?.(message?.user?.id);
  return user?.avatar || "icons/svg/mystery-man.svg";
}

function cpGetPortraitAlt(message) {
  const actor = feGetSpeakerActorFromMessage(message);
  if (actor?.name) return actor.name;
  return message?.speaker?.alias ?? "portrait";
}

function cpRemovePortrait(messageEl) {
  messageEl?.classList?.remove?.("fe-has-chat-portrait");
  // Clean both the legacy wrapper-based injection (<=0.3.49) and the current direct <img> injection.
  try {
    messageEl?.querySelectorAll?.("img.fe-chat-portrait")?.forEach?.((n) => n?.remove?.());
  } catch {
    /* no-op */
  }
  messageEl?.querySelector?.(".fe-chat-portrait-wrap")?.remove?.();
}

function cpIsDfChatEnhancementsMerged(messageEl) {
  try {
    const cl = messageEl?.classList;
    return cl?.contains?.("dfce-cm-middle") || cl?.contains?.("dfce-cm-bottom");
  } catch {
    return false;
  }
}

function cpLooksLikeRoundMarkerFlavor(flavor = "", content = "") {
  try {
    const f = String(flavor ?? "").replace(/\s+/g, " ").trim();
    if (f && /^(?:round\s*(?:start|end|\d+)|start of round|end of round|combat\s*round\s*\d+|라운드\s*(?:시작|종료|끝|\d+)|전투\s*라운드\s*\d+)/i.test(f)) return true;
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

function cpGetRoundMarkerFlagValue(source) {
  try {
    const flags = source?.flags ?? source ?? {};
    for (const ns of ["monks-combat-details", "monks-little-details", MODULE_ID]) {
      const data = flags?.[ns];
      if (!data || typeof data !== "object") continue;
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

// DX3rd-family combat progress notices. double-cross-3rd uses sibling classes
// for combat start/end. Duplicated from feIsSystemCombatNoticeContent — this
// script is deliberately import-free.
// dx3rd-fvtt's `.dx3rd-system` / `.dx3rd-open-scene-msg` notices are included —
// see FE_SYSTEM_COMBAT_NOTICE_CLASSES in fe-util.js for why.
const CP_SYSTEM_COMBAT_NOTICE_CLASS = "dx3rd-combat-msg";
const CP_SYSTEM_COMBAT_NOTICE_SELECTOR = [
  CP_SYSTEM_COMBAT_NOTICE_CLASS,
  "dx3rd-combat-start-msg",
  "dx3rd-combat-end-msg",
  "dx3rd-system",
  "dx3rd-open-scene-msg",
].map((className) => `.${className}`).join(", ");
const CP_SYSTEM_COMBAT_NOTICE_CONTENT_RE =
  /<[^>]*\b(?:dx3rd-combat-(?:msg|start-msg|end-msg)|dx3rd-system|dx3rd-open-scene-msg)(?=["'\s])/i;

function cpIsLegacyDx3rdCombatNoticeContent(content) {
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

function cpIsSystemCombatNoticeMessage(message, messageEl) {
  try {
    if (messageEl?.querySelector?.(CP_SYSTEM_COMBAT_NOTICE_SELECTOR)) return true;
  } catch {
    /* no-op */
  }
  try {
    const content = String(message?.content ?? "");
    if (CP_SYSTEM_COMBAT_NOTICE_CONTENT_RE.test(content)) return true;
    if (cpIsLegacyDx3rdCombatNoticeContent(content)) return true;
  } catch {
    /* no-op */
  }
  return false;
}

// Import-free copy of feIsActorCombatNoticeMessage (fe-util.js): a combat notice
// whose speaker is the acting actor (the "main process" line) keeps its header and
// gets our portrait; GM-spoken notices (`actor: null`) keep the hidden header.
const CP_ACTOR_COMBAT_NOTICE_CLASS = "fe-actor-combat-notice";

function cpIsActorCombatNotice(message, isCombatNotice) {
  try {
    return !!isCombatNotice && !!String(message?.speaker?.actor ?? "").trim();
  } catch {
    return false;
  }
}

function cpIsRoundMarkerMessage(message, messageEl) {
  try {
    if (messageEl?.classList?.contains?.("round-marker") || messageEl?.classList?.contains?.("fe-round-marker-chat")) return true;
  } catch {
    /* ignore */
  }

  try {
    const flag = cpGetRoundMarkerFlagValue(message);
    if (flag === true || String(flag) === "true") return true;
  } catch {
    /* ignore */
  }

  try {
    // Several modules render a .round-marker element inside the message content.
    if (messageEl?.querySelector?.(".message-content .round-marker, .round-marker")) return true;
  } catch {
    /* ignore */
  }

  try {
    const content = String(message?.content ?? "");
    if (/\bround-marker\b/i.test(content)) return true;
    if (cpLooksLikeRoundMarkerFlavor(message?.flavor ?? "", content)) return true;
    if (CP_SYSTEM_COMBAT_NOTICE_CONTENT_RE.test(content)) return true;
  } catch {
    /* ignore */
  }
  return false;
}

function cpIsNarratorToolsMessage(message, messageEl) {
  try {
    if (messageEl?.classList?.contains?.("narrator-chat")) return true;
    if (messageEl?.classList?.contains?.("fe-narrator-chat")) return true;
  } catch {}

  // female_edition native narrator (fe-narrator.js) — canonical flag, more robust
  // than the alias fallback below.
  try {
    if (message?.getFlag?.("female_edition", "isNarrator")) return true;
  } catch {}

  try {
    if (message?.getFlag?.("narrator-tools", "type")) return true;
  } catch {}

  try {
    if (message?.flags?.["narrator-tools"]) return true;
  } catch {}

  // Fallback: if the speaker alias is literally "Narrator" / "내레이터".
  // (Avoid hard-coding beyond these two common labels.)
  try {
    const alias = String(message?.speaker?.alias ?? "").trim();
    if (!alias) return false;
    return alias === "Narrator" || alias === "내레이터";
  } catch {
    return false;
  }
}

function cpHideHeaderForSpecial(messageEl) {
  try {
    if (!messageEl) return;
    // Prefer the real message header (direct child) so we don't hide nested chat-card headers.
    const header = messageEl.querySelector?.(":scope > .message-header") || messageEl.querySelector?.(".message-header");
    if (!header) return;
    header.style.setProperty("display", "none", "important");
    header.setAttribute?.("aria-hidden", "true");
  } catch {
    /* no-op */
  }
}


function cpRestoreHeaderForSpecial(messageEl) {
  try {
    if (!messageEl) return;
    const header = messageEl.querySelector?.(":scope > .message-header") || messageEl.querySelector?.(".message-header");
    if (!header) return;
    header.style.removeProperty?.("display");
    header.style.removeProperty?.("visibility");
    header.removeAttribute?.("aria-hidden");
    if (String(header.getAttribute?.("style") || "").trim() === "") header.removeAttribute?.("style");
  } catch {
    /* no-op */
  }
}

function cpFindMessageHeader(messageEl) {
  if (!messageEl) return null;

  // Prefer direct children for correctness (avoid selecting nested headers inside chat cards).
  try {
    for (const child of Array.from(messageEl.children ?? [])) {
      if (child?.classList?.contains?.("message-header")) return child;
    }
  } catch {
    /* ignore */
  }

  // Fallback: any descendant
  try {
    const any = messageEl.querySelector?.(".message-header");
    if (any) return any;
  } catch {
    /* ignore */
  }

  // Last resort: some system cards can omit the base message header.
  try {
    const cardHeader = messageEl.querySelector?.(".card-header");
    if (cardHeader) return cardHeader;
  } catch {
    /* ignore */
  }
  return null;
}

function cpApplyChatCardIconSizing(messageEl) {
  try {
    if (!messageEl?.querySelectorAll) return;
    const size = Math.max(0, Number(cpGet(CP.CARD_ICON_SIZE) ?? 36) || 0);
    if (!size) return;

    // This pass runs several querySelector/querySelectorAll sweeps over the message
    // content plus a few `closest()` walks per contained <img>, and cpUpsertPortrait
    // calls it unconditionally — so a whole-log refresh pays it N times over even
    // though the only input is the icon size. Skip when this element was already
    // sized for the current value. A re-rendered message is a fresh node without the
    // marker, and a changed setting produces a different one, so both still run.
    // The image count is part of the marker so a card that grows images AFTER the
    // first pass (a collapsible expanding, an async enricher, an automation module
    // injecting a target row) is still picked up by the next upsert. One unqualified
    // `img` query is far cheaper than the sweeps it guards.
    const iconStamp = `${size}:${messageEl.querySelectorAll("img").length}`;
    if (messageEl.dataset?.feCardIconStamp === iconStamp) return;
    try { messageEl.dataset.feCardIconStamp = iconStamp; } catch {}

    // If this is an explicit image-post style message, don't touch its images.
    if (messageEl.querySelector?.(".message-content .chat-images-container img, .message-content .ci-message-image img")) return;

    const cards = messageEl.querySelectorAll(
      ".message-content .chat-card, .message-content .midi-chat-card, .message-content .dnd5e2.chat-card, .message-content .dnd5e.chat-card"
    );

    for (const card of cards ?? []) {
      if (!cpIsElement(card)) continue;

      const directChildImg = (() => {
        try {
          for (const ch of Array.from(card.children ?? [])) {
            if (cpIsImageElement(ch)) return ch;
          }
        } catch {
          /* ignore */
        }
        return null;
      })();

      // Prefer the standard dnd5e icon location.
      // dnd5e 6.0 wraps it one level deeper: .card-header > .item-icon > img.gold-icon
      // (with an optional sibling .activity-icon that may hold a <dnd5e-icon>, not an
      // <img> — querySelector therefore still lands on the item icon first).
      const icon =
        card.querySelector("header.card-header img") ||
        card.querySelector(".card-header img") ||
        directChildImg ||
        null;

      if (!cpIsImageElement(icon)) continue;

      // Avoid resizing our own injected chat header portrait.
      if (icon.classList.contains("fe-chat-portrait")) continue;

      icon.width = size;
      icon.height = size;
      icon.style.setProperty("width", `${size}px`, "important");
      icon.style.setProperty("height", `${size}px`, "important");
      icon.style.setProperty("flex", `0 0 ${size}px`, "important");
      icon.style.setProperty("object-fit", "cover", "important");
      // Some themes apply a background to inline <img> icons; keep it transparent.
      icon.style.setProperty("background-color", "transparent", "important");
      icon.style.setProperty("image-rendering", "auto", "important");
      // Prefer "smooth" if supported.
      icon.style.setProperty("image-rendering", "smooth", "important");
      icon.classList.add("fe-chat-card-icon");

      // dnd5e 6.0 sizes the header icon through a `--size` custom property on the
      // .item-icon / .activity-icon WRAPPER, not on the <img>. Resizing only the img
      // leaves it overflowing a 24px box, so push the same size onto the wrapper.
      const iconWrap = icon.closest?.(".item-icon, .activity-icon");
      if (cpIsElement(iconWrap)) {
        iconWrap.style.setProperty("--size", `${size}px`, "important");
        iconWrap.style.setProperty("--gold-icon-size", `${size}px`, "important");
        iconWrap.style.setProperty("flex", `0 0 ${size}px`, "important");
      }
    }

    // Some automation modules embed large portrait-like images directly inside message
    // content without using the standard chat-card classes.
    // Clamp abnormally large inline images so chat layout remains consistent.
    cpClampLargeInlinePortraits(messageEl, size);
  } catch {
    /* no-op */
  }
}

function cpClampLargeInlinePortraits(messageEl, size) {
  try {
    if (!messageEl?.querySelectorAll) return;
    if (!size) return;

    // If this is an explicit image-post style message, don't touch its images.
    if (messageEl.querySelector?.(".message-content .chat-images-container img, .message-content .ci-message-image img")) return;

    // monks-tokenbar is the legacy source this unconditional fallback is for. Do not
    // use the presence of midi-qol markup as a reason to resize every image: current
    // midi cards intentionally contain 22px/30px target tokens and may contain images
    // in their activity description.
    const forceClamp = !!messageEl.querySelector?.(".message-content .monks-tokenbar");
    const threshold = Math.max(size * 2, size + 32);

    for (const img of messageEl.querySelectorAll(".message-content img")) {
      if (!cpIsImageElement(img)) continue;

      // Skip our own portraits and already-sized chat-card icons.
      if (img.classList.contains("fe-chat-portrait") || img.classList.contains("fe-chat-card-icon")) continue;

      // Skip dice UI images/tooltips.
      if (img.closest?.(".dice-roll, .dice-tooltip, .dice-result")) continue;

      // Preserve system-managed card/result imagery from the generic outlier clamp.
      // Standard header icons are handled above, and known midi target thumbnails
      // have their own narrowly scoped configurable-size CSS rule.
      if (img.closest?.(".card-content, .collapsible-content, .midi-results, .midi-qol-damage-card, .midi-qol-single-hit-card")) continue;

      const wAttr = Number(img.getAttribute?.("width") || 0);
      const hAttr = Number(img.getAttribute?.("height") || 0);
      const sw = Number.parseFloat(String(img.style?.width || "")) || 0;
      const sh = Number.parseFloat(String(img.style?.height || "")) || 0;
      const looksLarge =
        (wAttr && wAttr >= threshold) ||
        (hAttr && hAttr >= threshold) ||
        (sw && sw >= threshold) ||
        (sh && sh >= threshold);

      if (!forceClamp && !looksLarge) continue;

      // Clamp to the configured chat-card icon size.
      img.style.setProperty("width", `${size}px`, "important");
      img.style.setProperty("height", `${size}px`, "important");
      img.style.setProperty("max-width", `${size}px`, "important");
      img.style.setProperty("max-height", `${size}px`, "important");
      img.style.setProperty("flex", `0 0 ${size}px`, "important");
      img.style.setProperty("object-fit", "cover", "important");
      img.style.setProperty("image-rendering", "auto", "important");
      img.style.setProperty("image-rendering", "smooth", "important");
    }
  } catch {
    /* no-op */
  }
}


/**
 * Apply size/shape/border/quality styles to a portrait <img>.
 * @param {HTMLImageElement} img
 * @param {{ size, shape, borderMode, borderWidth, borderColor, color }} opts
 *   color — pre-resolved border color (user/actor color, or fallback)
 */
function cpApplyImgStyling(img, { size, shape, borderMode, borderWidth, borderColor, color = null, anchorTop = false }) {
  // Every branch below writes `!important` inline properties, ~15 of them. That is a
  // style-engine invalidation per property, and this runs for EVERY portrait on every
  // whole-log refresh (a settings change, a chatUiUpdated broadcast) even when not one
  // of the inputs moved. Skip the writes when the resolved appearance is unchanged.
  // The signature lives on the element, so a re-rendered or cloned message (which
  // carries the inline styles along with the dataset) stays consistent.
  const styleSig = `${size}|${shape}|${borderMode}|${borderWidth}|${borderColor}|${color ?? ""}|${anchorTop ? 1 : 0}`;
  try {
    if (img.dataset?.feCpStyleSig === styleSig) return;
    // Stamped up front, not per exit branch — the function has three early returns
    // and is fully deterministic in its inputs.
    img.dataset.feCpStyleSig = styleSig;
  } catch {}

  try {
    img.width = size;
    img.height = size;
    img.style.setProperty("width",  `${size}px`, "important");
    img.style.setProperty("height", `${size}px`, "important");
    img.style.setProperty("flex",   `0 0 ${size}px`, "important");
  } catch {}

  if (shape === "none") {
    img.style.setProperty("border-radius",   "0",            "important");
    img.style.setProperty("object-fit",      "contain",      "important");
    img.style.setProperty("object-position", "left center",  "important");
    img.style.setProperty("border",          "none",         "important");
    img.style.setProperty("clip-path",       "none",         "important");
  } else {
    img.style.setProperty("border-radius",   shape === "square" ? "0" : "50%", "important");
    img.style.setProperty("object-fit", "cover", "important");
    // anchorTop (chat portraits): keep the top of the image (face/head) and crop only
    // the bottom. Everything else (combat tracker, ...) keeps the centered crop.
    img.style.setProperty("object-position",
      anchorTop ? "center top" : "center center", "important");
    img.style.setProperty("clip-path",
      shape === "circle" ? "circle(50% at 50% 50%)" : "none", "important");
  }

  // `display` is deliberately NOT written inline. An inline `!important` declaration
  // outranks every stylesheet rule there is, so writing `display: block !important`
  // here made the portrait impossible to hide from CSS — which broke the rule the
  // whole feature is built on ("always inject the portrait; let CSS reveal/hide it",
  // see CLAUDE.md § Chat Merge). Two merge paths were silently defeated by it: the
  // follow-hide flavor branch (`.message-header:has(> .flavor-text) > *:not(.flavor-text)`)
  // and the whole `fe-merge-follow-name` mode, so a merged roll/card follow message
  // kept a full-size portrait next to its flavor line. The default lives in
  // `fe-chat-portrait.css` as a NORMAL declaration instead; core's own `img { display:
  // block }` already agrees, so nothing changes visually. `removeProperty` clears the
  // value on elements stamped by an older session before the style signature short-circuits.
  img.style.removeProperty("display");
  img.style.setProperty("image-rendering",  "auto",   "important");
  img.style.setProperty("image-rendering",  "smooth", "important");

  // Border (only when shape is not "none")
  if (shape === "none") return;
  if (borderMode === "theme") { img.style.removeProperty("border"); return; }
  if (borderMode === "none")  { img.style.setProperty("border", "none", "important"); return; }

  const resolvedColor = color || borderColor || "#000000";
  img.style.setProperty("border", `${borderWidth}px solid ${resolvedColor}`, "important");
}


function cpApplyPortraitStyling(message, img, { size: sizeHint, shape: shapeHint } = {}) {
  try {
    if (!cpIsImageElement(img)) return;

    // Accept pre-read values from cpUpsertPortrait to avoid a second settings read per message.
    const size       = sizeHint  != null ? sizeHint  : Math.max(16, Number(cpGet(CP.SIZE)) || 64);
    const shape      = shapeHint != null ? shapeHint : String(cpGet(CP.SHAPE) ?? "circle");
    const borderMode = String(cpGet(CP.BORDER_MODE) ?? "theme");
    const borderWidth = Math.max(0, Number(cpGet(CP.BORDER_WIDTH) ?? 2) || 0);
    const borderColor = String(cpGet(CP.BORDER_COLOR) ?? "#000000");

    let color = borderColor;
    if (borderMode === "user") {
      const msgColor = feGetMessageUserColor?.(message);
      color = msgColor || borderColor;
    }

    // Chat portraits crop top-anchored (preserve head on tall/full-body art).
    cpApplyImgStyling(img, { size, shape, borderMode, borderWidth, borderColor, color, anchorTop: true });

    // Attempt high-quality resample (safe no-op for cross-origin images).
    cpMaybeApplyHQResample(img, size, shape, true);
  } catch {
    /* no-op */
  }
}


function cpLocalize(key, fallback = "") {
  try {
    const s = game?.i18n?.localize?.(key);
    if (s && s !== key) return String(s);
  } catch {
    /* ignore */
  }
  return String(fallback ?? "");
}

function cpEnsureSenderText(message, messageEl, headerEl) {
  try {
    // Narrator Tools messages must NOT show header/name/portrait.
    if (cpIsNarratorToolsMessage(message, messageEl)) return;

    if (!messageEl || !headerEl) return;
    const doc = messageEl.ownerDocument ?? document;

    const sender = headerEl.querySelector?.(".message-sender");
    if (!sender) return;

    const actor = feGetSpeakerActorFromMessage?.(message);
    const actorName = actor?.name ? String(actor.name).trim() : "";
    const speakerAlias = message?.speaker?.alias ? String(message.speaker.alias).trim() : "";
    const authorName = message?.author?.name ? String(message.author.name).trim() : "";

    const unknownLabel = cpLocalize("CHAT.Unknown", "Unknown");

    const title = actorName || speakerAlias || authorName || unknownLabel;
    const subtitle = authorName && authorName !== title ? authorName : "";

    const existingWrap = sender.querySelector?.(":scope .name-stacked");
    const existingTitle = sender.querySelector?.(":scope .title")?.textContent?.trim?.() ?? "";
    const existingSubtitle = sender.querySelector?.(":scope .subtitle")?.textContent?.trim?.() ?? "";
    const existingText = sender.textContent?.trim?.() ?? "";

    // If structured title/subtitle already exists, keep it.
    if (existingWrap && (existingTitle || existingSubtitle)) return;

    // Normalize plain-text senders into the same stacked markup used elsewhere so
    // archive/live rendering stays consistent (actor title + optional player subtitle).
    // Only rewrite when the sender is empty or effectively plain text.
    const hasComplexChildren = Array.from(sender.children ?? []).some((el) => {
      const cl = el?.classList;
      return !(cl?.contains?.("name-stacked") || cl?.contains?.("title") || cl?.contains?.("subtitle"));
    });
    if (hasComplexChildren) return;

    const resolvedTitle = title || existingText || unknownLabel;
    const resolvedSubtitle = subtitle && subtitle !== resolvedTitle ? subtitle : "";

    sender.textContent = "";
    const wrap = doc.createElement("span");
    wrap.className = "name-stacked";

    const titleEl = doc.createElement("span");
    titleEl.className = "title";
    titleEl.textContent = resolvedTitle;
    wrap.appendChild(titleEl);

    if (resolvedSubtitle) {
      const subEl = doc.createElement("span");
      subEl.className = "subtitle";
      subEl.textContent = resolvedSubtitle;
      wrap.appendChild(subEl);
    }

    sender.appendChild(wrap);
  } catch {
    /* no-op */
  }
}


function cpUpsertPortrait(message, messageEl) {
  if (!messageEl) return;
  if (cpConflictSuppressed()) return;

  // Restrict to the actual chat message element.
  if (!messageEl.matches?.("li.chat-message, #chat-notifications .message")) {
    const closest = messageEl.closest?.("li.chat-message, #chat-notifications .message");
    if (closest) messageEl = closest;
  }

  // Narrator/round-marker style system messages must have NO portrait modifications.
  // Narrator messages hide the base header entirely; round-marker messages keep their original
  // header because, for several modules, the header *is* the marker UI.
  // The dx3rd combat notices are round markers too, but their header is NOT marker UI —
  // it is just the GM's (or the acting actor's) name on a "라운드 3" (round 3) /
  // "메인 프로세스" (main process) line.
  // dnd5e's own combat notices have no header; match that and hide it like a narrator line.
  // EXCEPT the actor-spoken one ("메인 프로세스" (main process)): it keeps the round-marker
  // classes (dark surface, no tint, no merge) but its header stays, and it falls through
  // to the normal injection below so it carries our portrait of the acting actor.
  const isNarratorSpecial = cpIsNarratorToolsMessage(message, messageEl);
  const isRoundMarkerSpecial = cpIsRoundMarkerMessage(message, messageEl);
  const isCombatNoticeSpecial = cpIsSystemCombatNoticeMessage(message, messageEl);
  const isActorCombatNotice = !isNarratorSpecial && cpIsActorCombatNotice(message, isCombatNoticeSpecial);
  messageEl.classList.toggle(CP_ACTOR_COMBAT_NOTICE_CLASS, isActorCombatNotice);
  if (isNarratorSpecial || isRoundMarkerSpecial || isCombatNoticeSpecial) {
    messageEl.classList.toggle("fe-narrator-chat", isNarratorSpecial);
    messageEl.classList.toggle("fe-round-marker-chat", isRoundMarkerSpecial || isCombatNoticeSpecial);
    messageEl.classList.toggle("fe-system-combat-notice", isCombatNoticeSpecial);
    if (!isActorCombatNotice) {
      cpRemovePortrait(messageEl);
      if (isNarratorSpecial || isCombatNoticeSpecial) cpHideHeaderForSpecial(messageEl);
      else cpRestoreHeaderForSpecial(messageEl);
      return;
    }
  }

  cpRestoreHeaderForSpecial(messageEl);

  // Coexistence policy: allow duplicates, warn once (no hard-block).
  cpWarnIfChatPortraitModuleActive();

  if (!cpEnabled()) {
    cpRemovePortrait(messageEl);
    return;
  }

  const kind = cpGetMessageKind(messageEl, message);
  if (!cpIsKindAllowed(kind)) {
    cpRemovePortrait(messageEl);
    return;
  }

  // FE chat-merge follow-up behavior is handled ENTIRELY by CSS — the
  // fe-merge-follow-{hide,name,portrait} rules in fe-chat-enhance.css show/hide
  // `.message-header img` (our portrait) per the follow-header-style setting.
  //
  // Do NOT remove the portrait DOM for follow (mid/end) messages here. Portrait
  // presence MUST be decoupled from merge classification: a merge recompute (on
  // delete/edit/insert) only toggles fe-merge-* classes on existing DOM and does
  // not re-run this upsert, so if we removed a follow message's portrait, a later
  // reclassification promoting it to a group START (e.g. the prior start was
  // deleted, or an edit shifted the neighborhood) would leave it permanently
  // portrait-less. Always inject; let CSS govern follow visibility. (Verified the
  // steady-state visuals are identical: in name/hide mode the CSS already hid the
  // header img, and portrait mode always injected.)

  // Compatibility: skip known merged-message variants from other modules.
  // cpIsRoundMarkerMessage was already evaluated above (isRoundMarkerSpecial); do not call again.
  if (cpIsDfChatEnhancementsMerged(messageEl)) {
    cpRemovePortrait(messageEl);
    return;
  }

  const header = cpFindMessageHeader(messageEl);
  if (!header) return;

  // Narrator Tools and some automation modules can render an empty sender block.
  // Ensure the name(s) are present so the header doesn't look blank.
  cpEnsureSenderText(message, messageEl, header);

  // If another portrait module (e.g. chat-portrait) already injected a portrait into the
  // message header and we don't already have ours, avoid duplicating portraits.
  try {
    const hasOur = !!header.querySelector?.("img.fe-chat-portrait");
    const hasOther = !!header.querySelector?.(
      'img[class*="chat-portrait-message-portrait"], img.chat-portrait-message-portrait, .chat-portrait-container'
    );
    if (!hasOur && hasOther) return;
  } catch {}

  // Add predictable classes so CSS can align header layout similarly to chat-portrait.
  let portraitSystemId = "generic";
  try {
    portraitSystemId = String(game?.system?.id || "generic");
    header.classList.add("fe-chat-portrait-message-header", "chat-portrait-message-header");
    if (portraitSystemId) {
      header.classList.add(`fe-chat-portrait-message-header-${portraitSystemId}`);
      header.classList.add(`chat-portrait-message-header-${portraitSystemId}`);
    }

    const sender = header.querySelector?.(".message-sender");
    if (sender?.classList) {
      sender.classList.add(`chat-portrait-text-size-name-${portraitSystemId}`);
      sender.classList.add(`chat-portrait-text-header-name-${portraitSystemId}`);
      sender.style?.setProperty?.("align-self", "center", "important");
    }

    const metadata = header.querySelector?.(".message-metadata");
    metadata?.style?.setProperty?.("position", "static", "important");
  } catch {}

  const src = cpGetPortraitSrc(message);
  if (!src) return;

  // IMPORTANT: Support insertion into non-main documents (e.g. chat archive export window).
  // Always create elements using the message element's ownerDocument.
  const doc = messageEl.ownerDocument ?? document;

  // Remove legacy wrapper injection if present.
  try {
    header.querySelector?.(".fe-chat-portrait-wrap")?.remove?.();
  } catch {}

  let img = header.querySelector?.("img.fe-chat-portrait");
  if (!img) {
    img = doc.createElement("img");
    img.className = "fe-chat-portrait";
    img.loading = "lazy";
    img.decoding = "async";
    header.prepend(img);
  }

  try {
    img.classList.add("chat-portrait-message-portrait");
    if (portraitSystemId) img.classList.add(`chat-portrait-message-portrait-${portraitSystemId}`);
  } catch {}

  // Keep a stable reference to the original resource.
  // If we already have a HQ-resampled data URL for this exact request, keep using it.
  const size = Math.max(16, Number(cpGet(CP.SIZE) ?? 64) || 64);
  const shape = String(cpGet(CP.SHAPE) ?? "circle");
  const fit = shape === "none" ? "contain" : "cover";
  // Chat portraits crop top-anchored; keep that distinct in the cache key from the
  // combat tracker's centered crop of the same src/size/fit.
  const key = `${src}@@${size}@@${fit}@@top`;

  const allowHQResample = cpShouldUseHQResample(img, shape);
  const cached = allowHQResample ? cpResampleCacheGet(key) : null;
  const prevKey = img.dataset?.fePortraitResampleKey;
  const prevOrig = img.dataset?.fePortraitOrigSrc;

  // An archive-render UI refresh is scheduled asynchronously. It normally
  // settles while the popup is loading, but it can also arrive after the print
  // pass has replaced this element with its export-resolution bitmap. In that
  // interval the export marker owns `src`; putting the cached 64px screen image
  // (or the original path) back here races the PDF preparation and can leave an
  // unresolved image for the final straggler pass to blank. Styling and alt text
  // may still refresh, but every screen-source write must respect the marker.
  if (cpMayWriteScreenPortraitSource(img)) {
    if (prevKey !== key || prevOrig !== src) {
      img.dataset.fePortraitOrigSrc = src;
      img.dataset.fePortraitResampleKey = key;
      img.src = cached || src;
    } else {
      // Same request; only swap to cache if it arrived since the last render.
      if (cached && img.src !== cached) img.src = cached;
      else if (!allowHQResample && img.src !== src) img.src = src;
    }
  }

  img.alt = cpGetPortraitAlt(message);
  img.title = img.alt;

  cpApplyPortraitStyling(message, img, { size, shape });

  // Resize common dnd5e/midi chat-card icons to avoid huge portraits inside message content.
  cpApplyChatCardIconSizing(messageEl);

  messageEl.classList.add("fe-has-chat-portrait");
}

function cpApplyVarsToDocument(doc) {
  // Delegates to cpSetRootVars which performs the same work with doc normalization.
  cpSetRootVars(doc);
}

function cpRefreshMessagesInRoot(rootLike = document) {
  try {
    const root = rootLike?.[0] ?? rootLike ?? document;
    if (!root?.querySelectorAll) return;

    const messages = root.matches?.("li.chat-message")
      ? [root]
      : root.querySelectorAll("li.chat-message");

    for (const li of messages) {
      const id = li?.dataset?.messageId || li?.dataset?.documentId || li?.getAttribute?.("data-message-id") || li?.getAttribute?.("data-document-id");
      const msg = id ? game.messages?.get(id) : null;
      if (!msg) {
        // Older messages rehydrated by Foundry/chat-log-prune may no longer have a live ChatMessage
        // document in game.messages. Round-marker system messages still need their portrait/header
        // cleanup to run, but plain messages should be left untouched.
        const isRoundMarker = li?.classList?.contains?.("round-marker") || li?.classList?.contains?.("fe-round-marker-chat") || !!li?.querySelector?.(".round-marker");
        if (isRoundMarker) {
          cpRemovePortrait(li);
          li.classList.add("fe-round-marker-chat");
          cpRestoreHeaderForSpecial(li);
        }
        continue;
      }
      cpUpsertPortrait(msg, li);
    }
  } catch {}
}

function cpRefreshAllChatMessages() {
  cpWarnIfChatPortraitModuleActive();

  for (const logEl of feGetChatLogs()) {
    if (!cpIsElement(logEl)) continue;
    cpRefreshMessagesInRoot(logEl);
  }
}

function cpScheduleRefreshMessagesInRoot(rootLike = document, { delay = 24 } = {}) {
  try {
    const root = rootLike?.[0] ?? rootLike ?? document;
    if (!root) return;
    const existing = _cpRefreshRootTimers.get(root);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      try { cpRefreshMessagesInRoot(root); } catch {}
      finally {
        const cur = _cpRefreshRootTimers.get(root);
        if (cur === t) _cpRefreshRootTimers.delete(root);
      }
    }, Math.max(0, Number(delay) || 0));
    _cpRefreshRootTimers.set(root, t);
  } catch {}
}

function cpScheduleRefreshAllChatMessages({ delay = 24 } = {}) {
  try {
    if (_cpRefreshAllTimer) clearTimeout(_cpRefreshAllTimer);
    _cpRefreshAllTimer = setTimeout(() => {
      _cpRefreshAllTimer = null;
      cpRefreshAllChatMessages();
    }, Math.max(0, Number(delay) || 0));
  } catch {}
}

// -------------------------------------
// Exports for other feature modules (e.g. chat archive export)
// -------------------------------------

/**
 * Upsert a chat portrait into a given chat message element.
 * Safe to call on nodes living in other documents (e.g. archive window).
 */
export function feChatPortraitUpsert(message, messageEl) {
  cpUpsertPortrait(message, messageEl);
}

/** Apply chat portrait CSS vars/classes to a specific document. */
export function feChatPortraitApplyVars(doc = document) {
  cpApplyVarsToDocument(doc);
}

function cpRegisterSettings() {
  feRegisterSetting(CP.ENABLED, () => {
      cpSetRootVars();
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.HIDE_WRAP, () => {
      cpSetRootVars();
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.USE_TOKEN, () => {
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.SIZE, () => {
      cpSetRootVars();
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.CARD_ICON_SIZE, () => {
      cpSetRootVars();
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });


  feRegisterSetting(CP.SHAPE, () => {
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.BORDER_MODE, () => {
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.BORDER_WIDTH, () => {
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.BORDER_COLOR, () => {
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  feRegisterSetting(CP.NAME_ALIGN, () => {
      cpSetRootVars();
      cpScheduleRefreshAllChatMessages({ delay: 0 });
      feFireChatUiUpdated({ reason: "portrait-settings", document });
    });

  // Message type filters
  const typeSetting = (key) =>
    feRegisterSetting(key, () => {
        cpScheduleRefreshAllChatMessages({ delay: 0 });
      });

  typeSetting(CP.SHOW_IC);
  typeSetting(CP.SHOW_OOC);
  typeSetting(CP.SHOW_EMOTE);
  typeSetting(CP.SHOW_WHISPER);
  typeSetting(CP.SHOW_ROLL);
  typeSetting(CP.SHOW_OTHER);
}

Hooks.once("init", () => {
  cpRegisterSettings();
});

Hooks.once("ready", () => {
  cpSetRootVars();
  cpScheduleRefreshAllChatMessages({ delay: 0 });
});

// Store a stable portrait src on the message at creation time.
// This mirrors chat-portrait's behavior and improves long-term consistency
// (archives, renamed/deleted actors, etc.).
function cpCaptureMessagePortrait(message, data) {
  try {
    // Respect module enable, but it's harmless to store even if later hidden.
    if (!cpEnabled()) return;

    // Avoid overwriting an existing stored portrait.
    const existing = cpGetStoredPortraitSrc(message) || data?.flags?.[MODULE_ID]?.[FE_FLAG_PORTRAIT_SRC];
    if (existing) return;

    const src = cpGetPortraitSrc(message);
    if (!src) return;
    cpSetStoredPortraitSrcOnPreCreate(message, src);
  } catch {
    /* no-op */
  }
}

// fe-chat-enhance registers its final speaker pass first. Wait until after
// setup so CGMP and the stage can choose the speaker before we store a portrait.
Hooks.once("setup", () => {
  queueMicrotask(() => Hooks.on("preCreateChatMessage", cpCaptureMessagePortrait));
});

Hooks.on("renderChatMessageHTML", (message, html) => {
  cpUpsertPortrait(message, cpExtractChatMessageElement(html));
});

Hooks.on("renderChatLog", () => {
  // Portrait insertion is performed per-message via renderChatMessageHTML.
  // Keep this hook lightweight to avoid whole-log post-processing passes.
  cpSetRootVars();
});

Hooks.on(`${MODULE_ID}.chatUiUpdated`, (payload) => {
  try {
    const doc = payload?.document ?? payload?.root?.ownerDocument ?? document;
    cpSetRootVars(doc);

    // renderChatMessageHTML already upserts portraits one message at a time.
    // Avoid whole-root rescans on every chat-log render; reserve broad refreshes
    // for explicit UI/setting changes instead.
    if (payload?.reason === "renderChatLog") return;

    // Portrait settings already perform an immediate local refresh in their onChange handlers.
    // Do not refresh again here, or the same whole-log pass runs twice.
    if (payload?.reason === "portrait-settings") return;

    if (payload?.root && payload?.reason === "archive-render") cpScheduleRefreshMessagesInRoot(payload.root, { delay: 0 });
    else cpScheduleRefreshAllChatMessages({ delay: 0 });
  } catch {
    cpSetRootVars();
    cpScheduleRefreshAllChatMessages({ delay: 0 });
  }
});
