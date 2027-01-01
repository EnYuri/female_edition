// Tripwires for the battle tracker family. Every assertion here stands for a
// failure that is SILENT in the browser: nothing throws, nothing logs, the feature
// just stops doing one thing.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { feCtHpMasked } from "../scripts/fe-combat-tracker-core.js";
import { feHpMasked } from "../scripts/fe-hp-mask.js";
import { S, FE_DEFAULTS, FE_SETTING_DEFINITIONS } from "../scripts/fe-settings-data.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const ENTRY = read("scripts/fe-combat-tracker.js");
const CORE = read("scripts/fe-combat-tracker-core.js");
const DBP = read("scripts/fe-combat-tracker-dbp.js");
const CSS = read("styles/fe-combat-tracker.css");
const HPMASK = read("scripts/fe-hp-mask.js");
const RUI = read("scripts/fe-dx3rd-resource-ui.js");
const HBS = read("templates/fe-combat-tracker.hbs");

test("CAT followers wait for their owner before showing individual or roll-all controls", () => {
  const source = ENTRY.slice(ENTRY.indexOf("function feCtNeedsInitiative("), ENTRY.indexOf("function feCtEnsureRoot("));
  const mod = { active: true };
  const summon = { initiative: "follows", owner: {} };
  const cat = { lib: { constants: { summons: {} } }, utils: { summonUtils: { getSummonData: () => summon } } };
  const available = runInNewContext(source + "; feCtHasUnrolledCombatants", {
    game: { modules: new Map([["cat", mod]]) }, cat, _ctRollingIds: new Set(), feCtUserOwnsCombatant: () => true,
  });
  const owners = [];
  const combat = { getCombatantsByActor: () => owners };
  combat.turns = [{ actor: {}, initiative: null, parent: combat }];
  assert.equal(available(combat), false);
  owners.push({ initiative: null });
  assert.equal(available(combat), false);
  owners[0].initiative = 0;
  assert.equal(available(combat), true);
  owners.length = 0;
  summon.initiative = "standard";
  assert.equal(available(combat), true);
  summon.initiative = "follows";
  mod.active = false;
  assert.equal(available(combat), true);
  mod.active = true;
  cat.utils.summonUtils.getSummonData = () => { throw Error("CAT not initialized"); };
  assert.equal(available(combat), true);
  combat.turns[0].initiative = 0;
  assert.equal(available(combat), false);
});

test("CAT rerolls check the owner both when opening the GM menu and when clicking", async () => {
  const summon = { initiative: "follows", owner: {} };
  const owner = { initiative: null };
  const rolls = [];
  const combat = {
    getCombatantsByActor: () => [owner],
    rollInitiative: ids => rolls.push(...ids),
  };
  combat.combatants = new Map([["pet", { id: "pet", actor: {}, parent: combat, initiative: 12 }]]);
  const menu = fnSrc(ENTRY, "feCtOpenContextMenu").split("const menu = document.createElement")[0];
  const api = runInNewContext([
    fnSrc(ENTRY, "feCtCatAllowsInitiative"),
    menu + "return items.map(item => item.action); }",
    "async " + fnSrc(ENTRY, "feCtHandleContextAction"),
    "({ open: feCtOpenContextMenu, click: feCtHandleContextAction })",
  ].join("\n"), {
    game: { user: { isGM: true }, modules: new Map([["cat", { active: true }]]) },
    cat: { lib: { constants: { summons: {} } }, utils: { summonUtils: { getSummonData: () => summon } } },
    feCtCloseContextMenu() {}, feCtGetCombat: () => combat, feCtUserOwnsCombatant: () => true,
    feCtIsLancer: () => false, feCtCanEndTurnForCombatant: () => false, feHpMasked: () => false,
    feLocalize: key => key,
  });
  const reroll = "reroll-initiative";
  assert.ok(api.open("pet").includes("set-initiative"));
  assert.ok(!api.open("pet").includes(reroll));
  owner.initiative = 0;
  assert.ok(api.open("pet").includes(reroll));
  owner.initiative = null;
  await api.click(reroll, "pet");
  assert.deepEqual(rolls, []);
  owner.initiative = 15;
  await api.click(reroll, "pet");
  summon.initiative = "standard";
  owner.initiative = null;
  assert.ok(api.open("pet").includes(reroll));
  await api.click(reroll, "pet");
  assert.deepEqual(rolls, ["pet", "pet"]);
});

test("dynamic portraits follow the toggle for every portrait shape", () => {
  const fn = CORE.match(/export (function feCtDbpEnabled\(\) \{[\s\S]*?\n\})/)[1];
  for (const aspect of [1, 1.5, 2]) {
    for (const enabled of [true, false]) {
      const S = { COMBAT_TRACKER_DYNAMIC_PORTRAIT: "enabled", COMBAT_TRACKER_ASPECT: "aspect" };
      const result = runInNewContext(fn + "; feCtDbpEnabled()", {
        S, feCtSetting: key => ({ enabled, aspect })[key],
      });
      assert.equal(result, enabled);
    }
  }
});

test("the fixed tracker stays viewport-clamped while combatants scroll", () => {
  const block = (sel) => {
    const i = CSS.indexOf(sel);
    assert.notEqual(i, -1, `${sel} rule not found`);
    return CSS.slice(i, CSS.indexOf("}", i));
  };
  assert.match(block("#fe-combat-tracker {"), /width:\s*max-content/);
  assert.match(block("#fe-combat-tracker {"), /max-width:\s*min\(1020px,\s*92vw,\s*calc\(100vw - var\(--fe-ct-right-clearance[^;]+- var\(--fe-ct-right-clearance/);
  assert.equal(8 * 120 + 7 * 6 + 2 * 8 + 2, 1020, "eight default-size portraits fit including gaps, padding and border");
  assert.match(block("#fe-combat-tracker.fe-ct-align-right {"), /right:\s*var\(--fe-ct-right-clearance/);
  assert.match(ENTRY, /document\.getElementById\("sidebar-tabs"\)/);
  assert.match(ENTRY, /feCtSyncLayout\(root\)/);
  assert.match(block("#fe-combat-tracker .fe-ct-combatants {"), /min-width:\s*0/);
  assert.match(block("#fe-combat-tracker .fe-ct-combatants-wrap {"), /box-sizing:\s*border-box/);
  assert.match(block("#fe-combat-tracker .fe-ct-combatants {"), /box-sizing:\s*border-box/);
  assert.match(block("#fe-combat-tracker .fe-ct-combatants {"), /max-width:\s*100%/);
  assert.match(block("#fe-combat-tracker .fe-ct-combatants {"), /overflow-x:\s*auto/);
});

// A turn can advance to a portrait beyond the fixed-width strip. The reveal must be
// immediate and must run only when the active combatant changes; otherwise any actor
// update would yank a user who deliberately scrolled elsewhere. Rebuilding innerHTML
// replaces the scroller itself, so its old position also has to be restored first.
test("turn changes immediately reveal the active portrait without resetting manual scroll", () => {
  assert.match(ENTRY, /const activeChanged = activeKey !== _ctLastActiveKey/);
  assert.match(ENTRY, /if \(activeChanged && !_ctCollapsed\) \{[\s\S]*?feCtRevealActiveCombatant\(root, alignStart\);\s*_ctLastActiveKey = activeKey;/);
  // Visibility classes go on BEFORE the rebuild, so its measurements see a laid-out strip.
  const add = ENTRY.indexOf('root.classList.add("fe-ct-active")');
  assert.ok(add > 0 && add < ENTRY.indexOf("root.innerHTML = html"), "fe-ct-active is applied before the rebuild");
  assert.ok(ENTRY.indexOf('root.classList.toggle("fe-ct-collapsed", _ctCollapsed)') < ENTRY.indexOf("root.innerHTML = html"));
  assert.match(ENTRY, /const preview = stripWasShown && /, "no preview anchor off a hidden strip");
  assert.match(ENTRY, /if \(feCtSetting\(S\.COMBAT_TRACKER_CENTER_TURN\)\) feCtPrepareCentering\(root\);\s*feCtRevealActiveCombatant\(root, alignStart\)/, "centring re-measures on every follow");
  assert.match(ENTRY, /if \(strip\) \{\s*strip\.scrollLeft = previousScrollLeft/);

  const fn = ENTRY.slice(ENTRY.indexOf("function feCtRevealActiveCombatant("));
  const body = fn.slice(0, fn.indexOf("\n}"));
  assert.match(body, /\.fe-ct-portrait\.is-active/);
  assert.match(body, /getBoundingClientRect\(\)/, "the active zoom must count toward visibility");
  assert.match(body, /strip\.scrollLeft \+= delta/, "direct assignment keeps turn following immediate");
  assert.ok(!/scrollIntoView|behavior:\s*["']smooth/.test(body), "turn following must not animate or move the page");
});

test("collapse saves the visible scroll before display:none, even across hidden rebuilds", () => {
  const classes = new Set(["fe-ct-active"]);
  const hidden = () => classes.has("fe-ct-collapsed");
  let left = 1580;
  const strip = {
    classList: { contains: () => false },
    get scrollLeft() { return hidden() ? 0 : left; },
    set scrollLeft(value) { if (!hidden()) left = value; },
  };
  const root = {
    classList: {
      contains: name => classes.has(name),
      add: name => classes.add(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
    },
    set innerHTML(value) { left = 0; },
    querySelector: () => strip,
    querySelectorAll: () => [],
  };
  const start = ENTRY.indexOf("const stripWasShown =");
  const end = ENTRY.indexOf('root.classList.toggle("fe-ct-paused"', start);
  const render = runInNewContext(`(html, _ctCollapsed) => { ${ENTRY.slice(start, end)} }`, {
    root, _ctLastHtml: "expanded", _ctScrollLeft: 0, _ctLastCombatId: "", combat: { id: "test" },
    size: 120, aspect: 1, S, feCtSetting: () => false, feCtPrepareCentering() {},
  });
  for (const position of [1580, 380, 0]) {
    strip.scrollLeft = position;
    render("collapsed", true);
    assert.equal(strip.scrollLeft, 0);
    render("HP updated", true);
    render("expanded", false);
    assert.equal(strip.scrollLeft, position);
  }
});

test("round previews use the visible turn order, with round zero before round one", () => {
  const start = ENTRY.indexOf("function feCtBuildRoundStrip(");
  const fn = ENTRY.slice(start, ENTRY.indexOf("\n}\n", start) + 2);
  const display = ENTRY.slice(
    ENTRY.indexOf("function feCtDisplayRound("),
    ENTRY.indexOf("\n}\n", ENTRY.indexOf("function feCtDisplayRound(")) + 2
  );
  const build = runInNewContext(`${display}\n${fn}\nfeCtBuildRoundStrip`, { CT_ADJACENT_ROUND_CARDS: 4 });
  const turns = "ABCDEFG".split("").map((id) => ({ id }));
  const portraits = turns.map(({ id }) => ({ id, current: true }));
  const adjacent = (c, offset) => ({ id: c.id, offset });
  const layout = (round) => Array.from(build(turns, portraits, round, adjacent),
    (card) => card.roundDivider ?? `${card.id}:${card.offset ?? 0}`);
  const roundOne = [
    "R0", "D:-1", "E:-1", "F:-1", "G:-1",
    "R1", "A:0", "B:0", "C:0", "D:0", "E:0", "F:0", "G:0",
    "R2", "A:1", "B:1", "C:1", "D:1",
  ];
  assert.deepEqual(layout(1), roundOne);
  // An unstarted encounter previews round one, so centering has cards on both sides.
  assert.deepEqual(layout(0), roundOne);
  assert.deepEqual(build([], [], 0, adjacent), []);
  // The previews must spin too: a preview left at the last render's offset froze
  // mid-spin, and on a secret dial that parked a digit in a masked window.
  assert.ok(!/:not\(\[data-ct-round-offset\]\) \.fe-dbp-dial/.test(DBP), "the ticker drives every copy of a dial, previews included");
  assert.match(DBP, /function feDbpDialsFor\(/);
});

test("before combat starts, the first sorted turn is the displayed active card", () => {
  const start = ENTRY.indexOf("function feCtDisplayActiveId(");
  const fn = ENTRY.slice(start, ENTRY.indexOf("\n}", start) + 2);
  const activeId = (combat, lancer = false) => runInNewContext(
    `${fn}\nfeCtDisplayActiveId`, { feCtIsLancer: () => lancer }
  )(combat);
  const combat = { round: 0, turns: [{ id: "first" }, { id: "second" }], combatant: null };
  assert.equal(activeId(combat), "first");
  combat.turns.reverse();
  assert.equal(activeId(combat), "second", "initiative changes update the preview");
  assert.equal(activeId(combat, true), null, "LANCER chooses its turn by activation");
  combat.round = 1;
  combat.combatant = { id: "first" };
  assert.equal(activeId(combat), "first", "started combat follows core's current turn");
  assert.match(ENTRY, /const activeId = feCtDisplayActiveId\(combat\)/);
});

test("turn following reveals the next card without losing the active card", () => {
  const fn = ENTRY.slice(
    ENTRY.indexOf("function feCtRevealActiveCombatant("),
    ENTRY.indexOf("\n}\n", ENTRY.indexOf("function feCtRevealActiveCombatant(")) + 2
  );
  const reveal = runInNewContext(`${fn}\nfeCtRevealActiveCombatant`);
  const viewport = { left: 100, right: 600 };
  const card = { left: 750, right: 870 };
  const next = { left: 876, right: 996 };
  const active = {
    getBoundingClientRect: () => card,
    nextElementSibling: { getBoundingClientRect: () => next },
  };
  const strip = {
    clientWidth: 500,
    scrollLeft: 20,
    getBoundingClientRect: () => viewport,
    querySelector: () => active,
  };
  const root = {
    isConnected: true,
    classList: { contains: () => false },
    querySelector: () => strip,
  };

  reveal(root);
  assert.equal(strip.scrollLeft, 422, "the next card beyond the right edge scrolls into view with margin");
  card.left = 250;
  card.right = 370;
  next.left = 376;
  next.right = 496;
  reveal(root);
  assert.equal(strip.scrollLeft, 422, "both visible cards leave the user's scroll alone");
  next.left = 576;
  next.right = 696;
  reveal(root);
  assert.equal(strip.scrollLeft, 524, "a visible active card reveals its clipped successor");
  card.left = -50;
  card.right = 70;
  next.left = 76;
  next.right = 196;
  reveal(root);
  assert.equal(strip.scrollLeft, 368, "a card beyond the left edge scrolls back into view");
  card.left = 450;
  card.right = 570;
  next.left = 900;
  next.right = 1020;
  reveal(root);
  assert.equal(strip.scrollLeft, 368, "a distant successor cannot push the active card out");
  root.classList.contains = () => true;
  reveal(root);
  assert.equal(strip.scrollLeft, 368, "the hidden strip cannot consume a turn change");
});

// Combat start / first view: the minimal follow left scrollLeft alone whenever the active
// card already fit, so the strip opened on the previous-round PREVIEW cards.
test("starting an encounter opens on the current round, not on its previews", () => {
  const start = ENTRY.indexOf("function feCtRevealActiveCombatant(");
  const fn = ENTRY.slice(start, ENTRY.indexOf("\n}\n", start) + 2);
  const reveal = runInNewContext(`${fn}\nfeCtRevealActiveCombatant`);
  const viewport = { left: 100, right: 700 };
  // Everything is laid out in content coordinates and shifted by scrollLeft.
  const at = (x, w) => () => ({ left: x - strip.scrollLeft, right: x + w - strip.scrollLeft });
  const divider = { classList: { contains: (c) => c === "fe-ct-round-divider" }, getBoundingClientRect: at(380, 20) };
  const preview = { classList: { contains: () => false }, previousElementSibling: null, getBoundingClientRect: at(254, 120) };
  divider.previousElementSibling = preview;
  const next = { classList: { contains: () => false }, getBoundingClientRect: at(532, 120) };
  const active = { previousElementSibling: divider, nextElementSibling: next, getBoundingClientRect: at(406, 120) };
  const strip = { clientWidth: 600, scrollLeft: 0, getBoundingClientRect: () => viewport, querySelector: () => active };
  const root = { isConnected: true, classList: { contains: () => false }, querySelector: () => strip };

  reveal(root);
  assert.equal(strip.scrollLeft, 0, "an ordinary follow leaves a fully visible card alone");
  reveal(root, true);
  assert.equal(strip.scrollLeft, 274, "the current round's divider lands on the left edge");
  assert.match(ENTRY, /feCtRevealActiveCombatant\(root, alignStart\)/);
  assert.match(ENTRY, /!\(Number\(lastRound\) > 0\) && combatRound > 0/, "round 0 -> 1 counts as a start");
});

test("center-turn mode aligns the active card's center with the strip", () => {
  const start = ENTRY.indexOf("function feCtRevealActiveCombatant(");
  const fn = ENTRY.slice(start, ENTRY.indexOf("\n}\n", start) + 2);
  const reveal = runInNewContext(`${fn}\nfeCtRevealActiveCombatant`);
  const strip = {
    clientWidth: 500,
    scrollLeft: 0,
    classList: { contains: (name) => name === "fe-ct-center-turn" },
    getBoundingClientRect: () => ({ left: 100, right: 600 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ left: 200, right: 320 }) }),
  };
  const root = {
    isConnected: true,
    classList: { contains: () => false },
    querySelector: () => strip,
  };
  reveal(root);
  assert.equal(strip.scrollLeft, -90);
});

test("center-turn end spacers allow edge combatants to reach the midpoint", () => {
  const start = ENTRY.indexOf("function feCtPrepareCentering(");
  const fn = ENTRY.slice(start, ENTRY.indexOf("\n}\n", start) + 2);
  const styles = new Map();
  const classes = new Set();
  const strip = {
    clientWidth: 500,
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
    style: { setProperty: (key, value) => styles.set(key, value), removeProperty: (key) => styles.delete(key) },
    querySelector: () => ({ offsetWidth: 120 }),
  };
  const root = {
    querySelector: () => strip,
    classList: { contains: () => false },
  };
  const prepare = runInNewContext(`${fn}\nfeCtPrepareCentering`, {
    feCtSetting: () => true,
    S: { COMBAT_TRACKER_CENTER_TURN: "center" },
    getComputedStyle: () => ({ paddingLeft: "8px", columnGap: "6px" }),
  });
  prepare(root);
  assert.equal(strip.style.width, "500px");
  assert.equal(styles.get("--fe-ct-edge-space"), "176px");
  assert.equal(8 + 176 + 6 + 120 / 2, 250);
  assert.ok(classes.has("fe-ct-center-turn"));
  assert.match(CSS, /\.fe-ct-combatants\.fe-ct-center-turn::before,[\s\S]*::after/);
});

// The entry is the only file that knows the renderer, and core's scheduler is what
// the dbp module and every hook call. Lose the registration and the tracker renders
// once (the direct feCtRender at install) and then never again — no error anywhere.
test("the entry registers its renderer with core's scheduler", () => {
  assert.match(ENTRY, /feCtSetRenderer\(feCtRender\)/);
  assert.match(CORE, /export function feCtSetRenderer\(/);
  assert.match(CORE, /export function feCtScheduleRender\(/);
});

// The whole point of the split. A back-edge would be a cycle, and an ES module
// cycle here resolves to `undefined` bindings at call time rather than an error.
test("the tracker family's imports form a DAG", () => {
  const imports = (src) => [...src.matchAll(/from\s+"\.\/(fe-combat-tracker[\w-]*)\.js"/g)].map((m) => m[1]);
  assert.deepEqual(imports(CORE), [], "core must import nothing from the family");
  assert.deepEqual(imports(DBP), ["fe-combat-tracker-core"]);
  assert.deepEqual(
    [...new Set(imports(ENTRY))].sort(),
    ["fe-combat-tracker-core", "fe-combat-tracker-dbp"]
  );
});

// The dbp module's animation state is its own. Exporting the Maps would put the
// rules about when a stamp is seeded or dropped back in the caller's file, where
// they go stale.
test("the tracker reaches dbp animation state only through the accessors", () => {
  for (const map of ["_dbpAnim", "_dbpPops", "_dbpHit", "_dbpLastHp"]) {
    assert.ok(!ENTRY.includes(map), `${map} must not be referenced from the entry`);
    assert.ok(!new RegExp(`export[^\\n]*\\b${map}\\b`).test(DBP), `${map} must not be exported`);
  }
  for (const fn of ["feDbpPruneState", "feDbpHasHpBaseline", "feDbpSeedHpBaseline", "feDbpHitDelay"]) {
    assert.match(DBP, new RegExp(`export function ${fn}\\(`));
    assert.ok(ENTRY.includes(fn), `${fn} is the entry's only route to that state`);
  }
});

// The strip hangs 40px past its own box at the bottom (the spill that lets the
// active card's glow escape the panel) and is pointer-events:auto, so it covers the
// control bar's row. Without a higher stacking position every button click lands on
// the strip and the panel is dead — and because the covering area is transparent,
// nothing looks wrong.
test("the control bar outranks the strip's spill in the stacking order", () => {
  const rule = (sel) => {
    const i = CSS.indexOf(sel);
    assert.notEqual(i, -1, `${sel} rule not found`);
    return CSS.slice(i, CSS.indexOf("}", i));
  };
  const bar = rule(".fe-ct-controlbar {");
  const strip = rule("#fe-combat-tracker .fe-ct-combatants {");
  const z = (block) => Number(/z-index:\s*(\d+)/.exec(block)?.[1] ?? NaN);
  assert.match(bar, /position:\s*relative/, "z-index needs a positioned box");
  assert.ok(z(bar) > z(strip), `control bar z-index ${z(bar)} must beat the strip's ${z(strip)}`);
});

// Written on the reel instead, the value has to inherit into all 11 digit cells
// every frame — measured at ~6x the style-recalc cost for the same pixels. The
// @property registration is what stops the propagation, and it only helps because
// the value is set on the element that reads it.
test("the dial offset is written on the strip, with inheritance off", () => {
  assert.match(CSS, /@property --fe-dbp-d\s*\{[^}]*inherits:\s*false/);
  assert.match(DBP, /querySelectorAll\("\[data-dbp-roll\] > \.fe-dbp-strip"\)/);
});

// Every drum is 1em tall, so a row font that read --fe-dbp-cells shrank the whole
// dial — and in the insert layout, where the panel is in flow, the whole card.
// The font stays at the 7-cell baseline and the width fit is a horizontal
// condense on the dial itself: the counter narrows, it never lowers.
test("the dial row's height never depends on the reading's digit count", () => {
  const block = (sel) => CSS.slice(CSS.indexOf(sel), CSS.indexOf("}", CSS.indexOf(sel)));
  const row = block(".fe-dbp-hp {");
  assert.ok(!/--fe-dbp-cells/.test(row), "the row's font must not read --fe-dbp-cells");
  const dial = block(".fe-dbp-dial {");
  assert.match(dial, /transform:\s*scaleX\(/, "the width fit is a condense, not a shrink");
  assert.match(dial, /--fe-dbp-cells/, "the condense is sized by the cell count");
  assert.match(dial, /transform-origin:\s*left/, "condensing pulls toward the left edge");
});

// Two renders taken at different moments of the same spin must produce identical
// HTML, or feCtRender's rebuild-skip never fires and the spin stutters again.
test("per-frame dial state stays out of the template", () => {
  // Comments may name it; only emitted markup matters.
  const HBS = read("templates/fe-combat-tracker.hbs").replace(/\{\{!--[\s\S]*?--\}\}/g, "");
  assert.ok(!HBS.includes("--fe-dbp-d"), "the offset must not be emitted into markup");
  assert.match(ENTRY, /const rebuild = html !== _ctLastHtml;[\s\S]*?if \(rebuild\) \{/);
});

// One bit, one flag. The dbp module owning a second actor flag is what let the same
// actor be secret in the tracker and public in the status panel, and the failure is
// silent in the worst way: HP the GM believes is hidden is on screen.
test("the tracker and status panel share explicit HP visibility", () => {
  assert.ok(!/(?:get|set|unset)Flag/.test(DBP), "the dbp module must not own an actor flag");
  assert.match(CORE, /import \{ feHpMasked \} from "\.\/fe-hp-mask\.js"/);
  assert.match(RUI, /from "\.\/fe-hp-mask\.js"/);
  // Absent → masked. A `!!getFlag(...)` reader, or revealing by unsetting the flag,
  // would make every untouched actor public.
  assert.match(HPMASK, /getFlag\?\.\(MODULE_ID, FE_HP_MASK_FLAG\)/);
  assert.ok(!HPMASK.includes("unsetFlag"), "revealing must write an explicit false");
  assert.match(HPMASK, /setFlag\(MODULE_ID, FE_HP_MASK_FLAG, next\)/);
});

test("PC auto-reveal overrides the stored mask only while partial reveal is enabled", () => {
  const key = S.COMBAT_TRACKER_REVEAL_PC_HP;
  assert.equal(FE_SETTING_DEFINITIONS[key].scope, "world");
  assert.equal(FE_DEFAULTS[key], true);
  const previous = globalThis.game;
  try {
    for (const partial of [true, false, undefined]) {
      for (const enabled of [true, false]) {
        globalThis.game = { settings: { get: (_module, setting) =>
          ({ [key]: enabled, [S.COMBAT_TRACKER_HIDDEN_PARTIAL]: partial })[setting] } };
        for (const hasPlayerOwner of [true, false]) {
          for (const flag of [true, false, undefined]) {
            const actor = { hasPlayerOwner, getFlag: () => flag };
            assert.equal(feCtHpMasked(actor), partial && enabled && hasPlayerOwner ? false : flag !== false);
            assert.equal(feHpMasked(actor), flag !== false);
          }
        }
      }
    }
  } finally {
    globalThis.game = previous;
  }
});

// The hidden dial's drums are parked on characters the data chooses (all "?", or a
// real leading digit), so a rename of that field renders an empty bezel with no error.
test("the hidden dial's glyphs come from the data", () => {
  const HBS = read("templates/fe-combat-tracker.hbs").replace(/\{\{!--[\s\S]*?--\}\}/g, "");
  assert.match(HBS, /\{\{#each dbp\.hp\.glyphs\}\}/);
  assert.match(DBP, /glyphs,/);
  // The hidden dial keeps the revealed dial's width, so the reading never jumps when an
  // actor is revealed or a spin starts — and the digit-count hint keeps working on a 4-
  // or 5-drum dial instead of going silent above 99.
  assert.match(DBP, /feDbpHiddenCells\(raw\.value, feDbpDigits\(raw\.max\)\)/);
  assert.match(DBP, /new Array\(glyphs\.length\)\.fill\("\?"\)/, "max drums follow the value drums");
  assert.match(DBP, /new Array\(digits\)\.fill\("\?"\)/);
  // The partial-reveal mode may write a literal "0" (leading zeros) or the value's
  // MOST SIGNIFICANT digit — every other drum stays masked.
  const fn = DBP.slice(DBP.indexOf("function feDbpHiddenCells"));
  const body = fn.slice(0, fn.indexOf("\n}"));
  assert.deepEqual([...body.matchAll(/cells\[[^\]]+\]\s*=\s*([^;]+);/g)].map((m) => m[1]), ['"0"', "s[0]"]);
  assert.match(body, /s\.length > 1/, "the leading digit opens only when it is not the ones place");
  // Run it: the ones place stays "?" for EVERY value, zero included, partial mode on.
  const clamp = DBP.slice(DBP.indexOf("function feDbpClampValue"));
  const cellsOf = runInNewContext(
    `${clamp.slice(0, clamp.indexOf("\n}") + 2)}\n${body}\n}\nfeDbpHiddenCells`,
    { feCtSetting: () => true, S: { COMBAT_TRACKER_HIDDEN_PARTIAL: "p" } }
  );
  for (const digits of [3, 4, 5]) {
    for (const v of [0, 1, 9, 10, 85, 99, 100, 999, 1000, 12345, 999999]) {
      const cells = cellsOf(v, digits);
      assert.equal(cells.length, digits);
      assert.equal(cells[digits - 1], "?", `ones place of ${v} on ${digits} drums`);
    }
  }
  assert.deepEqual([...cellsOf(0, 3)], ["0", "0", "?"], "zero reads like a one-digit value");
  assert.deepEqual([...cellsOf(85, 3)], ["0", "8", "?"]);
});

// A counter reads 027/027, never 027/27 — the max drums pad to the dial's width
// with leading zeros, so the two sides of the separator are always the same
// length and the card never narrows just because the pool is small.
test("the max drums pad to the dial's width", () => {
  assert.match(DBP, /String\(Math\.round\(raw\.max\)\)\.padStart\(digits, "0"\)/);
});

// feCtSetting falls back to FE_DEFAULTS on a throw, so a key the family reads but never
// registers reads its default forever: the checkbox saves, nothing happens, no error.
test("every tracker setting the family reads is registered by the entry", () => {
  const keys = new Set();
  for (const src of [ENTRY, CORE, DBP]) {
    for (const [, key] of src.matchAll(/feCtSetting\(S\.([A-Z_]+)/g)) keys.add(key);
  }
  assert.ok(keys.size > 5);
  const registered = new Set([...ENTRY.matchAll(/feRegisterSetting\(S\.([A-Z_]+)/g)].map((m) => m[1]));
  for (const key of keys) assert.ok(registered.has(key), `S.${key} is read but never registered`);
});

// The plain HP bar and the dial are two disclosures of the same secret. The bar used to
// draw the exact ratio for a masked actor while the dial beside it said nothing.
test("the plain HP bar respects the per-actor mask", () => {
  assert.match(ENTRY, /function feCtShowHpBar\(/);
  assert.match(ENTRY, /hp: feCtShowHpBar\(c\.actor\) \?/);
  const fn = ENTRY.slice(ENTRY.indexOf("function feCtShowHpBar("));
  const body = fn.slice(0, fn.indexOf("\n}"));
  assert.match(body, /feCtHpMasked\(actor\)/);
  assert.match(body, /S\.COMBAT_TRACKER_HIDDEN_PARTIAL/);
});

// The row used to be gated on `dbp.effects.length`, so the first condition applied to
// a combatant INSERTED it and the card grew mid-combat. Nothing throws if the guard
// comes back — the layout just starts jumping again on a hook nobody is watching.
test("the status row is reserved whether or not there are effects", () => {
  const HBS = read("templates/fe-combat-tracker.hbs").replace(/\{\{!--[\s\S]*?--\}\}/g, "");
  assert.ok(!HBS.includes("dbp.effects.length"), "the effects row must not be conditional");
  assert.match(HBS, /<div class="fe-dbp-effects">/);
  assert.match(CSS, /\.fe-dbp-effects \{[^}]*min-height:\s*var\(--fe-dbp-icon/);
});

// The active card's zoom grows downward into the strip's bottom spill; the anchor is
// the translate that puts it there. The sign is the whole trick: the translate is
// mirrored TWICE (the card's own scaleY(-1), then the strip's), so visual down is a
// POSITIVE translateY — a negative anchor sends the growth up into the 12px top
// clip, which is the centred-zoom bug the anchor exists to fix. The hit shake
// replaces the whole transform property, so a keyframe that forgets the anchor
// snaps the card back to a centred zoom for the length of the hit — 460ms of the
// card jumping, with no error.
test("the active card's zoom is anchored, in the rule and in every shake keyframe", () => {
  assert.match(CSS, /--fe-ct-zoom-anchor:\s*4\.545%/, "positive — mirrored twice, so down is +");
  assert.ok(!/--fe-ct-zoom-anchor:\s*-/.test(CSS), "a negative anchor grows the card UP");
  const zoomed = [...CSS.matchAll(/scale\(var\(--fe-ct-zoom[^)]*\)\)(\s*translateY\(var\(--fe-ct-zoom-anchor)?/g)];
  assert.ok(zoomed.length >= 9, `expected every zoom composition, found ${zoomed.length}`);
  for (const m of zoomed) assert.ok(m[1], "a zoom composition without the anchor");
});

// pixel-border.png is sliced at 10px. Rendering the border at any other width
// resamples the slashes and the frame comes apart — the failure is purely visual,
// and it looked "close enough" at 8px for a long time.
test("the retro pixel frame is drawn 1:1 with its own slice", () => {
  const i = CSS.indexOf(".fe-ct-combatants-wrap::after");
  assert.notEqual(i, -1);
  const block = CSS.slice(i, CSS.indexOf("}", i));
  const slice = /border-image:[^;]*\.png"\)\s*(\d+)\s*\/\s*(\d+)px/.exec(block);
  assert.ok(slice, "border-image shorthand not found");
  assert.equal(slice[1], slice[2], "slice and render width must match");
  assert.equal(slice[2], "10", "pixel-border.png is sliced at 10px");
  assert.match(block, /border: 10px solid/);
  assert.match(block, /inset: -10px/);
});

// Retro drums are shaded with doubled-position stops so every band is flat. A single
// position anywhere turns that band back into a ramp and the pixel look is gone.
test("the retro dial's shading is stepped, not interpolated", () => {
  const i = CSS.indexOf("body.fe-retro-theme .fe-dbp-reel {");
  assert.notEqual(i, -1, "the retro reel rule is missing");
  const block = CSS.slice(i, CSS.indexOf("\n}", i));
  // Depth-aware split: a stop's colour is a var(--fe-ac-NN, #hex), which carries its
  // own comma, so a plain split on "," would cut the stops in half.
  const open = block.indexOf("linear-gradient(");
  assert.notEqual(open, -1, "the drum face must still be painted by a gradient");
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of block.slice(block.indexOf("(", open) + 1)) {
    if (ch === "(") depth++;
    else if (ch === ")") {
      if (depth === 0) break;
      depth--;
    }
    if (ch === "," && depth === 0) { parts.push(current); current = ""; }
    else current += ch;
  }
  parts.push(current);
  const stops = parts.slice(1).map((part) => part.trim()).filter(Boolean);
  assert.equal(stops.length, 5, "the cylinder is five flat bands: dark/mid/lit/mid/dark");
  for (const stop of stops) {
    const positions = stop
      .replace(/var\([^)]*\)|transparent|#[0-9a-f]+/gi, "")
      .trim().split(/\s+/).filter(Boolean);
    assert.equal(positions.length, 2, `a stop with one position ramps across its band: ${stop}`);
  }
});


// The status panel stands down while the tracker shows HP. Every part of this is
// silent if it breaks: the predicate lives in core (importing the ENTRY from the panel
// would be a cycle, and an ES-module cycle resolves to undefined bindings rather than
// to an error), and the live toggle rides a hook because feRegisterSetting takes
// exactly ONE onChange per key — the tracker already owns those keys, so without the
// hook the panel would not come back until a reload.
test("the status panel yields to the tracker through core, not through the entry", () => {
  assert.match(CORE, /export function feCtDisplaysHp\(/);
  const fn = CORE.slice(CORE.indexOf("export function feCtDisplaysHp("));
  const body = fn.slice(0, fn.indexOf("\n}"));
  assert.match(body, /feCtEnabled\(\)/, "a tracker that is off is not showing anything");
  assert.match(body, /feCtOriginalActive\(\)/, "nor is one that yielded to Carousel");
  assert.match(body, /S\.COMBAT_TRACKER_SHOW_HP/);
  assert.match(body, /feCtDbpEnabled\(\)/);

  assert.match(RUI, /from "\.\/fe-combat-tracker-core\.js"/);
  assert.ok(
    !/from "\.\/fe-combat-tracker(-dbp)?\.js"/.test(RUI),
    "the panel must import the FLOOR only — the entry would be a cycle"
  );
  assert.match(RUI, /S\.DX3RD_RUI_YIELD_TO_TRACKER/);
  assert.match(RUI, /combatTrackerHpDisplay/, "the live toggle needs the tracker's hook");
  // The stand-down is TEMPORARY: it lasts the encounter and no longer, so the panel has
  // to follow the combat's whole life, and it may not rebuild every card on hooks that
  // fire per turn when the answer has not moved.
  assert.match(CORE, /export function feCtCombatOnScreen\(/);
  assert.match(body, /feCtCombatOnScreen\(\)/, "the yield must end when the combat does");
  for (const hook of ["createCombat", "deleteCombat", "updateCombat",
    "createCombatant", "deleteCombatant"]) {
    assert.ok(RUI.includes(`"${hook}"`), `${hook} must reach the yield sync`);
  }
  assert.match(RUI, /if \(yielding === _ruiYieldState\) return;/, "per-turn rebuilds must be dropped");
  assert.match(ENTRY, /Hooks\.callAll\(FE_CT_HP_DISPLAY_HOOK\)/);
  // Every setting feCtDisplaysHp reads has to announce itself, or the panel's answer
  // goes stale until reload.
  for (const key of ["COMBAT_TRACKER_ENABLED", "COMBAT_TRACKER_SHOW_HP",
    "COMBAT_TRACKER_DYNAMIC_PORTRAIT"]) {
    const at = ENTRY.indexOf(`feRegisterSetting(S.${key},`);
    assert.notEqual(at, -1, key);
    const next = ENTRY.indexOf("feRegisterSetting(", at + 1);
    const handler = ENTRY.slice(at, next === -1 ? undefined : next);
    assert.ok(
      /feCtHpDisplayChanged|FE_CT_HP_DISPLAY_HOOK/.test(handler),
      `${key} changes feCtDisplaysHp's answer but never announces it`
    );
  }
});

// The bar style replaces the dial outright: the dial is the ELSE branch (so the two can
// never both be drawn), and the plain bar under the portrait stands down as well rather
// than saying the same thing twice, less precisely.
test("the bar HP style short-circuits the dial", () => {
  const HBS = read("templates/fe-combat-tracker.hbs").replace(/\{\{!--[\s\S]*?--\}\}/g, "");
  assert.match(HBS, /\{\{#if dbp\.hp\.bar\}\}/);
  assert.match(HBS, /\{\{else if dbp\.hp\}\}/, "the dial must become the else branch, not a sibling");
  assert.match(HBS, /--fe-dbp-bar-pct:\{\{dbp\.hp\.pct\}\}%/);
  assert.match(CSS, /\.fe-dbp-bar-fill \{[\s\S]*?width:\s*var\(--fe-dbp-bar-hold, var\(--fe-dbp-bar-pct/);
  assert.match(CORE, /export function feCtDbpHpStyle\(/);

  const fn = ENTRY.slice(ENTRY.indexOf("function feCtShowHpBar("));
  const body = fn.slice(0, fn.indexOf("\n}"));
  assert.match(body, /feCtDbpHpStyle\(\) === "bar"/, "the plain bar must yield to the panel's bar");
});

// The bar has its own animation, and it is the DIAL's contract with a different
// applier: nothing about an animation's progress may live in the markup, or a render
// fired by an unrelated hook would freeze the reading at whatever the template last
// said. Which applier owns a running animation is captured on the entry, not read per
// frame, so switching the style mid-animation cannot orphan it.
test("the bar's roll follows the dial's contract, and locks left to right", () => {
  const HBS = read("templates/fe-combat-tracker.hbs").replace(/\{\{!--[\s\S]*?--\}\}/g, "");
  assert.match(HBS, /data-dbp-bar-roll="1"/);
  assert.match(HBS, /class="fe-dbp-bar-cur">\{\{dbp\.hp\.cur\}\}<\/span><span class="fe-dbp-bar-sep"><\/span>\{\{dbp\.hp\.max\}\}/);

  const anim = DBP.slice(DBP.indexOf("function feDbpBeginHpAnim("));
  const animBody = anim.slice(0, anim.indexOf("\n}"));
  assert.match(animBody, /bar: feCtDbpHpStyle\(\) === "bar"/, "the applier must be captured on the entry");

  // 0.27s between locks, leftmost first: j = 0 gets the EARLIEST lock time, so the
  // multiplier has to count down from the end of the string, not up from its start.
  // `length - j` rather than `length - 1 - j` leaves the rightmost place one whole
  // interval of settled reading before the closing rerender replaces the node.
  assert.match(DBP, /const DBP_BAR_LOCK_MS = 270;/);
  assert.match(
    DBP,
    /anim\.dur - \(target\.length - j\) \* DBP_BAR_LOCK_MS/,
    "the lock schedule must run left to right and finish before the clock does"
  );

  // Purity. A Math.random() in the scramble would re-roll every digit on any frame a
  // render happened to land on, which reads as a stutter rather than as a scramble.
  const roll = DBP.slice(DBP.indexOf("function feDbpBarDigit("), DBP.indexOf("function feDbpBarFillAt("));
  assert.ok(!roll.includes("Math.random"), "the scramble must be a pure function of (anim, now)");

  // Both drive points. The ticker is the per-frame one; the render one is what stops a
  // bar rebuilt mid-animation from painting its resting reading for a frame.
  assert.match(DBP, /if \(bars\) \{/);
  assert.match(DBP, /feDbpApplyBarRoll\(root, now\)/);
  assert.match(ENTRY, /feDbpApplyBarRoll\(root, nowMs\)/);
  // The end of the animation has to come back through a rerender: that is what drops
  // the marker and hands the caption back to the template.
  // `secret` is the LIVE mask OR-ed with the captured `anim.hidden`, so an actor masked
  // mid-spin also gets the closing rerender that brings its "?" reading back.
  assert.match(DBP, /if \(secret \|\| anim\.bar\) needRender = true;/);
  assert.match(DBP, /const secret = anim\.hidden === true\s*\|\| !feDbpRevealed\(/);
  // The fill's hold may not be written into the property the TEMPLATE owns: they share
  // one style attribute, so the hold would destroy the resting value it falls back to.
  assert.ok(
    !/setProperty\("--fe-dbp-bar-pct"/.test(DBP),
    "the fill hold must not clobber the template's resting percentage"
  );
});

// The bar is a second disclosure of the same secret, so it may not invent its own
// policy: the dial's leading-zero rule and the plain bar's ratio rule are both the one
// partial-disclosure setting, and a bar drawn full for a masked actor would hand out
// exactly what the dial beside it is carefully withholding.
test("the bar HP style reuses the dial's secrecy policy", () => {
  const fn = DBP.slice(DBP.indexOf("function feDbpBarHp("));
  const body = fn.slice(0, fn.indexOf("\n}"));
  assert.match(body, /S\.COMBAT_TRACKER_HIDDEN_PARTIAL/);
  assert.match(body, /feDbpHiddenCells\(/, "the caption must come from the dial's own cells");
  assert.match(body, /pct: partial \? raw\.pct : 0/, "no fill without partial disclosure");
  assert.match(body, /anim\?\.hidden === true/, "a spin that started hidden stays hidden");
});

// The value/max separator is DRAWN, not typed, in three places that cannot see each
// other: the dial's separator cell (markup), the bar's caption (markup) and the ink
// metric's glyph set (JS). A typed "/" reads as a 7 at dial size in several of the
// faces this module ships with, and a substitute character only moved the problem —
// the shape was still whatever face the cascade landed on. A stroke drawn in CSS is
// the same in every face, so nothing here may carry a separator CHARACTER.
test("the value/max separator is drawn by CSS, never typed", () => {
  // No separator CHARACTER left in either file — a typed glyph would show up right
  // next to the drawn one. Both the old middle dot and the solidus it replaced.
  assert.ok(!DBP.includes("·"), "a middle dot survived in fe-combat-tracker-dbp.js");
  assert.ok(!HBS.includes("·"), "a middle dot survived in fe-combat-tracker.hbs");
  assert.ok(!/<span>\s*\/\s*<\/span>/.test(HBS), "a typed solidus survived in a dial cell");
  // The caption fields are plain readings. A template literal here is how a
  // separator would creep back in front of the max.
  assert.ok(!/\b(cur|max): `/.test(DBP), "a caption field spliced something in front of its number");
  assert.ok(!/DBP_SEP/.test(DBP), "the separator constant is gone with the character");
  // The ink metric must not measure a stand-in: the dial shows no separator glyph,
  // so one in this set would clamp the whole row against ink that is never drawn.
  assert.ok(
    DBP.includes('const DBP_INK_GLYPHS = "?";'),
    "the ink metric may only measure glyphs the dial actually shows"
  );
  // The dial's separator cell is empty, and CSS is what fills it.
  assert.ok(
    HBS.includes('<span class="fe-dbp-reel is-sep"><span class="fe-dbp-strip"><span></span></span></span>'),
    "the dial's separator drum must be an empty is-sep cell"
  );
  assert.ok(
    HBS.includes('<span class="fe-dbp-bar-sep"></span>{{dbp.hp.max}}'),
    "the bar caption must draw its separator and print the max alone"
  );
  assert.match(DBP, /max: String\(Math\.round\(raw\.max\)\),/, "the caption carries the max alone");
  // …and the one rule that draws it reaches both readings.
  const at = CSS.indexOf(".fe-dbp-reel.is-sep .fe-dbp-strip > span::after,");
  assert.notEqual(at, -1, "the drawn separator rule must serve the dial");
  const block = CSS.slice(at, CSS.indexOf("}", at));
  assert.match(block, /\.fe-dbp-bar-sep::after/, "…and the bar caption, from the same rule");
  assert.match(block, /background: currentColor/, "the stroke must take the drum's own ink");
  assert.match(block, /rotate\(18deg\)/, "a solidus leans; an upright bar reads as a 1");
  // Under retro the same stroke becomes a STAIR: a rotated bar is the one smoothly
  // antialiased edge on a dial whose every other gradient is a hard band. It must
  // drop the rotation rather than reduce it — a rotated stair antialiases again.
  const rat = CSS.indexOf("body.fe-retro-theme .fe-dbp-reel.is-sep .fe-dbp-strip > span::after,");
  assert.notEqual(rat, -1, "retro must pixelate the drawn separator");
  const retro = CSS.slice(rat, CSS.indexOf("}", rat));
  assert.match(retro, /body\.fe-retro-theme \.fe-dbp-bar-sep::after/, "…in both readings");
  assert.match(retro, /transform: translate\(-50%, -50%\);/, "the retro stair may not be rotated");
  assert.ok(!/rotate\(/.test(retro), "a rotated stair antialiases again");
  assert.equal(
    (retro.match(/linear-gradient\(currentColor 0 0\)/g) || []).length, 4,
    "four blocks, one per step"
  );
});

// The hit shake is PURE DISPLACEMENT. A rotate() made the card read as a frame coming
// loose from the strip rather than as the portrait inside it being hit, and the two
// halves have to agree: feDbpShakeProfile emits pairs, so a rotate() left in the
// keyframes would resolve against its fallback and tilt every hit by the same amount.
test("the hit shake never rotates the card", () => {
  const at = CSS.indexOf("@keyframes fe-dbp-shake {");
  assert.notEqual(at, -1, "the shake keyframes are gone entirely");
  const kf = CSS.slice(at, CSS.indexOf("\n}", at));
  assert.ok(!/rotate\(/.test(kf), "a rotate() in the shake keyframes");
  assert.ok(!/DBP_SHAKE_ROT/.test(DBP), "a rotation peak in the shake profile");
  assert.ok(!/--fe-dbp-k\$\{i \+ 1\}r/.test(DBP), "a rotation variable still written onto the card");
});

// The per-actor mask is ONE flag with two doors (the status panel's sheet button and
// this menu). GM only: an entry a player could see would advertise that there is
// something to hide, and the flag governs the status panel too, so a player toggle
// would hand them the numbers outright.
test("the combatant menu can toggle the actor's HP mask, GM only", () => {
  assert.match(ENTRY, /import \{ feHpMasked, feToggleHpMask \} from "\.\/fe-hp-mask\.js";/);
  assert.match(ENTRY, /action: "toggle-hp-mask"/);
  const at = ENTRY.indexOf('action: "toggle-hp-mask"');
  const before = ENTRY.slice(Math.max(0, at - 400), at);
  assert.match(before, /if \(isGM && c\.actor\)/, "the entry must be gated on the GM and on an actor");
  assert.match(before, /feHpMasked\(c\.actor\)/, "the label must follow the current state");
  assert.match(ENTRY, /case "toggle-hp-mask":\s*await feToggleHpMask\(c\.actor\);/);
  // One flag, one writer — the menu may not grow its own.
  assert.match(HPMASK, /export async function feToggleHpMask\(/);
});

// Slice one top-level function (or const) out of a source file by name.
const fnSrc = (src, name) => {
  const i = src.indexOf(`function ${name}(`);
  assert.notEqual(i, -1, `${name} not found`);
  return src.slice(i, src.indexOf("\n}\n", i) + 2);
};

// The entrance cascade is keyed per CARD in display order. Previews used to borrow
// their combatant's stamp, so the leftmost R0 previews dropped in after the current
// round's cards to their right.
test("the entrance cascade runs left to right across previews too", () => {
  const ctx = { CT_ADJACENT_ROUND_CARDS: 4 };
  const keysOf = runInNewContext(`${fnSrc(ENTRY, "feCtCardKey")}\n${fnSrc(ENTRY, "feCtCardKeys")}\nfeCtCardKeys`, ctx);
  const build = runInNewContext(
    `${fnSrc(ENTRY, "feCtDisplayRound")}\n${fnSrc(ENTRY, "feCtCardKey")}\n${fnSrc(ENTRY, "feCtBuildRoundStrip")}\nfeCtBuildRoundStrip`, ctx);
  const turns = "ABCDEF".split("").map((id) => ({ id }));
  const strip = build(turns, turns.map((c) => ({ key: c.id })), 1,
    (c, o) => ({ key: o ? `${c.id}:${o}` : c.id })).filter((x) => !x.roundDivider).map((x) => x.key);
  assert.deepEqual([...keysOf(turns)], [...strip], "card keys follow the strip's own layout");
  assert.match(ENTRY, /keys\.forEach\(\(key, i\) => _ctEnterStart\.set\(key, cascadeStart \+ i \* stagger\)\)/);
  assert.match(ENTRY, /_ctEnterStart\.get\(feCtCardKey\(c\.id, offset\)\) \?\? _ctEnterStart\.get\(c\.id\)/);
  assert.match(ENTRY, /liveIds\.has\(key\.split\(":"\)\[0\]\)/, "preview stamps are pruned with their combatant");
});

// The floating delta belongs to the card that took the hit, like the shake.
test("floating damage numbers ride only on the current-round card", () => {
  assert.match(DBP, /function feDbpData\(c, size, now, insert, withPops = true\)/);
  assert.match(DBP, /for \(const pop of withPops && revealed \? _dbpPops\.get\(c\.id\) \?\? \[\] : \[\]\)/);
  assert.match(ENTRY, /feDbpData\(c, dbpOpts\.size, dbpOpts\.now, dbpOpts\.insert, !roundOffset\)/);
});

// A second hit mid-spin restarts the spin from where the reels ARE. Starting from the
// previous HP's faces jumped every reel to that number in one frame.
test("a restarted spin leaves from the reels' momentary position", () => {
  const names = ["feDbpClampValue", "feDbpReelOffset", "feDbpSpinEase", "feDbpRollReels",
    "feDbpRestartReels", "feDbpSpinReels"];
  const spin = runInNewContext(`${names.map((n) => fnSrc(DBP, n)).join("\n")}\nfeDbpSpinReels`,
    { DBP_SPIN_CRUISE: 0.55, DBP_SPIN_LEAD_MS: 120, DBP_SPIN_TURNS: 12, DBP_SPIN_STAGGER: 0.06 });
  const anim = { from: 40, to: 25, start: 0, dur: 3000, lead: 0, fromReels: { secret: false, reels: [3.4, 7.7] } };
  assert.deepEqual([...spin(anim, 0, 2)], [3.4, 7.7], "first frame = the snapshot");
  assert.deepEqual([...spin(anim, 3000, 2)], [2, 5], "still lands on the new value");
  anim.fromReels.secret = true;
  assert.deepEqual([...spin(anim, 0, 2)], [4, 0], "a snapshot from the other kind of strip is ignored");
  assert.match(DBP, /fromReels,\n\s*dur: feDbpSpinDuration\(\)/);
});

// With "hide defeated" on, combat.turns still holds the defeated, so a move crossed an
// invisible neighbour and the card appeared not to move.
test("move up/down crosses the neighbour on screen", () => {
  const body = fnSrc(ENTRY, "feCtMoveCombatant");
  assert.match(body, /S\.COMBAT_TRACKER_HIDE_DEFEATED/);
  assert.match(body, /\.filter\(\(t\) => t\.id === c\.id \|\| !\(hideDefeated && t\.isDefeated\)\)/);
});

test("updateToken skips movement but keeps mixed and other encounter updates", () => {
  const hook = ENTRY.match(/Hooks\.on\("updateToken", [\s\S]*?\n {2}\}\);/)[0];
  let update, renders = 0;
  runInNewContext(hook, {
    Hooks: { on: (_event, fn) => { update = fn; } },
    feCtGetCombat: () => ({ combatants: [{ tokenId: "participant" }] }),
    feCtScheduleRender: () => { renders++; },
  });
  const token = { id: "participant" };
  update(token, { _id: token.id, x: 100, y: 200, _movementHistory: [] });
  update({ id: "other" }, { hidden: true });
  assert.equal(renders, 0);
  update(token, { x: 100, hidden: true });
  update(token, { name: "New name" });
  update(token, { delta: { system: { attributes: { hp: { value: 1 } } } } });
  assert.equal(renders, 3);
});

// A tie between the two new neighbours has no value strictly between them, so the
// midpoint landed ON the tie and core's name/id tie-break decided whether the card moved.
test("move up/down breaks a tie instead of landing on it", () => {
  const planVm = runInNewContext(`${fnSrc(ENTRY, "feCtPlanMove")}\nfeCtPlanMove`);
  // Results come back from another realm; JSON drops the foreign prototypes deepEqual compares.
  const plan = (...a) => JSON.parse(JSON.stringify(planVm(...a)));
  const apply = (list, updates) => {
    const init = new Map(list.map((t) => [t.id, t.init]));
    for (const u of updates) init.set(u._id, u.initiative);
    return [...init].sort((a, b) => b[1] - a[1]).map(([id]) => id).join("");
  };
  const gap = [{ id: "A", init: 20 }, { id: "B", init: 15 }, { id: "C", init: 10 }];
  assert.deepEqual(plan(gap, "C", -1), [{ _id: "C", initiative: 17.5 }], "a gap needs one write");
  assert.deepEqual(plan(gap, "A", -1), null, "top edge");
  assert.deepEqual(plan(gap, "A", 1), [{ _id: "A", initiative: 12.5 }]);
  assert.deepEqual(plan(gap, "B", 1), [{ _id: "B", initiative: 9 }], "past the bottom edge");

  const tied = [{ id: "A", init: 15 }, { id: "B", init: 15 }, { id: "C", init: 15 }, { id: "D", init: 10 }];
  for (const [id, dir, want] of [["C", -1, "ACBD"], ["A", 1, "BACD"], ["B", -1, "BACD"], ["D", -1, "ABDC"]]) {
    const updates = plan(tied, id, dir);
    assert.equal(apply(tied, updates), want, `${id} ${dir}`);
    // Only the mover's own number may change; everyone renumbered around it keeps its badge.
    for (const u of updates) if (u._id !== id) assert.equal(Math.round(u.initiative), 15, `${u._id} keeps its badge`);
  }
  // The run stays inside the distinct values around it.
  const fenced = [{ id: "X", init: 15.2 }, { id: "A", init: 15 }, { id: "B", init: 15 }, { id: "C", init: 15 }];
  const u = plan(fenced, "C", -1);
  assert.equal(apply(fenced, u), "XACB");
  assert.ok(u.every((x) => x.initiative < 15.2 && x.initiative > 14.5));
  assert.equal(plan([{ id: "A", init: null }, { id: "B", init: 3 }], "B", -1), "need-init");
});

test("tracker cards never reveal a token the user cannot see", () => {
  assert.match(fnSrc(ENTRY, "feCtHandlePortraitClick"), /!token\.visible\) return;[\s\S]*animatePan/);
  const hover = fnSrc(ENTRY, "feCtHoverCombatant");
  assert.match(hover, /!token\.visible\) return;[\s\S]*_onHoverIn/);
  assert.ok(hover.indexOf("_ctHoverCombatantId = id") > hover.indexOf("_onHoverIn"), "the id is recorded only after a successful hover");
});

test("a rerender keeps the context menu unless its combatant is gone", () => {
  const render = fnSrc(ENTRY, "feCtRender");
  assert.match(render, /if \(menuFor && !combat\?\.combatants\?\.get\(menuFor\)\) feCtCloseContextMenu\(\);/);
  assert.ok(!/^\s*feCtCloseContextMenu\(\);/m.test(render), "no unconditional close");
  assert.match(ENTRY, /menu\.dataset\.combatantId = id;/);
  assert.match(render, /\(c\) => \(!c\.hidden \|\| feCtUserOwnsCombatant\(c\)\)/, "owners see their own hidden combatants");
});
