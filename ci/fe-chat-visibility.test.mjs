import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import * as util from "../scripts/fe-util.js";
import { feComputeMessageRenderState, feIsNarratorToolsMessage } from "../scripts/fe-render-state.js";
import { feIsNarratorMessageElementInWindow } from "../scripts/fe-texture.js";

const sent = [];
let onChatMessage, mode;
globalThis.Hooks = {
  once() {},
  on(hook, fn) {
    if (hook === "chatMessage" && fn.name === "_fnOnChatMessage") onChatMessage = fn;
  },
};
globalThis.game = {
  user: { id: "u", role: 4 },
  release: { generation: 14 },
  modules: new Map(),
  settings: {
    get(scope, key) {
      if (scope !== "core" || key !== "messageMode") return;
      if (mode instanceof Error) throw mode;
      return mode;
    },
  },
};
globalThis.CONST = { CHAT_MESSAGE_STYLES: { IC: 2, OOC: 1 } };
globalThis.CONFIG = { ChatMessage: { modes: { public: {}, ic: {}, gm: {}, blind: {}, self: {} } } };
globalThis.document = { getElementById() {}, querySelector() {} };
globalThis.ChatMessage = { async create(data, options) { sent.push({ data, options }); return data; } };
globalThis.ui = { notifications: { error() {} } };
await import("../scripts/fe-narrator.js");

function functionSource(file, name) {
  const src = readFileSync(new URL("../scripts/" + file, import.meta.url), "utf8");
  const match = src.match(new RegExp("^(?:async )?function " + name + "\\([^\\n]*\\) \\{[\\s\\S]*?^\\}", "m"));
  assert.ok(match, name);
  return match[0];
}

test("old narrator flags work in the sidebar, portraits and archive with narrator-tools disabled", () => {
  const portrait = vm.runInNewContext("(" + functionSource("fe-chat-portrait.js", "cpIsNarratorToolsMessage") + ")", { ...util });
  class Element {
    nodeType = 1;
    dataset = { messageId: "old" };
  }
  const el = new Element();
  let reads = 0;
  for (const [flags, expected] of [
    [{ "narrator-tools": { type: "description" } }, true],
    [{ female_edition: { narratorType: "notification" } }, true],
    [{ female_edition: { isNarrator: true } }, true],
    [{ female_edition: { plainAlias: true } }, false],
    [{}, false],
  ]) {
    const message = {
      flags, author: game.user,
      getFlag(scope, key) {
        if (scope === "female_edition") return flags[scope]?.[key];
        reads++;
        throw Error("Inactive flag scope");
      },
    };
    el.__feMessage = message;
    assert.equal(feIsNarratorMessageElementInWindow({ Element }, el), expected);
    assert.equal(portrait(message, el), expected);
    assert.equal(feIsNarratorToolsMessage(message, el), expected);
    assert.equal(feComputeMessageRenderState(message).isNarrator, expected);
  }
  assert.equal(reads, 0);
});

test("/as plain text keeps the selected private mode while explicit slash commands still go to core", () => {
  assert.equal(onChatMessage({}, "/as Guide", {}), false);
  for (mode of ["gm", "blind", "self"]) {
    sent.length = 0;
    assert.equal(onChatMessage({}, "<p>private</p>", {}), false);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].data.speaker.alias, "Guide");
    assert.equal(sent[0].options?.messageMode, mode);
    assert.equal(onChatMessage({}, "/w gm hello", {}), undefined);
    assert.equal(sent.length, 1);
  }
});

function messageEditor(confirm = () => { throw new Error("unexpected overwrite prompt"); }) {
  const listeners = {};
  const textarea = {
    addEventListener(key, fn) { listeners[key] = fn; },
    focus() {}, setSelectionRange() {},
  };
  const buttons = { addEventListener() {} };
  let panel;
  const wrap = {
    classList: { add() {}, remove() {} },
    querySelector: key => key.endsWith("-text") ? textarea : buttons, querySelectorAll: () => [],
  };
  const saves = [], errors = [];
  const messages = new Map(["first", "second"].map(id => [id, { id, content: "<p>" + id + "</p>" }]));
  const write = (msg, text) => new Promise((resolve, reject) =>
    saves.push({ msg, text, resolve: data => resolve(Object.assign(msg, data)), cancel: () => resolve(undefined), reject }));
  const context = {
    document: {
      getElementById: () => panel, createElement: () => wrap,
      body: { appendChild(el) { panel = el; } },
    },
    game: { messages }, feCanEditMessage: () => true, feSetChatInputDisabled() {},
    foundry: { applications: { api: { DialogV2: { confirm } } } },
    feLocalize: key => key, ui: { notifications: { error: key => errors.push(key) } },
    console: { error() {} },
    feAutoGrowEditorTextarea() {}, fePositionInlineEditor() {}, feMakeEditorDraggable() {},
    feRenderTemplate: () => "", FE_EDIT_PANEL_TEMPLATE: "", feGetEditableRaw: msg => msg.raw ?? msg.id,
    feUpdateMessageFromRaw: write, feUpdateMessageFromHTML: write,
  };
  const source = ["feEnsureInlineEditorUI", "feSetEditMode", "feStartInlineEdit",
    "feCommitInlineEdit", "feCancelInlineEdit"].map(fn => functionSource("fe-chat-edit.js", fn)).join("\n");
  const api = vm.runInNewContext("let feEditSession = null; const fePausedEdits = new WeakMap();\n" + source +
    "\n({ start: feStartInlineEdit, save: feCommitInlineEdit, mode: feSetEditMode })", context);
  const start = id => api.start(messages.get(id));
  start("first");
  return { messages, saves, errors, textarea, start, save: api.save, switchTo: mode => api.mode(wrap, mode),
    key: options => listeners.keydown({ key: "Enter", ...options }) };
}

test("switching messages preserves both drafts and the active mode", () => {
  const editor = messageEditor();
  editor.textarea.value = "first draft";
  editor.switchTo("html");
  editor.textarea.value = "<p>draft</p>";
  editor.start("second");
  editor.textarea.value = "second draft";
  editor.start("first");
  assert.equal(editor.textarea.value, "<p>draft</p>");
  editor.switchTo("markdown");
  assert.equal(editor.textarea.value, "first draft");
  editor.start("second");
  assert.equal(editor.textarea.value, "second draft");
  assert.equal(editor.saves.length, 0);
});

test("a cancelled save retains the draft after switching messages", async () => {
  const editor = messageEditor();
  editor.textarea.value = "retry";
  const done = editor.save();
  editor.start("second");
  editor.saves[0].cancel();
  await done;
  assert.equal(editor.textarea.value, "second");
  editor.start("first");
  assert.equal(editor.textarea.value, "retry");
});

test("external HTML or source changes stop a stale chat write and preserve the draft", async () => {
  for (const field of ["content", "raw"]) {
    const editor = messageEditor();
    editor.textarea.value = "unsaved";
    editor.start("second");
    editor.messages.get("first")[field] = "external";
    editor.start("first");
    await editor.save();
    assert.equal(editor.saves.length, 0);
    assert.deepEqual(editor.errors, ["FE.ChatEdit.SourceChanged"]);
    assert.equal(editor.textarea.value, "unsaved");
  }
});

test("chat edit preserves both drafts and ignores IME, repeated Enter and duplicate saves", async () => {
  const editor = messageEditor();
  editor.textarea.value = "한글";
  editor.switchTo("html");
  editor.textarea.value = "<p>다른 글</p>";
  editor.switchTo("markdown");
  assert.equal(editor.textarea.value, "한글");
  editor.switchTo("html");
  assert.equal(editor.textarea.value, "<p>다른 글</p>");
  editor.switchTo("markdown");
  editor.key({ isComposing: true });
  editor.key({ keyCode: 229 });
  editor.key({ key: "Escape", isComposing: true });
  editor.key({ shiftKey: true });
  editor.key({ repeat: true, preventDefault() {} });
  assert.equal(editor.saves.length, 0);
  const done = editor.save();
  await editor.save();
  assert.equal(editor.saves.length, 1);
  assert.equal(editor.saves[0].text, "한글");
  editor.textarea.value = "추가 입력";
  editor.saves[0].resolve();
  await done;
  assert.equal(editor.textarea.value, "추가 입력");
});

test("cancelled and rejected chat updates leave the draft available for retry", async () => {
  const editor = messageEditor();
  editor.textarea.value = "재시도";
  for (const failure of ["cancel", "reject"]) {
    const done = editor.save();
    editor.saves.at(-1)[failure](new Error("simulated failure"));
    await done;
    assert.equal(editor.textarea.value, "재시도");
  }
  assert.equal(editor.errors.length, 2);
  const done = editor.save();
  editor.saves.at(-1).resolve();
  await done;
  assert.equal(editor.textarea.value, "");
});

test("Save on an unchanged mode returns to the draft in the other mode", async () => {
  for (const mode of ["html", "markdown"]) {
    const editor = messageEditor();
    editor.switchTo(mode);
    editor.textarea.value = "남겨둔 초안";
    editor.switchTo(mode === "html" ? "markdown" : "html");
    await editor.save();
    assert.equal(editor.textarea.value, "남겨둔 초안");
    assert.equal(editor.saves.length, 0);
  }
});

test("switching modes during save refreshes an untouched view from the updated message", async () => {
  for (const mode of ["markdown", "html"]) {
    const editor = messageEditor();
    editor.switchTo(mode);
    editor.textarea.value = mode === "markdown" ? "새 글" : "<p>새 글</p>";
    const saving = editor.save();
    editor.switchTo(mode === "markdown" ? "html" : "markdown");
    editor.saves[0].resolve({ raw: "새 글", content: "<p>새 글</p>" });
    await saving;
    const expected = mode === "markdown" ? "<p>새 글</p>" : "새 글";
    assert.equal(editor.textarea.value, expected);
    editor.textarea.value = expected.replace("새 글", "새 글!");
    const followUp = editor.save();
    assert.equal(editor.saves[1].text, editor.textarea.value);
    editor.saves[1].resolve();
    await followUp;
    assert.equal(editor.textarea.value, "");
    assert.deepEqual(editor.errors, []);
  }
});

test("a mode edited while saving survives the reply both on screen and in a paused session", async () => {
  for (const pause of [false, true]) {
    const editor = messageEditor();
    editor.textarea.value = "새 글";
    const saving = editor.save();
    editor.switchTo("html");
    editor.textarea.value = "<b>직접 편집</b>";
    if (pause) editor.start("second");
    editor.saves[0].resolve({ raw: "새 글", content: "<p>새 글</p>" });
    await saving;
    if (pause) {
      assert.equal(editor.textarea.value, "second");
      editor.start("first");
    }
    assert.equal(editor.textarea.value, "<b>직접 편집</b>");
    assert.equal(editor.saves.length, 1);
  }
});

test("an older draft requires confirmation before replacing the other mode's save", async () => {
  for (const response of ["cancel", "accept", "external", "switch"]) {
    let prompts = 0;
    const editor = messageEditor(() => {
      prompts++;
      if (response === "external") editor.messages.get("first").content = "<p>external</p>";
      if (response === "switch") editor.start("second");
      return response !== "cancel";
    });
    editor.textarea.value = "latest";
    const saving = editor.save();
    editor.switchTo("html");
    editor.textarea.value = "<p>first!</p>";
    editor.saves[0].resolve({ raw: "latest", content: "<p>latest</p>" });
    await saving;
    const done = editor.save();
    await Promise.resolve();
    assert.equal(prompts, 1);
    if (response === "accept") {
      assert.equal(editor.saves[1].text, "<p>first!</p>");
      editor.saves[1].resolve({ raw: "first!", content: "<p>first!</p>" });
    }
    await done;
    assert.equal(editor.saves.length, response === "accept" ? 2 : 1);
    assert.deepEqual(editor.errors, response === "external" ? ["FE.ChatEdit.SourceChanged"] : []);
    if (response === "switch") editor.start("first");
    assert.equal(editor.textarea.value, response === "accept" ? "" : "<p>first!</p>");
  }
});

test("saving one changed draft does not discard the other one", async () => {
  const editor = messageEditor();
  editor.switchTo("html");
  editor.textarea.value = "<p>남겨둔 초안</p>";
  editor.switchTo("markdown");
  editor.textarea.value = "저장할 글";
  const done = editor.save();
  editor.saves[0].resolve();
  await done;
  assert.equal(editor.textarea.value, "<p>남겨둔 초안</p>");
  assert.equal(editor.saves.length, 1);
});

test("a paragraph does not hide surrounding headings, list items or text when editing HTML", () => {
  const text = textContent => ({ nodeType: 3, textContent });
  const tag = (tagName, ...childNodes) => ({
    nodeType: 1, tagName, childNodes, textContent: childNodes.map(n => n.textContent).join(""),
  });
  const para = tag("P", text("본문"));
  const body = tag("BODY", tag("H2", text("제목")), para, tag("UL", tag("LI", text("목록"))),
    tag("DIV", text("마무리"), tag("BR"), text("끝")));
  class DOMParser {
    parseFromString() { return { body, querySelectorAll: sel => sel === "p" ? [para] : [] }; }
  }
  const project = vm.runInNewContext("(" + functionSource("fe-chat-edit.js", "feHtmlToPlainText") + ")", { DOMParser });
  assert.equal(project("<p>본문</p>"), "## 제목\n본문\n- 목록\n마무리\n끝");
});

test("saving an untouched projection preserves rich chat content", async () => {
  const editor = messageEditor();
  await editor.save();
  assert.deepEqual(editor.saves, []);
  assert.equal(editor.textarea.value, "");
});

test("editing HTML invalidates only stale markdown flags, including v14 deletion operators", async () => {
  const source = ["feUpdateMessageFromHTML", "feApplyRawEditPreUpdate"]
    .map(fn => functionSource("fe-chat-edit.js", fn)).join("\n");
  const { update, preUpdate } = vm.runInNewContext(source +
    "\n({ update: feUpdateMessageFromHTML, preUpdate: feApplyRawEditPreUpdate })", { MODULE_ID: "fe" });
  let sent;
  const msg = {
    flags: { fe: { raw: "old", plain: "old", markdown: true, portrait: "keep" } },
    update(data) { sent = data; },
  };
  await update(msg, "<p>새 내용</p>");
  assert.deepEqual({ ...sent }, {
    content: "<p>새 내용</p>", "flags.fe.-=raw": null, "flags.fe.-=plain": null, "flags.fe.-=markdown": null,
  });
  const changed = { content: sent.content, flags: { fe: { raw: { "__$OPERATOR$__": "ForcedDeletion" } } } };
  preUpdate(msg, changed);
  assert.equal(changed.content, sent.content);
});

test("a late chat update does not close a different message editor", async () => {
  const editor = messageEditor();
  editor.textarea.value = "first change";
  const first = editor.save();
  editor.start("second");
  editor.saves[0].resolve();
  await first;
  assert.equal(editor.textarea.value, "second");
  editor.textarea.value = "second change";
  const second = editor.save();
  assert.equal(editor.saves[1].msg.id, "second");
  editor.saves[1].resolve();
  await second;
  assert.equal(editor.textarea.value, "");
});

function imageSender(value = "caption", chat) {
  const input = { value };
  const pending = [{ id: "first" }];
  let uploads = 0;
  const context = {
    ...util, game, CONST, ChatMessage, ui: { ...ui, chat }, feLocalize: key => key, console: { error() {} },
    CI_STATE: { busy: false }, ciEnabled: () => true, ciGetPendingItems: () => pending,
    ciGetTextarea: () => input, ciGetMessageStyleOOC: () => 1,
    ciRemovePendingById(id) { pending.splice(pending.findIndex(item => item.id === id), 1); },
    ciBuildMessageHtml: (_, note) => note,
    async ciResolvePendingSource() {
      uploads++;
      mode = "public"; // the upload outlives the selection that triggered it
      return "image.webp";
    },
  };
  const send = vm.runInNewContext("(" + functionSource("fe-chat-images.js", "ciSendPending") + ")", context);
  return { send, input, pending, uploads: () => uploads };
}

test("sending an image preserves a new draft and attachments added while uploading", async () => {
  sent.length = 0;
  mode = "public";
  const { send, pending, input, uploads } = imageSender("원래 글");
  const done = send({});
  input.value = "다음 글";
  pending.push({ id: "next" });
  assert.equal(await send({}), false);
  assert.equal(await done, true);
  assert.equal(uploads(), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data.content, "원래 글");
  assert.equal(input.value, "다음 글");
  assert.deepEqual(pending, [{ id: "next" }]);
});

test("removing an image before upload finishes cancels the send and keeps the draft", async () => {
  sent.length = 0;
  mode = "public";
  const { send, pending, input } = imageSender();
  const done = send({});
  pending.pop();
  assert.equal(await done, false);
  assert.equal(sent.length, 0);
  assert.equal(input.value, "caption");
});

test("image uploads snapshot the private message mode before awaiting the file", async () => {
  for (const selected of ["gm", "blind", "self"]) {
    sent.length = 0;
    mode = selected;
    const { send } = imageSender();
    assert.equal(await send({}), true);
    assert.equal(sent[0].options?.messageMode, selected);
  }
});

test("an image whisper uses core recipients and never submits the command as a public caption", async () => {
  mode = "public";
  sent.length = 0;
  const chat = {
    constructor: {
      parse(text) {
        assert.match(text, /^\/w \[Guide, GM\] plan/);
        return ["whisper", [], function(command, match, data) {
          assert.equal(this, chat);
          data.whisper = ["guide", "gm"];
          data.content = "plan";
        }];
      },
    },
  };
  const { send } = imageSender("/w [Guide, GM] plan", chat);
  assert.equal(await send({}), true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].data.whisper, ["guide", "gm"]);
  assert.equal(sent[0].data.content, "plan");
  assert.equal(sent[0].options.messageMode, undefined);
});

test("unresolved or forbidden image whispers keep the draft without uploading or sending", async () => {
  sent.length = 0;
  mode = "public";
  for (const handler of [undefined, () => {}, () => { throw Error("No recipients"); }]) {
    const chat = { constructor: { parse: () => ["reply", [], handler] } };
    const { send, input, uploads } = imageSender("/reply hello", chat);
    assert.equal(await send({}), false);
    assert.equal(uploads(), 0);
    assert.equal(input.value, "/reply hello");
    assert.equal(sent.length, 0);
  }
});

test("an unreadable v14 mode cannot fall through to a public send, v13 needs no messageMode", async t => {
  sent.length = 0;
  t.mock.method(console, "error", () => {});
  onChatMessage({}, "/as Guide", {});
  mode = Error("unregistered");
  assert.equal(onChatMessage({}, "private", {}), false);
  const { send, input } = imageSender();
  assert.equal(await send({}), false);
  assert.equal(input.value, "caption");
  assert.equal(sent.length, 0);
  game.release.generation = 13;
  try {
    assert.equal(onChatMessage({}, "ordinary", {}), false);
    assert.equal(await send({}), true);
    assert.equal(sent.length, 2);
    assert.ok(sent.every(entry => !entry.options?.messageMode));
  } finally {
    game.release.generation = 14;
  }
});
