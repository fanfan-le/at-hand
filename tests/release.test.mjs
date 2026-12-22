import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

// A later push can move main while the original workflow is still building installers.
test("the draft job pins its tag before main moves and cannot retarget it on retry", t => {
  const cwd = mkdtempSync(join(tmpdir(), "at-hand-tag-"));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-b", "main");
  git("init", "--bare", "remote.git");
  git("remote", "add", "origin", "./remote.git");
  const advance = () => {
    git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "--no-gpg-sign", "--allow-empty", "-m", "release");
    git("push", "origin", "main");
    return git("rev-parse", "HEAD");
  };
  const sha = advance();
  const workflow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8");
  const create = workflow.split("  windows:")[0];
  const script = fileURLToPath(new URL("../scripts/release-tag.mjs", import.meta.url));
  const pin = (commit, name = tag) => execFileSync(process.execPath, [script], {
    cwd, stdio: "pipe", env: {...process.env, TAG: name, GITHUB_SHA: commit},
  });
  assert.ok(create.includes("run: node scripts/release-tag.mjs"), "tag must be reserved by the draft job");
  pin(sha);
  const next = advance();
  const remote = () => git("ls-remote", "origin", "refs/tags/" + tag).split("\t")[0];
  assert.equal(remote(), sha, "the previous version must already have its own tag when main advances");
  pin(sha);
  assert.throws(() => pin(next), /different commit/);
  assert.equal(remote(), sha);
  assert.throws(() => pin(next, "main"));
  // Explicit tag pushes can carry an annotated tag, whose object ID differs from HEAD.
  const annotated = "v0.2.16";
  git("-c", "user.name=Test", "-c", "user.email=test@example.org", "tag", "-a", annotated, "-m", "test", next);
  git("push", "origin", "refs/tags/" + annotated);
  pin(next, annotated);
  assert.throws(() => pin(sha, annotated), /different commit/);
});
