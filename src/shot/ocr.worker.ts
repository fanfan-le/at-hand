import * as ort from "onnxruntime-web/wasm";
import type { Line } from "./extract";
import {
  assembleLines,
  decodeCtc,
  extractDetBoxes,
  parseDict,
  prepareDetInput,
  prepareRecInput,
  type DecodedBox,
} from "./ppocr";

type WorkerRequest =
  | { type: "init"; det: ArrayBuffer; rec: ArrayBuffer; dict: ArrayBuffer }
  | { type: "run"; id: number; rgba: ArrayBuffer; width: number; height: number }
  | { type: "release" };

type WorkerResponse =
  | { type: "ready" }
  | { type: "init-error"; error: string }
  | { type: "result"; id: number; lines: Line[] }
  | { type: "error"; id: number; error: string };

let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
let dict: string[] = [];

function reply(msg: WorkerResponse) {
  self.postMessage(msg);
}

async function initSessions(
  det: ArrayBuffer,
  rec: ArrayBuffer,
  dictBuf: ArrayBuffer,
) {
  // Release any previous sessions before creating fresh ones.
  await releaseSessions();
  // Tauri WebViews do not enable COOP/COEP SharedArrayBuffer, so keep WASM single-threaded SIMD.
  // Leaving wasmPaths unset lets onnxruntime-web's bundled Emscripten glue load Vite's hashed single WASM asset.
  ort.env.wasm.numThreads = 1;
  dict = parseDict(new TextDecoder("utf-8").decode(dictBuf));
  const opts: ort.InferenceSession.SessionOptions = {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  };
  detSession = await ort.InferenceSession.create(new Uint8Array(det), opts);
  recSession = await ort.InferenceSession.create(new Uint8Array(rec), opts);
}

async function releaseSessions() {
  const d = detSession;
  const r = recSession;
  detSession = null;
  recSession = null;
  dict = [];
  if (d) await d.release().catch(() => {});
  if (r) await r.release().catch(() => {});
}

async function runInference(rgba: ArrayBuffer, width: number, height: number): Promise<Line[]> {
  if (!detSession || !recSession || dict.length === 0) {
    throw new Error("离线识字模型尚未就绪");
  }
  const img = { width, height, data: new Uint8ClampedArray(rgba) };
  const prepared = prepareDetInput(img, 960);
  const detTensor = new ort.Tensor("float32", prepared.tensorData, [1, 3, prepared.padH, prepared.padW]);
  const detOut = await detSession.run({ [detSession.inputNames[0]]: detTensor });
  const detProb = detOut[detSession.outputNames[0]].data as Float32Array;
  const boxes = extractDetBoxes(
    detProb,
    prepared.padW,
    prepared.padH,
    prepared.padded.width,
    prepared.padded.height,
    prepared.validW,
    prepared.validH,
  );
  if (boxes.length === 0) return [];

  const decoded: DecodedBox[] = [];
  const recInputName = recSession.inputNames[0];
  const recOutputName = recSession.outputNames[0];
  for (const box of boxes) {
    const rec = prepareRecInput(prepared.padded, box, 48);
    const recTensor = new ort.Tensor("float32", rec.tensorData, [1, 3, rec.recH, rec.recW]);
    const recOut = await recSession.run({ [recInputName]: recTensor });
    const outTensor = recOut[recOutputName];
    const steps = outTensor.dims[1];
    const classes = outTensor.dims[2];
    const { text, conf } = decodeCtc(outTensor.data as Float32Array, steps, classes, dict);
    if (text) decoded.push({ text, conf, box });
  }
  return assembleLines(decoded, width, height, prepared.pad);
}

let queue: Promise<void> = Promise.resolve();

async function handleMessage(msg: WorkerRequest) {
  if (msg.type === "init") {
    try {
      await initSessions(msg.det, msg.rec, msg.dict);
      reply({ type: "ready" });
    } catch (error) {
      reply({ type: "init-error", error: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  if (msg.type === "release") {
    await releaseSessions();
    return;
  }
  if (msg.type === "run") {
    try {
      const lines = await runInference(msg.rgba, msg.width, msg.height);
      reply({ type: "result", id: msg.id, lines });
    } catch (error) {
      reply({
        type: "error",
        id: msg.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

// Serialize inference requests because ONNX Runtime WASM sessions are not re-entrant.
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  queue = queue.then(() => handleMessage(msg));
};
