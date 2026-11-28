import { feFormat } from "./fe-i18n.js";
import { FE_FONT_SETTING_KEYS } from "./fe-settings-data.js";
import { MODULE_ID, S, FE_DEFAULTS, FE_GM_PRIORITY_OVERRIDES_KEY, FE_GM_PRIORITY_BACKUP_KEY, FE_WORLD_SETTINGS_KEY, FE_GM_PRIORITY_EXCLUDED_KEYS, FE_CORE_PRIORITY_OVERRIDES_KEY, FE_CORE_PRIORITY_BACKUP_KEY } from "./fe-constants.js";
import { feHasOwn, feValuesEqual } from "./fe-util.js";

// Infrastructure stores — module-namespace settings that hold OTHER settings'
// values. They must never themselves be GM-forced or captured per-world, or the
// enforcement/per-world machinery would recursively rewrite its own bookkeeping.
// FE_CORE_PRIORITY_BACKUP_KEY especially: it is client-scope like a normal
// preference, so without this list it WOULD be swept up by both, and forcing one
// player's core-setting backup onto everyone else would destroy the only record
// of their personal values.
const FE_INFRASTRUCTURE_KEYS = new Set([
  FE_GM_PRIORITY_OVERRIDES_KEY,
  FE_GM_PRIORITY_BACKUP_KEY,
  FE_WORLD_SETTINGS_KEY,
  FE_CORE_PRIORITY_OVERRIDES_KEY,
  FE_CORE_PRIORITY_BACKUP_KEY,
]);

// The vendored Tidy 5e Classic fork (tidy-classic/) registers ITS settings in our
// namespace, because tidy5e-sheet 14 still owns `tidy5e-sheet` and two modules cannot
// register the same `namespace.key`. They are therefore `female_edition` settings as far
// as Foundry is concerned, and both sweeps below take EVERY registered client-scope key —
// so without this guard the GM would force every player's sheet layout, tab order, pinned
// attributes and colour theme, and the per-world store would start shadowing them too.
// They are a third-party module's preferences, not female_edition features, and they have
// their own settings window; they stay personal.
const FE_TIDY_CLASSIC_KEY_PREFIX = "tidyClassic-";

function feIsTidyClassicSettingKey(key) {
  return String(key ?? "").startsWith(FE_TIDY_CLASSIC_KEY_PREFIX);
}

let feSyncingLocalGmPrioritySettings = false;
let feHydratingWorldSettings = false;

function feGetRegisteredSettingConfig(key) {
  try {
    return game?.settings?.settings?.get?.(`${MODULE_ID}.${String(key ?? "")}`) ?? null;
  } catch {
    return null;
  }
}

function feIsGmPriorityEnabled() {
  try {
    return !!game.settings.get(MODULE_ID, S.GM_PRIORITY_ENABLED);
  } catch {
    return true;
  }
}

function feIsGmPrioritySettingKey(key) {
  try {
    if (!key || FE_INFRASTRUCTURE_KEYS.has(key)) return false;
    if (feIsTidyClassicSettingKey(key)) return false;
    if (FE_GM_PRIORITY_EXCLUDED_KEYS.has(key)) return false;
    const cfg = feGetRegisteredSettingConfig(key);
    if (!cfg) return false;
    return String(cfg.scope ?? "") === "client";
  } catch {
    return false;
  }
}

function feGetGmPriorityOverrides() {
  try {
    const data = game.settings.get(MODULE_ID, FE_GM_PRIORITY_OVERRIDES_KEY);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return data;
  } catch {
    return {};
  }
}

// The backup store must be namespaced PER WORLD, exactly like FE_WORLD_SETTINGS_KEY —
// it is a client-scope store (localStorage, shared across every world on this
// browser/origin) recording each forced key's pre-force value. A player who plays
// several worlds on the same browser has this module force-enabled independently
// per world, and "the client's own pre-force value" for e.g. ceDx3rdPixelAccent can
// legitimately differ between them. The old flat `{key: value}` shape recorded
// whichever world happened to be active the FIRST time any world ever forced that
// key, then bled that single value into every OTHER world's per-world snapshot
// forever after via feSnapshotPerWorldSettings — a world could show a value the
// player never chose in it. Fixed by nesting the store `{ [worldId]: {key: value} }`
// like feWorldSettings, with a one-time best-effort migration of legacy flat data
// into the CURRENTLY active world's slice (as good a guess as the old code's
// implicit "whatever world was active" behavior, and self-heals once each world's
// keys are next synced/restored).
function feIsLegacyFlatGmPriorityBackup(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  return Object.values(raw).some((v) => v === null || typeof v !== "object" || Array.isArray(v));
}

let _feGmPriorityBackupMigrated = false;
async function feMigrateGmPriorityBackupToPerWorld() {
  if (_feGmPriorityBackupMigrated) return;
  _feGmPriorityBackupMigrated = true;
  try {
    const worldId = feGetWorldId();
    if (!worldId) return;
    await feWithStoreLock(async () => {
      const fresh = game.settings.get(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY);
      if (!feIsLegacyFlatGmPriorityBackup(fresh)) return;
      await game.settings.set(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY, { [worldId]: fresh });
    });
  } catch {
    /* best-effort */
  }
}

// Whole-store read, normalized to the nested per-world shape. Does not migrate
// (read-only); callers that write must re-derive from this so a pending legacy
// migration is never clobbered by a stale flat write.
function feGetGmPriorityBackupStoreRaw() {
  try {
    const data = game.settings.get(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    if (feIsLegacyFlatGmPriorityBackup(data)) {
      const worldId = feGetWorldId();
      return worldId ? { [worldId]: data } : {};
    }
    return data;
  } catch {
    return {};
  }
}

function feGetGmPriorityBackup() {
  try {
    const worldId = feGetWorldId();
    if (!worldId) return {};
    if (feIsLegacyFlatGmPriorityBackup(game.settings.get(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY))) {
      void feMigrateGmPriorityBackupToPerWorld();
    }
    const all = feGetGmPriorityBackupStoreRaw();
    const slice = all[worldId];
    return (slice && typeof slice === "object" && !Array.isArray(slice)) ? slice : {};
  } catch {
    return {};
  }
}

function feGetGmPriorityOverrideValue(key) {
  try {
    if (!feIsGmPrioritySettingKey(key)) return undefined;
    const overrides = feGetGmPriorityOverrides();
    if (!feHasOwn(overrides, key)) return undefined;
    return overrides[key];
  } catch {
    return undefined;
  }
}

function feHasGmPriorityOverride(key) {
  try {
    return feGetGmPriorityOverrideValue(key) !== undefined;
  } catch {
    return false;
  }
}

// Serialize read-modify-write of the shared object-valued stores (GM-priority
// overrides + backup). A single settings-menu save that changes N GM-priority
// keys fires N concurrent `clientSettingChanged` → feMirrorGmPrioritySetting
// calls (fe-chat-enhance.js, fire-and-forget via `void`), each doing an
// UNsynchronized read→merge→write of the SAME overrides object. They interleave
// — all read the same base, each merges only its own key — and last-writer-wins
// drops every OTHER key's new value, leaving its STALE override in the store;
// feSyncLocalGmPrioritySettings then forces local back to that stale override,
// reverting all-but-one of the saved changes (the "두 설정을 같이 저장하면 하나만
// 적용·저장, 다시 저장하면 됨" = saving two settings together applies only one — save again
// bug). Chaining each critical section onto one
// promise makes its read and write atomic w.r.t. the others. The lock is
// process-local (one client); cross-client propagation still goes through
// game.settings exactly as before.
let _feStoreWriteChain = Promise.resolve();
function feWithStoreLock(fn) {
  const run = _feStoreWriteChain.then(fn, fn);
  // Keep the chain alive past a rejection so one failure never stalls the queue,
  // and never let it surface as an unhandled rejection.
  _feStoreWriteChain = run.then(() => {}, () => {});
  return run;
}

async function feSetGmPriorityOverrides(partial = {}) {
  try {
    if (!game.user?.isGM) return false;
    return await feWithStoreLock(async () => {
      // Re-read INSIDE the lock so concurrent mirrors can't clobber each other.
      const current = foundry.utils.deepClone(feGetGmPriorityOverrides());
      let changed = false;
      for (const [key, value] of Object.entries(partial ?? {})) {
        if (!feIsGmPrioritySettingKey(key)) continue;
        if (feHasOwn(current, key) && feValuesEqual(current[key], value)) continue;
        current[key] = value;
        changed = true;
      }
      if (!changed) return false;
      await game.settings.set(MODULE_ID, FE_GM_PRIORITY_OVERRIDES_KEY, current);
      return true;
    });
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.GmPriority.feSetGmPriorityOverrides", { MODULE_ID: MODULE_ID }), err);
    return false;
  }
}

// Drop a single key from the per-client backup store. Returns true if removed.
// The backup key itself is excluded from both mirror and per-world capture, so
// this write triggers no further sync/capture churn (no re-entrancy wrap needed,
// mirroring how feSyncLocalGmPrioritySettings writes the backup outside the flag).
async function feClearGmPriorityBackupKey(key) {
  try {
    return await feWithStoreLock(async () => {
      const worldId = feGetWorldId();
      if (!worldId) return false;
      const all = feGetGmPriorityBackupStoreRaw();
      const slice = (all[worldId] && typeof all[worldId] === "object") ? all[worldId] : {};
      if (!feHasOwn(slice, key)) return false;
      const nextAll = foundry.utils.deepClone(all);
      const nextSlice = foundry.utils.deepClone(slice);
      delete nextSlice[key];
      nextAll[worldId] = nextSlice;
      await game.settings.set(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY, nextAll);
      return true;
    });
  } catch {
    return false;
  }
}

async function feMirrorGmPrioritySetting(key, value) {
  try {
    if (!game.user?.isGM) return false;
    if (!feIsGmPriorityEnabled()) return false;
    if (!feIsGmPrioritySettingKey(key)) return false;
    // A deliberate GM change makes any pre-force backup of this key obsolete: the
    // GM's own preference IS now `value`. A stale backup would (1) poison
    // feSnapshotPerWorldSettings (it records the backup over the current value, so
    // the change never reaches the per-world slice and reverts on reload) and
    // (2) make restore-on-disable revert to the old value. So drop it first.
    await feClearGmPriorityBackupKey(key);
    return await feSetGmPriorityOverrides({ [key]: value });
  } catch {
    return false;
  }
}

// Seed the override store from the GM's own local settings. Gated on enabled so
// the store is never populated while enforcement is OFF. By default only fills in
// keys that are still MISSING (steady-state seeding); pass { force: true } on the
// enable transition to overwrite every key from the GM's current local values, so
// re-enabling reflects whatever the GM changed while it was off.
async function feSeedGmPriorityOverridesFromLocal({ force = false } = {}) {
  try {
    if (!game.user?.isGM) return false;
    if (!feIsGmPriorityEnabled()) return false;
    const existing = feGetGmPriorityOverrides();
    const partial = {};
    for (const [fullKey] of game.settings.settings ?? []) {
      if (!String(fullKey).startsWith(`${MODULE_ID}.`)) continue;
      const key = String(fullKey).slice(MODULE_ID.length + 1);
      if (!feIsGmPrioritySettingKey(key)) continue;
      if (!force && feHasOwn(existing, key)) continue;
      partial[key] = game.settings.get(MODULE_ID, key);
    }
    if (!Object.keys(partial).length) return false;
    return await feSetGmPriorityOverrides(partial);
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.GmPriority.feSeedGmPriorityOverridesFromLocal", { MODULE_ID: MODULE_ID }), err);
    return false;
  }
}

// Apply the GM's override values into THIS client's local game.settings. Gated on
// enabled — when "GM 설정 전역 강제" (GM global setting enforcement) is OFF this is a no-op,
// so nothing is ever
// forced while the feature is disabled. Before overwriting a key for the first
// time, the client's own pre-force value is recorded in the backup store so it can
// be restored verbatim when enforcement is later turned off.
async function feSyncLocalGmPrioritySettings({ keys = null, ownGmUpdate = false } = {}) {
  try {
    if (!feIsGmPriorityEnabled()) return false;
    const overrides = feGetGmPriorityOverrides();
    const wanted = Array.isArray(keys)
      ? keys.filter((key) => feIsGmPrioritySettingKey(key) && feHasOwn(overrides, key))
      : Object.keys(overrides).filter((key) => feIsGmPrioritySettingKey(key));
    if (!wanted.length) return false;

    const backup = feGetGmPriorityBackup();
    const newBackupEntries = {}; // keys recorded for the first time this call

    feSyncingLocalGmPrioritySettings = true;
    let changed = false;
    try {
      for (const key of wanted) {
        // The GM publishes these values together from the font form. An echo
        // from an earlier general-priority write must not undo that selection.
        if (ownGmUpdate && FE_FONT_SETTING_KEYS.has(key)) continue;
        const target = overrides[key];
        let current;
        try {
          current = game.settings.get(MODULE_ID, key);
        } catch {
          continue;
        }
        if (feValuesEqual(current, target)) continue;
        // Record the client's own value before the first overwrite of this key.
        if (!feHasOwn(backup, key)) newBackupEntries[key] = current;
        await game.settings.set(MODULE_ID, key, target);
        changed = true;
      }
    } finally {
      feSyncingLocalGmPrioritySettings = false;
    }

    if (Object.keys(newBackupEntries).length) {
      try {
        // Locked read-modify-MERGE: re-read the live backup inside the lock and
        // add only keys not already present, so a concurrent feClearGmPriorityBackupKey
        // (from a mirror) is never clobbered by a stale whole-object write. Merges into
        // THIS WORLD's slice only — the other worlds' slices in the same store must be
        // left untouched, or restoring here would blow away their own backups.
        await feWithStoreLock(async () => {
          const worldId = feGetWorldId();
          if (!worldId) return;
          const all = foundry.utils.deepClone(feGetGmPriorityBackupStoreRaw());
          const cur = (all[worldId] && typeof all[worldId] === "object") ? foundry.utils.deepClone(all[worldId]) : {};
          let merged = false;
          for (const [k, v] of Object.entries(newBackupEntries)) {
            if (!feHasOwn(cur, k)) { cur[k] = v; merged = true; }
          }
          if (merged) {
            all[worldId] = cur;
            await game.settings.set(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY, all);
          }
        });
      } catch {
        /* backup is best-effort; a failure only weakens restore, not safety */
      }
    }
    return changed;
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.GmPriority.feSyncLocalGmPrioritySettings", { MODULE_ID: MODULE_ID }), err);
    return false;
  }
}

// Restore each backed-up key to the client's own pre-force value and clear the
// backup. Runs on every client when enforcement is turned OFF, so disabling the
// feature leaves nothing forced behind. Safe to call when the backup is empty.
async function feRestoreLocalGmPrioritySettings() {
  try {
    const backup = feGetGmPriorityBackup();
    const keys = Object.keys(backup);
    if (!keys.length) return false;

    feSyncingLocalGmPrioritySettings = true;
    try {
      for (const key of keys) {
        const target = backup[key];
        let current;
        try {
          current = game.settings.get(MODULE_ID, key);
        } catch {
          continue;
        }
        if (feValuesEqual(current, target)) continue;
        try {
          await game.settings.set(MODULE_ID, key, target);
        } catch {
          /* skip unsettable key */
        }
      }
    } finally {
      feSyncingLocalGmPrioritySettings = false;
    }

    try {
      // Clear only THIS world's slice — other worlds on the same browser keep
      // their own backups untouched.
      await feWithStoreLock(async () => {
        const worldId = feGetWorldId();
        if (!worldId) return;
        const all = foundry.utils.deepClone(feGetGmPriorityBackupStoreRaw());
        if (feHasOwn(all, worldId)) {
          delete all[worldId];
          await game.settings.set(MODULE_ID, FE_GM_PRIORITY_BACKUP_KEY, all);
        }
      });
    } catch {
      /* no-op */
    }
    return true;
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.GmPriority.feRestoreLocalGmPrioritySettings", { MODULE_ID: MODULE_ID }), err);
    return false;
  }
}

// =====================================================================
// Per-world settings
//
// Client settings live in localStorage per browser origin (no world id), so
// they are shared across every world on the server. We re-namespace them by
// world id in a single client-scope Object (FE_WORLD_SETTINGS_KEY):
//   { [worldId]: { [settingKey]: value } }
//
// On world load we hydrate game.settings from this world's slice (or seed the
// slice from the current values on first visit, so a world inherits whatever
// the user already had). On settings-menu save we capture the current values
// back into this world's slice. The map itself and GM-priority overrides are
// never stored per-world.
// =====================================================================

function feGetWorldId() {
  try {
    return String(game?.world?.id ?? "");
  } catch {
    return "";
  }
}

// A setting participates in per-world storage when it is a client-scope
// female_edition setting that is not one of the infrastructure stores.
function feIsPerWorldSettingKey(key) {
  try {
    if (!key || FE_INFRASTRUCTURE_KEYS.has(key)) return false;
    if (feIsTidyClassicSettingKey(key)) return false;
    const cfg = feGetRegisteredSettingConfig(key);
    if (!cfg) return false;
    return String(cfg.scope ?? "") === "client";
  } catch {
    return false;
  }
}

function feGetAllWorldSettings() {
  try {
    const data = game.settings.get(MODULE_ID, FE_WORLD_SETTINGS_KEY);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return data;
  } catch {
    return {};
  }
}

// Snapshot the current local values of every per-world key. For keys currently
// being GM-forced (present in the backup store) the player's OWN pre-force value is
// recorded instead of the forced one, so the per-world store always reflects the
// player's real preference and never re-introduces a forced value on the next
// hydrate (which would otherwise survive a restore).
function feSnapshotPerWorldSettings() {
  const snap = {};
  const backup = feGetGmPriorityBackup();
  try {
    for (const [fullKey] of game.settings.settings ?? []) {
      if (!String(fullKey).startsWith(`${MODULE_ID}.`)) continue;
      const key = String(fullKey).slice(MODULE_ID.length + 1);
      if (!feIsPerWorldSettingKey(key)) continue;
      if (feHasOwn(backup, key)) {
        snap[key] = backup[key];
        continue;
      }
      try {
        snap[key] = game.settings.get(MODULE_ID, key);
      } catch {
        /* skip */
      }
    }
  } catch {
    /* no-op */
  }
  return snap;
}

// Reserved top-level key inside FE_WORLD_SETTINGS_KEY recording the world id whose
// values currently sit in this browser's localStorage. Real world ids are slugs and
// never start with "__", so this never collides with a per-world slice.
const FE_WORLD_ACTIVE_KEY = "__activeWorld";

// Persist the current values into this world's slice of the store.
async function feCaptureWorldSettings() {
  try {
    if (feHydratingWorldSettings) return false;
    const worldId = feGetWorldId();
    if (!worldId) return false;
    const all = foundry.utils.deepClone(feGetAllWorldSettings());
    all[worldId] = feSnapshotPerWorldSettings();
    all[FE_WORLD_ACTIVE_KEY] = worldId; // localStorage now holds THIS world's values
    await game.settings.set(MODULE_ID, FE_WORLD_SETTINGS_KEY, all);
    return true;
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.GmPriority.feCaptureWorldSettings", { MODULE_ID: MODULE_ID }), err);
    return false;
  }
}

// On world load: apply this world's saved slice into local game.settings.
// First visit (no slice yet) seeds the slice from the current values, so the
// world adopts whatever the user already had configured.
//
// ANTI-REVERT DEFENSE: client settings live in localStorage per browser ORIGIN
// without a world id, so after a normal SAME-world reload localStorage already
// holds this world's latest values. Blindly applying the stored slice there can
// only REVERT a save whose capture was missed (the long-standing recurrence). We
// track the last active world (FE_WORLD_ACTIVE_KEY): only a genuine WORLD SWITCH
// (localStorage holds a different world's values) applies the slice; a same-world
// reload never overwrites game.settings and instead self-heals the slice from the
// current values, so a missed capture can never cause a revert.
async function feHydrateWorldSettings() {
  const worldId = feGetWorldId();
  if (!worldId) return false;
  feHydratingWorldSettings = true;
  try {
    const all = foundry.utils.deepClone(feGetAllWorldSettings());
    const slice = all[worldId];
    const activeWorld = typeof all[FE_WORLD_ACTIVE_KEY] === "string" ? all[FE_WORLD_ACTIVE_KEY] : null;
    // No active marker yet = a store written before this defense existed (or the very
    // first run). Trust localStorage rather than risk a one-time revert by applying a
    // possibly-stale legacy slice; the marker is written below so later loads are exact.
    const sameWorld = activeWorld === null || activeWorld === worldId;

    // First visit to this world on this browser — seed the slice, touch nothing.
    if (!slice || typeof slice !== "object") {
      all[worldId] = feSnapshotPerWorldSettings();
      all[FE_WORLD_ACTIVE_KEY] = worldId;
      await game.settings.set(MODULE_ID, FE_WORLD_SETTINGS_KEY, all);
      return false;
    }

    // Same world as last load → localStorage IS this world's latest. Never apply
    // (that could only revert). Self-heal the slice from current so it can't drift.
    if (sameWorld) {
      all[worldId] = feSnapshotPerWorldSettings();
      all[FE_WORLD_ACTIVE_KEY] = worldId;
      await game.settings.set(MODULE_ID, FE_WORLD_SETTINGS_KEY, all);
      return false;
    }

    // Genuine world switch — restore THIS world's slice (the real purpose of
    // per-world storage). Apply only keys whose stored value differs.
    let changed = false;
    for (const [key, target] of Object.entries(slice)) {
      if (!feIsPerWorldSettingKey(key)) continue;
      let current;
      try {
        current = game.settings.get(MODULE_ID, key);
      } catch {
        continue;
      }
      if (feValuesEqual(current, target)) continue;
      await game.settings.set(MODULE_ID, key, target);
      changed = true;
    }
    all[FE_WORLD_ACTIVE_KEY] = worldId;
    await game.settings.set(MODULE_ID, FE_WORLD_SETTINGS_KEY, all);
    return changed;
  } catch (err) {
    console.warn(feFormat("FE.Diagnostics.GmPriority.feHydrateWorldSettings", { MODULE_ID: MODULE_ID }), err);
    return false;
  } finally {
    feHydratingWorldSettings = false;
  }
}

function feFireChatUiUpdated(payload = null) {
  Hooks.callAll(`${MODULE_ID}.chatUiUpdated`, payload);
}

function feSetting(key) {
  try {
    // The GM never reads its OWN override — the override store is only the
    // propagation vehicle that forces values onto players, and it is seeded
    // FROM the GM's local settings, so for the GM it is redundant with
    // game.settings in steady state. Critically, it is updated by the mirror
    // in the `clientSettingChanged` hook, which core fires strictly AFTER a
    // setting's own `onChange` (client-settings.mjs: storage write → onChange
    // → clientSettingChanged). If the GM read the override here, every
    // onChange handler (which resolves values through feSetting) would apply
    // the PRE-update override value — making the GM's own saves take visible
    // effect one save late. Reading game.settings directly (already written
    // before onChange) keeps the GM's effects in sync with the saved value.
    if (!game.user?.isGM && FE_FONT_SETTING_KEYS.has(key)) {
      const fonts = game.settings.get(MODULE_ID, S.GM_FONT_SETTINGS);
      if (fonts?.enabled && feHasOwn(fonts, key)) return fonts[key];
    }
    if (!game.user?.isGM && feIsGmPriorityEnabled()) {
      const override = feGetGmPriorityOverrideValue(key);
      if (override !== undefined) return override;
    }
  } catch {
    /* no-op */
  }
  try {
    return game.settings.get(MODULE_ID, key);
  } catch {
    return FE_DEFAULTS[key];
  }
}

export {
  feSyncingLocalGmPrioritySettings,
  feGetRegisteredSettingConfig,
  feIsGmPriorityEnabled,
  feIsGmPrioritySettingKey,
  feGetGmPriorityOverrides,
  feGetGmPriorityBackup,
  feGetGmPriorityOverrideValue,
  feHasGmPriorityOverride,
  feSetGmPriorityOverrides,
  feMirrorGmPrioritySetting,
  feSeedGmPriorityOverridesFromLocal,
  feSyncLocalGmPrioritySettings,
  feRestoreLocalGmPrioritySettings,
  feIsPerWorldSettingKey,
  feGetAllWorldSettings,
  feCaptureWorldSettings,
  feHydrateWorldSettings,
  feFireChatUiUpdated,
  feSetting,
};
