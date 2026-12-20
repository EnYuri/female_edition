import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import Handlebars from "handlebars";

// Drive the real sheet actions and canvas listeners without connecting to a world.
const hooks = new Map();
globalThis.Hooks = {
  once() {},
  on(key, fn) {
    if (!hooks.has(key)) hooks.set(key, []);
    hooks.get(key).push(fn);
  },
};
const fire = (key, ...args) => hooks.get(key).forEach(fn => fn(...args));
const api = { HandlebarsApplicationMixin: Base => Base, DialogV2: {} };
globalThis.foundry = {
  abstract: { TypeDataModel: class {} },
  applications: { api, sheets: { ActorSheetV2: class {} } },
  canvas: { containers: { PreciseText: class {
    constructor(text, style) { Object.assign(this, { text, style, visible: true }); }
    position = { set() {} };
    anchor = { set() {} };
    destroy() {}
  } } },
  utils: {
    deepClone: structuredClone,
    randomID: () => "copy-id",
    mergeObject: (obj, changes) => ({ ...obj, ...changes }),
    getProperty: (obj, path) => path.split(".").reduce((v, k) => v?.[k], obj),
  },
};
globalThis.CONFIG = { canvasTextStyle: { clone: () => ({}) } };
await import("../scripts/fe-screen-panel.js");
const { ScreenPanelSheet } = await import("../scripts/fe-screen-panel-sheet.js");
const { fePanelFace } = await import("../scripts/fe-screen-panel-data.js");

function board() {
  const listeners = {};
  globalThis.window = {
    addEventListener(name, fn) { listeners[name] = fn; },
    removeEventListener(name) { delete listeners[name]; },
  };
  globalThis.document = { getElementById: () => null };
  const actor = {
    id: "panel", type: "female_edition.screenPanel", testUserPermission: () => true,
    system: { faces: [{ name: "A", img: "A.webp", width: 100, height: 100, overlays: [{ text: "A" }] }] },
  };
  const flag = { actorId: actor.id, currentFace: 0 };
  const doc = {
    id: "placement", documentName: "Tile", getFlag: () => flag, x: 0, y: 0, width: 100, height: 100,
    texture: { fit: "fill", src: "A.webp" }, updateSource(data) { Object.assign(this, data); },
  };
  const tile = {
    document: doc, visible: true, texture: { width: 100, height: 100 },
    mesh: { visible: true, position: { x: 0, y: 0, set(x, y) { Object.assign(this, { x, y }); } } },
  };
  globalThis.game = {
    user: { isGM: false }, users: { activeGM: null }, actors: new Map([[actor.id, actor]]), scenes: [],
    settings: { get: (_, k) => k !== "ceScreenPanelGridSnap" },
    i18n: { localize: k => k, format: k => k },
  };
  globalThis.canvas = {
    ready: true, app: { view: window }, tiles: { placeables: [tile] }, tokens: { placeables: [] },
    primary: { addChild() {} }, canvasCoordinatesFromClient: point => point,
  };
  fire("canvasReady");
  const pointer = (name, x) => listeners[name]({
    button: 0, clientX: x, clientY: 20, preventDefault() {}, stopImmediatePropagation() {},
  });
  return { actor, tile, doc, flag, pointer };
}

test("bar edits preserve the latest full panel array and leave ordinary actor paths alone", async () => {
  const { actor, tile, pointer } = board();
  const original = [{ name: "HP", value: "10", max: "20" }, { name: "MP", value: "4", max: "5" }];
  actor.system.customAttributes = original;
  const writes = [];
  actor.update = data => writes.push(data);
  const bar = { _feIsBar: true, position: { x: 0, y: 0 }, _feBarW: 80, _feBarH: 40,
    _feLinkedActor: actor, _feAttr: "system.customAttributes.0.value", _feValue: 10 };
  tile._fePanelOverlays = [bar];
  api.DialogV2.prompt = ({ ok }) => {
    original[1].value = "3";
    return ok.callback({}, { form: { elements: { value: { value: "0" } } } });
  };
  pointer("pointerdown", 10);
  await nextTurn();
  assert.deepEqual(writes[0], { "system.customAttributes": [{ ...original[0], value: "0" }, original[1]] });
  assert.equal(original[0].value, "10");
  bar._feAttr = "system.hp.value";
  bar._feLinkedActor = { ...actor, type: "character" };
  pointer("pointerdown", 10);
  await nextTurn();
  assert.deepEqual(writes[1], { "system.hp.value": 0 });
});

test("clearing face art keeps every overlay input available to automatic form submission", () => {
  const hbs = Handlebars.create();
  hbs.registerHelper({ localize: key => key, checked: () => "", eq: (a, b) => a === b });
  const render = hbs.compile(readFileSync(new URL("../templates/screen-panel-sheet.hbs", import.meta.url), "utf8"));
  const inputs = img => {
    const face = { index: 0, img, overlays: [{ index: 0, text: "HP" }, { index: 1, text: "MP" }] };
    const html = render({ fe: { editable: true, faceCount: 1, faces: [face] } });
    return html.match(/name="system\.faces\.0\.overlays\.[^"]+"/g);
  };
  assert.equal(inputs("A.webp").length, 36);
  assert.deepEqual(inputs(""), inputs("A.webp"));
});

test("hidden and disabled placements keep their overlays hidden across actor-driven rebuilds", () => {
  for (const kind of ["Tile", "Token"]) {
    const { actor, doc, tile, flag } = board();
    doc.documentName = kind;
    fire("draw" + kind, tile);
    const visible = () => tile._fePanelOverlays[0].visible;
    assert.equal(visible(), true);
    doc.hidden = true;
    fire("refresh" + kind, tile);
    assert.equal(visible(), false);
    game.user.isGM = true;
    fire("refresh" + kind, tile);
    assert.equal(visible(), true);
    game.user.isGM = doc.hidden = false;
    tile.mesh.visible = false;
    fire("refresh" + kind, tile);
    assert.equal(visible(), false);
    tile.mesh.visible = true;
    actor.testUserPermission = () => false;
    flag.disabled = true;
    fire("refresh" + kind, tile);
    assert.equal(visible(), false);
    fire("updateActor", actor, { system: { customAttributes: [] } });
    assert.equal(visible(), false);
    flag.disabled = false;
    tile.visible = tile.mesh.visible = true; // core refreshVisibility runs before our hook
    fire("refresh" + kind, tile);
    assert.equal(visible(), true);
  }
});

test("face IDs follow reorders, copies and removals across scenes even with identical art", async () => {
  const { actor, flag, doc, tile } = board();
  actor.system.faces.push({ ...actor.system.faces[0], name: "B", overlays: [{ text: "B" }] });
  actor.system.defaultFace = 1;
  const tokenFlag = { ...flag, currentFace: 1, locked: true };
  const token = { ...doc, id: "token", documentName: "Token", getFlag: () => tokenFlag };
  const scene = placement => ({
    tiles: placement === doc ? [doc] : [], tokens: placement === token ? [token] : [],
    async updateEmbeddedDocuments(type, [patch]) {
      assert.equal(type, placement.documentName);
      assert.equal(patch._id, placement.id);
      await nextTurn();
      for (const key of ["currentFace", "faceId"]) {
        placement.getFlag()[key] = patch["flags.female_edition.panel." + key];
      }
    },
  });
  game.scenes = [scene(doc), scene(token)];
  game.user = game.users.activeGM = { isGM: true };
  actor.update = patch => {
    if (!patch["system.faces"]) return;
    actor.system.faces = patch["system.faces"];
    actor.system.defaultFace = patch["system.defaultFace"] ?? actor.system.defaultFace;
    fire("updateActor", actor, { system: { faces: actor.system.faces } });
  };
  const sheet = new ScreenPanelSheet();
  sheet.document = actor;
  const run = async (name, index) => {
    await ScreenPanelSheet.DEFAULT_OPTIONS.actions[name].call(sheet, {}, { dataset: { index } });
    await nextTurn();
  };
  await run("feMoveFaceUp", 1);
  assert.deepEqual([flag.currentFace, tokenFlag.currentFace, actor.system.defaultFace], [1, 0, 0]);
  assert.equal(tile._fePanelOverlays[0].text, "A");
  assert.equal(fePanelFace(actor, { currentFace: 1 }).name, "B", "offline legacy placement");
  await run("feDuplicateFace", 0);
  assert.equal(flag.currentFace, 2);
  assert.equal(actor.system.faces[1].faceId, "copy-id");
  assert.notEqual(actor.system.faces[1].faceId, tokenFlag.faceId);
  await run("feRemoveFace", 0);
  assert.deepEqual([flag.currentFace, tokenFlag.currentFace, tokenFlag.faceId], [1, 0, "copy-id"]);
  assert.equal(tokenFlag.locked, true);
  await run("feRemoveFace", 1);
  assert.deepEqual([flag.currentFace, flag.faceId], [0, "copy-id"]);
});

test("the final hover position wins and a pending tooltip cannot reappear after leaving", async t => {
  const { actor, pointer, doc, tile } = board();
  actor.system.faces[0].description = "hello";
  let active = false;
  let added = false;
  const tooltip = {
    style: {}, classList: { add() { active = true; }, remove() { active = false; } },
  };
  document.createElement = () => tooltip;
  document.body = { appendChild() { added = true; } };
  document.getElementById = id => added && id === "fe-sp-tooltip" ? tooltip : null;
  t.mock.method(performance, "now", () => 1000);
  const wait = () => new Promise(resolve => setTimeout(resolve, 45));
  pointer("mousemove", 150);
  pointer("mousemove", 90);
  pointer("mousemove", 80);
  assert.equal(active, false);
  await wait();
  assert.equal(active, true);
  assert.equal(tooltip.style.left, "94px");
  pointer("mousemove", 110);
  await wait();
  assert.equal(active, false);
  pointer("mousemove", 90);
  pointer("mouseleave", 90);
  await wait();
  assert.equal(active, false);
  pointer("mousemove", 90);
  assert.equal(active, true);
  doc.hidden = true;
  fire("refreshTile", tile);
  assert.equal(active, false, "hiding a stationary player's panel also hides its tooltip");
  doc.hidden = false;
  pointer("mousemove", 150);
  pointer("mousemove", 90);
  fire("canvasTearDown");
  await wait();
  assert.equal(active, false);
});

test("a player drag rolls back if no GM is available at release, even after a disconnect", () => {
  for (const connected of [false, true]) {
    const { pointer, doc, tile } = board();
    const warnings = [];
    globalThis.ui = { notifications: { warn: key => warnings.push(key) } };
    game.users.activeGM = connected ? {} : null;
    pointer("pointerdown", 20);
    pointer("pointermove", 70);
    assert.equal(tile.mesh.position.x, 50);
    game.users.activeGM = null;
    pointer("pointerup", 70);
    assert.deepEqual(warnings, ["FESP.Menu.NoGM"]);
    assert.equal(doc.x, 0);
    assert.equal(tile.mesh.position.x, 0);
  }
});

test("an online player keeps the drag preview and relays the destination to the GM", () => {
  const { pointer, doc, tile } = board();
  game.users.activeGM = {};
  const messages = [];
  game.socket = { emit: (_, message) => messages.push(message) };
  pointer("pointerdown", 20);
  pointer("pointermove", 70);
  pointer("pointerup", 70);
  assert.equal(doc.x, 50);
  assert.equal(tile.mesh.position.x, 50);
  assert.equal(messages[0].type, "panelMove");
  assert.equal(messages[0].x, 50);
});

test("the GM persists a drag against the original document position", async () => {
  const { pointer, doc, tile } = board();
  game.user = game.users.activeGM = { isGM: true };
  doc.parent = { id: "scene", tiles: new Map([[doc.id, doc]]) };
  game.scenes = new Map([[doc.parent.id, doc.parent]]);
  const writes = [];
  doc.update = change => writes.push({ originalX: doc.x, change });
  pointer("pointerdown", 20);
  pointer("pointermove", 70);
  pointer("pointerup", 70);
  await nextTurn();
  assert.equal(tile.mesh.position.x, 50);
  assert.deepEqual(writes, [{ originalX: 0, change: { x: 50, y: 0 } }]);
});
