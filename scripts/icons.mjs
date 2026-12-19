// Rebuild the app bundles and the monochrome macOS status item from their vector masters.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Each invocation gets its own Tauri logger and image decoder.
const cli = createRequire(import.meta.url).resolve("@tauri-apps/cli/tauri.js");
function render(...args) {
  execFileSync(process.execPath, [cli, "icon", ...args], { stdio: "inherit" });
}

const tmp = mkdtempSync(join(tmpdir(), "at-hand-icons-"));
try {
  render("assets/icon.svg", "-o", "src-tauri/icons");
  for (const [source, size, dest] of [
    ["assets/icon.svg", 1024, "assets/icon.png"],
    ["assets/tray.svg", 44, "src-tauri/icons/tray.png"],
  ]) {
    render(source, "-p", String(size), "-o", tmp);
    copyFileSync(join(tmp, size + "x" + size + ".png"), dest);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
