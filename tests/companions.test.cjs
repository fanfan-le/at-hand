const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");
const ts = require("typescript");

// Render the component with the real JSX runtime. No desktop process or image decoder is needed.
function artwork(file = "assets/Greeter") {
  const source = readFileSync(path.join(__dirname, "..", file + ".tsx"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const library = {};
  new Function("exports", "require", outputText)(library, (id) => {
    if (id === "./PixelPets") return artwork("assets/PixelPets");
    if (id === "./PocketStyles") return artwork("assets/PocketStyles");
    if (id.endsWith(".webp")) return { default: id };
    if (id.endsWith(".css")) return {};
    return require(id);
  });
  return library;
}

const { defaultShape, dockShapes, Greeter, PocketArt, companionPose, companionGroups, shapeKeys, savedShape } = artwork();
const sprites = ["cloud", "tide", "axi", "pixel", "rabbit", "maple", "luna", "camera"];

const expected = [
  "pocket", "bobo", "post", ...sprites,
  "cybercat", "bitbot", "slime", "crt",
  "capy", "maneki", "koi", "dragon", "owl",
];

test("every companion has its own canopy geometry, even without color", () => {
  const { createElement } = require("react");
  const { Parachute } = artwork("src/components/Parachute");
  const designs = new Set();
  for (const shape of shapeKeys) {
    const svg = renderToStaticMarkup(createElement(Parachute, { shape }));
    assert.match(svg, /class="chute"/);
    assert.match(svg, /aria-hidden="true"/);
    const paths = Array.from(svg.matchAll(/ d="([^"]+)"/g), match => match[1]);
    assert.ok(paths.length > 1, shape);
    designs.add(paths.join(" "));
  }
  assert.equal(designs.size, shapeKeys.length);
});

test("renaming the launcher keeps the existing app and MSI upgrade identities", () => {
  const config = require("../src-tauri/tauri.conf.json");
  assert.equal(config.productName, "手边");
  assert.equal(config.identifier, "io.github.fanfanle.flashfind");
  assert.equal(config.bundle.windows.wix.upgradeCode, "835aceb1-8939-5cc5-9ee6-474016df4edf");
  assert.ok(config.app.windows.every(win => win.title === config.productName));
});

test("pocket styles keep independent SVG references in picker and preview", () => {
  const { createElement } = require("react");
  for (const shape of ["bobo", "post"]) {
    assert.equal(savedShape(shape), shape);
    const html = renderToStaticMarkup(createElement("div", null,
      ...["portrait", "action", "carrying"].map(pose => createElement(Greeter, { shape, pose, key: pose }))));
    const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), match => match[1]);
    assert.ok(ids.length >= 3);
    assert.equal(new Set(ids).size, ids.length);
    for (const [, ref] of html.matchAll(/(?:url\(#|href="#)([^")]+)/g)) assert.ok(ids.includes(ref));
    assert.equal(html.match(/pocket-papers/g).length, 3);
    assert.match(html, shape === "post" ? /pocket-left/ : /pocket-knob/);
  }
});

test("the original pocket is first and uses vector artwork at all three poses", () => {
  assert.equal(defaultShape, "pocket");
  assert.equal(savedShape("pocket"), defaultShape);
  assert.equal(dockShapes.pocket.name, "小口袋");
  const poses = ["portrait", "action", "carrying"].map(pose => {
    const html = renderToStaticMarkup(Greeter({ shape: defaultShape, pose }));
    assert.match(html, /<svg/);
    assert.match(html, /viewBox="0 0 140 140"/);
    assert.match(html, /width="98" height="70"/);
    assert.match(html, /pocket-pull/);
    return html.slice(html.indexOf("<svg"));
  });
  assert.equal(new Set(poses).size, 3);
  assert.match(renderToStaticMarkup(PocketArt({ hero: true })), /width="118" height="66"/);
});

test("settings and site retain the eight illustrated companions and their 24 poses", () => {
  assert.deepEqual(shapeKeys, expected);
  assert.deepEqual(companionGroups.flatMap(group => group.keys), expected);
  const cells = new Set();
  for (const [index, shape] of sprites.entries()) {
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

test("each companion has a readable foreground on white and its selected surface", () => {
  const css = readFileSync(path.join(__dirname, "../assets/companion.css"), "utf8");
  const channels = hex => hex.match(/../g).map(pair => parseInt(pair, 16) / 255);
  const luminance = rgb => rgb.reduce((sum, c, i) => {
    const linear = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][i];
  }, 0);
  const white = [1, 1, 1];
  const contrast = (light, dark) => (luminance(light) + 0.05) / (luminance(dark) + 0.05);
  for (const key of expected) {
    const block = css.split('[data-companion="' + key + '"] {')[1]?.split("}")[0];
    assert.ok(block, key);
    const color = name => block.match(new RegExp("--" + name + ": #([a-f0-9]{6})"))?.[1];
    const accent = channels(color("accent"));
    const wash = channels(color("tint-base")).map(c => c * 0.66 + 0.34);
    const fill = color("action") ? channels(color("action")) : accent;
    assert.ok(contrast(white, fill) >= 4.5, key + " action");
    assert.ok(contrast(wash, accent) >= 4.5, key + " selection");
  }
});

test("launcher bubbles use compact tool hints instead of random or user-entered text", () => {
  const { panelQuote } = artwork("assets/PixelPets");
  for (const [panel, label] of Object.entries({
    all: "本地搜索", quick: "搜常用", files: "搜文件", clipboard: "搜剪贴板",
    pocket: "口袋筛选", vdi: "文件筛选", delivery: "投递中",
  })) {
    for (const event of ["typing", "thinking", "pet"]) {
      const line = panelQuote(panel, event);
      assert.equal(line, event === "pet" ? "拖入暂存" : label);
      assert.ok([...line].length <= 4, line);
    }
  }
});

test("each bit companion has complete pixel art, interactive poses and eight dialogue events", () => {
  const { pixelPets, pickQuote, PixelSprite, isPixelPet } = artwork("assets/PixelPets");
  const { createElement } = require("react");
  for (const [shape, pet] of Object.entries(pixelPets)) {
    assert.equal(savedShape(shape), shape);
    assert.equal(isPixelPet(shape), true);
    assert.equal(pet.grid.length, 16);
    for (const row of pet.grid) {
      assert.equal(row.length, 16);
      for (const cell of row) assert.ok(Object.hasOwn(pet.palette, cell));
    }
    for (const event of ["pet", "hang", "peek", "nap", "typing", "thinking", "drop", "bounce"]) {
      assert.ok(pet.quotes[event].includes(pickQuote(shape, event)));
    }
    const draw = props => renderToStaticMarkup(createElement(PixelSprite, { shape, pose: "portrait", ...props }));
    const poses = ["portrait", "action", "carrying"].map(pose => draw({ pose }));
    assert.equal(new Set(poses).size, 3);
    assert.match(draw({ act: "typing" }), /bit-keys/);
    assert.match(draw({ act: "thinking" }), /bit-bulb/);
    assert.match(draw({ act: "nap" }), /bit-zzz/);
    assert.notEqual(draw({ visor: true }), poses[0]);
    assert.equal(draw({ act: "nap", visor: true }), draw({ act: "nap" }));
  }
  assert.equal(isPixelPet("bot"), false);
  assert.equal(isPixelPet("__proto__"), false);
});

test("every selectable partner has a distinct pocket backdrop and still reacts to incoming files", () => {
  const css = readFileSync(path.join(__dirname, "../assets/partner-scene.css"), "utf8");
  const scenes = new Map();
  require("postcss").parse(css).walkRules(rule => {
    const match = rule.selector.match(/^\[data-companion="([^"]+)"\] \.scene-art$/);
    if (match) rule.walkDecls("background", decl => scenes.set(match[1], decl.value));
  });
  assert.deepEqual([...scenes.keys()].sort(), [...shapeKeys].sort());
  assert.equal(new Set(scenes.values()).size, shapeKeys.length);
  for (const shape of shapeKeys) {
    const idle = companionPose(shape, false, false);
    const incoming = companionPose(shape, true, false);
    assert.notEqual(incoming, idle, shape);
  }
});
