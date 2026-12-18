import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("Classic rerenders keep the same editable portrait and reject stale downscales", async () => {
  const source = readFileSync(new URL("../scripts/fe-portrait-hq.js", import.meta.url), "utf8");
  const jobs = [], writes = [];
  let srcChanged;
  const apply = runInNewContext(source.replace(/^export /gm, "") + `
    feHQImageDownscale = () => new Promise(resolve => jobs.push(resolve));
    feApplyHQPortrait
  `, {
    Hooks: { on() {} }, window: { devicePixelRatio: 1 }, jobs,
    MutationObserver: class {
      constructor(fn) { srcChanged = fn; }
      observe() {}
    },
  });
  const img = {
    src: "hero.png", dataset: {},
    hasAttribute(name) { return name === "data-edit" || name in this; },
    getAttribute(name) { return this[name]; },
    setAttribute(name, value) { writes.push(name); this[name] = value; },
    removeAttribute(name) { writes.push(name); delete this[name]; },
  };
  const render = (width = 100) => apply(img, img.src, width, 100);
  render();
  render();
  assert.equal(jobs.length, 1);
  jobs.shift()("data:hero");
  await Promise.resolve();
  render();
  assert.deepEqual(writes, ["srcset"]);
  assert.equal(img.srcset, "data:hero 1x");
  assert.equal(img.src, "hero.png");
  render(200);
  render(300);
  jobs.pop()("data:large");
  jobs.pop()("data:medium");
  await Promise.resolve();
  assert.equal(img.srcset, "data:large 1x");
  img.src = "other.png";
  srcChanged();
  assert.equal(img.srcset, undefined);
  render();
  img.src = "picked.png";
  jobs.shift()("data:other");
  await Promise.resolve();
  assert.equal(img.srcset, undefined);
  assert.equal(img.src, "picked.png");
});

function setup() {
  const hooks = {}, idle = [], bitmaps = [], frames = [];
  let intersect;
  const source = readFileSync(new URL("../scripts/fe-portrait-hq.js", import.meta.url), "utf8");
  runInNewContext(source.replace(/^export /gm, ""), {
    Hooks: { on(name, fn) { hooks[name] = fn; } },
    requestAnimationFrame: fn => frames.push(fn),
    HTMLElement: Object, URL,
    window: { location: { origin: "https://example.org" }, requestIdleCallback: fn => idle.push(fn) },
    document: {
      baseURI: "https://example.org/",
      createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => "data:thumb" })
    },
    IntersectionObserver: class {
      constructor(fn) { intersect = fn; }
      observe() {}
      unobserve() {}
    },
    createImageBitmap(img) { bitmaps.push(img); return { close() {} }; }
  });
  const images = Array.from({ length: 100 }, (_, i) => ({
    src: i + ".png", dataset: {}, isConnected: true, naturalWidth: 2048, naturalHeight: 2048,
    getAttribute(name) { return this[name]; }, hasAttribute: () => false,
    removeAttribute(name) { delete this[name]; }, addEventListener() {}, removeEventListener() {}
  }));
  const entry = (target, isIntersecting = true) => ({
    target, isIntersecting, boundingClientRect: { width: 40, height: 40 }
  });
  const render = () => hooks.renderActorDirectory(null, { querySelectorAll: () => images });
  return { images, entry, render, intersect: entries => intersect(entries), idle, bitmaps, frames };
}

test("actor directory reuses loaded images and drops hidden thumbnails between idle jobs", async () => {
  const { images, entry, render, intersect, idle, bitmaps } = setup();
  render();
  intersect(images.map(img => entry(img)));
  assert.equal(idle.length, 1);
  assert.equal(bitmaps.length, 0);
  await idle.shift()();
  assert.deepEqual(bitmaps, [images[0]]);
  assert.equal(images[0].src, "data:thumb");
  assert.equal(images[0].dataset.feHqSrc, "0.png");
  intersect(images.slice(1).map(img => entry(img, false)));
  await idle.shift()();
  assert.equal(bitmaps.length, 1);
  assert.equal(idle.length, 0);
  intersect([entry(images[1])]);
  await idle.shift()();
  assert.equal(images[1].src, "data:thumb");
});

test("lazy actors start two originals per frame, skip collapsed rows and honor custom sources", () => {
  const { images, entry, render, intersect, frames } = setup();
  for (const img of images) Object.assign(img, { loading: "lazy", naturalWidth: 0 });
  images[7].srcset = "custom.png 2x";
  images[8].hasAttribute = name => name === "data-edit";
  images[9].src = "https://elsewhere.example/portrait.png";
  render();
  assert.equal(images[7].srcset, "custom.png 2x");
  assert.equal(images[8].srcset, undefined);
  assert.equal(images[9].srcset, undefined);
  intersect(images.slice(0, 6).map(img => entry(img)));
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(images[0].srcset, undefined);
  assert.equal(images[1].srcset, undefined);
  assert.ok(images[2].srcset);
  intersect(images.slice(0, 6).map(img => entry(img, false)));
  frames.shift()();
  assert.equal(frames.length, 0);
  assert.ok(images[2].srcset);
  assert.equal(images[2].src, "2.png");
  intersect([entry(images[2])]);
  frames.shift()();
  assert.equal(images[2].srcset, undefined);
});

test("a directory redraw can display the cached thumbnail before loading the original", async () => {
  const { images, entry, render, intersect, frames, idle, bitmaps } = setup();
  render();
  intersect([entry(images[0])]);
  await idle.shift()();
  const replacement = { ...images[0], src: "0.png", dataset: {}, loading: "lazy", naturalWidth: 0 };
  images[0] = replacement;
  render();
  intersect([entry(replacement)]);
  frames.shift()();
  assert.equal(replacement.src, "data:thumb");
  assert.equal(replacement.dataset.feHqSrc, "0.png");
  assert.equal(replacement.srcset, undefined);
  assert.equal(bitmaps.length, 1);
});
