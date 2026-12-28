import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

// This test file runs in its own Node process. Exercise the module's registered
// hooks, exported placement API and sheet actions with in-memory scene documents.
const hooks = new Map();
globalThis.Hooks = {
  once() {},
  on(name, fn) { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn); },
};
const api = { HandlebarsApplicationMixin: Base => Base, DialogV2: {} };
globalThis.foundry = {
  abstract: { TypeDataModel: class {} }, canvas: { containers: { PreciseText: class {} } },
  applications: { api, sheets: { ActorSheetV2: class {} } },
  utils: { deepClone: structuredClone, randomID: () => "new-face", mergeObject: (base, data) => ({ ...base, ...data }) },
};
const gm = { isGM: true };
globalThis.game = {
  user: gm, users: { activeGM: gm }, actors: new Map(), scenes: [],
  i18n: { format: key => key, localize: key => key },
  settings: { get: (_module, key) => key !== "ceScreenPanelGridSnap" },
};
globalThis.canvas = { stage: { pivot: { x: 100, y: 100 } } };
const images = new Map();
globalThis.Image = class { set src(path) { images.set(path, this); } };
const { feScreenPanelPlaceOnScene } = await import("../scripts/fe-screen-panel.js");
const { ScreenPanelSheet } = await import("../scripts/fe-screen-panel-sheet.js");
const panel = faces => ({
  id: "panel", type: "female_edition.screenPanel", system: { faces },
  testUserPermission: () => true,
  async update(data) { if (data["system.faces"]) this.system.faces = data["system.faces"]; },
});
const action = (sheet, name, dataset) => ScreenPanelSheet.DEFAULT_OPTIONS.actions[name].call(sheet, {}, { dataset });

test("updating or deleting a compendium copy leaves world placements intact", async () => {
  const world = panel([{ img: "world", width: 100, height: 100 }]);
  const packed = { ...panel([{ img: "copy" }]), inCompendium: true };
  const place = { id: "board", texture: { src: "world" }, getFlag: () => ({ actorId: world.id }) };
  const writes = [];
  const previous = { scenes: game.scenes, ui: globalThis.ui };
  try {
    globalThis.ui = { notifications: {} };
    game.scenes = [{
      tiles: [place], tokens: [],
      updateEmbeddedDocuments: (...args) => writes.push(args),
      deleteEmbeddedDocuments: (...args) => writes.push(args),
    }];
    hooks.get("updateActor")[0](packed, { system: packed.system });
    hooks.get("deleteActor")[0](packed);
    await nextTurn();
    assert.deepEqual(writes, []);
    hooks.get("deleteActor")[0](world);
    await nextTurn();
    assert.deepEqual(writes, [["Tile", ["board"]]]);
  } finally {
    game.scenes = previous.scenes;
    globalThis.ui = previous.ui;
  }
});

test("legacy migration preserves edits, deleted faces, and manual sizes during image load", async () => {
  const actor = panel([{ img: "legacy", width: 0, height: 0 }, { img: "deleted", width: 300, height: 200 }]);
  hooks.get("createActor")[0](actor);
  actor.system.faces = [
    { img: "manual", width: 50, height: 75 },
    { img: "legacy", width: 0, height: 0, name: "edited", overlays: [{ text: "new" }] },
  ];
  Object.assign(images.get("legacy"), { naturalWidth: 200, naturalHeight: 100 }).onload();
  await nextTurn();
  assert.deepEqual(actor.system.faces, [
    { img: "manual", width: 50, height: 75 },
    { img: "legacy", width: 400, height: 200, name: "edited", overlays: [{ text: "new" }] },
  ]);
});

test("placement waits only for legacy artwork and never carries drop coordinates to another scene", async () => {
  const actor = panel([{ img: "slow", width: 0, height: 0 }]);
  const created = [];
  const scene = { id: "one", grid: { size: 100 }, createEmbeddedDocuments: async (_type, docs) => created.push(...docs) };
  canvas.scene = scene;
  game.scenes = new Map([[scene.id, scene]]);
  game.actors.set(actor.id, actor);
  const pending = feScreenPanelPlaceOnScene(actor, { x: 30, y: 50 });
  canvas.scene = { ...scene, id: "two" };
  images.get("slow").onerror();
  await pending;
  assert.deepEqual(created, []);
  canvas.scene = scene;
  actor.system.faces[0] = { img: "authored", width: 100, height: 100 };
  actor.system.tokenize = true;
  actor.getTokenDocument = async data => ({ toObject: () => data });
  await feScreenPanelPlaceOnScene(actor, { x: 100, y: 100 });
  assert.equal(images.has("authored"), false);
  const [token] = created;
  assert.deepEqual([token.x, token.y, token.width, token.height], [50, 50, 1, 1]);
  assert.equal(token.flags.female_edition.panel.gridSnap, false);
  assert.equal(token.flags.female_edition.panel.faceId, "legacy-0");
  const doc = { ...token, documentName: "Token", parent: scene, getFlag: () => token.flags.female_edition.panel,
    updateSource(data) { Object.assign(this, data); } };
  actor.system.faces[0].width = 150;
  hooks.get("drawToken")[0]({ document: doc });
  assert.equal(doc.width, 1.5);
  delete token.flags.female_edition.panel.gridSnap;
  doc.width = 1;
  hooks.get("drawToken")[0]({ document: doc });
  assert.equal(doc.width, 2, "old placements retain the integer-size fallback");
});

test("a failed image load leaves the legacy face eligible for a later migration", async () => {
  const actor = panel([{ img: "temporarily-offline", width: 0, height: 0 }]);
  const migrate = () => hooks.get("createActor")[0](actor);
  migrate();
  images.get("temporarily-offline").onerror();
  await nextTurn();
  assert.equal(actor.system.faces[0].height, 0);
  migrate();
  Object.assign(images.get("temporarily-offline"), { naturalWidth: 100, naturalHeight: 25 }).onload();
  await nextTurn();
  assert.equal(actor.system.faces[0].height, 100);
});

test("face edits refresh remote scene images, including clears and edits made during a write", async () => {
  const actor = panel([{ img: "new", width: 100, height: 100 }]);
  const place = id => ({ id, texture: { src: "old" }, getFlag: () => ({ actorId: actor.id }) });
  const tile = place("tile"), token = place("token");
  const writes = [];
  const scene = (kind, doc) => ({
    tiles: kind === "Tile" ? [doc] : [], tokens: kind === "Token" ? [doc] : [],
    async updateEmbeddedDocuments(type, [change]) {
      await nextTurn();
      assert.equal(type, kind);
      assert.equal(change._id, doc.id);
      doc.texture.src = change["texture.src"];
      writes.push(doc.texture.src);
    },
  });
  game.scenes = [scene("Tile", tile), scene("Token", token)];
  const edit = () => hooks.get("updateActor")[0](actor, { system: { faces: actor.system.faces } });
  edit();
  actor.system.faces[0].img = "";
  edit();
  for (let i = 0; i < 3; i++) await nextTurn();
  assert.deepEqual(writes, ["new", "new", "", ""]);
  assert.deepEqual([tile.texture.src, token.texture.src], ["", ""]);
});

test("detached token editors follow a moved face and never write to a deleted face's successor", async () => {
  const sheet = new ScreenPanelSheet();
  sheet.document = panel([{ name: "one" }, { name: "two" }]);
  sheet.isEditable = true;
  sheet.render = () => {};
  let commit;
  foundry.applications.sheets.PrototypeTokenConfig = class {
    constructor(options) { commit = options.feCommit; }
    render() {}
  };
  foundry.data = { PrototypeToken: class {} };
  await action(sheet, "feEditFaceToken", { index: 0 });
  await action(sheet, "feMoveFaceDown", { index: 0 });
  await commit({ name: "pinned" });
  assert.deepEqual(sheet.document.system.faces.map(face => face.token), [undefined, { name: "pinned" }]);
  await action(sheet, "feRemoveFace", { index: 1 });
  await action(sheet, "feAddFace", {});
  await commit({ name: "stale" });
  assert.equal(sheet.document.system.faces[1].token, undefined);
});

test("overlay bars retain zero as the upper end of a negative range", async () => {
  const sheet = new ScreenPanelSheet();
  sheet.document = panel([{ overlays: [{ x: 0.25, text: "HP", bar: true }] }]);
  api.DialogV2.prompt = ({ ok }) => ok.callback({}, { form: { elements: {
    bar: { checked: true }, barMin: { value: "-10" }, barMax: { value: "0", valueAsNumber: 0 },
  } } });
  await action(sheet, "feEditOverlay", { faceIndex: 0, overlayIndex: 0 });
  const [ov] = sheet.document.system.faces[0].overlays;
  assert.deepEqual([ov.bar, ov.barMin, ov.barMax, ov.x, ov.text], [true, -10, 0, 0.25, "HP"]);
});

test("recopying linked attributes preserves face edits made while the actor resolves", async () => {
  const sheet = new ScreenPanelSheet();
  sheet.document = panel([{ name: "one", linkedActorUuid: "Actor.foo" }, { name: "two" }]);
  let resolveActor;
  globalThis.fromUuid = () => new Promise(resolve => { resolveActor = resolve; });
  const pending = action(sheet, "feRecopyFaceAttrs", {});
  await action(sheet, "feMoveFaceDown", { index: 0 });
  sheet.document.system.faces[1].overlays = [{ text: "edited" }];
  resolveActor({}); // An actor with no trackable attributes yields an empty snapshot.
  await pending;
  assert.deepEqual(sheet.document.system.faces, [
    { name: "two", faceId: "legacy-1" },
    { name: "one", faceId: "legacy-0", linkedActorUuid: "Actor.foo", overlays: [{ text: "edited" }], attributes: [] },
  ]);
});
