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
  saved = JSON.stringify({ global: false });
  await keys.bindKey(keys.readKeys());
  saved = JSON.stringify({ global: true, keys: { capture: "F1", quick: "F24" } });
  await keys.bindKey(keys.readKeys());
  assert.deepEqual(calls, [
    ["bind_capture", "Ctrl+Shift+1", "Ctrl+Shift+2"],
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
