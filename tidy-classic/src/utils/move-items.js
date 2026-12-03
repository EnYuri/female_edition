/** D&D5e presents an NPC's equipment differently once it leaves that actor. */
export function getDroppedGear(item, targetActor) {
  if (targetActor && item.actor?.system?.isNPC && item.actor !== targetActor && item.system.asGear) {
    return item.system.asGear();
  }
  return item;
}

/** Plutonium honors this flag when an existing item goes through preCreateItem. */
export function preparePlutoniumMoveData(data) {
  const flags = data.flags?.plutonium;
  if (!flags?.propDroppable || flags.isStandardDragDrop || flags.isDirectImport ||
      !game.modules.get('plutonium')?.active) return data;
  return {
    ...data,
    flags: { ...data.flags, plutonium: { ...flags, isStandardDragDrop: true } },
  };
}

/** Create one move's replacement only if the system prepared the entire container tree. */
export async function createMoveDocuments(source, data, destination) {
  // Plutonium credits the actor asynchronously and vetoes item creation, even
  // with isStandardDragDrop. The credit cannot be rolled back with the item.
  if (destination.parent && data.some(({ flags }) =>
    flags?.plutonium?.type === 'currency' && flags.plutonium.currency
  ) && game.modules.get('plutonium')?.active) {
    ui.notifications.warn('TIDY5E.ClassicCurrencyMoveBlocked', { localize: true });
    return [];
  }
  if (source.type === 'container') {
    // createWithContents silently stops at the depth limit. allContainedItems
    // includes deeper descendants and can be asynchronous for compendium items.
    const contents = await source.system.allContainedItems;
    if (!contents || data.length !== contents.size + 1) {
      ui.notifications.warn('TIDY5E.ClassicContainerMoveIncomplete', { localize: true });
      return [];
    }
  }

  const ItemClass = dnd5e.documents.Item5e;
  const expectedIds = data.map(item => item._id);
  // Children in a bag bypass the actor's top-level drop transform.
  const prepared = destination.parent ? data.map(preparePlutoniumMoveData) : data;
  const created = await ItemClass.createDocuments(prepared, { ...destination, keepId: true });
  const createdIds = new Set(created.map(item => item.id));
  if (!created.length || expectedIds.every(id => createdIds.has(id))) return created;

  // preCreateItem can veto individual children. Roll back only documents
  // returned by this operation, in the collection where they were created.
  try {
    const removed = await ItemClass.deleteDocuments([...createdIds], { ...destination, deleteContents: false });
    if (removed.length !== createdIds.size) throw new Error('Partial item move rollback');
  } catch (error) {
    ui.notifications.error('TIDY5E.ClassicMoveCleanupFailed', { localize: true });
    throw error;
  }
  ui.notifications.warn('TIDY5E.ClassicContainerMoveIncomplete', { localize: true });
  return [];
}

/**
 * Move each source only after its replacement was created or a transfer into an
 * existing target was confirmed. A dialog or rejected transform is not a
 * completed transfer, so the source must remain untouched.
 */
export async function createMovedItems(items, createOne, deleteSource) {
  const created = [];
  for (const item of items) {
    const { documents = [], transferred = false } = await createOne(item);
    created.push(...documents);
    if (documents.length || transferred) await deleteSource(item);
  }
  return created;
}
