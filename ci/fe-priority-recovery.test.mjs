import test from "node:test";
import assert from "node:assert/strict";
import { feSyncLocalGmPrioritySettings, feRestoreLocalGmPrioritySettings,
  feCaptureWorldSettings, feHydrateWorldSettings } from "../scripts/fe-gm-priority.js";
import { feSyncLocalCoreSettings, feRestoreLocalCoreSettings } from "../scripts/fe-core-priority.js";
import { S, FE_GM_PRIORITY_BACKUP_KEY, FE_GM_PRIORITY_OVERRIDES_KEY,
  FE_CORE_PRIORITY_BACKUP_KEY, FE_CORE_PRIORITY_OVERRIDES_KEY, FE_WORLD_SETTINGS_KEY } from "../scripts/fe-settings-data.js";

test("a failed read cannot replace the saved settings of this or another world", async t => {
  const oldGame = globalThis.game, oldFoundry = globalThis.foundry;
  t.after(() => { globalThis.game = oldGame; globalThis.foundry = oldFoundry; });
  const key = S.MERGE_ENABLED;
  const original = { __activeWorld: "table", table: { [key]: false }, other: { [key]: false } };
  const values = { [FE_WORLD_SETTINGS_KEY]: original, [FE_GM_PRIORITY_BACKUP_KEY]: {}, [key]: true };
  let failKey, writes = 0;
  globalThis.foundry = { utils: { deepClone: structuredClone } };
  globalThis.game = { world: { id: "table" }, settings: {
    settings: new Map([["female_edition." + key, { scope: "client" }]]),
    get: (_, name) => {
      if (name === failKey) throw Error("simulated read failure");
      return values[name];
    },
    set: async (_, name, value) => { writes++; values[name] = value; },
  } };
  for (failKey of [FE_WORLD_SETTINGS_KEY, FE_GM_PRIORITY_BACKUP_KEY, key]) {
    assert.equal(await feCaptureWorldSettings(), false);
    await feHydrateWorldSettings();
    assert.equal(writes, 0);
    assert.equal(values[FE_WORLD_SETTINGS_KEY], original);
  }
  failKey = undefined;
  assert.equal(await feCaptureWorldSettings(), true);
  assert.deepEqual(values[FE_WORLD_SETTINGS_KEY], { ...original, table: { [key]: true } });
});

for (const [namespace, enabled, backup, overrides, sync, restore] of [
  ["female_edition", S.GM_PRIORITY_ENABLED, FE_GM_PRIORITY_BACKUP_KEY, FE_GM_PRIORITY_OVERRIDES_KEY,
    feSyncLocalGmPrioritySettings, feRestoreLocalGmPrioritySettings],
  ["core", S.CORE_PRIORITY_ENABLED, FE_CORE_PRIORITY_BACKUP_KEY, FE_CORE_PRIORITY_OVERRIDES_KEY,
    feSyncLocalCoreSettings, feRestoreLocalCoreSettings],
]) {
  test(namespace + " priority keeps originals across partial writes, failed restores and retries", async t => {
    const perWorld = namespace === "female_edition";
    const originalStore = perWorld ? { other: { a: 9 } } : {};
    const values = { [enabled]: true, [backup]: originalStore, [overrides]: { a: 1, b: 2 }, a: 3, b: 4 };
    const slice = () => perWorld ? values[backup].world : values[backup];
    let failKey = backup;
    const oldGame = globalThis.game, oldFoundry = globalThis.foundry;
    t.after(() => { globalThis.game = oldGame; globalThis.foundry = oldFoundry; });
    globalThis.foundry = { utils: { deepClone: structuredClone } };
    globalThis.game = { world: { id: "world" }, settings: {
      settings: new Map(["a", "b"].map(k => [namespace + "." + k, { scope: "client", config: true }])),
      get: (_, key) => values[key],
      set: async (_, key, value) => {
        if (key === failKey) throw Error("simulated storage failure");
        values[key] = structuredClone(value);
      },
    } };
    await sync();
    assert.deepEqual([values.a, values.b], [3, 4], "failed backup cannot force a value");
    failKey = "a";
    assert.equal(await sync(), true, "the second key can still be applied");
    assert.deepEqual([values.a, values.b], [3, 2]);
    assert.deepEqual(slice(), { a: 3, b: 4 });
    failKey = undefined;
    await sync();
    assert.deepEqual([values.a, values.b], [1, 2]);
    values[enabled] = false;
    failKey = "a";
    await restore();
    assert.deepEqual([values.a, values.b], [1, 4]);
    assert.deepEqual(slice(), { a: 3 });
    failKey = undefined;
    await Promise.all([restore(), restore()]);
    assert.deepEqual([values.a, values.b], [3, 4]);
    assert.deepEqual(values[backup], originalStore);
  });
}
