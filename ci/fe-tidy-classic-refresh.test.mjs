import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');

test('saving Classic window size does not start extra renders on open sheets', async () => {
  const definition = bundle.match(/^class UserSheetPreferencesService \{[\s\S]*?^\}/m)[0];
  const saves = [];
  const saved = { tabs: { inventory: { sort: 'a' } } };
  const user = { update(data, options) { saves.push({ data, options }); } };
  const prefs = Function('CONSTANTS', 'game', 'foundry', `return ${definition}`)(
    { MODULE_ID: 'tidy5e-sheet' }, { user }, { utils: { getProperty: () => saved } });
  const key = 'flags.tidy5e-sheet.sheetPreferences.character';
  await prefs.saveDimensions('character', { width: 750, height: 810, left: 25 });
  Object.assign(saved, { width: 750, height: 810 });
  await prefs.saveDimensions('character', saved);
  await prefs.saveDimensions('character', { width: 750, height: 840 });
  assert.deepEqual(saves, [
    { data: { [key]: { width: 750, height: 810 } }, options: { render: false } },
    { data: { [key]: { height: 840 } }, options: { render: false } },
  ]);
  assert.match(bundle, /UserSheetPreferencesService\.saveDimensions\(sheetType, position\)/);
});

test('Classic updates skip empty tab insertions but still run hooks and clear stale Handlebars content', async () => {
  const definition = bundle.match(/^class CustomContentRendererV2 \{[\s\S]*?^\}/m)[0];
  const Renderer = Function('CONSTANTS', 'isNil', `return ${definition}`)(
    { HTML_DYNAMIC_RENDERING_ATTRIBUTE_SELECTOR: '.dynamic' }, value => value == null);
  const renderer = new Renderer();
  const queried = [], callbacks = [];
  const anchor = { innerHTML: 'previous' };
  const element = {
    querySelectorAll(selector) { queried.push(selector); return []; },
    querySelector() { return anchor; },
  };
  const parts = await renderer.renderTabContents([
    { id: 'inventory', content: { type: 'svelte' }, onRender: data => callbacks.push(data.tabContentsElement) },
    { id: 'static', content: { type: 'html', renderScheme: 'force', html: 'only on mount' } },
    { id: 'dynamic', content: { type: 'html', renderScheme: 'handlebars', html: '' } },
  ], {}, {});
  renderer.replaceCustomContent(parts, { element }, {}, {});
  assert.ok(!queried.some(selector => /inventory|static/.test(selector)));
  assert.deepEqual(callbacks, [anchor]);
  assert.equal(anchor.innerHTML, '');
});

test('Classic action lists reuse formatted damage only within one list and never share evaluations', () => {
  const definition = bundle.match(/^function simplifyFormula\([\s\S]*?^\}/m)[0];
  let parses = 0, evaluations = 0;
  const Roll = {
    create(formula) {
      parses++;
      return { terms: [{ formula, isIntermediate: formula === '(1d6)', evaluate: () => ({ total: ++evaluations }) }] };
    },
    fromTerms: ([term]) => ({ formula: term.formula }),
  };
  const foundry = { dice: { terms: {
    RollTerm: { FLAVOR_REGEXP: /\[\w+\]/g, FLAVOR_REGEXP_STRING: /\[\w+\]/g },
    NumericTerm: class { constructor({ number }) { this.formula = String(number); } },
  } } };
  const simplify = Function('Roll', 'foundry', `return ${definition}`)(Roll, foundry);
  const cache = new Map();
  assert.equal(simplify('1d8[fire]', true, cache), '1d8');
  assert.equal(simplify('1d8[cold]', true, cache), '1d8');
  assert.equal(parses, 1);
  assert.equal(simplify('1d8', true, new Map()), '1d8');
  assert.equal(parses, 2);
  assert.equal(simplify('(1d6)', true, cache), '1');
  assert.equal(simplify('(1d6)', true, cache), '2');
});
