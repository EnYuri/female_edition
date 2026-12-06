import { S, feRegisterSetting } from "./fe-settings-data.js";

const namespace = "world"; // Existing NPC feature and effect flags are world data.
const marker = "susceptibilityScene";
const spell = "antimagic-field";
const movementHooks = [];
const casters = new Set();
const susceptible = new Map();
const pending = new Set();
let scene;
let timer;
let running = false;

function controllingGM() {
  return canvas.ready && game.users.activeGM?.id === game.user.id;
}

function enabled() {
  return game.settings.get("female_edition", S.ANTIMAGIC_FIELD)
    && typeof globalThis.MidiQOL?.computeDistance === "function";
}

function effects(actor, sceneId) {
  return actor.effects.filter(e => e.getFlag(namespace, marker) === sceneId);
}

function rangeInSceneUnits() {
  const units = scene.grid?.units || "ft";
  if (units === "ft") return 10;
  const convert = game.dnd5e.utils.convertLength;
  if (foundry.utils.isNewerVersion("6.1.0", game.system.version)) return convert(10, "ft", units);
  return convert(10, "ft", {to: units, legacy: false}).value;
}

async function reconcile(actor) {
  const sceneId = scene.id;
  const applied = effects(actor, sceneId);
  const tokens = susceptible.get(actor);
  const feature = tokens?.size && actor.items.find(i => i.getFlag(namespace, "antimagicSusceptibility"));
  const range = feature && casters.size ? rangeInSceneUnits() : 0;
  const inside = feature && Array.from(tokens).some(target => Array.from(casters).some(source => {
    const distance = globalThis.MidiQOL.computeDistance(target, source, {wallsBlock: true, includeCover: false, includeElevation: true});
    return Number.isFinite(distance) && distance >= 0 && distance <= range;
  }));
  if (inside && !applied.length) {
    const created = await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: feature.name, img: feature.img, origin: feature.uuid, type: "base",
      statuses: ["incapacitated"], flags: {world: {susceptibilityScene: sceneId}},
    }]);
    if (!enabled() && created.length && controllingGM()) {
      await actor.deleteEmbeddedDocuments("ActiveEffect", created.map(e => e.id));
    }
  } else if (!inside && applied.length) {
    await actor.deleteEmbeddedDocuments("ActiveEffect", applied.map(e => e.id));
  }
}

async function flush() {
  timer = undefined;
  if (running) return;
  running = true;
  try {
    while (pending.size && controllingGM() && scene === canvas.scene) {
      const [actor] = pending;
      pending.delete(actor);
      try { await reconcile(actor); }
      catch (error) { console.error("female_edition | Antimagic susceptibility", actor.uuid, error); }
    }
  } finally { running = false; }
}

function queue(actor) {
  pending.add(actor);
  if (!running && timer === undefined) timer = setTimeout(flush, 0);
}

function rebuild() {
  if (!controllingGM() || scene !== canvas.scene) return;
  for (const actor of susceptible.keys()) queue(actor);
  susceptible.clear();
  casters.clear();
  for (const token of scene.tokens) {
    const actor = token.actor;
    if (!actor) continue;
    if (Array.from(actor.concentration?.items ?? []).some(i => i.type === "spell" && i.system.identifier === spell)) casters.add(token);
    if (actor.items.some(i => i.getFlag(namespace, "antimagicSusceptibility"))) {
      if (!susceptible.has(actor)) susceptible.set(actor, new Set());
      susceptible.get(actor).add(token);
      queue(actor);
    }
  }
}

function moved(token) {
  if (token.parent !== scene || !controllingGM() || !casters.size) return;
  if (casters.has(token)) {
    for (const actor of susceptible.keys()) queue(actor);
  } else if (susceptible.has(token.actor)) queue(token.actor);
}

function configure() {
  for (const [hook, id] of movementHooks.splice(0)) Hooks.off(hook, id);
  clearTimeout(timer);
  timer = undefined;
  pending.clear();
  casters.clear();
  susceptible.clear();
  scene = canvas.scene;
  if (!scene || !controllingGM()) return;
  // Recover tagged effects after reload, a GM change or disabling the option.
  for (const actor of new Set([...game.actors, ...scene.tokens.map(t => t.actor).filter(Boolean)])) {
    if (effects(actor, scene.id).length) queue(actor);
  }
  if (!enabled()) return;
  const on = (hook, callback) => movementHooks.push([hook, Hooks.on(hook, callback)]);
  for (const hook of ["createToken", "deleteToken"]) on(hook, token => {
    if (token.parent === scene) rebuild();
  });
  // Opening a door can change the result while both tokens remain stationary.
  for (const hook of ["createWall", "updateWall", "deleteWall"]) on(hook, wall => {
    if (wall.parent === scene && casters.size) for (const actor of susceptible.keys()) queue(actor);
  });
  on("moveToken", moved);
  on("updateToken", (token, changes) => {
    if (token.parent !== scene) return;
    if ("actorId" in changes || "actorLink" in changes) rebuild();
    else if (["x", "y", "elevation", "width", "height"].some(k => k in changes)) moved(token);
  });
  for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
    on(hook, (effect, changes) => {
      if (effect.parent?.documentName !== "Actor") return;
      if (effect.statuses.has("concentrating") || effect.getFlag("dnd5e", "item")
        || (hook === "updateActiveEffect" && changes?.statuses)) rebuild();
    });
  }
  for (const hook of ["createItem", "updateItem", "deleteItem"]) on(hook, (item, changes) => {
    if (item.parent?.documentName !== "Actor") return;
    if (item.system.identifier === spell || item.getFlag(namespace, "antimagicSusceptibility")
      || (hook === "updateItem" && (changes?.flags?.world || changes?.system?.identifier !== undefined))) rebuild();
  });
  rebuild();
}

Hooks.once("init", () => {
  if (game.system.id !== "dnd5e") return;
  feRegisterSetting(S.ANTIMAGIC_FIELD, async value => {
    configure();
    if (value || !controllingGM()) return;
    // A linked actor can retain a marker from a different scene.
    const actors = new Set(game.actors);
    for (const other of game.scenes) {
      for (const token of other.tokens) if (!token.actorLink && token.actor) actors.add(token.actor);
    }
    for (const actor of actors) {
      if (enabled() || !controllingGM()) return;
      const stale = actor.effects.filter(e => {
        const id = e.getFlag(namespace, marker);
        return id && id !== scene.id;
      });
      if (stale.length) await actor.deleteEmbeddedDocuments("ActiveEffect", stale.map(e => e.id));
    }
  });
  for (const hook of ["canvasReady", "ready", "userConnected"]) Hooks.on(hook, configure);
  Hooks.on("updateUser", (_user, changes) => { if ("role" in changes) configure(); });
});
