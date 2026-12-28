import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

const hooks = {}, settings = {}, callbacks = {}, images = {};
let key;
globalThis.Hooks = { on(name, fn) { hooks[name] = fn; } };
globalThis.window = globalThis.document = { addEventListener() {} };
globalThis.foundry = { applications: {
  api: { HandlebarsApplicationMixin: Base => Base },
  hud: { BasePlaceableHUD: class { close() {} } },
  handlebars: { renderTemplate: async () => "<div></div>" },
} };
globalThis.game = {
  user: { isGM: true }, modules: new Map(),
  settings: {
    register(_, name, config) { callbacks[name] = config.onChange; settings[name] = config.default; },
    get: (_, name) => settings[name],
  },
  keybindings: { register(_, name, config) { key = config.onDown; } },
};
globalThis.Image = class {
  addEventListener(name, fn) { this[name] = fn; }
  set src(path) { images[path] = this; }
};
await import("../scripts/fe-image-hover.js");

test("concurrent token config render hooks insert only one set of art controls", async () => {
  let inserts = 0;
  const tab = {
    querySelector: selector => selector === ".fe-ih-specific-art" && inserts ? {} : null,
    appendChild(el) { el.parent.firstChild = null; inserts++; },
  };
  const form = {
    nodeType: 1, contains: el => el === tab,
    querySelector: selector => selector.includes("appearance") ? tab : null,
    ownerDocument: { createElement: () => ({
      set innerHTML(value) { this.firstChild = { parent: this }; },
    }) },
  };
  const app = { token: { getFlag() {} } };
  await Promise.all([hooks.renderTokenConfig(app, form), hooks.renderTokenApplication(app, form)]);
  assert.equal(inserts, 1);
});

test("enabling hover after initial render works, cancellation and late image loads stay local", async () => {
  const token = img => ({
    actor: { img, prototypeToken: {}, permission: 3 },
    document: { getFlag() {}, actorLink: true },
  });
  const tokens = { hover: token("old.png") };
  const container = { element: { isConnected: true, style: {}, querySelector: () => ({}) } };
  globalThis.canvas = { hud: container, tokens, activeLayer: tokens };
  hooks.init();
  settings.ihDelay = 0;
  settings.ihEnabled = false;
  callbacks.ihEnabled();
  hooks.renderHeadsUpDisplayContainer(container, container.element);
  assert.equal(container.feImageHover, undefined);
  settings.ihEnabled = true;
  callbacks.ihEnabled();
  await Promise.resolve();
  const hud = container.feImageHover;
  const paints = [];
  hud.bind = obj => { hud.object = obj; hud._updatePosition(); };
  hud._applyToCanvas = url => paints.push(url);
  key();
  key();
  await wait(5);
  assert.equal(hud.object, undefined);
  key();
  await wait(5);
  hooks.hoverToken(tokens.hover, false);
  tokens.hover = token("new.png");
  key();
  await wait(5);
  images["new.png"].load();
  images["old.png"].load();
  await Promise.resolve();
  assert.deepEqual(paints, ["new.png"]);
});
