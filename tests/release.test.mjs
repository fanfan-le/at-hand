import { test } from "node:test";
import assert from "node:assert/strict";
import { releasePlan } from "../scripts/publish-release.mjs";

const base64 = value => Buffer.from(value).toString("base64");
const tag = "v0.2.15";
const repo = "example/project";
const assets = ["x64.msi", "x64-setup.exe", "x64.app.tar.gz", "aarch64.app.tar.gz"]
  .flatMap(file => [file, file + ".sig"]).concat(["x64.dmg", "aarch64.dmg"])
  .map(file => ({ name: tag + "_" + file, state: "uploaded", size: 10 }));
const options = {
  repo, tag, sha: "test", mac: true,
  release: { draft: true, tag_name: tag, target_commitish: "test", assets,
    upload_url: "https://uploads.github.com/repos/example/project/releases/123/assets{?name,label}",
    body: "macOS 版使用社区签名。" },
  // Structural checks on dummy packets. Tauri performs signature verification on installation.
  publicKey: base64("comment\n" + base64(Buffer.alloc(42))),
  signature: () => base64(["comment", base64(Buffer.alloc(74)), "comment\tversion:0.2.15", base64(Buffer.alloc(64))].join("\n")),
};

test("publish a single complete manifest with native Windows installer aliases", () => {
  const {manifest, files} = releasePlan(options);
  assert.equal(files.size, 10);
  assert.equal(Object.keys(manifest.platforms).length, 7);
  assert.match(manifest.platforms["windows-x86_64-nsis"].url, /-setup\.exe$/);
  assert.match(manifest.platforms["darwin-x86_64"].url, /x64\.app\.tar\.gz$/);
});

test("one failed Mac job excludes both Mac targets, including any partial uploads", () => {
  const release = {...options.release, assets: assets.slice(0, -1)};
  assert.throws(() => releasePlan({...options, release}), /Missing/);
  const {manifest, files} = releasePlan({...options, release, mac:false});
  assert.equal(files.size, 4);
  assert.ok(Object.keys(manifest.platforms).every(key => key.startsWith("windows-")));
  assert.match(manifest.notes, /仅发布 Windows/);
});

test("reject stale drafts, missing Windows files and wrong updater key IDs", () => {
  assert.throws(() => releasePlan({...options, sha:"different"}));
  assert.throws(() => releasePlan({...options, release:{...options.release, draft:false}}));
  assert.throws(() => releasePlan({...options, mac:false, release:{...options.release, assets: assets.slice(1)}}), /Missing/);
  assert.throws(() => releasePlan({...options, publicKey:base64("comment\n" + base64(Buffer.alloc(42,1)))}), /updater key/);
});
