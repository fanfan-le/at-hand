// tauri-action invokes its build command before discovering artifacts on each attempt.
// Only allow the retry to reuse the first attempt's bundles from this job.
import { statSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const assets = JSON.parse(process.env.BUNDLE_PATHS || "[]");
const required = process.platform === "win32"
  ? ["-setup.exe", "-setup.exe.sig", ".msi", ".msi.sig"]
  : [".dmg", ".app.tar.gz", ".app.tar.gz.sig"];

if (process.argv[2] !== "build" || !Array.isArray(assets)) throw Error("Expected bundled artifacts");
for (const suffix of required) {
  const path = assets.find((file) => file.endsWith(suffix));
  const stat = path && statSync(path);
  if (!stat?.isFile() || !stat.size) throw Error("Incomplete release bundle: " + suffix);
}

// Give the connection a chance to recover without rerunning the compiler or signing tools.
console.log("Verified existing installers and signatures. Retrying release upload in 10 seconds.");
await delay(10_000);
