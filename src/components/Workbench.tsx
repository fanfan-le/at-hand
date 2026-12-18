import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  X,
  NotebookPen,
  Files,
  History,
  Braces,
  ClipboardList,
  Shield,
  ArchiveRestore,
  FileText,
} from "lucide-react";
import { api, isTauriEnv } from "../api";
import {
  emptySpace,
  renderTemplate,
  readBackup,
  transforms,
  type Workspace,
  type Archive,
  type Delivery,
} from "../deskTools";
import { ProblemReport } from "./ProblemReport";
import { SelectionActions } from "./SelectionActions";
import type { Intake } from "../useDeskIntake";
import { HistoryTools } from "./HistoryTools";
import { EntryIcon } from "./VdiBrowser";
import { imageMime, pocketImagePaths, previewDrop, stitchCanvases } from "../pocket";
import { fromImage } from "../shot/source";

const tabs = {
  便笺: NotebookPen,
  文件: Files,
  投递: History,
  模板: ClipboardList,
  文本: Braces,
  报告: FileText,
  隐私: Shield,
  备份: ArchiveRestore,
};
export type DeskTab = keyof typeof tabs;
interface Props {
  /** Session-only report and explicit text selections from the native shortcuts. */
  intake: Intake;
  /** Capture a new figure without the panel in the screenshot. */
  screenshot: () => void;
  /** Active tool, also used for routing native drops. */
  start: DeskTab;
  /** Change tool without opening another desktop window. */
  change: (tab: DeskTab) => void;
  /** References to the originals. No file contents are persisted. */
  basket: string[];
  /** Directories can be copied but are never sent to a file-only tool. */
  folders: ReadonlySet<string>;
  /** Keep the same limits, deduplication and counters for picker, paste and drop. */
  stash: (paths: string[], directories?: string[]) => { added: number; overflow: number };
  /** Persist staging across panel collapses. */
  setBasket: Dispatch<SetStateAction<string[]>>;
  /** Configurable max number of staged files in the pocket (default 10). */
  pocketLimit: number;
  /** Update the pocket max capacity. */
  onChangePocketLimit: (limit: number) => void;
  /** Optional snippet selected in the main list. */
  template: string;
  /** Show hidden recent files again. */
  restore: () => void;
  /** Stage only, the user confirms the destination in VDI. */
  send: (paths: string[]) => void;
  /** Return to the previous search. */
  close: () => void;
}

function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

// All persistent content stays in the main webview. Nothing is shared with the island except queue size.
export function Workbench({
  start: tab,
  intake,
  screenshot,
  change,
  basket,
  folders,
  stash,
  setBasket,
  pocketLimit,
  onChangePocketLimit,
  template,
  restore,
  send,
  close,
}: Props) {
  const [spaces, setSpaces] = useState(() => stored<Workspace[]>("desk-spaces", [emptySpace("默认")]));
  const [index, select] = useState(0);
  const [name, rename] = useState("");
  const [fields, fill] = useState(new Map<string, string>());
  const [text, edit] = useState(intake.selection.text);
  const [past, log] = useState(() => stored<Delivery[]>("delivery-recent", []));
  const [backup, review] = useState<Archive>();
  const [count, remaining] = useState(0);
  const [busy, wait] = useState(false);
  const [pin, setPin] = useState(false);
  const [status, say] = useState("");
  // A failed selection must not erase an in-progress manual edit.
  useEffect(() => {
    if (intake.selection.text) edit(intake.selection.text);
    say("");
  }, [intake.selection]);
  const space = spaces[index];
  const source = template || space.template;
  const result = renderTemplate(source, fields);
  const native = isTauriEnv();
  const pocketImages = pocketImagePaths(basket, folders);
  const [dragging, setDragging] = useState(false);

  // Tauri owns native drop data. Use drag events here only to highlight the active tool.
  useEffect(() => {
    if (!native || tab !== "文件") return;
    const listener = getCurrentWindow().onDragDropEvent(({ payload }) => {
      setDragging(payload.type === "enter" || payload.type === "over");
      if (payload.type === "drop") say("");
    });
    // The Windows overlay handles promised attachments outside the WebView2 renderer.
    const overlay = listen<boolean>("pocket-drag", ({ payload }) => setDragging(payload));
    return () => {
      void listener.then(off => off());
      void overlay.then(off => off());
    };
  }, [native, tab]);

  // Only fetch a file list after an explicit paste. Never read arbitrary clipboard text.
  function pasteFiles() {
    return run(async () => {
      const { paths, skipped, folders } = await api.pastePocketFiles();
      if (!paths.length) return "未找到可用文件，请先下载或另存后拖入";
      const { added, overflow } = stash(paths, folders);
      if (overflow) return "口袋已满，请先移出部分文件";
      if (skipped) return "已跳过不可读取的项目";
      return added ? "已加入口袋" : "文件已在口袋中";
    });
  }

  async function loadPocketImage(path: string): Promise<HTMLCanvasElement> {
    const bytes = await invoke<ArrayBuffer>("desk_read_image", { path });
    return fromImage(new Blob([bytes], { type: imageMime(path) }));
  }

  async function canvasToBlob(canvas: HTMLCanvasElement, ext: "png" | "jpg"): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("无法编码图片"))),
        ext === "jpg" ? "image/jpeg" : "image/png",
        ext === "jpg" ? 0.92 : undefined,
      );
    });
  }

  async function stitchPocket(horizontal: boolean) {
    if (pocketImages.length < 2) return "请至少放入 2 张图片再拼图";
    const canvases: HTMLCanvasElement[] = [];
    for (const p of pocketImages.slice(0, 12)) {
      canvases.push(await loadPocketImage(p));
    }
    const merged = stitchCanvases(canvases, horizontal);
    const blob = await canvasToBlob(merged, "png");
    const saved = await invoke<string | null>("desk_save_image", await blob.arrayBuffer(), {
      headers: { "x-ext": "png" },
    });
    return saved || "已取消保存";
  }

  async function convertFirstPocketImage(ext: "png" | "jpg") {
    const target = pocketImages[0];
    if (!target) return "口袋里暂无图片文件";
    const canvas = await loadPocketImage(target);
    const blob = await canvasToBlob(canvas, ext);
    const saved = await invoke<string | null>("desk_save_image", await blob.arrayBuffer(), {
      headers: { "x-ext": ext },
    });
    return saved || "已取消保存";
  }

  // Preserve visible edits when storage is full and tell the user to make a backup.
  function save(next: Workspace[]) {
    setSpaces(next);
    try {
      localStorage.setItem("desk-spaces", JSON.stringify(next));
      say("");
    } catch {
      say("本地空间不足，未保存，请先备份");
    }
  }
  function update(value: Partial<Workspace>) {
    save(spaces.map((s, i) => (i === index ? { ...s, ...value } : s)));
  }
  async function run(task: () => Promise<unknown>) {
    if (busy) return;
    wait(true);
    say("");
    try {
      const message = await task();
      if (typeof message === "string") say(message);
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  const copy = (s: string) =>
    run(async () => {
      if (!s.trim()) return "请填写内容";
      await api.copyText(s);
      return "已复制";
    });
  const queue = (skip: boolean) =>
    invoke<number>("paste_queue", { values: skip ? null : [], skip }).then(remaining);
  useEffect(() => {
    if (!native) return;
    void invoke<number>("paste_queue", { values: null, skip: false })
      .then(remaining)
      .catch((e) => say(String(e)));
    const off = listen<number>("queue-size", (e) => remaining(e.payload));
    return () => {
      off.then((fn) => fn());
    };
  }, []);
  // Import is additive. Do not overwrite a workspace or an existing quick item's primary key.
  async function accept() {
    if (!backup) return;
    const next = [...spaces, ...backup.spaces.map((s) => ({ ...s, name: s.name + " · 恢复" }))];
    const n = await api.importQuickItems(JSON.stringify(backup.items));
    review(undefined);
    localStorage.setItem("desk-spaces", JSON.stringify(next));
    setSpaces(next);
    return "已新增 " + n + " 条常用内容、" + backup.spaces.length + " 个工作空间";
  }
  const titles = {
    便笺: "工作便笺",
    文件: "灵宠随手口袋",
    投递: "VDI 投递记录",
    模板: "填空模板",
    文本: "划词与文本处理",
    报告: "问题报告",
    隐私: "剪贴板与隐私",
    备份: "本地备份与恢复",
  };
  return (
    <div
      className="desk"
      role="dialog"
      aria-label="工具箱"
      aria-modal="true"
      onDragOver={(e) => {
        if (native || tab !== "文件" || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (native || tab !== "文件") return;
        e.preventDefault();
        setDragging(false);
        const { paths, folders } = previewDrop(e.dataTransfer);
        stash(paths, folders);
      }}
      onKeyDown={(e) => {
        if (native && tab === "文件" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v"
            && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
          if (!e.repeat) void pasteFiles();
        }
        if (e.key === "Escape" && busy) e.preventDefault();
      }}
    >
      <aside>
        {(Object.keys(tabs) as DeskTab[]).map((k) => {
          const Icon = tabs[k];
          return (
            <button
              key={k}
              aria-pressed={tab === k}
              disabled={busy}
              onClick={() => {
                say("");
                change(k);
              }}
            >
              <Icon size={15} />
              {k === "文件" ? "口袋" : k}
            </button>
          );
        })}
      </aside>
      <div className="desk-body">
        <header data-tauri-drag-region>
          <strong>{titles[tab]}</strong>
          {count > 0 && (
            <>
              <span>F8 · {count}</span>
              <button onClick={() => run(() => queue(true))}>跳过</button>
              <button onClick={() => run(() => queue(false))}>结束</button>
            </>
          )}
          <button autoFocus aria-label="关闭工具箱" disabled={busy} onClick={close}>
            <X size={17} />
          </button>
        </header>
        <article key={tab}>
          {(tab === "便笺" || (tab === "模板" && !template)) && (
            <div className="desk-actions">
              <select
                aria-label="工作空间"
                value={index}
                onChange={(e) => {
                  select(+e.target.value);
                  fill(new Map());
                }}
              >
                {spaces.map((s, i) => (
                  <option key={i} value={i}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                placeholder="新空间名称"
                maxLength={30}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                disabled={!name.trim() || spaces.some((s) => s.name === name.trim())}
                onClick={() => {
                  save([...spaces, emptySpace(name.trim())]);
                  select(spaces.length);
                  rename("");
                  fill(new Map());
                }}
              >
                新建
              </button>
            </div>
          )}
          {tab === "便笺" && (
            <>
              <textarea
                placeholder="随手记下来，按工作空间自动保存在本机…"
                value={space.note}
                onChange={(e) => update({ note: e.target.value })}
              />
              <div className="desk-actions">
                <button disabled={!space.note} onClick={() => copy(space.note)}>
                  复制便笺
                </button>
                {native && (
                  <button
                    aria-pressed={pin}
                    onClick={() =>
                      run(async () => {
                        await getCurrentWindow().setAlwaysOnTop(!pin);
                        setPin(!pin);
                      })
                    }
                  >
                    {pin ? "取消置顶" : "面板置顶"}
                  </button>
                )}
              </div>
            </>
          )}
          {tab === "模板" && (
            <>
              <p>
                用 {"{{客户}}"} 填空，{"{{日期}}"} 和 {"{{当前时间}}"} 自动填写。常用文本也支持这些变量。
              </p>
              {!template && (
                <textarea
                  value={source}
                  onChange={(e) => {
                    update({ template: e.target.value });
                    fill(new Map());
                  }}
                />
              )}
              {Array.from(result.fields, ([key, options]) => (
                <label key={key} className="desk-actions">
                  {key}
                  {options.length ? (
                    <select
                      value={fields.get(key) ?? options[0]}
                      onChange={(e) => fill(new Map(fields).set(key, e.target.value))}
                    >
                      {options.map((v, i) => (
                        <option key={i}>{v}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={fields.get(key) ?? ""}
                      onChange={(e) => fill(new Map(fields).set(key, e.target.value))}
                    />
                  )}
                </label>
              ))}
              <pre>{result.text}</pre>
              <button
                disabled={
                  !result.text ||
                  Array.from(result.fields).some(([k, v]) => !(fields.get(k) ?? v[0])?.trim())
                }
                onClick={() => copy(renderTemplate(source, fields).text)}
              >
                复制填写结果
              </button>
            </>
          )}
          {tab === "报告" && (
            <ProblemReport intake={intake} screenshot={screenshot} run={run} busy={busy} />
          )}
          {tab === "文本" && (
            <>
              <SelectionActions intake={intake} text={text} copy={copy} run={run} busy={busy} />
              <textarea
                aria-label="待处理文字"
                placeholder="粘贴要处理的文字…"
                value={text}
                onChange={(e) => {
                  if (intake.selection.error) intake.clearSelection();
                  edit(e.target.value);
                }}
              />
              <div className="desk-actions">
                {intake.selection.text && text !== intake.selection.text && (
                  <button onClick={() => edit(intake.selection.text)}>恢复选区</button>
                )}
                {Object.entries(transforms).map(([k, fn]) => (
                  <button key={k} disabled={!text} onClick={() => run(async () => edit(fn(text)))}>
                    {k}
                  </button>
                ))}
                <button disabled={!text} onClick={() => copy(text)}>
                  复制结果
                </button>
              </div>
            </>
          )}
          {tab === "文件" && (
            <>
              <div className="pocket-target" data-drag={dragging}>
                <Files size={20} />
                <div>
                  <strong>{dragging ? "松手加入口袋" : "拖文件或文件夹到这里，或拖给桌边灵宠"}</strong>
                  <p>{folders.size ? "文件夹按一项暂存，可复制或定位。投递和打包前请先移出文件夹。" : "保留原件。拖不进来时，可先复制，再点「粘贴文件」。"}</p>
                </div>
                <b>{basket.length}/{pocketLimit}</b>
              </div>
              <div className="desk-actions">
                <button
                  disabled={!native || busy}
                  onClick={() =>
                    run(async () => {
                      const paths = await open({ multiple: true, directory: false });
                      if (paths) {
                        const list = Array.isArray(paths) ? paths : [paths];
                        const { overflow } = stash(list);
                        if (overflow) {
                          return `随手口袋上限 ${pocketLimit} 个，已跳过超出文件`;
                        }
                      }
                    })
                  }
                >
                  选取文件
                </button>
                <button disabled={!native || busy} onClick={() => void pasteFiles()}>
                  粘贴文件
                </button>
                <button
                  disabled={!basket.length || busy}
                  onClick={() => copy(basket.join("\n"))}
                >
                  复制全部路径
                </button>
                <button disabled={!basket.length || !!folders.size || busy} onClick={() => send(basket)}>
                  加入 VDI
                </button>
                {[false, true].map((zip) => (
                  <button
                    key={String(zip)}
                    disabled={!native || busy || !basket.length || (zip && !!folders.size)}
                    onClick={() => run(() => invoke("desk_files", { paths: basket, zip }))}
                  >
                    {zip ? "打包 ZIP" : "复制文件"}
                  </button>
                ))}
                {pocketImages.length >= 2 && (
                  <>
                    <button disabled={!native || busy} onClick={() => run(() => stitchPocket(false))}>
                      纵拼长图 ({pocketImages.length})
                    </button>
                    <button disabled={!native || busy} onClick={() => run(() => stitchPocket(true))}>
                      横拼对比
                    </button>
                  </>
                )}
                {pocketImages.length >= 1 && (
                  <>
                    <button disabled={!native || busy} onClick={() => run(() => convertFirstPocketImage("png"))}>
                      首图转 PNG
                    </button>
                    <button disabled={!native || busy} onClick={() => run(() => convertFirstPocketImage("jpg"))}>
                      首图转 JPG
                    </button>
                  </>
                )}
                {basket.length > 0 && (
                  <button disabled={busy} onClick={() => setBasket([])}>
                    清空口袋
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    restore();
                    say("已恢复最近列表中的文件");
                  }}
                >
                  恢复最近列表
                </button>
              </div>
              <div className="desk-actions">
                <span>
                  加入两张及以上图片即可拼图。
                </span>
                <label>
                  上限
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={pocketLimit}
                    style={{ width: 54, marginLeft: 4 }}
                    onChange={(e) => onChangePocketLimit(Number(e.target.value) || 10)}
                  />
                </label>
              </div>
              {basket.map((path) => (
                <div className="desk-row" key={path}>
                  {folders.has(path) && <EntryIcon path={path} folder />}
                  <span title={path}>{path}</span>
                  <button disabled={busy} onClick={() => copy(path)}>
                    复制路径
                  </button>
                  {native && (
                    <button disabled={busy} onClick={() => run(() => api.revealInFolder(path))}>
                      定位
                    </button>
                  )}
                  <button
                    aria-label="移除"
                    disabled={busy}
                    onClick={() => setBasket((old) => old.filter((p) => p !== path))}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </>
          )}
          {tab === "投递" && (
            <>
              <div className="desk-actions">
                <p>本机仅保留最近 20 次投递的路径和状态。</p>
                <button
                  disabled={!past.length}
                  onClick={() => {
                    localStorage.removeItem("delivery-recent");
                    log([]);
                  }}
                >
                  清空记录
                </button>
              </div>
              {past.map(({ paths, folder, ok, time, mode }, i) => (
                <div className="desk-row" key={i}>
                  <span title={paths.join("\n")}>
                    {ok ? "完成" : "失败"} · {new Date(time).toLocaleString()} ·{" "}
                    {{ copy: "复制", pack: "打包", extract: "解压" }[mode]} {paths.length} 项<br />
                    {paths[0]} → {folder}
                  </span>
                  <button onClick={() => send(paths)}>重新选入</button>
                </div>
              ))}
            </>
          )}
          {tab === "隐私" && <HistoryTools />}
          {tab === "备份" && (
            <>
              <p>
                明文 JSON
                包含常用内容、工作空间、便笺和模板。请妥善保管。剪贴板、文件和投递记录不参与备份。
              </p>
              <div className="desk-actions">
                <button
                  disabled={!native || busy}
                  onClick={() =>
                    run(async () =>
                      invoke("desk_backup", {
                        data: JSON.stringify({
                          version: 1,
                          spaces,
                          items: JSON.parse(await api.exportQuickItems()),
                        }),
                      }),
                    )
                  }
                >
                  保存备份
                </button>
                <button
                  disabled={!native || busy}
                  onClick={() =>
                    run(async () => {
                      review(undefined);
                      const json = await invoke<string | null>("desk_backup", { data: null });
                      if (json) review(readBackup(json));
                    })
                  }
                >
                  选择备份
                </button>
              </div>
              {backup && (
                <>
                  <p>
                    将追加 {backup.items.length} 条常用内容和 {backup.spaces.length}{" "}
                    个工作空间，重复导入会保留副本。
                  </p>
                  <div className="desk-actions">
                    <button disabled={busy} onClick={() => run(accept)}>
                      确认追加
                    </button>
                    <button disabled={busy} onClick={() => review(undefined)}>
                      取消
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </article>
        {(status || busy) && <p role="status">{busy ? "处理中…" : status}</p>}
      </div>
    </div>
  );
}
