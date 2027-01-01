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

function imageSender(value = "caption", chat) {
  const input = { value };
  let uploads = 0;
  const context = {
    ...util, game, CONST, ChatMessage, ui: { ...ui, chat }, feLocalize: key => key, console: { error() {} },
    CI_STATE: { busy: false }, ciEnabled: () => true, ciGetPendingItems: () => [{}],
    ciGetTextarea: () => input, ciClearPending() {}, ciGetMessageStyleOOC: () => 1,
    ciBuildMessageHtml: (_, note) => note,
    async ciResolvePendingSource() {
      uploads++;
      mode = "public"; // the upload outlives the selection that triggered it
      return "image.webp";
    },
  };
  const send = vm.runInNewContext("(" + functionSource("fe-chat-images.js", "ciSendPending") + ")", context);
  return { send, input, uploads: () => uploads };
}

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
