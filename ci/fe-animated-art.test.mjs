import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { setImmediate as flush } from "node:timers/promises";

function script(name) {
  return readFileSync(new URL("../scripts/" + name, import.meta.url), "utf8");
}

function setup(env) {
  const events = {}, ticks = new Set(), closed = [];
  let enabled = true, toggle, now = 0, decodes = 0;
  const register = (name, fn) => { events[name] = fn; };
  const ctx = {
    AbortController, queueMicrotask, setTimeout, clearTimeout, URL, feFormat: k => k,
    Hooks: { on: register, once: register },
    S: { ANIMATED_TILE_ENABLED: "ceAnimatedTileEnabled" }, MODULE_ID: "female_edition",
    game: { settings: { get: () => enabled } },
    feRegisterSetting: (_, fn) => { toggle = fn; },
    performance: { now: () => now },
    document: { baseURI: "http://localhost/game", createElement: () => ({ getContext: () => ({ drawImage() {}, clearRect() {} }) }) },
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
    (env ? "" : "\nfeAtDecodeAnimation = decode;"), Object.assign(ctx, env));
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

function loader(fetch, { size = 16, count = 2, timers = {} } = {}) {
  const decoded = [], released = [], closed = [];
  const s = setup({
    fetch,
    // Fast forward backoff, but let the normal fetch timeout be cancelled.
    // Node 20 can corrupt the immediate queue if clearImmediate gets a Timeout.
    setTimeout: (fn, ms) => {
      if (ms < 30000) {
        const handle = setImmediate(fn);
        return () => clearImmediate(handle);
      }
      const handle = setTimeout(fn, ms);
      return () => clearTimeout(handle);
    },
    clearTimeout: cancel => cancel(),
    ...timers,
    ImageDecoder: class {
      static async isTypeSupported() { return true; }
      tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: count } };
      async decode({ frameIndex }) {
        decoded.push(frameIndex);
        return { image: { duration: 40000, close: () => released.push(frameIndex) } };
      }
      close() { closed.push(this); }
    },
    createImageBitmap: async () => ({ width: size, height: size, close() {} }),
  });
  return { ...s, decoded, released, closed };
}

const ok = () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });

test("transient requests retry together and a failed URL can be drawn again", async () => {
  let calls = 0;
  const s = loader(async () => {
    if (++calls === 1) throw new TypeError("offline");
    if (calls === 2) return { ok: false, status: 503 };
    return ok();
  });
  s.draw("Token", "same.webp");
  s.draw("Token", "same.webp");
  for (let i = 0; i < 4; i++) await flush();
  assert.equal(calls, 3);
  assert.equal(s.debug().active, 2);
  assert.equal(s.debug().players, 1);

  let attempts = 0;
  const fail = loader(async () => ++attempts <= 3 ? { ok: false, status: 503 } : ok());
  const token = fail.draw("Token", "retry.webp");
  await flush(); await flush(); await flush(); await flush();
  assert.equal(attempts, 3);
  assert.equal(fail.debug().cached.length, 0);
  fail.events.drawToken(token);
  await flush();
  assert.equal(fail.debug().active, 1);
  assert.equal(attempts, 4);
});

test("missing files do not retry, and teardown cancels backoff", async () => {
  let calls = 0;
  const s = loader(async url => {
    calls++;
    return { ok: false, status: url.includes("missing") ? 404 : 503 };
  });
  s.draw("Token", "missing.webp");
  s.draw("Token", "offline.webp");
  await flush();
  s.events.canvasTearDown();
  await flush(); await flush();
  assert.equal(calls, 2);
  assert.equal(s.debug().cached.length, 0);
});

test("a burst of token probes is bounded and queued work is discarded on scene change", async () => {
  const pending = [];
  const s = loader((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    pending.push(() => resolve(ok()));
  }));
  for (let i = 0; i < 30; i++) s.draw("Token", i + ".webp");
  await flush();
  assert.equal(pending.length, 3);
  assert.equal(s.debug().queued, 27);
  pending[0]();
  await flush();
  assert.equal(pending.length, 4);
  s.events.canvasTearDown();
  await flush();
  assert.equal(pending.length, 4);
  assert.equal(s.debug().loading + s.debug().queued, 0);
  assert.equal(s.debug().preloadedBytes, 0);
});

test("only a restored original texture is reclaimed, including on a non-leading shared token", async () => {
  const s = setup();
  s.draw("Token", "walk.webp");
  const t = s.draw("Token", "walk.webp");
  const original = t.mesh.texture;
  await flush();
  const animated = t.mesh.texture;
  t.mesh.texture = original;
  s.events.refreshToken(t);
  assert.equal(t.mesh.texture, animated);
  const other = {};
  t.mesh.texture = other;
  s.events.refreshToken(t);
  s.tick();
  assert.equal(t.mesh.texture, other);
  t.mesh.texture = original;
  for (let i = 0; i < 15; i++) s.tick();
  assert.equal(t.mesh.texture, animated);
});

test("large animations decode on demand and stop at the last frame of a non-looping tile", async () => {
  const s = loader(ok, { size: 4096, count: 3 });
  const tile = s.draw("Tile", "large.webp", { video: { loop: false } });
  await flush();
  assert.deepEqual(s.decoded, [0]);
  assert.equal(s.debug().tiles[0].streaming, true);
  tile.visible = false;
  s.tick();
  assert.deepEqual(s.decoded, [0]);
  tile.visible = true;
  for (let i = 0; i < 4; i++) { s.tick(); await flush(); }
  assert.deepEqual(s.decoded, [0, 1, 2]);
  assert.deepEqual(s.released, s.decoded);
  assert.equal(s.debug().tiles[0].playing, false);
  assert.equal(s.debug().tiles[0].index, 2);
  s.events.destroyTile(tile);
  await flush();
  assert.equal(s.closed.length, 1);
});

test("the shared preloading budget is released when scenes change", async () => {
  const s = loader(ok, { size: 2048, count: 5 });
  for (let i = 0; i < 4; i++) s.draw("Token", i + ".webp");
  await flush();
  assert.equal(s.debug().preloadedBytes, 240 * 1024 * 1024);
  assert.equal(s.debug().tokens.filter(t => t.streaming).length, 1);
  s.events.canvasTearDown();
  await flush();
  assert.equal(s.debug().preloadedBytes, 0);
  assert.equal(s.closed.length, 4);
});

test("an effect covering the token during loading retains its texture until it restores the original", async () => {
  const s = setup();
  const token = s.draw("Token", "walk.webp");
  const original = token.mesh.texture, effect = {};
  token.mesh.texture = effect;
  await flush();
  s.events.refreshToken(token);
  assert.equal(token.mesh.texture, effect);
  token.mesh.texture = original;
  s.events.refreshToken(token);
  assert.equal(s.debug().tokens[0].textureSwapped, true);
  assert.equal(s.decodes(), 1);
  s.events.canvasTearDown();
  assert.equal(token.mesh.texture, original);
});
