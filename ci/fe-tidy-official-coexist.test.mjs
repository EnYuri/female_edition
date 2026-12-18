import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyTidySheetClasses } from '../tidy-classic/src/utils/sheet-classes.js';

const root = fileURLToPath(new URL('../tidy-classic/src/', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');

test('Tidy 15 row and icon invalidation fixes reach nested imports before Classic opens', () => {
  const hooks = {};
  const game = { modules: new Map([['tidy5e-sheet', { active: false }]]) };
  const secret = ':is(:is(.tidy5e-sheet secret-block, .tidy5e-sheet .secret-block) .reveal, :is(.tidy5e-sheet secret-block, .tidy5e-sheet .secret-block) .gm-only) + *';
  const ability = ':is(.tidy5e-sheet:where(.application) .ability-roll-button:hover, .tidy5e-sheet:where(.application) .ability-roll-button:active, .tidy5e-sheet:where(.application) .ability-roll-button:focus, .tidy5e-sheet:where(.application) .ability-roll-button:focus-within) ~ *';
  const preview = '.tidy5e-sheet:where(.application):where(.tidy-sheet-settings) .color-picker-preview[style^="--bg-color"]';
  const selectors = [secret, ability, `${preview} i`, `${preview}:hover i`,
    `${preview}:focus i`, '.tidy5e-sheet .other + *',
    ':is(.unrelated, .tidy5e-sheet .ability-roll-button:focus-within) ~ *',
    ':is(.tidy5e-sheet, .tidy5e-sheet .ability-roll-button:focus-within) ~ *'];
  const makeSheet = id => ({
    href: `https://example.test/game/modules/${id}/main.css?v=15`,
    cssRules: selectors.map(selectorText => ({ type: 1, selectorText })),
  });
  const imported = sheet => ({ type: 3, styleSheet: sheet });
  const main = makeSheet('tidy5e-sheet'), other = makeSheet('other');
  const entry = { href: main.href.replace('main.css', 'tidy5e-sheet.css'), cssRules: [imported(main)] };
  const doc = { styleSheets: [{ get cssRules() { throw new Error('cross-origin'); } },
    { cssRules: [imported(other), imported(entry)] }] };
  const register = (name, callback) => { hooks[name] = callback; };
  Function('game', 'document', 'Hooks', read('../../scripts/fe-tidy-override.js'))(
    game, doc, { once: register, on: register });
  const get = sheet => sheet.cssRules.map(rule => rule.selectorText);
  hooks.setup();
  assert.deepEqual(get(main), selectors);
  game.modules.get('tidy5e-sheet').active = true;
  hooks.setup();
  const expected = selectors.map((s, i) => i < 2 ? s.slice(0, -1) + ':where(.tidy5e-sheet *)' : s);
  expected[2] = `${preview} :where(.fa-palette):is(i)`;
  expected[3] = `${preview}:hover :where(.fa-palette):is(i)`;
  assert.deepEqual(get(main), expected);
  hooks.ready();
  assert.deepEqual(get(main), expected);
  assert.deepEqual(get(other), selectors);
  const detached = makeSheet('tidy5e-sheet');
  hooks.openDetachedWindow('id', { document: { styleSheets: [detached] } });
  assert.deepEqual(get(detached), expected);

  const pending = imported(null);
  const late = makeSheet('tidy5e-sheet');
  let onLoad;
  hooks.openDetachedWindow('late', {
    document: { readyState: 'interactive', styleSheets: [{ cssRules: [pending] }] },
    addEventListener(name, callback, options) {
      assert.equal(name, 'load');
      assert.equal(options.once, true);
      onLoad = callback;
    },
  });
  pending.styleSheet = late;
  onLoad();
  assert.deepEqual(get(late), expected);
});

test('Classic frames and detached menus opt out of the official Quadrone CSS root', (t) => {
  const modules = new Map();
  const previous = globalThis.game;
  globalThis.game = { modules };
  t.after(() => { globalThis.game = previous; });

  for (const active of [false, true]) {
    modules.set('tidy5e-sheet', { active });
    for (const layout of ['classic', 'quadrone']) {
      const classes = new Set([layout, 'tidy5e-sheet']);
      applyTidySheetClasses({ classList: {
        contains: name => classes.has(name),
        add: name => classes.add(name),
        toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
      } });
      assert.ok(classes.has('fe-tidy-sheet'));
      assert.equal(classes.has('tidy5e-sheet'), layout === 'quadrone' || !active);
    }
  }

  assert.match(read('mixins/SvelteApplicationMixin.svelte.ts'), /applyTidySheetClasses\(element\)/);
  assert.match(read('context-menu/FloatingContextMenu.ts'), /applyTidySheetClasses\(html\)/);
  const globals = read('../styles/tidy5e-classic-global.css');
  assert.match(globals, /\.fe-tidy-sheet\.application:where\(\.classic\)/);
  assert.doesNotMatch(globals, /\.tidy5e-sheet(?![\w-])/);
});

// Both modules once inserted <style id="tidy5e-sheets-quadrone-theme-settings"> and
// shared the world-rule identifier, so this fork's world theme wiped tidy 14's.
test('Quadrone theme stylesheet is the fork\'s own, and world rules yield to official Tidy', () => {
  const theme = read('theme/theme-quadrone.svelte.ts');
  assert.match(theme, /static readonly tagId = 'fe-tidy-classic-quadrone-theme-settings';/);
  const apply = theme.slice(theme.indexOf('static applyCurrentThemeSettingsToStylesheet('));
  assert.match(apply.slice(0, 700),
    /if \(!options\.doc && !options\.idOverride && this\.officialTidyOwnsWorldTheme\(\)\) \{\s*return;/);
  assert.doesNotMatch(read('utils/DebugTools.ts'), /'tidy5e-sheets-quadrone-theme-settings'/);
});

// core's keybindings.register() is a Map.set, so a shared action id silently overwrites.
test('no Classic keybinding registers under the official tidy5e-sheet namespace', () => {
  const walk = (dir) => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
  const offenders = walk(root)
    .filter((p) => /\.(ts|js|svelte)$/.test(p))
    .filter((p) => /keybindings\.register\(\s*CONSTANTS\.MODULE_ID\b/.test(readFileSync(p, 'utf8')));
  assert.deepEqual(offenders, []);
  assert.match(read('keybindings/keybind-init.ts'),
    /keybindings\.register\(CONSTANTS\.SETTINGS_NAMESPACE, `tidyClassic-\$\{registrationKey\}`/);
});

// The only runtime hook both bundles fired AND subscribed to; tidy 14's Quadrone theme
// dialog repainted open Classic sheets through it.
test('the Classic theme-change hook is private to the fork', () => {
  const hooks = read('foundry/TidyHooks.ts');
  assert.match(hooks, /static tidy5eSheetsThemeSettingsChangedHook =\s*'female_edition\.tidyClassicThemeSettingsChanged';/);
});
