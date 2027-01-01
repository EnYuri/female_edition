import { readOptionalSetting } from './optional-settings.js';

/** CAT flags may outlive the module in a world's stored documents. */
export function isCatHiddenActivity(activity) {
  return Boolean(activity?.flags?.cat?.hidden && game.modules.get('cat')?.active);
}

// CAT 1.0.2 replaced the shared toggle with a list of row types per role.
// Foundry throws on unregistered settings, even when the module is active.
function catHidesActivities() {
  const key = game.user?.isGM ? 'hideAutomationRowsGM' : 'hideAutomationRowsPlayers';
  const rows = readOptionalSetting('cat', key);
  return Array.isArray(rows) ? rows.includes('activities') :
    readOptionalSetting('cat', 'hideActivitiesOnActorSheet') === true;
}

export function hideCatActivityOnActor(activity) {
  return isCatHiddenActivity(activity) && catHidesActivities();
}

// The row owns a fresh array each render. Reuse the play hooks' result, including
// replacements and empty lists, without keeping a stale snapshot on the Item.
const playDocuments = new WeakMap();

export function catFilteredActivities(item, row) {
  const activities = item?.system?.activities?.contents;
  if (!activities?.length || !game.modules.get('cat')?.active) return undefined;
  const midi = game.modules.get('midi-qol')?.active;
  const hideCat = activities.some(a => a.flags?.cat?.hidden) && catHidesActivities();
  if (!hideCat && !(midi && activities.some(a => a.midiProperties?.automationOnly))) return undefined;

  if (row && 'activities' in row) {
    const entries = row.activities;
    if (!Array.isArray(entries)) return [];
    if (!playDocuments.has(entries)) playDocuments.set(entries, entries.map(entry => entry?.activity).filter(Boolean));
    return playDocuments.get(entries);
  }

  // Standalone info cards and context menus have no prepared sheet row.
  const riders = item.flags?.dnd5e?.riders?.activity;
  return activities.filter(a =>
    !(hideCat && a.flags?.cat?.hidden) && !riders?.includes(a.id) &&
    !(midi && a.midiProperties?.automationOnly) &&
    ('isHidden' in a ? !a.isHidden : a.canUse !== false) &&
    !(midi && a.canUse === false)
  );
}

export function firstActorActivity(item, row) {
  return (catFilteredActivities(item, row) ?? item.system.activities?.contents)?.[0];
}

// Display only. Never treat the spell itself as an activity for use or filtering.
export function actorActionDisplaySource(item, row) {
  const visible = catFilteredActivities(item, row);
  if (visible?.length === 0 && item.type === 'spell') return item.system;
  return (visible ?? item.system.activities?.contents)?.[0];
}

export function actorActivityOfType(item, type, row) {
  const visible = catFilteredActivities(item, row);
  return visible
    ? visible.find(a => a.isLike?.(type) ?? a.type === type)
    : item.system.activities?.getByType(type)[0];
}

// dnd5e builds item.labels from all system-visible activities, before CAT's
// sheet filter runs. Match its first attack and distinct damage labels without
// modifying the Item or invoking the play hooks a second time.
export function actorActivityLabels(item, row) {
  const activities = catFilteredActivities(item, row);
  if (!activities) return item.labels;
  if (!activities.length && item.type === 'spell') {
    // D&D5e prepares these on the spell itself. Copying the full item labels
    // would also reveal attacks, saves and damage from hidden activities.
    const { activation, range, target, duration, concentrationDuration } = item.labels ?? {};
    return { activation, range, target, duration, concentrationDuration, damages: [] };
  }
  const first = activities[0];
  const attack = activities.find(a => a.isLike?.('attack') ?? a.type === 'attack');
  const save = activities.find(a => a.isLike?.('save') ?? a.type === 'save');
  const damages = [];
  const seen = new Set();
  for (const activity of activities) {
    for (const damage of activity.labels?.damage ?? []) {
      if (seen.has(damage.label)) continue;
      seen.add(damage.label);
      damages.push(damage);
    }
  }
  return {
    ...first?.labels,
    ...first?.activationLabels,
    modifier: attack?.labels?.modifier,
    toHit: attack?.labels?.toHit,
    save: save?.labels?.save,
    damages,
  };
}

/** Match the sheets and status colors supported by CAT's Tidy integration. */
export function updateCatKitStatus(document, element) {
  if (!game.modules.get('cat')?.active || !element?.classList.contains('classic')) return;
  const item = document.documentName === 'Item';
  if (!item && !(document.documentName === 'Actor' && document.type === 'character')) return;
  const button = element.querySelector(item ? '.window-header .cat-medkit-item' : '.window-header .cat-medkit-actor');
  if (!button) return;
  let status;
  try {
    status = catKitStatus(document, item);
  } catch (error) {
    // The optional badge runs inside _updateFrame, before the sheet opens.
    console.warn('female_edition | Classic could not read CAT automation status', error);
  }
  if (status) button.dataset.medkitStatus = status;
  else delete button.dataset.medkitStatus;
}

function catKitStatus(document, item) {
  const cat = globalThis.cat;
  const codes = cat?.lib?.constants?.automationStatus;
  const colors = cat?.lib?.constants?.MEDKIT_STATUSES;
  if (!codes || !colors || typeof cat.utils?.automationUtils?.getAutomationStatus !== 'function') return;
  const code = cat.utils.automationUtils.getAutomationStatus(document);
  if (code == null) return;
  switch (code) {
    case codes.UNAVAILABLE:
      if (!item || (cat.utils.documentUtils?.getSource?.(document) ?? 'none') !== 'none') return colors.UNKNOWN;
      return;
    case codes.AVAILABLE: return colors.AVAILABLE;
    case codes.OUTDATED: return colors.OUTDATED;
    case codes.UP_TO_DATE: return colors.UP_TO_DATE;
    case codes.CONFIGURABLE:
    case codes.GENERIC: return colors.CONFIGURABLE;
  }
}
