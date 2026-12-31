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

test("Windows pointerup keeps the release point as the mouse moves away on a scaled display", () => {
  const { workAreaRelease } = helpers("flight");
  const mouse = { screenX: -600, screenY: 52 };
  const snapshot = workAreaRelease(mouse, { availLeft: -1440, availTop: 40, devicePixelRatio: 2 });
  mouse.screenY = 520;
  assert.deepEqual([...snapshot], [840, 12]);
  assert.equal(workAreaRelease(mouse, {}), null);
});

test("pocket location requests preserve paths and leave ordinary file search in reveal mode", async () => {
  const calls = [];
  const api = loadApi(async (command, args) => calls.push([command, args.path, args.enterDirectory]));
  const path = "C:/临时/项目 A & B";
  await api.revealInFolder(path, true);
  await api.revealInFolder(path);
  assert.deepEqual(calls, [["reveal_in_folder", path, true], ["reveal_in_folder", path, false]]);
  await loadApi().revealInFolder(path, true);
});

test("VDI inbox delete forwards authorized root and path in desktop mode and updates preview list", async () => {
  const calls = [];
  const desktopApi = loadApi(async (command, args) => calls.push([command, args.root, args.path]));
  await desktopApi.deleteVdiEntry("C:\\Users\\lx\\work-tool", "C:\\Users\\lx\\work-tool\\auto_input(11)");
  assert.deepEqual(calls, [["delete_vdi_entry", "C:\\Users\\lx\\work-tool", "C:\\Users\\lx\\work-tool\\auto_input(11)"]]);

  const previewApi = loadApi();
  const before = await previewApi.listVdiFolder("/示例/VDI-Inbox", "/示例/VDI-Inbox", true);
  assert.ok(before.length >= 2);
  await previewApi.deleteVdiEntry("/示例/VDI-Inbox", before[0].path);
  const after = await previewApi.listVdiFolder("/示例/VDI-Inbox", "/示例/VDI-Inbox", true);
  assert.equal(after.length, before.length - 1);
  assert.ok(!after.some((item) => item.path === before[0].path));
});

test("pocket paste requests only the file list and leaves pending VDI drops untouched", async () => {
  const commands = [];
  const batch = { paths: ["C:\\临时\\聊天附件.yaml", "C:\\目录"], folders: ["C:\\目录"], skipped: 1, pocket: true };
  const api = loadApi(async (command) => {
    commands.push(command);
    return batch;
  });
  assert.deepEqual(commands, []);
  assert.equal(await api.pastePocketFiles(), batch);
  assert.deepEqual(commands, ["paste_pocket_files"]);
});

test("VDI clear removes only pending and failed paths, retaining successes and concurrent drops", () => {
  const { pendingPaths, withoutPaths } = helpers("vdiQueue");
  const files = ["C:/a/spec.pdf", "C:/b/spec.pdf", "C:/notes.txt"];
  const results = new Map([[files[0], { dest: "D:/inbox/spec.pdf" }], [files[1], { error: "busy" }]]);
  const pending = pendingPaths(files, results);
  assert.deepEqual(Array.from(pending), files.slice(1));
  assert.deepEqual(Array.from(withoutPaths([...files, "new.docx"], pending)), [files[0], "new.docx"]);
  assert.deepEqual(Array.from(withoutPaths(files, [files[1]])), [files[0], files[2]]);
  assert.equal(pendingPaths([files[0]], results).length, 0);
  assert.equal(withoutPaths(files, pendingPaths(files, new Map())).length, 0);
  assert.equal(files.length, 3);
});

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
function helpers(module, globals = {}) {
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
    ...globals,
  });
  return exports;
}
// Advance one scheduled callback at a time without sleeping or accessing OS input.
function fakeClock() {
  let id = 0;
  const timers = new Map();
  return {
    timers,
    setTimeout(fn, delay) {
      timers.set(++id, { fn, delay });
      return id;
    },
    clearTimeout(key) {
      timers.delete(key);
    },
    async fire() {
      const [key, { fn }] = timers.entries().next().value;
      timers.delete(key);
      await fn();
    },
  };
}

test("pet hover requires a stationary pointer and ignores re-entry from snapping after a drag", async () => {
  const clock = fakeClock();
  const { islandHover } = helpers("islandHover", { window: clock });
  const hover = islandHover();
  let opens = 0;
  const enter = (x, mode = "preview") => hover.enter(x, 50, mode, () => opens++);
  enter(40);
  const first = [...clock.timers.keys()][0];
  hover.move(42, 51);
  assert.ok(clock.timers.has(first));
  hover.move(47, 50);
  assert.equal(clock.timers.has(first), false);
  assert.equal(clock.timers.size, 1);
  hover.cancel();
  hover.move(100, 50);
  assert.equal(clock.timers.size, 0);
  hover.release(100, 50);
  enter(100);
  hover.move(103, 51);
  assert.equal(clock.timers.size, 0);
  hover.leave();
  enter(100);
  assert.equal(clock.timers.size, 0);
  hover.leave();
  enter(119, "direct");
  await clock.fire();
  assert.equal(opens, 1);
  hover.leave();
  enter(119, "click");
  assert.equal(clock.timers.size, 0);
});

test("outside clicks preserve blank and clipboard drafts but still dismiss existing entries", () => {
  const { isQuickDraft } = helpers("launcher", { navigator: { platform: "Win32" } });
  assert.equal(isQuickDraft(null), true);
  assert.equal(isQuickDraft({ id: "", value: "clipboard text" }), true);
  assert.equal(isQuickDraft({ id: "saved" }), false);
  assert.equal(isQuickDraft(undefined), false);
});

test("desktop drag survives blur, cancellation folds the panel, focus cancels stale checks", async () => {
  const clock = fakeClock();
  const { outsideClick } = helpers("vdiBlur", { window: clock });
  let state = "held",
    closed = 0;
  const listener = outsideClick({ inspect: async () => state, collapse: () => closed++ });
  listener.start();
  await clock.fire();
  await clock.fire();
  assert.equal(closed, 0);
  state = "outside";
  await clock.fire();
  assert.equal(closed, 0);
  listener.cancel(); // drop reached the main window
  assert.equal(clock.timers.size, 0);
  listener.start();
  await clock.fire();
  assert.equal(closed, 1);
  state = "held";
  listener.start();
  await clock.fire();
  state = "outside";
  await clock.fire();
  await clock.fire();
  assert.equal(closed, 2);
  listener.start();
  const result = clock.fire();
  listener.cancel();
  await result;
  assert.equal(closed, 2);
});

// Retain hook state between renders while simulating updater responses without real downloads.
function updateFixture(check, now = () => 1) {
  const clock = fakeClock();
  const events = new Map();
  const cleanup = [];
  const slots = [];
  let index = 0;
  const notify = () => {};
  const unchanged = (slot, deps) => slot && deps.every((value, i) => Object.is(slot.deps[i], value));
  const hooks = {
    useCallback: (fn, deps) => {
      const i = index++;
      if (!unchanged(slots[i], deps)) slots[i] = { fn, deps };
      return slots[i].fn;
    },
    useRef: (current) => (slots[index++] ??= { current }),
    useState: (initial) => {
      const slot = (slots[index++] ??= { value: initial });
      return [slot.value, (value) => {
        slot.value = typeof value === "function" ? value(slot.value) : value;
      }];
    },
    useEffect: (fn, deps) => {
      const i = index++;
      if (unchanged(slots[i], deps)) return;
      slots[i]?.off?.();
      if (!slots[i]) cleanup.push(() => slots[i].off?.());
      slots[i] = { deps, off: fn() };
    },
  };
  const deps = {
    react: hooks,
    "./api": { isTauriEnv: () => true },
    "./companionUpdate": helpers("companionUpdate"),
    "@tauri-apps/api/event": {
      emitTo: async () => {},
      listen: async (name, fn) => {
        events.set(name, fn);
        return () => events.delete(name);
      },
    },
    "@tauri-apps/plugin-updater": { check },
    "@tauri-apps/plugin-process": { relaunch: async () => {} },
  };
  const { useUpdates } = helpers("useUpdates", {
    window: {
      ...clock,
      addEventListener: (name, fn) => events.set(name, fn),
      removeEventListener: (name) => events.delete(name),
    },
    Date: { now },
    clearTimeout: clock.clearTimeout,
    require: (name) => deps[name] || {},
  });
  function render() {
    index = 0;
    return useUpdates(notify);
  }
  return { render, clock, events, cleanup };
}

test("successful manual and automatic checks share one hourly timer and offline retry stays at 15 min", async () => {
  let now = 1,
    failed = false,
    checks = 0;
  const { render, clock, events, cleanup } = updateFixture(async () => {
    checks++;
    if (failed) throw Error("offline");
    return null;
  }, () => now);
  const { handleCheckUpdate } = render();
  const delay = () => {
    assert.equal(clock.timers.size, 1);
    return Array.from(clock.timers.values())[0].delay;
  };
  assert.equal(delay(), 3500);
  events.get("companion-update")({ payload: null });
  assert.equal(checks, 0);
  await clock.fire();
  assert.equal(delay(), 3600000);
  now += 3599999;
  events.get("focus")();
  assert.equal(checks, 1);
  now++;
  await clock.fire();
  assert.equal(checks, 2);
  await handleCheckUpdate(false);
  assert.equal(checks, 3);
  assert.equal(delay(), 3600000);
  failed = true;
  await handleCheckUpdate(false);
  assert.equal(delay(), 900000);
  failed = false;
  await events.get("online")();
  assert.equal(delay(), 3600000);
  cleanup.forEach((off) => off());
  assert.equal(clock.timers.size, 0);
});

test("an old client skips intermediate packages and installs only the freshly confirmed release", async () => {
  const versions = ["0.2.9", "0.2.47", "0.2.47"];
  const installed = [], closed = [];
  const { render, cleanup } = updateFixture(async ({ headers }) => {
    assert.equal(headers["Cache-Control"], "no-cache");
    const version = versions.shift();
    const id = versions.length;
    return {
      currentVersion: "0.1.0", version,
      close: async () => closed.push(id),
      downloadAndInstall: async () => installed.push([version, id]),
    };
  });
  await render().handleCheckUpdate();
  const old = render();
  assert.equal(old.updateState.version, "0.2.9");
  await old.handleInstallUpdate();
  const latest = render();
  assert.equal(latest.updateState.version, "0.2.47");
  await old.handleInstallUpdate();
  assert.deepEqual(installed, []);
  await Promise.all([latest.handleInstallUpdate(), latest.handleInstallUpdate()]);
  assert.deepEqual(installed, [["0.2.47", 0]]);
  assert.deepEqual(closed, [2, 1, 0]);
  cleanup.forEach((off) => off());
});

test("offline, stale and withdrawn offers never install a cached package", async () => {
  const replies = ["0.2.47", "offline", "0.2.9", null];
  let downloads = 0;
  const { render, cleanup } = updateFixture(async () => {
    const version = replies.shift();
    if (version === "offline") throw Error("offline");
    return version && { version, close: async () => {}, downloadAndInstall: async () => downloads++ };
  });
  await render().handleCheckUpdate();
  for (const reason of [/offline/, /较旧/]) {
    await render().handleInstallUpdate();
    const state = render().updateState;
    assert.equal(state.version, "0.2.47");
    assert.match(state.error, reason);
  }
  await render().handleInstallUpdate();
  assert.equal(render().updateState.available, false);
  assert.equal(downloads, 0);
  cleanup.forEach((off) => off());
});

test("only explicit confirmation of the current companion version can start an upgrade", () => {
  const { companionHint, canInstallHint } = helpers("companionUpdate");
  const version = "0.2.6";
  const state = { available: true, checking: false, version, body: "private release details" };
  const hint = companionHint(state, version);
  assert.equal(hint.phase, "ready");
  assert.equal("body" in hint, false);
  assert.equal(canInstallHint(hint, null, version), false);
  assert.equal(canInstallHint(hint, "0.2.5", version), false);
  assert.equal(canInstallHint(hint, version, "0.2.7"), false);
  assert.equal(canInstallHint(hint, version, version), true);
  assert.equal(canInstallHint(companionHint(state, ""), version, version), false);
  for (const [change, phase] of [
    [{ checking: true }, "checking"],
    [{ downloading: true, progress: 30 }, "downloading"],
    [{ downloading: true, progress: 100 }, "installing"],
    [{ error: "network error", progress: 30 }, "failed"],
  ]) {
    const next = companionHint({ ...state, ...change }, version);
    assert.equal(next.phase, phase);
    assert.equal(canInstallHint(next, version, version), phase === "failed");
  }
});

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

test("report text omits blanks, numbers steps and keeps notes attached while reordering", () => {
  const { emptyReport, moveFigure, reportText } = helpers("report");
  const frames = [{ note: "登录" }, { note: "报错" }];
  const draft = { ...emptyReport, title: " 导入失败 ", steps: "打开文件\r\n \n点击导入",
    actual: "无响应", figures: moveFigure(frames, 1, -1) };
  assert.equal(reportText(draft),
    "导入失败\n\n复现步骤\n1. 打开文件\n2. 点击导入\n\n实际结果\n无响应\n\n图 1 · 报错\n图 2 · 登录");
  assert.equal(reportText(emptyReport), "问题报告");
  assert.equal(frames[0].note, "登录");
  assert.equal(moveFigure(frames, 0, -1), frames);
  assert.equal(moveFigure(frames, 1, 1), frames);
  assert.equal(reportText(draft, false).includes("图 1"), false);
  draft.figures.shift();
  assert.ok(reportText(draft).endsWith("图 1 · 登录"));
});

test("lookup treats punctuation and URLs as data, never as a destination", () => {
  const { lookupUrl } = helpers("lookup");
  const value = "https://example.org/path?q=x&lang=en#A+B / 中文";
  const query = new URL(lookupUrl("search", value));
  assert.equal(query.origin, "https://www.bing.com");
  assert.equal(query.searchParams.get("q"), value);
  const translation = new URL(lookupUrl("translate", value));
  assert.equal(translation.origin, "https://translate.google.com");
  assert.equal(translation.searchParams.get("text"), value);
  assert.equal(translation.searchParams.get("tl"), "en");
  assert.equal(new URL(lookupUrl("translate", "one")).searchParams.get("tl"), "zh-CN");
  assert.throws(() => lookupUrl("search", "    "));
  assert.throws(() => lookupUrl("translate", "a".repeat(1501)));
});

test("app context classifies active apps and reorders quick items without hiding any", () => {
  const {
    classifyAppContext,
    describeContextHint,
    prioritizeQuickItems,
    recordContextUsage,
  } = helpers("context");
  const dev = classifyAppContext("Visual Studio Code", "com.microsoft.VSCode");
  assert.equal(dev.mode, "dev");
  const chat = classifyAppContext("微信", "com.tencent.xinWeChat");
  assert.equal(chat.mode, "chat");
  const browser = classifyAppContext("Google Chrome", "com.google.Chrome");
  assert.equal(browser.mode, "browser");
  const vdi = classifyAppContext("ToDesk", "com.youqu.todesk");
  assert.equal(vdi.mode, "vdi");
  assert.equal(vdi.highlightVdi, true);
  assert.equal(classifyAppContext("Finder", "com.apple.finder"), null);

  const items = [
    { id: "1", kind: "snippet" },
    { id: "2", kind: "command" },
    { id: "3", kind: "ip" },
  ];
  assert.deepEqual(
    prioritizeQuickItems(items, dev).map((x) => x.id),
    ["2", "3", "1"],
  );
  assert.deepEqual(
    prioritizeQuickItems(items, chat).map((x) => x.id),
    ["1", "2", "3"],
  );
  // Hint only mentions categories the user actually has; never fabricates invoice.
  assert.equal(describeContextHint(browser, [{ id: "u1", kind: "url" }, { id: "i1", kind: "ip" }]), "网址与地址优先");
  assert.equal(describeContextHint(browser, [{ id: "u1", kind: "url" }]), "网址优先");
  assert.equal(describeContextHint(browser, []), "按使用习惯排序");
  assert.equal(describeContextHint(vdi, []), "投递优先");

  // Learned per-mode habits override cold-start priors in both sorting and hint text.
  let habits = {};
  habits = recordContextUsage("browser", "command", habits);
  habits = recordContextUsage("browser", "command", habits);
  const mixed = [
    { id: "u1", kind: "url", useCount: 1 },
    { id: "c1", kind: "command", useCount: 1 },
    { id: "i1", kind: "ip", useCount: 1 },
  ];
  assert.deepEqual(
    prioritizeQuickItems(mixed, browser, habits).map((x) => x.id),
    ["c1", "u1", "i1"],
  );
  assert.equal(describeContextHint(browser, mixed, habits), "命令与网址优先");
});

test("website addresses keep the full link, default to HTTPS and reject credentials", () => {
  const { websiteAddress } = helpers("siteIcons", { require: () => ({ api: {} }) });
  assert.equal(websiteAddress(" docs.example.test:8443/a?q=x#page "), "https://docs.example.test:8443/a?q=x#page");
  assert.equal(websiteAddress("http://intranet/help"), "http://intranet/help");
  assert.equal(websiteAddress("127.0.0.1:8080"), "https://127.0.0.1:8080");
  for (const value of ["", "file:///local", "ftp://example.test", "https://user:pw@example.test", "some text"]) {
    assert.equal(websiteAddress(value), "");
  }
});

test("tab previews use separate page paths without query strings, fragments or credentials", async () => {
  const calls = [];
  const api = { previewWebsite: async (page, send) => {
    calls.push(page);
    send(page.endsWith("/flow/") ? "数据流动治理" : "控制台");
    return new ArrayBuffer(0);
  } };
  const { previewWebsite } = helpers("siteIcons", { require: () => ({ api }) });
  const first = previewWebsite("https://example.test/flow/?private=1#table");
  const second = previewWebsite("https://example.test/admin");
  assert.equal(await first.title, "数据流动治理");
  assert.equal(await second.title, "控制台");
  assert.equal(await previewWebsite("https://user:pw@example.test").title, "");
  assert.deepEqual(calls, ["https://example.test/flow/", "https://example.test/admin"]);
});

test("site names arrive before icons and an offline lookup settles both fields", async () => {
  let finish;
  const api = {
    async previewWebsite(origin, send) {
      if (origin !== "https://example.test") throw Error("offline");
      send("测试 & 帮助");
      return new Promise((resolve) => { finish = resolve; });
    },
  };
  const { previewWebsite } = helpers("siteIcons", { require: () => ({ api }) });
  const preview = previewWebsite("https://example.test");
  assert.equal(await preview.title, "测试 & 帮助");
  finish(new ArrayBuffer(0));
  assert.equal(await preview.icon, "");
  const offline = previewWebsite("https://offline.example.test");
  assert.equal(await offline.title, "");
  assert.equal(await offline.icon, "");
});

test("site icons use only the saved URL origin, with scheme and port boundaries", () => {
  const { siteOrigin } = helpers("siteIcons", { require: () => ({ api: {} }) });
  assert.equal(siteOrigin("https://Docs.example.test:443/a?key=private#page"), "https://docs.example.test");
  assert.equal(siteOrigin("http://127.0.0.1:8080/path"), "http://127.0.0.1:8080");
  for (const value of ["file:///test", "https://user:pw@example.test", "data:text/plain,hello", "笔记"]) {
    assert.equal(siteOrigin(value), "");
  }
});

test("legacy sites refresh per page and keep aliases, changed records and offline opt-outs", async () => {
  const updates = [], calls = [];
  const rows = [
    ["a", "https://example.test/one?private=1", "example.test"],
    ["b", "https://example.test/one#route", "手动名称"],
    ["c", "https://example.test/two", "https://example.test/two"],
    ["d", "https://example.test/one", ""],
    ["e", "file:///invalid", ""],
  ];
  let enabled = false;
  const api = {
    savedSites: async () => rows,
    previewWebsite: async (page, send) => {
      calls.push(page);
      send("标签 " + page.split("/").pop());
      return new ArrayBuffer(0);
    },
    fillSiteTitle: async id => id !== "d",
  };
  const { backfillSites } = helpers("siteIcons", {
    require: () => ({ api }), localStorage: { getItem: () => enabled ? null : "off" },
  });
  const run = () => backfillSites(([id], title) => updates.push([id, title]));
  await run();
  assert.deepEqual(calls, []);
  enabled = true;
  await run();
  assert.deepEqual(calls.sort(), ["https://example.test/one", "https://example.test/two"]);
  assert.deepEqual(updates.sort(), [["a", "标签 one"], ["c", "标签 two"]]);
});

test("website icon lookup is explicit, coalesces same-site requests and backs off offline", async () => {
  const calls = [];
  const api = { previewWebsite: async (page, _send, id) => { calls.push([id, page]); throw Error("offline"); } };
  const storage = new Map();
  const { loadSiteIcon, setAutoSiteIcons } = helpers("siteIcons", {
    require: () => ({ api }),
    localStorage: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) },
  });
  const item = { kind: "url", value: "https://docs.example.test/private?code=x", id: "saved" };
  await loadSiteIcon({ ...item, kind: "snippet" });
  await loadSiteIcon({ ...item, id: "" });
  assert.equal(calls.length, 0);
  const request = loadSiteIcon(item);
  assert.equal(loadSiteIcon({ ...item, id: "another" }), request);
  assert.equal(await request, false);
  await loadSiteIcon(item);
  assert.deepEqual(calls, [["saved", "https://docs.example.test/private"]]);
  setAutoSiteIcons(false);
  await loadSiteIcon({ ...item, value: "https://other.example.test/" });
  assert.equal(calls.length, 1);
  await loadSiteIcon(item, true);
  assert.equal(calls.length, 2);
});

test("native and internal drops use the same pet, pocket and folder-only courier boundaries", () => {
  const rect = (left, top) => ({ getBoundingClientRect: () => ({ left, top, right: left + 40, bottom: top + 40 }) });
  const queries = [];
  const { overPocket, pocketZones } = helpers("pocket", {
    document: {
      querySelectorAll: () => [rect(10, 10), rect(280, 80)],
      querySelector: (selector) => {
        queries.push(selector);
        return rect(480, 140);
      },
    },
  });
  assert.deepEqual(Array.from(pocketZones(1.5).zones[0]), [15, 15, 75, 75]);
  assert.deepEqual(Array.from(pocketZones().courier), [480, 140, 520, 180]);
  assert.ok(queries.every((s) => s.includes(".vdi-empty .greeter") && s.includes(".vdi-empty .companion-motion")));
  assert.equal(overPocket(10, 10, true), true);
  assert.equal(overPocket(50, 50, true), false);
  assert.equal(overPocket(289, 98, false), true);
  assert.equal(overPocket(500, 151, true), true);
  assert.equal(overPocket(500, 151, false), false);
});

test("dragging an image-named folder neither opens its children nor feeds the image tools", () => {
  const { previewDrop, pocketImagePaths } = helpers("pocket");
  const folder = { name: "空目录.png", isDirectory: true };
  const file = { name: "照片.png", isDirectory: false };
  const batch = previewDrop({
    files: [folder, file],
    items: [folder, file].map((entry) => ({ webkitGetAsEntry: () => entry })),
  });
  assert.deepEqual(Array.from(batch.folders), [folder.name]);
  assert.deepEqual(Array.from(pocketImagePaths(batch.paths, new Set(batch.folders))), [file.name]);
});

test("pocket filtering keeps directories copyable and excludes them from VDI and ZIP", () => {
  const { pocketSelection } = helpers("pocket");
  const paths = ["C:\\项目\\A.PDF", "C:\\项目\\目录.pdf", "C:\\其他\\B.txt"];
  const folders = new Set([paths[1]]);
  const matched = pocketSelection(paths, folders, "  .Pdf ");
  assert.deepEqual(Array.from(matched.visible), paths.slice(0, 2));
  assert.deepEqual(Array.from(matched.files), [paths[0]]);
  assert.equal(pocketSelection(paths, folders, "目录").files.length, 0);
  assert.equal(pocketSelection(paths, folders, "不存在").visible.length, 0);
  assert.deepEqual(Array.from(pocketSelection(paths, folders, "").files), [paths[0], paths[2]]);
});

test("release builds let the indexer recover from document parser panics", () => {
  const manifest = readFileSync(path.join(__dirname, "../src-tauri/Cargo.toml"), "utf8");
  const release = manifest.split("[profile.release]")[1].split("\n[")[0];
  assert.match(release, /^panic\s*=\s*"unwind"/m);
});

test("both pocket views select beyond six and never process hidden or newly added entries", () => {
  const { pocketSelection } = helpers("pocket");
  const { selectAllItems, toggleTrayItem, trayDragPaths } = helpers("../assets/pocketTray");
  const paths = Array.from({ length: 10 }, (_, i) => "group/" + i);
  const folders = new Set([paths[0]]);
  const all = selectAllItems(paths);
  assert.deepEqual([...trayDragPaths(paths, all.paths, paths[9])], paths);
  const some = toggleTrayItem(all, paths, paths[3], false);
  const panel = pocketSelection([...paths, "group/new", "other"], folders, "group", some.paths);
  assert.equal(panel.visible.length, 11);
  assert.deepEqual([...panel.basket], paths.filter(p => p !== paths[3]));
  assert.deepEqual([...panel.files], [...panel.basket].slice(1));
  assert.deepEqual([...pocketSelection(paths, folders, "/1", all.paths).basket], [paths[1]]);
  assert.equal(pocketSelection(paths, folders, "", ["removed"]).basket.length, 0);
  assert.equal(pocketSelection(paths, folders, "", []).basket.length, 10);
});

test("pocket helpers detect image formats and build stable dated filenames", () => {
  const { isImagePath, imageMime, pocketImagePaths, datedPocketName } = helpers("pocket");
  assert.equal(isImagePath("/tmp/a.PNG"), true);
  assert.equal(isImagePath("/tmp/photo.heic"), true);
  assert.equal(isImagePath("/tmp/report.pdf"), false);
  assert.equal(imageMime("/tmp/shot.webp"), "image/webp");
  assert.deepEqual(pocketImagePaths(["/a.png", "/b.txt", "/c.jpg"]), ["/a.png", "/c.jpg"]);
  assert.equal(
    datedPocketName("手边口袋", "zip", new Date(2026, 11, 17, 22, 5)),
    "手边口袋-20261217-2205.zip",
  );
});

test("companion care enforces configurable pocket limits and rolls weekly local stats", () => {
  const store = new Map();
  const care = helpers("companionCare", {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  });
  assert.equal(care.readPocketLimit(), 10);
  assert.equal(care.savePocketLimit(99), 50);
  assert.equal(care.savePocketLimit(0), 1);
  assert.equal(care.savePocketLimit(3), 3);

  const merged = care.mergePocketPaths(["/a.txt"], ["/a.txt", "/b.txt", "/c.txt", "/d.txt"], 3);
  assert.deepEqual(Array.from(merged.next), ["/a.txt", "/b.txt", "/c.txt"]);
  assert.equal(merged.added, 2);
  assert.equal(merged.overflow, 1);

  assert.equal(care.readCareMinutes(), 45);
  assert.equal(care.saveCareMinutes(0), 0);
  assert.equal(care.readCareMinutes(), 0);
  assert.equal(care.saveCareMinutes(25), 25);
  assert.equal(care.readCareMinutes(), 25);
  assert.equal(care.isCareMinutePreset(25), false);
  assert.equal(care.isCareMinutePreset(45), true);
  assert.equal(care.saveCareMinutes(120), 120);
  assert.equal(care.readCareMinutes(), 120);
  assert.equal(care.saveCareMinutes(999), 480);
  assert.equal(care.readCareMinutes(), 480);
  assert.equal(care.saveCareMinutes(-10), 0);
  assert.equal(care.readCareMinutes(), 0);
  store.set("at-hand-care-minutes", "not-a-number");
  assert.equal(care.readCareMinutes(), 45);

  assert.equal(care.readOpenMode(), "preview");
  store.set("at-hand-hover-open", "0");
  assert.equal(care.readOpenMode(), "click");
  store.set("at-hand-hover-open", "1");
  assert.equal(care.readOpenMode(), "direct");
  for (const mode of ["preview", "click", "direct"]) {
    assert.equal(care.saveOpenMode(mode), mode);
    assert.equal(care.readOpenMode(), mode);
  }

  const d1 = new Date(2026, 11, 17);
  const s1 = care.recordCompanionActivity({ actions: 2, savedChars: 120, pocketCatches: 3 }, d1);
  assert.equal(s1.actions, 2);
  assert.equal(s1.savedChars, 120);
  assert.equal(s1.pocketCatches, 3);
  const s2 = care.recordCompanionActivity({ actions: 1, savedChars: 80 }, d1);
  assert.equal(s2.actions, 3);
  assert.equal(s2.savedChars, 200);
});

test("wrapped pocket names grow the tray within the screen without moving the pet", () => {
  const { pocketTray } = helpers("../assets/pocketTray");
  const stage = { left: 0, top: 0, width: 365, height: 208 };
  for (const left of [0, 284]) for (const top of [0, 129]) {
    const pet = { left, top, width: 81, height: 79 };
    assert.equal(pocketTray(pet, stage, 1, 42).height, 88);
    assert.equal(pocketTray(pet, stage, 1, 70.5).height, 117);
    const tall = pocketTray(pet, stage, 3, 315);
    assert.equal(tall.height, 200);
    assert.equal(top + tall.top, 4);
    assert.equal(left ? tall.left + tall.width : tall.left - pet.width, 0);
  }
});

test("larger trays show up to six rows and keep search and batch actions inside the work area", () => {
  const { pocketTray } = helpers("../assets/pocketTray");
  for (const count of [4, 6, 7, 10, 11, 30, 50]) {
    for (const height of [380, 384]) for (const top of [0, 146, height - 79]) for (const left of [0, 332]) {
      const pet = { left, top, width: 81, height: 79 };
      const stage = { left: 0, top: 0, width: 413, height };
      const tray = pocketTray(pet, stage, count);
      const batch = pocketTray(pet, stage, count, 0, true);
      assert.equal(tray.height, 46 + Math.min(count, 6) * 42 + (count > 10 ? 36 : 0));
      assert.equal(batch.height, Math.min(height - 8, tray.height + 40));
      assert.equal(batch.top, tray.top);
      assert.ok(top + batch.top >= 0 && top + batch.top + batch.height <= stage.height);
      assert.equal(left ? tray.left + tray.width : tray.left - pet.width, 0);
    }
  }
});

test("tray search, selection and drag use only matching basenames in display order", () => {
  const { filterTray, selectAllItems, trayDragPaths, keepRecent, compactName } = helpers("../assets/pocketTray");
  const paths = ["C:\\PDF\\demo.zip", "/tmp/报告.PDF", "/docs/说明.pdf"];
  const hits = filterTray(paths, " PDF ");
  assert.deepEqual([...hits], paths.slice(1));
  const selected = selectAllItems(hits);
  assert.deepEqual([...trayDragPaths(hits, selected.paths, hits[1])], paths.slice(1));
  assert.equal(keepRecent(selected, filterTray(paths, ".zip")).paths.length, 0);
  assert.equal(filterTray(paths, "不存在").length, 0);
  assert.equal(filterTray(paths, "  "), paths);
  const fit = text => Array.from(text).length <= 9;
  assert.equal(compactName("file.pdf", fit), "file.pdf");
  assert.equal(compactName("1234567890.zip", fit), "123456789\n0.zip");
  assert.equal(compactName("build-amd64.zip", fit), "build-\namd64.zip");
  assert.equal(compactName("12345678🐳-server-linux.tar.gz", fit), "12345678🐳\n…x.tar.gz");
});

test("the quick list stays inside the expanded native frame at either edge and every scale", () => {
  const { pocketTray } = helpers("../assets/pocketTray");
  for (const [width,height] of [[67,65],[81,79],[111,108]]) {
    const stage = { left: 0, top: 0, width: width+284, height: 208 };
    for (const left of [0,284]) for (const top of [0,51,208-height]) for (let n=1;n<=6;n++) {
      const pos = pocketTray({ left, top, width, height },stage,n);
      assert.ok(pos && left+pos.left>=0 && top+pos.top>=0);
      assert.ok(left+pos.left+pos.width<=stage.width && top+pos.top+pos.height<=stage.height);
      assert.ok(pos.width >= 250 && pos.height >= 46+42*Math.min(n,3));
      assert.equal(left ? pos.left+pos.width : pos.left-width,0);
    }
  }
});

test("parachute uses logical pixels, returns exactly and leaves normal edge docking accessible", () => {
  const { releaseAt, descent } = helpers("flight");
  for (const [w,h] of [[67,65],[81.5,79],[111,108]]) for (const x of [0,223.5,978]) {
    const f = {width:978,height:610,pet:[w,h],start:[x,0],home:[175.5,341.25]};
    assert.equal(releaseAt(f,false,false),null);
    assert.equal(releaseAt(f,false,true).free,false);
    assert.equal(releaseAt(f,true,false).free,false);
    const { duration,sample } = descent(f);
    assert.equal(sample(0).x,x);
    assert.equal(sample(0).open,0);
    assert.equal(sample(600).open,1);
    for (let t=0;t<duration;t+=13) {
      const pose = sample(t);
      assert.ok(pose.x>=0 && pose.x<=978 && pose.y>=0 && pose.y<=610, JSON.stringify(pose));
    }
    assert.equal(sample(duration+100).x,175.5);
    assert.equal(sample(duration).y,341.25);
    assert.equal(sample(duration).open,0);
    assert.equal(releaseAt({...f,start:[280,310]},false,false).free,true);
    assert.equal(releaseAt({...f,start:[970,310]},false,false).dock_x,1);
  }
});

test("narrow screens keep a scrollable tray above or below a centered large pet", () => {
  const { pocketTray } = helpers("../assets/pocketTray");
  for (const height of [320, 400, 480]) {
    const stage = {left: -160, top: 20, width: 320, height};
    for (const y of [0, (height - 108) / 2, height - 108]) {
      const pet = {left: -55.5, top: stage.top + y, width: 111, height: 108};
      const tray = pocketTray(pet, stage, 3);
      assert.ok(tray && tray.height >= 80 && tray.width >= 200);
      assert.ok(y + tray.top >= 0 && y + tray.top + tray.height <= height);
      assert.ok(tray.top >= pet.height || tray.top + tray.height <= 0);
    }
  }
});

test("magic return switches locations while invisible and never crosses intervening windows", () => {
  const { descent } = helpers("flight");
  const f = {width:1000,height:500,pet:[81,79],start:[425,2],home:[937.25,210.5]};
  const { back, jump, duration, sample } = descent(f);
  for (const t of [jump-1,jump,jump+1]) {
    assert.equal(sample(t).opacity,0);
    assert.ok(sample(t).smoke < .01);
  }
  for (const time of [back+130,jump+150]) assert.ok(sample(time).smoke>.9);
  for (let t=back;t<duration;t+=7) {
    const frame = sample(t);
    assert.deepEqual([frame.x,frame.y],t<jump ? [425,500] : f.home);
    assert.ok(frame.opacity>=0 && frame.opacity<=1 && frame.smoke>=0 && frame.smoke<=1);
  }
  const end = sample(duration+1);
  assert.deepEqual([end.x,end.y,end.opacity,end.smoke,end.scale],[...f.home,1,0,1]);
});

test("a pixel pet toss rebounds inside the work area and returns to the committed drop point", () => {
  const { toss } = helpers("flight");
  for (const start of [[0,0], [900,510], [1.5, 260.5], [550,300]]) {
    for (const velocity of [[-2200,300], [2500,-450], [-600,-1250], [300,2800]]) {
      const { sample, duration } = toss({ width: 900, height: 510, start }, velocity);
      let moved = false;
      for (let ms = 0; ms < duration; ms += 7) {
        const { x,y,open } = sample(ms);
        assert.ok(x >= 0 && x <= 900 && y >= 0 && y <= 510);
        assert.equal(open, 0);
        if (x !== start[0] || y !== start[1]) moved = true;
      }
      assert.ok(moved);
      const end = sample(duration + 100);
      assert.deepEqual([end.x,end.y],start);
    }
  }
});

test("pocket cards preview up to three visible items without guessing file types for directories", () => {
  const { pocketFormats } = helpers("pocket");
  const folder = "D:\\资料\\归档.2026";
  const files = ["C:\\文档\\预算.Xlsx", folder, "/tmp/.env", "/tmp/第四份.pdf"];
  assert.deepEqual([...pocketFormats(files, new Set([folder]))], ["XLSX", "目录", "文件"]);
  assert.deepEqual([...pocketFormats(files.slice(3), new Set())], ["PDF"]);
  assert.deepEqual([...pocketFormats([], new Set())], []);
});

test("floating pocket multi-drag follows the chosen paths through scrolling and reorder", () => {
  const { emptySelection, toggleTrayItem, keepRecent, trayDragPaths } = helpers("../assets/pocketTray");
  const items = ["d1/a", "b", "c", "d", "e", "d2/a"];
  const first = toggleTrayItem(emptySelection, items, items[5], false);
  const pair = toggleTrayItem(first, items, items[0], false);
  assert.deepEqual([...trayDragPaths(items, pair.paths, items[5])], ["d1/a", "d2/a"]);
  assert.deepEqual([...trayDragPaths(items, pair.paths, "c")], ["c"]);
  assert.deepEqual([...trayDragPaths(items, pair.paths, "missing")], []);
  const next = ["new", "d2/a", "b"];
  const kept = keepRecent(pair, next);
  assert.deepEqual([...kept.paths], ["d2/a"]);
  assert.deepEqual([...toggleTrayItem(kept, next, "d2/a", false).paths], []);
  assert.deepEqual([...keepRecent(kept, items).paths], ["d2/a"]);
});

test("floating pocket shift selection expands and shrinks from a stable anchor", () => {
  const { emptySelection, toggleTrayItem, trayDragPaths } = helpers("../assets/pocketTray");
  const items = ["a", "b", "c", "d", "e", "f"];
  const anchor = toggleTrayItem(emptySelection, items, "d", false);
  const up = toggleTrayItem(anchor, items, "a", true);
  assert.deepEqual([...up.paths], ["a", "b", "c", "d"]);
  assert.deepEqual([...toggleTrayItem(up, items, "e", true).paths], ["d", "e"]);
  assert.deepEqual([...trayDragPaths(items, items, "d")], items);
});

test("search highlighting, path completion and custom summon shortcuts work across platforms", () => {
  const win = helpers("launcher", { navigator: { platform: "Win32" } });
  const mac = helpers("launcher", { navigator: { platform: "MacIntel" } });

  assert.equal(win.formatSummonKey("Alt+Space"), "Alt + Space");
  assert.equal(mac.formatSummonKey("Alt+Space"), "⌥ Space");
  assert.equal(mac.formatSummonKey("Super+Shift+K"), "⌘ ⇧ K");
  assert.equal(win.summonChord({ altKey: true, code: "Space", key: " " }), "Alt+Space");
  assert.equal(win.summonChord({ ctrlKey: true, shiftKey: true, code: "KeyK", key: "K" }), "Ctrl+Shift+K");
  assert.equal(win.validateSummonKey("Alt+Space"), "");
  assert.equal(win.validateSummonKey("none"), "");
  assert.equal(win.formatSummonKey("none"), "已关闭");
  assert.equal(win.isSummonDisabled("none"), true);
  assert.equal(win.isSummonDisabled("Alt+Space"), false);
  assert.equal(win.validateSummonKey("F2"), "");
  assert.ok(win.validateSummonKey("Alt+F4").includes("Alt+F4"));
  assert.ok(win.validateSummonKey("K").length > 0);

  assert.equal(win.folderCompletionPrefix("/Users/me/Desktop"), "/Users/me/Desktop/");
  assert.equal(win.folderCompletionPrefix("/Users/me/Desktop/"), "/Users/me/Desktop/");
  assert.equal(win.folderCompletionPrefix("C:\\Work\\Docs"), "C:\\Work\\Docs\\");

  assert.equal(win.formatFileSize(512), "512 B");
  assert.equal(win.formatFileSize(2048), "2.0 KB");
  assert.equal(win.formatFileSize(2 * 1024 * 1024), "2.00 MB");

  const parts = win.highlightParts("项目预算表_2026.xlsx", "预算 xlsx");
  assert.deepEqual(
    [...parts].filter((p) => p.hit).map((p) => p.text),
    ["预算", "xlsx"],
  );
  assert.deepEqual(
    [...win.highlightParts("plain text", "")].map((p) => ({ text: p.text, hit: p.hit })),
    [{ text: "plain text", hit: false }],
  );
});

test("hover tooltip clamps inside viewport, flips near bottom edge and resolves icon labels", () => {
  const { placeTooltip, extractTooltipText } = helpers("tooltip");

  // Top-right toolbar icon flips inside right edge and opens below
  const topRight = placeTooltip(
    { left: 520, top: 10, right: 548, bottom: 38, width: 28, height: 28 },
    { width: 120, height: 28 },
    { width: 552, height: 336 },
  );
  assert.equal(topRight.placement, "bottom");
  assert.equal(topRight.left, 552 - 120 - 8);
  assert.equal(topRight.top, 45);

  // Bottom footer button flips above anchor
  const footer = placeTooltip(
    { left: 20, top: 300, right: 90, bottom: 328, width: 70, height: 28 },
    { width: 100, height: 28 },
    { width: 552, height: 336 },
  );
  assert.equal(footer.placement, "top");
  assert.equal(footer.top, 300 - 28 - 7);
  assert.equal(footer.left, 8);

  // Text resolution prefers data-tip > title > aria-label on compact icon buttons
  assert.equal(extractTooltipText({ dataTip: "自定义", title: "原生", ariaLabel: "标签", isCompactIconControl: true }), "自定义");
  assert.equal(extractTooltipText({ title: "检查更新", ariaLabel: "更新", isCompactIconControl: true }), "检查更新");
  assert.equal(extractTooltipText({ title: "", ariaLabel: "清空搜索", isCompactIconControl: true }), "清空搜索");
  assert.equal(extractTooltipText({ title: "", ariaLabel: "非图标长按钮", isCompactIconControl: false }), "");
});

test("smart clipboard sense detects timestamps, tracking URLs, compact JSON and sensitive data safely", () => {
  const { detectClipboardSense } = helpers("clipboardSense");

  // 10-digit Unix timestamp
  const ts = detectClipboardSense("1735219200");
  assert.equal(ts.kind, "timestamp");
  assert.match(ts.output, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // Non-timestamp small number is ignored
  assert.equal(detectClipboardSense("1234567890" === "0" ? "" : "12345"), null);

  // Tracking URL stripped cleanly while keeping legitimate params
  const url = detectClipboardSense("https://example.com/item?id=42&utm_source=wechat&spm=a21.1&fbclid=xyz");
  assert.equal(url.kind, "url");
  assert.equal(url.output, "https://example.com/item?id=42");
  assert.equal(detectClipboardSense("https://example.com/item?id=42"), null);

  // Compact JSON formatted; already pretty-printed JSON does not retrigger
  const json = detectClipboardSense('{"orderId":1001,"status":"paid"}');
  assert.equal(json.kind, "json");
  assert.ok(json.output.includes("\n"));
  assert.equal(detectClipboardSense(json.output), null);

  // Sensitive phone & email masked; masked result does not retrigger
  const sens = detectClipboardSense("联系张三 13812345678 或 zhangsan@company.com");
  assert.equal(sens.kind, "sensitive");
  assert.ok(sens.output.includes("138****5678"));
  assert.ok(sens.output.includes("zh***@company.com"));
  assert.equal(detectClipboardSense(sens.output), null);
});
