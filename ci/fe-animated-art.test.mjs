import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { setImmediate as flush } from "node:timers/promises";

function script(name) {
  return readFileSync(new URL("../scripts/" + name, import.meta.url), "utf8");
}

function setup() {
  const events = {}, ticks = new Set(), closed = [];
  let enabled = true, toggle, now = 0, decodes = 0;
  const register = (name, fn) => { events[name] = fn; };
  const ctx = {
    AbortController, queueMicrotask,
    Hooks: { on: register, once: register },
    S: { ANIMATED_TILE_ENABLED: "ceAnimatedTileEnabled" }, MODULE_ID: "female_edition",
    game: { settings: { get: () => enabled } },
    feRegisterSetting: (_, fn) => { toggle = fn; },
    performance: { now: () => now },
    document: { createElement: () => ({ getContext: () => ({ drawImage() {}, clearRect() {} }) }) },
    canvas: {
      tiles: { placeables: [] }, tokens: { placeables: [] },
      app: { screen: { width: 300, height: 200 }, ticker: { add: fn => ticks.add(fn), remove: fn => ticks.delete(fn) } },
    },
    PIXI: {
      BaseTexture: class { dirtyId = 0; update() { this.dirtyId++; } },
      Texture: class { destroy() { this.destroyed = true; } },
      MIPMAP_MODES: {}, SCALE_MODES: {}, UPDATE_PRIORITY: {},
    },
    decode: async src => {
      decodes++;
      if (src === "still.webp") return null;
      const frames = [0, 1].map(i => ({ close: () => closed.push(i) }));
      return { width: 16, height: 16, frames, delays: [40, 40], totalMs: 80 };
    },
  };
  runInNewContext(script("fe-animated-tile.js").replace(/^import .*$/gm, "") +
    "\nfeAtDecodeAnimation = decode;", ctx);
  events.init();
  function draw(type, src, opts = {}) {
    const obj = {
      document: { documentName: type, texture: { src }, ...opts },
      mesh: { texture: {} }, texture: {}, visible: true, renderable: true,
    };
    ctx.canvas[type === "Token" ? "tokens" : "tiles"].placeables.push(obj);
    events["draw" + type](obj);
    return obj;
  }
  return {
    events, draw, closed, debug: ctx.feAnimatedTileDebug, decodes: () => decodes,
    tick() { now += 41; for (const fn of ticks) fn(); },
    enable(value) { enabled = value; toggle(); },
  };
}

test("tokens share tile frames, preserve ring art and ignore tile playback flags", async () => {
  const s = setup();
  const tile = s.draw("Tile", "walk.webp", { video: { autoplay: false } });
  const token = s.draw("Token", "still.webp", { ring: { enabled: true, subject: { texture: "walk.webp" } } });
  const artwork = token.mesh.texture, source = token.texture, tileSource = tile.texture;
  await flush();
  assert.equal(s.decodes(), 1);
  assert.equal(s.debug().active, 2);
  assert.equal(token.texture, source);
  assert.notEqual(token.mesh.texture, artwork);
  s.tick();
  assert.equal(s.debug().tokens[0].index, 1);
  assert.equal(s.debug().tiles[0].index, 0);
  token.mesh.texture = artwork;
  s.events.refreshToken(token);
  assert.equal(s.debug().tokens[0].textureSwapped, true);
  s.enable(false);
  await flush();
  assert.equal(tile.texture, tileSource);
  assert.equal(token.mesh.texture, artwork);
  assert.equal(s.debug().tickerBound, false);
  assert.equal(s.closed.length, 2);
  s.enable(true);
  await flush();
  assert.equal(s.debug().active, 2);
  s.events.canvasTearDown();
  assert.equal(s.debug().cached.length, 0);
});

test("redraw, source change and teardown invalidate pending token decodes", async () => {
  const s = setup();
  const obj = s.draw("Token", "walk.webp");
  const first = obj.mesh, original = first.texture;
  obj.mesh = { texture: {} };
  s.events.drawToken(obj);
  await flush();
  assert.equal(first.texture, original);
  assert.equal(s.debug().active, 1);
  const animated = obj.mesh.texture;
  const replacement = {};
  obj.mesh.texture = replacement;
  obj.document.texture.src = "still.webp";
  s.events.refreshToken(obj);
  await flush();
  assert.equal(animated.destroyed, true);
  assert.equal(obj.mesh.texture, replacement);
  assert.equal(s.debug().active, 0);
  obj.document.texture.src = "walk.webp";
  s.events.refreshToken(obj);
  s.events.destroyToken(obj);
  s.draw("Token", "other.gif");
  s.events.canvasTearDown();
  await flush();
  assert.equal(s.debug().active, 0);
  assert.equal(s.debug().tickerBound, false);
});

test("animated sheet images bypass static HQ snapshots, even with a warm thumbnail cache", async () => {
  const src = script("fe-portrait-hq.js").replace(/^export /gm, "");
  const env = {
    Hooks: { on() {} }, window: { location: { origin: "http://localhost" } },
    URL, document: { baseURI: "http://localhost/game" },
    fetch: async () => ({ ok: true, blob: () => new Blob(["RIFF....WEBPVP8X....\x02"]) }),
    createImageBitmap: async () => ({ width: 512, height: 512 }),
  };
  const hq = runInNewContext(src + '\n_encodeBitmap = () => "still"; ({ feHQImageDownscale, _nativePortrait })', env);
  assert.equal(await hq.feHQImageDownscale("art.webp", 100, 100), "still");
  assert.equal(await hq.feHQImageDownscale("art.webp", 100, 100, true), null);
  for (const data of ["GIF89a", "....ftypavis", "\x89PNG....\0\0\0\0acTL...."]) {
    assert.equal(await hq._nativePortrait(new Blob([Buffer.from(data, "latin1")])), true);
  }
  assert.equal(await hq._nativePortrait(new Blob(["RIFF....WEBPVP8X....\x10"])), false);
});

test("identical tokens share one surface, cull only when all are offscreen and release on last removal", async () => {
  const s = setup();
  const tokens = Array.from({ length: 30 }, () => s.draw("Token", "walk.webp"));
  for (const t of tokens) t.mesh.getBounds = () => ({ x: 500, y: 0, width: 50, height: 50 });
  await flush();
  assert.equal(s.debug().players, 1);
  assert.equal(new Set(tokens.map(t => t.mesh.texture)).size, 1);
  const texture = tokens[0].mesh.texture;
  const before = s.debug().tokens[0].dirtyId;
  s.tick();
  assert.equal(s.debug().tokens[0].dirtyId, before);
  const last = tokens.pop();
  last.mesh.getBounds = () => ({ x: -5, y: 0, width: 50, height: 50 });
  s.tick();
  s.tick();
  assert.equal(s.debug().tokens[0].dirtyId, before + 1);
  for (const obj of tokens) s.events.destroyToken(obj);
  await flush();
  assert.equal(s.closed.length, 0);
  assert.equal(last.mesh.texture, texture);
  s.events.destroyToken(last);
  await flush();
  assert.equal(texture.destroyed, true);
  assert.equal(s.closed.length, 2);
  assert.equal(s.debug().cached.length, 0);
  assert.equal(s.debug().players, 0);
  assert.equal(s.debug().tickerBound, false);
});
