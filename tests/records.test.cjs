const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

// Isolate preview collections so tests cannot touch desktop history or another fixture.
function loadApi(invoke, module = false) {
  const file = path.join(__dirname, "../src/api.ts");
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const window = invoke ? { __TAURI_INTERNALS__: {} } : {};
  vm.runInNewContext(outputText, { window, exports, require: () => ({ invoke }) }, { filename: file });
  return module ? exports : exports.api;
}

test("VDI choosers only suspend outside-click handling until they close", async () => {
  let finish;
  const { api, pickerActive, withPicker } = loadApi(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    true,
  );
  const choice = api.pickVdiFolder(true);
  assert.equal(pickerActive(), true);
  await assert.rejects(
    withPicker(async () => {
      throw Error("cancel");
    }),
    /cancel/,
  );
  assert.equal(pickerActive(), true);
  finish(null);
  await choice;
  assert.equal(pickerActive(), false);
});

test("Windows panels have no taskbar or shadow rim and the companion remains topmost", () => {
  const { app } = JSON.parse(readFileSync(path.join(__dirname, "../src-tauri/tauri.conf.json"), "utf8"));
  for (const label of ["main", "island"]) {
    const w = app.windows.find((item) => item.label === label);
    assert.equal(w.skipTaskbar, true);
    assert.equal(w.transparent, true);
    assert.equal(w.shadow, false);
    if (label === "island") assert.equal(w.alwaysOnTop, true);
  }
});

test("filtered multi-delete preserves unselected, pinned and unrelated records", async () => {
  const api = loadApi();
  const search = (kind = "all") => api.searchAll("", "all", kind, []);
  const before = await search();
  const ids = (await search("snippet")).quickItems.map((item) => item.id);
  assert.ok(ids.length);
  assert.equal(await api.deleteRecords("quick", ids), ids.length);
  const after = await search();
  assert.deepEqual(
    after.quickItems,
    before.quickItems.filter((item) => item.kind !== "snippet"),
  );
  assert.deepEqual(after.files, before.files);
  assert.deepEqual(after.clipboard, before.clipboard);
  const [a, b] = after.clipboard;
  assert.equal(await api.deleteRecords("clipboard", [b.id, a.id, b.id, "expired"]), 2);
  const last = await search();
  assert.deepEqual(last.clipboard, after.clipboard.slice(2));
  assert.deepEqual(last.quickItems, after.quickItems);
});

test("native batch skips empty requests and propagates transaction failure", async () => {
  const calls = [];
  const api = loadApi(async (command, { scope, ids }) => {
    calls.push([command, scope, ...ids]);
    throw new Error("rollback");
  });
  assert.equal(await api.deleteRecords("quick", []), 0);
  await assert.rejects(api.deleteRecords("clipboard", ["a", "b"]), /rollback/);
  assert.deepEqual(calls, [["delete_records", "clipboard", "a", "b"]]);
});

// Exercise the same pure helpers as the desktop UI without reading a system clipboard.
function helpers(module) {
  const file = path.join(__dirname, "../src/" + module + ".ts");
  const result = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(result.outputText, {
    exports,
    URL,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    crypto: require("node:crypto"),
  });
  return exports;
}
test("copy order, deduplication and individual addresses", () => {
  const { orderedRecords, combineRecords, addresses } = helpers("recordTools");
  const items = ["a", "b", "a"].map((content, id) => ({ type: "clipboard", item: { id, content } }));
  const ordered = orderedRecords(items, new Set([1, 2, 0]));
  assert.equal(combineRecords(ordered, "tab", false), "b\ta\ta");
  assert.equal(combineRecords(ordered, "line", true), "b\na");
  assert.equal(
    addresses("https://example.org/a?q=x，test@example.org 127.0.0.1:8080 256.1.2.3 test@example.org")
      .map((x) => x.label)
      .join(","),
    "链接,邮箱,IP",
  );
});
test("templates share named fields, convert UTF-8 and reject malformed backups", () => {
  const { renderTemplate, transforms, readBackup } = helpers("deskTools");
  const result = renderTemplate(
    "{{客户}} / {{客户}} / {{状态|完成|处理中}}",
    new Map([["客户", "小犀"]]),
  );
  assert.equal(result.text, "小犀 / 小犀 / 完成");
  assert.equal(result.fields.size, 2);
  assert.equal(transforms["Base64 解码"](transforms["Base64 编码"]("手边😀")), "手边😀");
  assert.throws(() => readBackup('{"version":1,"spaces":[],"items":[{}]}'));
});
test("mask and table geometry, unique overlap and no-scroll rejection", () => {
  const { table, masks, overlap } = helpers("shot/extract");
  const lines = [
    { text: "=10", x: 0.5, y: 0.1, w: 0.4, h: 0.1 },
    { text: "名称", x: 0.1, y: 0.1, w: 0.3, h: 0.1 },
    { text: "123456", x: 0.1, y: 0.5, w: 0.3, h: 0.1 },
  ];
  assert.equal(table(lines), "名称\t'=10\n123456");
  const marks = masks(lines, { x: 50, y: 20, width: 100, height: 100 });
  assert.equal(marks.length, 1);
  assert.equal(marks[0].points[0].x, 55);
  const data = Uint8ClampedArray.from(
    { length: 160 * 32 * 4 },
    (_, i) => (i * 79 + Math.floor(i / 128) * 37) % 251,
  );
  const a = data.slice(0, 100 * 32 * 4);
  assert.equal(overlap(a, data.slice(60 * 32 * 4), 32, 100), 40);
  assert.throws(() => overlap(a, a, 32, 100));
});
