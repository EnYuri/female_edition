import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { deleteClassicActorItem } from '../tidy-classic/src/utils/actor-item-delete.js';

const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');

test('ordinary Classic deletes dismiss the dialog and paint before resetting the actor', async (t) => {
  const events = [];
  const win = {
    document: { hidden: false },
    requestAnimationFrame(fn) {
      return setTimeout(() => { events.push('frame'); fn(); }, 0);
    },
    cancelAnimationFrame: clearTimeout,
  };
  const row = {
    ownerDocument: { defaultView: win },
    setAttribute(name) { events.push('set ' + name); },
    removeAttribute(name) { events.push('remove ' + name); },
  };
  const actor = { items: new Map(), apps: {} };
  actor.apps.sheet = {
    document: actor,
    element: {
      matches: selector => selector === '.fe-tidy-sheet.classic',
      querySelectorAll: selector => selector === '[data-item-id="gear"]' ? [row] : [],
    },
  };
  const css = globalThis.CSS;
  globalThis.CSS = { escape: id => id };
  t.after(() => { if (css) globalThis.CSS = css; else delete globalThis.CSS; });
  const item = { actor, id: 'gear', delete() { events.push('delete'); } };
  actor.items.set(item.id, item);
  const answer = choice => async options => {
    assert.equal(options.form.closeOnSubmit, false);
    if (choice === null) return null;
    const result = choice && await options.yes.callback();
    options.submit(result, { close(config) {
      assert.deepEqual(config, { submitted: true, animate: false });
      events.push('close');
    } });
    return result;
  };
  assert.equal(await deleteClassicActorItem(item, answer(null)), null);
  assert.equal(await deleteClassicActorItem(item, answer(false)), false);
  assert.deepEqual(events.splice(0), ['close']);
  await deleteClassicActorItem(item, answer(true));
  assert.deepEqual(events.splice(0), [
    'close', 'set data-fe-deleting', 'frame', 'delete', 'remove data-fe-deleting',
  ], 'a veto restores the same row');
  item.delete = () => { throw new Error('denied'); };
  await assert.rejects(deleteClassicActorItem(item, answer(true)), /denied/);
  assert.equal(events.at(-1), 'remove data-fe-deleting');
  events.length = 0;
  item.delete = () => { events.push('delete'); actor.items.delete(item.id); return item; };
  const result = await Promise.all([deleteClassicActorItem(item, answer(true)), deleteClassicActorItem(item, answer(true))]);
  assert.equal(result.filter(value => value === item).length, 1);
  assert.deepEqual(events.slice(-3), ['set data-fe-deleting', 'frame', 'delete']);
});

test('Classic preserves special dialogs and module wrappers on actor item deletion', () => {
  const method = bundle.match(/^ {2}onActorItemDelete\(actor, item\) \{[\s\S]*?^ {2}\},/m)[0];
  const system = () => 'system';
  const { onActorItemDelete } = Function('systemDeleteDialog', 'deleteClassicActorItem', 'hasAdvancement',
    `return { ${method} }`)(system, () => 'plain', adv => !!adv?.size);
  const actor = { system: {} };
  const check = overrides => onActorItemDelete(actor, { actor, type: 'weapon', system: {}, deleteDialog: system, ...overrides });
  assert.equal(check({}), 'plain');
  assert.equal(check({ type: 'class' }), 'system');
  assert.equal(check({ system: { advancement: new Set(['level']) } }), 'system');
  assert.equal(check({ type: 'container', isEmbedded: true, system: { contentsCount: 1, contents: new Set(['item']) } }), 'system');
  assert.equal(check({ deleteDialog: () => 'wrapped' }), 'wrapped');
});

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
