// Keep a single writer for latest.json. Never advertise a partially built Mac pair.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { checkReleaseTag } from "./release-tag.mjs";

export function releasePlan({ release, tag, sha, repo, mac, signature, publicKey }) {
  assert.match(tag, /^v\d+\.\d+\.\d+$/);
  assert.equal(release.tag_name, tag);
  assert.equal(release.target_commitish, sha);
  assert.equal(release.draft, true);
  assert.ok(release.upload_url.startsWith("https://uploads.github.com/repos/" + repo + "/releases/"));
  const version = tag.slice(1);
  const platforms = {};
  const files = new Set();
  const need = (suffix) => {
    const name = tag + "_" + suffix;
    const asset = release.assets.find(a => a.name === name);
    assert.ok(asset && asset.state === "uploaded" && asset.size > 0, "Missing " + name);
    files.add(name);
    return asset;
  };
  const key = Buffer.from(Buffer.from(publicKey, "base64").toString().split("\n")[1], "base64");
  assert.equal(key.length, 42);
  function updater(suffix, ...targets) {
    const asset = need(suffix);
    const sig = signature(need(suffix + ".sig")).trim();
    const lines = Buffer.from(sig, "base64").toString().split("\n");
    const packet = Buffer.from(lines[1] || "", "base64");
    assert.equal(packet.length, 74);
    assert.ok(packet.subarray(2, 10).equals(key.subarray(2, 10)), "Unexpected updater key");
    assert.ok(lines[2]?.split("\t").includes("version:" + version), "Wrong updater version");
    assert.equal(Buffer.from(lines[3] || "", "base64").length, 64);
    const url = "https://github.com/" + repo + "/releases/download/" + tag + "/" + asset.name;
    for (const target of targets) platforms[target] = { signature: sig, url };
  }
  updater("x64.msi", "windows-x86_64", "windows-x86_64-msi");
  updater("x64-setup.exe", "windows-x86_64-nsis");
  if (mac) {
    for (const [arch, target] of [["aarch64", "darwin-aarch64"], ["x64", "darwin-x86_64"]]) {
      need(arch + ".dmg");
      updater(arch + ".app.tar.gz", target, target + "-app");
    }
  }
  const notes = mac ? release.body : release.body.replace(/^macOS 版使用.*$/m,
    "本次仅发布 Windows 版。macOS 请继续使用官网标注的上一可用版本。");
  return { files, manifest: { version, notes, pub_date: new Date().toISOString(), platforms } };
}

async function publish() {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, TAG: tag, RELEASE_ID: id, MACOS_READY } = process.env;
  assert.match(id, /^\d+$/);
  assert.match(MACOS_READY, /^(true|false)$/);
  const api = (...args) => execFileSync("gh", ["api", ...args], {encoding: "utf8"});
  const base = "repos/" + repo + "/releases/";
  const release = JSON.parse(api(base + id));
  const publicKey = JSON.parse(readFileSync("src-tauri/tauri.conf.json")).plugins.updater.pubkey;
  const { files, manifest } = releasePlan({release, tag, sha, repo, mac: MACOS_READY === "true",
    publicKey, signature: a => api("-H", "Accept: application/octet-stream", base + "assets/" + a.id)});
  // Remove partial Mac uploads only from this verified draft, before making it public.
  for (const asset of release.assets) {
    const endpoint = base + "assets/" + asset.id;
    if (files.has(asset.name)) {
      api("-X", "PATCH", endpoint, "-f", "name=" + asset.name, "-f", "label=手边_" + asset.name.slice(1));
    } else if (asset.name === "latest.json" || (asset.name.startsWith(tag + "_") && /\.(dmg|app\.tar\.gz(\.sig)?)$/.test(asset.name))) {
      api("-X", "DELETE", endpoint);
    } else throw Error("Unexpected draft asset: " + asset.name);
  }
  const response = await fetch("https://uploads.github.com/repos/" + repo + "/releases/" + id + "/assets?name=latest.json", {
    method: "POST", redirect: "error",
    headers: { Authorization: "Bearer " + process.env.GH_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(manifest, null, 2),
  });
  assert.equal(response.status, 201, "Failed to upload latest.json");
  const uploaded = await response.json();
  assert.deepEqual(JSON.parse(api("-H", "Accept: application/octet-stream", base + "assets/" + uploaded.id)), manifest);
  // Publication must never need to create a tag for a commit that has fallen behind main.
  checkReleaseTag(tag, sha);
  const published = JSON.parse(api("-X", "PATCH", base + id,
    "-f", "body=" + manifest.notes, "-F", "draft=false", "-f", "make_latest=true"));
  assert.equal(published.draft, false);
  assert.equal(JSON.parse(api("repos/" + repo + "/commits/" + tag)).sha, sha);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await publish();
