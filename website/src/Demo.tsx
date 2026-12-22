import { PocketOrbit, usePocketCatch } from "../../assets/PocketOrbit";
import { useCopyFeedback } from "../../assets/useCopyFeedback";
import { PartnerScene } from "../../assets/PartnerScene";
import { CompanionFace } from "../../assets/CompanionFace";
import { dockShapes } from "../../assets/Greeter";
import { useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Briefcase,
  Check,
  ChevronsRight,
  Clipboard,
  Columns2,
  Copy,
  FileImage,
  FileText,
  FolderOpen,
  Globe,
  MessageSquareText,
  Paperclip,
  Pipette,
  Receipt,
  Rewind,
  Scissors,
  Search,
  Send,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";

type DemoMode = "lookup" | "capture" | "pocket";
type ContextId = "dev" | "chat" | "browser" | "vdi";
type CaptureLab = "diff" | "replay" | "picker";
type DiffView = "curtain" | "onion" | "diff";

const contexts: Record<
  ContextId,
  { app: string; label: string; hint: string; priority: string[] }
> = {
  dev: { app: "VS Code", label: "编程模式", hint: "命令与地址优先", priority: ["命令", "IP"] },
  chat: { app: "微信", label: "沟通模式", hint: "话术与开票优先", priority: ["话术", "常用"] },
  browser: { app: "Chrome", label: "浏览模式", hint: "网址与开票优先", priority: ["网址", "常用"] },
  vdi: { app: "ToDesk", label: "远程模式", hint: "地址与投递优先", priority: ["IP", "命令"] },
};

const items = [
  {
    title: "查看最近 100 行日志",
    value: "tail -n 100 /var/log/at-hand.log",
    type: "命令",
    icon: Terminal,
    keywords: "rz log cmd",
  },
  {
    title: "测试环境网关",
    value: "10.20.12.13:8080",
    type: "IP",
    icon: Globe,
    keywords: "ip 端口 gateway",
  },
  {
    title: "客户报价回复",
    value: "您好，已收到需求，今天下班前会发您详细报价。",
    type: "话术",
    icon: MessageSquareText,
    keywords: "bj huashu hs 报价",
  },
  {
    title: "公司开票信息",
    value: "名称：山谷设计工作室 · 税号：91XXXXXXXXXXXXXXXX",
    type: "常用",
    icon: Receipt,
    keywords: "kp kaipiao 税号 开票",
  },
  {
    title: "品牌设计素材库",
    value: "https://example.com/brand",
    type: "网址",
    icon: Globe,
    keywords: "sc sucai url",
  },
  {
    title: "增值税发票.png",
    value: "离线 OCR · 住宿费 ¥ 1,280.00",
    type: "OCR",
    icon: FileImage,
    keywords: "fp fapiao 1280 截图",
  },
  {
    title: "周四 14:30，三楼山茶会议室",
    value: "周四 14:30，三楼山茶会议室",
    type: "剪贴板",
    icon: Clipboard,
    keywords: "会议 时间 地点",
  },
];

const replayFrames = [
  { ago: "-9s", clock: "00:14:06", state: "normal", note: "正在提交接口配置…" },
  {
    ago: "-6s",
    clock: "00:14:09",
    state: "error",
    note: "ECONNREFUSED 10.20.12.13:8080 · 鉴权超时",
  },
  { ago: "-3s", clock: "00:14:12", state: "fading", note: "报错 Toast 已自动消失" },
  { ago: "刚刚", clock: "00:14:15", state: "normal", note: "桌面恢复常态" },
] as const;

const swatches = [
  { name: "星环青辉", hex: "#51F9EC", rgb: "rgb(81, 249, 236)" },
  { name: "电光主蓝", hex: "#3B82F6", rgb: "rgb(59, 130, 246)" },
  { name: "量子紫罗", hex: "#A78BFA", rgb: "rgb(167, 139, 250)" },
  { name: "差异洋红", hex: "#FF2D78", rgb: "rgb(255, 45, 120)" },
  { name: "口袋琥珀", hex: "#F59E0B", rgb: "rgb(245, 158, 11)" },
];

const pocketSamples = [
  { name: "微信截图-报错1.png", path: "/Users/demo/WeChat/微信截图-报错1.png", image: true },
  { name: "微信截图-报错2.png", path: "/Users/demo/WeChat/微信截图-报错2.png", image: true },
  { name: "接口联调文档.pdf", path: "/Users/demo/WeChat/接口联调文档.pdf", image: false },
  { name: "线上网关日志.log", path: "/Users/demo/Desktop/线上网关日志.log", image: false },
];

export function Demo({
  shape,
}: {
  shape: keyof typeof dockShapes;
}) {
  const [rest, setRest] = useState(false);
  const [drag, setDrag] = useState(false);
  const [mode, setMode] = useState<DemoMode>("lookup");

  const demo = useRef<HTMLDivElement>(null);
  const copyFeedback = useCopyFeedback(demo, shape, rest ? "rest" : mode);
  const [ctxId, setCtxId] = useState<ContextId>("dev");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const [lab, setLab] = useState<CaptureLab>("diff");
  const [diffView, setDiffView] = useState<DiffView>("curtain");
  const [split, setSplit] = useState(52);
  const [onion, setOnion] = useState(52);
  const [replayIdx, setReplayIdx] = useState(1);
  const [picked, setPicked] = useState(swatches[0]);

  const [pocket, setPocket] = useState<string[]>([
    "/Users/demo/WeChat/微信截图-报错1.png",
    "/Users/demo/WeChat/微信截图-报错2.png",
  ]);
  const [pocketNote, setPocketNote] = useState("");
  const caught = usePocketCatch(pocket.length);
  const [hoverDrop, setHoverDrop] = useState(false);
  const dragItem = useRef("");

  const ctx = contexts[ctxId];
  const sortedItems = [...items]
    .filter((item) =>
      [item.title, item.value, item.keywords, item.type]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => {
      if (query.trim()) return 0;
      const ra = ctx.priority.indexOf(a.type);
      const rb = ctx.priority.indexOf(b.type);
      return (ra === -1 ? 9 : ra) - (rb === -1 ? 9 : rb);
    })
    .slice(0, 4);

  const pocketImages = pocket.filter((p) => /\.(png|jpe?g|webp|heic)$/i.test(p));

  async function copy(value: string, label = "已复制") {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      setStatus("无法访问剪贴板");
      setPocketNote("无法访问剪贴板");
      return;
    }
    copyFeedback();
    setStatus(`${label} · ${value.slice(0, 28)}`);
    setPocketNote(`${label} · ${value.slice(0, 28)}`);
  }

  // Apply a batch in one update so the demo and the companion keep the same selection scope.
  function removeFromPocket(paths: string[]) {
    setPocket(items => items.filter(item => !paths.includes(item)));
    setPocketNote("");
  }

  function catchToPocket(paths: string[], keepRest = false) {
    if (!paths.length) return;
    const next = Array.from(new Set([...pocket, ...paths])).slice(0, 10);
    const added = next.length - pocket.length;
    setPocket(next);
    if (!keepRest) {
      setRest(false);
      setMode("pocket");
    }
    setPocketNote(
      added > 0 ? `灵宠已叼住 +${added} 个文件（${next.length}/10）` : pocket.length >= 10 ? "口袋已满" : "文件已在口袋中",
    );
  }

  if (rest) {
    return (
      <div className="demo-rest" id="demo" data-companion={shape}>
        <div className="rest-desktop">
          <div className="rest-hint">
            <span className="rest-tag">桌边静默态 · 零打扰</span>
            <p>
              把文件拖到右侧的 <strong>{dockShapes[shape].name}</strong> 身上。悬停在黄色数字上，查看最近暂存的三项。
              点击文件名可在桌面版定位原文件，网页试玩会复制演示路径。点击「随手口袋」查看全部。
            </p>
            <div className="rest-quick-drops">
              {pocketSamples.slice(0, 3).map((f) => (
                <button
                  key={f.path}
                  disabled={pocket.includes(f.path)}
                  onClick={() => catchToPocket([f.path], true)}
                >
                  + 模拟扔给灵宠：{f.name}
                </button>
              ))}
            </div>
          </div>
          <div className="rest-island" data-facing="left"
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(e.dataTransfer.types.includes("Files"));
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (e.dataTransfer.files.length) {
                catchToPocket(
                  Array.from(e.dataTransfer.files, (f) => `/Users/demo/Drop/${f.name}`),
                  true,
                );
              }
            }}
          >
            <button
              className="island"
              data-side="right"
              data-shape={shape}
              data-drag={drag}
              data-caught={caught}
              onClick={() => setRest(false)}
              aria-label="打开手边"
            >
              <span className="island-face">
                <CompanionFace shape={shape} drag={drag} caught={caught} loaded={pocket.length > 0}/>
              </span>
            </button>
            {pocket.length > 0 && (
              <PocketOrbit count={pocket.length} recent={pocket.slice().reverse()}
                remove={async (paths) => removeFromPocket(paths)}
                copy={(path) => navigator.clipboard.writeText(path)}
                open={() => { setMode("pocket"); setRest(false); }}/>
            )}
          </div>
        </div>
      </div>
    );
  }

  const currentReplay = replayFrames[replayIdx];

  return (
    <div className="demo-shell" id="demo" data-companion={shape}>
      <div
        ref={demo}
        className="demo"
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
          if (mode === "lookup" && query) {
            setQuery("");
            setActive(0);
          } else {
            setRest(true);
          }
        }}
      >
        <div className="demo-head">
          <div className="demo-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <span data-copy-face><CompanionFace shape={shape} caught={caught}/></span>
          <strong>手边</strong>
          <span className="hud-chip">LOCAL · OFFLINE</span>
          <button
            className="hud-collapse"
            onClick={() => setRest(true)}
            title="收起到右侧看灵宠叼住文件"
            aria-label="收起演示"
          >
            收起挂边 <ChevronsRight size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="demo-tabs" role="tablist" aria-label="切换体验场景">
          <button
            role="tab"
            aria-selected={mode === "lookup"}
            aria-pressed={mode === "lookup"}
            onClick={() => {
              setMode("lookup");
              setStatus("");
            }}
          >
            <Sparkles size={14} /> <span>速查</span>
          </button>
          <button
            role="tab"
            aria-selected={mode === "capture"}
            aria-pressed={mode === "capture"}
            onClick={() => {
              setMode("capture");
              setStatus("");
            }}
          >
            <Scissors size={14} /> <span>截图与回看</span>
          </button>
          <button
            role="tab"
            aria-selected={mode === "pocket"}
            aria-pressed={mode === "pocket"}
            onClick={() => {
              setMode("pocket");
              setStatus("");
            }}
          >
            <Briefcase size={14} /> <span>随手口袋</span>
            {pocket.length > 0 && <em className="tab-pill">{pocket.length}/10</em>}
          </button>
        </div>

        {mode === "lookup" && (
          <>
            <div className="demo-ctx-bar" role="group" aria-label="模拟当前前台软件">
              <span className="demo-ctx-label">模拟前台应用</span>
              {(Object.keys(contexts) as ContextId[]).map((id) => (
                <button
                  key={id}
                  aria-pressed={ctxId === id}
                  onClick={() => {
                    setCtxId(id);
                    setActive(0);
                    setStatus("");
                  }}
                >
                  {contexts[id].app}
                </button>
              ))}
            </div>

            <div className="demo-ctx-banner">
              <Sparkles size={13} />
              <span>
                ACTIVE_CONTEXT: <strong>{ctx.app}</strong> → {ctx.label}（{ctx.hint}）
              </span>
              {ctxId === "vdi" && (
                <button className="mini-link" onClick={() => setMode("pocket")}>
                  打开口袋/VDI →
                </button>
              )}
            </div>

            <div className="hud-search">
              <Search size={17} />
              <input
                aria-label="搜索示例内容"
                ref={input}
                placeholder="搜开票、日志、OCR 发票或点上方切换软件…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                  setStatus("");
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter" && sortedItems[active]) {
                    void copy(sortedItems[active].value);
                  }
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((i) =>
                      Math.max(
                        0,
                        Math.min(sortedItems.length - 1, i + (e.key === "ArrowUp" ? -1 : 1)),
                      ),
                    );
                  }
                }}
              />
              {query ? (
                <button
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery("");
                    setActive(0);
                  }}
                >
                  <X size={15} />
                </button>
              ) : (
                <kbd>↵ 复制</kbd>
              )}
            </div>

            <div className="matches">
              {sortedItems.map(({ title, value, type, icon: Icon }, i) => {
                const boosted = !query.trim() && ctx.priority.includes(type);
                return (
                  <button
                    key={title}
                    aria-pressed={i === active}
                    className="match"
                    onClick={() => {
                      setActive(i);
                      setStatus("");
                    }}
                    onDoubleClick={() => void copy(value)}
                  >
                    <span className="glyph">
                      <Icon size={15} />
                    </span>
                    <span className="item">
                      <b>
                        {title}
                        {boosted && <i className="boost-tag">场景置顶</i>}
                      </b>
                      <small>{value}</small>
                    </span>
                    <span className="match-type">{type}</span>
                  </button>
                );
              })}
              {!sortedItems.length && (
                <button className="clear" onClick={() => setQuery("")}>
                  无匹配示例，点击清空搜索
                </button>
              )}
            </div>

            <div className="demo-bottom">
              <span role="status">
                {status || (
                  <>
                    <ArrowUp size={13} />
                    <ArrowDown size={13} /> 选择条目 · 回车直接复制
                  </>
                )}
              </span>
              {sortedItems[active] && (
                <button
                  className="hud-primary"
                  onClick={() => void copy(sortedItems[active].value)}
                >
                  {status.startsWith("已") ? <Check size={14} /> : <Copy size={14} />} 复制选中
                </button>
              )}
            </div>
          </>
        )}

        {mode === "capture" && (
          <>
            <div className="demo-subtabs" role="group" aria-label="截屏实验室功能">
              <button aria-pressed={lab === "diff"} onClick={() => setLab("diff")}>
                <Columns2 size={14} /> 两张钉图 Diff
              </button>
              <button aria-pressed={lab === "replay"} onClick={() => setLab("replay")}>
                <Rewind size={14} /> 30 秒报错回看
              </button>
              <button aria-pressed={lab === "picker"} onClick={() => setLab("picker")}>
                <Pipette size={14} /> 放大镜吸色
              </button>
            </div>

            {lab === "diff" && (
              <div className="lab-stage">
                <div className="lab-diff-canvas">
                  <div className="mock-card mock-before">
                    <div className="mock-col">
                      <span className="mock-pill">PIN_A · 改版前</span>
                      <strong>网关发布控制台</strong>
                      <span className="mock-btn-old">部署到灰度</span>
                    </div>
                    <div className="mock-metrics">
                      <span className="mock-stat-label">P95 延迟</span>
                      <div className="mock-price">128 ms</div>
                      <span className="mock-ver">BUILD v0.1.9</span>
                    </div>
                  </div>
                  {diffView !== "diff" && (
                    <div
                      className="mock-card mock-after"
                      style={
                        diffView === "curtain"
                          ? { clipPath: `inset(0 0 0 ${split}%)` }
                          : { opacity: onion / 100 }
                      }
                    >
                      <div className="mock-col">
                        <span className="mock-pill after">PIN_B · 改版后</span>
                        <strong>网关发布控制台 · 加速已开</strong>
                        <span className="mock-btn-new">立即全量发布</span>
                      </div>
                      <div className="mock-metrics">
                        <span className="mock-stat-label after">P95 延迟 ↓67%</span>
                        <div className="mock-price after">42 ms</div>
                        <span className="mock-ver after">BUILD v0.2.1</span>
                      </div>
                    </div>
                  )}
                  {diffView === "curtain" && (
                    <div className="lab-curtain-line" style={{ left: `${split}%` }}>
                      <span>⇄</span>
                    </div>
                  )}
                  {diffView === "diff" && (
                    <div className="mock-card mock-diff">
                      <div className="mock-col">
                        <span className="mock-pill diff">PIXEL_DIFF · 差异 6.4%</span>
                        <strong>
                          网关发布控制台 <mark>· 加速已开</mark>
                        </strong>
                        <span className="mock-btn-diff">立即全量发布</span>
                      </div>
                      <div className="mock-metrics">
                        <span className="mock-stat-label">变更像素高亮</span>
                        <div className="mock-price">
                          <mark>42 ms</mark>
                        </div>
                        <span className="mock-ver">
                          <mark>v0.2.1</mark>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
                <div className="lab-controls">
                  <div className="lab-modes">
                    {(
                      [
                        ["curtain", "卷帘"],
                        ["onion", "叠图"],
                        ["diff", "像素差异"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        aria-pressed={diffView === id}
                        onClick={() => setDiffView(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {diffView === "curtain" && (
                    <label className="lab-slider">
                      卷帘 {split}%
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={split}
                        onChange={(e) => setSplit(Number(e.target.value))}
                      />
                    </label>
                  )}
                  {diffView === "onion" && (
                    <label className="lab-slider">
                      叠图 {onion}%
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={onion}
                        onChange={(e) => setOnion(Number(e.target.value))}
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            {lab === "replay" && (
              <div className="lab-stage">
                <div className="lab-replay-screen" data-state={currentReplay.state}>
                  <div className="lab-replay-top">
                    <span>RING_BUFFER · {currentReplay.clock}</span>
                    <span>纯内存 · ≤ 18 MiB · 不落盘</span>
                  </div>
                  <div className="lab-replay-body">
                    {currentReplay.state === "error" ? (
                      <div className="flash-toast">
                        <strong>⚠ 6 秒前闪过的报错已找回</strong>
                        <code>{currentReplay.note}</code>
                        <button
                          className="hud-primary"
                          onClick={() => void copy(currentReplay.note, "已离线提字")}
                        >
                          <Copy size={13} /> 框选提字复制
                        </button>
                      </div>
                    ) : (
                      <p className="lab-replay-calm">{currentReplay.note}</p>
                    )}
                  </div>
                </div>
                <div className="lab-timeline" role="group" aria-label="30 秒回看时间轴">
                  {replayFrames.map((f, idx) => (
                    <button
                      key={f.ago}
                      aria-pressed={idx === replayIdx}
                      data-alert={f.state === "error"}
                      onClick={() => setReplayIdx(idx)}
                    >
                      {f.ago}
                      {f.state === "error" && <i />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {lab === "picker" && (
              <div className="lab-stage">
                <div className="lab-picker-grid">
                  {swatches.map((sw) => (
                    <button
                      key={sw.hex}
                      className="lab-swatch-card"
                      aria-pressed={picked.hex === sw.hex}
                      onMouseEnter={() => setPicked(sw)}
                      onClick={() => {
                        setPicked(sw);
                        void copy(sw.hex, "已吸色");
                      }}
                    >
                      <span style={{ background: sw.hex }} />
                      <b>{sw.name}</b>
                      <small>{sw.hex}</small>
                    </button>
                  ))}
                </div>
                <div className="lab-loupe-readout">
                  <i style={{ background: picked.hex }} />
                  <strong>{picked.hex}</strong>
                  <span>{picked.rgb}</span>
                  <button
                    className="hud-primary"
                    onClick={() => void copy(picked.hex, "已复制色值")}
                  >
                    按 C 复制 HEX
                  </button>
                </div>
              </div>
            )}

            <div className="demo-bottom">
              <span role="status">
                {status ||
                  (lab === "diff"
                    ? "拖动卷帘或切换「像素差异」查看变更百分比"
                    : lab === "replay"
                      ? "点「-6s」红点帧抓回刚才一闪而过的报错"
                      : "悬停或点击色块，实机截图时按 C 即复制 HEX")}
              </span>
              <button className="hud-ghost" onClick={() => setMode("pocket")}>
                试玩随手口袋 →
              </button>
            </div>
          </>
        )}

        {mode === "pocket" && (
          <>
            <div className="demo-delivery">
              <section aria-label="微信 / 桌面示例文件">
                <strong>
                  <FolderOpen size={14} /> 微信 / 桌面文件（点选或拖入）
                </strong>
                {pocketSamples.map(({ name, path, image }) => {
                  const staged = pocket.includes(path);
                  return (
                    <button
                      key={path}
                      draggable
                      disabled={staged}
                      onDragStart={(e) => {
                        dragItem.current = path;
                        e.dataTransfer.setData("text/plain", path);
                      }}
                      onDragEnd={() => {
                        dragItem.current = "";
                        setHoverDrop(false);
                      }}
                      onClick={() => catchToPocket([path])}
                    >
                      {image ? <FileImage size={14} /> : <FileText size={14} />}
                      <span>{name}</span>
                    </button>
                  );
                })}
              </section>
              <section
                aria-label="灵宠叼住的口袋"
                data-over={hoverDrop}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragItem.current || e.dataTransfer.types.includes("Files")) setHoverDrop(true);
                }}
                onDragLeave={(e) => {
                  if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
                    setHoverDrop(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setHoverDrop(false);
                  catchToPocket(
                    dragItem.current
                      ? [dragItem.current]
                      : Array.from(e.dataTransfer.files, (f) => `/Users/demo/Drop/${f.name}`),
                  );
                  dragItem.current = "";
                }}
              >
                <strong>
                  <Paperclip size={14} /> 灵宠已叼住（{pocket.length}/10 · 可配置）
                </strong>
                {(!pocket.length || hoverDrop) && (
                  <p className="demo-receiver">
                    <PartnerScene shape={shape} incoming={hoverDrop} />
                    {hoverDrop ? (pocket.length >= 10 ? "口袋已满，请先移出文件" : "松手加入口袋") : "把文件拖到灵宠身上"}
                    <br />
                    一键复制路径或拼图
                  </p>
                )}
                {!hoverDrop && pocket.map((path) => {
                  const name = path.split("/").pop() || path;
                  return (
                    <div className="demo-pocket-row" key={path}>
                      <span title={path}>{name}</span>
                      <button onClick={() => void copy(path, "已复制路径")}>复制路径</button>
                      <button
                        aria-label={`移出 ${name}`}
                        onClick={() => removeFromPocket([path])}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </section>
            </div>
            <div className="demo-pocket-ops">
              <button
                className="hud-primary"
                disabled={!pocket.length}
                onClick={() => void copy(pocket.join("\n"), `已复制 ${pocket.length} 条路径`)}
              >
                <Copy size={13} /> 复制全部路径
              </button>
              <button
                disabled={pocketImages.length < 2}
                onClick={() =>
                  setPocketNote(`已合成纵拼长图：手边口袋-拼图.png（${pocketImages.length} 张）`)
                }
              >
                纵拼长图 ({pocketImages.length})
              </button>
              <button
                disabled={!pocket.length}
                onClick={() =>
                  setPocketNote(`已打包：手边口袋-20261218.zip（${pocket.length} 项）`)
                }
              >
                打包 ZIP
              </button>
              <button
                disabled={!pocket.length}
                onClick={() => setPocketNote(`已投递 ${pocket.length} 项至 VDI-Inbox`)}
              >
                <Send size={13} /> 投 VDI
              </button>
              <button onClick={() => setRest(true)}>收起看灵宠叼着它</button>
            </div>
            <div className="demo-bottom">
              <span role="status">
                {pocketNote || "点「收起挂边」体验文件直接挂在悬浮灵宠身上的静默态"}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
