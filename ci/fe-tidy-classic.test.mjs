import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getActorAttackBonus, getActorDamageBonus } from "../tidy-classic/src/foundry/actor-roll-bonuses.js";
import { createFieldDraft, queueArrayEdit, queueRecoveryEdit, recoveryRowKeys } from "../tidy-classic/src/utils/field-draft.js";

/** Every file under `dir`, recursively, as absolute paths. */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) out.push(...walk(child));
    else out.push(fileURLToPath(child));
  }
  return out;
}

/**
 * `tidy-classic/` is a vendored fork of Tidy 5e Sheets 12.5.5 — the last release that
 * shipped the Classic layout, which upstream deleted in 14.x along with its support.
 *
 * Several of the arrangements below look like arbitrary detail and are not:
 *   - Settings register under `female_edition` because tidy5e-sheet 14 is still installed
 *     and owns the `tidy5e-sheet` settings namespace.
 *   - Document flags DELIBERATELY stay on `tidy5e-sheet` so existing actors keep their
 *     favourites, pins and section config.
 *   - The `tidyClassic-` key prefix is what keeps GM priority from force-pushing every
 *     player's sheet layout.
 *   - Stylesheet ORDER is what makes the de-duplicated global sheet correct.
 * This suite fails if any of them drift.
 */

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const manifest = JSON.parse(read("module.json"));
const constants = read("tidy-classic/src/constants.ts");
const main = read("tidy-classic/src/main.svelte.ts");
const adapter = read("tidy-classic/src/foundry/foundry-adapter.ts");
const gmPriority = read("scripts/fe-gm-priority.js");

const BUNDLE = "tidy-classic/dist/tidy-classic.js";
const CSS_GLOBAL = "tidy-classic/styles/tidy5e-classic-global.css";
const CSS_BUILT = "tidy-classic/dist/tidy-classic.css";

const stylePath = (entry) => (typeof entry === "string" ? entry : entry?.src);

test("the built Classic bundle and both stylesheets are registered", () => {
  assert.ok(manifest.esmodules.includes(BUNDLE), "bundle missing from esmodules");
  const styles = manifest.styles.map(stylePath);
  assert.ok(styles.includes(CSS_GLOBAL), "global stylesheet missing");
  assert.ok(styles.includes(CSS_BUILT), "built stylesheet missing");
});

test("committed build output exists — Foundry loads it with no build step", () => {
  for (const p of [BUNDLE, CSS_BUILT]) {
    assert.ok(existsSync(new URL(p, root)), `${p} is not committed`);
  }
});

test("Classic formula fields stay out of partial array submissions on sheet close", () => {
  const input = read("tidy-classic/src/components/inputs/FormulaInput.svelte");
  for (const tag of ["formula-input", "input"]) {
    const markup = input.match(new RegExp("<" + tag + "\\s[\\s\\S]*?(?:\\/>|><\\/)"))?.[0];
    assert.ok(markup?.includes("data-tidy-field={field}"));
    assert.doesNotMatch(markup, /\bname\s*=/);
  }
});

function recoveryItem() {
  const system = {
    uses: { recovery: [{ period: "sr", formula: "1d4" }, { period: "lr", formula: "1d8" }] },
    toObject() { return { uses: structuredClone(this.uses) }; },
  };
  return { system, async update(data) {
    await Promise.resolve();
    system.uses.recovery = data["system.uses.recovery"];
    return this;
  } };
}

function recoveryControls(item, sheet, errors) {
  const source = read(BUNDLE).match(/async function saveRecovery\([\s\S]*?function guardRecoveryChange\([\s\S]*?\n {2}\}/);
  assert.ok(source);
  return new Function("get", "context", "recoveryRowKeys", "localize", "ui",
    source[0] + "\nreturn { selectRecovery, guardRecoveryChange };")(
    v => v, { item, sheet }, recoveryRowKeys, v => v,
    { notifications: { error: key => errors.push(key), warn: key => errors.push(key) } });
}

test("cancelled selection restores the saved period without reverting later input", async () => {
  const item = recoveryItem();
  const [row] = recoveryRowKeys(item);
  const errors = [];
  let finish;
  const sheet = { updateRecovery: () => new Promise(resolve => { finish = resolve; }) };
  const { selectRecovery } = recoveryControls(item, sheet, errors);
  const select = { value: "lr", isConnected: true };
  const change = () => selectRecovery({ currentTarget: select, stopPropagation() {} }, row, "period");
  const first = change();
  finish(false);
  await first;
  assert.equal(select.value, "sr");
  assert.deepEqual(errors, ["FE.Sheet.InputSaveFailed"]);
  select.value = "recharge";
  const second = change();
  select.value = "day";
  finish(null);
  await second;
  assert.equal(select.value, "day");
  assert.equal(errors.length, 1);
});

test("changes from a stale recovery row are stopped without moving focus or replaying events", () => {
  const item = recoveryItem();
  const [row] = recoveryRowKeys(item);
  const warnings = [];
  const { guardRecoveryChange } = recoveryControls(item, {}, warnings);
  let index = 0, stopped = 0;
  const target = { tagName: "INPUT", closest: () => ({ getAttribute: () => String(index) }) };
  const change = () => guardRecoveryChange({ target, stopPropagation() { stopped++; } }, row);
  change();
  assert.equal(stopped, 0);
  for (let i = 0; i < 3; i++) {
    item.system.uses.recovery.reverse();
    change();
    assert.equal(stopped, i + 1);
    index = 1 - index;
    change();
    assert.equal(stopped, i + 1);
  }
  assert.deepEqual(warnings, Array(3).fill("FE.Sheet.RecoveryChanged"));
});

test("deleting two recovery rows before the first response removes both originals", async () => {
  const item = recoveryItem();
  const ops = recoveryRowKeys(item).map(row => queueRecoveryEdit(item, { type: "remove", row }));
  assert.deepEqual(await Promise.all(ops), [true, true]);
  assert.deepEqual(item.system.uses.recovery, []);
});

test("a replacement recovery row never inherits an edit for the deleted row", async () => {
  const item = recoveryItem();
  const [first, second] = recoveryRowKeys(item);
  const status = await Promise.all([
    queueRecoveryEdit(item, { type: "remove", row: first }),
    queueRecoveryEdit(item, { type: "add" }),
    queueRecoveryEdit(item, { type: "update", row: first, prop: "formula", value: "2d12" }),
    queueRecoveryEdit(item, { type: "update", row: second, prop: "formula", value: "2d6" }),
  ]);
  assert.deepEqual(status, [true, true, false, true]);
  assert.deepEqual(item.system.uses.recovery, [{ period: "lr", formula: "2d6" }, {}]);
  assert.equal(recoveryRowKeys(item)[0], second);
  assert.ok(!recoveryRowKeys(item).includes(first));
});

test("an external reorder keeps a pending dice formula with its rest period", async () => {
  const item = recoveryItem();
  const [short, long] = recoveryRowKeys(item);
  const update = queueRecoveryEdit(item, { type: "update", row: short, prop: "formula", value: "2d12 + @prof" });
  item.system.uses.recovery.reverse();
  assert.deepEqual(recoveryRowKeys(item), [long, short]);
  assert.equal(await update, true);
  assert.deepEqual(item.system.uses.recovery, [
    { period: "lr", formula: "1d8" }, { period: "sr", formula: "2d12 + @prof" },
  ]);
});

test("a stale formula cannot overwrite a replacement or ambiguously duplicated profile", async () => {
  for (const replacement of [
    { period: "sr", formula: "1d20" }, { period: "day", formula: "1d4" },
    { period: "sr", formula: "1d4", type: "recoverAll" }, { period: "lr", formula: "1d8" },
  ]) {
    const item = recoveryItem();
    item.system.uses.recovery[0].type = "formula";
    const keys = recoveryRowKeys(item);
    item.system.uses.recovery[0] = replacement;
    const row = replacement.period === "lr" ? keys[1] : keys[0];
    item.update = () => assert.fail("stale update reached the document");
    assert.equal(await queueRecoveryEdit(item, { type: "update", row, prop: "formula", value: "2d12" }), false);
  }
});

test("local updates keep their keys through an early Foundry render and schema defaults", async () => {
  const item = recoveryItem();
  const [first] = recoveryRowKeys(item);
  const update = item.update;
  item.update = async data => {
    await update.call(item, data);
    item.system.uses.recovery = item.system.uses.recovery.map(r => ({ period: "lr", type: "recoverAll", ...r }));
    assert.equal(recoveryRowKeys(item)[0], first);
    return item;
  };
  assert.equal(await queueRecoveryEdit(item, { type: "add" }), true);
  assert.equal(await queueRecoveryEdit(item, { type: "update", row: first, prop: "formula", value: "1d10" }), true);
  assert.equal(recoveryRowKeys(item)[0], first);
});

test("recharge conversion requires consent and saves a real d6 target atomically", async () => {
  const item = recoveryItem();
  const [row] = recoveryRowKeys(item);
  const change = { type: "update", row, prop: "period", value: "recharge" };
  const original = item.system.toObject();
  assert.equal(await queueRecoveryEdit(item, { ...change, confirmRecharge: async () => false }), null);
  assert.deepEqual(item.system.toObject(), original);
  assert.equal(await queueRecoveryEdit(item, { ...change, confirmRecharge: async () => true }), true);
  const expected = [{ period: "recharge", type: "recoverAll", formula: "6" }, original.uses.recovery[1]];
  assert.deepEqual(item.system.uses.recovery, expected);
  assert.equal(await queueRecoveryEdit(item, { type: "update", row, prop: "formula", value: "2d12" }), false);
  assert.deepEqual(item.system.uses.recovery, expected);
  assert.equal(await queueRecoveryEdit(item, { type: "update", row, prop: "formula", value: "5" }), true);
  assert.equal(item.system.uses.recovery[0].formula, "5");
});

test("a recharge confirmation cannot replace edits made while the dialog was open", async () => {
  const item = recoveryItem();
  const [row] = recoveryRowKeys(item);
  const saved = await queueRecoveryEdit(item, {
    type: "update", row, prop: "period", value: "recharge",
    confirmRecharge: async () => {
      item.system.uses.recovery[1].formula = "1d6 + @prof";
      return true;
    },
  });
  assert.equal(saved, false);
  assert.deepEqual(item.system.uses.recovery.map(r => r.formula), ["1d4", "1d6 + @prof"]);
});

test("a rejected deletion keeps the original row keys and later edits usable", async () => {
  const item = recoveryItem();
  const keys = recoveryRowKeys(item).slice();
  const update = item.update;
  item.update = async () => undefined;
  assert.equal(await queueRecoveryEdit(item, { type: "remove", row: keys[0] }), false);
  assert.deepEqual(recoveryRowKeys(item), keys);
  item.update = update;
  assert.ok(await queueRecoveryEdit(item, { type: "update", row: keys[1], prop: "formula", value: "2d8" }));
  assert.deepEqual(item.system.uses.recovery.map(row => row.formula), ["1d4", "2d8"]);
});

test("a biography blur normalizes the displayed text once and leaves internal spaces intact", async () => {
  const component = read(BUNDLE).split("function ContentEditableFormField(")[1];
  const update = component.match(/async function update\d*\(\) \{[\s\S]*?\n {2}\}/)[0];
  const sent = [];
  const field = "system.details.age";
  const props = { value: "", field, document: { async update(data) {
    sent.push(data[field]);
    // The document resolves before Svelte receives a new value prop.
    return this;
  } } };
  const input = { text: "  20  세  " };
  const blur = new Function("$$props", "draft", "draftValue", "get", "set", "saveAs", "dataMaxLength",
    "let lastCommitted = ''; return " + update)(props, createFieldDraft(), input, v => v.text, (v, text) => { v.text = text; },
    () => "string", () => 40);
  await blur();
  assert.equal(input.text, "20  세");
  await blur();
  assert.deepEqual(sent, ["20  세"]);
  input.text = "";
  await blur();
  assert.deepEqual(sent, ["20  세", ""]);
});

test("returning a biography entry to its original value while saving is also a write", async () => {
  const draft = createFieldDraft();
  const sent = [];
  const write = async text => { sent.push(text); await Promise.resolve(); return true; };
  const first = draft.saveText("bio", "", "abc", write);
  draft.edit("bio");
  const duplicate = draft.saveText("bio", "", "abc", write);
  draft.edit("bio");
  const revert = draft.saveText("bio", "", "", write);
  await Promise.all([first, duplicate, revert]);
  assert.deepEqual(sent, ["abc", ""]);
  assert.equal(draft.isEditing("bio"), false);
  await draft.saveText("bio", "", "", write);
  assert.equal(sent.length, 2);
});

test("overlapping array edits read the latest rows without blocking another document", async () => {
  const item = { rows: ["1d4", "1d8"] };
  let finish;
  const delayed = new Promise(resolve => { finish = resolve; });
  const change = (index, text, delay) => queueArrayEdit(item, async () => {
    const rows = item.rows.slice();
    rows[index] = text;
    await delay;
    item.rows = rows;
  });
  const first = change(0, "1d6", delayed);
  const second = change(1, "1d10");
  assert.equal(await queueArrayEdit({}, () => "independent"), "independent");
  assert.deepEqual(item.rows, ["1d4", "1d8"]);
  finish();
  await Promise.all([first, second]);
  assert.deepEqual(item.rows, ["1d6", "1d10"]);
  const rejected = queueArrayEdit(item, () => { throw new Error("cancelled"); });
  const retry = change(1, "1d12");
  await assert.rejects(rejected, /cancelled/);
  await retry;
  assert.deepEqual(item.rows, ["1d6", "1d12"]);
});

test("a late sheet write cannot reset new input, and rejected writes stay editable", async () => {
  const draft = createFieldDraft();
  let finish;
  const pending = draft.save("name", () => new Promise(resolve => { finish = resolve; }));
  draft.edit("name");
  finish(true);
  assert.equal(await pending, true);
  assert.equal(draft.isEditing("name"), true);
  assert.equal(await draft.save("name", () => false), false);
  assert.equal(draft.isEditing("name"), true);
  assert.equal(await draft.save("name", () => true), true);
  assert.equal(draft.isEditing("name"), false);
  draft.edit("first");
  assert.equal(draft.isEditing("other"), false);
});

function formulaAttachment(props, errors = []) {
  const component = read(BUNDLE).split("function FormulaInput(")[1];
  const handlers = component.match(/async function saveChange\([\s\S]*?return \(\) => controller\.abort\(\);\s*\};/)[0];
  return new Function("$$props", "draft", "value", "disabled", "get", "activeEffectApplied", "ui", "localize",
    handlers + "\nreturn bindFormulaInput;")(props, createFieldDraft(), () => props.value, () => false, v => v,
    false, { notifications: { error: key => errors.push(key) } }, v => v);
}

function pendingFormula() {
  const writes = [];
  const errors = [];
  const props = {
    field: "system.uses.recovery.0.formula", draftKey: "first", value: "1d4",
    onSave: text => new Promise(resolve => writes.push({ text, resolve })),
  };
  const bind = formulaAttachment(props, errors);
  const input = Object.assign(new EventTarget(), {
    tagName: "INPUT", isConnected: true, value: props.value, toggleAttribute() {},
  });
  const enter = text => {
    input.value = text;
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new Event("change"));
  };
  return { bind, props, writes, errors, input, enter };
}

test("formula editor close saves once whether or not the host emits change", async () => {
  for (const emitsChange of [true, false]) {
    const { bind, input, writes } = pendingFormula();
    const editor = new EventTarget();
    const listeners = {};
    input.editor = editor;
    input.addEventListener = (name, fn) => { listeners[name] = fn; };
    const detach = bind(input);
    await Promise.resolve();
    listeners.click({ target: { tagName: "BUTTON" } });
    input.value = "2d6";
    if (emitsChange) listeners.change({ target: input, stopPropagation() {} });
    editor.dispatchEvent(new Event("close"));
    assert.deepEqual(writes.map(w => w.text), ["2d6"]);
    writes[0].resolve(true);
    detach();
  }
});

test("a rejected formula is retryable after the previous save has re-rendered the field", async () => {
  const { bind, props, writes, errors, input, enter } = pendingFormula();
  const detach = bind(input);
  await Promise.resolve();
  enter("2d12");
  enter("3d6");
  props.value = "2d12";
  writes[0].resolve(true);
  detach();
  const cleanup = bind(input);
  await Promise.resolve();
  writes[1].resolve(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, ["FE.Sheet.InputSaveFailed"]);
  assert.equal(input.value, "3d6");
  // Merely leaving the rejected draft alone must not retry it.
  input.dispatchEvent(new Event("blur"));
  await Promise.resolve();
  assert.equal(writes.length, 2);
  // Selecting and retyping the identical text emits no native change.
  for (const text of ["3", "3d", "3d6"]) {
    input.value = text;
    input.dispatchEvent(new Event("input"));
  }
  input.dispatchEvent(new Event("blur"));
  await Promise.resolve();
  assert.deepEqual(writes.map(w => w.text), ["2d12", "3d6", "3d6"]);
  writes[2].resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("blur"));
  await Promise.resolve();
  assert.equal(writes.length, 3);
  cleanup();
});

test("formula retries skip detached inputs and never duplicate a native change", async () => {
  const { bind, input, enter, writes } = pendingFormula();
  const detach = bind(input);
  await Promise.resolve();
  enter("1d4 + 2");
  writes[0].resolve(false);
  await new Promise(resolve => setImmediate(resolve));
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("blur"));
  input.isConnected = false;
  await Promise.resolve();
  assert.equal(writes.length, 1);
  input.isConnected = true;
  enter("1d4 + 2 ");
  input.dispatchEvent(new Event("blur"));
  await Promise.resolve();
  assert.deepEqual(writes.map(w => w.text), ["1d4 + 2", "1d4 + 2"]);
  writes[1].resolve(true);
  detach();
});

test("a response between rapid formula changes cannot suppress the final return to that value", async () => {
  const { bind, props, writes, input, enter } = pendingFormula();
  const detach = bind(input);
  await Promise.resolve();
  enter("  2d12  ");
  assert.equal(input.value, "2d12");
  enter("3d6");
  assert.deepEqual(writes.map(w => w.text), ["2d12", "3d6"]);
  props.value = writes[0].text;
  writes[0].resolve(true);
  detach();
  const cleanup = bind(input);
  await Promise.resolve();
  assert.equal(input.value, "3d6");
  enter("2d12");
  assert.deepEqual(writes.map(w => w.text), ["2d12", "3d6", "2d12"]);
  writes[1].resolve(true);
  writes[2].resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  enter("1d8");
  writes[3].resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  // props.value still holds 2d12, but 1d8 has already reached the document.
  enter("2d12");
  assert.deepEqual(writes.slice(3).map(w => w.text), ["1d8", "2d12"]);
  writes[4].resolve(true);
  cleanup();
});

test("Foundry trimming a recovery formula keeps the original row key for queued edits", async () => {
  const item = recoveryItem();
  const [row] = recoveryRowKeys(item);
  const update = item.update;
  item.update = async data => {
    data["system.uses.recovery"][0].formula = data["system.uses.recovery"][0].formula.trim();
    return update.call(item, data);
  };
  const change = value => queueRecoveryEdit(item, { type: "update", row, prop: "formula", value });
  assert.deepEqual(await Promise.all([change(" 2d12 "), change("1d10 + @prof")]), [true, true]);
  assert.equal(recoveryRowKeys(item)[0], row);
  assert.equal(item.system.uses.recovery[0].formula, "1d10 + @prof");
});

test("Classic formula fields track document changes and commit a change only once", async () => {
  const saves = [];
  let formula = "@mod + 2";
  let tracked = false;
  const props = {
    field: "system.uses.recovery.1.formula", draftKey: "second",
    get value() { tracked = true; return formula; },
    onSave(text) { saves.push(text); return true; },
  };
  const bind = formulaAttachment(props);
  const listeners = {};
  const field = {
    isConnected: false,
    toggleAttribute() {},
    setAttribute(key, value) { if (key === "value") this.stored = value; },
    get value() { return this.stored; },
    set value(next) { assert.ok(this.isConnected); this.stored = next; },
    addEventListener(type, handler) { listeners[type] = handler; }
  };
  const detach = bind(field);
  assert.ok(tracked, "Svelte must read the value before the microtask");
  await Promise.resolve();
  assert.equal(field.value, "@mod + 2");
  detach();
  field.isConnected = true;
  formula = "@mod + 7";
  const cleanup = bind(field);
  await Promise.resolve();
  assert.equal(field.value, formula);
  assert.deepEqual(saves, []);
  listeners.change({ target: { value: "@mod + 5" } });
  field.value = "@mod + 5";
  let stopped = false;
  listeners.change({ target: field, stopPropagation() { stopped = true; } });
  assert.ok(stopped, "the host event must not auto-submit the entire sheet");
  assert.deepEqual(saves, ["@mod + 5"]);
  field.value = "1d8";
  listeners.input({ target: { value: field.value } });
  cleanup();
  formula = "@mod + 5";
  props.field = "system.uses.recovery.0.formula";
  const release = bind(field);
  await Promise.resolve();
  assert.equal(field.value, "1d8", "a moved row must keep the next draft");
  release();
});

test("upstream and vendored licences ship with the fork", () => {
  for (const p of [
    "tidy-classic/LICENSE.txt",
    "tidy-classic/NOTICE.md",
    "tidy-classic/public/rpg-awesome/LICENSE.md",
  ]) {
    assert.ok(existsSync(new URL(p, root)), `${p} is not committed`);
  }
});

test("upstream ambient and type-only declarations stay restored", () => {
  for (const p of [
    "tidy-classic/src/events/custom-event-types.d.ts",
    "tidy-classic/src/foundry/dnd5e.dataModels.fields.types.d.ts",
    "tidy-classic/src/foundry/foundry-and-system.d.ts",
    "tidy-classic/src/foundry/foundry.data.fields.types.d.ts",
    "tidy-classic/src/vite-env.d.ts",
  ]) {
    assert.ok(existsSync(new URL(p, root)), `${p} is not committed`);
  }

  assert.match(
    read("tidy-classic/src/foundry/foundry-and-system.d.ts"),
    /declare global \{[\s\S]*var game: any;/,
    "the Foundry globals declaration was replaced",
  );
  assert.match(
    read("tidy-classic/src/foundry/foundry.data.fields.types.d.ts"),
    /declare module 'foundry\.data\.fields'/,
  );

  const tsconfig = JSON.parse(read("tidy-classic/tsconfig.json"));
  assert.equal(tsconfig.compilerOptions.target, "ES2024");
  assert.ok(tsconfig.compilerOptions.lib.includes("ESNext"));

  const stubs = walk(new URL("tidy-classic/src/", root)).filter(
    (path) => path.endsWith(".ts") && readFileSync(path, "utf8").includes("Type-only stub"),
  );
  assert.equal(stubs.length, 0, `type stubs returned: ${stubs.join(", ")}`);
});

test("the global stylesheet is registered BEFORE the built one", () => {
  // The global sheet had every rule the build re-emits removed from it. That is only safe
  // while the build's identical copy lands later in the cascade; flip the order and the
  // removed declarations are simply gone.
  const styles = manifest.styles.map(stylePath);
  assert.ok(styles.indexOf(CSS_GLOBAL) < styles.indexOf(CSS_BUILT));
});

test("neither tidy stylesheet is layered, matching tidy5e-sheet 14", () => {
  // Unlayered => Foundry's `modules` layer, same tier tidy5e-sheet 14 lands in, which is
  // what lets our layer(layouts) retro overrides keep winning with !important.
  for (const entry of manifest.styles) {
    if (typeof entry === "string") continue;
    assert.ok(
      entry.src !== CSS_GLOBAL && entry.src !== CSS_BUILT,
      `${entry.src} must not declare a layer`,
    );
  }
});

test("flags keep the tidy5e-sheet namespace but settings do not", () => {
  assert.match(constants, /MODULE_ID:\s*'tidy5e-sheet'/);
  assert.match(constants, /SETTINGS_NAMESPACE:\s*'female_edition'/);
  assert.match(constants, /SETTINGS_KEY_PREFIX:\s*'tidyClassic-'/);
});

test("every settings accessor goes through the female_edition namespace", () => {
  // A single `game.settings.*(CONSTANTS.MODULE_ID, …)` left behind would collide with
  // tidy5e-sheet 14's registration of the same key.
  const settingsCalls = adapter.match(/game\.settings\.\w+\(\s*CONSTANTS\.MODULE_ID/g);
  assert.equal(settingsCalls, null, "a settings call still uses MODULE_ID");
  assert.match(adapter, /game\.settings\.register\(\s*CONSTANTS\.SETTINGS_NAMESPACE/);
  assert.match(adapter, /getTidySettingKey/);
});

test("Classic reset deletes only its registered world settings", () => {
  const reset = read("tidy-classic/src/settings/ResetSettingsDialog.ts");
  assert.match(reset, /CONSTANTS\.SETTINGS_NAMESPACE\}\.\$\{CONSTANTS\.SETTINGS_KEY_PREFIX/);
  assert.match(reset, /game\.settings\.settings\.get\(setting\.key\)\?\.scope === 'world'/);
  assert.doesNotMatch(reset, /startsWith\(`\$\{CONSTANTS\.MODULE_ID\}/);
  assert.match(reset, /callback: \(\) => ResetSettingsDialog\.resetClassicWorldSettings\(\)/);
  assert.match(reset, /await ResetSettingsDialog\.resetClassicWorldSettings\(\)/);
});

test("open Classic sheets rerender when their own settings change", () => {
  const mixin = read("tidy-classic/src/mixins/SvelteApplicationMixin.svelte.ts");
  assert.match(mixin, /CONSTANTS\.SETTINGS_NAMESPACE\}\.\$\{CONSTANTS\.SETTINGS_KEY_PREFIX/);
  assert.doesNotMatch(mixin, /setting\.key\.startsWith\(`\$\{CONSTANTS\.MODULE_ID\}/);
  assert.match(mixin, /this\.#debouncedRerenderForSettings\(\)/);
});

test("Classic owns a distinct custom-element tag when official Tidy is active", () => {
  const source = walk(new URL("tidy-classic/src/", root))
    .filter((path) => path.endsWith(".svelte"))
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
  assert.doesNotMatch(source, /tidy-gold-header-underline/);
  assert.match(source, /tag: 'fe-tidy-classic-gold-underline'/);
  assert.match(read(BUNDLE), /customElements\.define\("fe-tidy-classic-gold-underline"/);
});

test("GM priority and the per-world store both skip tidy keys", () => {
  assert.match(gmPriority, /FE_TIDY_CLASSIC_KEY_PREFIX\s*=\s*"tidyClassic-"/);
  // Both sweeps take every registered client-scope key in our namespace, so BOTH need the
  // guard — not just the GM-priority one.
  const guards = gmPriority.match(/if \(feIsTidyClassicSettingKey\(key\)\) return false;/g);
  assert.equal(guards?.length, 2, "expected the guard in both key filters");
});

test("only Classic sheets are registered, under the agreed label", () => {
  assert.match(main, /CLASSIC_SHEET_LABEL = 'Tidy 5e Sheet-Classic'/);
  // Registering Quadrone too would duplicate every entry tidy5e-sheet 14 already provides.
  assert.doesNotMatch(main, /registerSheet\([^)]*Quadrone/s);
  for (const cls of [
    "Tidy5eCharacterSheet",
    "Tidy5eNpcSheet",
    "Tidy5eVehicleSheet",
    "Tidy5eItemSheetClassic",
    "Tidy5eContainerSheetClassic",
    "Tidy5eGroupSheetClassic",
    "Tidy5eEncounterSheetClassic",
  ]) {
    assert.ok(main.includes(cls), `${cls} is no longer registered`);
  }
});

test("the recovered global stylesheet carries neither scoped nor Quadrone rules", () => {
  const css = read(CSS_GLOBAL);
  // Scoped rules: our build emits its own hashes, so the shipped ones could never match.
  assert.doesNotMatch(css, /\.svelte-[a-zA-Z0-9]{5,}/);
  // Quadrone rules: tidy5e-sheet 14 ships its own and would be fought over the same nodes.
  assert.doesNotMatch(css, /[^a-zA-Z0-9_-]quadrone[^a-zA-Z0-9_-]/);
});

test("tidy's own translations are registered and kept out of the FE one-file rule", () => {
  const tidyLangs = manifest.languages.filter((l) => l.path.startsWith("tidy-classic/"));
  assert.ok(tidyLangs.length >= 1, "tidy translations not registered");
  for (const entry of tidyLangs) {
    assert.ok(existsSync(new URL(entry.path, root)), `${entry.path} missing`);
  }
  const feKo = manifest.languages.filter(
    (l) => l.lang === "ko" && !l.path.startsWith("tidy-classic/"),
  );
  assert.equal(feKo.length, 1, "female_edition's own Korean file must stay single");
});

test("tidy flags never go through core's scope-validating helpers", () => {
  // `getFlagScopes()` accepts only ACTIVE package ids. Our flags stay under
  // `tidy5e-sheet` to preserve existing actor data, but that module is expected to be
  // disabled — it is the one whose Classic layout this fork replaces. Calling
  // `Document#getFlag` there throws inside `_prepareContext` and no sheet renders.
  const flags = read("tidy-classic/src/foundry/TidyFlags.ts");
  assert.doesNotMatch(flags, /flagged\.(get|set|unset)Flag\(/);
  assert.match(flags, /flagged\.flags\?\.\[CONSTANTS\.MODULE_ID\]/);

  // The user-preference services write the same namespace and must route through them.
  for (const p of [
    "tidy-classic/src/features/user-preferences/SheetPreferencesService.ts",
    "tidy-classic/src/features/user-preferences/UserPreferencesService.ts",
  ]) {
    assert.doesNotMatch(read(p), /game\.user\.setFlag\(/, `${p} bypasses TidyFlags`);
  }
});

test("the fork does not whisper Tidy 5e's own announcements", () => {
  // Upstream greeted the GM as Tidy 5e Sheets and, on v14, announced that the Classic
  // sheets had been removed from it. Both are wrong from here: this is not that module,
  // and the Classic sheets are what it exists to keep.
  assert.ok(
    !existsSync(
      new URL("tidy-classic/src/features/notifications/TidyNotificationsManager.ts", root),
    ),
    "the notifications manager is back",
  );
  assert.doesNotMatch(main, /^import .*TidyNotificationsManager/m);
  assert.doesNotMatch(main, /TidyNotificationsManager\.onReady\(\)/);

  // The migration-available whisper is headed with `TIDY5E.ModuleName` and went the same
  // way. Nothing in the fork should post to chat on its own behalf at all.
  assert.doesNotMatch(main, /handleMigrationNotification\(\)/);
  assert.doesNotMatch(main, /ChatMessage\.create/);
});

test("Classic reads attack and damage bonuses from the actor's schema, even when unset", () => {
  const legacy = { bonuses: { rsak: { attack: "@prof", damage: "1d4" } } };
  assert.equal(getActorAttackBonus({ system: legacy }, "rsak"), "@prof");
  assert.equal(getActorDamageBonus({ system: legacy }, "rsak"), "1d4");
  for (const system of [{ schema: { fields: { rolls: {} } } }, { rolls: {} }]) {
    Object.defineProperty(system, "bonuses", { get() { throw new Error("read a legacy bonus"); } });
    assert.equal(getActorAttackBonus({ system }, "rsak"), "");
    assert.equal(getActorDamageBonus({ system }, "msak"), "");
    system.rolls = { attack: { rsak: { bonus: "+2" } }, damage: { msak: { bonus: "@mod" } } };
    assert.equal(getActorAttackBonus({ system }, "rsak"), "+2");
    assert.equal(getActorDamageBonus({ system }, "msak"), "@mod");
  }

  for (const p of [
    "tidy-classic/src/utils/formula.ts",
    "tidy-classic/src/foundry/foundry-adapter.ts",
    "tidy-classic/src/sheets/quadrone/Tidy5eNpcSheetQuadrone.svelte.ts",
  ]) {
    assert.doesNotMatch(
      read(p).replace(/^\s*(\/\/|\*).*$/gm, ""),
      /bonuses[.?[\]'"\w]*\.(mwak|rwak|msak|rsak)\b/,
      `${p} still reads a 5.x bonus path directly`,
    );
  }
});

test("item rarity is written through the shim, not as system.rarity", () => {
  // 6.0 turned `system.rarity` into a getter over the `system.rarities` SetField. The old
  // key is not in the schema and is dropped silently — the select moves, nothing saves.
  const compat = read("tidy-classic/src/foundry/dnd5e-compat.ts");
  assert.match(compat, /system\.rarities/);
  assert.match(compat, /schema\?\.fields\?\.rarities|schema\.fields\.rarities/);

  // The generic Select has to offer the hook, or the sheets below have nothing to pass.
  const select = read("tidy-classic/src/components/inputs/Select.svelte");
  assert.match(select, /buildUpdate\s*\?\s*buildUpdate\(resolved\)/);

  // `system.rarity` on 6.0 is a PROTOTYPE getter over the set, so it is lost by any
  // structured copy of `system` — the select has to read it off the live document or it
  // falls back to its blank option and every pick looks like it did not stick.
  assert.match(compat, /system\.rarities\?\.first\?\.\(\)/);

  // Upstream folded the per-sheet select into ItemRarityInput: on 6.0 it renders a
  // <multi-select> that writes `system.rarities` directly (the real schema path), and
  // on older systems it falls back to the shim-routed Select. Pin BOTH branches.
  const rarityInput = read("tidy-classic/src/components/inputs/ItemRarityInput.svelte");
  assert.match(rarityInput, /'system\.rarities':\s*el\.value/);
  assert.match(
    rarityInput,
    /field="system\.rarity"\s*\n\s*buildUpdate=\{\(rarity\) => buildItemRarityUpdate/,
  );

  // The Quadrone sidebar ships in the bundle even though only Classic sheets are
  // registered — pin the same routing so reviving Quadrone can't quietly bring
  // back a direct `system.rarity` write that 6.0 silently drops.
  const selectQuadrone = read(
    "tidy-classic/src/components/inputs/SelectQuadrone.svelte",
  );
  assert.match(selectQuadrone, /buildUpdate\s*\?\s*buildUpdate\(resolved\)/);
  const sidebar = read(
    "tidy-classic/src/sheets/quadrone/item/parts/Sidebar.svelte",
  );
  assert.match(sidebar, /buildUpdate=\{\(\w+\) => buildItemRarityUpdate/);

  for (const name of [
    "Consumable",
    "Container",
    "Equipment",
    "Loot",
    "Tool",
    "Weapon",
  ]) {
    const sheet = read(`tidy-classic/src/sheets/classic/item/${name}Sheet.svelte`);
    assert.match(
      sheet,
      /<ItemRarityInput\s/,
      `${name}Sheet does not render the shim-routed ItemRarityInput`,
    );
    assert.doesNotMatch(
      sheet,
      /system\.rarity\b|system\.rarities\b/,
      `${name}Sheet wires its own rarity write instead of ItemRarityInput`,
    );
  }
});

test("v14's deprecated relative-UUID method is never called directly", () => {
  // `ClientDocument#getRelativeUUID` forwards to `foundry.utils.buildRelativeUuid` and logs a
  // deprecation every time. The character sheet resolves one per item per `_prepareItems`
  // and every favourite control asks again per render, so it was hundreds of warnings per
  // sheet open. v13 has no `buildRelativeUuid`, hence the probe in core-compat.
  const compat = read("tidy-classic/src/foundry/core-compat.ts");
  assert.match(compat, /foundry\.utils as any\)\.buildRelativeUuid/);

  const offenders = [];
  for (const file of walk(new URL("tidy-classic/src/", root))) {
    if (!/\.(ts|svelte)$/.test(file) || file.endsWith("core-compat.ts")) continue;
    const body = readFileSync(file, "utf8");
    for (const [i, line] of body.split("\n").entries()) {
      if (!/\.getRelativeUUID\(/.test(line)) continue;
      // Our own two static helpers of the same name are fine; they call through.
      if (/(this|AttributePins|SheetPinsProvider)\.getRelativeUUID\(/.test(line)) continue;
      if (/static getRelativeUUID\(/.test(line)) continue;
      offenders.push(`${file}:${i + 1}`);
    }
  }
  assert.deepEqual(offenders, [], "direct getRelativeUUID calls are back");
});

test("damage-type separators are filtered before the keyed each", () => {
  // dnd5e 6.0's WeaponData#getSheetData interleaves two `{ rule: true }` entries, both
  // without a `value`. Keying the checkbox list on `value` collided on them and Svelte 5
  // aborted the whole details tab with `each_key_duplicate`.
  const field = read("tidy-classic/src/sheets/classic/item/parts/FieldDamage.svelte");
  assert.match(field, /let damageTypeOptions = \$derived\(/);
  assert.match(field, /\{#each damageTypeOptions as \{ value, label, selected \} \(value\)\}/);
  assert.doesNotMatch(field, /\{#each types as /);
});

test("the classic actor sheet's render override tolerates a missing frame", () => {
  // core's _onSheetChange closes the old application and re-renders through the new sheet
  // class, so the override can land with `this.element` already undefined.
  const base = read("tidy-classic/src/sheets/classic/Tidy5eActorSheetClassicV2Base.svelte.ts");
  assert.match(base, /const warning = this\.element\?\.querySelector\(/);
});

test("roll modes never go through the deprecated CONST.DICE_ROLL_MODES", () => {
  // v14 deprecated it (removal in v16) AND changed the values: publicroll/gmroll/blindroll/
  // selfroll became public/gm/blind/self. Every property on the old constant is a logging
  // getter, so one settings pass printed five warnings. v13 accepts only the old names and
  // v14 accepts both, which is why the compat helper probes CONFIG.ChatMessage.modes.
  const compat = read("tidy-classic/src/foundry/core-compat.ts");
  assert.match(compat, /CONFIG as any\)\.ChatMessage\?\.modes/);
  assert.match(compat, /export function normalizeRollMode/);

  const offenders = [];
  for (const file of walk(new URL("tidy-classic/src/", root))) {
    if (!/\.(ts|svelte)$/.test(file) || file.endsWith("core-compat.ts")) continue;
    const body = readFileSync(file, "utf8");
    for (const [i, line] of body.split("\n").entries()) {
      if (line.includes("DICE_ROLL_MODES")) offenders.push(`${file}:${i + 1}`);
    }
  }
  assert.deepEqual(offenders, [], "CONST.DICE_ROLL_MODES is back");
});

test("forced deletions never use the legacy \"-=key\" spelling", () => {
  // v14 replaced the "-=key": null special key with foundry.data.operators.ForcedDeletion
  // and logs a compatibility warning for the old spelling (removal in v16). v13 has no
  // operators at all, so the probe in core-compat is the only thing that answers on both.
  const compat = read("tidy-classic/src/foundry/core-compat.ts");
  assert.match(compat, /foundry as any\)\.data\?\.operators\?\.ForcedDeletion/);
  assert.match(compat, /export function markDeleted/);
  assert.match(compat, /export function buildDeletion/);

  const offenders = [];
  for (const file of walk(new URL("tidy-classic/src/", root))) {
    if (!/\.(ts|svelte)$/.test(file) || file.endsWith("core-compat.ts")) continue;
    const body = readFileSync(file, "utf8");
    for (const [i, line] of body.split("\n").entries()) {
      if (/["'`]-=/.test(line)) offenders.push(`${file}:${i + 1}`);
    }
  }
  assert.deepEqual(offenders, [], "a legacy -= deletion key is back");
});

test("movement speeds and sense ranges are read through the dnd5e shim", () => {
  // dnd5e moved both into sub-objects and kept OWN-accessor shims on the old names:
  // senses.<k> -> senses.ranges.<k> (shim removed in dnd5e 6.1) and movement.<k> ->
  // movement.speeds.<k> (removed in 7.0). Both reads are silent today, so the day they
  // stop working every speed and sense just vanishes from the sheet with no error.
  const compat = read("tidy-classic/src/foundry/dnd5e-compat.ts");
  assert.match(compat, /export function getMovementSpeed/);
  assert.match(compat, /export function getSenseRange/);
  assert.match(compat, /export function getSenseLabel/);
  assert.match(compat, /movement\?\.speeds \? movement\.speeds\[key\]/);
  assert.match(compat, /senses\?\.ranges \? senses\.ranges\[key\]/);

  const offenders = [];
  for (const file of walk(new URL("tidy-classic/src/sheets/classic/", root))) {
    if (!/\.(ts|svelte)$/.test(file)) continue;
    const body = readFileSync(file, "utf8");
    for (const [i, line] of body.split("\n").entries()) {
      if (/\bsenses\[k\w*\]/.test(line)) offenders.push(`${file}:${i + 1} (senses)`);
      if (/\bmovement\.(walk|burrow|climb|fly|jump|swim)\b/.test(line)) {
        offenders.push(`${file}:${i + 1} (movement)`);
      }
    }
  }
  assert.deepEqual(offenders, [], "a classic sheet reads a moved dnd5e path directly");
});

test("the Quadrone-only module integrations are not registered", () => {
  // Tasha's Cauldron and the MCDM Class Bundle exist upstream only to register a QUADRONE
  // item sheet under the shared `TIDY5E.Tidy5eItemSheetQuadrone` label. tidy5e-sheet 14
  // still ships both, so keeping ours would put a second, identically-labelled entry in
  // the sheet picker for the same item type.
  const registry = read("tidy-classic/src/integration/integration.ts");
  for (const name of ["DndTashasCauldron", "McdmClassBundle"]) {
    assert.doesNotMatch(registry, new RegExp(name), `${name} integration is back`);
    assert.equal(
      existsSync(fileURLToPath(new URL(`tidy-classic/src/integration/modules/${name}/`, root))),
      false,
      `${name} source is back`
    );
  }
  // The integrations that stay must not register Quadrone layouts either.
  const drakkenheim = read("tidy-classic/src/integration/modules/Drakkenheim/DrakkenheimCore.ts");
  assert.doesNotMatch(drakkenheim, /'quadrone'/);
});

test("sense labels survive dnd5e 6.0 turning the config into objects", () => {
  // CONFIG.DND5E.senses was `{ darkvision: "<i18n key>" }` on 5.x and is
  // `{ darkvision: { label, detectionMode } }` on 6.0. Upstream passed the value straight
  // to game.i18n.localize, which throws `key.split is not a function` on 6.0 and takes the
  // sheet's whole _prepareContext with it — but only once a sense is non-zero, since the
  // loop skips zeroes. Measured live on dnd5e 6.0.1: a darkvision of 60 was enough.
  const offenders = [];
  for (const file of walk(new URL("tidy-classic/src/sheets/classic/", root))) {
    if (!/\.(ts|svelte)$/.test(file)) continue;
    const body = readFileSync(file, "utf8");
    for (const [i, line] of body.split("\n").entries()) {
      if (/i18n\.localize\(label\)/.test(line)) offenders.push(`${file}:${i + 1}`);
    }
  }
  assert.deepEqual(offenders, [], "a classic sheet localizes a senses config value directly");
});

test("damage/healing/movement type labels survive object-shaped config", () => {
  // dnd5e 6.0 turned `damageTypes`, `healingTypes` and `movementTypes` into
  // `{ key: { label, icon, ... } }` objects (they were string i18n keys on 5.x).
  // `lookupHealingType` once returned the whole entry object — the actions-tab
  // tooltip concatenated it as "[object Object]" — and `getMovementInfo` read
  // `config.label` bare, which is undefined on 5.x strings. Both directions have
  // to be normalized to a label string.
  const adapter = read("tidy-classic/src/foundry/foundry-adapter.ts");
  for (const fn of ["lookupDamageType", "lookupHealingType"]) {
    const body = adapter.match(new RegExp(`${fn}\\(type: string\\)[\\s\\S]{0,300}?\\},`));
    assert.ok(body, `${fn} not found`);
    assert.match(body[0], /typeof config === 'string'/, `${fn} lost the string branch`);
    assert.match(body[0], /config\?\.label/, `${fn} lost the .label read`);
  }
  assert.match(
    adapter,
    /getMovementInfo[\s\S]{0,500}?typeof config === 'string' \? config : \(?config\?\.label/,
    "getMovementInfo lost the string|object normalization",
  );
});

test("advancement handling follows the dnd5e 5.2+/6.0 shapes", () => {
  // Every regression here was silent: no error, the feature just stopped.
  //   - `system.advancement` became a collection (`.size`) / id-keyed object, so a
  //     `.length` test skipped the AdvancementManager on every class drop.
  //   - dropping a class the actor already has must level it up, not duplicate it.
  //   - the V2 advancement config takes `{ document }`; `new config(advancement)` threw.
  //   - dropping advancements onto an item must write id-keyed data, not push an array.
  //   - Special Traits must list the `system.rolls.*.bonus` fields 6.0 moved there.
  const classicDirs = [
    "tidy-classic/src/sheets/classic/",
    "tidy-classic/src/mixins/",
    "tidy-classic/src/foundry/",
  ];
  const offenders = [];
  for (const dir of classicDirs) {
    for (const file of walk(new URL(dir, root))) {
      if (!/\.(ts|svelte)$/.test(file)) continue;
      const src = readFileSync(file, "utf8");
      if (/advancement\?\.length/.test(src)) offenders.push(`${file}: advancement?.length`);
      if (/new advancement\.constructor\.metadata\.apps\.config\(advancement\)(?![\s\S]{0,40}V1)/.test(src)
        && !/renderAdvancementConfig/.test(src)) offenders.push(`${file}: V1 advancement config`);
    }
  }
  assert.deepEqual(offenders, []);

  const base = read("tidy-classic/src/sheets/classic/Tidy5eActorSheetClassicV2Base.svelte.ts");
  assert.match(base, /addBonus\(this\.document\.system\.schema\.fields\.rolls, true\)/);
  assert.match(base, /onDropCreate\?\.\(event, this\.actor, itemData\)/);

  const character = read("tidy-classic/src/sheets/classic/Tidy5eCharacterSheet.svelte.ts");
  assert.match(character, /AdvancementManager\.forLevelChange\(/, "class drop no longer levels up");
  assert.match(character, /DND5E\.SubclassDuplicateError/);

  const item = read("tidy-classic/src/sheets/classic/Tidy5eItemSheetClassic.svelte.ts");
  assert.match(item, /summary: await advancement\.summaryForLevel/);
  assert.doesNotMatch(item, /advancementArray\.push/);
  assert.match(adapter, /const sheet = advancement\.sheet;/);
});
