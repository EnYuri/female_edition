// Blink can invalidate every following row on deletion for Tidy 15's
// :is(...) + * and :is(...) ~ * even outside the official sheet. Restrict
// the subject to the ancestor already required by every branch. :where()
// preserves specificity. An overriding CSS declaration cannot remove the
// original selector from the browser's invalidation rules.
const feTidyPatchedSheets = new WeakSet();
const feTidyCssPath = /\/modules\/tidy5e-sheet\/(?:tidy5e-sheet|main)\.css(?:[?#]|$)/;
// Match the two serialized CSSOM selectors exactly. A future branch could
// mention .tidy5e-sheet without requiring it as an ancestor of the sibling.
const feTidySecret = ":is(.tidy5e-sheet secret-block, .tidy5e-sheet .secret-block)";
const feTidyAbility = ".tidy5e-sheet:where(.application) .ability-roll-button";
const feTidySiblingSelectors = new Set([
  `:is(${feTidySecret} .reveal, ${feTidySecret} .gm-only) + *`,
  `:is(${feTidyAbility}:hover, ${feTidyAbility}:active, ${feTidyAbility}:focus, ${feTidyAbility}:focus-within) ~ *`,
]);

// Tidy 15's settings preview contains <i class="fa-solid fa-palette">.
// A bare descendant i after [style] makes Blink restyle every icon when
// Foundry changes a window's z-index, e.g. the next click after a dialog.
// Put the class first for Blink's invalidation index. :is(i) keeps the
// original type specificity and :where adds none.
const feTidyPreview = '.tidy5e-sheet:where(.application):where(.tidy-sheet-settings) .color-picker-preview[style^="--bg-color"]';
const feTidyPreviewSelectors = new Set([`${feTidyPreview} i`, `${feTidyPreview}:hover i`]);

function feTidyScopeRules(sheet) {
  if (!sheet || feTidyPatchedSheets.has(sheet)) return;
  const official = feTidyCssPath.test(sheet.href);
  if (sheet.href && !official) return;
  let rules;
  try { rules = sheet.cssRules; } catch { return; } // Cross-origin stylesheet.
  if (!rules?.length) return;
  // Foundry imports module CSS from an inline style. Tidy imports main.css
  // from tidy5e-sheet.css. Revisit imports on ready in case loading was late.
  for (const rule of rules) {
    if (rule.type === 3) { // CSSImportRule, also in detached windows
      feTidyScopeRules(rule.styleSheet);
      continue;
    }
    if (!official) continue;
    const selector = rule.selectorText;
    if (feTidySiblingSelectors.has(selector)) {
      rule.selectorText = selector.slice(0, -1) + ":where(.tidy5e-sheet *)";
    } else if (feTidyPreviewSelectors.has(selector)) {
      rule.selectorText = selector.slice(0, -1) + ":where(.fa-palette):is(i)";
    }
  }
  if (official && rules[0].type !== 3) feTidyPatchedSheets.add(sheet);
}

function feTidyScopeDocument(doc) {
  if (!game?.modules?.get?.("tidy5e-sheet")?.active) return;
  for (const sheet of doc.styleSheets) feTidyScopeRules(sheet);
}

// Apply before any sheet rows are mounted. Blink can retain sibling
// invalidation flags on existing parents even after a selector changes.
function feTidyApplyScopeClass() {
  if (!game?.modules?.get?.("tidy5e-sheet")?.active) return;
  document.documentElement?.classList?.add("female_edition--tidy-ready");
  feTidyScopeDocument(document);
}

Hooks.once("setup", feTidyApplyScopeClass);
Hooks.once("ready", feTidyApplyScopeClass);
Hooks.on("openDetachedWindow", (_id, win) => {
  const doc = win.document;
  feTidyScopeDocument(doc);
  // The detached harness can finish while its copied @imports are loading.
  if (doc.readyState === "loading" || doc.readyState === "interactive") {
    win.addEventListener("load", () => feTidyScopeDocument(doc), { once: true });
  }
});
