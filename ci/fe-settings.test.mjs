import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  S, CP, FE_FONT_SETTING_KEYS, FE_DEFAULTS, FE_MENU_DEFAULTS, FE_MENU_RANGES,
  FE_SETTING_DEFINITIONS, FE_RELOAD_REQUIRED_KEYS, feRegisterSetting,
} from "../scripts/fe-settings-data.js";
import * as constants from "../scripts/fe-constants.js";
import { feCreateDamageType, feDamageLabelConflict } from "../scripts/fe-damage-types.js";
import {
  CI_DEFAULT_MAX_UPLOAD_MB, CI_MIN_MAX_UPLOAD_MB, CI_MAX_MAX_UPLOAD_MB,
} from "../scripts/fe-chat-image-upload.js";

test("settings entry and its transitive imports exist and have no circular dependency", () => {
  const manifest = JSON.parse(readFileSync(new URL("../module.json", import.meta.url), "utf8"));
  assert.ok(manifest.esmodules.includes("scripts/fe-settings.js"));
  assert.ok(!manifest.esmodules.includes("scripts/fe-settings-menu.js"));
  for (const path of manifest.esmodules) readFileSync(new URL(`../${path}`, import.meta.url));
  const visited = new Set();
  function visit(url, stack = []) {
    assert.ok(!stack.includes(url.href), `circular import: ${[...stack, url.href].join(" → ")}`);
    if (visited.has(url.href)) return;
    const source = readFileSync(url, "utf8");
    for (const [, relative] of source.matchAll(/(?:import|export)\s[^;]*?\bfrom\s*["'](\.[^"']+)["']/g)) {
      visit(new URL(relative, url), [...stack, url.href]);
    }
    visited.add(url.href);
  }
  visit(new URL("../scripts/fe-settings.js", import.meta.url));
});

test("every setting key and menu reset value has a central registration definition", () => {
  assert.equal(FE_MENU_DEFAULTS.condMatingName, "");
  assert.equal(FE_DEFAULTS.injectCustomConditions, false);
  assert.equal(Object.keys(FE_SETTING_DEFINITIONS).length, 192);
  assert.equal(FE_MENU_DEFAULTS[S.ANTIMAGIC_FIELD], false);
  assert.equal(FE_SETTING_DEFINITIONS[S.ANTIMAGIC_FIELD].scope, "world");
  assert.equal(FE_MENU_DEFAULTS[S.COMBAT_TRACKER_REVEAL_PC_HP], true);
  assert.equal(FE_MENU_DEFAULTS[S.GM_FONT_SETTINGS].enabled, false);
  assert.equal(FE_SETTING_DEFINITIONS[S.GM_FONT_SETTINGS].scope, "world");
  assert.equal(FE_SETTING_DEFINITIONS[S.GM_FONT_SETTINGS].restricted, true);
  assert.deepEqual(Object.keys(FE_DEFAULTS).sort(), Object.keys(FE_SETTING_DEFINITIONS).sort());
  for (const key of [...Object.values(S), ...Object.values(CP), ...FE_RELOAD_REQUIRED_KEYS]) {
    assert.ok(FE_SETTING_DEFINITIONS[key], key);
  }
  for (const [key, value] of Object.entries(FE_MENU_DEFAULTS)) {
    assert.ok(FE_SETTING_DEFINITIONS[key], key);
    assert.deepEqual(value, FE_DEFAULTS[key], key);
  }
  assert.equal(FE_DEFAULTS[S.CHAT_CARD_ICON_CROP], true);
  assert.equal(FE_MENU_DEFAULTS[S.CHAT_CARD_ICON_CROP], true);
  assert.equal(FE_MENU_DEFAULTS[CP.USE_TOKEN], false);
  assert.equal(FE_SETTING_DEFINITIONS[S.CHAT_CARD_ICON_CROP].scope, "client");
  assert.equal(FE_DEFAULTS[S.COMBAT_TRACKER_CENTER_TURN], true);
  assert.equal(FE_DEFAULTS[S.CORE_UI_FILEPICKER_UPLOAD_CURRENT], true);
  assert.equal(FE_MENU_DEFAULTS[S.CORE_UI_FILEPICKER_UPLOAD_CURRENT], true);
  assert.equal(FE_SETTING_DEFINITIONS[S.CORE_UI_FILEPICKER_UPLOAD_CURRENT].scope, "world");
  assert.equal(FE_SETTING_DEFINITIONS[S.CORE_UI_FILEPICKER_UPLOAD_CURRENT].restricted, true);
  assert.ok(!FE_RELOAD_REQUIRED_KEYS.includes(S.CORE_UI_FILEPICKER_UPLOAD_CURRENT));
  assert.ok(!constants.FE_GM_PRIORITY_EXCLUDED_KEYS.has(S.CHAT_CARD_ICON_CROP));
  assert.equal(FE_MENU_DEFAULTS.narratorShowCopyButton, false);
  assert.ok(!Object.hasOwn(FE_SETTING_DEFINITIONS, "narratorAllowCopy"));
  assert.ok(!Object.hasOwn(FE_SETTING_DEFINITIONS, "narratorCopyHideMigrated"));
  for (const key of ["feGmPriorityOverrides", "feGmPriorityBackup", "feWorldSettings", "narratorState", "ceMusicAutoInitDone"]) {
    assert.equal(Object.hasOwn(FE_MENU_DEFAULTS, key), false, key);
  }
});

test("numeric menu defaults fit the bounds and step shown in the form", () => {
  for (const [key, { min, max, step }] of Object.entries(FE_MENU_RANGES)) {
    const value = FE_MENU_DEFAULTS[key];
    assert.ok(Number.isFinite(value) && value >= min && (max === undefined || value <= max), key);
    const steps = (value - min) / step;
    assert.ok(Math.abs(steps - Math.round(steps)) < 1e-8, key);
  }
});

test("damage labels use slot fallbacks, current world values, and the combined damage/healing lookup", () => {
  const world = { ...FE_DEFAULTS, dmgCustom1: "Ash", dmgCustom2: "Ice" };
  const config = {
    damageTypes: {
      female_poison: feCreateDamageType("female_poison", "Ash"),
      female_psychic: feCreateDamageType("female_psychic", "Ice"),
      fire: { label: "Flame" },
    },
    healingTypes: { healing: { label: "Heal" } },
  };
  const check = edits => feDamageLabelConflict(edits, k => world[k], config);
  assert.equal(check({ dmgCustom2: " ASH " }).other.idx, 1);
  assert.equal(check({ dmgCustom1: "Ice", dmgCustom2: "Ash" }), undefined);
  assert.equal(check({ dmgCustom1: "   ", dmgCustom2: "1" }).other.idx, 2);
  assert.equal(check({ dmgCustom1: "female_psychic" }).other.idx, 2);
  for (const value of ["fire", "flame", "healing", "HEAL"]) {
    assert.equal(check({ dmgCustom1: value }).slot.idx, 1);
  }
  world.dmgCustom2 = "ash";
  assert.equal(check({ condMatingName: "Other" }), undefined);
  assert.equal(check({ dmgCustom3: "Cloud" }), undefined);
  assert.equal(check({ injectCustomDamageTypes: false }), undefined);
  world.injectCustomDamageTypes = false;
  assert.equal(check({ injectCustomDamageTypes: true }).other.idx, 2);
  assert.equal(check({ injectCustomDamageTypes: true, dmgCustom2: "Snow" }), undefined);
  config.damageTypes.female_poison = { label: "External" };
  assert.equal(check({ injectCustomDamageTypes: true }), undefined);
  assert.equal(check({ injectCustomDamageTypes: true, dmgCustom2: "external" }).slot.idx, 2);
  assert.equal(check({ injectCustomDamageTypes: true, dmgCustom2: "female_poison" }).slot.idx, 2);
});

test("centralized settings window registers synchronously and supplies shared defaults and ranges", async t => {
  const previousGame = globalThis.game;
  const previousFoundry = globalThis.foundry;
  const previousHooks = globalThis.Hooks;
  const previousUi = globalThis.ui;
  const previousFDE = globalThis.FormDataExtended;
  const hooks = [];
  globalThis.Hooks = { once: (name, callback) => hooks.push({ name, callback }), on() {} };
  let registered;
  globalThis.game = {
    user: { isGM: true }, system: { id: "dnd5e" },
    modules: { get: () => null },
    settings: { registerMenu: (namespace, key, options) => { registered = { namespace, key, options }; } },
  };
  globalThis.foundry = { applications: { api: {
    ApplicationV2: class { async _prepareContext() { return {}; } _onRender() {} },
    HandlebarsApplicationMixin: base => base,
  } } };
  try {
    const { feRegisterSettingsMenu } = await import("../scripts/fe-settings.js");
    const initHooks = hooks.filter(hook => hook.name === "init");
    assert.equal(initHooks.length, 1);
    initHooks[0].callback();
    assert.equal(registered.key, "settingsMenu");
    assert.equal(typeof registered.options.type, "function");
    const Menu = feRegisterSettingsMenu({
      MODULE_ID: "female_edition", feIsDx3rdSystemId: () => false,
      feSetting: () => undefined, feCaptureWorldSettings: async () => {},
      feRegisterModuleFolderFonts: async () => [], feQueryLocalFonts: async () => [],
      feLocalFontsSupported: () => false, feListCorePriorityKeys: () => [],
    });
    assert.equal(registered.namespace, "female_edition");
    assert.equal(registered.key, "settingsMenu");
    assert.equal(registered.options.type, Menu);
    assert.equal(registered.options.restricted, false);
    assert.equal(Menu.PARTS.body.template, "modules/female_edition/templates/fe-settings-menu.hbs");
    const context = await new Menu()._prepareContext();
    assert.equal(context.values.chatImagesMaxUploadMB, 20);
    assert.equal(context.values[S.MUSIC_MAX_MB], 27);
    assert.equal(context.ranges, FE_MENU_RANGES);
    assert.equal(context.isDnd5e, true);
    assert.equal(context.isGM, true);

    // Exercise the public save action with v13's global FormDataExtended fallback.
    // Keep saved values different from defaults to detect accidental reset on open/save.
    const stored = new Map();
    const writes = [];
    globalThis.game.settings.settings = new Map();
    globalThis.game.settings.register = (namespace, key, options) => {
      const id = `${namespace}.${key}`;
      assert.equal(globalThis.game.settings.settings.has(id), false, id);
      globalThis.game.settings.settings.set(id, options);
      stored.set(key, structuredClone(options.default));
    };
    for (const key of Object.keys(FE_SETTING_DEFINITIONS)) feRegisterSetting(key);
    stored.set(CP.SIZE, 96);
    stored.set(S.MUSIC_MAX_MB, 25);
    globalThis.game.settings.get = (_namespace, key) => stored.get(key);
    globalThis.game.settings.set = async (namespace, key, value) => {
      assert.equal(namespace, "female_edition");
      assert.ok(FE_SETTING_DEFINITIONS[key], key);
      assert.ok(game.user.isGM || FE_SETTING_DEFINITIONS[key].scope === "client", key);
      writes.push(key);
      stored.set(key, value);
    };
    globalThis.ui = { notifications: { info() {}, warn(message) { assert.fail(message); } } };
    globalThis.foundry.utils = { expandObject: object => object };
    globalThis.foundry.applications.settings = { SettingsConfig: { reloadConfirm: async () => {} } };
    let captures = 0;
    let captureOk = true;
    const SaveMenu = feRegisterSettingsMenu({
      MODULE_ID: "female_edition", feIsDx3rdSystemId: id => id === "dx3rd-emanim",
      feIsLancerSystemId: id => id === "lancer",
      feSetting: key => stored.get(key), feCaptureWorldSettings: async () => { captures++; return captureOk; },
      feRegisterModuleFolderFonts: async () => [{ family: "FEU My Font", url: "modules/female_edition/font/My-Font.woff2" }],
      feQueryLocalFonts: async () => [],
      feLocalFontsSupported: () => false, feListCorePriorityKeys: () => [],
    });
    const menu = new SaveMenu();
    const prepared = await menu._prepareContext();
    assert.equal(prepared.values.condMatingName, "");
    assert.equal(prepared.values[CP.SIZE], 96);
    assert.equal(prepared.values[S.MUSIC_MAX_MB], 25);
    const template = readFileSync(new URL("../templates/fe-settings-menu.hbs", import.meta.url), "utf8");
    const inputNames = [...template.matchAll(/\bname="([^"]+)"/g)].map(match => match[1]);
    for (const key of inputNames.filter(key => !key.includes("{{"))) {
      assert.ok(FE_SETTING_DEFINITIONS[key], `template registration: ${key}`);
      assert.ok(Object.hasOwn(prepared.values, key), `template context: ${key}`);
    }
    for (const [, key, field] of template.matchAll(/{{ranges\.([^.}]+)\.([^}]+)}}/g)) {
      assert.equal(typeof FE_MENU_RANGES[key]?.[field], "number", `template range: ${key}.${field}`);
    }
    globalThis.FormDataExtended = class { constructor() { this.object = prepared.values; } };
    menu.element = { querySelector: () => ({}) };
    menu.close = async () => {};
    await SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(menu, { preventDefault() {} });
    assert.equal(captures, 1);
    assert.equal(stored.get(CP.SIZE), 96);
    assert.equal(stored.get(S.MUSIC_MAX_MB), 25);
    assert.equal(stored.get("condMatingName"), "");
    game.system.id = "dx3rd-emanim";
    await SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(menu, { preventDefault() {} });
    assert.equal(captures, 2);
    game.system.id = "lancer";
    await SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(menu, { preventDefault() {} });
    assert.equal(captures, 3);
    prepared.values[S.GM_FONT_SETTINGS] = true;
    prepared.values[S.UI_USE_USER_FONT] = true;
    prepared.values[S.USER_FONT_FAMILY] = "FEU My Font";
    prepared.values[S.CANVAS_TEXT_FONT] = false;
    await SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(menu, { preventDefault() {} });
    const profile = stored.get(S.GM_FONT_SETTINGS);
    assert.equal(profile.enabled, true);
    for (const key of FE_FONT_SETTING_KEYS) assert.equal(profile[key], prepared.values[key], key);
    assert.equal(profile.folderFontUrl, "modules/female_edition/font/My-Font.woff2");
    for (const key of inputNames.filter(key => !key.includes("{{"))) {
      assert.ok(writes.includes(key), `template save: ${key}`);
    }

    // Non-GMs must never write world settings; missing system settings are skipped.
    game.user.isGM = false;
    for (const [id, options] of game.settings.settings) {
      if (options.scope === "world") game.settings.settings.delete(id);
    }
    writes.length = 0;
    await SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(menu, { preventDefault() {} });
    assert.equal(captures, 5);
    assert.ok(writes.every(key => !FE_FONT_SETTING_KEYS.has(key)), "a stale player form must preserve personal fonts");
    assert.ok(writes.length > 0);
    assert.ok(writes.every(key => FE_SETTING_DEFINITIONS[key].scope === "client"));

    await t.test("disabling partial HP reveal preserves an edited PC preference and skips untouched values", async () => {
      game.user.isGM = true;
      const partialKey = S.COMBAT_TRACKER_HIDDEN_PARTIAL;
      const pcKey = S.COMBAT_TRACKER_REVEAL_PC_HP;
      game.settings.settings.set("female_edition." + pcKey, FE_SETTING_DEFINITIONS[pcKey]);
      let sync;
      const partial = { checked: true, addEventListener: (_event, fn) => { sync = fn; } };
      const row = { classList: { toggle: (_name, dimmed) => { row.dimmed = dimmed; } } };
      const pc = { checked: true, closest: () => row };
      const form = { elements: { [pcKey]: pc }, setAttribute() {}, addEventListener() {} };
      globalThis.FormDataExtended = class {
        constructor(_form, options) {
          this.object = { [partialKey]: partial.checked };
          if (options?.disabled || !pc.disabled) this.object[pcKey] = pc.checked;
        }
      };
      const dialog = new SaveMenu();
      const selectors = { form, [`[name="${partialKey}"]`]: partial, [`[name="${pcKey}"]`]: pc };
      dialog.element = { querySelector: sel => selectors[sel], querySelectorAll: () => [] };
      dialog.close = async () => {};
      const save = () => SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(dialog, { preventDefault() {} });
      dialog._onRender({}, {});
      assert.equal(pc.disabled, false);
      pc.checked = partial.checked = false;
      sync();
      assert.equal(pc.disabled, true);
      assert.equal(row.dimmed, true);
      writes.length = 0;
      await save();
      assert.deepEqual(new Set(writes), new Set([partialKey, pcKey]));
      assert.equal(stored.get(pcKey), false);
      dialog._onRender({}, {});
      stored.set(pcKey, true); // A different GM updated the world preference.
      writes.length = 0;
      await save();
      assert.deepEqual(writes, []);
      assert.equal(stored.get(pcKey), true);
    });

    await t.test("rendered menu preserves concurrent changes, validates edits and supports retry", async () => {
      game.user.isGM = true;
      game.settings.settings.set("female_edition." + S.MUSIC_MAX_MB, FE_SETTING_DEFINITIONS[S.MUSIC_MAX_MB]);
      const inputs = { [S.MUSIC_MAX_MB]: 25, [CP.SIZE]: 96, [S.MERGE_ENABLED]: true };
      globalThis.FormDataExtended = class { constructor() { this.object = { ...inputs }; } };
      const invalid = [];
      let reports = 0, closed = 0, errors = 0, warnings = 0, infos = 0, renders = 0;
      const form = {
        setAttribute() {}, addEventListener() {}, querySelector: () => null,
        querySelectorAll: selector => selector.includes(":invalid") ? invalid : [],
      };
      const dialog = new SaveMenu();
      dialog.element = { querySelector: sel => sel === "form" ? form : null, querySelectorAll: () => [] };
      dialog.close = async () => { closed++; };
      dialog.render = async () => { renders++; };
      ui.notifications = { error() { errors++; }, warn() { warnings++; }, info() { infos++; } };
      const save = () => SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(dialog, { preventDefault() {} });
      dialog._onRender({}, {});
      writes.length = 0;
      stored.set(S.MUSIC_MAX_MB, 42);
      inputs[CP.SIZE] = -1;
      invalid.push({ name: CP.SIZE, validity: {}, closest: () => null, reportValidity() { reports++; } });
      await save();
      assert.deepEqual([reports, closed, writes.length], [1, 0, 0]);
      invalid.pop();
      inputs[CP.SIZE] = 80;
      inputs[S.MERGE_ENABLED] = false;
      captureOk = false;
      await save();
      assert.equal(closed, 0);
      assert.equal(errors, 1);
      assert.deepEqual(new Set(writes), new Set([CP.SIZE, S.MERGE_ENABLED]));
      assert.equal(stored.get(S.MERGE_ENABLED), false);
      assert.equal(stored.get(S.MUSIC_MAX_MB), 42);
      inputs[S.MUSIC_MAX_MB] = null;
      inputs[CP.SIZE] = 96;
      captureOk = true;
      await save();
      assert.equal(closed, 1);
      assert.equal(stored.get(CP.SIZE), 96);
      assert.equal(stored.get(S.MUSIC_MAX_MB), 42);

      foundry.applications.api.DialogV2 = { confirm: async () => true };
      const write = game.settings.set;
      game.settings.set = async (ns, key, value) => {
        if (key === CP.SIZE) throw Error("simulated failed reset");
        return write(ns, key, value);
      };
      await SaveMenu.DEFAULT_OPTIONS.actions.feResetDefaults.call(dialog, { preventDefault() {} });
      game.settings.set = write;
      assert.deepEqual([warnings, infos, renders], [1, 0, 1]);
      assert.equal(stored.get(CP.SIZE), 96);
    });

    await t.test("damage name conflicts focus the edited slot before any writes and allow a corrected retry", async () => {
      game.user.isGM = true;
      game.system.id = "dnd5e";
      for (const key of ["dmgCustom1", "dmgCustom2", "injectCustomDamageTypes"]) {
        game.settings.settings.set("female_edition." + key, FE_SETTING_DEFINITIONS[key]);
      }
      stored.set("injectCustomDamageTypes", true);
      stored.set("dmgCustom1", "Ash");
      stored.set("dmgCustom2", "Ice");
      const inputs = { dmgCustom1: "Ash", dmgCustom2: "Ice", [CP.SIZE]: 96 };
      globalThis.FormDataExtended = class { constructor() { this.object = { ...inputs }; } };
      const actions = [];
      const form = {
        setAttribute() {}, addEventListener() {}, querySelectorAll: () => [],
        querySelector: selector => selector.includes('button="system"') ? { click: () => actions.push("system") } : null,
        elements: { dmgCustom2: { focus: () => actions.push("focus") } },
      };
      const dialog = new SaveMenu();
      dialog.element = { querySelector: sel => sel === "form" ? form : null, querySelectorAll: () => [] };
      dialog.close = async () => actions.push("closed");
      ui.notifications.warn = key => actions.push(key);
      const save = () => SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(dialog, { preventDefault() {} });
      dialog._onRender({}, {});
      writes.length = 0;
      inputs.dmgCustom2 = " ash ";
      inputs[CP.SIZE] = 80;
      await save();
      assert.deepEqual(writes, []);
      assert.deepEqual(actions, ["system", "focus", "FE.Settings.DuplicateDamageLabel"]);
      inputs.dmgCustom2 = "Rain";
      await save();
      assert.equal(actions.at(-1), "closed");
      assert.deepEqual(new Set(writes), new Set(["dmgCustom2", CP.SIZE]));
      assert.equal(stored.get("dmgCustom2"), "Rain");
    });

    await t.test("DND5e GM can clear and reset the world condition name without storing the fallback", async () => {
      game.user.isGM = true;
      game.system.id = "dnd5e";
      foundry.applications.api.DialogV2 = { confirm: async () => true };
      game.settings.settings.set("female_edition.condMatingName", FE_SETTING_DEFINITIONS.condMatingName);
      stored.set("condMatingName", "World label");
      const dialog = new SaveMenu();
      const values = (await dialog._prepareContext()).values;
      assert.equal(values.condMatingName, "World label");
      globalThis.FormDataExtended = class { constructor() { this.object = { condMatingName: "" }; } };
      dialog.element = { querySelector: () => ({}) };
      dialog.close = dialog.render = async () => {};
      await SaveMenu.DEFAULT_OPTIONS.actions.feSave.call(dialog, { preventDefault() {} });
      assert.equal((await dialog._prepareContext()).values.condMatingName, "");
      stored.set("condMatingName", "World label");
      await SaveMenu.DEFAULT_OPTIONS.actions.feResetDefaults.call(dialog, { preventDefault() {} });
      assert.equal(stored.get("condMatingName"), "");
    });
  } finally {
    globalThis.game = previousGame;
    globalThis.foundry = previousFoundry;
    globalThis.Hooks = previousHooks;
    globalThis.ui = previousUi;
    globalThis.FormDataExtended = previousFDE;
  }
});

test("legacy imports, transport and reset share the intended 20MB image and 27MB music defaults", () => {
  assert.equal(constants.S, S);
  assert.equal(constants.FE_DEFAULTS, FE_DEFAULTS);
  assert.equal(FE_DEFAULTS.chatImagesMaxUploadMB, 20);
  assert.equal(FE_MENU_DEFAULTS.chatImagesMaxUploadMB, 20);
  assert.equal(CI_DEFAULT_MAX_UPLOAD_MB, 20);
  assert.equal(CI_MIN_MAX_UPLOAD_MB, FE_MENU_RANGES.chatImagesMaxUploadMB.min);
  assert.equal(CI_MAX_MAX_UPLOAD_MB, FE_MENU_RANGES.chatImagesMaxUploadMB.max);
  assert.equal(FE_DEFAULTS[S.MUSIC_MAX_MB], 27);
  assert.equal(FE_MENU_DEFAULTS[S.MUSIC_MAX_MB], 27);
});

test("registration retains callbacks and isolates mutable defaults, ranges and choices", () => {
  const previousGame = globalThis.game;
  const calls = [];
  globalThis.game = { settings: { register: (...args) => { calls.push(args); return args[2]; } } };
  try {
    const onChange = () => {};
    const portrait = feRegisterSetting(CP.SIZE, onChange);
    assert.equal(portrait.type, Number);
    assert.equal(portrait.onChange, onChange);
    assert.equal(portrait.scope, "client");
    assert.equal(portrait.default, 64);
    portrait.range.min = -100;
    assert.equal(feRegisterSetting(CP.SIZE).range.min, 16);
    const mode = feRegisterSetting(S.MERGE_MODE);
    mode.choices.standard = "changed";
    assert.notEqual(feRegisterSetting(S.MERGE_MODE).choices.standard, "changed");
    const state = feRegisterSetting("narratorState");
    assert.equal(Object.hasOwn(state, "type"), false);
    state.default.narration.display = true;
    assert.equal(feRegisterSetting("narratorState").default.narration.display, false);
    assert.ok(calls.every(([namespace]) => namespace === "female_edition"));
    assert.throws(() => feRegisterSetting("missing"), /Unknown/);
  } finally {
    globalThis.game = previousGame;
  }
});
