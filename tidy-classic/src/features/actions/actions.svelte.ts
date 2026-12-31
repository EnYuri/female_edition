import { CONSTANTS } from 'src/constants';
import { FoundryAdapter } from 'src/foundry/foundry-adapter';
import { ActionListRuntime } from 'src/runtime/action-list/ActionListRuntime';
import { settings } from 'src/settings/settings.svelte';
import type { ContainerContents, Item5e } from 'src/types/item.types';
import type {
  ActionItem,
  ActivityRow,
  ActionItemInclusionMode,
  ActionSectionClassic,
  Actor5e,
  CharacterSheetContext,
  CharacterSheetQuadroneContext,
  CustomItemSectionQuadrone,
  TidyItemSectionBase,
} from 'src/types/types';
import { isNil } from 'src/utils/data';
import { simplifyFormula } from 'src/utils/formula';
import { debug, error } from 'src/utils/logging';
import { SpellUtils } from 'src/utils/SpellUtils';
import { TidyFlags } from 'src/foundry/TidyFlags';
import { Container } from '../containers/Container';
import { actorActionDisplaySource, actorActivityLabels, actorActivityOfType, firstActorActivity } from 'src/integration/cat.js';

export type ActionSets = Record<string, Set<ActionItem>>;

const itemTypeSortValues: Record<string, number> = {
  weapon: 1,
  equipment: 2,
  feat: 3,
  spell: 4,
  consumable: 5,
  tool: 6,
  class: 8,
  loot: 9,
};

const activationTypeSortValues: Record<string, number> = {
  action: 1,
  bonus: 2,
  reaction: 3,
  legendary: 4,
  mythic: 5,
  lair: 6,
  crew: 7,
  special: 8,
};

export async function getActorActionSections(
  actor: Actor5e,
  itemContext: Record<string, ActivityRow>,
): Promise<ActionSectionClassic[]> {
  try {
    let eligibleItems: ActionItem[] = [];
    const formulas = new Map<string, string>();

    for (let item of actor.items) {
      const row = itemContext[item.id];
      if (!isItemInActionList(item, undefined, row)) {
        continue;
      }

      eligibleItems.push(await mapActionItem(item, formulas, row));
    }

    return buildActionSections(actor, eligibleItems, itemContext);
  } catch (e) {
    error('An error occurred while getting actions', false, e);
    return [];
  }
}

export function getSortedActions(
  section: ActionSectionClassic,
  sortMode: string,
) {
  return section.actions.toSorted(({ item: a }, { item: b }) => {
    if (sortMode === CONSTANTS.ITEM_SORT_METHOD_KEY_ALPHABETICAL_ASCENDING) {
      return a.name.localeCompare(b.name, game.i18n.lang);
    }

    // Sort by Arbitrary Action List Rules
    if (a.type !== b.type) {
      return itemTypeSortValues[a.type] - itemTypeSortValues[b.type];
    }
    if (a.type === 'spell' && b.type === 'spell') {
      return a.system.level - b.system.level;
    }
    return (a.sort || 0) - (b.sort || 0);
  });
}

function buildActionSections(
  actor: Actor5e,
  actionItems: ActionItem[],
  itemContext: Record<string, ActivityRow>,
): ActionSectionClassic[] {
  const customMappings = ActionListRuntime.getActivationTypeMappings();

  let actionSections: Record<string, ActionSectionClassic> = {};

  // Initialize the default sections in their default order.
  Object.keys(activationTypeSortValues).forEach((activationType) => {
    actionSections[activationType] = {
      actions: [],
      dataset: {},
      label: FoundryAdapter.getActivationTypeLabel(activationType),
      key: activationType,
      show: true,
      rowActions: [],
      sectionActions: [],
    };
  });

  // partition items into sections
  for (let actionItem of actionItems) {
    const customSectionName = TidyFlags.actionSection.get(actionItem.item);
    if (customSectionName) {
      const customSection = (actionSections[customSectionName] ??= {
        actions: [],
        dataset: {},
        key: customSectionName,
        label: FoundryAdapter.localize(customSectionName),
        show: true,
        custom: {
          creationItemTypes: [],
          section: customSectionName,
        },
        rowActions: [],
        sectionActions: [],
      });
      customSection.actions.push(actionItem);
    } else {
      const activationType = getActivationType(
        actorActionDisplaySource(actionItem.item, itemContext[actionItem.item.id])?.activation?.type,
        customMappings,
      );
      const section = (actionSections[activationType] ??= {
        actions: [],
        dataset: {},
        key: activationType,
        label: FoundryAdapter.getActivationTypeLabel(activationType),
        show: true,
        rowActions: [],
        sectionActions: [],
      });
      section.actions.push(actionItem);
    }
  }

  return Object.values(actionSections);
}

export async function getCharacterSheetTabActionSections(
  actor: Actor5e,
  context: CharacterSheetContext,
): Promise<ActionSectionClassic[]> {
  try {
    let eligibleItems: ActionItem[] = [];
    const formulas = new Map<string, string>();

    for (const item of actor.items) {
      const row = context.itemContext[item.id];
      if (!row?.includeInCharacterSheetTab) {
        continue;
      }

      eligibleItems.push(await mapActionItem(item, formulas, row));
    }

    const sections = buildActionSections(actor, eligibleItems, context.itemContext);

    for (const section of sections) {
      section.type = CONSTANTS.SECTION_TYPE_CUSTOM;
    }

    return sections;
  } catch (e) {
    error('An error occurred while getting actions', false, e);
    return [];
  }
}

export async function getCharacterSheetTabActionSectionsQuadrone(
  actor: Actor5e,
  context: CharacterSheetQuadroneContext,
  options?: Partial<TidyItemSectionBase>,
): Promise<CustomItemSectionQuadrone[]> {
  try {
    let eligibleItems: Item5e[] = actor.items.filter(
      (item: Item5e) =>
        context.itemContext[item.id]?.includeInCharacterSheetTab,
    );

    return buildActionSectionsQuadrone(eligibleItems, options);
  } catch (e) {
    error('An error occurred while getting actions', false, e);
    return [];
  }
}

function buildActionSectionsQuadrone(
  items: Item5e[],
  options?: Partial<CustomItemSectionQuadrone>,
): CustomItemSectionQuadrone[] {
  const customMappings = ActionListRuntime.getActivationTypeMappings();

  let actionSections: Record<string, CustomItemSectionQuadrone> = {};

  // Initialize the default sections in their default order.
  Object.keys(activationTypeSortValues).forEach((activationType) => {
    actionSections[activationType] = {
      type: CONSTANTS.SECTION_TYPE_CUSTOM,
      items: [],
      dataset: {},
      label: FoundryAdapter.getActivationTypeLabel(activationType),
      key: activationType,
      show: true,
      rowActions: [],
      sectionActions: [],
      ...options,
    };
  });

  // partition items into sections
  for (let item of items) {
    const customSectionName = TidyFlags.actionSection.get(item);
    if (customSectionName) {
      const customSection = (actionSections[customSectionName] ??= {
        type: CONSTANTS.SECTION_TYPE_CUSTOM,
        items: [],
        dataset: {},
        key: customSectionName,
        label: FoundryAdapter.localize(customSectionName),
        show: true,
        custom: {
          creationItemTypes: [],
          section: customSectionName,
        },
        rowActions: [],
        sectionActions: [],
        ...options,
      });
      customSection.items.push(item);
    } else {
      const activationType = getActivationType(
        item.system.activities?.contents[0]?.activation?.type,
        customMappings,
      );

      const section = (actionSections[activationType] ??= {
        type: CONSTANTS.SECTION_TYPE_CUSTOM,
        items: [],
        dataset: {},
        key: activationType,
        label: FoundryAdapter.getActivationTypeLabel(activationType),
        show: true,
        rowActions: [],
        sectionActions: [],
        ...options,
      });
      section.items.push(item);
    }
  }

  return Object.values(actionSections);
}

export function isItemInActionList(
  item: Item5e,
  mode: ActionItemInclusionMode = 'usable-and-flag',
  row?: ActivityRow,
): boolean {
  // check our override
  const override = TidyFlags.actionFilterOverride.get(item);

  if (override !== undefined && override !== null) {
    return override;
  }

  if (mode === 'flag-only') {
    return false;
  }

  // perform normal filtering logic
  switch (item.type) {
    case CONSTANTS.ITEM_TYPE_WEAPON: {
      return item.system.equipped;
    }
    case CONSTANTS.ITEM_TYPE_EQUIPMENT: {
      return (
        item.system.equipped &&
        isActiveItem(firstActorActivity(item, row)?.activation?.type)
      );
    }
    case CONSTANTS.ITEM_TYPE_CONSUMABLE: {
      return (
        settings.value.actionListIncludeConsumables &&
        isActiveItem(firstActorActivity(item, row)?.activation?.type)
      );
    }
    case CONSTANTS.ITEM_TYPE_SPELL: {
      const limitToCantrips = settings.value.actionListLimitActionsToCantrips;

      // only exclude spells which need to be prepared but aren't
      const activitySpellItem = item.system.linkedActivity?.item;

      const isEligibleActivitySpell =
        !!activitySpellItem &&
        (activitySpellItem.system.attunement !==
          CONSTANTS.ATTUNEMENT_REQUIRED ||
          activitySpellItem.system.attuned);

      const levelledSpellIsEligible =
        SpellUtils.isCastableSpell(item) || isEligibleActivitySpell;

      const isCantrip = SpellUtils.isCantrip(item);

      // Non-cantrip spells must be permitted via settings and castable by either
      // preparation mode rules or by Cast Activity item rules.
      if (!isCantrip && (limitToCantrips || !levelledSpellIsEligible)) {
        return false;
      }

      // Cantrips fron Cast Activity item rules
      // must respect attunement settings.
      if (!!activitySpellItem && isCantrip && !isEligibleActivitySpell) {
        return false;
      }

      const activation = firstActorActivity(item, row)?.activation?.type;
      const isReaction = activation === CONSTANTS.ACTIVATION_COST_REACTION;
      const isBonusAction = activation === CONSTANTS.ACTIVATION_COST_BONUS;

      //ASSUMPTION: If the spell causes damage, it will have damageParts
      const isDamageDealer = getFirstDamageParts(item, row).length > 0;
      let shouldInclude = isReaction || isBonusAction || isDamageDealer;
      if (settings.value.actionListIncludeMinuteLongSpellsAsActions) {
        const isOneMinuter =
          item.system?.duration?.units === 'minute' &&
          item.system?.duration?.value === 1;
        const isOneRounder =
          item.system?.duration?.units === 'round' &&
          item.system?.duration?.value === 1;
        shouldInclude = shouldInclude || isOneMinuter || isOneRounder;
      }
      if (settings.value.actionListIncludeSpellsWithActiveEffects) {
        const hasEffects = !!item.effects.size;
        shouldInclude = shouldInclude || hasEffects;
      }
      return shouldInclude;
    }
    case CONSTANTS.ITEM_TYPE_FEAT: {
      return !!firstActorActivity(item, row)?.activation?.type;
    }
    default: {
      return false;
    }
  }
}

function getFirstDamageParts(item: Item5e, row?: ActivityRow) {
  for (const type of ['attack', 'damage', 'save']) {
    const activity = actorActivityOfType(item, type, row);
    if (activity) return activity.damage?.parts ?? [];
  }
  return [];
}

async function mapActionItem(item: Item5e, formulas: Map<string, string>, row?: ActivityRow): Promise<ActionItem> {
  try {
    const labels = actorActivityLabels(item, row);
    const damages = labels.damages;
    const blankFormula = Array.isArray(damages) && damages.length > 0 &&
      getFirstDamageParts(item, row)[0]?.formula?.trim() === '';
    const calculatedDerivedDamage = Array.isArray(damages)
      ? damages.map(
          ({ formula, label, damageType }: any) => {
            if (blankFormula) {
              formula = '';
            }

            const formulaBeforeSimplificaton = formula;

            formula = simplifyFormula(formula, true, formulas);

            if (formula.includes('NaN')) {
              formula = formulaBeforeSimplificaton;
            }

            const damageHealingTypeLabel =
              FoundryAdapter.lookupDamageType(damageType) ??
              FoundryAdapter.lookupHealingType(damageType) ??
              '';

            /*
            TODO:
            When revisiting how to represent damage rolls, 
            pursue activity.getDamageConfig() for each activity.
            It provides damage parts and types.            
            */

            return {
              label,
              formula,
              damageType,
              damageHealingTypeLabel,
            };
          },
        )
      : [];

    let containerContents: ContainerContents | undefined = undefined;
    if (item.type === CONSTANTS.ITEM_TYPE_CONTAINER) {
      containerContents = await Container.getContainerContents(item, {
        hasActor: false,
        unlocked: item.actor.sheet.sheetMode === CONSTANTS.SHEET_MODE_EDIT,
      });
    }

    return {
      item,
      typeLabel: FoundryAdapter.localize(`TYPES.Item.${item.type}`),
      calculatedDerivedDamage,
      containerContents,
      ...getRangeTitles(item, labels, row),
    };
  } catch (e) {
    error(
      'An error occurred while processing an item for the action list',
      false,
      e,
    );
    debug('Action list mapping error troubleshooting info', { item });

    return {
      item,
      typeLabel: FoundryAdapter.localize(`TYPES.Item.${item.type}`),
      calculatedDerivedDamage: [],
      rangeTitle: '',
      rangeSubtitle: '',
    };
  }
}

function getRangeTitles(item: Item5e, labels: Item5e['labels'], row?: ActivityRow): {
  rangeTitle: string | null;
  rangeSubtitle: string | null;
} {
  const firstActivity = actorActionDisplaySource(item, row) ?? {};

  const rangeSubtitle =
    (firstActivity.target?.affects?.type ??
      firstActivity.target?.template?.type) &&
    labels?.target
      ? labels.target
      : null;

  const rangeTitle =
    firstActivity.target?.type === 'self'
      ? labels.target
      : !isNil(firstActivity.range?.units)
        ? labels.range
        : rangeSubtitle !== null
          ? '—'
          : null;

  return {
    rangeTitle,
    rangeSubtitle,
  };
}

function getActivationType(
  activationType: string,
  customMappings: Record<string, string>,
) {
  const customMapping = customMappings[activationType];
  if (customMapping) {
    return customMapping;
  }

  if (activationType in activationTypeSortValues) {
    return activationType;
  }

  return 'other';
}

function isActiveItem(activationType: string) {
  if (!activationType) {
    return false;
  }
  if (['minute', 'hour', 'day', 'none'].includes(activationType)) {
    return false;
  }
  return true;
}

// TODO: Put more Actions stuff into the static class
export class Actions {
  static get damageAndHealingTypesIconSrcMap(): Record<string, string> {
    const damageTypes = Object.entries(CONFIG.DND5E.damageTypes).reduce<
      Record<string, string>
    >((obj, [key, damageType]: [string, any]) => {
      obj[key] = damageType.icon;
      return obj;
    }, {});
    const healingTypes = Object.entries(CONFIG.DND5E.healingTypes).reduce<
      Record<string, string>
    >((obj, [key, damageType]: [string, any]) => {
      obj[key] = damageType.icon;
      return obj;
    }, {});
    return {
      ...damageTypes,
      ...healingTypes,
    };
  }
}

export function actorUsesActionFeature(actor: Actor5e) {
  const selectedTabIds = TidyFlags.selectedTabs.get(actor);

  if (selectedTabIds) {
    return selectedTabIds.includes(CONSTANTS.TAB_ACTOR_ACTIONS);
  }

  const defaultTabIds =
    actor.type === CONSTANTS.SHEET_TYPE_CHARACTER
      ? settings.value.defaultCharacterSheetTabs
      : actor.type === CONSTANTS.SHEET_TYPE_NPC
        ? settings.value.defaultNpcSheetTabs
        : actor.type === CONSTANTS.SHEET_TYPE_VEHICLE
          ? settings.value.defaultVehicleSheetTabs
          : [];

  return defaultTabIds.includes(CONSTANTS.TAB_ACTOR_ACTIONS);
}
