// Prepare offline PP-OCRv4 ONNX models under src-tauri/resources/ocr/ for Tauri bundling
// without committing binary blobs to git.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, "src-tauri", "resources", "ocr");
mkdirSync(outDir, { recursive: true });

const MODELS = [
  {
    name: "ch_PP-OCRv4_det_infer.onnx",
    sha256: "d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9",
    urls: [
      "https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx",
      "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.5.0/onnx/PP-OCRv4/det/ch_PP-OCRv4_det_infer.onnx",
    ],
  },
  {
    name: "ch_PP-OCRv4_rec_infer.onnx",
    sha256: "48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b",
    urls: [
      "https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx",
      "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.5.0/onnx/PP-OCRv4/rec/ch_PP-OCRv4_rec_infer.onnx",
    ],
  },
];

function sha256Of(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

async function downloadVerified(model) {
  const dest = join(outDir, model.name);
  if (existsSync(dest) && sha256Of(dest) === model.sha256) {
    console.log(`[ocr] verified cached ${model.name}`);
    return;
  }
  // Prefer HuggingFace on GitHub Actions runners and ModelScope first on domestic dev hosts.
  const mirrors = process.env.CI ? model.urls : [...model.urls].reverse();
  let lastError = "";
  for (const url of mirrors) {
    const tmp = `${dest}.tmp.${process.pid}`;
    try {
      console.log(`[ocr] downloading ${model.name} from ${new URL(url).hostname}...`);
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const hash = createHash("sha256").update(buf).digest("hex");
      if (hash !== model.sha256) {
        throw new Error(`SHA-256 mismatch: expected ${model.sha256}, got ${hash}`);
      }
      writeFileSync(tmp, buf);
      renameSync(tmp, dest);
      console.log(`[ocr] ready ${model.name} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      return;
    } catch (error) {
      lastError = `${url}: ${error instanceof Error ? error.message : String(error)}`;
      if (existsSync(tmp)) unlinkSync(tmp);
    }
  }
  throw new Error(`Failed to fetch ${model.name}: ${lastError}`);
}

function verifyDict() {
  const dictPath = join(outDir, "ppocr_keys_v1.txt");
  if (!existsSync(dictPath)) {
    throw new Error(`Missing dictionary file: ${dictPath}`);
  }
  const lines = readFileSync(dictPath, "utf8").split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 6600) {
    throw new Error(`Unexpected dictionary line count: ${lines.length}`);
  }
  console.log(`[ocr] verified ppocr_keys_v1.txt (${lines.length} entries)`);
}

async function main() {
  verifyDict();
  for (const model of MODELS) {
    await downloadVerified(model);
  }
}

main().catch((error) => {
  console.error("[ocr] setup failed:", error);
  process.exit(1);
});
