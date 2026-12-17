import { Greeter } from "../../assets/Greeter";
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
import logo from "../../assets/icon.svg";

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
export function Demo() {
  const [rest, setRest] = useState(false);
  const [drag, setDrag] = useState(false);
  const [vdi, setVdi] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState("");
  const matches = items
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
  function resume() {
    setRest(false);
    setVdi(false);
    requestAnimationFrame(() => input.current?.focus());
  }
  function showVdi(files = ["接口联调手册.md", "项目计划.xlsx"]) {
    setRest(false);
    setNames(files);
    setSent(false);
    setVdi(true);
  }
  if (rest)
    return (
      <div className="demo-rest" id="demo">
        <button
          className="island"
          data-side="right"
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
          onClick={resume}
          aria-label="打开手边"
        >
          <span className="island-face">
            {drag ? <Send size={22} /> : <Greeter shape="ball" />}
          </span>
        </button>
        <p>点右侧挥手的小海獭展开，或拖入文件模拟投递</p>
      </div>
    );
  return (
    <div
      className="demo"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        if (vdi) resume();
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
        <img src={logo} width="29" height="29" alt="" />
        <strong>手边</strong>
        <span className="local">示例内容</span>
        <button className="demo-send" onClick={() => (vdi ? resume() : showVdi())}>
          <Send size={14} />
          {vdi ? "返回搜索" : "VDI 投递"}
        </button>
        <button
          className="dock-close"
          onClick={() => setRest(true)}
          title="收起到右侧 (Esc)"
          aria-label="收起演示"
        >
          收起 <ChevronsRight size={16} aria-hidden="true" />
        </button>
      </div>
      {vdi ? (
        <div className="demo-delivery">
          <h3>VDI 单向投递 · {names.length} 个文件</h3>
          <p>仅在本页显示文件名，不读取文件内容，也不会上传或复制文件。</p>
          <ul className="demo-files">
            {names.map((name, i) => (
              <li key={i}>
                <FileText size={15} />
                <span>{name}</span>
              </li>
            ))}
          </ul>
          <div>
            <FolderOpen size={17} />
            授权导入目录 · VDI-Inbox
          </div>
          {sent ? (
            <strong role="status">
              <Check size={16} />
              演示完成
            </strong>
          ) : (
            <button autoFocus className="primary-glass" onClick={() => setSent(true)}>
              模拟投递
            </button>
          )}
        </div>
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
  );
}
