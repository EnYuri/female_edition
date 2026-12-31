import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const hooks = {};
globalThis.Hooks = { on(name, fn) { hooks[name] = fn; }, once() {} };
globalThis.CONFIG = { Token: { documentClass: class {} } };
globalThis.game = { system: {}, settings: { get: () => false } };
await import("../scripts/fe-token-preview.js");
await import("../scripts/fe-token-name-sync.js");

test("token forms with an indexed first input retain saved paths and update both previews", () => {
  for (const hook of ["renderTokenConfig", "renderPrototypeTokenConfig"]) {
    const select = {
      ownerDocument: { createElement: () => ({}) }, options: [],
      append(option) { this.options.push(option); },
      addEventListener(event, fn) { this[event] = fn; },
    };
    const max = {};
    const current = { parentElement: { querySelectorAll: () => [current, max] } };
    const range = { disabled: true }, enabled = { disabled: true };
    const vision = {
      dataset: {}, addEventListener() {},
      querySelector: name => name.includes("enabled") ? { checked: true } : { value: 30 },
      querySelectorAll: () => [{
        dataset: { id: "basicSight" },
        querySelector: name => name.includes("checkbox") ? enabled : range,
      }],
    };
    const form = {
      nodeType: 1, 0: { nodeType: 1, querySelector: () => null },
      querySelector: name => ({
        '[data-tab="vision"] input[name="sight.enabled"]': { closest: () => vision },
        'select[name="bar2.attribute"]': select,
        "[data-bar2-value]": current,
      })[name],
    };
    const app = { token: {
      bar2: { attribute: "custom.hp" },
      getBarAttribute: () => ({ type: "bar", value: 7, max: 15 }),
    } };
    hooks[hook](app, form);
    hooks[hook](app, { 0: form, jquery: true });
    assert.equal(select.value, "custom.hp");
    assert.equal(select.options.length, 1);
    assert.deepEqual([current.value, max.value, enabled.checked, range.value], [7, 15, true, "30"]);
    select.value = "";
    select.change();
    assert.deepEqual([current.value, max.value], ["", ""]);
  }
});

function tokenControls(range = new EventTarget()) {
  const source = readFileSync(new URL("../scripts/fe-token-preview.js", import.meta.url), "utf8");
  return runInNewContext(`${source.replace(/^import .*$/gm, "")}
    ({ feWidenAppearanceRanges, feInjectAnchorSliders })`, {
    Hooks: { on() {}, once() {} }, Event,
    document: { createElement: tag => tag === "input" ? range : { appendChild() {} } },
  });
}

test("scale pickers preserve saved decimals and only apply steps to the sliders", () => {
  const { feWidenAppearanceRanges } = tokenControls();
  for (const [name, value, step] of [["scale", 3.15555555, "0.05"], ["ring.subject.scale", 1.23456789, "0.02"]]) {
    const number = new EventTarget(), range = {};
    const old = {
      dataset: {}, value: 3, getAttribute: () => String(value),
      constructor: { create(config) {
        // Foundry rounds saved and typed values whenever the picker itself has a step.
        assert.equal(config.step, undefined);
        return { dataset: {}, value: config.value, querySelector: s => s.includes("number") ? number : range };
      } },
      replaceWith(picker) { this.replacement = picker; },
    };
    feWidenAppearanceRanges({ querySelector: s => s === `range-picker[name="${name}"]` ? old : null });
    assert.equal(old.replacement.value, value);
    assert.equal(number.step, "any");
    assert.equal(range.step, step);
    assert.equal(range.value, String(value));
  }
});

test("anchor typing keeps arbitrary decimals while wheel and slider retain discrete steps", () => {
  const range = new EventTarget();
  const { feInjectAnchorSliders } = tokenControls(range);
  const input = Object.assign(new EventTarget(), { value: "0", closest: () => ({ appendChild() {} }) });
  feInjectAnchorSliders(null, { elements: { "texture.anchorX": input } });
  input.value = "3.15555555";
  input.dispatchEvent(new Event("input"));
  assert.equal(input.value, "3.15555555");
  assert.equal(input.step, "any");
  const wheel = shiftKey => input.dispatchEvent(Object.assign(new Event("wheel"), { deltaY: -1, shiftKey }));
  assert.equal(range.step, "0.001");
  range.value = "0";
  range.dispatchEvent(new Event("input"));
  assert.equal(input.value, "0");
  wheel(false);
  assert.equal(Number(input.value), 0.001);
  wheel(true);
  assert.equal(Number(input.value), 0.101);
});

test("a late texture load never repaints a newer token preview", async () => {
  const source = readFileSync(new URL("../scripts/fe-token-preview.js", import.meta.url), "utf8");
  const pending = {};
  const paints = [];
  const update = runInNewContext(`${source.match(/^async function feUpdateGridPreview\([\s\S]*?^\}/m)[0]}
    feUpdateGridPreview`, {
    _feTPResolveArt: data => data,
    feLoadImage: src => new Promise(resolve => { pending[src] = resolve; }),
    feRenderGridPreview: (panel, data) => paints.push(data.src),
  });
  const panel = { isConnected: true };
  const old = update(panel, { src: "old" });
  const fresh = update(panel, { src: "fresh" });
  pending.fresh();
  await fresh;
  pending.old();
  await old;
  assert.deepEqual(paints, ["fresh"]);
});

test("only world actor renames propagate to placed tokens across scenes", async () => {
  const writes = [];
  const gm = { id: "gm", isGM: true };
  Object.assign(game, {
    user: gm, users: { activeGM: gm }, settings: { get: () => true },
    scenes: [{ tokens: [{ id: "token", actorId: "same" }],
      updateEmbeddedDocuments: (type, data) => writes.push(data) }],
  });
  for (const extra of [{ inCompendium: true }, { isToken: true }, {}]) {
    await hooks.updateActor({ id: "same", name: "New", ...extra }, { name: "New" });
  }
  assert.deepEqual(writes, [[{ _id: "token", name: "New" }]]);
});
