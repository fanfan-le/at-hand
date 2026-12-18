import { api } from "../api";
import { fromImage, recognize } from "./source";

// Each pin owns one flattened image. Keep recognized text only for the lifetime of this pin.
export function pinText(blob: Blob) {
  let cached = "";
  let revision = 0;
  return {
    cancel() {
      revision++;
    },
    // A newer copy action or closing the pin invalidates a slow OCR response.
    async copy() {
      const id = ++revision;
      const text = cached || (await recognize(await fromImage(blob))).trim();
      if (id !== revision) return false;
      if (!text) throw new Error("未识别到文字");
      cached = text;
      await api.copyText(text);
      return id === revision;
    },
  };
}
