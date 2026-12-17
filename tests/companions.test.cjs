const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

// Render the component with the real JSX runtime. No desktop process or image decoder is needed.
function artwork() {
  const source = readFileSync(path.join(__dirname, "../assets/Greeter.tsx"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const library = {};
  new Function("exports", "require", outputText)(library, (id) => {
    if (id.endsWith(".png")) return { default: "atlas.png" };
    if (id.endsWith(".css")) return {};
    return require(id);
  });
  return library;
}

const { dockShapes, Greeter } = artwork();

test("every previously saved desktop choice gets distinct artwork, plus the temporary courier", () => {
  const keys = [
    "peek", "nap", "dash", "wish", "ball", "pill", "tab", "panda", "fox", "dino", "bot",
    "duck", "astro", "whale", "jelly", "ghost", "frog", "mushroom", "shiba",
  ];
  assert.deepEqual(Object.keys(dockShapes).sort(), [...keys].sort());
  const positions = new Set();
  for (const shape of [...keys, "courier"]) {
    const html = renderToStaticMarkup(Greeter({ shape }));
    assert.match(html, /aria-hidden="true"/);
    const point = html.match(/background-position:([\d.]+)% ([\d.]+)%/);
    assert.ok(point, shape);
    assert.ok(+point[1] <= 100 && +point[2] <= 100);
    assert.ok(!positions.has(point[0]), shape);
    positions.add(point[0]);
  }
});

test("companion artwork has an alpha channel and square cells at desktop scale", () => {
  const png = readFileSync(path.join(__dirname, "../assets/companion-atlas.png"));
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  assert.equal(png.readUInt8(25), 6);
  assert.ok(Math.abs(png.readUInt32BE(16) / 4 - png.readUInt32BE(20) / 5) < 1);
});
