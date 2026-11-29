import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isAntimagicItem } from '../tidy-classic/src/features/item/antimagic.js';

const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');

function loadActivities(hooks, tidyHooks) {
  const definition = bundle.match(/^class Activities \{[\s\S]*?^\}/m)[0];
  return Function('Hooks', 'TidyHooks', `return ${definition}`)(hooks, tidyHooks);
}

test('Classic prepares item activities once per consuming render and honors preparation hooks', () => {
  const hooks = { events: {} };
  const Activities = loadActivities(hooks);
  let reads = 0;
  Activities.getVisibleActivities = item => { reads++; return item.system.activities; };
  Activities.getActivityItemContext = activity => ({ activity });
  const item = { system: { activities: ['first'] } };
  const context = {};
  Activities.prepareItemContext(context, item);
  assert.equal(reads, 0);
  const first = context.activities;
  assert.deepEqual(first, [{ activity: 'first' }]);
  assert.equal(context.activities, first);
  assert.equal(reads, 1);

  const replaced = {};
  Activities.prepareItemContext(replaced, item);
  replaced.activities = undefined;
  assert.equal(replaced.activities, undefined);
  assert.equal(reads, 1);

  hooks.events['tidy5e-sheet.getActivitiesForPlay'] = [{}];
  item.system.activities = ['second'];
  const next = {};
  Activities.prepareItemContext(next, item);
  assert.equal(reads, 2);
  assert.deepEqual(next.activities, [{ activity: 'second' }]);
});

test('a late activity hook only affects newly prepared rows, even if an older row is first read later', () => {
  const event = 'tidy5e-sheet.getActivitiesForPlay';
  const hooks = { events: { [event]: [] } };
  const Activities = loadActivities(hooks, {
    tidy5eSheetsGetActivitiesForPlay(item, data) {
      for (const listener of hooks.events[event]) listener(data);
    },
  });
  Activities.getActivityItemContext = activity => activity.id;
  const item = { getFlag() {}, system: { activities: [{ id: 'visible', isHidden: false }] } };
  const older = {};
  Activities.prepareItemContext(older, item);
  item.system.activities = [];
  let calls = 0;
  hooks.events[event].push(data => { calls++; data.activities = null; });
  assert.deepEqual(older.activities, ['visible']);
  assert.equal(calls, 0);
  const next = {};
  Activities.prepareItemContext(next, item);
  assert.equal(calls, 1);
  assert.equal(next.activities, undefined);
});

test('reading a frozen Classic row can still resolve its activities', () => {
  const Activities = loadActivities({ events: {} });
  let reads = 0;
  Activities.getVisibleActivities = () => { reads++; return []; };
  const row = {};
  Activities.prepareItemContext(row, { system: {} });
  Object.freeze(row);
  const first = row.activities;
  assert.deepEqual(first, []);
  assert.equal(row.activities, first);
  assert.throws(() => { row.activities = []; }, TypeError);
  assert.equal(reads, 1);
});

test('both Classic drop paths deliver full documents and can veto a move before any writes', async () => {
  const handlers = [...bundle.matchAll(/^ {4}async _onDropItemCreate\([^\n]+\n[\s\S]*?^ {4}\}/gm)]
    .map(match => match[0]).filter(body => body.includes('TidyHooks.dnd5eDropCreateItems'));
  assert.equal(handlers.length, 2);
  for (const handler of handlers) {
    const source = { type: 'class', system: { container: null }, toObject() { return {}; } };
    const event = { _behavior: 'move' };
    let allow = false;
    let calls = 0;
    let writes = 0;
    const hooks = { dnd5eDropCreateItems(sheet, items, options) {
      calls++;
      assert.equal(sheet, app);
      assert.equal(items[0], source);
      assert.equal(options.event, event);
      assert.equal(options.behavior, 'move');
      options.behavior = 'copy';
      return allow;
    } };
    const itemClass = {
      createWithContents(items) { assert.equal(items[0], source); return items; },
      createDocuments(items) { writes++; return items; },
    };
    const Sheet = Function('TidyHooks', 'hasAdvancement', 'dnd5e', `return class {
      #pendingMoveSource;
      #completedMoveWithoutCreation;
      actor = {};
      ${handler}
    }`)(hooks, () => false, { documents: { Item5e: itemClass } });
    const app = new Sheet();
    assert.deepEqual(await app._onDropItemCreate(source, event), []);
    assert.equal(writes, 0);
    allow = true;
    assert.deepEqual(await app._onDropItemCreate([source], event), [source]);
    assert.equal(writes, 1);
    assert.equal(calls, 2);
  }
});

test('Classic antimagic presentation recognizes spells, scrolls, magic items and magic-dependent activities', () => {
  assert.ok(isAntimagicItem({ type: 'spell', system: {} }));
  assert.ok(isAntimagicItem({ type: 'consumable', system: { type: { value: 'scroll' } } }));
  assert.ok(isAntimagicItem({ type: 'weapon', system: { properties: new Set(['mgc']) } }));
  assert.ok(isAntimagicItem({ type: 'feat', system: { activities: [{ visibility: { requireMagic: true } }] } }));
  assert.equal(isAntimagicItem({ type: 'equipment', system: {} }), false);
  assert.equal(isAntimagicItem(null), false);
});

test('rider tooltips use activity metadata when present and the enchant type on older systems', () => {
  const method = bundle.match(/^ {2}static getRiderEffectParentNames\(item\) \{[\s\S]*?^ {2}\}/m)?.[0];
  assert.ok(method);
  const Helper = Function(`return class { ${method} }`)();
  const effects = [{ _id: 'parent', riders: { effect: ['child'] } }];
  const item = {
    effects: new Map([['parent', { name: 'Source' }]]),
    system: { activities: [
      { type: 'custom', metadata: { hasRiders: true }, effects },
      { type: 'enchant', metadata: { hasRiders: false }, effects },
      { type: 'utility', effects },
    ] },
  };
  assert.deepEqual(Helper.getRiderEffectParentNames(item), { child: ['Source'] });
  item.system.activities = [{ type: 'enchant', effects }];
  assert.deepEqual(Helper.getRiderEffectParentNames(item), { child: ['Source'] });
});

test('both bundled Classic handlers apply a veto and sheet type restrictions before forced import', async () => {
  const handlers = [...bundle.matchAll(/^ {4}async _onDropItemCreate\([^\n]+\n[\s\S]*?^ {4}\}/gm)]
    .map(match => match[0]).filter(body => body.includes('TidyHooks.dnd5eDropCreateItems'));
  assert.equal(handlers.length, 2);
  for (const handler of handlers) {
    let allow = false;
    let hooks = 0;
    const Sheet = Function('TidyHooks', 'hasAdvancement', 'foundry', 'dnd5e', `return class {
      #pendingMoveSource;
      #completedMoveWithoutCreation;
      actor = {};
      static unsupportedItemTypes = new Set(['class']);
      _supportedItemTypes = new Set(['spell']);
      ${handler}
    }`)({ dnd5eDropCreateItems() { hooks++; return allow; } }, () => false,
      { utils: { equals: (a,b) => a.type === b.type } },
      { documents: { Item5e: { createWithContents: () => [], createDocuments: docs => docs } } });
    const sheet = new Sheet();
    let imports = 0;
    const drop = type => sheet._onDropItemCreate({
      type, system: {}, toObject: () => ({ type }),
    }, {}, 'copy', () => { imports++; return 'imported'; });
    assert.deepEqual(await drop('spell'), []);
    allow = true;
    assert.deepEqual(await drop('class'), []);
    assert.deepEqual(await drop('spell'), ['imported']);
    assert.equal(imports, 1);
    assert.equal(hooks, 3);
  }
});
