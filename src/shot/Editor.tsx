import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowUpRight,
  Briefcase,
  Circle,
  Copy,
  Download,
  Highlighter,
  ImagePlus,
  FilePlus2,
  QrCode,
  Table2,
  EyeOff,
  ChevronsDown,
  Monitor,
  Pencil,
  Pin,
  Redo2,
  Scan,
  ScanText,
  Shield,
  TextSelect,
  Square,
  Type,
  Undo2,
  Video,
  X,
} from "lucide-react";
import { api, isTauriEnv } from "../api";
import { useDock } from "../dock";
import { bounds, compose, png, surface, type Box, type Mark, type Point } from "./drawing";
import { masks, table, overlap, type Line } from "./extract";
import { decodeFrame, fromImage, initialFrame, output, recognize, recognizeSelection, sharedFrame } from "./source";
import { readQuickOcr } from "./ocrHost";
import { chord, labelKey, readKeys } from "./keys";
import { AddressCopies } from "../components/AddressCopies";
import { Pinned, type PinData } from "./Pinned";
import { adjust, edges, type Edge } from "./crop";
import { Loupe } from "./Loupe";
import { samplePixel } from "./color";
import "./shot.css";

const tools = [
  ["arrow", "箭头", ArrowUpRight],
  ["rect", "矩形", Square],
  ["ellipse", "椭圆", Circle],
  ["pen", "画笔", Pencil],
  ["highlight", "高亮", Highlighter],
  ["text", "文字", Type],
  ["mask", "遮挡", Shield],
] as const;
// Both actions stay available regardless of the keyboard preference.
const ocrActions = [
  [true, "快速识别", "识别后直接复制并关闭截图", ScanText],
  [false, "核对复制", "核对或编辑识别结果后再复制", TextSelect],
] as const;
const colors = [
  ["红色", "#ee4253"],
  ["橙色", "#ffad17"],
  ["绿色", "#12aa78"],
  ["蓝色", "#2563eb"],
  ["黑色", "#172137"],
];
const native = isTauriEnv();
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

// Close a window that cannot be presented so it cannot block the next capture.
async function presentEditor() {
  try {
    await invoke("present_editor");
  } catch (error) {
    await emitTo("main", "capture-error", String(error)).catch(() => {});
    await getCurrentWindow().close();
  }
}

// Desktop screenshots get a dedicated native window. Demo pins stay on the example desktop.
export function ShotHost() {
  // New native capture windows need the same palette. Only the controls inherit it.
  const { shape } = useDock();
  const [quick, setQuick] = useState(() => native && getCurrentWindow().label.startsWith("shot-text-"));
  const replay = native && getCurrentWindow().label.startsWith("shot-replay-");
  const [editing, setEditing] = useState(native);
  const [pins, setPins] = useState<(PinData & { id: number })[]>([]);
  const serial = useRef(0);
  useEffect(() => {
    const open = (e: Event) => {
      setQuick((e as CustomEvent<boolean>).detail);
      setEditing(true);
    };
    window.addEventListener("preview-shot", open);
    return () => window.removeEventListener("preview-shot", open);
  }, []);
  const close = () => {
    if (native) void getCurrentWindow().close();
    else setEditing(false);
  };
  return (
    <div className="shot-host" data-companion={shape}>
      {pins.map((pin) => (
        <Pinned
          key={pin.id}
          pin={pin}
          peers={pins.filter((item) => item.id !== pin.id)}
          close={() => {
            if (native) close();
            else setPins((prev) => prev.filter((item) => item !== pin));
          }}
        />
      ))}
      {editing && (
        <Editor
          quick={quick}
          replay={replay}
          close={close}
          onPin={(pin) => {
            const id = ++serial.current;
            setPins((prev) => [...prev, { ...pin, id }]);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

// Keep the original frame immutable, so undo/redo never accumulates compression artifacts.
function Editor({
  quick,
  replay = false,
  close,
  onPin,
}: {
  /** Copy recognized text on pointer release. */ quick: boolean;
  /** Scrub through the in-memory 30-second screen replay ring. */ replay?: boolean;
  close: () => void;
  onPin: (pin: PinData) => void;
}) {
  const [{ keys: bindings }] = useState(readKeys);
  const [image, setImage] = useState<HTMLCanvasElement>();
  const [replayList, setReplayList] = useState<{ id: number; capturedAt: number }[]>([]);
  const [replayIdx, setReplayIdx] = useState(0);
  const [view, setView] = useState(viewport);
  const [box, setBox] = useState<Box>();
  const [history, setHistory] = useState<Mark[]>([]);
  const [index, setIndex] = useState(0);
  const [tool, setTool] = useState<Mark["tool"]>("arrow");
  const [color, setColor] = useState(colors[0][1]);
  const [weight, setWeight] = useState(3);
  const [line, setLine] = useState<Mark>();
  const [typing, setTyping] = useState<Point>();
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState<string>();
  // Keep normal screenshot selection editable even when text extraction skips review.
  const [quickOcr] = useState(readQuickOcr);
  const [instant, setInstant] = useState(quick);
  const shortcutDirect = quickOcr || instant;
  const requestId = useRef(0);
  const recognizing = useRef(false);
  useEffect(
    () => () => {
      requestId.current++;
    },
    [],
  );
  const [busy, setBusy] = useState(false);
  const [saveMenu, setSaveMenu] = useState(false);
  const [barHeight, setBarHeight] = useState(90);
  const drag = useRef<{ start: Point; id: number; selecting: boolean; edge?: Edge; base?: Box }>();
  const [lens, setLens] = useState<Point>();
  const layer = useRef<HTMLCanvasElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const ratio = image ? Math.min(view.width / image.width, view.height / image.height) : 1;
  const left = (view.width - (image?.width || 0) * ratio) / 2;
  const top = (view.height - (image?.height || 0) * ratio) / 2;
  const selected = box && box.width > 0 && box.height > 0 && !drag.current?.selecting;
  const textSize = Math.max(2, Math.round(weight / ratio));

  async function loadReplayAt(index: number) {
    try {
      const bytes = await invoke<ArrayBuffer>("take_replay_frame", { index });
      const frame = await decodeFrame(bytes);
      setReplayIdx(index);
      setImage(frame);
      setMessage("");
    } catch (e) {
      setMessage("无法加载回看帧 · " + String(e));
    }
  }

  useEffect(() => {
    const resize = () => setView(viewport());
    window.addEventListener("resize", resize);
    let disposed = false;
    if (replay) {
      void invoke<{ id: number; capturedAt: number }[]>("replay_frames")
        .then(async (list) => {
          if (disposed) return;
          if (!list.length) throw new Error("暂无回看帧");
          setReplayList(list);
          const latest = list.length - 1;
          setReplayIdx(latest);
          const bytes = await invoke<ArrayBuffer>("take_replay_frame", { index: latest });
          const frame = await decodeFrame(bytes);
          if (!disposed) setImage(frame);
        })
        .catch(async (e) => {
          setMessage("无法加载 30 秒回看 · " + String(e));
          if (native) await presentEditor();
        });
    } else {
      initialFrame()
        .then((frame) => {
          if (!disposed) setImage(frame);
        })
        .catch(async (e) => {
          setMessage("无法加载截图 · " + String(e));
          if (native) await presentEditor();
        });
    }
    return () => {
      disposed = true;
      window.removeEventListener("resize", resize);
    };
  }, [replay]);
  useLayoutEffect(() => {
    if (!image) return;
    if (native) void presentEditor();
    setView(viewport());
  }, [image]);
  useLayoutEffect(() => {
    if (!menu.current) return;
    const observer = new ResizeObserver(([entry]) => {
      setBarHeight((entry.target as HTMLElement).offsetHeight);
    });
    observer.observe(menu.current);
    return () => observer.disconnect();
  }, [selected, busy, reading]);
  useLayoutEffect(() => {
    if (!image || !box || !layer.current || !selected) return;
    const marks = history.slice(0, index);
    if (line) marks.push(line);
    compose(layer.current, image, box, marks);
  }, [image, box, history, index, selected, line]);

  // Map pointer capture beyond the picture back to its nearest valid pixel.
  function point(e: React.PointerEvent, whole = false): Point {
    const p = { x: Math.round((e.clientX - left) / ratio), y: Math.round((e.clientY - top) / ratio) };
    const rect =
      box && !whole && !drag.current?.selecting
        ? box
        : { x: 0, y: 0, width: image!.width, height: image!.height };
    return {
      x: rect.x + clamp(p.x - rect.x, rect.width),
      y: rect.y + clamp(p.y - rect.y, rect.height),
    };
  }

  function commit(mark: Mark) {
    setHistory((prev) => [...prev.slice(0, index), mark]);
    setIndex(index + 1);
  }

  // Finish inline text on blur or Enter, including IME composition.
  function finishText() {
    const text = input.current?.value.trim();
    if (typing && text && box) {
      // Keep the end of a short caption visible when the click was near the crop edge.
      const ctx = layer.current!.getContext("2d")!;
      ctx.font = "600 " + textSize * 6 + "px system-ui, sans-serif";
      const x = Math.max(box.x, Math.min(typing.x, box.x + box.width - ctx.measureText(text).width));
      const y = Math.max(box.y, Math.min(typing.y, box.y + box.height - textSize * 7));
      commit({ tool: "text", color, weight: textSize, points: [{ x, y }], text });
    }
    setTyping(undefined);
  }

  // Selection and annotation are exclusive. Clicking outside a crop never silently discards edits.
  function start(e: React.PointerEvent<HTMLDivElement>) {
    if (reading !== undefined || !image || e.button !== 0 || !e.isPrimary || busy || typing) return;
    if (saveMenu) setSaveMenu(false);
    const edge = (e.target as HTMLElement).dataset.edge as Edge | undefined;
    const p = point(e, !!edge);
    // Fix the original crop for the whole gesture. Resizing never rewrites saved marks.
    if (edge && box) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { start: p, id: e.pointerId, selecting: false, base: box, edge };
      return;
    }
    // Without preventing the default pointer focus, the new input blurs on the same click.
    if (box && tool === "text") {
      e.preventDefault();
      setTyping(p);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { start: p, selecting: !box, id: e.pointerId };
    if (!box) setBox(bounds(p, p));
    else setLine({ tool, color, weight: textSize, points: [p] });
    setMessage("");
  }

  // Freehand strokes keep the complete path. Geometric marks need just two endpoints.
  function move(e: React.PointerEvent, end = false) {
    const grip = drag.current;
    if (!image || !e.isPrimary) return;
    if (!grip || grip.id !== e.pointerId) {
      if (!box && !end) setLens(point(e));
      return;
    }
    const p = point(e, !!grip.edge);
    if (end) drag.current = undefined;
    if (grip.selecting || grip.edge) setLens(end || grip.edge === "move" ? undefined : p);
    if (grip.edge && grip.base) {
      setBox(adjust(grip.base, grip.edge, p.x - grip.start.x, p.y - grip.start.y, image));
    } else if (grip.selecting) {
      const rect = bounds(grip.start, p);
      const valid = rect.width >= 3 && rect.height >= 3;
      setBox(end && !valid ? undefined : rect);
      if (end && valid && instant) void readText(rect, true);
    } else if (line) {
      const next = { ...line, points: tool === "pen" ? [...line.points, p] : [grip.start, p] };
      if (end) {
        if (tool === "pen" || Math.hypot(p.x - grip.start.x, p.y - grip.start.y) > 1) commit(next);
        setLine(undefined);
      } else setLine(next);
    }
  }

  // Discard late OCR replies when the crop is cancelled. Never copy an empty result.
  async function readText(rect: Box, direct: boolean) {
    if (busy || !image) return;
    setSaveMenu(false);
    const start = performance.now();
    const id = ++requestId.current;
    setBusy(true);
    recognizing.current = true;
    setMessage("正在本地识字…");
    try {
      const crop = surface(rect.width, rect.height);
      compose(crop, image, rect, history.slice(0, index));
      const text = await recognizeSelection(crop, direct);
      if (id !== requestId.current) return;
      recognizing.current = false;
      const recognized = performance.now();
      if (!direct) {
        setReading(text);
        setMessage("");
        return;
      }
      await api.copyText(text);
      const end = performance.now();
      // The island receives timing only. Returning focus never waits for a toast timeout.
      await emitTo("island", "ocr-copied", {
        total: Math.round(end - start),
        read: Math.round(recognized - start),
        copy: Math.round(end - recognized),
      }).catch(() => {});
      close();
    } catch (e) {
      if (id === requestId.current) setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === requestId.current) {
        recognizing.current = false;
        setBusy(false);
      }
    }
  }

  // Let users check ambiguous characters before copying from a regular screenshot.
  async function copyReading(value = reading) {
    if (!value?.trim() || busy) return;
    setBusy(true);
    try {
      await api.copyText(value);
      close();
    } catch (e) {
      setMessage("复制失败 · " + String(e));
    } finally {
      setBusy(false);
    }
  }

  const scrollArea=useRef<Box>();
  // Freeze one additional crop per explicit action. The user controls scrolling in the source app.
  async function extra(mode:"qr"|"table"|"mask"|"scroll"){
    if(!image||!box||busy||!selected)return;
    setBusy(true);
    setMessage("");
    try{
      const frame=surface(box.width,box.height);
      compose(frame,image,box,history.slice(0,index));
      if(mode==="scroll"){
        if(index>0)throw Error("请先拼接长图，再添加标注");
        const area=scrollArea.current??box;
        if(frame.width!==area.width || frame.height<area.height)throw Error("请保持原选区大小");
        const next=await decodeFrame(await invoke<ArrayBuffer>("next_frame"));
        if(area.x+area.width>next.width||area.y+area.height>next.height)throw Error("屏幕尺寸已更改，请重新截图");
        const w=Math.min(area.width,80),h=area.height;
        const sample=surface(w,h).getContext("2d")!;
        const rows=(src:HTMLCanvasElement,x:number,y:number)=>{
          sample.drawImage(src,x,y,area.width,h,0,0,w,h);
          return sample.getImageData(0,0,w,h).data;
        };
        const match=overlap(rows(frame,0,frame.height-h),rows(next,area.x,area.y),w,h);
        const height=frame.height+h-match;
        if(height>16000||height*frame.width>16000000)throw Error("长图已达尺寸上限，请先保存");
        const joined=surface(frame.width,height);
        const ctx=joined.getContext("2d")!;
        ctx.drawImage(frame,0,0);
        ctx.drawImage(next,area.x,area.y+match,area.width,h-match,0,frame.height,area.width,h-match);
        scrollArea.current=area;
        setHistory([]);setIndex(0);
        setImage(joined);setBox({x:0,y:0,width:frame.width,height});
        setMessage("已拼接 · 请检查接缝，可继续向下续接");
      }else if(mode==="qr"){
        const {default:jsQR}=await import("jsqr");
        const pixels=frame.getContext("2d")!.getImageData(0,0,frame.width,frame.height);
        const value=jsQR(pixels.data,frame.width,frame.height)?.data;
        if(!value)throw Error("未识别到二维码，请框选完整二维码");
        setReading(value);
      }else{
        const lines=await recognize<Line[]>(frame,true);
        if(!lines.length)throw Error("没有识别到文字");
        if(mode==="table"){setReading(table(lines));setMessage("已按位置分行分列，粘贴到表格前请核对");}
        else{
          const marks=masks(lines,box);
          if(!marks.length)throw Error("未找到明显的敏感行，请手动检查");
          setHistory([...history.slice(0,index),...marks]);setIndex(index+marks.length);
          setMessage("已遮挡 "+marks.length+" 处，请检查漏遮，误遮可撤销");
        }
      }
    }catch(e){setMessage(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }

  function reset() {
    requestId.current++;
    setReading(undefined);
    setBox(undefined);
    setHistory([]);
    setIndex(0);
    setMessage("");
    setTyping(undefined);
    setSaveMenu(false);
  }

  // Export just the crop. Native pinning reuses the editor window so the pin stays in place.
  async function perform(action: "copy" | "save" | "pocket" | "pin" | "report") {
    if (busy || !image || !box || !selected || drag.current) return;
    setSaveMenu(false);
    setBusy(true);
    try {
      const result = surface(box.width, box.height);
      compose(result, image, box, history.slice(0, index));
      const blob = await png(result);
      if (action === "report") {
        // Flatten marks and redactions first. Never send the uncropped frame to the workbench.
        if (blob.size > 12 * 1024 * 1024) throw Error("单张截图超过 12 MB，请缩小选区");
        if (native) await invoke("export_frame", await blob.arrayBuffer(), { headers: { "x-output": "report" } });
        else window.dispatchEvent(new CustomEvent("report-preview", { detail: blob }));
        close();
      } else if (action === "pin") {
        const pin = {
          x: left + box.x * ratio,
          y: top + box.y * ratio,
          width: box.width * ratio,
          height: box.height * ratio,
        };
        if (native)
          await invoke("pin_frame", {
            x: pin.x / view.width,
            y: pin.y / view.height,
            width: Math.min(1, pin.width / view.width),
            height: Math.min(1, pin.height / view.height),
          });
        onPin({ ...pin, blob });
      } else if (await output(blob, action)) close();
    } catch (e) {
      setMessage("操作失败 · " + String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    // Preserve native typing shortcuts while text is being entered.
    function keys(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || typing) return;
      // Nudge by one original pixel. Holding Shift adjusts the right and bottom boundaries.
      if (
        box && image && selected && !busy && reading === undefined && !drag.current &&
        !e.metaKey && !e.ctrlKey && !e.altKey && e.key.startsWith("Arrow")
      ) {
        const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
        setBox(adjust(box, e.shiftKey ? "se" : "move", dx, dy, image));
        e.preventDefault();
        return;
      }
      if (e.repeat) return;
      if (reading !== undefined && !busy) {
        if (e.key === "Escape") setReading(undefined);
        else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void copyReading();
        else return;
        e.preventDefault();
        return;
      }
      if (busy) {
        if (e.key === "Escape" && recognizing.current) {
          requestId.current++;
          close();
        }
        return;
      }
      const key = chord(e);
      const toolChoice = tools.find(([id]) => bindings[id] === key);
      if (e.key === "Escape") {
        if (saveMenu) setSaveMenu(false);
        else close();
      } else if (
        replay &&
        !box &&
        replayList.length > 1 &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight")
      ) {
        const next = clamp(replayIdx + (e.key === "ArrowRight" ? 1 : -1), replayList.length - 1);
        if (next !== replayIdx) void loadReplayAt(next);
      } else if (
        !selected &&
        image &&
        lens &&
        !drag.current &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === "c" || e.key === "C")
      ) {
        const picked = samplePixel(image, lens.x, lens.y);
        const value = e.shiftKey ? picked.rgb : picked.hex;
        void api
          .copyText(value)
          .then(() => setMessage(`已复制色值 ${value}（Shift+C 复制 RGB · Esc 退出）`))
          .catch((err) => setMessage("复制色值失败 · " + String(err)));
      } else if (key === bindings.ocr && !drag.current) {
        if (selected && box) void readText(box, shortcutDirect);
        else setInstant(!instant);
      } else if (!selected) return;
      else if (key === bindings.undo) setIndex(Math.max(0, index - 1));
      else if (key === bindings.redo) setIndex(Math.min(history.length, index + 1));
      else if (key === bindings.save) setSaveMenu((open) => !open);
      else if (key === bindings.copy || (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)))
        void perform("copy");
      else if (key === bindings.pin) void perform("pin");
      else if (toolChoice) {
        setSaveMenu(false);
        setTool(toolChoice[0]);
      } else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });

  // Hand off the active screenshot overlay (and any selected region) directly to screen recording.
  async function switchToRecord(region?: Box | null) {
    if (busy || replay) return;
    if (!native) {
      const detail = region && image
        ? {
            x: Math.round(left + region.x * ratio),
            y: Math.round(top + region.y * ratio),
            w: Math.round(region.width * ratio),
            h: Math.round(region.height * ratio),
          }
        : null;
      close();
      window.dispatchEvent(new CustomEvent("preview-record", { detail }));
      return;
    }
    setBusy(true);
    try {
      const initialBox = region
        ? {
            x: Math.round(region.x),
            y: Math.round(region.y),
            width: Math.round(region.width),
            height: Math.round(region.height),
          }
        : null;
      await invoke("record_from_shot", { initialBox });
    } catch (error) {
      setBusy(false);
      setMessage("无法切换到录屏 · " + String(error));
    }
  }

  // Prefer the nearest clear space, then keep all controls reachable on small screens.
  const crop = box && {
    left: left + box.x * ratio,
    top: top + box.y * ratio,
    width: box.width * ratio,
    height: box.height * ratio,
  };
  // Match the selection horizontally. For tiny crops keep a usable, screen-clamped toolbar.
  const minBarWidth = view.width >= 696 ? 680 : 384;
  const barWidth = Math.min(Math.max(crop?.width ?? 0, minBarWidth), Math.max(0, view.width - 16));
  const bottom = crop ? crop.top + crop.height : 0;
  const toolbarY =
    bottom + barHeight + 22 <= view.height
      ? bottom + 11
      : crop && crop.top > barHeight + 20
        ? crop.top - barHeight - 10
        : view.height - barHeight - 10;

  return (
    <div className="shot" role="dialog" aria-label="截图标注">
      {image && (
        <div
          className="shot-paper"
          ref={(el) => {
            if (el && el.firstChild !== image) el.replaceChildren(image);
          }}
          style={{ left, top, width: image.width * ratio, height: image.height * ratio }}
        />
      )}
      <div
        className="shot-input"
        style={selected ? crop : undefined}
        onPointerDown={start}
        onPointerMove={(e) => move(e)}
        onPointerUp={(e) => move(e, true)}
        onPointerLeave={() => { if (!drag.current) setLens(undefined); }}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget && selected && !typing && reading === undefined) {
            void perform("copy");
          }
        }}
        onLostPointerCapture={() => {
          setLens(undefined);
          if (drag.current?.base) setBox(drag.current.base);
          else if (drag.current?.selecting) setBox(undefined);
          drag.current = undefined;
          setLine(undefined);
        }}
      >
        {selected && crop && box && reading === undefined && !busy && (
          <>
            {edges.filter((edge) => {
              // Keep the center free for annotations on narrow text and single-line captures.
              if (edge.length === 2) return true;
              return (edge === "n" || edge === "s" ? crop.width : crop.height) >= 40;
            }).map((edge) => (
              <i key={edge} data-edge={edge} className="shot-grip" style={{
                cursor: edge + "-resize",
                left: edge.includes("w") ? 0 : edge.includes("e") ? "100%" : "50%",
                top: edge.includes("n") ? 0 : edge.includes("s") ? "100%" : "50%",
              }} />
            ))}
            <span data-edge="move" className="shot-dimensions"
              title="拖动移动选区 · 方向键微调 · Shift + 方向键调整大小 · 双击选区复制"
              style={{ top: crop.top > 36 ? -34 : 9, left: Math.min(0, view.width - crop.left - 126) }}>
              ⠿ {box.width} × {box.height}
            </span>
          </>
        )}
      </div>
      {image && lens && (!selected || drag.current?.edge) && (
        <Loupe image={image} point={lens} view={view}
          cursor={{ x: left + lens.x * ratio, y: top + lens.y * ratio }} />
      )}
      {crop && box && (
        <div className="shot-selection" style={crop}>
          {!selected && <span style={{ top: crop.top > 32 ? -30 : 5 }}>
            {box.width} × {box.height}
          </span>}
          {selected && <canvas ref={layer} />}
        </div>
      )}
      {typing && (
        <input
          autoFocus
          aria-label="输入标注文字"
          className="shot-text"
          ref={input}
          style={{
            left: clamp(left + typing.x * ratio, view.width - 185),
            top: clamp(top + typing.y * ratio, view.height - 42),
            color,
            fontSize: Math.max(15, textSize * 6 * ratio),
          }}
          placeholder="输入文字"
          onBlur={finishText}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              setTyping(undefined);
            }
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      )}
      {reading !== undefined && (
        <div className="shot-reading" role="dialog" aria-label="识别结果">
          <strong>识别结果</strong>
          <textarea
            autoFocus
            aria-label="识别文字"
            value={reading}
            spellCheck={false}
            onChange={(e) => setReading(e.target.value)}
            disabled={busy}
          />
          <AddressCopies text={reading} copy={copyReading} busy={busy} />
          <footer>
            <button disabled={busy} onClick={() => setReading(undefined)}>
              返回标注
            </button>
            <button className="shot-copy" disabled={busy || !reading.trim()} onClick={() => void copyReading()}>
              <Copy size={16} />
              复制文字
            </button>
          </footer>
        </div>
      )}
      {!box && (
        <div className="shot-hint">
          <b>
            {replay
              ? "30 秒回看 · 拖动框选或 ←/→ 切帧"
              : native
                ? "拖动框选 · 按 C 吸色"
                : "示例画面 · 拖动框选 · 按 C 吸色"}
          </b>
          <button
            aria-pressed={instant}
            title={"框选后自动识别并复制 · " + labelKey(bindings.ocr)}
            onClick={() => setInstant(!instant)}
          >
            <TextSelect size={17} />
            {instant ? "松手复制文字" : "框选识字"}
          </button>
          {!replay && (
            <button
              title="切换到屏幕录制（支持区域 / 全屏、MP4 与 GIF）"
              onClick={() => void switchToRecord(null)}
            >
              <Video size={16} />
              录屏
            </button>
          )}
          {!native && (
            <>
              <label>
                <ImagePlus size={16} />
                选图片
                <input
                  hidden
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      fromImage(f)
                        .then(setImage)
                        .catch(() => setMessage("无法打开图片"));
                  }}
                />
              </label>
              {typeof navigator.mediaDevices?.getDisplayMedia === "function" && (
                <button
                  onClick={() =>
                    sharedFrame()
                      .then(setImage)
                      .catch(() => setMessage("未获取共享画面"))
                  }
                >
                  <Monitor size={16} />
                  截屏
                </button>
              )}
            </>
          )}
          <button
            disabled={!image}
            onClick={() => {
              if (!image) return;
              const all = { x: 0, y: 0, width: image.width, height: image.height };
              setBox(all);
              if (instant) void readText(all, true);
            }}
          >
            全选
          </button>
          <button title="取消截图 (Esc)" onClick={close}>
            <X size={17} />
          </button>
        </div>
      )}
      {selected && crop && reading === undefined && !busy && (
        <div
          ref={menu}
          className="shot-menu"
          style={{
            top: Math.max(6, toolbarY),
            width: barWidth,
            left: 8 + clamp(crop.left + (crop.width - barWidth) / 2 - 8, view.width - barWidth - 16),
          }}
        >
          <div className="shot-tools" role="toolbar" aria-label="标注工具">
            {tools.map(([id, name, Icon]) => (
              <button
                key={id}
                title={name + " · " + labelKey(bindings[id])}
                aria-label={name}
                aria-pressed={!saveMenu && tool === id}
                onClick={() => {
                  setSaveMenu(false);
                  setTool(id);
                }}
              >
                <Icon size={18} />
              </button>
            ))}
            <i />
            <button
              aria-label="撤销"
              title={"撤销 · " + labelKey(bindings.undo)}
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              <Undo2 size={17} />
            </button>
            <button
              aria-label="重做"
              title={"重做 · " + labelKey(bindings.redo)}
              disabled={index === history.length}
              onClick={() => setIndex(index + 1)}
            >
              <Redo2 size={17} />
            </button>
            <button title="重新框选" onClick={reset}>
              <Scan size={17} />
            </button>
          </div>
          <div className="shot-actions" role="toolbar" aria-label="截图操作">
            {ocrActions.map(([direct, label, hint, Icon]) => (
              <button
                key={label}
                className="shot-ocr"
                aria-label={label}
                title={hint + (direct === shortcutDirect ? " · " + labelKey(bindings.ocr) : "")}
                onClick={() => box && readText(box, direct)}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
            <button
              aria-label="钉图"
              title={"钉图 · " + labelKey(bindings.pin)}
              disabled={busy}
              onClick={() => perform("pin")}
            >
              <Pin size={16} />
              钉图
            </button>
            <button
              aria-label="保存截图"
              aria-pressed={saveMenu}
              title={"保存截图（可选随手口袋或本地 PNG） · " + labelKey(bindings.save)}
              disabled={busy}
              onClick={() => setSaveMenu((open) => !open)}
            >
              <Download size={17} />
            </button>
            <button
              className="shot-copy"
              aria-label="复制截图"
              title={"复制截图 · " + labelKey(bindings.copy)}
              disabled={busy}
              onClick={() => perform("copy")}
            >
              <Copy size={16} />
              复制
            </button>
            <button title="关闭截图 (Esc)" onClick={close}>
              <X size={17} />
            </button>
          </div>
          {saveMenu ? (
            <div className="shot-palette shot-save-bar">
              <div className="shot-save-choices" role="group" aria-label="选择保存方式">
                <strong>保存到</strong>
                <button
                  type="button"
                  className="shot-save-opt primary"
                  disabled={busy}
                  title="暂存到随手口袋，可随时拖出或发往 VDI，应用退出后自动清理临时文件"
                  onClick={() => void perform("pocket")}
                >
                  <Briefcase size={14} />
                  随手口袋（临时暂存）
                </button>
                <button
                  type="button"
                  className="shot-save-opt"
                  disabled={busy}
                  title="选择本地目录保存为 PNG 图片"
                  onClick={() => void perform("save")}
                >
                  <Download size={14} />
                  存为本地 PNG…
                </button>
                <button
                  type="button"
                  className="shot-save-cancel"
                  disabled={busy}
                  onClick={() => setSaveMenu(false)}
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="shot-palette">
                <strong>{tools.find(([id]) => id === tool)?.[1]}</strong>
                {tool === "mask" ? (
                  <span>拖动方框，用纯色遮住内容</span>
                ) : (
                  <>
                    {colors.map(([name, hex]) => (
                      <button
                        key={hex}
                        title={name}
                        aria-pressed={color === hex}
                        onClick={() => setColor(hex)}
                      >
                        <b style={{ background: hex }} />
                      </button>
                    ))}
                    {tool !== "highlight" && (
                      <>
                        <i />
                        {[2, 3, 5].map((n, i) => (
                          <button
                            key={n}
                            title={["细", "中", "粗"][i]}
                            aria-pressed={weight === n}
                            onClick={() => setWeight(n)}
                          >
                            <b style={{ width: n * 2 + 1, height: n * 2 + 1 }} />
                          </button>
                        ))}
                      </>
                    )}
                  </>
                )}
              </div>
              <div className="shot-extras" role="toolbar" aria-label="更多截图操作">
                <button title="将选区和标注加入本次问题报告" onClick={() => perform("report")}>
                  <FilePlus2 size={15} />报告
                </button>
                <button title="读取二维码" onClick={() => extra("qr")}><QrCode size={15} />二维码</button>
                <button title="提取表格" onClick={() => extra("table")}><Table2 size={15} />表格</button>
                <button title="遮挡敏感行" onClick={() => extra("mask")}><EyeOff size={15} />脱敏</button>
                {!replay && (
                  <button title="录制当前框选区域（支持 MP4 与 GIF）" onClick={() => void switchToRecord(box)}>
                    <Video size={15} />录屏
                  </button>
                )}
                {isTauriEnv() && (
                  <button title="点击后在 3 秒内手动向下滚动，保留约半屏重叠" onClick={() => extra("scroll")}>
                    <ChevronsDown size={15} />接长图<span className="shot-scroll-tip">· 3 秒内下滚</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {replay && !box && replayList.length > 0 && (
        <div className="shot-replay-bar" role="toolbar" aria-label="30 秒回看时间轴">
          {replayList.map((item, idx) => {
            const latest = replayList[replayList.length - 1].capturedAt;
            const ago = Math.max(0, latest - item.capturedAt);
            const clock = new Date(item.capturedAt * 1000).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });
            return (
              <button
                key={item.id}
                aria-pressed={idx === replayIdx}
                title={`切换到 ${clock}`}
                onClick={() => void loadReplayAt(idx)}
              >
                {ago === 0 ? "刚刚" : `-${ago}s`}
              </button>
            );
          })}
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
