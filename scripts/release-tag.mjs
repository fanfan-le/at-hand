// Pin the build source before a later push changes main. Never force or move a tag.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

// Accept lightweight and annotated tags, checking the peeled commit for the latter.
export function checkReleaseTag(tag, sha, create = false) {
  assert.match(tag, /^v\d+\.\d+\.\d+$/);
  assert.match(sha, /^[a-f0-9]{40}$/);
  const ref = "refs/tags/" + tag;
  const output = git("ls-remote", "origin", ref, ref + "^{}");
  if (!output && create) {
    assert.equal(git("rev-parse", "HEAD"), sha, "Checkout does not match the release commit");
    git("push", "origin", sha + ":" + ref);
    return checkReleaseTag(tag, sha);
  }
  assert.ok(output, "Missing release tag " + tag);
  const refs = new Map(output.split("\n").map(line => line.trim().split("\t").reverse()));
  assert.equal(refs.get(ref + "^{}") ?? refs.get(ref), sha, tag + " points to a different commit");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkReleaseTag(process.env.TAG, process.env.GITHUB_SHA, true);
}
