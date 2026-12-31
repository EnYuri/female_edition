import { CONSTANTS } from 'src/constants';
import { actorActivityLabels, actorActivityOfType } from 'src/integration/cat.js';
import type { Item5e } from 'src/types/item.types';
import type { ActivityRow, ItemSaveContext } from 'src/types/types';

export class ItemContext {
  static getItemSaveContext(item: Item5e, row?: ActivityRow): ItemSaveContext | undefined {
    const activity = actorActivityOfType(item, CONSTANTS.ACTIVITY_TYPE_SAVE, row);
    const activitySave = activity?.save;

    if (activitySave) {
      const ability = activitySave.ability?.size
        ? activitySave.ability.size === 1
          ? CONFIG.DND5E.abilities[activitySave.ability.first()]?.abbreviation
          : game.i18n.localize('DND5E.AbbreviationDC')
        : null;

      const abilityTitle = CONFIG.DND5E.abilities[ability]?.label;

      return {
        label: activity.labels?.save,
        ability,
        abilityTitle,
        multipleAbilities: activitySave.ability?.size > 1,
        dc: activitySave.dc,
      };
    }
  }

  static getToHit(item: Item5e, row?: ActivityRow): number | null {
    if (!item.hasAttack) return null;
    const toHit = parseInt(actorActivityLabels(item, row).modifier);
    return !isNaN(toHit) ? toHit : null;
  }
}
