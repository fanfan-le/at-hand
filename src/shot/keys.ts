import { listen } from "@tauri-apps/api/event";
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
  const code = functionKey.test(e.key) ? e.key : e.code;
  if (!/^(Key[A-Z]|Digit[0-9])$/.test(code) && !functionKey.test(code)) return "";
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

export async function bindKey(settings: ShotKeys) {
  if (isTauriEnv())
    await invoke("bind_capture", {
      keys: settings.global ? [settings.keys.capture, settings.keys.quick] : [],
    });
}

// Reject conflicts before persisting, and roll back the OS binding on storage failure.
export async function saveKeys(settings: ShotKeys) {
  const old = readKeys();
  await bindKey(settings);
  try {
    localStorage.setItem(storage, JSON.stringify(settings));
  } catch (e) {
    await bindKey(old);
    throw e;
  }
}

// Handle shortcuts before the launcher's window-level navigation. Only the key
// recorder owns the next press in settings, including native hotkeys.
export function listenForCapture(settings: ShotKeys, fallback: boolean, capture: (quick: boolean) => void) {
  const native = isTauriEnv();
  const start = (quick: boolean) => {
    if (!document.querySelector("[data-recording-shortcut]")) capture(quick);
  };
  const stop = native ? listen<boolean>("capture-shortcut", ({ payload }) => start(payload)) : null;
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (!native && document.querySelector(".shot")) return;
    const key = chord(event);
    if (key !== settings.keys.capture && key !== settings.keys.quick) return;
    event.preventDefault();
    // When the OS owns the combination, only its callback may start a session.
    if (!event.repeat && (!native || !settings.global || fallback)) start(key === settings.keys.quick);
  };
  document.addEventListener("keydown", onKey);
  return async () => {
    document.removeEventListener("keydown", onKey);
    if (stop) (await stop)();
  };
}
