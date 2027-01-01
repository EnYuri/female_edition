import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readOptionalSetting } from '../tidy-classic/src/integration/optional-settings.js';

const bundle = readFileSync(new URL('../tidy-classic/dist/tidy-classic.js', import.meta.url), 'utf8');
const definition = name => bundle.match(
  new RegExp('^(?:async )?(?:class|function) ' + name + '\\b[\\s\\S]*?^\\}', 'm')
)[0];

test('a broken setting getter is isolated and can recover without reloading', t => {
  const settings = new Map([['test.enabled', {}]]);
  const warn = t.mock.method(console, 'warn', () => {});
  globalThis.game = { settings: { settings, get() { throw Error('module not ready'); } } };
  assert.equal(readOptionalSetting('test', 'enabled'), undefined);
  assert.equal(warn.mock.callCount(), 1);
  game.settings.get = () => false;
  assert.equal(readOptionalSetting('test', 'enabled'), false);
});

test('an unavailable third-party setting disables only the affected control', () => {
  const failures = [];
  const runtime = name => Function('error', 'return ' + definition(name))(
    (message, notify, details) => failures.push({ notify, details })
  );
  const headers = runtime('HeaderControlsRuntime');
  const summaries = runtime('ItemSummaryRuntime');
  const fail = () => { throw Error('unregistered setting'); };
  const sheet = { document: { isOwner: true } };
  const broken = Object.freeze({ visible: fail });
  headers.registerHeaderControls([broken, { visible() { return this.document.isOwner; } }, { visible: false }]);
  const [bad, good, hidden] = headers.getHeaderControls({ documentName: 'Actor', documentType: 'character' });
  assert.equal(bad.visible.call(sheet), false);
  assert.equal(broken.visible, fail);
  assert.equal(good.visible.call(sheet), true);
  sheet.document.isOwner = false;
  assert.equal(good.visible.call(sheet), false);
  assert.equal(hidden.visible, false);

  const item = {};
  const normal = summaries.getItemSummaryCommands(item);
  const command = { enabled: params => params.item === item };
  summaries.registerItemSummaryCommands([{ enabled: fail }, command]);
  assert.deepEqual(summaries.getItemSummaryCommands(item), [...normal, command]);
  assert.deepEqual(failures.map(f => f.notify), [false, false]);
});

test('a rejected custom content provider does not abort sheet preparation or skip later providers', async () => {
  const failures = [];
  class Renderer { async render(data) { return data.name; } }
  const manager = Function('HandlebarsTemplateRenderer', 'error',
    [definition('getEnabledContent'), definition('mapRenderableContent'),
      'return ' + definition('CustomContentManager')].join('\n'))(
    Renderer, (...args) => failures.push(args)
  );
  const parts = await manager.prepareContentForRender({ name: 'actor' }, [
    { content: { type: 'html', html: 'first' } },
    { content: new Renderer(), async getData() { throw Error('integration not ready'); } },
    { content: new Renderer() },
  ]);
  assert.deepEqual(parts.map(p => p.content.html), ['first', 'actor']);
  assert.equal(failures.length, 1);
  assert.equal(failures[0][1], false);
});

test('Drakkenheim providers skip incomplete settings and never query missing keys', () => {
  const settings = new Map();
  const reads = [];
  const game = { settings: { settings, get(ns, key) {
    reads.push(ns + '.' + key);
    return settings.get(ns + '.' + key);
  } } };
  const version = Function('game', 'DRAKKENHEIM_CORE_CONSTANTS',
    definition('readOptionalSetting') + '\nreturn ' + definition('contaminationTabVersion'))(
    game, { SETTING_DISABLE_TAB: 'DISABLE_TAB', SETTING_VERSION: 'VERSION' }
  );
  for (const id of ['drakkenheim-core', 'drakkenheim-monsters', 'drakkenheim-scgd']) {
    reads.length = 0;
    assert.equal(version(id), undefined);
    assert.deepEqual(reads, []);
    settings.set(id + '.DISABLE_TAB', false);
    assert.equal(version(id), undefined);
    assert.deepEqual(reads, [id + '.DISABLE_TAB']);
    settings.set(id + '.VERSION', 'modern');
    assert.equal(version(id), 'modern');
    settings.set(id + '.DISABLE_TAB', true);
    assert.equal(version(id), undefined);
  }
});
