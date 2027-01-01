import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isAntimagicItem } from '../tidy-classic/src/features/item/antimagic.js';
import { bindActorDragDrop } from '../tidy-classic/src/utils/actor-drag-bindings.js';
import { createMoveDocuments, createMovedItems, getDroppedGear, preparePlutoniumMoveData } from '../tidy-classic/src/utils/move-items.js';

const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');

test('both Classic actor drop handlers create from NPC gear and delete only the owned source', async () => {
  const handlers = [...bundle.matchAll(/^ {4}async _onDropItemCreate\([^\n]+\n[\s\S]*?^ {4}\}/gm)]
    .map(match => match[0]).filter(body => body.includes('TidyHooks.dnd5eDropCreateItems'));
  assert.equal(handlers.length, 2);
  for (const handler of handlers) {
    const events = [];
    const gear = { type: 'weapon', toObject: () => ({ name: 'Gear', _id: 'gear' }) };
    const source = { type: 'weapon', uuid: 'Actor.source.Item.gear', actor: { system: { isNPC: true } },
      system: { asGear: async () => gear }, delete: async () => events.push('delete') };
    const docs = {
      async createWithContents([item], { transformFirst }) {
        assert.equal(item, gear);
        return [await transformFirst(item)];
      },
      async createDocuments(data) { events.push('create'); return data.map(d => ({ name: d.name, id: d._id })); },
    };
    const Sheet = Function('TidyHooks', 'hasAdvancement', 'dnd5e', 'createMovedItems', 'getDroppedGear', 'fromUuid',
      `${preparePlutoniumMoveData}
      ${createMoveDocuments}
      return class { actor = {}; _onDropSingleItem(data) {return data;} ${handler} }`)(
      { dnd5eDropCreateItems: () => true }, () => false, { documents: { Item5e: docs } },
      createMovedItems, getDroppedGear, uuid => { assert.equal(uuid, source.uuid); return source; });
    const sheet = new Sheet();
    assert.deepEqual(await sheet._onDropItemCreate(source, {}, 'copy'), [{ name: 'Gear', id: 'gear' }]);
    assert.deepEqual(await sheet._onDropItemCreate(source, {}, 'move'), [{ name: 'Gear', id: 'gear' }]);
    assert.deepEqual(events, ['create', 'create', 'delete']);
  }
});

test('Classic renown groups visible records by faction, sums modifiers and retains unassigned records', () => {
  const fn = bundle.match(/^function prepareRenownSections\([^\n]*\n[\s\S]*?^\}/m)[0];
  const prepare = Function('dnd5e', 'game', `return (${fn})`)(
    { registry: { renown: new Map([['guild', { name: 'Guild' }]]) } },
    { i18n: { localize: () => 'Unknown', lang: 'en' } });
  const item = (modifiers, visible = true) => ({ type: 'renown', visible, system: { modifiers } });
  const score = (faction, value) => ({ faction, value });
  const first = item([score('guild', 4), score('guild', -1), score('other', 2)]);
  const second = item([score('guild', -3)]);
  const blank = item([score('', 5), score('other', 0)]);
  const groups = prepare([first, second, blank, item([score('guild', 10)], false), { type: 'weapon' }]);
  assert.deepEqual(groups.map(g => [g.label, g.total, g.entries.map(e => e.value)]),
    [['Guild', 0, [3, -3]], ['other', 2, [2]], ['Unknown', 0, [0]]]);
});

test('character and group Renown tabs follow the optional rule and actor visibility on both system generations', () => {
  const settings = {};
  const definition = bundle.match(/^function hasRenownTab\([^\n]*\n[\s\S]*?^\}/m)[0];
  const enabled = Function('dnd5e', `return (${definition})`)({ settings });
  assert.equal(enabled({}), false);
  settings.renownScore = true;
  assert.equal(enabled({}), true);
  assert.equal(enabled({ limited: true }), false);
  assert.equal(enabled({ inCompendium: true }), false);
  const registrations = [...bundle.matchAll(/component: ActorRenownTab,[\s\S]{0,100}hasRenownTab\(actor\)/g)];
  assert.equal(registrations.length, 2);
});

function loadActivities(hooks, tidyHooks) {
  const definition = bundle.match(/^class Activities \{[\s\S]*?^\}/m)[0];
  return Function('Hooks', 'TidyHooks', `return ${definition}`)(hooks, tidyHooks);
}

test('Classic item deletion preserves surviving drag bindings and rebinds new rows and permissions', async () => {
  const row = () => ({ getAttribute() { return this.draggable; } });
  const rows = Array.from({ length: 218 }, row);
  const root = { querySelectorAll: () => rows, classList: { contains: name => name === 'classic' } };
  let writes = 0;
  const permissions = { dragstart: true, drop: true };
  const controller = {
    dragSelector: '[data-tidy-draggable]', dropSelector: null,
    can: action => permissions[action],
    bind(frame) {
      frame.drop = permissions.drop;
      for (const target of frame.querySelectorAll(this.dragSelector)) {
        writes++;
        target.draggable = String(permissions.dragstart);
        target.ondragstart = permissions.dragstart ? () => {} : null;
      }
    },
  };
  const definition = bundle.match(/^function DragAndDropMixin\([^\n]*\n[\s\S]*?^\}/m)[0];
  const mixin = Function('CONFIG', 'bindActorDragDrop', `return (${definition})`)(
    { ux: { DragDrop: class { constructor() { return controller; } } } }, bindActorDragDrop);
  const Sheet = mixin(class {
    document = { documentName: 'Actor' };
    element = root;
    options = { dragDrop: [{}] };
    _onRender() {}
  });
  const sheet = new Sheet();
  await sheet._onRender();
  const survivor = rows[100];
  const handler = survivor.ondragstart;
  assert.equal(typeof handler, 'function');
  rows.splice(2, 1);
  await sheet._onRender();
  assert.equal(writes, 218);
  assert.equal(survivor.ondragstart, handler);
  rows[1] = row();
  await sheet._onRender();
  assert.equal(typeof rows[1].ondragstart, 'function');
  permissions.dragstart = false;
  await sheet._onRender();
  assert.equal(survivor.ondragstart, null);
  permissions.drop = false;
  await sheet._onRender();
  assert.equal(root.drop, false);
  sheet.element = { ...root, drop: undefined };
  await sheet._onRender();
  assert.equal(sheet.element.drop, false);
});

test('Classic delete refreshes defer activity filters until read, including a cleared list', () => {
  const listener = { once: false };
  let calls = 0, checks = 0;
  const Activities = loadActivities({ events: { 'tidy5e-sheet.getActivitiesForPlay': [listener] } }, {
    tidy5eSheetsGetActivitiesForPlay(item, data) {
      calls++;
      data.activities = item.clear ? null : data.activities.filter(a => a.canUse);
    },
  });
  Activities.getActivityItemContext = a => a.id;
  const item = { getFlag() {}, system: { activities: [
    { id: 'hit', get isHidden() { checks++; return false; }, canUse: true },
    { id: 'blocked', isHidden: false, canUse: false },
  ] } };
  for (const renderContext of ['deleteitems', 'deleteItem']) {
    const before = calls;
    const rows = Array.from({ length: 217 }, () => {
      const row = {};
      Activities.prepareItemContext(row, item, renderContext);
      return row;
    });
    assert.equal(checks, before);
    assert.equal(calls, before);
    assert.deepEqual(rows[0].activities, ['hit']);
    assert.equal(rows[0].activities, rows[0].activities);
    assert.equal(calls, before + 1);
  }
  const cleared = {};
  Activities.prepareItemContext(cleared, { ...item, clear: true }, 'deleteitems');
  assert.equal(cleared.activities, undefined);
  assert.equal(cleared.activities, undefined);
  assert.equal(calls, 3);
  listener.once = true;
  Activities.prepareItemContext({}, item, 'deleteitems');
  assert.equal(calls, 4);
});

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

test('a broken play filter cannot restore hidden activities or abort a row or summary', () => {
  const hooks = { events: { 'tidy5e-sheet.getActivitiesForPlay': [{}] } };
  const Activities = loadActivities(hooks, {
    tidy5eSheetsGetActivitiesForPlay(item, data) { data.activities = item.replacement; },
  });
  Activities.getActivityItemContext = a => a.id;
  const summary = bundle.match(/^function ItemSummary\([\s\S]*?^\}/m)[0];
  const render = Function('Activities', '$$props',
    summary.match(/return \$\$props\.item \? Activities\.getVisibleActivities[^;]+;/)[0]);
  const item = { getFlag() {}, system: { activities: [{ id: 'secret', isHidden: true }] } };
  for (const replacement of [null, {}, [null, {}, { id: 'spell' }]]) {
    item.replacement = replacement;
    const row = {};
    Activities.prepareItemContext(row, item);
    const expected = Array.isArray(replacement) ? ['spell'] : [];
    assert.deepEqual(row.activities ?? [], expected);
    assert.deepEqual(render(Activities, { item }), expected);
  }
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
    const Sheet = Function('TidyHooks', 'hasAdvancement', 'dnd5e', 'getDroppedGear', `return class {
      actor = {};
      ${handler}
    }`)(hooks, () => false, { documents: { Item5e: itemClass } }, getDroppedGear);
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
    const Sheet = Function('TidyHooks', 'hasAdvancement', 'foundry', 'dnd5e', 'getDroppedGear', `return class {
      actor = {};
      static unsupportedItemTypes = new Set(['class']);
      _supportedItemTypes = new Set(['spell']);
      ${handler}
    }`)({ dnd5eDropCreateItems() { hooks++; return allow; } }, () => false,
      { utils: { equals: (a,b) => a.type === b.type } },
      { documents: { Item5e: { createWithContents: () => [], createDocuments: docs => docs } } },
      getDroppedGear);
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
