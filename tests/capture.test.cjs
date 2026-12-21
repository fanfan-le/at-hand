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

// A failed OCR registration must not make a working native screenshot fire twice.
test("one unavailable global key only enables its own panel fallback", async () => {
  const calls = [];
  let press;
  const keys = load("keys", {
    document: {
      querySelector: () => null,
      addEventListener: (_, fn) => { press = fn; },
      removeEventListener() {},
    },
  }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: false },
    "@tauri-apps/api/core": { invoke: async () => ["Ctrl+Shift+2"] },
  });
  const fallback = await keys.bindKey(keys.defaultKeys);
  assert.deepEqual(Array.from(fallback), ["Ctrl+Shift+2"]);
  keys.listenForCapture(keys.defaultKeys, fallback, quick => calls.push(quick));
  for (const code of ["Digit1", "Digit2"]) {
    press({ code, ctrlKey: true, shiftKey: true, preventDefault() {}, stopPropagation() {} });
  }
  assert.deepEqual(calls, [true]);
});

// A startup conflict belongs to its own key, never to editor tools or unrelated preferences.
test("editing only a tool never retries an occupied global key", async () => {
  let stored;
  const keys = load("keys", {
    localStorage: { getItem: () => stored, setItem: (_, value) => { stored = value; } },
  }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: false },
    "@tauri-apps/api/core": { invoke: () => { throw Error("occupied"); } },
  });
  const draft = structuredClone(keys.defaultKeys);
  draft.keys.pin = "F7";
  await keys.saveKeys(draft);
  assert.equal(keys.readKeys().keys.pin, "F7");
  draft.keys.capture = "F2";
  await assert.rejects(keys.saveKeys(draft), /occupied/);
  assert.equal(keys.readKeys().keys.capture, "Ctrl+Shift+1");
});

// A remap must validate the new chord, without forcing the existing fallback to register.
test("a rejected sibling does not block a new chord or rollback to a local-only profile", async () => {
  let stored;
  const calls = [];
  const keys = load("keys", {
    localStorage: { getItem: () => stored, setItem: (_, value) => { stored = value; } },
  }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: false },
    "@tauri-apps/api/core": { invoke: async (_, args) => {
      calls.push([...args.allowLocal]);
      return Array.from(args.keys).filter(key => key === "Ctrl+Shift+2");
    } },
  });
  const next = structuredClone(keys.defaultKeys);
  next.keys.capture = "F1";
  assert.deepEqual(await keys.saveKeys(next), ["Ctrl+Shift+2"]);
  next.keys.quick = "F2";
  assert.deepEqual(await keys.saveKeys(next), []);
  assert.deepEqual(await keys.saveKeys(keys.defaultKeys, true), ["Ctrl+Shift+2"]);
  assert.deepEqual(calls, [[false, true], [true, false], [true, true]]);
});

test("recording handles missing physical codes and keeps numpad digits distinct", () => {
  const keys = load("keys", {}, { "../launcher": { isMac: false } });
  assert.equal(keys.chord({ code: "", key: "p", ctrlKey: true }), "Ctrl+P");
  assert.equal(keys.chord({ code: "Numpad2", key: "2", altKey: true }), "Alt+Numpad2");
  assert.equal(keys.chord({ code: "Digit2", key: "@", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+2");
  assert.equal(keys.chord({ code: "ControlLeft", key: "Control" }), "");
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

// The OS starts capture directly, even when a React page has no listeners.
test("settings and editors keep local capture and OCR without duplicating global shortcuts", async () => {
  const handlers = {};
  const calls = [];
  let recording = false;
  const keys = load("keys", {
    document: {
      querySelector: selector => selector.includes("recording") && recording,
      addEventListener: (name, callback, capture) => {
        assert.equal(capture, true, "must run before editor handlers");
        handlers[name] = callback;
      },
      removeEventListener: name => { delete handlers[name]; },
    },
  }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: false },
    "@tauri-apps/api/event": { listen: async () => () => {} },
  });
  const settings = { global: true, keys: { capture: "F1", quick: "F2" } };
  const press = (key, extra = {}) => handlers.keydown({ key, preventDefault() {}, stopPropagation() {}, ...extra });
  const start = (fallback = []) => keys.listenForCapture(settings, fallback, quick => calls.push(quick));
  const stop = start();
  press("F1");
  press("F2");
  assert.deepEqual(calls, []);
  stop();
  assert.deepEqual(Object.keys(handlers), []);
  const stopFallback = start(["F1", "F2"]);
  press("F2");
  stopFallback();
  settings.global = false;
  const stopLocal = start();
  recording = true;
  press("F2");
  recording = false;
  press("F1", { repeat: true });
  press("F1", { defaultPrevented: true });
  press("F1", { isComposing: true });
  press("F1");
  press("F2");
  assert.deepEqual(calls, [true, false, true]);
  stopLocal();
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

test("macOS chord and validateKey accept Command, Option, Ctrl, IME and dead-key combinations", () => {
  const keys = load("keys", { localStorage: { getItem: () => null } }, {
    "../api": { isTauriEnv: () => true },
    "../launcher": { isMac: true },
    "@tauri-apps/api/core": { invoke: () => {} },
    "@tauri-apps/api/event": { listen: async () => () => {} },
  });
  const base = keys.defaultKeys;
  assert.equal(
    keys.chord({ metaKey: true, shiftKey: true, ctrlKey: false, altKey: false, key: "A", code: "KeyA" }),
    "Super+Shift+A",
  );
  assert.equal(
    keys.chord({ metaKey: false, shiftKey: false, ctrlKey: false, altKey: true, key: "Dead", code: "KeyE" }),
    "Alt+E",
  );
  assert.equal(
    keys.chord({ metaKey: true, shiftKey: false, ctrlKey: false, altKey: true, key: "Process", code: "Digit1" }),
    "Super+Alt+1",
  );
  assert.equal(keys.validateKey(base, "capture", "Super+Shift+A"), "");
  assert.equal(keys.validateKey(base, "capture", "Alt+E"), "");
  assert.equal(keys.validateKey(base, "capture", "Super+Alt+1"), "");
  assert.equal(keys.validateKey(base, "capture", "F4"), "");
});

test("pin OCR copies flattened content, reuses it and ignores cancelled or empty results", async () => {
  const copied = [];
  const image = {};
  let reads = 0;
  let result = "https://example.org/demo";
  const { pinText } = load("pinText", {}, {
    "../api": { api: { copyText: async text => copied.push(text) } },
    "./source": {
      fromImage: async blob => { assert.equal(blob, image); return blob; },
      recognize: async () => { reads++; return result; },
    },
  });
  const first = pinText(image);
  assert.equal(await first.copy(), true);
  assert.equal(await first.copy(), true);
  assert.equal(reads, 1);
  const second = pinText(image);
  result = "not copied";
  const pending = second.copy();
  second.cancel();
  assert.equal(await pending, false);
  result = "   ";
  await assert.rejects(second.copy(), /未识别到文字/);
  assert.deepEqual(copied, ["https://example.org/demo", "https://example.org/demo"]);
});
