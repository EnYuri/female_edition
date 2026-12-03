// Plutonium 2.20.5 registers preCreateItem importers for these props. Other
// source tags (notably "spell") pass through standard document creation.
const importerProps = new Set([
  'background', 'charoption', 'class', 'classFeature', 'feat', 'item',
  'optionalfeature', 'psionic', 'race', 'reward', 'subclass', 'subclassFeature', 'vehicleUpgrade',
]);

function plutoniumCanRedirect(item) {
  const flags = item.flags?.plutonium;
  return !!flags && ((importerProps.has(flags.propDroppable) && !flags.isDirectImport && !flags.isStandardDragDrop) ||
    (flags.type === 'currency' && !!flags.currency));
}

function needsMoveProtection(item, seen) {
  if (seen.has(item)) return false;
  seen.add(item);
  if (plutoniumCanRedirect(item)) return true;
  if (item.type !== 'container') return false;

  // dnd5e.dropCreateItems is synchronous. Standalone compendium containers
  // require an async contents lookup, unlike items embedded in an Actor.
  if (item.pack && !item.isEmbedded) return true;
  for (const child of item.system.contents) {
    if (needsMoveProtection(child, seen)) return true;
  }
  return false;
}

/** Tidy 15.0.1 deletes the source of a move even when preCreateItem declined it. */
export function protectQuadronePlutoniumMove(sheet, items, options) {
  const classes = sheet.options?.classes;
  if (options?.behavior !== 'move' || !classes?.includes?.('quadrone') || !classes.includes('tidy5e-sheet')) return;
  const seen = new Set();
  if (!items.some(item => needsMoveProtection(item, seen))) return;

  if (items.length !== 1 || items[0].type === 'container') {
    // Plutonium can submit a child in a separate operation after the bag is
    // created. Veto the batch before either module can write any part of it.
    ui.notifications.warn('TIDY5E.QuadronePlutoniumBatchMove', { localize: true });
    return false;
  }
  // Keep the importer's dialog and hooks. Its separate operation can finish
  // after this drop returns, so the receiving sheet cannot confirm a transfer.
  options.behavior = 'copy';
  ui.notifications.info('TIDY5E.QuadronePlutoniumMoveAsCopy', { localize: true });
}
