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
    if (id.endsWith(".webp")) return { default: id };
    if (id.endsWith(".css")) return {};
    return require(id);
  });
  return library;
}

const { dockShapes, Greeter, companionPose, companionGroups, shapeKeys, savedShape } = artwork();
const expected = ["cloud", "tide", "axi", "pixel", "rabbit", "maple", "luna", "camera"];

test("settings and site expose only eight companions and 24 distinct poses", () => {
  assert.deepEqual(shapeKeys, expected);
  assert.deepEqual(companionGroups.flatMap(group => group.keys), expected);
  const cells = new Set();
  for (const [index, shape] of expected.entries()) {
    assert.equal(savedShape(shape), shape);
    const stone = index < 3;
    const file = stone ? "rhinos.webp" : "friends.webp";
    const row = stone ? index : index - 3;
    assert.equal(dockShapes[shape].row, row);
    for (const [column, pose] of ["portrait", "action", "carrying"].entries()) {
      const html = renderToStaticMarkup(Greeter({ shape, pose }));
      assert.match(html, /aria-hidden="true"/);
      assert.ok(html.includes(file));
      const position = "background-position:" + column * 50 + "% " + row * (stone ? 50 : 25) + "%";
      assert.ok(html.includes(position), shape + " " + pose);
      cells.add(file + position);
    }
  }
  assert.equal(cells.size, 24);
});

test("both WebP sheets have alpha and square cells at desktop scale", () => {
  for (const [file, rows] of [["rhinos.webp", 3], ["friends.webp", 5]]) {
    const data = readFileSync(path.join(__dirname, "../assets", file));
    assert.equal(data.toString("ascii", 8, 16), "WEBPVP8X");
    assert.ok(data[20] & 0x10);
    assert.equal((data.readUIntLE(24, 3) + 1) / 3, (data.readUIntLE(27, 3) + 1) / rows);
  }
});

test("new gestures interrupt idle poses and cancelled drops restore existing contents", () => {
  for (const shape of expected) {
    assert.equal(companionPose(shape, false, false, true), shape === "cloud" ? "action" : "portrait");
    assert.equal(companionPose(shape, true, false, true), shape === "cloud" ? "carrying" : "action");
    assert.equal(companionPose(shape, false, false), "portrait");
    assert.equal(companionPose(shape, false, true, true), "carrying");
  }
});

test("retired choices migrate without making them selectable", () => {
  const legacy = {
    cloud: ["peek", "nap"], tide: ["dash"], axi: ["wish"],
    pixel: ["tab", "ghost", "shiba"], rabbit: ["pill", "frog", "duck"],
    maple: ["fox", "ball", "mushroom", "panda"], luna: ["jelly", "astro", "whale"],
    camera: ["bot", "dino"],
  };
  for (const [current, choices] of Object.entries(legacy)) {
    for (const old of choices) {
      assert.equal(savedShape(old), current);
      assert.ok(!shapeKeys.includes(old));
    }
  }
  for (const invalid of [null, "__proto__", "constructor", "courier", ["cloud"]]) {
    assert.equal(savedShape(invalid), undefined);
  }
});
