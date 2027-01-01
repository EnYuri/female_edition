import { feRegisterSetting } from "./fe-settings-data.js";
import { feFormat, feLocalize } from "./fe-i18n.js";
import { fePreserveUnlistedTraits } from "./fe-trait-preservation.js";
/**
 * Custom condition injections for dnd5e.
 *
 * We register into CONFIG.DND5E.conditionTypes so dnd5e can build the corresponding
 * Active Effect & HUD integration (v5+ behavior).
 *
 * dnd5e owns CONFIG.statusEffects. Keep the name of its HUD copy in sync.
 *
 * Cross-version note (v13 + v14):
 *   v14 migrated EffectChangeData#mode (numeric enum) → #type (string enum).
 *   We emit BOTH on each change: v14 reads `type`, v13 reads `mode` and ignores
 *   the unknown extra key.
 *
 *   The `type` strings MUST match CONST.ACTIVE_EFFECT_CHANGE_TYPES exactly, which
 *   is lowercase ("override", not "OVERRIDE"). An unrecognized type is NOT an
 *   error — core treats arbitrary type strings as system/module-defined and falls
 *   through to the custom handler, so a wrong-case type makes the change silently
 *   do nothing. Emitting `type` also SUPPRESSES core's own mode→type migration
 *   (BaseActiveEffect.migrateData only fills `type` in when absent), so there is
 *   no safety net behind a wrong value here.
 *
 * Cross-version note (dnd5e 5.x + 6.0):
 *   dnd5e 6.0 moved the movement speeds into a `speeds` sub-object:
 *   `system.attributes.movement.walk` -> `system.attributes.movement.speeds.walk`.
 *   Measured on 6.0.1: BOTH keys still drive the value, because `MovementField._shim`
 *   leaves a setter on the old name — but that setter logs a deprecation and is slated
 *   for removal in dnd5e 7.0, at which point the old key silently stops doing anything.
 *   `feMovementKey` therefore probes the SCHEMA (the thing that actually decides), never
 *   `game.system.version`.
 */

// Keys mirror the (deprecated since v14) CONST.ACTIVE_EFFECT_MODES numeric enum,
// which v13 still requires; values mirror CONST.ACTIVE_EFFECT_CHANGE_TYPES.
const FE_AE_MODE_TO_TYPE = Object.freeze({
  0: "custom",
  1: "multiply",
  2: "add",
  3: "downgrade",
  4: "upgrade",
  5: "override",
});

const FE_AE_MODE_OVERRIDE = 5;

const FE_COND_MATING_ID = "condfemalemating";
const FE_COND_MARK_ID = "mark";
const FE_CONDITION_IDS = [FE_COND_MATING_ID, FE_COND_MARK_ID];
const FE_COND_MATING_FALLBACK_LABEL = "00";

// The world preference can be blank. ActiveEffect.name cannot be blank,
// so use the neutral marker only on the runtime definition and HUD copy.
function feCondMatingLabel(value) {
  return (value ?? "").trim() || FE_COND_MATING_FALLBACK_LABEL;
}

function feFindStatus(statuses, id) {
  return Array.isArray(statuses)
    ? statuses.find(status => status?.id === id)
    : statuses?.[id];
}

function feHasConditionDefinition(id) {
  return CONFIG.DND5E.conditionTypes[id] || feFindStatus(CONFIG.DND5E.statusEffects, id)
    || feFindStatus(CONFIG.statusEffects, id);
}

// Actor.toggleStatusEffect rejects an unregistered ID even for removal.
// Only allow the actor's own single-status, static dnd5e HUD effect.
function feRemovableCondition(actor, id) {
  if (!actor?.isOwner || feHasConditionDefinition(id)) return;
  const effectId = game.dnd5e?.utils?.staticID?.(`dnd5e${id}`);
  if (!effectId) return;
  const effect = actor.effects.get(effectId);
  if (effect?.parent !== actor || effect.type !== "condition" || effect.system?.type !== id
    || effect.flags?.dnd5e?.dependentOn || effect._source?.origin || effect.system.origin
    || effect.statuses.size !== 1 || !effect.statuses.has(id)
    || !effect.canUserModify(game.user, "delete")) return;
  return effect;
}

function feRenderConditionRemoval(hud, html) {
  const palette = (html?.querySelector ? html : html?.[0])?.querySelector(".status-effects");
  if (!palette) return;
  for (const button of palette.querySelectorAll(".fe-remove-condition")) button.remove();
  const actor = hud.actor;
  for (const id of FE_CONDITION_IDS) {
    const effect = feRemovableCondition(actor, id);
    if (!effect) continue;
    const name = feLocalize(id === FE_COND_MARK_ID ? "MYCOND.Mark" : "MYCOND.CondFemaleMating");
    const button = palette.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "effect-control active fe-remove-condition";
    button.dataset.tooltipText = feFormat("MYCOND.Remove", { name });
    button.setAttribute("aria-label", button.dataset.tooltipText);
    const icon = palette.ownerDocument.createElement("img");
    icon.src = effect.img;
    icon.alt = "";
    button.append(icon);
    button.addEventListener("click", async event => {
      event.preventDefault();
      event.stopPropagation();
      if (button.disabled || hud.actor !== actor || feRemovableCondition(actor, id) !== effect) return;
      button.disabled = true;
      try {
        await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
        if (hud.rendered && hud.actor === actor) await hud.render();
      } catch (error) {
        console.error("female_edition | Failed to remove condition", error);
        ui.notifications.error("MYCOND.RemoveFailed", { localize: true });
      } finally {
        button.disabled = false;
      }
    });
    palette.append(button);
  }
}

function feBuildAEChange(key, modeNumber, value, priority = 20) {
  const type = FE_AE_MODE_TO_TYPE[modeNumber] ?? "override";
  return { key, mode: modeNumber, type, value, priority };
}

/**
 * The Active Effect change key for one movement speed, spelled for the running dnd5e.
 *
 * The probe is the actor schema itself: on 6.0 `attributes.movement.speeds` is a real
 * field and on 5.x it does not exist, so the first one that resolves is the right one.
 * Falls back to the 5.x spelling if the data models are not reachable, which is the
 * behaviour this module had before 6.0 existed.
 */
function feMovementKey(type) {
  // `dnd5e.dataModels.actor.NPCData.schema` is a static built at class-definition time, so
  // it is populated before ANY init hook — unlike `CONFIG.Actor.dataModels`, which dnd5e
  // fills from its own `init` listener and would make this depend on hook order. The
  // CONFIG path is kept only as a fallback.
  const schema =
    globalThis.dnd5e?.dataModels?.actor?.NPCData?.schema ??
    CONFIG?.Actor?.dataModels?.npc?.schema;
  const modern = schema?.getField?.("attributes.movement.speeds");
  return modern
    ? `system.attributes.movement.speeds.${type}`
    : `system.attributes.movement.${type}`;
}

// Stored item effects keep their original changes even after a condition
// definition changes. Translate only our obsolete keys at application time.
function feInstallLegacyConditionKeys(condition) {
  if (!game.modules.get("midi-qol")?.active || typeof globalThis.libWrapper?.register !== "function") return;
  const aliases = new Map();
  for (const { key } of condition.changes) {
    const oldKey = key.replace(".movement.speeds.", ".movement.")
      .replace(".disadvantage.save.", ".disadvantage.ability.save.");
    if (oldKey !== key) aliases.set(oldKey, key);
  }
  if (!aliases.size) return;

  // Midi requires libWrapper. v14 applies a copied change via a static method,
  // v13 calls apply on the individual ActiveEffect.
  const modern = typeof CONFIG.ActiveEffect?.documentClass?.applyChange === "function";
  if (!modern && typeof CONFIG.ActiveEffect?.documentClass?.prototype?.apply !== "function") return;
  const method = modern ? "applyChange" : "prototype.apply";
  globalThis.libWrapper.register("female_edition", `CONFIG.ActiveEffect.documentClass.${method}`,
    function (wrapped, actor, change, ...args) {
      const key = aliases.get(change.key);
      if (key) {
        const effect = modern ? change.effect : this;
        if (effect?.statuses?.has?.(FE_COND_MATING_ID)) {
          const changes = effect.system?.changes ?? effect.changes;
          if (!changes?.some(c => c.key === key)) change = { ...change, key };
        }
      }
      return wrapped(actor, change, ...args);
    }, "WRAPPER");
}

// DAE 14.6.11 enumerates the indices of dnd5e's movement keys when building actor AE suggestions.
Hooks.on("dae.modifyBaseValues", (_actorType, baseValues) => {
  if (game.system.id !== "dnd5e") return;
  const path = "system.attributes.movement.speeds";
  const speeds = baseValues?.[path]?.[0]?.initialKeys;
  if (!Array.isArray(speeds)) return;

  for (const [index, speed] of speeds.entries()) {
    const indexedKey = `${path}.${index}`;
    if (!Object.hasOwn(baseValues, indexedKey)) continue;
    baseValues[`${path}.${speed}`] ??= baseValues[indexedKey];
    delete baseValues[indexedKey];
  }
});

function feBuildConditions() {
  const mkOverride = (key, value) => feBuildAEChange(key, FE_AE_MODE_OVERRIDE, value, 20);
  // midi-qol renamed the save flags in 13.0.38 and removed the aliases in 13.0.49.
  const midiVersion = game.modules.get("midi-qol")?.version;
  const saveFlag = midiVersion && foundry.utils.isNewerVersion("13.0.38", midiVersion)
    ? "flags.midi-qol.disadvantage.ability.save"
    : "flags.midi-qol.disadvantage.save";

  return [
    {
      id: FE_COND_MATING_ID,
      name: feCondMatingLabel(game.settings.get("female_edition", "condMatingName")),
      img: "systems/dnd5e/icons/svg/statuses/charmed.svg",
      statuses: [FE_COND_MATING_ID],
      changes: [
        mkOverride(feMovementKey("walk"), 0),
        mkOverride(feMovementKey("fly"), 0),
        mkOverride(feMovementKey("swim"), 0),
        mkOverride(feMovementKey("climb"), 0),
        mkOverride(feMovementKey("burrow"), 0),
        mkOverride("flags.midi-qol.disadvantage.attack.all", 1),
        ...["int", "wis", "cha"].map(ability => mkOverride(`${saveFlag}.${ability}`, 1)),
      ]
    },
    {
      // Simple marking condition (no mechanical effects)
      id: FE_COND_MARK_ID,
      name: "MYCOND.Mark",
      img: "systems/dnd5e/icons/svg/statuses/marked.svg",
      statuses: [FE_COND_MARK_ID],
      changes: []
    }
  ];
}

Hooks.once("init", () => {
  let condition;
  let hudStatus;
  feRegisterSetting("injectCustomConditions");
  feRegisterSetting("condMatingName", value => {
    if (!condition || CONFIG.DND5E?.conditionTypes?.[FE_COND_MATING_ID] !== condition) return;
    condition.name = feCondMatingLabel(value);
    if (!hudStatus || feFindStatus(CONFIG.statusEffects, FE_COND_MATING_ID) !== hudStatus) return;
    hudStatus.name = condition.name;
    const hud = globalThis.canvas?.hud?.token;
    if (hud?.rendered) hud.render();
  });

  const types = CONFIG?.DND5E?.conditionTypes;
  if (!types) return;
  if (!game.settings.get("female_edition", "injectCustomConditions")) {
    fePreserveUnlistedTraits(["ci"], FE_CONDITION_IDS, "conditionTypes");
    Hooks.on("renderTokenHUD", feRenderConditionRemoval);
    return;
  }

  for (const c of feBuildConditions()) {
    // Avoid clobbering an existing system/module condition with the same id.
    if (feHasConditionDefinition(c.id)) continue;
    const { id, ...entry } = c;
    types[id] = entry;
    if (id === FE_COND_MATING_ID) condition = entry;
  }
  if (!condition) return;
  // Zero speeds alone don't suspend Dodge or explicit travel speeds. Let
  // dnd5e check the status (including condition immunity) for those rules.
  const noMovement = CONFIG.DND5E.conditionEffects?.noMovement;
  if (Array.isArray(noMovement)) {
    if (!noMovement.includes(FE_COND_MATING_ID)) noMovement.push(FE_COND_MATING_ID);
  } else noMovement?.add?.(FE_COND_MATING_ID);
  try {
    feInstallLegacyConditionKeys(condition);
  } catch (error) {
    console.warn("female_edition | Could not install legacy condition key compatibility", error);
  }
  // dnd5e deep-clones the definition after init. Retain only that copy so
  // later replacements by other modules never receive our label updates.
  Hooks.once("ready", () => {
    const status = feFindStatus(CONFIG.statusEffects, FE_COND_MATING_ID);
    if (status?.img === condition.img && status.name === condition.name) hudStatus = status;
  });
});
