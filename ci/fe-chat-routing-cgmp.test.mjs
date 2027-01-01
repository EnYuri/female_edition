import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { feComputeMessageRenderState } from "../scripts/fe-render-state.js";
import { feIsSystemCombatNoticeContent } from "../scripts/fe-util.js";

const narratorSource = readFileSync(new URL("../scripts/fe-narrator.js", import.meta.url), "utf8");
const chatSource = readFileSync(new URL("../scripts/fe-chat-enhance.js", import.meta.url), "utf8");
const utilSource = readFileSync(new URL("../scripts/fe-util.js", import.meta.url), "utf8");
const extract = (source, name) => {
  const fn = source.match(new RegExp(`^function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?^\\}`, "m"))?.[0];
  assert.ok(fn, `${name} exists`);
  return fn;
};

function cgmpHarness({ enabled = true, narratorTools = false, bareHooks = false, guardMode = "auto", resolve } = {}) {
  const handled = [];
  const ChatResolver = {
    _parseChatMessage: () => {},
    _resolvePCToken: resolve ?? (() => handled.push("cgmp-precreate")),
    CHAT_MESSAGE_SUB_TYPES: { DESC: 1 },
  };
  const entries = { chatMessage: [], preCreateChatMessage: [] };
  let nextId = 0;
  const Hooks = {
    events: entries,
    on(name, fn) {
      entries[name].push(bareHooks ? fn : { id: ++nextId, fn });
      return nextId;
    },
    off(name, id) {
      const i = entries[name].findIndex(entry => entry.id === id);
      if (i >= 0) entries[name].splice(i, 1);
    },
    call(name, ...args) {
      for (const entry of [...entries[name]]) {
        if ((bareHooks ? entry : entry.fn)(...args) === false) return false;
      }
      return true;
    },
  };
  function onChatMessage(_log, message) {
    ChatResolver._parseChatMessage(message);
    if (ChatResolver.CHAT_MESSAGE_SUB_TYPES.DESC && /^\/(?:desc|as|ooc)\b/i.test(message)) {
      handled.push("cgmp");
      return false;
    }
    return true;
  }
  function onPreCreateChatMessage(message) {
    ChatResolver._resolvePCToken(message);
  }
  Hooks.on("chatMessage", onChatMessage);
  Hooks.on("preCreateChatMessage", onPreCreateChatMessage);

  const context = vm.createContext({
    Hooks, console: { warn: text => assert.fail(text) },
    _fnEnabled: enabled,
    _fnCgmpOrdered: false,
    _fnCgmpSpeakersProtected: false,
    feCgMode: () => guardMode,
    CONST: { CHAT_MESSAGE_STYLES: { OTHER: 0, OOC: 1, IC: 2, EMOTE: 3 } },
    ChatMessage: { getSpeakerActor: speaker => ({ id: speaker.actor, type: "npc" }) },
    cat: { lib: { Events: { CatEvent: { isRunning: actor => actor.id === "automated" } } } },
    _fnPermAs: 4, _fnPermDescribe: 4, _fnPermNarrate: 4,
    _fn: { character: "" },
    _FN_MODULE: "female_edition",
    _fnCreateMessage: (kind, body) => handled.push([kind, body]),
    game: {
      user: { role: 4 },
      modules: new Map([
        ["CautiousGamemastersPack", { active: true }],
        ["cat", { active: true }],
        ["narrator-tools", { active: narratorTools }],
      ]),
    },
    CONFIG: { ui: { chat: { CHAT_COMMANDS: narratorTools ? { "narrator-description": {} } : {} } } },
    document: { getElementById: () => null },
  });
  vm.runInContext([
    extract(utilSource, "feIsCatNpcAutomation"),
    extract(narratorSource, "_fnOnChatMessage"),
    extract(narratorSource, "_fnProtectCgmpSpeakers"),
    extract(narratorSource, "_fnOrderChatCommandsWithCgmp"),
    'Hooks.on("chatMessage", _fnOnChatMessage);',
    "_fnProtectCgmpSpeakers();",
    "_fnOrderChatCommandsWithCgmp();",
  ].join("\n"), context);
  return {
    Hooks, handled, cat: context.cat, ChatMessage: context.ChatMessage,
    enable() {
      context._fnEnabled = true;
      vm.runInContext("_fnOrderChatCommandsWithCgmp()", context);
    },
  };
}

test("our /desc and /as win before CGMP, while CGMP /ooc remains available", () => {
  const h = cgmpHarness();
  assert.equal(h.Hooks.call("chatMessage", {}, "/desc test", {}), false);
  assert.deepEqual(h.handled, [["description", "test"]]);
  assert.equal(h.Hooks.call("chatMessage", {}, "<p>/desc formatted</p>", {}), false);
  assert.deepEqual(h.handled, [["description", "test"], ["description", "formatted"]]);
  assert.equal(h.Hooks.call("chatMessage", {}, "/as Example", {}), false);
  assert.deepEqual(h.handled, [["description", "test"], ["description", "formatted"]]);
  assert.equal(h.Hooks.call("chatMessage", {}, "/ooc test", {}), false);
  assert.deepEqual(h.handled, [["description", "test"], ["description", "formatted"], "cgmp"]);
  h.Hooks.call("preCreateChatMessage", { flags: { female_edition: { isNarrator: true } } });
  h.Hooks.call("preCreateChatMessage", { flags: { female_edition: { plainAlias: true } } });
  h.Hooks.call("preCreateChatMessage", { flags: { female_edition: { stageSpeakAsSelf: true } } });
  h.Hooks.call("preCreateChatMessage", { flags: {} });
  assert.equal(h.handled.filter(value => value === "cgmp-precreate").length, 1);
});

test("auto keeps the CAT card speaker without discarding CGMP hidden-token privacy", () => {
  for (const guardMode of ["auto", "yield", "warn", "off"]) {
    const h = cgmpHarness({ guardMode, resolve(message) {
      message.speaker.actor = "assigned";
      message.style = 2;
      message.whisper = ["gm"];
      message.blind = true;
    } });
    for (const [actor, style] of [["automated", 0], ["ordinary", 0], ["automated", 1], ["automated", 2], ["automated", 3]]) {
      const message = { speaker: { actor }, style, updateSource(change) { Object.assign(this, change); } };
      h.Hooks.call("preCreateChatMessage", message);
      const protect = guardMode === "auto" && actor === "automated" && style === 0;
      assert.equal(message.speaker.actor, protect ? actor : "assigned");
      assert.equal(message.style, protect ? style : 2);
      assert.deepEqual(message.whisper, ["gm"]);
      assert.equal(message.blind, true);
    }
  }
});

test("CGMP can still protect hidden-token whispers if the CAT API fails", () => {
  const h = cgmpHarness({ resolve(message) { message.whisper = ["gm"]; } });
  h.cat.lib.Events.CatEvent.isRunning = () => { throw Error("CAT unavailable"); };
  const message = { speaker: { actor: "automated" }, style: 0 };
  h.Hooks.call("preCreateChatMessage", message);
  assert.deepEqual(message.whisper, ["gm"]);
});

test("an unavailable speaker actor does not bypass CGMP or cause a second pre-create call", () => {
  let calls = 0;
  const h = cgmpHarness({ resolve(message) { calls++; message.whisper = ["gm"]; } });
  for (const lookup of [undefined, () => { throw Error("Token unavailable"); }]) {
    h.ChatMessage.getSpeakerActor = lookup;
    const message = { speaker: { actor: "automated" }, style: 0 };
    h.Hooks.call("preCreateChatMessage", message);
    assert.deepEqual(message.whisper, ["gm"]);
  }
  assert.equal(calls, 2);
});

test("when our narrator yields to narrator-tools, CGMP does not eat its /desc", () => {
  const h = cgmpHarness({ enabled: false, narratorTools: true });
  assert.equal(h.Hooks.call("chatMessage", {}, "<p>/desc test</p>", {}), true);
  assert.deepEqual(h.handled, []);
});

test("without either narrator, CGMP keeps /desc", () => {
  const h = cgmpHarness({ enabled: false });
  assert.equal(h.Hooks.call("chatMessage", {}, "/desc test", {}), false);
  assert.deepEqual(h.handled, ["cgmp"]);
  h.Hooks.call("preCreateChatMessage", { flags: { female_edition: { stageId: "actor" } } });
  assert.deepEqual(h.handled, ["cgmp"]);
});

test("guard warn, yield and off do not override CGMP hooks", () => {
  for (const guardMode of ["warn", "yield", "off"]) {
    const h = cgmpHarness({ guardMode });
    assert.equal(h.Hooks.call("chatMessage", {}, "/desc test", {}), false);
    assert.deepEqual(h.handled, ["cgmp"]);
    h.Hooks.call("preCreateChatMessage", { flags: { female_edition: { isNarrator: true } } });
    assert.deepEqual(h.handled, ["cgmp", "cgmp-precreate"]);
  }
});

test("enabling narrator after setup yields CGMP /desc without wrapping it twice", () => {
  const h = cgmpHarness({ enabled: false });
  h.enable();
  h.enable();
  assert.equal(h.Hooks.call("chatMessage", {}, "/desc later", {}), false);
  assert.equal(h.Hooks.call("chatMessage", {}, "/ooc later", {}), false);
  h.Hooks.call("preCreateChatMessage", { flags: {} });
  assert.deepEqual(h.handled, [["description", "later"], "cgmp", "cgmp-precreate"]);
  assert.match(narratorSource, /feRegisterSetting\("narratorEnabled"[\s\S]*?else _fnOrderChatCommandsWithCgmp\(\)/);
});

test("v13 bare-function hook entries keep the same command ownership", () => {
  const h = cgmpHarness({ bareHooks: true });
  assert.equal(h.Hooks.call("chatMessage", {}, "/desc test", {}), false);
  assert.deepEqual(h.handled, [["description", "test"]]);
  h.Hooks.call("preCreateChatMessage", { flags: { female_edition: { isNarrator: true } } });
  assert.deepEqual(h.handled, [["description", "test"]]);
});

test("CGMP finalizes the speaker before portrait and merge capture, without rewriting macro input", () => {
  const portraitSource = readFileSync(new URL("../scripts/fe-chat-portrait.js", import.meta.url), "utf8");
  const setups = [], tasks = [], handlers = [];
  const actor = { id: "other", img: "other.webp" };
  const gm = { id: "gm", isGM: true, avatar: "gm.webp" };
  const game = { user: gm, modules: new Map([["CautiousGamemastersPack", { active: true }]]) };
  const context = vm.createContext({
    game, MODULE_ID: "female_edition", FE_FLAG_PORTRAIT_SRC: "portraitSrc",
    Hooks: {
      once: (name, fn) => setups.push(fn),
      on: (name, fn) => { assert.equal(name, "preCreateChatMessage"); handlers.push(fn); },
    },
    queueMicrotask: fn => tasks.push(fn),
    feApplyGmSpeakAsSelf: () => {},
    feGetPendingMessageSource: msg => msg,
    feCaptureMessageRenderFlagsOnPreCreate(msg, pending, uid) {
      msg.merge = feComputeMessageRenderState(msg, pending, uid).merge;
    },
    cpEnabled: () => true, cpGet: () => false, CP: { USE_TOKEN: "useToken" },
    feGetSpeakerActorFromMessage: msg => msg.speaker.actor === actor.id ? actor : null,
  });
  const lastSetup = source => source.slice(source.lastIndexOf('Hooks.once("setup"')).split("\n});")[0] + "\n});";
  vm.runInContext([
    ...["cpGetStoredPortraitSrc", "cpSetStoredPortraitSrcOnPreCreate", "cpGetPortraitSrc", "cpCaptureMessagePortrait"]
      .map(name => extract(portraitSource, name)),
    lastSetup(chatSource), lastSetup(portraitSource),
  ].join("\n"), context);
  assert.doesNotMatch(chatSource, /feRouteGmCharacterChat/);
  setups.forEach(fn => fn());
  let finalSpeaker;
  handlers.push(msg => { if (finalSpeaker) msg.speaker = finalSpeaker; });
  tasks.forEach(fn => fn());
  for (finalSpeaker of [null, { actor: null, alias: "GM" }, { actor: actor.id, alias: "Assigned" }]) {
    const data = { speaker: { actor: actor.id, alias: "Explicit" } };
    const message = {
      ...data, author: gm, flags: {}, updateSource(change) { Object.assign(this, change); },
      getFlag() { throw new Error("Optional narrator-tools scope not registered"); },
    };
    handlers.forEach(fn => fn(message, data, {}, gm.id));
    const expected = finalSpeaker ?? data.speaker;
    assert.equal(message.merge.speakerKey, "||" + (expected.actor ?? "") + "|" + expected.alias);
    assert.equal(message.flags.female_edition.portraitSrc, expected.actor ? actor.img : gm.avatar);
    assert.equal(data.speaker.alias, "Explicit");
  }
});

test("GM speak-as-self detects the selected token actor and excludes staged and system cards", () => {
  const context = vm.createContext({
    S: { GM_SPEAK_AS_SELF: "ceGmSpeakAsSelf" },
    MODULE_ID: "female_edition",
    FE_DX3RD_FVTT_SYSTEM_ID: "dx3rd-fvtt",
    feIsDx3rdFvttSystemId: (id) => id === "dx3rd-fvtt",
    feIsSystemCombatNoticeContent,
    feSetting: () => true,
    feCgShouldYieldGmSpeaker: () => false,
    CONST: { CHAT_MESSAGE_STYLES: { OTHER: 0, OOC: 1, IC: 2, EMOTE: 3 } },
    document: { querySelector: () => ({ value: "__none__" }) },
    game: {
      system: { id: "dnd5e" },
      user: { id: "gm", isGM: true, name: "GM", avatar: "gm.webp" },
      actors: new Map([["pc", { hasPlayerOwner: false }]]),
      scenes: new Map([["scene", { tokens: new Map([["token", { actor: { hasPlayerOwner: true } }]]) }]]),
    },
  });
  const apply = vm.runInContext([
    extract(utilSource, "feIsCatNpcAutomation"),
    extract(chatSource, "feApplyGmSpeakAsSelf"),
    "feApplyGmSpeakAsSelf",
  ].join("\n"), context);
  const create = () => ({
    speaker: { scene: "scene", actor: "pc", token: "token", alias: "PC" },
    rolls: [],
    updateSource(change) { Object.assign(this, change); },
  });
  const msg = create();
  apply(msg, { speaker: msg.speaker, flags: {} }, "gm");
  assert.equal(msg.speaker.alias, "GM");
  assert.equal(msg.speaker.actor, null);
  assert.equal(msg.flags.female_edition.portraitSrc, "gm.webp");

  context.feCgShouldYieldGmSpeaker = () => true;
  const assigned = create();
  apply(assigned, {}, "gm");
  assert.equal(assigned.speaker.actor, "pc");
  context.feCgShouldYieldGmSpeaker = () => false;

  const actor = context.game.scenes.get("scene").tokens.get("token").actor;
  actor.type = "npc";
  context.game.modules = new Map([["cat", { active: true }]]);
  let running = true;
  context.cat = { lib: { Events: { CatEvent: { isRunning: a => running && a === actor } } } };
  const card = create();
  card.style = 0;
  apply(card, {}, "gm");
  assert.equal(card.speaker.actor, "pc", "CAT needs the speaker to determine NPC whisper recipients");
  // Core may set IC on the pending document in _preCreate after parsing the input.
  for (const style of [1, 2, 3]) {
    const chat = { ...create(), style };
    apply(chat, { style: 0 }, "gm");
    assert.equal(chat.speaker.alias, "GM", "a running CAT callback does not own typed chat");
    assert.equal(chat.speaker.actor, null);
  }
  const ic = create();
  apply(ic, { style: 2 }, "gm");
  assert.equal(ic.speaker.actor, null);
  running = false;
  apply(card, {}, "gm");
  assert.equal(card.speaker.actor, null, "ordinary GM speech still resets");
  delete actor.type;

  for (const flags of [
    { "midi-qol": { enabled: true } },
    { female_edition: { stageId: "stage-actor" } },
    { female_edition: { isNarrator: true } },
    { female_edition: { plainAlias: true } },
  ]) {
    const excluded = create();
    apply(excluded, { speaker: excluded.speaker, flags }, "gm");
    assert.equal(excluded.speaker.alias, "PC");
  }
  const roll = create();
  apply(roll, { speaker: roll.speaker, rolls: [{}], flags: {} }, "gm");
  assert.equal(roll.speaker.alias, "PC");

  // dx3rd-fvtt: a roll-less system message (pseudo-roll judgment) keeps its actor
  // speaker — the system fills its buttons' actor id from it. The skip is gated on
  // the system, so the same flag block elsewhere changes nothing.
  const fvttFlags = { "dx3rd-fvtt": { sheetPseudoRollTotal: 12 } };
  const otherSystem = create();
  apply(otherSystem, { speaker: otherSystem.speaker, flags: fvttFlags }, "gm");
  assert.equal(otherSystem.speaker.alias, "GM");
  context.game.system = { id: "dx3rd-fvtt" };
  const pseudo = create();
  apply(pseudo, { speaker: pseudo.speaker, flags: fvttFlags }, "gm");
  assert.equal(pseudo.speaker.alias, "PC");
  assert.equal(pseudo.speaker.actor, "pc");
  const typed = create();
  apply(typed, { speaker: typed.speaker, flags: {} }, "gm");
  assert.equal(typed.speaker.alias, "GM");
  context.game.system = { id: "dnd5e" };

  // A DX3rd-style "main process" notice names the acting actor on purpose (and
  // gets that actor's portrait); the GM's client posts it with no rolls.
  const notice = create();
  apply(notice, { speaker: notice.speaker, content: '<h3 class="dx3rd-combat-msg">Main Process</h3>', flags: {} }, "gm");
  assert.equal(notice.speaker.alias, "PC");
  assert.equal(notice.speaker.actor, "pc");

  const overwritten = create();
  apply(overwritten, { speaker: overwritten.speaker, flags: {} }, "gm");
  overwritten.speaker = { actor: "pc", alias: "PC" };
  context.game.actors.set("pc", { hasPlayerOwner: true });
  apply(overwritten, { flags: {} }, "gm");
  assert.equal(overwritten.speaker.alias, "GM");
  assert.match(chatSource, /Hooks\.once\("setup",[\s\S]*?queueMicrotask\([\s\S]*?feApplyGmSpeakAsSelf\(message, data, userId\)/);
});
