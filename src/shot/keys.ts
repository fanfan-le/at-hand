import { invoke } from "@tauri-apps/api/core";
import { isTauriEnv } from "../api";
import { isMac } from "../launcher";

const mod = isMac ? "Super+" : "Ctrl+";
const defaults = {
  capture: mod + "Shift+1",
  quick: mod + "Shift+2",
  ocr: "O",
  pin: "Shift+P",
  copy: mod + "C",
  save: mod + "S",
  undo: mod + "Z",
  redo: mod + "Shift+Z",
  arrow: "A",
  rect: "R",
  ellipse: "E",
  pen: "P",
  text: "T",
  highlight: "H",
  mask: "M",
};
export type Action = keyof typeof defaults;
export const keyLabels: Record<Action, string> = {
  capture: "开始截图",
  quick: "框选识字",
  ocr: "提取文字",
  pin: "钉图",
  copy: "复制",
  save: "保存 PNG",
  undo: "撤销",
  redo: "重做",
  arrow: "箭头",
  rect: "矩形",
  ellipse: "椭圆",
  pen: "画笔",
  text: "文字",
  highlight: "高亮",
  mask: "遮挡",
};
export const defaultKeys = { global: true, keys: defaults };
export type ShotKeys = typeof defaultKeys;
const storage = "at-hand-shot-keys";

// Share the same origin's preferences with newly opened native editor windows.
export function readKeys(): ShotKeys {
  try {
    const data = JSON.parse(localStorage.getItem(storage) || "null");
    // Profiles saved before the global option keep their custom keys and inherit its default.
    if (data) return {
      global: typeof data.global === "boolean" ? data.global : defaultKeys.global,
      keys: { ...defaults, ...data.keys },
    };
  } catch {
    /* Use defaults when browser storage is unavailable. */
  }
  return defaultKeys;
}

export function labelKey(key: string) {
  return key.replace("Super", isMac ? "⌘" : "Win").replace("Alt", isMac ? "⌥" : "Alt");
}

// Standalone function keys never type into the search field. Shift+F keys are safe too.
const functionKey = /^F([1-9]|1\d|2[0-4])$/;

// Use physical key codes so Shift+1 is recorded as 1 instead of an exclamation mark.
export function chord(e: KeyboardEvent) {
  // Some WebViews omit code. Only fall back to an unambiguous printable key.
  let code = functionKey.test(e.key) ? e.key : e.code;
  if (!code || code === "Unidentified") {
    if (/^[a-z]$/i.test(e.key)) code = "Key" + e.key.toUpperCase();
    if (/^[0-9]$/.test(e.key)) code = "Digit" + e.key;
  }
  if (!/^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code) && !functionKey.test(code)) return "";
  return [
    e.ctrlKey && "Ctrl",
    e.metaKey && "Super",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    code.replace(/^(Key|Digit)/, ""),
  ]
    .filter(Boolean)
    .join("+");
}

export function validateKey(settings: ShotKeys, action: Action, key: string) {
  if (!key) return "请按字母、数字或 F1–F24，可搭配修饰键。";
  if (action === "capture" || action === "quick") {
    if (!functionKey.test(key.replace(/^Shift\+/, "")) && !/^(Ctrl|Super|Alt)\+/.test(key))
      return "可直接按 F1–F24，字母和数字需搭配 Ctrl、Alt 或 Command。";
    if (
      ["1", "2", "3", "4", "5", "D", "K", "N", "C", "V", "X", "A", "Z", "S", "W", "Q", "R", "T"].some(
        (k) => mod + k === key,
      ) ||
      /^Alt\+[1-9]$/.test(key) ||
      key === "Alt+F4"
    )
      return "与常用操作冲突，请换一组按键。";
  }
  const conflict = (Object.keys(settings.keys) as Action[]).find(
    (k) => k !== action && settings.keys[k] === key,
  );
  return conflict ? "已用于「" + keyLabels[conflict] + "」，请换一组按键。" : "";
}

// Only capture and quick OCR own OS registrations. A previously unavailable key can
// stay local while its sibling changes. A newly chosen key must pass registration.
export async function bindKey(settings: ShotKeys, previous?: ShotKeys): Promise<string[]> {
  if (!isTauriEnv()) return [];
  const { capture, quick } = settings.keys;
  return invoke<string[]>("bind_capture", {
    keys: settings.global ? [capture, quick] : [],
    allowLocal: previous
      ? [previous.global && previous.keys.capture === capture, previous.global && previous.keys.quick === quick]
      : [true, true],
  });
}

// Editor-only changes must not depend on global availability. Undefined keeps the
// current per-action fallback list when no native bindings changed.
export async function saveKeys(settings: ShotKeys, restore = false) {
  const old = readKeys();
  const rebind = old.global !== settings.global || (settings.global &&
    (old.keys.capture !== settings.keys.capture || old.keys.quick !== settings.keys.quick));
  // A rollback may return to a profile that already had one local-only action.
  const local = rebind ? await bindKey(settings, restore ? undefined : old) : undefined;
  try {
    localStorage.setItem(storage, JSON.stringify(settings));
    return local;
  } catch (e) {
    if (rebind) await bindKey(old);
    throw e;
  }
}

// Global shortcuts launch in Rust. The WebView handles local bindings and registration failures
// before a form can consume the event, without starting a second editor for an OS-owned key.
export function listenForCapture(settings: ShotKeys, fallback: readonly string[], capture: (quick: boolean) => void) {
  const native = isTauriEnv();
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (document.querySelector("[data-recording-shortcut]") || (!native && document.querySelector(".shot"))) return;
    const key = chord(event);
    if (key !== settings.keys.capture && key !== settings.keys.quick) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && (!native || !settings.global || fallback.includes(key))) capture(key === settings.keys.quick);
  };
  document.addEventListener("keydown", onKey, true);
  return () => document.removeEventListener("keydown", onKey, true);
}
