import assert from "node:assert/strict";
import test from "node:test";

const initializers = [];
const listeners = new Map();
globalThis.Hooks = {
  once(name, fn) { if (name === "init") initializers.push(fn); },
  on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(fn);
  },
};
await import("../scripts/inject-conditions.js");
await import("../scripts/inject-damage-type.js");

function boot(enabled = false, statuses = {}, core = {}) {
  listeners.clear();
  globalThis.game = {
    user: {}, modules: new Map(),
    i18n: { localize: key => key, format: (key, { name }) => key + name },
    dnd5e: { utils: { staticID: id => id.slice(0, 16).padEnd(16, "0") } },
    settings: { register() {}, get: (_, key) => key.startsWith("inject") ? enabled : "" },
  };
  globalThis.CONFIG = {
    statusEffects: core,
    DND5E: {
      conditionTypes: {}, damageTypes: {}, statusEffects: statuses,
      conditionEffects: { noMovement: new Set() },
    },
  };
  for (const init of initializers) init();
  return CONFIG.DND5E;
}

function render(hook, ...args) {
  for (const fn of listeners.get(hook) ?? []) fn(...args);
}

function container() {
  const children = [];
  return {
    children,
    addEventListener(name, callback) { this[name] = callback; },
    ownerDocument: { createElement: () => ({
      dataset: {}, append() {}, setAttribute() {},
      addEventListener(type, fn) { this[type] = fn; },
    }) },
    append(node) {
      children.push(node);
      node.remove = () => children.splice(children.indexOf(node), 1);
    },
    querySelectorAll: () => children.slice(),
  };
}

test("disabled injection preserves only missing stored module traits across partial renders", () => {
  const config = boot();
  game.release = { generation: 13 };
  config.damageTypes.female_fire = { label: "Other" };
  for (const trait of ["dr", "di", "dv", "ci", "dm"]) {
    const form = container();
    form.elements = { namedItem: name => name.endsWith(".female_force") };
    const saved = ["female_poison", "female_fire", "female_force", "mark", "condfemalemating", "external"];
    const app = {
      form, options: { trait },
      document: { _source: { system: { traits: { [trait]: { value: saved } } } } },
    };
    render("renderTraitsConfig", app);
    render("renderTraitsConfig", app);
    const expected = trait === "ci" ? ["condfemalemating", "mark"] : trait === "dm" ? [] : ["female_poison"];
    assert.deepEqual(form.children.map(field => field.name), expected.map(id => `system.traits.${trait}.value.${id}`));
    if (trait === "dm") {
      assert.equal(form.change, undefined);
      assert.equal(form.submit, undefined);
      continue;
    }
    for (const input of form.children) {
      assert.equal(input.type, "hidden");
      assert.equal(input.value, "true");
      assert.equal(input.dataset.dtype, "Boolean");
    }
    saved.length = 0;
    form.change();
    assert.deepEqual(form.children, []);
    saved.push("mark", "female_fire", "female_poison");
    form.submit();
    assert.equal(form.children.length, 1);
    saved.length = 0;
    render("renderTraitsConfig", app);
    assert.deepEqual(form.children, []);
  }
  assert.deepEqual(config.conditionTypes, {});
  assert.deepEqual(Object.keys(config.damageTypes), ["female_fire"]);
  boot(true);
  assert.equal(listeners.has("renderTraitsConfig"), false);
  assert.equal(listeners.has("renderTokenHUD"), false);
});

test("v14 trait forms read the latest actor values even before another render", () => {
  boot();
  game.release = { generation: 14 };
  for (const trait of ["dr", "di", "dv", "ci"]) {
    const [before, after] = trait === "ci" ? ["mark", "condfemalemating"] : ["female_fire", "female_poison"];
    const field = id => `system.traits.${trait}.value.${id}`;
    const saved = { value: [before] };
    const form = container();
    form.elements = { namedItem: () => null };
    const app = { form, options: { trait }, document: { _source: { system: { traits: { [trait]: saved } } } } };
    render("renderTraitsConfig", app);
    const listener = form.formdata;
    render("renderTraitsConfig", app);
    assert.equal(form.formdata, listener);
    const submit = (entries = []) => {
      const data = Object.assign(new Map(entries), { object: {} });
      listener({ target: form, formData: data });
      return [...data];
    };
    assert.deepEqual(submit(), [[field(before), true]]);
    saved.value = [after];
    assert.deepEqual(submit(), [[field(after), true]]);
    assert.deepEqual(submit([[field(after), false]]), [[field(after), false]]);
    form.elements.namedItem = name => name === field(after) ? {} : null;
    assert.deepEqual(submit(), []);
    saved.value = [];
    assert.deepEqual(submit(), []);
    assert.deepEqual(form.children, []);
  }
});

test("condition registration respects both system and core status registries", () => {
  const other = { id: "condfemalemating", name: "Other" };
  for (const statuses of [[other], { condfemalemating: other }]) {
    const config = boot(true, { mark: { name: "Original" } }, statuses);
    assert.deepEqual(config.conditionTypes, {});
    assert.equal(config.conditionEffects.noMovement.size, 0);
  }
  const config = boot(true, { marked: { name: "Different" } });
  assert.ok(config.conditionTypes.mark);
  assert.equal(config.conditionTypes.condfemalemating.name, "00");
});

test("disabled condition HUD removes only an explicitly selected, still-owned standard status", async () => {
  boot();
  const palette = container();
  const deleted = [];
  const actor = {
    isOwner: true, effects: new Map(),
    async deleteEmbeddedDocuments(type, ids) {
      assert.equal(type, "ActiveEffect");
      deleted.push(...ids);
      for (const id of ids) this.effects.delete(id);
    },
  };
  const hud = { actor };
  const draw = () => render("renderTokenHUD", hud, { querySelector: () => palette });
  const click = button => button.click({ preventDefault() {}, stopPropagation() {} });
  const add = status => {
    const effect = {
      id: game.dnd5e.utils.staticID("dnd5e" + status), parent: actor, type: "condition",
      system: { type: status }, statuses: new Set([status]),
      canUserModify: (user, action) => user === game.user && action === "delete",
    };
    actor.effects.set(effect.id, effect);
    return effect;
  };
  const effect = add("condfemalemating");
  for (const patch of [
    { parent: {} }, { type: "base" }, { statuses: new Set(["condfemalemating", "prone"]) },
    { canUserModify: () => false }, { flags: { dnd5e: { dependentOn: "Item.external" } } },
  ]) {
    actor.effects.set(effect.id, { ...effect, ...patch });
    draw();
    assert.equal(palette.children.length, 0);
  }
  actor.effects.set(effect.id, effect);
  draw();
  const stale = palette.children[0];
  actor.isOwner = false;
  await click(stale);
  actor.isOwner = true;
  add("condfemalemating");
  await click(stale);
  const mark = add("mark");
  CONFIG.statusEffects.mark = { name: "Foreign" };
  draw();
  assert.equal(palette.children.length, 1);
  delete CONFIG.statusEffects.mark;
  draw();
  draw();
  assert.equal(palette.children.length, 2);
  assert.deepEqual(deleted, []);
  await click(palette.children[0]);
  assert.deepEqual(deleted, [effect.id]);
  assert.equal(actor.effects.get(mark.id), mark);
  draw();
  assert.equal(palette.children.length, 1);
  await click(palette.children[0]);
  assert.deepEqual(deleted, [effect.id, mark.id]);
});
