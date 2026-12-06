import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as tick } from "node:timers/promises";

test("antimagic checks relevant movement and removes only its own condition", async () => {
  const hooks = new Map();
  globalThis.Hooks = {
    on(name, fn) { hooks.set(name, fn); return fn; },
    once(name, fn) { hooks.set(name, fn); },
    off(name) { hooks.delete(name); },
  };
  const feature = {name: "Susceptible", getFlag: () => true};
  function actor(items = []) {
    return {
      items, effects: [], documentName: "Actor", concentration: {items: new Set()},
      async createEmbeddedDocuments(_, [data]) {
        const effect = {id: "marked", getFlag: (scope, key) => data.flags[scope]?.[key]};
        this.effects.push(effect);
        return [effect];
      },
      async deleteEmbeddedDocuments(_, ids) { this.effects = this.effects.filter(e => !ids.includes(e.id)); },
    };
  }
  const scene = {id: "scene"};
  const target = {actor: actor([feature]), parent: scene};
  const caster = {actor: actor(), parent: scene};
  const other = {actor: actor(), parent: scene};
  scene.tokens = [target, caster, other];
  target.actor.effects.push({id: "unrelated", getFlag: () => undefined});
  let active = false, setting, distance = 10, calls = 0;
  const gm = {id: "gm"};
  globalThis.game = {system: {id: "dnd5e"}, user: gm, users: {activeGM: gm}, actors: scene.tokens.map(t => t.actor),
    scenes: [scene], settings: {get: () => active, register: (_m, _k, options) => { setting = options; }}};
  globalThis.canvas = {scene, ready: true};
  globalThis.MidiQOL = {computeDistance() { calls++; return distance; }};
  await import("../scripts/fe-antimagic-field.js");
  hooks.get("init")();
  hooks.get("canvasReady")();
  assert.equal(hooks.has("moveToken"), false);
  active = true;
  await setting.onChange(true);
  hooks.get("moveToken")(target);
  await tick(5);
  assert.equal(calls, 0);
  caster.actor.concentration.items.add({type: "spell", system: {identifier: "antimagic-field"}});
  hooks.get("createActiveEffect")({parent: caster.actor, statuses: new Set(["concentrating"])});
  await tick(5);
  assert.equal(target.actor.effects.length, 2);
  const before = calls;
  hooks.get("moveToken")(other);
  await tick(5);
  assert.equal(calls, before);
  distance = 11;
  hooks.get("moveToken")(target);
  await tick(5);
  assert.deepEqual(target.actor.effects.map(e => e.id), ["unrelated"]);
  scene.grid = {units: "m"};
  game.system.version = "6.1.2";
  globalThis.foundry = {utils: {isNewerVersion: () => false}};
  game.dnd5e = {utils: {convertLength: (value, from, options) => {
    assert.deepEqual([value, from, options], [10, "ft", {to: "m", legacy: false}]);
    return {value: 3, unit: "m"};
  }}};
  distance = 4;
  hooks.get("moveToken")(caster);
  await tick(5);
  assert.equal(target.actor.effects.length, 1);
  distance = 3;
  hooks.get("updateWall")({parent: scene});
  await tick(5);
  assert.equal(target.actor.effects.length, 2);
  distance = -1;
  hooks.get("updateWall")({parent: scene});
  await tick(5);
  assert.equal(target.actor.effects.length, 1);
  distance = 2;
  hooks.get("moveToken")(caster);
  await tick(5);
  assert.equal(target.actor.effects.length, 2);
  active = false;
  await setting.onChange(false);
  await tick(5);
  assert.equal(hooks.has("moveToken"), false);
  assert.deepEqual(target.actor.effects.map(e => e.id), ["unrelated"]);
});
