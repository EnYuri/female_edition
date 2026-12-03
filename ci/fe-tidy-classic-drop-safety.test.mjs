import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMoveDocuments, createMovedItems, getDroppedGear, preparePlutoniumMoveData } from '../tidy-classic/src/utils/move-items.js';
import { watchAdvancementMove } from '../tidy-classic/src/utils/advancement-move.js';
import {
  canCopyActivity,
  resolveDroppedActivity,
} from '../tidy-classic/src/foundry/activity-drop-compat.js';
import {
  matchesEffectOrigin,
  prepareDroppedEnchantment,
} from '../tidy-classic/src/foundry/enchantment-drop-compat.js';

test('a declined move keeps its source while completed moves remove only theirs', async () => {
  const calls = [];
  const items = [{ id: 'declined' }, { id: 'created' }];
  const result = await createMovedItems(
    items,
    async (item) => {
      calls.push(`create:${item.id}`);
      return item.id === 'declined'
        ? { documents: [] }
        : { documents: [{ id: 'replacement' }] };
    },
    async (item) => calls.push(`delete:${item.id}`),
  );
  assert.deepEqual(result, [{ id: 'replacement' }]);
  assert.deepEqual(calls, ['create:declined', 'create:created', 'delete:created']);
});

test('a failed creation never deletes its source', async () => {
  let deleted = false;
  await assert.rejects(
    createMovedItems([{}], async () => { throw Error('creation failed'); },
      async () => { deleted = true; }),
    /creation failed/,
  );
  assert.equal(deleted, false);
});

test('Classic container drops convert NPC gear and remove only a confirmed move source', async () => {
  const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');
  const body = bundle.slice(bundle.indexOf('class Tidy5eContainerSheetClassic extends'));
  const method = name => body.match(new RegExp('^  async ' + name + '\\([^\\n]+\\n[\\s\\S]*?^  \\}', 'm'))[0];
  const events = [];
  let result;
  const gear = { type: 'weapon', _id: 'gear' };
  const source = {
    actor: { system: { isNPC: true } },
    system: { asGear: () => gear },
    async delete() { events.push('delete source'); },
  };
  const docs = {
    async createScrollFromSpell(item, options) {
      assert.deepEqual(options.flags, item.flags);
      events.push('cancel scroll');
      return null;
    },
    async createWithContents([item], { transformAll }) {
      assert.equal(item, gear);
      const data = await transformAll(item, { container: 'bag' });
      return data ? [data] : [];
    },
    async createDocuments() {
      events.push('create');
      if (result === 'reject') throw Error('creation failed');
      return result;
    },
  };
  let stack = null;
  const Sheet = Function('getDroppedGear', 'Item', 'dnd5e', 'FoundryAdapter', 'CONSTANTS', 'ui', 'settings',
    `${preparePlutoniumMoveData}
    ${createMoveDocuments}
    return class { ${method('_onDropItem')} ${method('_onDropSingleItem')} }`)(
    getDroppedGear, { implementation: { fromDropData: async () => source } }, { documents: { Item5e: docs } },
    { onDropStackConsumablesForActor: () => stack }, { ITEM_TYPE_SPELL: 'spell' },
    { notifications: { warn: () => events.push('incomplete') } },
    { value: { includeFlagsInSpellScrollCreation: true } });
  const sheet = new Sheet();
  sheet.item = { id: 'bag', uuid: 'Actor.to.Item.bag', isOwner: true, actor: {}, system: { allContainers: () => [] } };
  const drop = behavior => sheet._onDropItem({}, {}, behavior);
  result = 'reject';
  await assert.rejects(drop('move'), /creation failed/);
  result = [];
  await drop('move');
  result = [{ id: 'gear' }];
  await drop('copy');
  await drop('move');
  assert.deepEqual(events.splice(0), ['create', 'create', 'create', 'create', 'delete source']);
  stack = Promise.resolve(null);
  await drop('move');
  stack = Promise.resolve({});
  await drop('copy');
  await drop('move');
  assert.deepEqual(events, ['delete source']);
  assert.equal(getDroppedGear(source, source.actor), source);
  assert.equal(getDroppedGear(source, null), source);
  stack = null;
  source.type = gear.type = 'container';
  source.system.allContainedItems = new Set([{}]);
  events.length = 0;
  assert.deepEqual(await drop('move'), []);
  assert.deepEqual(events, ['incomplete']);
  gear.type = 'spell';
  gear.flags = { dnd5e: {} };
  events.length = 0;
  assert.deepEqual(await drop('move'), []);
  assert.deepEqual(events, ['cancel scroll']);
});

test('a cleanup veto stops the move batch and reports the copies remaining at the destination', async () => {
  const errors = [];
  const docs = {
    createDocuments: async () => [{ id: 'bag' }],
    deleteDocuments: async () => [],
  };
  const create = Function('dnd5e', 'ui', `return (${createMoveDocuments})`)(
    { documents: { Item5e: docs } }, { notifications: { error: key => errors.push(key) } });
  const source = { type: 'container', system: { allContainedItems: new Set(['child']) } };
  await assert.rejects(createMovedItems([source], async item => ({
    documents: await create(item, [{ _id: 'bag' }, { _id: 'child' }], {}),
  }), () => assert.fail('source deleted')), /rollback/);
  assert.deepEqual(errors, ['TIDY5E.ClassicMoveCleanupFailed']);
});

test('all Classic move targets preserve deep bags and roll back a child veto before a retry', async t => {
  const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');
  const actorHandlers = [...bundle.matchAll(/^ {4}async _onDropItemCreate\([^\n]+\n[\s\S]*?^ {4}\}/gm)]
    .map(match => match[0]).filter(body => body.includes('TidyHooks.dnd5eDropCreateItems'));
  assert.equal(actorHandlers.length, 2);
  const container = bundle.slice(bundle.indexOf('class Tidy5eContainerSheetClassic extends'));
  const containerHandler = container.match(/^ {2}async _onDropItem\([^\n]+\n[\s\S]*?^ {2}\}/m)[0];
  for (const [name, handler] of [
    ['actor', actorHandlers[0]], ['group', actorHandlers[1]], ['container', containerHandler],
  ]) {
    await t.test(name, async () => {
      const target = { pack: 'world.target' };
      const stored = new Set(['unrelated']);
      const warnings = [];
      let deleted = false;
      let attempt = 0;
      let veto = true;
      const source = {
        _id: 'bag', uuid: 'Item.bag', type: 'container',
        system: { container: null, allContainedItems: Promise.resolve(new Set([1, 2, 3])) },
        delete() { deleted = true; },
      };
      const docs = {
        createWithContents() {
          attempt++;
          return ['bag', 'inner', 'loot'].map(part => ({ _id: part + attempt }));
        },
        createDocuments(data, options) {
          assert.deepEqual(options, { parent: target, pack: target.pack, keepId: true });
          const created = data.filter(item => !veto || !item._id.startsWith('inner'));
          for (const item of created) stored.add(item._id);
          return created.map(item => ({ id: item._id }));
        },
        deleteDocuments(ids, options) {
          assert.deepEqual(options, { parent: target, pack: target.pack, deleteContents: false });
          for (const id of ids) assert.ok(stored.delete(id));
          return ids.map(id => ({ id }));
        },
      };
      const Sheet = Function('dnd5e', 'ui', 'Item', 'fromUuid', 'TidyHooks', 'hasAdvancement',
        'createMovedItems', 'getDroppedGear', `${preparePlutoniumMoveData}
        ${createMoveDocuments}
        return class { ${handler} }`)(
        { documents: { Item5e: docs } }, { notifications: { warn: key => warnings.push(key) } },
        { implementation: { fromDropData: () => source } }, () => source,
        { dnd5eDropCreateItems: () => true }, () => false, createMovedItems, getDroppedGear);
      const app = new Sheet();
      app.actor = target;
      app.item = { actor: target, pack: target.pack, isOwner: true, uuid: 'Item.target', system: { allContainers: () => [] } };
      const move = () => app._onDropItemCreate
        ? app._onDropItemCreate(source, {}, 'move') : app._onDropItem({}, {}, 'move');

      assert.deepEqual(await move(), []); // System omitted the deepest descendant.
      assert.deepEqual([...stored], ['unrelated']);
      assert.equal(deleted, false);

      source.system.allContainedItems = new Set([1, 2]);
      assert.deepEqual(await move(), []); // preCreateItem vetoed the inner bag only.
      assert.deepEqual([...stored], ['unrelated']);
      assert.equal(deleted, false);
      assert.deepEqual(warnings, Array(2).fill('TIDY5E.ClassicContainerMoveIncomplete'));

      veto = false;
      assert.equal((await move()).length, 3);
      assert.equal(deleted, true);
      assert.deepEqual([...stored], ['unrelated', 'bag3', 'inner3', 'loot3']);
    });
  }
});

test('a cancelled document creation never deletes its source', async () => {
  let deleted = false;
  const result = await createMovedItems([{}], async () => ({ documents: [] }),
    async () => { deleted = true; });
  assert.deepEqual(result, []);
  assert.equal(deleted, false);
});

test('a move waits for source deletion before returning', async () => {
  let finishDelete;
  let finished = false;
  const pending = createMovedItems([{}], async () => ({ documents: [{}] }), () =>
    new Promise((resolve) => { finishDelete = resolve; }));
  pending.then(() => { finished = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false);
  finishDelete();
  await pending;
  assert.equal(finished, true);
});

test('a confirmed stack or class transfer removes the source without new documents', async () => {
  const deleted = [];
  const items = [{ id: 'stack' }, { id: 'level-up' }, { id: 'dialog' }];
  const result = await createMovedItems(items,
    async (item) => ({ documents: [], transferred: item.id !== 'dialog' }),
    async (item) => deleted.push(item.id));
  assert.deepEqual(result, []);
  assert.deepEqual(deleted, ['stack', 'level-up']);
});

function makeHooks() {
  const listeners = new Map();
  return {
    on(name, fn) { listeners.set(name, fn); },
    off(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
    call(name, ...args) { listeners.get(name)?.(...args); },
    count() { return listeners.size; },
  };
}

test('advancement move deletes only after its own manager completes', async () => {
  const hooks = makeHooks();
  const manager = new EventTarget();
  const source = { uuid: 'Item.source', _stats: { modifiedTime: 10 },
    async delete() { this.deleted = true; } };
  watchAdvancementMove(manager, source, {
    hooks, resolveSource: async () => source,
  });
  hooks.call('dnd5e.advancementManagerComplete', new EventTarget());
  assert.equal(source.deleted, undefined);
  hooks.call('dnd5e.advancementManagerComplete', manager);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(source.deleted, true);
  assert.equal(hooks.count(), 0);
});

test('closing advancement without completion preserves the source and removes the listener', () => {
  const hooks = makeHooks();
  const manager = new EventTarget();
  const source = { uuid: 'Item.source', async delete() { this.deleted = true; } };
  watchAdvancementMove(manager, source, {
    hooks, resolveSource: async () => source,
  });
  manager.dispatchEvent(new Event('close'));
  hooks.call('dnd5e.advancementManagerComplete', manager);
  assert.equal(source.deleted, undefined);
  assert.equal(hooks.count(), 0);
});

test('legacy advancement close also preserves the source and cleans both hooks', () => {
  const hooks = makeHooks();
  const manager = {};
  const source = { uuid: 'Item.source', async delete() { this.deleted = true; } };
  watchAdvancementMove(manager, source, {
    hooks, resolveSource: async () => source,
  });
  hooks.call('closeAdvancementManager', manager);
  hooks.call('dnd5e.advancementManagerComplete', manager);
  assert.equal(source.deleted, undefined);
  assert.equal(hooks.count(), 0);
});

test('advancement preserves a source edited while the dialog was open', async () => {
  const hooks = makeHooks();
  const manager = new EventTarget();
  let warned = false;
  const current = { uuid: 'Item.source', _stats: { modifiedTime: 11 },
    async delete() { this.deleted = true; } };
  watchAdvancementMove(manager, { uuid: current.uuid, _stats: { modifiedTime: 10 } }, {
    hooks, resolveSource: async () => current,
    onSourceChanged: () => { warned = true; },
  });
  hooks.call('dnd5e.advancementManagerComplete', manager);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(warned, true);
  assert.equal(current.deleted, undefined);
});

test('enchantment drops retain the appropriate origin for both dnd5e schemas', () => {
  const source = { id: 'effect', parent: { uuid: 'Item.source' }, origin: null };
  const oldData = { origin: null, system: {} };
  assert.deepEqual(prepareDroppedEnchantment(source, oldData), {
    enchantmentProfile: 'effect', activityId: undefined,
  });
  assert.equal(oldData.origin, 'Item.source');
  assert.equal(matchesEffectOrigin({ ...source, origin: 'Item.target' }, 'Item.target'), true);

  const modern = {
    ...source,
    matchesOrigin: (uuid) => uuid === 'Item.target',
    system: { isOnActivity: true },
    parent: { uuid: 'Item.source', system: { activities: {
      getByType: () => [{ id: 'activity', effects: [{ _id: 'effect' }] }],
    } } },
  };
  const modernData = { origin: null, transfer: false, system: { origin: { item: null } } };
  assert.equal(matchesEffectOrigin(modern, 'Item.target'), true);
  assert.deepEqual(prepareDroppedEnchantment(modern, modernData), {
    enchantmentProfile: 'effect', activityId: 'activity',
  });
  assert.equal(modernData.system.origin.item, 'Item.source');
  assert.equal(modernData.transfer, true);
  assert.equal(modernData.origin, null);
});

test('Classic action sections expose their own drop target and leave the inventory flag to the adapter', () => {
  const read = path => readFileSync(new URL('../tidy-classic/src/' + path, import.meta.url), 'utf8');
  assert.match(read('sheets/classic/actor/tabs/ActorActionsTab.svelte'),
    /<ItemTable\s+key=\{section.key\}\s+data-custom-section=\{section.custom \? true : null\}/);
  for (const file of ['sheets/classic/Tidy5eActorSheetClassicV2Base.svelte.ts', 'mixins/Tidy5eActorSheetBaseMixin.ts']) {
    const drop = read(file).split('async _onDropItem(')[1].split('async _onDropItemCreate(')[0];
    assert.match(drop, /return FoundryAdapter\.onSortItemForActor\(/);
    assert.doesNotMatch(drop, /TidyFlags\.section\.(set|unset)|item\.update\(/);
  }
});

test('the Classic call sites use the guarded move, scroll, and enchantment paths', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const base = read('../tidy-classic/src/sheets/classic/Tidy5eActorSheetClassicV2Base.svelte.ts');
  assert.match(base, /return createMovedItems\(/);
  assert.match(base, /if \(await stacked && move\) move\.transferred = true/);
  for (const sheet of ['Tidy5eCharacterSheet', 'Tidy5eNpcSheet', 'Tidy5eKgarVehicleSheet']) {
    assert.match(read(`../tidy-classic/src/sheets/classic/${sheet}.svelte.ts`),
      /return scroll\?\.toObject\?\.\(\) \?\? false/);
  }
  assert.match(read('../tidy-classic/src/sheets/classic/Tidy5eCharacterSheet.svelte.ts'),
    /if \(updated && move\) move\.transferred = true/);
  assert.match(base, /this\._watchAdvancementMove\(manager, move\)/);
  assert.match(read('../tidy-classic/src/sheets/classic/Tidy5eItemSheetClassic.svelte.ts'),
    /options\.dnd5e = prepareDroppedEnchantment\(/);
});

test('activity drops resolve UUID payloads and check item compatibility', () => {
  const src = readFileSync(new URL(
    '../tidy-classic/src/sheets/classic/Tidy5eItemSheetClassic.svelte.ts',
    import.meta.url), 'utf8');
  assert.match(src, /resolveDroppedActivity\(transfer, Activity, fromUuid\)/);
  assert.match(src, /activity\.parent === source\?\.parent/);
  assert.match(src, /canCopyActivity\(config, this\.item\)/);
});

test('activity resolution accepts UUID and inline drag data', async () => {
  const fromUuid = async (uuid) => ({ uuid });
  const Activity = { fromDropData: async (data) => ({ transfer: data }) };
  assert.deepEqual(await resolveDroppedActivity({ uuid: 'Item.x.Activity.y' }, Activity, fromUuid),
    { transfer: { uuid: 'Item.x.Activity.y' } });
  assert.deepEqual(await resolveDroppedActivity({ data: { type: 'utility' } }, Activity, fromUuid),
    { transfer: { data: { type: 'utility' } } });
  assert.deepEqual(await resolveDroppedActivity({ uuid: 'Item.x.Activity.y' }, null, fromUuid),
    { uuid: 'Item.x.Activity.y' });
  assert.equal(await resolveDroppedActivity({}, null, fromUuid), null);
});

test('activity copies respect configuration and item availability', () => {
  const item = { id: 'target' };
  assert.equal(canCopyActivity(null, item), false);
  assert.equal(canCopyActivity({ configurable: false }, item), false);
  assert.equal(canCopyActivity({ configurable: true,
    documentClass: { availableForItem: () => false } }, item), false);
  assert.equal(canCopyActivity({ configurable: true,
    documentClass: { availableForItem: () => true } }, item), true);
});
