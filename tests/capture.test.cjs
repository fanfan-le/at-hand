const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

// Load real desktop code without creating a window or reserving OS shortcuts in CI.
function load(name, state = {}, modules = {}) {
  const file = path.join(__dirname, "../src/shot", name + ".ts");
  // CommonJS has no import.meta URL. The OCR preference tests never start the browser worker.
  const source = readFileSync(file, "utf8").replace("import.meta.url", JSON.stringify(file));
  const { outputText } = ts.transpileModule(source, {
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

test("PP-OCRv4 pre/post-processing pads crops, extracts boxes, decodes CTC and unmaps coordinates", () => {
  const ppocr = load("ppocr");
  const dict = ppocr.parseDict("a\nb\n中\n文\n");
  assert.deepEqual(Array.from(dict), ["a", "b", "中", "文"]);

  // CTC greedy decode: 0 = blank, 1..4 = dict entries, 5 = space; repeated indices collapse.
  const classes = 6;
  const seq = [0, 3, 3, 0, 4, 5, 1, 1, 2];
  const logits = new Float32Array(seq.length * classes);
  seq.forEach((cls, t) => {
    logits[t * classes + cls] = 0.96;
  });
  const decoded = ppocr.decodeCtc(logits, seq.length, classes, dict);
  assert.equal(decoded.text, "中文 ab");
  assert.ok(decoded.conf > 0.95);

  // Synthetic DBNet probability map with two horizontal text components on different rows.
  const padW = 64, padH = 64;
  const prob = new Float32Array(padW * padH);
  for (let y = 10; y <= 18; y++) for (let x = 8; x <= 40; x++) prob[y * padW + x] = 0.9;
  for (let y = 36; y <= 44; y++) for (let x = 12; x <= 50; x++) prob[y * padW + x] = 0.85;
  const boxes = ppocr.extractDetBoxes(prob, padW, padH, 128, 128, 64, 64);
  assert.equal(boxes.length, 2);
  assert.ok(boxes[0].y < boxes[1].y);

  // Assemble un-pads coordinates cleanly into [0, 1] and drops isolated low-confidence icon noise.
  const lines = ppocr.assembleLines(
    [
      { text: "第二行", conf: 0.98, box: { x: 20, y: 60, w: 60, h: 20, score: 0.9 } },
      { text: "自", conf: 0.58, box: { x: 16, y: 16, w: 16, h: 16, score: 0.7 } },
      { text: "第一行右", conf: 0.95, box: { x: 76, y: 18, w: 30, h: 20, score: 0.9 } },
      { text: "第一行左", conf: 0.97, box: { x: 16, y: 16, w: 40, h: 20, score: 0.9 } },
    ],
    100,
    100,
    16,
  );
  assert.deepEqual(
    Array.from(lines, (l) => l.text),
    ["第一行左", "第一行右", "第二行"],
  );
  assert.ok(lines.every((l) => l.x >= 0 && l.y >= 0 && l.x + l.w <= 1 && l.y + l.h <= 1));

  // Single-line URL cleanup matches shot_ocr.rs::clean.
  assert.equal(
    ppocr.formatLinesText([{ text: " https : //example.com /a?x = 1 ", x: 0, y: 0, w: 1, h: 1 }]),
    "https://example.com/a?x=1",
  );
});

test("quick OCR is opt-in, persisted independently and safe with blocked storage", () => {
  const values = new Map();
  const host = load("ocrHost", {
    localStorage: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) },
  });
  assert.equal(host.readQuickOcr(), false);
  host.saveOcrMode("native");
  assert.equal(host.saveQuickOcr(true), true);
  assert.equal(host.readQuickOcr(), true);
  assert.equal(host.readOcrMode(), "native");
  assert.equal(host.saveQuickOcr(false), false);
  assert.equal(load("ocrHost").saveQuickOcr(true), false);
});

test("direct extraction prefers neural OCR and preserves prose and invalid endpoints", async () => {
  const engines = [];
  let result = "服务器地址：192.168.1.20：8080\n备注：999.0.0.1：80 127.0.0.1：99999";
  const { recognizeSelection } = load("source", {}, {
    "../api": { isTauriEnv: () => true },
    "../recordTools": load("../recordTools"),
    "./ocrHost": { readOcrMode: () => "native" },
    "@tauri-apps/api/window": { getCurrentWindow: () => ({ label: "shot" }) },
    "@tauri-apps/api/core": {
      invoke: (cmd, bytes, { headers }) => {
        assert.equal(cmd, "read_selection");
        engines.push(headers["x-engine"]);
        return result;
      },
    },
  });
  const crop = {
    width: 100, height: 50,
    getContext: () => ({ getImageData: () => ({ data: new Uint8Array(20000) }) }),
  };
  assert.equal(await recognizeSelection(crop, true), result.replace("：8080", ":8080"));
  assert.equal(await recognizeSelection(crop, false), result);
  assert.deepEqual(engines, ["neural", "native"]);
  result = "  \n";
  await assert.rejects(recognizeSelection(crop, true), /未识别到文字/);
});
