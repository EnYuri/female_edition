import type { Item5e } from 'src/types/item.types';
import type { Actor5e } from 'src/types/types';

export function hasRenownTab(actor: Actor5e) {
  return !!dnd5e.settings?.renownScore && !actor.inCompendium && !actor.limited;
}

type RenownSection = {
  faction: string;
  label: string;
  total: number;
  entries: { item: Item5e; value: number }[];
};

export function prepareRenownSections(items: Item5e[]): RenownSection[] {
  const sections = new Map<string, RenownSection>();
  for (const item of items) {
    if (item.type !== 'renown' || !item.visible) continue;
    const scores = new Map<string, number>();
    for (const { faction, value } of item.system.modifiers) {
      if (faction && value) scores.set(faction, (scores.get(faction) ?? 0) + value);
    }
    // New items with no assigned faction must remain accessible for editing.
    if (!scores.size) scores.set('', 0);
    for (const [faction, value] of scores) {
      let section = sections.get(faction);
      if (!section) {
        const label = faction
          ? dnd5e.registry.renown.get(faction)?.name ?? faction
          : game.i18n.localize('DND5E.RENOWN.Unknown');
        section = { faction, label, total: 0, entries: [] };
        sections.set(faction, section);
      }
      section.total += value;
      section.entries.push({ item, value });
    }
  }
  return [...sections.values()].sort((a, b) => {
    if (!a.faction) return 1;
    if (!b.faction) return -1;
    return a.label.localeCompare(b.label, game.i18n.lang);
  });
}
