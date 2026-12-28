// Shared by registration and the settings form. Slot numbers are stored
// world settings, so they must stay paired with their original type IDs.
export const FE_DAMAGE_TYPES = [
  { key: "female_poison",      idx: 1, icon: "systems/dnd5e/icons/svg/statuses/bloodied.svg"  },
  { key: "female_psychic",     idx: 2, icon: "systems/dnd5e/icons/svg/statuses/cursed.svg"    },
  { key: "female_bludgeoning", idx: 3, icon: "systems/dnd5e/icons/svg/statuses/grappled.svg"  },
  { key: "female_thunder",     idx: 4, icon: "systems/dnd5e/icons/svg/statuses/stunned.svg"   },
  { key: "female_lightning",   idx: 5, icon: "systems/dnd5e/icons/svg/statuses/paralyzed.svg" },
  { key: "female_force",       idx: 6, icon: "systems/dnd5e/icons/svg/statuses/charmed.svg"   },
  { key: "female_radiant",     idx: 7, icon: "systems/dnd5e/icons/svg/cleric.svg"             },
  { key: "female_fire",        idx: 8, icon: "systems/dnd5e/icons/svg/sorcerer.svg"           },
].map(entry => ({ ...entry, setting: `dmgCustom${entry.idx}` }));

export function feDamageLabel(value, idx) {
  return (value ?? "").trim() || String(idx);
}

// dnd5e sorts the registry in place or rebuilds it with the same entries.
// A replacement under the same ID belongs to its new provider.
const registeredSlots = new WeakMap();
export function feCreateDamageType(key, label, icon) {
  const entry = { label, icon };
  registeredSlots.set(entry, key);
  return entry;
}

// Midi looks up exact type IDs first, then case-insensitive damage and
// healing labels. Validate the proposed batch so exchanging two names works.
export function feDamageLabelConflict(edits, read, config) {
  const enabling = edits.injectCustomDamageTypes === true;
  if (!enabling && !FE_DAMAGE_TYPES.some(t => Object.hasOwn(edits, t.setting))) return;
  if (!(edits.injectCustomDamageTypes ?? read("injectCustomDamageTypes"))) return;

  const slots = FE_DAMAGE_TYPES.filter(({ key }) => {
    const entry = config?.damageTypes?.[key];
    return !entry || registeredSlots.get(entry) === key;
  }).map(({ key, idx, setting }) => {
    const label = feDamageLabel(edits[setting] ?? read(setting), idx);
    return { key, idx, setting, label, folded: label.toLowerCase() };
  });
  const external = [
    ...Object.entries(config?.damageTypes ?? {}).filter(([id]) => !slots.some(t => t.key === id)),
    ...Object.entries(config?.healingTypes ?? {}),
  ];
  for (const slot of slots) {
    // Existing duplicates must not prevent saving unrelated preferences.
    if (!enabling && !Object.hasOwn(edits, slot.setting)) continue;
    const other = slots.find(t => t !== slot && (t.folded === slot.folded || t.key === slot.label));
    if (other) return { slot, other };
    if (external.some(([id, type]) => id === slot.label
      || (typeof type?.label === "string" && type.label.trim().toLowerCase() === slot.folded))) {
      return { slot };
    }
  }
}
