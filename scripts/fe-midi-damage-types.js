function feMidiRollType(roll) {
  return String(roll?.options?.["midi-qol"]?.rollType ?? "");
}

function feMidiDamageType(roll) {
  const options = roll?.options;
  // Multiple choices on one roll are alternatives, unlike separate damage
  // rolls combined in one total. Only the selected type is authoritative.
  const type = options?.type ?? (options?.types?.length === 1 ? options.types[0] : "");
  return typeof type === "string" ? type.trim() : "";
}

function feMidiDamageConfig(type) {
  if (!type) return null;
  return CONFIG?.DND5E?.damageTypes?.[type]
    ?? CONFIG?.DND5E?.healingTypes?.[type]
    ?? null;
}

function feMidiSettings() {
  const midi = game.modules?.get("midi-qol");
  if (midi?.active === false || typeof midi?.api?.configSettings !== "function") return null;
  return midi.api.configSettings();
}

function feMidiContentVisible(message) {
  if (message?.isContentVisible === false || message?.visible === false) return false;
  return !message?.blind || !!game.user?.isGM;
}

// A roll may still be present on the document after Midi masks its HTML
// for this viewer. Respect the same boundary on the deferred and export passes.
function feMidiDamageVisible(message) {
  if (!feMidiContentVisible(message)) return false;
  if (game.user?.isGM) return true;
  if (message?.flags?.["midi-qol"]?.obscureRoll) return false;
  if (!message?.author?.isGM) return true;
  // A missing setting on an active or removed version cannot grant visibility.
  const display = feMidiSettings()?.gmDamageDisplay;
  return display === "full" || display === "totalOnly";
}

export function feHasRestorableMidiDamageTypes(message) {
  try {
    const rolls = Array.isArray(message?.rolls) ? message.rolls : [];
    return rolls.some((roll) => {
      const type = feMidiDamageType(roll);
      return !!feMidiDamageConfig(type)?.icon;
    }) && feMidiDamageVisible(message);
  } catch {
    return false;
  }
}

function feMidiExpectedRollType(element) {
  if (element?.classList?.contains?.("midi-bonus-damage-roll")) return "bonusDamage";
  if (element?.classList?.contains?.("midi-other-damage-roll")) return "otherDamage";
  return "defaultDamage";
}

function feMidiDamageGroups(rolls, elements) {
  // Keep even untyped rolls and already-rendered totals in their original
  // slots. Dropping either shifts a later icon onto the wrong total.
  const groups = new Map();
  const untagged = [];
  for (const roll of rolls) {
    const role = feMidiRollType(roll);
    if (!role) {
      if (roll?.class === "DamageRoll" || roll?.constructor?.name === "DamageRoll"
        || feMidiDamageConfig(feMidiDamageType(roll)) || roll?.options?.types?.length) untagged.push(roll);
      continue;
    }
    if (!groups.has(role)) groups.set(role, []);
    groups.get(role).push(roll);
  }
  const targets = new Map();
  for (const element of elements) {
    // Linked summaries carry a different message's rolls and visibility.
    if (element.closest?.(".card-summary[data-message-id], .midi-qol-linked-message[data-message-id]")) continue;
    const role = feMidiExpectedRollType(element);
    // Very old cards have no rollType. Never borrow a tagged roll from a
    // different section, even when the expected section has no usable icon.
    const source = groups.get(role) ?? untagged;
    if (!targets.has(source)) targets.set(source, []);
    targets.get(source).push(element);
  }
  return targets;
}

function feAppendDamageIcons(total, rolls) {
  const types = [...new Set(rolls.map(feMidiDamageType))].filter(t => feMidiDamageConfig(t)?.icon);
  if (!types.length) return 0;
  const doc = total.ownerDocument;
  const group = types.length > 1 ? doc.createElement("div") : null;
  if (group) group.className = "midi-damage-icons";
  for (const type of types) {
    const config = feMidiDamageConfig(type);
    const icon = doc.createElement("dnd5e-icon");
    icon.className = "midi-damage-type-icon";
    icon.setAttribute("src", config.icon);
    const label = game?.i18n?.localize?.(config.label) ?? config.label ?? type;
    icon.setAttribute("aria-label", String(label));
    icon.setAttribute("data-tooltip", String(label));
    icon.dataset.feRestoredDamageType = type;
    (group ?? total).appendChild(icon);
  }
  if (group) total.appendChild(group);
  return types.length;
}

/**
 * Restore damage-type icons on midi-qol cards saved before midi-qol 13.0.55.
 *
 * Those messages retain authoritative DamageRoll options but their stored HTML
 * predates `.midi-damage-type-icon`. New cards already carry the icon and are
 * left untouched.
 */
export function feRestoreMidiDamageTypeIcons(message, root) {
  try {
    if (!root?.querySelectorAll || !CONFIG?.DND5E) return 0;

    const rolls = Array.isArray(message?.rolls) ? message.rolls : [];
    if (!rolls.length) return 0;
    const elements = root.querySelectorAll(
      ".midi-damage-roll, .midi-bonus-damage-roll, .midi-other-damage-roll",
    );
    if (!elements.length || !feMidiDamageVisible(message)) return 0;
    let restored = 0;
    for (const [source, targets] of feMidiDamageGroups(rolls, elements)) {
      // One total aggregates the section. Multiple totals require a 1:1
      // match, otherwise there is no reliable way to reconstruct the split.
      if (targets.length > 1 && source.length !== targets.length) continue;
      for (const [i, element] of targets.entries()) {
        if (element.querySelector?.(".midi-damage-type-icon")) continue;
        const total = element.querySelector?.(".dice-total");
        if (!total?.appendChild) continue;
        // Midi uses "--" for hidden and "??" for obscured rolls.
        const text = total.textContent?.trim();
        if (text === "--" || text === "??") continue;
        restored += feAppendDamageIcons(total, targets.length === 1 ? source : [source[i]]);
      }
    }
    return restored;
  } catch {
    return 0;
  }
}

function feMidiItemDetailsAllowed(item) {
  try {
    const settings = feMidiSettings();
    if (!settings) return false;
    const mode = settings.showItemDetails;
    if ((mode !== "all") && !((mode === "pc") && item?.actor?.hasPlayerOwner)) return false;
    const types = Array.isArray(settings.itemTypeList) ? settings.itemTypeList : [];
    return types.includes(item?.type);
  } catch {
    return false;
  }
}

/**
 * Locate the one empty legacy description wrapper this pass may fill, together
 * with the item whose description belongs in it. Returns null when the card
 * already has content, is suppressed by midi's own settings, or has no item.
 * Shared by the sync and async entry points so both agree on eligibility.
 */
function feFindMidiDescriptionTarget(message, root) {
  try {
    if (!root?.querySelector || !feMidiContentVisible(message)) return null;
    const wrapper = root.querySelector(
      ".midi-chat-card .card-header.description.collapsible"
      + " > .details.collapsible-content.card-content > .wrapper",
    );
    if (!wrapper || wrapper.querySelector("*") || wrapper.textContent?.trim()) return null;

    const flags = message?.flags?.["midi-qol"] ?? {};
    const card = wrapper.closest?.(".midi-chat-card");
    const itemUuid = flags?.dnd5e?.item?.uuid
      ?? flags?.activityUuid?.split?.(".Activity.")?.[0]
      ?? card?.dataset?.itemUuid
      ?? "";
    if (!itemUuid) return null;
    const item = globalThis.fromUuidSync?.(itemUuid);
    if (!item || !feMidiItemDetailsAllowed(item)) return null;
    const source = item.system?.description?.value;
    if (typeof source !== "string" || !source.trim()) return null;
    const secrets = item.isOwner ?? game?.user?.isGM;
    return { wrapper, itemUuid, item, source, secrets };
  } catch {
    return null;
  }
}

function feFillMidiDescription(wrapper, html) {
  try {
    if (!wrapper || typeof html !== "string" || !html.trim()) return 0;
    wrapper.innerHTML = html;
    wrapper.dataset.feRestoredItemDescription = "1";
    return 1;
  } catch {
    return 0;
  }
}

// enrichHTML is async, so the first restore for an item necessarily lands a tick
// AFTER the card is on screen — the card grows under the reader. Core rebuilds
// the whole <li> on every message update (#rerenderMessage → replaceWith), and a
// midi-qol workflow updates its card ~8 times per roll, so without a cache that
// growth replayed once per re-render and read as a blinking card. Reuse HTML
// synchronously only while the source and the viewer's access still match.
const FE_MIDI_DESC_CACHE_MAX = 64;
const feMidiDescriptionCache = new Map();

function feMidiDescriptionCacheGet({ itemUuid, source, secrets }) {
  const entry = feMidiDescriptionCache.get(itemUuid);
  if (!entry || entry.source !== source || entry.secrets !== secrets) return null;
  // Re-insert to keep the eviction order least-recently-used.
  feMidiDescriptionCache.delete(itemUuid);
  feMidiDescriptionCache.set(itemUuid, entry);
  return entry.html;
}

function feMidiDescriptionCacheSet({ itemUuid, source, secrets }, html) {
  feMidiDescriptionCache.delete(itemUuid);
  feMidiDescriptionCache.set(itemUuid, { source, secrets, html });
  while (feMidiDescriptionCache.size > FE_MIDI_DESC_CACHE_MAX) {
    const oldest = feMidiDescriptionCache.keys().next().value;
    if (oldest === undefined) break;
    feMidiDescriptionCache.delete(oldest);
  }
}

/**
 * Synchronous restore for an item whose description was already enriched once in
 * this session. Safe to call from the render hook, where the element is not yet
 * connected — filling it there costs no visible reflow at all.
 */
export function feRestoreMidiItemDescriptionSync(message, root) {
  try {
    const target = feFindMidiDescriptionTarget(message, root);
    if (!target) return 0;
    const cached = feMidiDescriptionCacheGet(target);
    if (cached === null) return 0;
    return feFillMidiDescription(target.wrapper, cached);
  } catch {
    return 0;
  }
}

/**
 * dnd5e 6 activity cards can carry an empty activity description even when
 * midi's "Show Item Details" is enabled. Restore the parent item's description
 * only into the empty legacy wrapper; populated/suppressed cards are untouched.
 */
export async function feRestoreMidiItemDescription(message, root) {
  try {
    const target = feFindMidiDescriptionTarget(message, root);
    if (!target) return 0;
    const { wrapper, itemUuid, item, source, secrets } = target;
    const cached = feMidiDescriptionCacheGet(target);
    if (cached !== null) return feFillMidiDescription(wrapper, cached);

    const enriched = await foundry.applications.ux.TextEditor.implementation.enrichHTML(source, {
      rollData: item.getRollData?.() ?? {},
      secrets,
    });
    // Links resolve asynchronously. The card, settings or viewer may have changed.
    if (!wrapper.isConnected && root.isConnected) return 0;
    const current = feFindMidiDescriptionTarget(message, root);
    if (!current || current.wrapper !== wrapper || current.itemUuid !== itemUuid
      || current.source !== source || current.secrets !== secrets) return 0;
    feMidiDescriptionCacheSet(target, enriched);
    return feFillMidiDescription(wrapper, enriched);
  } catch {
    return 0;
  }
}

