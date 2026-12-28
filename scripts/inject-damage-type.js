import { feRegisterSetting } from "./fe-settings-data.js";
import { FE_DAMAGE_TYPES, feCreateDamageType, feDamageLabel } from "./fe-damage-types.js";
import { fePreserveUnlistedTraits } from "./fe-trait-preservation.js";
// inject-damage-type.js — Custom dnd5e damage types with user-configurable names.
// Guarded by CONFIG?.DND5E presence.

const _MOD = "female_edition";

const _DMG_TABLES = [
  "damageTypes",
  "damageResistanceTypes",
  "damageImmunityTypes",
  "damageVulnerabilityTypes",
];

// Midi builds these labels once at ready. Refresh only its exact cached
// text for our own type. The duration ID and any third-party wording stay put.
function _syncDurationLabel(key, previous, label) {
  try {
    const durations = game.modules?.get("dae")?.api?.daeSpecialDurations?.();
    const id = `isDamaged.${key}`;
    if (typeof durations?.[id] !== "string") return;
    const prefix = `${game.i18n.localize("dae.isDamaged")}: `;
    if (durations[id] === prefix + previous) durations[id] = prefix + label;
  } catch {
    // An older DAE installation may not expose a writable duration table.
  }
}

Hooks.once("init", () => {
  const config = CONFIG?.DND5E;
  if (!config) return;

  // dnd5e 6.1 reuses damageResistanceTypes for special rules such as falling.
  // calculateDamage calls filter.check on every entry in that table.
  const specialTable = config.traits?.dr?.special?.configKey;
  const tables = _DMG_TABLES.filter(name => name !== specialTable)
    .map(name => config[name]).filter(table => table && typeof table === "object");

  feRegisterSetting("injectCustomDamageTypes");

  const enabled = game.settings.get(_MOD, "injectCustomDamageTypes");
  if (!enabled) {
    fePreserveUnlistedTraits(["dr", "di", "dv"], FE_DAMAGE_TYPES.map(t => t.key), "damageTypes");
  }
  for (const { key, idx, icon, setting } of FE_DAMAGE_TYPES) {
    // dnd5e re-sorts the table at i18nInit but keeps the entries. Only rename
    // the object we registered, even if another module uses the same key.
    const entry = feCreateDamageType(key, String(idx), icon);
    const setLabel = value => {
      const previous = entry.label;
      entry.label = feDamageLabel(value, idx);
      if (entry.label !== previous && config.damageTypes?.[key] === entry) {
        _syncDurationLabel(key, previous, entry.label);
      }
    };
    feRegisterSetting(setting, setLabel);
    // If the primary ID is taken, don't create a conflicting legacy trait.
    if (!enabled || config.damageTypes?.[key]) continue;
    setLabel(game.settings.get(_MOD, setting));

    for (const table of tables) {
      if (table[key]) continue; // never overwrite an existing registration
      table[key] = entry;
    }
  }
});
