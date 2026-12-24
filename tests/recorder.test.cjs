const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadTs(relPath, mocks = {}) {
  const file = path.join(__dirname, "../src", relPath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(
    outputText,
    {
      exports,
      require: (id) => {
        if (id in mocks) return mocks[id];
        if (id === "./gif") return loadTs("record/gif.ts");
        return require(id);
      },
      Uint8Array,
      Uint16Array,
      Uint32Array,
      Int32Array,
      ArrayBuffer,
      DataView,
      BigInt,
    },
    { filename: file },
  );
  return exports;
}

test("GIF89a encoder produces valid looping animated GIF header, extensions and trailer", () => {
  const { encodeGif } = loadTs("record/gif.ts");
  const w = 16;
  const h = 12;
  const makeFrame = (r, g, b) => {
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  };
  const bytes = encodeGif(
    [
      { rgba: makeFrame(238, 66, 83), delayMs: 80 },
      { rgba: makeFrame(18, 170, 120), delayMs: 120 },
      { rgba: makeFrame(37, 99, 235), delayMs: 100 },
    ],
    w,
    h,
  );
  // Header "GIF89a"
  assert.equal(Buffer.from(bytes.slice(0, 6)).toString("ascii"), "GIF89a");
  // Logical screen width/height little-endian
  assert.equal(bytes[6] | (bytes[7] << 8), w);
  assert.equal(bytes[8] | (bytes[9] << 8), h);
  // Trailer 0x3b
  assert.equal(bytes[bytes.length - 1], 0x3b);
  // NETSCAPE2.0 loop extension present
  assert.ok(Buffer.from(bytes).includes(Buffer.from("NETSCAPE2.0", "ascii")));
  assert.throws(() => encodeGif([], w, h));
});

test("parseCapturedFrame decodes Rust RGBA frame packet and rejects truncated buffers", () => {
  const { parseCapturedFrame, formatRecordTime, formatRecordBytes } = loadTs("record/encode.ts", {
    "mp4-muxer": {},
  });
  const w = 4;
  const h = 2;
  const buf = new ArrayBuffer(24 + w * h * 4);
  const view = new DataView(buf);
  view.setBigUint64(0, 42n, true);
  view.setBigUint64(8, 1350n, true);
  view.setUint32(16, w, true);
  view.setUint32(20, h, true);
  new Uint8Array(buf, 24).fill(200);

  const parsed = parseCapturedFrame(buf);
  assert.ok(parsed);
  assert.equal(parsed.seq, 42);
  assert.equal(parsed.timestampMs, 1350);
  assert.equal(parsed.width, w);
  assert.equal(parsed.height, h);
  assert.equal(parsed.rgba.length, w * h * 4);
  assert.equal(parsed.rgba[0], 200);

  assert.equal(parseCapturedFrame(new ArrayBuffer(12)), null);
  assert.equal(parseCapturedFrame(buf.slice(0, 30)), null);
  assert.equal(formatRecordTime(0), "00:00");
  assert.equal(formatRecordTime(65_400), "01:05");
  assert.equal(formatRecordBytes(512), "512 B");
  assert.equal(formatRecordBytes(2048), "2 KB");
  assert.equal(formatRecordBytes(1.5 * 1024 * 1024), "1.50 MB");
});
