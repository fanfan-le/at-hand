import { useEffect, useLayoutEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { Briefcase, FolderOpen, Plus, Square, SquareCheck, X } from "lucide-react";
import { api, isTauriEnv, withPicker } from "../api";
import { basename, EntryIcon } from "./VdiBrowser";
import { imageMime, pocketImagePaths, pocketSelection, previewDrop, stitchCanvases } from "../pocket";
import { fromImage } from "../shot/source";
import { PartnerScene } from "../../assets/PartnerScene";
import type { Shape } from "../../assets/Greeter";
import { emptySelection, keepRecent, selectAllItems, toggleTrayItem } from "../../assets/pocketTray";
import { PocketFormats } from "./PocketFormats";

interface Props {
  shape: Shape;
  onCopied: () => void;
  /** References in the current session, including directories. */
  paths: string[];
  /** Only files can be sent to VDI or compressed. */
  folders: ReadonlySet<string>;
  /** Local filter independent of the global search. */
  filter: string;
  /** Return to all items after clearing a search. */
  clearFilter: () => void;
  /** Use the same deduplication for paste, picker and drop. */
  stash: (paths: string[], directories?: string[]) => Promise<{ added: number; overflow: number }>;
  /** Only remove references, never delete originals. */
  removePaths: (paths: string[]) => void;
  /** Shared capacity across both windows. */
  pocketLimit: number;
  /** Save the session limit in preferences. */
  onChangePocketLimit: (limit: number) => void;
  /** Restore hidden recent files without changing the pocket. */
  restore: () => void;
  /** Append to the existing VDI queue without starting a transfer. */
  send: (paths: string[]) => void;
}

// This tab shares the launcher's navigation, search and keyboard shortcuts.
export function PocketPanel({
  shape, onCopied, paths, folders, filter, clearFilter, stash, removePaths, pocketLimit, onChangePocketLimit, restore, send,
}: Props) {
  const native = isTauriEnv();
  const [busy, wait] = useState(false);
  const [status, say] = useState("");
  const [clearSnapshot, armClear] = useState<string[]>();
  const [selection, setSelection] = useState(emptySelection);
  const picked = selection.paths.length;
  const { query, visible, basket, files } = pocketSelection(paths, folders, filter, selection.paths);
  const allPicked = picked > 0 && picked === visible.length;
  const hasFolder = files.length !== basket.length;
  const fileCount = hasFolder && files.length ? " · " + files.length + " 个文件" : "";
  // New drops stay unchecked. Changing the filter starts a fresh selection without hidden rows.
  useLayoutEffect(() => { setSelection(current => keepRecent(current, paths)); }, [paths]);
  useLayoutEffect(() => { setSelection(emptySelection); }, [query]);
  // Never reuse a removal confirmation after its scope has changed.
  useLayoutEffect(() => { armClear(undefined); }, [paths, query, selection]);
  useEffect(() => { say(""); }, [filter, selection]);

  // Native file pickers take focus temporarily. Keep this tab open until they return.
  async function run(task: () => Promise<unknown>) {
    if (busy) return;
    wait(true);
    say("");
    try {
      const message = await withPicker(task);
      if (typeof message === "string") say(message);
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }

  // Both single and filtered copies preserve the full source path.
  function copy(list: string[]) {
    return run(async () => {
      await api.copyText(list.join("\n"));
      onCopied();
      return list.length === 1 ? "已复制路径" : "已复制 " + list.length + " 条路径";
    });
  }

  // Report partial imports and duplicates without interrupting successful drops.
  async function collect(items: string[], directories: string[] = []) {
    if (!items.length) return;
    const result = await stash(items, directories);
    if (result.overflow) return "口袋已满，已跳过 " + result.overflow + " 项";
    if (!result.added) return "文件已在口袋中";
  }

  const pocketImages = pocketImagePaths(files);
  const [dragging, setDragging] = useState(false);
  const dropLabel = paths.length >= pocketLimit ? "口袋已满，请先移出文件" : "松手加入口袋";

  // Tauri owns native drop data. Use drag events here only to highlight the active tool.
  useEffect(() => {
    if (!native) return;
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
  }, [native]);

  // Only fetch a file list after an explicit paste. Never read arbitrary clipboard text.
  function pasteFiles() {
    return run(async () => {
      const { paths, skipped, folders } = await api.pastePocketFiles();
      if (!paths.length) return "未找到可用文件，请先下载或另存后拖入";
      const { added, overflow } = await stash(paths, folders);
      if (overflow) return "口袋已满，请先移出部分文件";
      if (skipped) return "已跳过不可读取的项目";
      return added ? "" : "文件已在口袋中";
    });
  }

  async function loadPocketImage(path: string): Promise<HTMLCanvasElement> {
    const bytes = await invoke<ArrayBuffer>("desk_read_image", { path });
    return fromImage(new Blob([bytes], { type: imageMime(path) }));
  }

  // JPEG output is intentionally compressed while PNG stays lossless.
  async function canvasToBlob(canvas: HTMLCanvasElement, ext: "png" | "jpg"): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("无法编码图片"))),
        ext === "jpg" ? "image/jpeg" : "image/png",
        ext === "jpg" ? 0.92 : undefined,
      );
    });
  }

  // Limit simultaneous decoded images to avoid exhausting the webview.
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

  // Only convert the first matching image, never overwrite the original.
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

  return (
    <div id="pocket-list" className="desk pocket-panel" role="region" aria-label="随手口袋" tabIndex={-1}
      data-drag={dragging}
      onPointerDown={e => { if (e.target === e.currentTarget || e.target instanceof HTMLElement && !e.target.closest("button,input,summary")) e.currentTarget.focus(); }}
      onDragOver={(e) => {
        if (native || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={e => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false);
      }}
      onDrop={(e) => {
        if (native) return;
        e.preventDefault();
        setDragging(false);
        const dropped = previewDrop(e.dataTransfer);
        void run(() => collect(dropped.paths, dropped.folders));
      }}
      onKeyDown={(e) => {
        if (native && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
          if (!e.repeat) void pasteFiles();
        }
        // Leave native text selection alone when editing the limit or search field.
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "a" && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
          if (!busy && !e.repeat && visible.length) setSelection(selectAllItems(visible));
        }
        if (e.key === "Escape" && (busy || clearSnapshot || picked)) {
          e.preventDefault();
          if (clearSnapshot) armClear(undefined);
          else if (!busy) setSelection(emptySelection);
        }
      }}
    >
      <div className="desk-body">
        <article>
          <div className="desk-actions pocket-tools">
            <strong>{query ? "匹配 " + visible.length + " 项" : "暂存 " + paths.length + " / " + pocketLimit}
              {!!picked && <span> · 已选 {picked} 项</span>}
            </strong>
            <PocketFormats paths={basket} folders={folders} />
            <button disabled={!native || busy} onClick={() => run(async () => {
              const chosen = await open({ multiple: true, directory: false });
              if (chosen) return collect(Array.isArray(chosen) ? chosen : [chosen]);
            })}><Plus size={15} />选取文件</button>
            <button disabled={!native || busy} onClick={() => void pasteFiles()}>粘贴文件</button>
            {!!basket.length && (!query || !!picked) && !clearSnapshot && (
              <button className="pocket-clear" disabled={busy} onClick={() => armClear(basket)}>
                {picked ? "移出所选" : "清空口袋"}
              </button>
            )}
          </div>
          {clearSnapshot && (
            <div className="desk-actions pocket-confirm">
              <span>移出{picked ? "所选" : "全部"} {clearSnapshot.length} 项？原件会保留。</span>
              <button autoFocus onClick={() => armClear(undefined)}>取消</button>
              <button disabled={busy} onClick={() => { armClear(undefined); removePaths(clearSnapshot); }}>确认移出</button>
            </div>
          )}
          {basket.length > 0 && (
            <div className="desk-actions pocket-batch">
              {!allPicked && <button disabled={busy} onClick={() => setSelection(selectAllItems(visible))}>
                <Square size={16} />{query ? "全选匹配项" : "全选"} {visible.length}
              </button>}
              {!!picked && <button disabled={busy} onClick={() => setSelection(emptySelection)}>
                <SquareCheck size={16} />{allPicked ? "取消全选" : "取消选择"}
              </button>}
              {query && !picked && <span>仅处理匹配项</span>}
              <button disabled={busy} onClick={() => copy(basket)}>{picked ? "复制所选路径" : query ? "复制匹配路径" : "复制全部路径"}</button>
              <button disabled={!native || busy} onClick={() => run(() => invoke("desk_files", { paths: basket, zip: false }))}>复制文件</button>
              <button disabled={!files.length || busy} onClick={() => send(files)}>加入 VDI{fileCount}</button>
              <button disabled={!native || busy || !files.length} onClick={() => run(() => invoke("desk_files", { paths: files, zip: true }))}>打包 ZIP{fileCount}</button>
              {pocketImages.length >= 2 && <>
                <button disabled={!native || busy} onClick={() => run(() => stitchPocket(false))}>纵拼长图</button>
                <button disabled={!native || busy} onClick={() => run(() => stitchPocket(true))}>横拼对比</button>
              </>}
              {pocketImages.length > 0 && (["png", "jpg"] as const).map(ext => (
                <button key={ext} disabled={!native || busy} onClick={() => run(() => convertFirstPocketImage(ext))}>首图转 {ext.toUpperCase()}</button>
              ))}
            </div>
          )}
          {hasFolder && !files.length && <p>{native && "点击文件夹名称直接打开。"}VDI 和 ZIP 仅支持文件。</p>}
          {pocketImages.length > 12 && <p>拼图仅使用前 12 张图片。</p>}
          {!visible.length && (
            <div className="pocket-empty">
              {query ? <Briefcase size={30} /> : <PartnerScene shape={shape} incoming={dragging} />}
              <strong>{query ? "没有匹配的文件或文件夹" : dragging ? dropLabel : "拖入文件或文件夹，暂存在这里"}</strong>
              {query ? <button onClick={clearFilter}>查看全部 {paths.length} 项</button> :
                <p>也可以拖给桌边灵宠。移出口袋会保留原件。</p>}
            </div>
          )}
          {visible.map(path => {
            const checked = selection.paths.includes(path);
            const folder = folders.has(path);
            const name = basename(path);
            const action = folder ? "打开文件夹" : "在文件夹中显示";
            const entry = <>
              <EntryIcon path={path} folder={folder} />
              <span title={path}>
                <strong>{name}</strong>
                {path !== name && <small>{path.slice(0, -name.length)}</small>}
              </span>
            </>;
            return (
              <div className="desk-row" key={path} data-checked={checked}>
                <button disabled={busy} aria-label={"选择 " + name} aria-pressed={checked}
                  title="选择此项，按住 Shift 可连续选择"
                  onClick={e => setSelection(toggleTrayItem(selection, visible, path, e.shiftKey))}>
                  {checked ? <SquareCheck size={17} /> : <Square size={17} />}
                </button>
                {native ? (
                  <button className="pocket-location" disabled={busy} aria-label={action + " " + name}
                    title={action} onClick={() => run(() => api.revealInFolder(path, true))}>
                    {entry}<FolderOpen size={16} />
                  </button>
                ) : entry}
                <button disabled={busy} onClick={() => copy([path])}>复制路径</button>
                <button aria-label="移除" title="移出口袋，保留原件" disabled={busy} onClick={() => removePaths([path])}><X size={15} /></button>
              </div>
            );
          })}
          <details className="pocket-options">
            <summary>口袋选项</summary>
            <div className="desk-actions">
              <label>暂存上限 <input type="number" min={Math.max(paths.length, 1)} max={50} key={pocketLimit}
                defaultValue={pocketLimit} style={{ width: 64 }}
                onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={e => {
                  const field = e.currentTarget;
                  if (!field.value || !field.validity.valid) {
                    field.value = String(pocketLimit);
                    say("上限需在 " + field.min + " 至 50 之间，请先移出多余项目");
                  } else if (field.valueAsNumber !== pocketLimit) onChangePocketLimit(field.valueAsNumber);
                }} /></label>
              <button disabled={busy} onClick={() => { restore(); say("已恢复最近列表中的文件"); }}>恢复最近列表</button>
            </div>
          </details>
        </article>
        {dragging && (visible.length > 0 || query) && (
          <div className="pocket-drop" role="status">
            <PartnerScene shape={shape} incoming />
            <strong>{dropLabel}</strong>
          </div>
        )}
        {(status || busy) && <p role="status">{busy ? "处理中…" : status}</p>}
      </div>
    </div>
  );
}
