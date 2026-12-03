import test from "node:test";
import assert from "node:assert/strict";
import { fePinArchivePictureSources } from "../scripts/fe-archive-output.js";

globalThis.Hooks = { on() {}, once() {} };
const { feCollectVisibleChatMessages, feApplyMessageRange } = await import("../scripts/fe-archive-collect.js");
const { feRenderMessagesIntoLog } = await import("../scripts/fe-archive-message.js");

test("overlapping pages retain old and new messages and apply privacy before numbering", async () => {
  const user = { id: "player", isGM: false };
  const local = new Map();
  Object.defineProperty(local, "contents", { get: () => [...local.values()] });
  const add = (id, data = {}) => local.set(id, { id, timestamp: Number(id), documentName: "ChatMessage", ...data });
  add("2"); add("3");
  const materialized = [];
  local.documentClass = {
    database: { get: async () => {
      local.delete("2");
      add("4");
      return [
        { _id: "1", timestamp: 1 }, { _id: "2", timestamp: 2 }, { _id: "3", timestamp: 3 },
        { _id: "private", author: "alice", whisper: ["bob"] },
      ];
    } },
    fromSource: row => { materialized.push(row._id); return row; },
  };
  globalThis.game = { user, messages: local, settings: { get: () => false } };
  const messages = await feCollectVisibleChatMessages(user, { liveMessageMap: new Map() });
  assert.deepEqual(messages.map(m => m.id), ["1", "3", "4"]);
  assert.deepEqual(materialized, []);
  assert.equal(feApplyMessageRange(messages, { mode: "range", from: 1, to: 1 })[0].msg._id, "1");
  assert.deepEqual(materialized, ["1"]);
  const selected = feApplyMessageRange(messages, { mode: "range", from: 2, to: 3 });
  local.delete("3");
  add("4", { isContentVisible: false });
  assert.equal(selected[0].msg, null);
  // A stale sidebar clone remains available, just as it can after the range dialog.
  // Both rows must be skipped before attempting to import or rebuild a node.
  const doc = { createDocumentFragment: () => ({}), importNode: () => assert.fail("stale clone") };
  assert.equal(await feRenderMessagesIntoLog({ messages: selected, targetDoc: doc, logEl: {}, yieldWindow: {},
    liveMessageMap: new Map([["3", {}], ["4", {}]]) }), 0);
});

test("exclude whispers controls the GM archive before range selection", async t => {
  const original = globalThis.game;
  t.after(() => { globalThis.game = original; });
  const user = { id: "gm", isGM: true };
  const contents = [
    { id: "1", documentName: "ChatMessage" },
    { id: "2", documentName: "ChatMessage", author: "a", whisper: ["b"] },
    { id: "3", documentName: "ChatMessage", author: "a", whisper: ["gm"] },
  ];
  const messages = new Map(contents.map(m => [m.id, m]));
  messages.contents = contents;
  messages.documentClass = { database: { get: async () => contents } };
  let exclude = false;
  globalThis.game = { user, messages, settings: { get: (_, key) => key === "ceExportExcludeWhispers" && exclude } };
  const collectIds = async () => (await feCollectVisibleChatMessages(user, { liveMessageMap: new Map() })).map(m => m.id);
  assert.deepEqual(await collectIds(), ["1", "2", "3"]);
  exclude = true;
  assert.deepEqual(await collectIds(), ["1"]);
});

test("responsive artwork uses the selected source and restores every candidate after export", () => {
  const element = attrs => ({
    getAttribute: key => attrs[key] ?? null, setAttribute: (key, value) => { attrs[key] = value; },
    removeAttribute: key => { delete attrs[key]; },
  });
  const source = element({ srcset: "mobile.webp 1x, large.webp 2x" });
  const img = element({ src: "fallback.png", srcset: "other.png 2x" });
  img.currentSrc = "https://example.invalid/large.webp";
  img.parentElement = { querySelectorAll: () => [source] };
  const restore = fePinArchivePictureSources({ querySelectorAll: () => [img] });
  assert.equal(img.getAttribute("src"), img.currentSrc);
  assert.equal(img.getAttribute("srcset"), null);
  assert.equal(source.getAttribute("srcset"), null);
  restore();
  assert.equal(img.getAttribute("src"), "fallback.png");
  assert.equal(img.getAttribute("srcset"), "other.png 2x");
  assert.equal(source.getAttribute("srcset"), "mobile.webp 1x, large.webp 2x");
});
