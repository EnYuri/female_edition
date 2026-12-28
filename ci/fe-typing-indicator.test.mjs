import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("typing expires per burst, re-enables immediately and preserves history browsing", () => {
  const src = readFileSync(new URL("../scripts/fe-typing-indicator.js", import.meta.url), "utf8");
  const timers = new Set();
  const settings = {};
  let onSocket, init, enabled = false, snapshots = 0;
  const text = { textContent: "" };
  const classes = new Set(["hidden"]);
  const form = { insertBefore(el) { this.firstElementChild = el; el.parentElement = this; } };
  const input = { closest: () => form, addEventListener() {} };
  const indicator = {
    classList: {
      contains: name => classes.has(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
    },
    querySelector: () => text,
  };
  const user = { id: "user", name: "User" };
  runInNewContext(src.slice(src.indexOf("const SOCKET_CHANNEL")), {
    document: { querySelectorAll: () => [input], getElementById: () => indicator },
    Hooks: { once(name, fn) { if (name === "init") init = fn; }, on() {} },
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    MODULE_ID: "female_edition", S: { TYPING_ENABLED: "enabled", TYPING_SHOW_TO_PLAYERS: "players" },
    feIsActiveModuleFeatureEnabled: () => false, feResolveSocketSender: () => user,
    feRegisterSetting(key, fn) { settings[key] = fn; },
    feSnapshotAndRestoreStickyScroll() { snapshots++; return () => { snapshots--; }; },
    game: {
      user: { id: "viewer" }, users: new Map([[user.id, user]]),
      socket: { on(channel, fn) { onSocket = fn; } },
      settings: { get: () => enabled }, i18n: { format: (key, data) => data.user },
    },
  });
  init();
  enabled = true;
  settings.enabled(true);
  const [refresh] = timers;
  timers.delete(refresh);
  refresh();
  assert.equal(input.__feTypingBound, true);
  const emit = event => onSocket({ type: "fe-typing-indicator", event }, user.id);
  emit("typing");
  const [old] = timers;
  emit("typing-end");
  emit("typing");
  assert.equal(timers.has(old), false);
  assert.equal(timers.size, 1);
  assert.equal(text.textContent, "User");
  settings.enabled(false);
  assert.equal(timers.size, 0);
  assert.equal(classes.has("hidden"), true);
  assert.equal(snapshots, 0);
});
