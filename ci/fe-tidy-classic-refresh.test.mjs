import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');

test('Classic asks integrations for controls once per frame and again when opening the menu', () => {
  const frame = bundle.match(/^ {4}_updateFrame\(options2\) \{\s*options2 \?\?= \{\};\s*this\._headerControlSettings[\s\S]*?^ {4}\}/m)[0];
  const buttons = bundle.match(/^ {4}\*_headerControlButtons\(position = "menu"\) \{[\s\S]*?^ {4}\}/m)[0];
  let scans = 0;
  class Base {
    *_headerControlButtons() {
      scans++;
      yield { label: 'top', position: 'header' };
      yield { label: 'more', position: 'menu', scans };
    }
    _updateFrame() {
      this.menu = [...this._headerControlButtons()];
    }
  }
  const Sheet = Function('Base', 'FoundryAdapter', 'coalesce', 'removeTidyHeaderButtons',
    'insertHeaderButton', 'updateCatKitStatus', `return class extends Base {
      #frameControls;
      _getHeaderControlSettings() { return new Map(); }
      _headerControlIsConfiguredForPosition(c, id, position) { return c.position === position; }
      ${frame}
      ${buttons}
    }`)(Base, { mergeObject: Object.assign }, x => x, () => {},
    (app, el, control) => { app.top = control.label; }, () => {});
  const sheet = new Sheet();
  sheet._updateFrame({});
  assert.equal(sheet.top, 'top');
  assert.deepEqual(sheet.menu, [{ label: 'more', position: 'menu', scans: 1 }]);
  assert.equal([...sheet._headerControlButtons()][0].scans, 2);
  sheet._updateFrame({});
  assert.equal(scans, 3);
});

test('Classic skips unfiltered row scans but keeps nested search and negative filters', () => {
  const definition = bundle.match(/^class ItemVisibility \{[\s\S]*?^\}/m)[0];
  const choices = {};
  const service = {
    filterData: { inventory: choices },
    compose: () => item => !('equipped' in choices) || item.equipped === choices.equipped,
  };
  const visibility = Function('getContext', 'FoundryAdapter', 'debug', `return ${definition}`)(
    () => service, { searchItem: (item, text) => item.uuid.includes(text.trim()) }, () => {});
  const bag = { id: 'b', uuid: 'bag', equipped: true };
  const sword = { id: 's', uuid: 'sword', equipped: false };
  const args = {
    tabId: 'inventory', criteria: ' ',
    itemContext: { b: { containerContents: { itemContext: {}, contents: [{ items: [sword] }] } } },
  };
  assert.equal(visibility.getItemsToShowAtDepth({
    ...args, get sections() { throw new Error('unfiltered render traversed the inventory'); },
  }), undefined);
  args.sections = [{ items: [bag, { id: 'a', uuid: 'armor', equipped: true }] }];
  choices.equipped = false;
  assert.deepEqual([...visibility.getItemsToShowAtDepth(args)], ['sword', 'bag']);
  delete choices.equipped;
  assert.deepEqual([...visibility.getItemsToShowAtDepth({ ...args, criteria: 'swo' })], ['sword', 'bag']);
  assert.equal(visibility.getItemsToShowAtDepth(args), undefined);
});

test('Classic does not prepare item cards on controls or when a dialog uncovers a row', () => {
  const definition = bundle.match(/^function infoCardEventWatcher\(node, args\) \{[\s\S]*?^\}/m)[0];
  const events = {}, cards = [];
  const sheet = { addEventListener(name, fn) { events[name] = fn; } };
  const watch = Function('user_effect', 'document', `return ${definition}`)(fn => fn(), sheet);
  watch({ closest: () => sheet }, {
    selector: '[data-info-card]', hoverOn: (_, row) => cards.push(row), hoverOff() {},
  });
  const row = {}, next = {};
  const over = (item, button = false) => events.mouseover({
    target: { closest: selector => selector === '[data-info-card]' ? item : button },
  });
  over(row, true);
  events.mousemove({});
  events.mouseleave({});
  over(next);
  assert.deepEqual(cards, []);
  events.mousemove({});
  over(next);
  events.mousemove({});
  assert.deepEqual(cards, [next]);
  over(row);
  events.mouseleave({});
  events.mousemove({});
  assert.deepEqual(cards, [next]);
});

function classicDeleteHandler(disableAdvancements = false) {
  const method = bundle.match(/^ {2}onActorItemDelete\(actor, item\) \{[\s\S]*?^ {2}\},/m)[0];
  const system = () => 'system';
  const core = {
    deleteDialog(...args) {
      assert.deepEqual(args, [], 'let Foundry handle confirmation and await deletion');
      return this.result;
    },
  };
  const dnd5e = { documents: { Item5e: { prototype: Object.create(core) } } };
  const game = { settings: { get: () => disableAdvancements } };
  const { onActorItemDelete } = Function('systemDeleteDialog', 'hasAdvancement', 'dnd5e', 'game',
    `return { ${method} }`)(system, adv => !!adv?.size, dnd5e, game);
  const actor = { system: { metadata: { supportsAdvancement: true } } };
  return overrides => onActorItemDelete(actor, { actor, type: 'weapon', system: {}, deleteDialog: system, ...overrides });
}

test('ordinary Classic deletes return the native dialog result without hiding rows early', () => {
  const check = classicDeleteHandler();
  for (const result of [Promise.resolve(false), Promise.resolve(null), Promise.resolve({ id: 'gear' })]) {
    assert.equal(check({ result }), result);
  }
  assert.doesNotMatch(bundle, /data-fe-deleting|deleteClassicActorItem|afterSheetPaint/);
});

test('Classic preserves special dialogs and module wrappers on actor item deletion', () => {
  const check = classicDeleteHandler();
  assert.equal(classicDeleteHandler(true)({}), 'system');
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
