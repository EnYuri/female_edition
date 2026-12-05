import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../scripts/fe-chat-enhance.js", import.meta.url), "utf8");
function body(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1);
  return source.slice(start, source.indexOf("\n}", start) + 2);
}

function renderQueue() {
  const nodes = Array.from({ length: 56 }, (_, i) => ({ id: String(i) }));
  const log = { querySelectorAll: () => nodes };
  const stamped = [], merged = [], frames = [];
  const queue = runInNewContext([
    body("feScheduleRenderedLogRefresh"), body("feFlushRenderedLogsForWindow"),
    body("feApplyRenderedStateToLog"), "feScheduleRenderedLogRefresh",
  ].join("\n"), {
    window: {}, fePendingRenderedLogs: new Set(), fePendingRenderedLogOptions: new WeakMap(),
    fePendingRenderedLogFrames: new Map(), feHasRenderedStateWork: () => true,
    feIsElementNode: Boolean, feWindowRequestFrame: (_, fn) => frames.push(fn),
    feSnapshotAndRestoreStickyScroll: () => () => {}, feDedupeChatMessagesInLog() {},
    feGetMessageIdFromElement: el => el.id, feGetMessageFromElementOrCollection: el => el,
    feApplyRenderedStateToMessageElement: msg => stamped.push(msg.id),
    feSetting: () => true, S: { MERGE_ENABLED: "merge" },
    feApplyChatMerge: (_, opts) => merged.push(opts.preNodes.length),
  });
  return { enqueue: messageId => queue(log, { messageId, delay: 0 }), nodes, stamped, merged, frames };
}

test("create safety pass finds late DOM insertions and coalesces IDs, preserving full merge order", () => {
  const q = renderQueue();
  q.enqueue("55");
  q.enqueue("56");
  q.enqueue("55");
  q.nodes.push({ id: "56" });
  assert.equal(q.frames.length, 1);
  q.frames.shift()();
  assert.deepEqual(q.stamped, ["55", "56"]);
  assert.deepEqual(q.merged, [57]);
});

test("a whole-log refresh wins over targeted requests in either order", () => {
  for (const ids of [[null, "2"], ["2", null]]) {
    const q = renderQueue();
    ids.forEach(q.enqueue);
    q.frames.shift()();
    assert.equal(q.stamped.length, 56);
    assert.deepEqual(q.merged, [56]);
  }
});

test("only a missing regular log entry schedules a retry", () => {
  for (const notification of [true, false]) {
    const id = "new";
    const ready = { querySelector: () => ({ id }) };
    const empty = { querySelector: () => null, closest: () => notification ? {} : null };
    const timers = [];
    runInNewContext(body("feFlushQueuedRenderedMessageRefreshes") + "\nfeFlushQueuedRenderedMessageRefreshes()", {
      feQueuedRenderedMessageIds: new Set([id]), feQueuedRenderedMessageTimer: null,
      feQueuedRenderedMessagePass: 0, feQueuedRenderedMessageNarratorMerge: false,
      feGetChatLogs: () => [empty, ready], feCssEscape: s => s, feSetting: () => false,
      S: { MERGE_ENABLED: "merge" }, feSnapshotAndRestoreStickyScroll: () => () => {},
      feIsElementNode: Boolean, feDedupeChatMessagesInLog() {}, feGetMessageIdFromElement: el => el.id,
      feGetMessageFromElementOrCollection: el => el, feApplyRenderedStateToMessageElement() {},
      setTimeout: fn => timers.push(fn),
    });
    assert.equal(timers.length, notification ? 0 : 1);
  }
});
