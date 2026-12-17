const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

// Load real desktop code without creating a window or reserving OS shortcuts in CI.
function load(name, state = {}, modules = {}) {
  const file = path.join(__dirname, "../src/shot", name + ".ts");
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { ...state, exports, require: (id) => modules[id] }, { filename: file });
  return exports;
}

test("global capture defaults, saved opt-out and custom shortcuts", async () => {
  let saved;
  const calls = [];
  const keys = load("keys", { localStorage: { getItem: () => saved } }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: false },
    "@tauri-apps/api/core": { invoke: (cmd, data) => calls.push([cmd, ...data.keys]) },
  });
  await keys.bindKey(keys.readKeys());
  // Older profiles can have custom keys without a global preference.
  saved = JSON.stringify({ keys: { capture: "F4", quick: "F8" } });
  await keys.bindKey(keys.readKeys());
  saved = JSON.stringify({ global: false });
  await keys.bindKey(keys.readKeys());
  saved = JSON.stringify({ global: true, keys: { capture: "F1", quick: "F24" } });
  await keys.bindKey(keys.readKeys());
  assert.deepEqual(calls, [
    ["bind_capture", "Ctrl+Shift+1", "Ctrl+Shift+2"],
    ["bind_capture", "F4", "F8"],
    ["bind_capture"],
    ["bind_capture", "F1", "F24"],
  ]);
});

const { adjust, edges } = load("crop");
const image = { width: 300, height: 180 };
const box = { x: 20, y: 15, width: 70, height: 45 };

test("the crop moves and resizes in original pixels", () => {
  assert.deepEqual({ ...adjust(box, "move", -200, 200, image) }, { ...box, x: 0, y: 135 });
  assert.deepEqual({ ...adjust(box, "se", 1, 0, image) }, { ...box, width: 71 });
  assert.deepEqual({ ...adjust(box, "w", 1, 10, image) }, { ...box, x: 21, width: 69 });
  assert.deepEqual({ ...adjust(box, "nw", 200, 200, image) }, { x: 87, y: 57, width: 3, height: 3 });
});

test("all eight handles stay in bounds when dragged past the opposite edge", () => {
  assert.equal(edges.length, 8);
  for (const edge of edges) {
    for (const dx of [-500, 500]) for (const dy of [-500, 500]) {
      const { x, y, width, height } = adjust(box, edge, dx, dy, image);
      assert.ok(x >= 0 && y >= 0 && width >= 3 && height >= 3);
      assert.ok(x + width <= image.width && y + height <= image.height);
    }
  }
});

// Exercise both dispatch routes with the settings modal open and no native window.
test("settings keep screenshot and OCR active except during key recording", async () => {
  const handlers = {};
  const calls = [];
  let recording = false;
  const keys = load("keys", {
    document: {
      querySelector: selector => selector.includes("recording") && recording,
      addEventListener: (name, callback) => { handlers[name] = callback; },
      removeEventListener: name => { delete handlers[name]; },
    },
  }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: false },
    "@tauri-apps/api/event": {
      listen: async (name, callback) => {
        handlers[name] = callback;
        return () => { delete handlers[name]; };
      },
    },
  });
  const settings = { global: true, keys: { capture: "F1", quick: "F2" } };
  const press = (key, extra = {}) => handlers.keydown({ key, preventDefault() {}, ...extra });
  const start = () => keys.listenForCapture(settings, false, quick => calls.push(quick));
  const stop = start();
  press("F1");
  handlers["capture-shortcut"]({ payload: false });
  handlers["capture-shortcut"]({ payload: true });
  recording = true;
  handlers["capture-shortcut"]({ payload: true });
  assert.deepEqual(calls, [false, true]);
  await stop();
  assert.deepEqual(Object.keys(handlers), []);
  settings.global = false;
  const stopLocal = start();
  press("F2");
  recording = false;
  press("F1", { repeat: true });
  press("F1", { defaultPrevented: true });
  press("F1", { isComposing: true });
  press("F1");
  press("F2");
  assert.deepEqual(calls, [false, true, false, true]);
  await stopLocal();
});

test("color formatting and pixel diff highlight only changed or out-of-bounds pixels", () => {
  const color = load("color");
  assert.equal(color.rgbToHex(16, 255, 0), "#10FF00");
  assert.equal(color.formatRgb(16, 255, 0), "rgb(16, 255, 0)");

  const diff = load("diff");
  const a = new Uint8ClampedArray([
    100, 100, 100, 255,
    10, 20, 30, 255,
  ]);
  const b = new Uint8ClampedArray([
    100, 102, 100, 255, // within threshold -> unchanged
    200, 20, 30, 255,   // changed
  ]);
  const res = diff.computePixelDiff(a, 2, 1, b, 2, 1, 24);
  assert.equal(res.width, 2);
  assert.equal(res.height, 1);
  assert.equal(res.changed, 1);
  assert.equal(res.total, 2);
  assert.equal(res.ratio, 0.5);
  // Second pixel highlighted in magenta (#ff2d78)
  assert.deepEqual(Array.from(res.data.slice(4, 8)), [255, 45, 120, 255]);
});
