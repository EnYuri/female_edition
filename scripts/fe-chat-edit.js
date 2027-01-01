import { feLocalize, feFormat } from "./fe-i18n.js";
// Message editing feature (split)
// Provides inline edit and chat context menu option.

import { feRegisterTemplates, feRenderTemplate } from "./fe-template.js";
import {
  MODULE_ID,
  S,
  feSetting,
  feMarkdownToHTML,
  feUnwrapProseMirrorHTML,
  feCaptureMessageRenderFlagsOnPreUpdate,
  feNormalizeChatMessageId,
  feGetMessageIdFromElement,
} from "./fe-chat-enhance.js";

// Markup lives in templates/fe-chat-edit-panel.hbs; preloaded at `init` (fe-template.js).
const [FE_EDIT_PANEL_TEMPLATE] = feRegisterTemplates("fe-chat-edit-panel.hbs");

function feEnsureMessageEditControl(message, messageEl) {
  if (!(messageEl instanceof HTMLElement)) return;
  if (!message || !feCanEditMessage(message)) return;

  // Always remove the header delete icon to prevent overlap with the ellipsis.
  feRemoveMessageDeleteControl(messageEl);

  const metadata = messageEl.querySelector(".message-metadata");
  if (!metadata) return;

  // Bind existing edit control (if present)
  const existing = metadata.querySelector("a.message-edit");
  if (existing) {
    if (existing.dataset.feEditBound === "1") return;
    existing.dataset.feEditBound = "1";
    existing.addEventListener(
      "click",
      (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        feStartInlineEdit(message);
      },
      true
    );
    return;
  }

  // Otherwise, insert our own control.
  const doc = messageEl?.ownerDocument ?? document;
  const a = doc.createElement("a");
  a.classList.add("message-edit", "fe-message-edit");
  a.setAttribute("role", "button");
  a.setAttribute("aria-label", feLocalize("FE.ChatEdit.EditMessage"));
  a.dataset.action = "feEditMessage";
  a.innerHTML = '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i>';
  a.addEventListener(
    "click",
    (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      feStartInlineEdit(message);
    },
    true
  );

  metadata.prepend(a);
}

// -------------------------------------
// Edit existing messages (v13-safe)
// Inspired by mrkb-fvtt-modules/fvtt-chat-enhancements (chatEditor.mjs)
// -------------------------------------

// The floating editor reuses its DOM across messages. A pending update
// belongs to the session that started it, even if we reopen the same id.
let feEditSession = null;
const fePausedEdits = new WeakMap();
let feDisabledChatInput = null;

function feCanEditMessage(msg) {
  try {
    return !!msg?.canUserModify?.(game.user, "update");
  } catch {
    return false;
  }
}

// Walk the whole body in document order. A lone paragraph must not hide
// its sibling headings, list items, containers or bare text.
function feHtmlToPlainText(html) {
  try {
    const doc = new DOMParser().parseFromString(String(html ?? ""), "text/html");
    const blocks = new Set(["ADDRESS", "ARTICLE", "ASIDE", "DIV", "FIGURE", "FIGCAPTION",
      "FOOTER", "HEADER", "MAIN", "NAV", "SECTION", "TABLE", "TR", "UL", "OL", "DL", "DT", "DD"]);
    const project = node => {
      if (node.nodeType === 3) return (node.textContent ?? "").replace(/[\t\r\n ]+/g, " ");
      if (node.nodeType !== 1) return "";
      const tag = node.tagName;
      if (["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"].includes(tag)) return "";
      if (tag === "BR") return "\n";
      if (tag === "HR") return "\n---\n";
      if (tag === "PRE") return "\n" + node.textContent + "\n";
      let text = "";
      let ordinal = node.start ?? 1;
      for (const child of node.childNodes) {
        let next = project(child);
        if (child.tagName === "LI") {
          const marker = tag === "OL" ? (ordinal++) + ". " : "- ";
          next = "\n" + marker + next.trim() + "\n";
        }
        if (text.endsWith("\n") && next === " ") continue;
        if (text.endsWith("\n") && next.startsWith("\n") && child.tagName !== "BR") next = next.slice(1);
        text += next;
      }
      if (/^H[1-6]$/.test(tag)) return "\n" + "#".repeat(Number(tag[1])) + " " + text.trim() + "\n";
      if (tag === "BLOCKQUOTE") return "\n" + text.trim().replace(/^/gm, "> ") + "\n";
      if (tag === "TD" || tag === "TH") return text.trim() + " ";
      if (tag === "P" && !text.trim()) return "\n\n";
      if (tag === "P" || blocks.has(tag)) return text.trim() ? "\n" + text.trim() + "\n" : "";
      return text;
    };
    return project(doc.body).trim();
  } catch {
    // Last-resort plain regex strip (cross-origin sandbox or test environment).
    return String(html ?? "")
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote|section)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .trim();
  }
}

function feGetEditableRaw(msg) {
  const stored = msg?.getFlag?.(MODULE_ID, "raw") ?? msg?.getFlag?.(MODULE_ID, "plain") ?? null;
  if (stored != null) {
    // `raw` holds the plain markdown source, so it is normally returned untouched
    // (literal tags the user typed on purpose stay literal). The one exception: the old
    // narrator stored <br> in raw (it now stores \n), and editing such a legacy message
    // in markdown mode escaped it to &lt;br&gt;. Normalize that single case only.
    const raw = String(stored);
    return feUnwrapProseMirrorHTML(raw) ?? raw.replace(/<br\s*\/?>/gi, "\n");
  }

  const html = String(msg?.content ?? "");
  if (!html) return "";
  return feHtmlToPlainText(html);
}

// Session-persistent floating position (null until the user drags the panel).
let FE_EDITOR_POS = null;

function feEnsureInlineEditorUI() {
  let wrap = document.getElementById("fe-chat-inline-editor");
  if (wrap) return wrap;

  wrap = document.createElement("div");
  wrap.id = "fe-chat-inline-editor";
  wrap.className = "fe-chat-inline-editor";
  // A floating, draggable panel (appended to <body>, position: fixed) — no longer
  // glued above the chat form.
  wrap.innerHTML = feRenderTemplate(FE_EDIT_PANEL_TEMPLATE);

  document.body.appendChild(wrap);

  const textarea = wrap.querySelector(".fe-chat-inline-editor-text");
  const btnSave = wrap.querySelector(".fe-chat-inline-editor-save");
  const btnCancel = wrap.querySelector(".fe-chat-inline-editor-cancel");
  const btnClose = wrap.querySelector(".fe-edit-close");

  btnSave.addEventListener("click", () => feCommitInlineEdit());
  btnCancel.addEventListener("click", () => feCancelInlineEdit());
  btnClose.addEventListener("click", () => feCancelInlineEdit());

  wrap.querySelectorAll(".fe-edit-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => feSetEditMode(wrap, btn.dataset.mode));
  });

  // Auto-grow the textarea like the sidebar chat input (within CSS min/max bounds).
  textarea.addEventListener("input", () => feAutoGrowEditorTextarea(textarea));

  textarea.addEventListener("keydown", (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return;
    // Enter => save (mirrors the sidebar chat input); Shift+Enter inserts a newline.
    // Ctrl/Cmd+Enter also saves (kept for muscle memory).
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      if (!ev.repeat) feCommitInlineEdit();
      return;
    }
    // Escape = cancel. stopPropagation keeps ESC out of Foundry's game menu.
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      feCancelInlineEdit();
    }
  });

  feMakeEditorDraggable(wrap, wrap.querySelector("[data-fe-drag-handle]"));

  return wrap;
}

// Grow the textarea to fit its content, clamped by CSS min/max-height.
function feAutoGrowEditorTextarea(textarea) {
  if (!textarea) return;
  try {
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  } catch {}
}

// Drag the floating editor by its header. Position is stored in FE_EDITOR_POS so it
// survives mode toggles / re-opens within the session (resets on reload).
function feMakeEditorDraggable(wrap, handle) {
  if (!wrap || !handle) return;
  let dragging = false;
  let startX = 0, startY = 0, baseLeft = 0, baseTop = 0;

  const onMove = (ev) => {
    if (!dragging) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    const w = wrap.offsetWidth;
    const h = wrap.offsetHeight;
    // Keep the panel within the viewport (leave a small margin).
    const left = Math.min(Math.max(8, baseLeft + dx), window.innerWidth - w - 8);
    const top = Math.min(Math.max(8, baseTop + dy), window.innerHeight - h - 8);
    FE_EDITOR_POS = { left, top };
    fePlaceEditorAt(wrap, left, top);
  };

  const onUp = () => {
    dragging = false;
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    handle.classList.remove("fe-dragging");
  };

  handle.addEventListener("pointerdown", (ev) => {
    // Ignore drags that start on the toggle buttons / close button.
    if (ev.target.closest("button")) return;
    if (ev.button !== 0) return;
    dragging = true;
    const rect = wrap.getBoundingClientRect();
    startX = ev.clientX;
    startY = ev.clientY;
    baseLeft = rect.left;
    baseTop = rect.top;
    handle.classList.add("fe-dragging");
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    ev.preventDefault();
  });
}

// Place the panel: restore the dragged position, else anchor just above the chat form.
function fePositionInlineEditor(wrap) {
  if (!wrap) return;
  if (FE_EDITOR_POS) {
    fePlaceEditorAt(wrap, FE_EDITOR_POS.left, FE_EDITOR_POS.top);
    return;
  }
  // Default: anchored to the bottom-right above the chat sidebar input.
  const chatForm =
    document.querySelector("#chat-form") ||
    document.querySelector("form.chat-form") ||
    document.querySelector("#chat-controls")?.closest("form") ||
    document.querySelector("#chat-message");
  try {
    const rect = chatForm?.getBoundingClientRect?.();
    if (rect && rect.width) {
      const w = wrap.offsetWidth || 420;
      const h = wrap.offsetHeight || 220;
      let left = rect.right - w;
      let top = rect.top - h - 10;
      left = Math.min(Math.max(8, left), window.innerWidth - w - 8);
      top = Math.min(Math.max(8, top), window.innerHeight - h - 8);
      fePlaceEditorAt(wrap, left, top);
      return;
    }
  } catch {}
  // Last resort: the default bottom-right corner (offsets live in fe-chat-edit.css).
  wrap.classList.add("fe-editor-corner");
  wrap.style.removeProperty("left");
  wrap.style.removeProperty("top");
}

// The only geometry this feature writes inline: a dragged/anchored pixel position,
// which no stylesheet can express. Everything else (visibility, the corner fallback)
// is a class in fe-chat-edit.css.
function fePlaceEditorAt(wrap, left, top) {
  wrap.classList.remove("fe-editor-corner");
  wrap.style.left = `${left}px`;
  wrap.style.top = `${top}px`;
}

function feSetChatInputDisabled(disabled) {
  if (!disabled) {
    if (feDisabledChatInput) {
      feDisabledChatInput.disabled = false;
      feDisabledChatInput.classList.remove("fe-chat-input-disabled");
      feDisabledChatInput = null;
    }
    return;
  }
  if (feDisabledChatInput?.isConnected) return;
  const inputs = [...document.querySelectorAll("#chat-message, #chat-form textarea[name='message']")];
  const visible = inputs.filter(input => input.getClientRects().length);
  const input = visible.find(el => el.closest("#sidebar")) ?? visible[0] ?? inputs[0];
  if (!input || input.disabled) return;
  feDisabledChatInput = input;
  input.disabled = true;
  input.classList.add("fe-chat-input-disabled");
}

function feSetEditMode(wrap, newMode) {
  const session = feEditSession;
  if (!wrap || !session || newMode === session.mode || !["html", "markdown"].includes(newMode)) return;

  const textarea = wrap.querySelector(".fe-chat-inline-editor-text");
  if (!textarea) return;
  session.drafts[session.mode] = textarea.value;
  textarea.value = session.drafts[newMode];
  session.mode = newMode;

  wrap.querySelectorAll(".fe-edit-mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === newMode);
  });

  feAutoGrowEditorTextarea(textarea);
  textarea?.focus();
}

function feStartInlineEdit(msg) {
  if (!feCanEditMessage(msg)) {
    ui?.notifications?.warn(feLocalize("FE.ChatEdit.feStartInlineEdit"));
    return;
  }
  const wrap = feEnsureInlineEditorUI();
  if (!wrap) return;

  const textarea = wrap.querySelector(".fe-chat-inline-editor-text");
  if (feEditSession?.id === msg.id) {
    textarea.focus();
    return;
  }
  if (feEditSession) {
    const previous = feEditSession;
    previous.drafts[previous.mode] = textarea.value;
    if (previous.saving || previous.drafts.markdown !== previous.original.markdown
        || previous.drafts.html !== previous.original.html) {
      fePausedEdits.set(previous.message, previous);
    }
  }
  feEditSession = fePausedEdits.get(msg);
  if (feEditSession) fePausedEdits.delete(msg);
  else {
    const original = { markdown: feGetEditableRaw(msg), html: String(msg.content ?? "") };
    feEditSession = {
      id: msg.id, message: msg, mode: "markdown", saving: false,
      original, drafts: { ...original }, baseline: { ...original },
    };
  }
  const initialMode = feEditSession.mode;
  textarea.value = feEditSession.drafts[initialMode];

  // Sync toggle button active state
  wrap.querySelectorAll(".fe-edit-mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === initialMode);
  });

  wrap.classList.add("fe-open");
  feSetChatInputDisabled(true);

  // Measure-then-place: make it visible (.fe-open set above) so offsetWidth/Height
  // are real before anchoring, then size the textarea to its content.
  fePositionInlineEditor(wrap);
  feAutoGrowEditorTextarea(textarea);

  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
}

async function feCommitInlineEdit() {
  const wrap = document.getElementById("fe-chat-inline-editor");
  if (!wrap) return;
  const textarea = wrap.querySelector(".fe-chat-inline-editor-text");
  const session = feEditSession;
  if (!textarea || !session || session.saving) return;
  const { id: msgId, mode } = session;
  const other = mode === "html" ? "markdown" : "html";
  const draft = textarea.value;
  const finish = () => {
    if (session !== feEditSession || session.mode !== mode || textarea.value !== draft) return;
    if (session.drafts[other] !== session.original[other]) {
      feSetEditMode(wrap, other);
      return;
    }
    feCancelInlineEdit();
  };
  // Opening rich content in text mode and pressing Save without editing
  // must not replace the original markup with its plain-text projection.
  if (draft === session.original[mode]) {
    finish();
    return;
  }
  const raw = draft.trim();

  const msg = game?.messages?.get?.(msgId);
  if (!msg) {
    feCancelInlineEdit();
    return;
  }
  // Compare both representations. Another client may change the source
  // while producing identical HTML, or edit only the rendered content.
  const sourceChanged = () => session.baseline.html !== String(msg.content ?? "")
    || session.baseline.markdown !== feGetEditableRaw(msg);
  if (sourceChanged()) {
    ui?.notifications?.error(feLocalize("FE.ChatEdit.SourceChanged"));
    return;
  }

  session.saving = true;
  try {
    if (session.overwriteMode === mode) {
      const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: { title: feLocalize("FE.ChatEdit.EditMessage") },
        content: feLocalize("FE.ChatEdit.ConfirmDraftOverwrite"),
        rejectClose: false,
      });
      if (!confirmed || session !== feEditSession || session.mode !== mode || textarea.value !== draft) return;
      if (game.messages.get(msgId) !== msg || sourceChanged()) {
        ui?.notifications?.error(feLocalize("FE.ChatEdit.SourceChanged"));
        return;
      }
    }
    const updated = mode === "html"
      ? await feUpdateMessageFromHTML(msg, raw)
      : await feUpdateMessageFromRaw(msg, raw);
    // A preUpdate hook can cancel an update without throwing.
    if (!updated) {
      ui?.notifications?.error(feLocalize("FE.ChatEdit.feCommitInlineEdit"));
      return;
    }
    session.original[mode] = draft;
    session.baseline = { markdown: feGetEditableRaw(msg), html: String(msg.content ?? "") };
    // Switching modes during the request exposes the old projection. Refresh
    // it only if untouched. The visible draft lives in the shared textarea.
    const viewingOther = session === feEditSession && session.mode === other;
    const otherDraft = viewingOther ? textarea.value : session.drafts[other];
    const untouched = otherDraft === session.original[other];
    // An independently edited draft may still be based on the previous
    // message. Keep it available, but don't silently overwrite this save.
    const outdated = session.overwriteMode === other || session.original[other] !== session.baseline[other];
    session.overwriteMode = outdated && !untouched && otherDraft !== session.baseline[other] ? other : null;
    session.original[other] = session.baseline[other];
    session.drafts[other] = untouched ? session.baseline[other] : otherDraft;
    if (untouched && viewingOther && textarea.value !== session.baseline[other]) {
      textarea.value = session.baseline[other];
      feAutoGrowEditorTextarea(textarea);
    }
    if (fePausedEdits.get(msg) === session && session.drafts.markdown === session.original.markdown
        && session.drafts.html === session.original.html) fePausedEdits.delete(msg);
  } catch (err) {
    console.error(feLocalize("FE.Diagnostics.ChatEdit.feCommitInlineEdit"), err);
    ui?.notifications?.error(feLocalize("FE.ChatEdit.feCommitInlineEdit"));
    return;
  } finally {
    session.saving = false;
  }

  finish();
}

function feCancelInlineEdit() {
  const wrap = document.getElementById("fe-chat-inline-editor");
  if (wrap) {
    wrap.classList.remove("fe-open");
    const textarea = wrap.querySelector(".fe-chat-inline-editor-text");
    if (textarea) textarea.value = "";
  }
  feEditSession = null;
  feSetChatInputDisabled(false);
}

function feBuildEditUpdate(rawText) {
  const entered = (rawText ?? "").toString();
  const raw = feUnwrapProseMirrorHTML(entered) ?? entered;
  const html = feMarkdownToHTML(raw);
  return {
    content: html,
    [`flags.${MODULE_ID}.raw`]: raw,
    [`flags.${MODULE_ID}.plain`]: raw,
    [`flags.${MODULE_ID}.markdown`]: true,
  };
}

function feApplyRawEditPreUpdate(message, changed, userId = null) {
  try {
    if (!changed || typeof changed !== "object") return;
    const modFlags = changed.flags?.[MODULE_ID] ?? null;
    // A v14 flag deletion may appear as an operation object, never as source text.
    const hasRaw = typeof modFlags?.raw === "string";
    const hasPlain = typeof modFlags?.plain === "string";
    if (!hasRaw && !hasPlain) return;

    const candidateRaw = String((hasRaw ? modFlags.raw : modFlags.plain) ?? "");
    const nextRaw = feUnwrapProseMirrorHTML(candidateRaw) ?? candidateRaw;
    const currentRaw = String(
      message?.getFlag?.(MODULE_ID, "raw") ??
      message?.getFlag?.(MODULE_ID, "plain") ??
      message?.flags?.[MODULE_ID]?.raw ??
      message?.flags?.[MODULE_ID]?.plain ??
      ""
    );

    const rawChanged = nextRaw !== currentRaw;
    // If the raw text hasn't changed, the caller's payload already has the correct
    // flags. No need to rewrite them — just leave the changed object untouched.
    if (!rawChanged) return;

    const html = feMarkdownToHTML(nextRaw);
    changed.content = html;

    if (!changed.flags || typeof changed.flags !== "object") changed.flags = {};
    if (!changed.flags[MODULE_ID] || typeof changed.flags[MODULE_ID] !== "object") changed.flags[MODULE_ID] = {};
    changed.flags[MODULE_ID].raw = nextRaw;
    changed.flags[MODULE_ID].plain = nextRaw;
    changed.flags[MODULE_ID].markdown = true;

    feCaptureMessageRenderFlagsOnPreUpdate(message, changed, userId ?? game?.user?.id ?? null);
    // NOTE: fePrepareInlineRollSnapshotOnPreUpdate was intentionally removed.
    // Freezing [[formula]] → anchor HTML in message.content before storage causes the same
    // hash-mismatch issue as in preCreate. Leave [[formula]] as-is; Foundry's enrichHTML
    // evaluates it on next render, and feSnapshotOrRestoreInlineRolls captures that result.
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.ChatEdit.feApplyRawEditPreUpdate", { MODULE_ID: MODULE_ID }), err);
  }
}

async function feUpdateMessageFromRaw(msg, rawText) {
  const payload = feBuildEditUpdate(rawText);
  return msg.update(payload);
}

// HTML edits invalidate the previous markdown source. Otherwise reopening
// the message shows the old text and can silently undo the HTML edit.
async function feUpdateMessageFromHTML(msg, htmlText) {
  const payload = { content: (htmlText ?? "").toString() };
  for (const key of ["raw", "plain", "markdown"]) {
    if (Object.hasOwn(msg.flags?.[MODULE_ID] ?? {}, key)) payload[`flags.${MODULE_ID}.-=${key}`] = null;
  }
  return msg.update(payload);
}

function fePatchChatContextOptions(inject) {
  const method = "_getEntryContextOptions";

  const patchOne = (host, flagKey) => {
    try {
      if (!host) return;
      if (host[flagKey]) return;
      if (typeof host[method] !== "function") return;

      const original = host[method];
      host[method] = function (...args) {
        const options = original.apply(this, args) ?? [];
        try {
          inject(options);
        } catch (e) {
          console.warn(feLocalize("FE.Diagnostics.ChatEdit.fePatchChatContextOptions"), e);
        }
        return options;
      };

      host[flagKey] = true;
    } catch (e) {
      console.warn(feLocalize("FE.Diagnostics.ChatEdit.fePatchChatContextOptions2"), e);
    }
  };

  const patch = () => {
    // Patch the ChatLog class prototype early (v13). This must happen before
    // the ChatLog builds its ContextMenu, otherwise the handler can capture the
    // unpatched method.
    const ChatLogClass = foundry?.applications?.sidebar?.tabs?.ChatLog;
    patchOne(ChatLogClass?.prototype, "__feEditContextPatchedClassProto");

    const chat = ui?.chat;
    patchOne(chat?.constructor?.prototype, "__feEditContextPatchedProto");
    patchOne(chat, "__feEditContextPatchedInstance");
  };

  patch();
  Hooks.on("renderChatLog", patch);
}

/**
 * Install the "메시지 수정" (edit message) entry into the chat message context menu.
 *
 * Important: this must run during init (before ChatLog creates its ContextMenu)
 * or Foundry may bind a handler to the original _getEntryContextOptions.
 */
function feInstallEditContextMenuEarly() {
  if (feInstallEditContextMenuEarly._done) return;
  feInstallEditContextMenuEarly._done = true;

  const inject = (options) => {
    // Respect the setting at runtime (so users can toggle without reload).
    if (feSetting(S.EDIT_ENABLED) === false) return;
    if (!Array.isArray(options)) return;

    // Avoid duplicates if multiple hooks/patches fire.
    if (
      options.some(
        (o) => o?.feId === "fe-edit-message" || String(o?.name ?? "") === feLocalize("FE.ChatEdit.EditMessage")
      )
    ) {
      return;
    }

    const visible = (target) => {
      const msg = feMessageFromContextLI(target);
      return feCanEditMessage(msg);
    };

    // v14 replaced ContextMenuEntry#name/#condition with label/visible (removal slated
    // for v16); v13 reads only name/condition, so fill both.
    options.unshift({
      feId: "fe-edit-message",
      label: feLocalize("FE.ChatEdit.EditMessage"),
      name: feLocalize("FE.ChatEdit.EditMessage"),
      icon: '<i class="fa-solid fa-pen-to-square"></i>',
      visible,
      condition: visible,
      callback: (target) => {
        const msg = feMessageFromContextLI(target);
        if (!msg) return;
        feStartInlineEdit(msg);
      },
    });
  };

  // FVTT v13 (ApplicationV2) - Document context options
  // ChatMessage => getChatMessageContextOptions
  Hooks.on("getChatMessageContextOptions", (_app, options) => inject(options));

  // Back-compat: some modules still use legacy chat context hook
  Hooks.on("getChatLogEntryContext", (_html, options) => inject(options));

  // Patch the ChatLog method as a fallback (works even if hooks aren't fired).
  fePatchChatContextOptions(inject);
}

function feInstallEditHandlers() {
  if (feSetting(S.EDIT_ENABLED) === false) return;

  // Context menu injection is installed during init.

  // Delegated click handler for the pencil icon (covers existing + newly-rendered messages)
  if (!feInstallEditHandlers._delegateBound) {
    feInstallEditHandlers._delegateBound = true;
    document.addEventListener(
      "click",
      (ev) => {
        if (feSetting(S.EDIT_ENABLED) === false) return;

        const btn = ev.target?.closest?.("a.message-edit, button.message-edit");
        if (!btn) return;

        const li = btn.closest("li.chat-message");
        const msgId = feGetMessageIdFromElement(li);
        if (!msgId) return;

        const msg = game.messages?.get?.(msgId);
        if (!feCanEditMessage(msg)) return;

        ev.preventDefault();
        ev.stopPropagation();
        feStartInlineEdit(msg);
      },
      true
    );
  }

  // v13+: supported hook (HTMLElement). Ensure an edit control exists even when
  // other modules/themes remove or hide the default edit icon.
  if (!feInstallEditHandlers._renderHookBound) {
    feInstallEditHandlers._renderHookBound = true;
    Hooks.on("renderChatMessageHTML", (message, html) => {
      try {
        // v13 hook provides an HTMLElement already.
        feRemoveMessageDeleteControl(html);

        if (feSetting(S.EDIT_ENABLED) === false) return;
        feEnsureMessageEditControl(message, html);
      } catch (e) {
        console.warn(feFormat("FE.Diagnostics.ChatEdit.feInstallEditHandlers", { MODULE_ID: MODULE_ID }), e);
      }
    });
  }

  // Backfill: existing chat log entries were rendered before our hooks ran.
  // Ensure the edit icon exists for already-posted messages.
  feScheduleEditControlsRefresh(document, 0);

  // Re-apply after chat log re-renders (popout, refresh, etc.)
  if (!feInstallEditHandlers._backfillHookBound) {
    feInstallEditHandlers._backfillHookBound = true;
    Hooks.on("renderChatLog", (_app, html) => {
      try {
        const root = html?.[0] ?? html?.element?.[0] ?? html ?? document;
        feScheduleEditControlsRefresh(root, 0);
      } catch {
        feScheduleEditControlsRefresh(document, 0);
      }
    });
  }
}

function feMessageFromContextLI(target) {
  // Foundry may pass either the <li> itself or an inner element. It can also pass a jQuery wrapper.
  try {
    const el0 = target?.[0] ?? target;
    // FVTT v13+: chat message list items can use either data-message-id or data-document-id.
    const el = el0?.closest
      ? el0.closest("[data-message-id],[data-document-id]") ?? el0
      : el0;

    const id =
      el?.dataset?.messageId ??
      el?.dataset?.documentId ??
      (typeof target?.data === "function" ? target.data("messageId") : undefined) ??
      (typeof target?.data === "function" ? target.data("documentId") : undefined) ??
      (typeof target?.attr === "function" ? target.attr("data-message-id") : undefined) ??
      (typeof target?.attr === "function" ? target.attr("data-document-id") : undefined) ??
      (typeof el?.getAttribute === "function" ? el.getAttribute("data-message-id") : undefined) ??
      (typeof el?.getAttribute === "function" ? el.getAttribute("data-document-id") : undefined);

    const norm = feNormalizeChatMessageId(id);
    if (!norm) return null;

    // Prefer the normalized ID (v13 can use UUID-like values such as ChatMessage.<id>).
    return game.messages?.get?.(norm) ?? game.messages?.get?.(id) ?? null;
  } catch (_e) {
    return null;
  }
}


function feRemoveMessageDeleteControl(messageEl) {
  try {
    const el0 = messageEl?.[0] ?? messageEl;
    if (!el0?.querySelector) return;
    // Remove the header trash icon (it can overlap the ellipsis / edit icon)
    el0.querySelectorAll(".message-metadata .message-delete")?.forEach((el) => el.remove());
  } catch (_e) {
    /* noop */
  }
}

const feEditRefreshTimers = new WeakMap();

function feScheduleEditControlsRefresh(rootLike = document, delay = 0) {
  try {
    const root = rootLike?.[0] ?? rootLike ?? document;
    if (!root) return;
    const existing = feEditRefreshTimers.get(root);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      try { feEnsureEditControlsForExistingMessages(root); } catch {}
      finally {
        const cur = feEditRefreshTimers.get(root);
        if (cur === t) feEditRefreshTimers.delete(root);
      }
    }, Math.max(0, Number(delay) || 0));
    feEditRefreshTimers.set(root, t);
  } catch {}
}

function feGetChatMessagesInRoot(rootLike = document) {
  try {
    const root = rootLike?.[0] ?? rootLike ?? document;
    if (!root?.querySelectorAll) return document.querySelectorAll("#chat-log li.chat-message, ol.chat-log li.chat-message");
    if (root.matches?.("li.chat-message")) return [root];
    return root.querySelectorAll("li.chat-message");
  } catch {
    return document.querySelectorAll("#chat-log li.chat-message, ol.chat-log li.chat-message");
  }
}

function feEnsureEditControlsForExistingMessages(rootLike = document) {
  try {
    const messages = feGetChatMessagesInRoot(rootLike);

    for (const li of messages) {
      // Always remove the delete icon for layout stability.
      feRemoveMessageDeleteControl(li);

      if (!feSetting(S.EDIT_ENABLED)) continue;

      const msgId = feGetMessageIdFromElement(li);
      if (!msgId) continue;

      const msg = game?.messages?.get?.(msgId);
      if (!msg) continue;

      feEnsureMessageEditControl(msg, li);
    }
  } catch (e) {
    console.warn(feFormat("FE.Diagnostics.ChatEdit.feEnsureEditControlsForExistingMessages", { MODULE_ID: MODULE_ID }), e);
  }
}


// ── Defensive: keep one bad module's context-menu condition from breaking ALL menus ──
// Foundry's ContextMenu#render evaluates every entry's `visible`/`condition` inside a
// single reduce WITHOUT try/catch (context-menu.mjs). If ANY module's condition throws
// (e.g. monks-tokenbar's canHeroPointReroll reads `li.dataset` when the target is
// undefined), the whole reduce throws and the menu never opens — including the
// right-click AND "…" chat-message menus (same path). We wrap each entry's check so a
// throw is treated as "hidden" instead of aborting the menu. Idempotent.
// Gated to v13 only (per request) — v14 is left untouched.
function feGuardContextMenuEntry(entry) {
  if (!entry || typeof entry !== "object") return entry;
  for (const key of ["visible", "condition"]) {
    const fn = entry[key];
    if (typeof fn === "function" && !fn.__feGuarded) {
      const guarded = function (...args) {
        try {
          return fn.apply(this, args);
        } catch (e) {
          console.warn(feFormat("FE.Diagnostics.ChatEdit.feGuardContextMenuEntry", { MODULE_ID: MODULE_ID }), e);
          return false;
        }
      };
      guarded.__feGuarded = true;
      entry[key] = guarded;
    }
  }
  return entry;
}

function feHardenContextMenuConditions() {
  try {
    if (Number(game.release?.generation) !== 13) return; // v13-only
    const CM = foundry?.applications?.ux?.ContextMenu ?? globalThis.ContextMenu;
    const proto = CM?.prototype;
    if (!proto || proto.__feConditionGuardInstalled) return;
    const origRender = proto.render;
    if (typeof origRender !== "function") return;
    proto.render = function (...args) {
      try {
        if (Array.isArray(this.menuItems)) this.menuItems.forEach(feGuardContextMenuEntry);
      } catch {
        /* no-op */
      }
      return origRender.apply(this, args);
    };
    proto.__feConditionGuardInstalled = true;
  } catch (e) {
    console.warn(feFormat("FE.Diagnostics.ChatEdit.feHardenContextMenuConditions", { MODULE_ID: MODULE_ID }), e);
  }
}

Hooks.once("init", () => {
  feHardenContextMenuConditions();
  feInstallEditContextMenuEarly();
});

Hooks.once("ready", () => {
  feInstallEditHandlers();
});

Hooks.on("preUpdateChatMessage", (message, changed, _options, userId) => {
  feApplyRawEditPreUpdate(message, changed, userId);
});

// If the message currently being edited is deleted by anyone (GM, automation, etc.),
// close the inline editor immediately so it does not remain open as a stale orphan.
Hooks.on("deleteChatMessage", (message) => {
  try {
    const id = feNormalizeChatMessageId(message?.id ?? message?._id);
    if (!id || id !== feEditSession?.id) return;
    feCancelInlineEdit();
  } catch {
    /* no-op */
  }
});

Hooks.on(`${MODULE_ID}.chatUiUpdated`, (payload) => {
  try {
    const reason = payload?.reason ?? null;
    if (reason !== "edit-settings") return;
    feScheduleEditControlsRefresh(payload?.document ?? document, 0);
  } catch (err) {
    console.warn(feLocalize("FE.Diagnostics.ChatEdit.warn"), err);
  }
});
