import assert from "node:assert/strict";
import test from "node:test";
import { feSnapshotAndRestoreStickyScroll } from "../scripts/fe-util.js";

function makeLog() {
  const frames = [];
  let onScroll;
  let height = 400;
  let top = 300;
  const stats = { heightReads: 0, pins: 0 };
  const scroll = {
    clientHeight: 100,
    offsetParent: {},
    get scrollHeight() { stats.heightReads++; return height; },
    get scrollTop() { return top; },
    set scrollTop(value) { top = Math.min(value, height - this.clientHeight); },
    addEventListener(_type, handler) { onScroll = handler; },
    ownerDocument: { defaultView: { requestAnimationFrame: fn => frames.push(fn) } },
  };
  const app = { isAtBottom: true, scrollBottom() { stats.pins++; } };
  const log = { nodeType: 1, firstElementChild: {}, closest: () => scroll };
  return {
    app, scroll, stats, frames,
    snapshot: (deferPin = true) => feSnapshotAndRestoreStickyScroll({ log, app, deferPin }),
    grow() { height += 60; },
    scrollUp() { app.isAtBottom = false; scroll.scrollTop -= 80; onScroll(); },
    paint() { for (const fn of frames.splice(0)) fn(); },
  };
}

test("adjacent live restores share one measurement and skip an already anchored log", async () => {
  const view = makeLog();
  for (let pass = 0; pass < 3; pass++) view.snapshot()();
  assert.equal(view.stats.heightReads, 0);
  assert.equal(view.frames.length, 1);
  await Promise.resolve();
  assert.deepEqual(view.stats, { heightReads: 1, pins: 0 });
  view.paint();
  assert.deepEqual(view.stats, { heightReads: 2, pins: 0 });
});

test("a growing log follows before paint, independently of a reader in another window", async () => {
  const live = makeLog(), reader = makeLog();
  const liveRestore = live.snapshot(), readerRestore = reader.snapshot();
  live.grow();
  liveRestore();
  readerRestore();
  reader.scrollUp();
  await Promise.resolve();
  assert.equal(live.scroll.scrollTop, 360);
  reader.paint();
  live.paint();
  assert.equal(live.scroll.scrollTop, 360);
  assert.equal(live.stats.pins, 1);
  assert.equal(reader.scroll.scrollTop, 220);
  assert.equal(reader.stats.pins, 0);
});

test("a forward-pruned history window cancels an already queued pin", async () => {
  const view = makeLog();
  view.snapshot()();
  view.grow();
  view.app.isBrowsingHistory = true;
  await Promise.resolve();
  view.paint();
  assert.equal(view.stats.pins, 0);
  assert.equal(view.stats.heightReads, 0);
});

test("finishing an async restore after the reader scrolls up keeps their position", async () => {
  const view = makeLog();
  const restore = view.snapshot(false);
  view.scrollUp();
  await Promise.resolve();
  restore();
  assert.equal(view.scroll.scrollTop, 220);
  assert.equal(view.stats.pins, 0);
  assert.equal(view.frames.length, 0);
});

test("an invisible log with no follow intent does not start following", () => {
  const view = makeLog();
  view.app.isAtBottom = false;
  view.scroll.offsetParent = null;
  view.snapshot()();
  assert.equal(view.frames.length, 0);
  assert.equal(view.stats.heightReads, 0);
});

test("visible pixel-gap fallback still follows, and default restores are synchronous", () => {
  const view = makeLog();
  view.app.isAtBottom = false;
  const restore = view.snapshot(false);
  view.grow();
  restore();
  assert.equal(view.scroll.scrollTop, 360);
  assert.equal(view.stats.pins, 1);
  view.paint();
  assert.equal(view.stats.pins, 1);
});
