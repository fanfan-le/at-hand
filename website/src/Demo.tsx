import { Greeter, dockShapes } from "../../assets/Greeter";
import { useState, useRef } from "react";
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
  dev: {
    app: "VS Code",
    label: "编程模式",
    hint: "命令与地址优先",
    priority: ["命令", "IP"],
  },
  chat: {
    app: "微信",
    label: "沟通模式",
    hint: "话术与开票优先",
    priority: ["话术", "常用"],
  },
  browser: {
    app: "Chrome",
    label: "浏览模式",
    hint: "网址与开票优先",
    priority: ["网址", "常用"],
  },
  vdi: {
    app: "ToDesk",
    label: "远程模式",
    hint: "地址与投递优先",
    priority: ["IP", "命令"],
  },
};

const items = [
  {
    title: "查看最近 100 行日志",
    value: "tail -n 100 app.log",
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
    title: "周四 14:30，三楼山茶会议室",
    value: "周四 14:30，三楼山茶会议室",
    type: "剪贴板",
    icon: Clipboard,
    keywords: "会议 时间 地点",
  },
  {
    title: "增值税发票.png",
    value: "OCR 识别 · 住宿费 ¥ 1,280.00",
    type: "OCR",
    icon: FileImage,
    keywords: "fp fapiao 1280 截图",
  },
];

const replayFrames = [
  { ago: "-9s", clock: "22:48:06", state: "normal", note: "正在提交接口配置…" },
  {
    ago: "-6s",
    clock: "22:48:09",
    state: "error",
    note: "ECONNREFUSED 10.20.12.13:8080 · 鉴权超时",
  },
  { ago: "-3s", clock: "22:48:12", state: "fading", note: "弹窗已自动消失" },
  { ago: "刚刚", clock: "22:48:15", state: "normal", note: "页面恢复空白状态" },
] as const;

const swatches = [
  { name: "晴空主蓝", hex: "#1269DE", rgb: "rgb(18, 105, 222)" },
  { name: "机械青辉", hex: "#51F9EC", rgb: "rgb(81, 249, 236)" },
  { name: "暖阳琥珀", hex: "#FFAD17", rgb: "rgb(255, 173, 23)" },
  { name: "告警洋红", hex: "#FF2D78", rgb: "rgb(255, 45, 120)" },
  { name: "深海合金", hex: "#14213C", rgb: "rgb(20, 33, 60)" },
];

const pocketSamples = [
  { name: "报错截图-1.png", image: true },
  { name: "报错截图-2.png", image: true },
  { name: "春季展览提案.pdf", image: false },
  { name: "网关排查日志.log", image: false },
];

// Client-only interactive playground showcasing v0.2.0 core workflows without uploading any data.
export function Demo({
  shape,
}: {
  /** Selected companion shared with the interactive gallery. */ shape: keyof typeof dockShapes;
}) {
  const [rest, setRest] = useState(false);
  const [drag, setDrag] = useState(false);
  const [mode, setMode] = useState<DemoMode>("lookup");

  // Lookup + Context state
  const [ctxId, setCtxId] = useState<ContextId>("dev");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);

  // Capture lab state
  const [lab, setLab] = useState<CaptureLab>("diff");
  const [diffView, setDiffView] = useState<DiffView>("curtain");
  const [split, setSplit] = useState(52);
  const [onion, setOnion] = useState(50);
  const [replayIdx, setReplayIdx] = useState(1);
  const [picked, setPicked] = useState(swatches[0]);

  // Pocket + VDI state
  const [pocket, setPocket] = useState<string[]>(["报错截图-1.png", "报错截图-2.png"]);
  const [pocketNote, setPocketNote] = useState("");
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

  const pocketImages = pocket.filter((name) => /\.(png|jpe?g|webp|heic)$/i.test(name));

  async function copy(value: string, label = "已复制") {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label}：${value.slice(0, 26)}`);
    } catch {
      setStatus(`${label}：${value.slice(0, 26)}`);
    }
  }

  function addPocket(names: string[]) {
    setRest(false);
    setMode("pocket");
    setPocket((prev) => Array.from(new Set([...prev, ...names])));
    setPocketNote(`已收入口袋（共 ${Array.from(new Set([...pocket, ...names])).length} 项）`);
  }

  if (rest) {
    return (
      <div className="demo-rest" id="demo">
        <button
          className="island"
          data-side="right"
          data-shape={shape}
          data-drag={drag}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(e.dataTransfer.types.includes("Files"));
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (e.dataTransfer.files.length) {
              addPocket(Array.from(e.dataTransfer.files, (f) => f.name));
            }
          }}
          onClick={() => setRest(false)}
          aria-label="打开手边"
        >
          {pocket.length > 0 && !drag && (
            <span className="demo-badge" aria-hidden="true">
              {pocket.length}
            </span>
          )}
          <span className="island-face">
            <Greeter shape={drag ? "courier" : shape} />
          </span>
        </button>
        <p>
          点右侧的 <strong>{dockShapes[shape].name}</strong> 展开，或把文件拖到它身上放进随手口袋
        </p>
      </div>
    );
  }

  const currentReplay = replayFrames[replayIdx];

  return (
    <>
      <div
        className="demo"
        data-companion={shape}
        id="demo"
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
          if (mode === "lookup" && query) {
            setQuery("");
            setActive(0);
          } else {
            setRest(true);
          }
        }}
        onPointerMove={(event) => {
          if (
            event.pointerType !== "mouse" ||
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
          )
            return;
          const card = event.currentTarget;
          const bounds = card.getBoundingClientRect();
          card.style.setProperty("--shine-x", event.clientX - bounds.left + "px");
          card.style.setProperty("--shine-y", event.clientY - bounds.top + "px");
        }}
      >
        <div className="demo-head">
          <Greeter shape={shape} />
          <strong>手边 · At Hand</strong>
          <span className="local">纯离线互动演示</span>
          <button
            className="dock-close"
            onClick={() => setRest(true)}
            title="收起到右侧 (Esc)"
            aria-label="收起演示"
          >
            收起 <ChevronsRight size={16} aria-hidden="true" />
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
            <Sparkles size={14} /> 上下文速查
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
            <Scissors size={14} /> 截屏 · Diff · 回看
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
            <Briefcase size={14} /> 随手口袋 &amp; VDI
            {pocket.length > 0 && <em className="tab-pill">{pocket.length}</em>}
          </button>
        </div>

        {mode === "lookup" && (
          <>
            <div className="demo-ctx-bar" role="group" aria-label="模拟当前前台软件">
              <span className="demo-ctx-label">模拟前台软件：</span>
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
                当前：{ctx.app} · <strong>{ctx.label}</strong>（{ctx.hint}）
              </span>
              {ctxId === "vdi" && (
                <button className="mini-link" onClick={() => setMode("pocket")}>
                  去投递 VDI →
                </button>
              )}
            </div>

            <div className="demo-search glass-search">
              <Search size={18} />
              <input
                aria-label="搜索示例内容"
                ref={input}
                placeholder="搜开票、日志、OCR 发票或按上方切换前台软件…"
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
              {query && (
                <button
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery("");
                    setActive(0);
                  }}
                >
                  <X size={16} />
                </button>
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
                      <Icon size={16} />
                    </span>
                    <span className="item">
                      <b>
                        {title}
                        {boosted && <i className="boost-tag">场景置顶</i>}
                      </b>
                      <small>{value}</small>
                    </span>
                    <span>{type}</span>
                  </button>
                );
              })}
              {!sortedItems.length && (
                <button className="clear" onClick={() => setQuery("")}>
                  示例中没有匹配项，点击清空搜索
                </button>
              )}
            </div>

            <div className="demo-bottom">
              <span role="status">
                {status || (
                  <>
                    <ArrowUp size={13} />
                    <ArrowDown size={13} /> 切换结果 · 回车复制
                  </>
                )}
              </span>
              {sortedItems[active] && (
                <button
                  className="primary-glass"
                  onClick={() => void copy(sortedItems[active].value)}
                >
                  {status.startsWith("已") ? <Check size={14} /> : <Copy size={14} />} 复制选中项
                </button>
              )}
            </div>
          </>
        )}

        {mode === "capture" && (
          <>
            <div className="demo-subtabs" role="group" aria-label="截屏实验室功能">
              <button aria-pressed={lab === "diff"} onClick={() => setLab("diff")}>
                <Columns2 size={14} /> 钉图 Diff 对比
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
                    <span className="mock-pill">改版前 · Pin A</span>
                    <strong>订单结算页</strong>
                    <div className="mock-line w-80" />
                    <div className="mock-price">¥ 199.00</div>
                    <span className="mock-btn-old">确认支付</span>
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
                      <span className="mock-pill after">改版后 · Pin B</span>
                      <strong>订单结算页 · 优惠已减</strong>
                      <div className="mock-line w-80" />
                      <div className="mock-price after">¥ 159.00</div>
                      <span className="mock-btn-new">立即下单</span>
                    </div>
                  )}
                  {diffView === "curtain" && (
                    <div className="lab-curtain-line" style={{ left: `${split}%` }}>
                      <span>⇄</span>
                    </div>
                  )}
                  {diffView === "diff" && (
                    <div className="mock-card mock-diff">
                      <span className="mock-pill diff">像素差异高亮 · 差异 6.4%</span>
                      <strong>
                        订单结算页 <mark>· 优惠已减</mark>
                      </strong>
                      <div className="mock-line w-80 dim" />
                      <div className="mock-price">
                        <mark>¥ 159.00</mark>
                      </div>
                      <span className="mock-btn-diff">立即下单（颜色与文案变更）</span>
                    </div>
                  )}
                </div>
                <div className="lab-controls">
                  <div className="lab-modes">
                    {(
                      [
                        ["curtain", "卷帘"],
                        ["onion", "叠图"],
                        ["diff", "差异高亮"],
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
                      卷帘位置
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
                      透明度 {onion}%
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
                    <span>纯内存回看帧 · {currentReplay.clock}</span>
                    <span>不落盘 · 上限 18 MiB</span>
                  </div>
                  <div className="lab-replay-body">
                    {currentReplay.state === "error" ? (
                      <div className="flash-toast">
                        <strong>⚠ 一闪而过的报错被抓回来了</strong>
                        <code>{currentReplay.note}</code>
                        <button
                          className="primary-glass"
                          onClick={() => void copy(currentReplay.note, "已离线提字复制")}
                        >
                          <Copy size={13} /> 一键框选提字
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
                        void copy(sw.hex, "已吸取色值");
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
                    className="primary-glass"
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
                    ? "拖动滑块或切换「差异高亮」体验两张钉图对比"
                    : lab === "replay"
                      ? "点击「-6s」找回刚才闪过的报错弹窗"
                      : "悬停或点击任意色块体验放大镜吸色")}
              </span>
              <button className="dock-close" onClick={() => setMode("pocket")}>
                体验随手口袋 →
              </button>
            </div>
          </>
        )}

        {mode === "pocket" && (
          <>
            <div className="demo-delivery">
              <section aria-label="桌面示例文件">
                <strong>
                  <FolderOpen size={15} /> 桌面文件（点选或拖入）
                </strong>
                {pocketSamples.map(({ name, image }) => {
                  const staged = pocket.includes(name);
                  return (
                    <button
                      key={name}
                      draggable
                      disabled={staged}
                      onDragStart={(e) => {
                        dragItem.current = name;
                        e.dataTransfer.setData("text/plain", name);
                      }}
                      onDragEnd={() => {
                        dragItem.current = "";
                        setHoverDrop(false);
                      }}
                      onClick={() => addPocket([name])}
                    >
                      {image ? <FileImage size={15} /> : <FileText size={15} />}
                      <span>{name}</span>
                    </button>
                  );
                })}
              </section>
              <section
                aria-label="灵宠随手口袋"
                data-over={hoverDrop}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragItem.current || e.dataTransfer.types.includes("Files")) setHoverDrop(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                    setHoverDrop(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setHoverDrop(false);
                  addPocket(
                    dragItem.current
                      ? [dragItem.current]
                      : Array.from(e.dataTransfer.files, (f) => f.name),
                  );
                  dragItem.current = "";
                }}
              >
                <strong>
                  <Briefcase size={15} /> 随手口袋（{pocket.length} 项）
                </strong>
                {!pocket.length && (
                  <p>
                    拖文件到这里
                    <br />
                    一键拼图、打包或投 VDI
                  </p>
                )}
                {pocket.map((name) => (
                  <button
                    key={name}
                    aria-label={"移除 " + name}
                    onClick={() => {
                      setPocket((prev) => prev.filter((item) => item !== name));
                      setPocketNote("");
                    }}
                  >
                    {/\.(png|jpe?g|webp)$/i.test(name) ? (
                      <FileImage size={15} />
                    ) : (
                      <FileText size={15} />
                    )}
                    <span>{name}</span>
                    <X size={13} />
                  </button>
                ))}
              </section>
            </div>
            <div className="demo-pocket-ops">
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
                  setPocketNote(`已生成压缩包：手边口袋-20261218.zip（${pocket.length} 项）`)
                }
              >
                打包 ZIP
              </button>
              <button
                className="primary-glass"
                disabled={!pocket.length}
                onClick={() => setPocketNote(`已模拟投递 ${pocket.length} 项至 VDI-Inbox`)}
              >
                <Send size={13} /> 投递 VDI
              </button>
              {pocket.length > 0 && (
                <button
                  onClick={() => {
                    setPocket([]);
                    setPocketNote("口袋已清空");
                  }}
                >
                  清空
                </button>
              )}
            </div>
            <div className="demo-bottom">
              <span role="status">
                {pocketNote || "试试点「纵拼长图」或点右上角「收起」看灵宠口袋角标"}
              </span>
            </div>
          </>
        )}
      </div>
      <p className="caption">
        {mode === "lookup"
          ? "切换上方前台软件，感受按场景自动置顶；全程仅本地模拟，不读取你的电脑"
          : mode === "capture"
            ? "在浏览器直接体验钉图卷帘/差异对比、30 秒回看与放大镜吸色"
            : "点击或拖放示例文件到随手口袋，仅演示文件名，绝不上传文件"}
      </p>
    </>
  );
}
