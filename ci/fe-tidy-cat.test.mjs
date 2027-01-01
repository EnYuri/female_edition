import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hideActivityShortcut } from '../tidy-classic/src/integration/activity-shortcuts.js';
import {
  actorActionDisplaySource, actorActivityLabels, actorActivityOfType, catFilteredActivities,
  firstActorActivity, hideCatActivityOnActor, isCatHiddenActivity, updateCatKitStatus,
} from '../tidy-classic/src/integration/cat.js';

function legacyCatSettings(get) {
  return { settings: new Map([['cat.hideActivitiesOnActorSheet', {}]]), get };
}

test('CAT 1.0.2 uses the current role for saves, summaries and shortcuts without reading the removed toggle', () => {
  const settings = new Map([
    ['cat.hideAutomationRowsPlayers', ['activities', 'effects']],
    ['cat.hideAutomationRowsGM', []],
  ]);
  globalThis.game = {
    user: { isGM: false },
    modules: new Map([['cat', { active: true }]]),
    settings: { settings, get(namespace, key) {
      const id = namespace + '.' + key;
      assert.ok(settings.has(id), `Unregistered setting: ${id}`);
      return settings.get(id);
    } },
  };
  const hidden = { type: 'save', flags: { cat: { hidden: true } }, labels: { save: 'DC 18' } };
  const visible = { type: 'save', labels: { save: 'DC 12' } };
  const contents = [hidden, visible];
  const item = { system: { activities: { contents, getByType: () => contents } }, labels: hidden.labels };
  const row = { activities: [{ activity: visible }] };
  assert.equal(actorActivityOfType(item, 'save', row), visible);
  assert.equal(actorActivityLabels(item, row).save, 'DC 12');
  assert.equal(firstActorActivity(item), visible);
  assert.equal(hideActivityShortcut(hidden), true);

  game.user.isGM = true;
  assert.equal(actorActivityOfType(item, 'save'), hidden);
  assert.equal(hideActivityShortcut(hidden), false);
  settings.set('cat.hideAutomationRowsGM', ['activities']);
  assert.equal(hideActivityShortcut(hidden), true);
  game.user.isGM = false;
  settings.set('cat.hideAutomationRowsPlayers', ['effects']);
  assert.equal(hideActivityShortcut(hidden), false);
  assert.equal(firstActorActivity(item), hidden);
});

test('active CAT without a known visibility setting never calls ClientSettings.get', () => {
  let reads = 0;
  globalThis.game = {
    user: { isGM: false },
    modules: new Map([['cat', { active: true }]]),
    settings: { settings: new Map(), get: () => { reads++; } },
  };
  const hidden = { flags: { cat: { hidden: true } } };
  const item = { system: { activities: { contents: [hidden] } } };
  assert.equal(catFilteredActivities(item), undefined);
  assert.equal(hideActivityShortcut(hidden), false);
  assert.equal(reads, 0);
});

test('actor rows use the visible save, attack and distinct damage labels, including when all activities are hidden', () => {
  let hide = true;
  const cat = { active: true };
  globalThis.game = { modules: new Map([['cat', cat]]), settings: legacyCatSettings(() => hide) };
  const flags = { cat: { hidden: true } };
  const cold = { formula: '3d10', label: '3d10 Cold' };
  const fire = { formula: '1d6', label: '1d6 Fire' };
  const hidden = { type: 'save', flags, save: { dc: { value: 18 } }, labels: { save: 'DC 18', damage: [cold] } };
  const visible = { type: 'save', save: { dc: { value: 12 } }, labels: { save: 'DC 12', damage: [fire] },
    activationLabels: { activation: 'Action', range: '30 ft' } };
  const attack = { type: 'attack', labels: { modifier: '+7', damage: [fire] } };
  const activities = {
    contents: Object.freeze([hidden, { type: 'attack', flags }, { ...hidden, flags: {}, isHidden: true }, visible, attack]),
    getByType(type) { return this.contents.filter(a => a.type === type); },
  };
  const labels = Object.freeze({ activation: 'Reaction', save: 'DC 18', damages: [cold, fire] });
  const item = { system: { activities }, labels };
  assert.deepEqual(catFilteredActivities(item), [visible, attack]);
  assert.equal(actorActivityOfType(item, 'save').save.dc.value, 12);
  const summary = actorActivityLabels(item);
  assert.equal(summary.save, 'DC 12');
  assert.equal(summary.activation, 'Action');
  assert.equal(summary.range, '30 ft');
  assert.equal(summary.modifier, '+7');
  assert.deepEqual(summary.damages, [fire]);
  hide = false;
  assert.equal(actorActivityLabels(item), labels);
  assert.equal(actorActivityOfType(item, 'save'), hidden);
  hide = true;
  activities.contents = [hidden];
  assert.deepEqual(catFilteredActivities(item), []);
  assert.equal(actorActivityOfType(item, 'save'), undefined);
  assert.equal(actorActivityLabels(item).save, undefined);
  assert.deepEqual(actorActivityLabels(item).damages, []);
  cat.active = false;
  assert.equal(actorActivityLabels(item), labels);
});

test('a spell with only hidden activities keeps its casting details but no hidden combat data', () => {
  globalThis.game = { modules: new Map([['cat', { active: true }]]), settings: legacyCatSettings(() => true) };
  const hidden = { type: 'save', flags: { cat: { hidden: true } }, activation: { type: 'reaction' } };
  const details = {
    activation: 'Action', range: '60 ft', target: '1 creature', duration: '1 minute',
    concentrationDuration: 'Concentration, 1 minute',
  };
  const item = {
    type: 'spell',
    system: { activities: { contents: [hidden] }, activation: { type: 'action' }, range: { units: 'ft' } },
    labels: Object.freeze({ ...details, save: 'DC 20', modifier: '+9', toHit: '+9', damages: [{ label: '3d10' }] }),
  };
  const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');
  const label = Function('catFilteredActivities', 'localizedActivationTypeLabel',
    'return (' + bundle.match(/^function localizedActivationLabel\([\s\S]*?^\}/m)[0] + ')')(
    catFilteredActivities, type => type?.toUpperCase(),
  );
  for (const row of [undefined, { activities: [] }]) {
    assert.deepEqual(actorActivityLabels(item, row), { ...details, damages: [] });
    assert.equal(label(item, { row }), 'ACTION');
    assert.equal(actorActionDisplaySource(item, row), item.system);
    assert.equal(firstActorActivity(item, row), undefined);
    assert.equal(actorActivityOfType(item, 'save', row), undefined);
    assert.equal(label({ ...item, type: 'feat' }, { row }), '');
  }
  const visible = { activation: { type: 'bonus' }, labels: { range: '30 ft' } };
  const row = { activities: [{ activity: visible }] };
  assert.equal(label(item, { row }), 'BONUS');
  assert.equal(actorActionDisplaySource(item, row), visible);
  assert.equal(actorActivityLabels(item, row).range, '30 ft');
  assert.equal(label(item, { actorSheet: false }), 'REACTION');
});

test('CAT summaries reuse the post-hook row and follow replacements without rechecking visibility', () => {
  let hide = true;
  const modules = new Map([['cat', { active: true }], ['midi-qol', { active: true }]]);
  globalThis.game = { modules, settings: legacyCatSettings(() => hide) };
  const hidden = { type: 'save', flags: { cat: { hidden: true } } };
  const auto = { type: 'save', midiProperties: { automationOnly: true }, labels: { save: 'DC 21' } };
  let checks = 0;
  const visible = { type: 'save', labels: { save: 'DC 12' }, get isHidden() { checks++; return false; } };
  const item = { system: { activities: { contents: [hidden, auto, visible] } } };
  const row = { activities: [{ activity: visible }] };
  const list = catFilteredActivities(item, row);
  assert.deepEqual(list, [visible]);
  assert.equal(catFilteredActivities(item, row), list);
  assert.equal(firstActorActivity(item, row), visible);
  assert.equal(actorActivityOfType(item, 'save', row), visible);
  assert.equal(actorActivityLabels(item, row).save, 'DC 12');
  assert.equal(checks, 0);
  row.activities = [];
  assert.deepEqual(catFilteredActivities(item, row), []);
  row.activities = undefined;
  assert.equal(firstActorActivity(item, row), undefined);
  row.activities = {};
  assert.deepEqual(catFilteredActivities(item, row), []);
  row.activities = [null, {}, { activity: visible }];
  assert.deepEqual(catFilteredActivities(item, row), [visible]);
  hide = false;
  const next = { activities: [{ activity: hidden }, { activity: visible }] };
  assert.deepEqual(catFilteredActivities(item, next), [hidden, visible]);
  assert.equal(checks, 0);
  modules.get('cat').active = false;
  assert.equal(catFilteredActivities(item, next), undefined);
});

test('Classic character and action tabs pass the same prepared row to grouping and damage', async () => {
  const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');
  const actor = { items: [{ id: 'item' }] };
  const row = { includeInCharacterSheetTab: true, activities: [{ activity: { id: 'visible' } }] };
  const itemContext = { item: row };
  const read = name => {
    const start = bundle.indexOf('async function ' + name + '(');
    assert.notEqual(start, -1);
    const definition = bundle.slice(start, bundle.indexOf('\n}', start) + 2);
    return Function('isItemInActionList', 'mapActionItem', 'buildActionSections', 'CONSTANTS', 'error',
      'return (' + definition + ')')(
      (item, mode, prepared) => prepared === row,
      (item, formulas, prepared) => ({ item, prepared }),
      (parent, actions, rows) => {
        assert.equal(rows, itemContext);
        return [{ actions }];
      },
      { SECTION_TYPE_CUSTOM: 'custom' },
      (message, notify, error) => { throw error; },
    );
  };
  const actions = await read('getActorActionSections')(actor, itemContext);
  const character = await read('getCharacterSheetTabActionSections')(actor, { itemContext });
  for (const sections of [actions, character]) assert.equal(sections[0].actions[0].prepared, row);
});

test('standalone CAT cards exclude active Midi automation, unavailable activities and riders', () => {
  const midi = { active: true };
  globalThis.game = {
    modules: new Map([['cat', { active: true }], ['midi-qol', midi]]), settings: legacyCatSettings(() => true),
  };
  const hidden = { flags: { cat: { hidden: true } } };
  const auto = { midiProperties: { automationOnly: true } };
  const blocked = { isHidden: false, canUse: false };
  const visible = { id: 'normal', canUse: true };
  const item = {
    flags: { dnd5e: { riders: { activity: ['rider'] } } },
    system: { activities: { contents: [hidden, auto, blocked, { id: 'rider' }, visible] } },
  };
  assert.deepEqual(catFilteredActivities(item), [visible]);
  midi.active = false;
  assert.deepEqual(catFilteredActivities(item), [auto, blocked, visible]);
});

test('Classic item menus check the live activity, and pin counts follow the actor activity list', () => {
  const read = path => readFileSync(new URL('../tidy-classic/src/sheets/classic/' + path, import.meta.url), 'utf8');
  const tab = read('item/tabs/ItemActivitiesTab.svelte');
  assert.match(tab, /activityDoc = context\.item\.system\.activities\.get\(activity\.id\)/);
  assert.match(tab, /data-configurable=\{activityDoc && Activities\.isConfigurable\(activityDoc\)\}/);
  const pin = read('actor/parts/SheetPinItem.svelte');
  assert.match(pin, /catFilteredActivities\(ctx\.document, context\.itemContext\?\.\[ctx\.document\.id\]\)/);
  assert.doesNotMatch(pin, /system\.activities\??\.size/);
});

test('Classic action grouping skips leading hidden CAT activities without changing item order', () => {
  let hide = true;
  const cat = { active: true };
  globalThis.game = { modules: new Map([['cat', cat]]), settings: legacyCatSettings(() => hide) };
  const reaction = { flags: { cat: { hidden: true } }, activation: { type: 'reaction' } };
  const action = { activation: { type: 'action' } };
  const activities = { contents: Object.freeze([reaction, reaction, action]) };
  const item = { system: { activities } };
  assert.equal(firstActorActivity(item), action);
  hide = false;
  assert.equal(firstActorActivity(item), reaction);
  hide = true;
  activities.contents = [reaction];
  assert.equal(firstActorActivity(item), undefined);
  cat.active = false;
  assert.equal(firstActorActivity(item), reaction);
});

test('CAT visibility follows the setting without removing stored activities', () => {
  const activity = Object.freeze({ flags: { cat: { hidden: true } } });
  const cat = { active: true };
  let hide = false;
  globalThis.game = { modules: new Map([['cat', cat]]), settings: legacyCatSettings((namespace, key) => {
    assert.equal(namespace + '.' + key, 'cat.hideActivitiesOnActorSheet');
    return hide;
  }) };
  assert.equal(isCatHiddenActivity(activity), true);
  for (hide of [false, true, false]) assert.equal(hideCatActivityOnActor(activity), hide);
  hide = true;
  assert.equal(hideCatActivityOnActor({ flags: {} }), false);
  cat.active = false;
  assert.equal(isCatHiddenActivity(activity), false);
  assert.equal(hideCatActivityOnActor(activity), false);
});

test('a missing or broken CatKit API only clears the badge on the Classic sheet', t => {
  globalThis.game = { modules: new Map([['cat', { active: true }]]) };
  const automationUtils = { getAutomationStatus: () => -2 };
  globalThis.cat = {
    utils: { automationUtils },
    lib: { constants: { automationStatus: { UNAVAILABLE: -2 }, MEDKIT_STATUSES: {} } },
  };
  const button = { dataset: { medkitStatus: 'available' } };
  const element = { classList: { contains: () => true }, querySelector: () => button };
  const warn = t.mock.method(console, 'warn', () => {});
  updateCatKitStatus({ documentName: 'Item' }, element);
  assert.equal(button.dataset.medkitStatus, undefined);
  assert.equal(warn.mock.callCount(), 0);
  button.dataset.medkitStatus = 'available';
  automationUtils.getAutomationStatus = () => { throw Error('CAT unavailable'); };
  updateCatKitStatus({ documentName: 'Actor', type: 'character' }, element);
  assert.equal(button.dataset.medkitStatus, undefined);
  assert.equal(warn.mock.callCount(), 1);
});

test('CatKit uses CAT status codes on the intended Classic headers and clears stale color', () => {
  const catModule = { active: true };
  globalThis.game = { modules: new Map([['cat', catModule]]) };
  let code;
  let source;
  globalThis.cat = {
    utils: { automationUtils: { getAutomationStatus: () => code }, documentUtils: { getSource: () => source } },
    lib: { constants: {
      MEDKIT_STATUSES: { UNKNOWN: 'unknown', AVAILABLE: 'available', OUTDATED: 'outdated', UP_TO_DATE: 'up-to-date', CONFIGURABLE: 'configurable' },
      automationStatus: { UNAVAILABLE: -2, AVAILABLE: -1, OUTDATED: 0, UP_TO_DATE: 1, CONFIGURABLE: 2, GENERIC: 3 },
    } },
  };
  const button = { dataset: {} };
  const element = { classList: new Set(['classic']), querySelector: () => button };
  element.classList.contains = element.classList.has;
  const item = { documentName: 'Item' };
  for (const [value, status] of [[-1, 'available'], [0, 'outdated'], [1, 'up-to-date'], [2, 'configurable'], [3, 'configurable']]) {
    code = value;
    updateCatKitStatus(item, element);
    assert.equal(button.dataset.medkitStatus, status);
  }
  code = -2;
  source = 'module';
  updateCatKitStatus(item, element);
  assert.equal(button.dataset.medkitStatus, 'unknown');
  source = 'none';
  updateCatKitStatus(item, element);
  assert.equal(button.dataset.medkitStatus, undefined);
  updateCatKitStatus({ documentName: 'Actor', type: 'npc' }, element);
  assert.equal(button.dataset.medkitStatus, undefined);
  updateCatKitStatus({ documentName: 'Actor', type: 'character' }, element);
  assert.equal(button.dataset.medkitStatus, 'unknown');
  code = 0;
  catModule.active = false;
  updateCatKitStatus(item, element);
  assert.equal(button.dataset.medkitStatus, 'unknown');
});
