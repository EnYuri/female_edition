import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { protectQuadronePlutoniumMove } from '../tidy-classic/src/integration/quadrone-drops.js';

const quadrone = { options: { classes: ['tidy5e-sheet', 'actor', 'quadrone'] } };
const item = plutonium => ({ type: 'loot', system: {}, flags: { plutonium } });
const bag = (...contents) => ({ type: 'container', system: { contents } });

test('only Quadrone moves redirected by a Plutonium importer become copies', t => {
  const notices = [];
  const previous = globalThis.ui;
  globalThis.ui = { notifications: { info: key => notices.push(key) } };
  t.after(() => { globalThis.ui = previous; });

  for (const flags of [{ propDroppable: 'item' }, { propDroppable: 'classFeature' },
    { type: 'currency', currency: { gp: 4 }, isStandardDragDrop: true }]) {
    const event = { _behavior: 'move' };
    const options = { event, behavior: 'move' };
    assert.equal(protectQuadronePlutoniumMove(quadrone, [item(flags)], options), undefined);
    assert.equal(options.behavior, 'copy');
    assert.equal(event._behavior, 'move');
  }
  for (const flags of [undefined, { propDroppable: 'spell' },
    { propDroppable: 'item', isDirectImport: true }, { propDroppable: 'feat', isStandardDragDrop: true }]) {
    const options = { behavior: 'move' };
    protectQuadronePlutoniumMove(quadrone, [item(flags)], options);
    assert.equal(options.behavior, 'move');
  }
  for (const behavior of ['move', 'copy']) {
    const options = { behavior };
    const classic = { options: { classes: ['tidy5e-sheet', 'classic'] } };
    protectQuadronePlutoniumMove(classic, [item({ propDroppable: 'item' })], options);
    assert.equal(options.behavior, behavior);
  }
  protectQuadronePlutoniumMove(quadrone, [item({ propDroppable: 'item' })], { behavior: 'copy' });
  assert.deepEqual(notices, Array(3).fill('TIDY5E.QuadronePlutoniumMoveAsCopy'));
});

test('Quadrone stops mixed moves before creation, including nested and unloaded bags', t => {
  const previous = globalThis.ui;
  globalThis.ui = { notifications: { warn: key => assert.equal(key, 'TIDY5E.QuadronePlutoniumBatchMove') } };
  t.after(() => { globalThis.ui = previous; });
  const options = { behavior: 'move' };
  const affected = item({ propDroppable: 'feat' });
  const packed = { type: 'container', pack: 'items', system: { get contents() { throw Error('async lookup'); } } };
  for (const items of [[item(), affected], [bag(bag(affected))], [packed]]) {
    assert.equal(protectQuadronePlutoniumMove(quadrone, items, options), false);
  }
  assert.equal(protectQuadronePlutoniumMove(quadrone, [bag(bag(item())), item()], options), undefined);
  assert.equal(options.behavior, 'move');
});

test('Quadrone member rows use the Classic transfer path with the receiving actor permissions', async () => {
  const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');
  const base = bundle.slice(bundle.indexOf('class Tidy5eActorSheetClassicV2Base2 extends'));
  const method = base.match(/^ {4}async _onDropCreateItems\([^\n]+\n[\s\S]*?^ {4}\}/m)[0];
  const game = { packs: new Map([['items', { locked: true }]]) };
  const Sheet = Function('game', 'return class {' + method + '}')(game);
  const sheet = new Sheet();
  sheet.actor = { uuid: 'Actor.member', isOwner: true };
  sheet.isEditable = true;
  const calls = [];
  sheet._onDropItemCreate = (items, event, behavior) => { calls.push(behavior); return items; };
  const source = { parent: { uuid: 'Actor.other' }, isOwner: true };
  const move = { _behavior: 'move' };
  assert.deepEqual(await sheet._onDropCreateItems(move, [source]), [source]);
  assert.deepEqual(await sheet._onDropCreateItems({}, [source]), [source]);
  assert.deepEqual(await sheet._onDropCreateItems(move, [source], { behavior: 'copy' }), [source]);
  for (const blocked of [{ ...source, parent: sheet.actor }, { ...source, isOwner: false }, { ...source, pack: 'items' }]) {
    assert.deepEqual(await sheet._onDropCreateItems(move, [blocked]), []);
  }
  sheet.actor.pack = 'items';
  assert.deepEqual(await sheet._onDropCreateItems(move, [{ ...source, pack: 'items' }]), []);
  assert.deepEqual(await sheet._onDropCreateItems({ _behavior: 'none' }, [source]), []);
  sheet.actor.isOwner = false;
  assert.deepEqual(await sheet._onDropCreateItems({}, [source]), []);
  sheet.actor.isOwner = true;
  sheet.isEditable = false;
  assert.deepEqual(await sheet._onDropCreateItems({}, [source]), []);
  assert.deepEqual(calls, ['move', 'copy', 'copy']);
});
