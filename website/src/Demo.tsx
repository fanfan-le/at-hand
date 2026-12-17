import { Greeter, stoneFriends } from "../../assets/Greeter";
import { useState, useRef } from "react";
import {
  ArrowDown,
  ChevronsRight,
  Send,
  FolderOpen,
  ArrowUp,
  Check,
  Clipboard,
  Copy,
  FileText,
  Globe,
  Receipt,
  Search,
  Terminal,
  X,
  MessageSquareText,
} from "lucide-react";

const items = [
  {
    title: "周四 14:30，三楼山茶会议室",
    value: "周四 14:30，三楼山茶会议室",
    type: "剪贴板",
    icon: Clipboard,
    keywords: "会议 时间 地点 地址",
  },
  {
    title: "春季展览 · 项目提案.pdf",
    value: "春季展览的时间、场地与设计安排",
    type: "PDF",
    icon: FileText,
    keywords: "pdf 提案 方案",
  },
  {
    title: "公司开票信息",
    value: "山谷设计工作室（示例）",
    type: "常用",
    icon: Receipt,
    keywords: "kp kaipiao tt",
  },
  {
    title: "客户报价回复",
    value: "您好，已收到需求，今天下班前会发您详细报价。",
    type: "话术",
    icon: MessageSquareText,
    keywords: "bj huashu hs",
  },
  {
    title: "查看最近 100 行日志",
    value: "tail -n 100 app.log",
    type: "命令",
    icon: Terminal,
    keywords: "rz log",
  },
  {
    title: "接口联调手册.md",
    value: "测试环境 · 网关地址与调用示例",
    type: "文档",
    icon: FileText,
    keywords: "jk api",
  },
  {
    title: "增值税发票.png",
    value: "截图文字 · 住宿费 ¥ 1,280.00",
    type: "OCR",
    icon: FileText,
    keywords: "fp fapiao 1280",
  },
  {
    title: "报销材料清单",
    value: "请附发票、支付凭证及行程单。",
    type: "剪贴板",
    icon: Clipboard,
    keywords: "bx baoxiao",
  },
  {
    title: "春季发布会方案.pptx",
    value: "第 7 页 · 现场动线与嘉宾安排",
    type: "文档",
    icon: FileText,
    keywords: "fa fangAn ppt",
  },
  {
    title: "品牌素材库",
    value: "https://example.com/brand",
    type: "网址",
    icon: Globe,
    keywords: "sc sucai",
  },
];
const tabs = ["最近", "常用", "文件", "剪贴板", "VDI 投递"] as const;
type Tab = (typeof tabs)[number];
const localFiles = items.filter((item) => item.icon === FileText).map((item) => item.title);

// This demo keeps only filenames in memory. Picking a different tab never submits a transfer.
export function Demo({
  shape,
}: {
  /** Selected companion shared with the interactive gallery. */ shape: keyof typeof stoneFriends;
}) {
  const [rest, setRest] = useState(false);
  const [drag, setDrag] = useState(false);
  const [tab, setTab] = useState<Tab>("最近");
  const vdi = tab === "VDI 投递";
  const [filter, setFilter] = useState("");
  const [hover, setHover] = useState(false);
  const source = useRef("");
  const [names, setNames] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState("");
  const matches = items
    .filter((item) => {
      if (tab === "文件") return item.icon === FileText;
      if (tab === "剪贴板") return item.icon === Clipboard;
      if (tab === "常用") return item.icon !== Clipboard && item.icon !== FileText;
      return true;
    })
    .filter((item) =>
      [item.title, item.value, item.keywords, item.type]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .slice(0, 3);
  function search(value: string) {
    setQuery(value);
    setActive(0);
    setStatus("");
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("已复制示例内容");
    } catch {
      setStatus("请选中文字手动复制");
    }
  }
  // Preserve the search text, file filter and queue separately while navigating.
  function switchTab(next: Tab) {
    setTab(next);
    setActive(0);
    setStatus("");
    setHover(false);
  }
  // External drops expose only the name. No file contents are read or uploaded.
  function showVdi(files: string[] = []) {
    setRest(false);
    switchTab("VDI 投递");
    if (!files.length) return;
    setNames((prev) => Array.from(new Set([...(sent ? [] : prev), ...files])));
    setSent(false);
  }
  const visibleFiles = localFiles.filter((name) =>
    name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  if (rest)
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
            if (e.dataTransfer.files.length) showVdi(Array.from(e.dataTransfer.files, (f) => f.name));
          }}
          onClick={() => setRest(false)}
          aria-label="打开手边"
        >
          <span className="island-face">{drag ? <Send size={22} /> : <Greeter shape={shape} />}</span>
        </button>
        <p>点右侧的{stoneFriends[shape].name}展开，或拖入文件模拟投递</p>
      </div>
    );
  return (
    <>
      <div
        className="demo"
        data-pose={shape}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
          if (vdi && filter) setFilter("");
          else if (vdi) switchTab("最近");
          else if (query) search("");
          else setRest(true);
        }}
        id="demo"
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
          <strong>手边</strong>
          <span className="local">示例内容</span>
          <button
            className="dock-close"
            onClick={() => setRest(true)}
            title="收起到右侧 (Esc)"
            aria-label="收起演示"
          >
            收起 <ChevronsRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="demo-tabs" role="group" aria-label="切换示例">
          {tabs.map((name) => (
            <button key={name} aria-pressed={tab === name} onClick={() => switchTab(name)}>
              {name === "VDI 投递" && <Send size={14} />}
              {name}
            </button>
          ))}
        </div>
        {vdi ? (
          <>
            <div className="demo-search glass-search">
              <Search size={19} />
              <input
                aria-label="筛选本机示例文件"
                placeholder="筛选左侧示例文件"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              {filter && (
                <button aria-label="清空筛选" onClick={() => setFilter("")}>
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="demo-delivery">
              <section aria-label="本机文件">
                <strong>
                  <FolderOpen size={16} />
                  本机文件
                </strong>
                {visibleFiles.map((name) => (
                  <button
                    key={name}
                    title={name}
                    draggable
                    disabled={!sent && names.includes(name)}
                    onDragStart={(e) => {
                      source.current = name;
                      e.dataTransfer.setData("text/plain", name);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onDragEnd={() => {
                      source.current = "";
                      setHover(false);
                    }}
                    onClick={() => showVdi([name])}
                  >
                    <FileText size={15} />
                    <span>{name}</span>
                  </button>
                ))}
                {!visibleFiles.length && <p>没有匹配的文件</p>}
              </section>
              <section
                aria-label="导入目录"
                data-over={hover}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (source.current || e.dataTransfer.types.includes("Files")) setHover(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  showVdi(
                    source.current ? [source.current] : Array.from(e.dataTransfer.files, (f) => f.name),
                  );
                  source.current = "";
                }}
              >
                <strong>
                  <FolderOpen size={16} />
                  VDI-Inbox
                </strong>
                {!names.length && (
                  <p>
                    从左侧拖到这里
                    <br />
                    也可以点选文件
                  </p>
                )}
                {names.map((name) => (
                  <button
                    key={name}
                    disabled={sent}
                    title={name}
                    aria-label={sent ? name : "移除 " + name}
                    onClick={() => setNames((prev) => prev.filter((item) => item !== name))}
                  >
                    {sent ? <Check size={15} /> : <FileText size={15} />}
                    <span>{name}</span>
                    {!sent && <X size={14} />}
                  </button>
                ))}
              </section>
            </div>
            <div className="demo-bottom">
              <span role="status">{sent ? "演示完成" : "待投递 " + names.length + " 个"}</span>
              <button
                className="primary-glass"
                disabled={!names.length}
                onClick={() => {
                  if (sent) setNames([]);
                  setSent(!sent);
                }}
              >
                {sent ? "重新体验" : "模拟投递"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="demo-search glass-search">
              <Search size={19} />
              <input
                aria-label="搜索示例内容"
                ref={input}
                placeholder="找刚复制的内容、文件和常用文字"
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter" && /^(vid|vdi|投递)$/i.test(query.trim())) {
                    showVdi();
                    return;
                  }
                  if (e.key === "Enter" && matches[active]) copy(matches[active].value);
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((i) =>
                      Math.max(0, Math.min(matches.length - 1, i + (e.key === "ArrowUp" ? -1 : 1))),
                    );
                    setStatus("");
                  }
                }}
              />
              {query && (
                <button aria-label="清空搜索" onClick={() => search("")}>
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="matches">
              {matches.map(({ title, value, type, icon: Icon }, i) => (
                <button
                  key={title}
                  aria-pressed={i === active}
                  className="match"
                  onClick={() => {
                    setActive(i);
                    setStatus("");
                  }}
                  onDoubleClick={() => copy(value)}
                >
                  <span className="glyph">
                    <Icon size={17} />
                  </span>
                  <span className="item">
                    <b>{title}</b>
                    <small>{title === value ? "刚刚复制" : value}</small>
                  </span>
                  <span>{type}</span>
                </button>
              ))}
              {/^(vid|vdi|投递)$/i.test(query.trim()) ? (
                <button className="clear" onClick={() => showVdi()}>
                  打开 VDI 投递 ↵
                </button>
              ) : (
                !matches.length && (
                  <button className="clear" onClick={() => search("")}>
                    示例中没有匹配项，清空搜索
                  </button>
                )
              )}
            </div>
            <div className="demo-bottom">
              <span role="status">
                {status || (
                  <>
                    <ArrowUp size={13} />
                    <ArrowDown size={13} /> 选择示例
                  </>
                )}
              </span>
              {matches[active] && (
                <button className="primary-glass" onClick={() => copy(matches[active].value)}>
                  {status.startsWith("已") ? <Check size={14} /> : <Copy size={14} />} 复制示例
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <p className="caption">
        {vdi
          ? "仅演示文件名，不上传或复制文件"
          : tab === "最近"
            ? "输入「会议」或「开票」，按回车复制示例内容"
            : "用 ↑ ↓ 选择，按回车复制示例内容"}
      </p>
    </>
  );
}
