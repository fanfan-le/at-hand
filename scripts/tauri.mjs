// Both npm and tauri-action must see the same artifact names and updater bundle.
import { run } from "@tauri-apps/cli";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const option = (long, short) => {
  const i = args.findIndex(a => a === long || a === short);
  return i >= 0 ? args[i + 1] : args.find(a => a.startsWith(long + "="))?.slice(long.length + 1);
};
const target = option("--target", "-t");
const packageMac = process.platform === "darwin" && args[0] === "build"
  && (!target || target.endsWith("-apple-darwin"))
  && !args.some(a => ["--no-bundle", "--help", "-h", "--version", "-V"].includes(a))
  && !option("--bundles", "-b");

if (!packageMac) {
  await run(args, "npm run tauri");
} else {
  const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
  const { target_directory } = JSON.parse(execFileSync("cargo", [
    "metadata", "--format-version", "1", "--no-deps", "--manifest-path",
    fileURLToPath(new URL("../src-tauri/Cargo.toml", import.meta.url))
  ]));
  const profile = option("--profile") || (args.includes("--debug") || args.includes("-d") ? "debug" : "release");
  const bundle = join(target_directory, target || "", profile, "bundle");
  const cpu = target?.split("-")[0] || process.arch;
  const arch = { x86_64: "x64", arm64: "aarch64" }[cpu] || cpu;
  const name = config.productName;
  const signing = process.env.APPLE_SIGNING_IDENTITY;
  if (process.env.MACOS_SIGNING_MODE === "community") {
    if (!/^[A-F0-9]{40}$/.test(signing || "")) throw Error("Missing community identity");
    // Community packages have no Apple notarization credentials.
    for (const key of ["APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID", "APPLE_API_KEY", "APPLE_API_ISSUER", "APPLE_API_KEY_PATH"]) {
      delete process.env[key];
    }
  }
  // GitHub Actions supplies absent optional secrets as empty strings.
  for (const key of ["APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID"]) {
    if (!process.env[key]) delete process.env[key];
  }
  const flags = ["--bundles", "app"];
  if (signing) {
    flags.push("--config", JSON.stringify({ bundle: { macOS: { signingIdentity: signing, hardenedRuntime: true } } }));
  }
  await run(["build", ...flags, ...args.slice(1)], "npm run tauri");
  execFileSync("bash", [
    fileURLToPath(new URL("./package-dmg.sh", import.meta.url)),
    join(bundle, "macos", name + ".app"),
    join(bundle, "dmg", `${name}_${config.version}_${arch}.dmg`)
  ], { stdio: "inherit" });
}
