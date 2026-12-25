import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FE_DEFAULTS } from "../scripts/fe-settings-data.js";
import {
  feApplyUserColorBgToAllLogs, feApplyUserColorBgToLog, feHasChatColorWork,
} from "../scripts/fe-render-state.js";

function messageElement(id) {
  const classes = new Set();
  const vars = new Map();
  return {
    nodeType: 1, dataset: { messageId: id }, classes, vars,
    classList: {
      add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
      contains: name => classes.has(name),
    },
    style: {
      setProperty: (name, value) => vars.set(name, value),
      removeProperty: name => vars.delete(name),
    },
  };
}

test("GM tint updates existing messages independently of player tint, base and merge", t => {
  const gm = { id: "gm", isGM: true, color: "#124abc", active: true };
  const player = { id: "pc", isGM: false, color: "#ff0000" };
  const settings = { ...FE_DEFAULTS, ceMergeEnabled: false };
  const messages = new Map([
    ["system", { author: gm }], ["player", { author: player }],
    ["narrator", { author: gm, flags: { female_edition: { isNarrator: true } } }],
    ["round", { author: gm, content: '<div class="round-marker"></div>' }],
  ]);
  const previous = globalThis.game;
  t.after(() => { globalThis.game = previous; });
  globalThis.game = { user: gm, users: [gm, player], messages, settings: { get: (_, key) => settings[key] } };

  const nodes = [...messages.keys()].map(messageElement);
  const [system, pc, narrator, round] = nodes;
  const log = { querySelectorAll: () => nodes };
  const doc = { querySelectorAll: () => [log] };
  const rgb = "--fe-user-color-rgb", alpha = "--fe-user-color-alpha";
  feApplyUserColorBgToAllLogs(doc);
  assert.equal(pc.vars.get(rgb), "255 0 0");
  assert.equal(system.vars.has(rgb), false);

  Object.assign(settings, { ceUseUserColorBg: false, ceUserColorBgBase: "none", ceSystemMsgColor: true });
  assert.equal(feHasChatColorWork(), true);
  feApplyUserColorBgToAllLogs(doc);
  assert.equal(system.vars.get(rgb), "18 74 188");
  assert.ok(system.classes.has("fe-system-gm-tint"));
  assert.ok(narrator.classes.has("fe-narrator-chat"));
  assert.ok(round.classes.has("fe-round-marker-chat"));
  for (const el of [pc, narrator, round]) {
    assert.equal(el.classes.has("fe-has-user-color"), false);
    assert.equal(el.vars.has(rgb), false);
  }

  settings.ceSystemMsgAlpha = 0.6;
  feApplyUserColorBgToAllLogs(doc);
  assert.equal(system.vars.get(alpha), "0.6");
  settings.ceSystemMsgAlpha = 0.3;
  feApplyUserColorBgToLog(log, doc);
  assert.equal(system.vars.get(alpha), "0.3");

  settings.ceSystemMsgColor = false;
  feApplyUserColorBgToAllLogs(doc);
  assert.equal(feHasChatColorWork(), false);
  assert.ok(system.classes.has("fe-system-msg"));
  assert.equal(system.classes.has("fe-system-gm-tint"), false);
  assert.equal(system.vars.has(rgb) || system.vars.has(alpha), false);
});

test("retro restores the GM overlay above its shadow reset without replacing the base", () => {
  const css = readFileSync(new URL("../styles/fe-retro-theme.css", import.meta.url), "utf8");
  const rule = css.match(/body\.fe-retro-theme\.fe-system-msg-color[^{]+\.fe-system-gm-tint\s*\{([^}]+)\}/);
  assert.ok(rule);
  assert.match(rule[1], /box-shadow:\s*inset .*var\(--fe-user-color-rgb\).*var\(--fe-user-color-alpha,.*!important/);
  assert.doesNotMatch(rule[1], /background/);
});

test("force-normal preserves the configured system background and text in logs and notifications", () => {
  const css = readFileSync(new URL("../styles/fe-crlngn-compat.css", import.meta.url), "utf8");
  const selectors = css.split("\n").filter(line => line.startsWith("body.fe-force-normal-msg-color"));
  assert.equal(selectors.length, 4);
  for (const selector of selectors) {
    assert.ok(selector.includes(":not(.fe-has-user-color, :where(.fe-system-msg-bg) .fe-system-msg)"));
  }
});
