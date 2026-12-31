import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUpRight,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  Github,
  Heart,
  Laptop,
  LockKeyhole,
  Monitor,
  Moon,
  CirclePlay,
  Paperclip,
  Search,
  Clipboard,
  Send,
  Scissors,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import pocketLogo from "../../assets/icon.svg";
import { Demo } from "./Demo";
import { CompanionFace } from "../../assets/CompanionFace";
import { Greeter, defaultShape, dockShapes, companionGroups, shapeKeys } from "../../assets/Greeter";

type SiteTheme = "light" | "dark";
const THEME_STORAGE_KEY = "at-hand-site-theme";

function readInitialTheme(): SiteTheme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

const base = import.meta.env.BASE_URL;
const repo = "https://github.com/fanfan-le/at-hand";
const platforms = [
  ["macArm", "macOS", "Apple Silicon (M1–M4)", Laptop],
  ["macIntel", "macOS", "Intel x64", Laptop],
  ["winExe", "Windows", "x64 安装包", Monitor],
] as const;
type Platform = (typeof platforms)[number][0];

interface Manifest {
  ready: boolean;
  version: string;
  files: Partial<Record<Platform, { name: string; path: string; size: number; version?: string; sha256?: string }>>;
}

const telemetry = [
  ["~7.5 MB", "Rust 原生安装包"],
  ["0 B", "云端文件上传与遥测"],
  ["≤ 18 MiB", "30 秒纯内存回看上限"],
  [shapeKeys.length + " 位", "桌边伙伴"],
] as const;

const commitments = [
  {
    icon: LockKeyhole,
    title: "本地处理，零遥测",
    text: "文件索引、OCR 识字、图片拼接、剪贴板历史与前台场景识别全部在本机运行。新增和已存网址可自动识别标题与图标。识别会访问页面路径和同源图标，不发送所填网址的参数或浏览器 Cookie，可关闭。",
  },
  {
    icon: ShieldCheck,
    title: "敏感缓存默认关闭，不落盘",
    text: "30 秒回看与图片历史默认关闭且仅存于内存，设严格容量上限；关闭开关或退出应用立刻释放清零。",
  },
  {
    icon: Cpu,
    title: "原生低内存常驻，更新可控",
    text: "Rust + 系统原生接口构建，秒级冷启；每小时静默检查新版本，始终需要你明确确认才会下载安装。",
  },
] as const;

function Brand() {
  return (
    <a href="#top" className="brand">
      <img src={pocketLogo} width={38} height={38} alt="" />
      <span>手边</span>
    </a>
  );
}

function Downloads({ manifest, failed }: { manifest?: Manifest; failed: boolean }) {
  const [copiedSha, setCopiedSha] = useState(false);
  const sha = manifest?.files.winExe?.sha256;

  return (
    <section id="downloads" className="wrap section-block reveal">
      <div className="download-shell">
        <div className="download-intro">
          <span className="section-tag">FREE &amp; OPEN SOURCE · MACOS / WINDOWS</span>
          <h2>把「手边」放到你的桌边</h2>
          <p>
            旧版可以直接升级，无需逐版安装。若「偏好设置 → 检查更新」仍提示中间版本，请退出手边，下载下方对应平台的最新版覆盖安装。
          </p>
          <div className="version-badge">
            <CheckCircle2 size={15} />
            <span>
              {manifest?.ready
                ? `当前最新版本 ${manifest.version}`
                : failed
                  ? "暂无法读取直链，请前往 GitHub Releases"
                  : manifest
                    ? "本站安装包同步中"
                    : "正在获取最新版本…"}
            </span>
          </div>
          <a className="text-link" href={repo + "/releases/latest"}>
            查看完整更新日志与全部资产 <ArrowUpRight size={15} />
          </a>
        </div>

        <div className="download-list">
          {platforms.map(([key, name, arch, Icon]) => {
            const file = manifest?.ready && manifest.files?.[key];
            return (
              <div key={key} className="platform-card">
                <span className="platform-icon">
                  <Icon size={20} />
                </span>
                <div className="platform-meta">
                  <strong>{name}</strong>
                  <span>{arch}{file && file.version && file.version !== manifest?.version ? " · " + file.version : ""}</span>
                </div>
                {file ? (
                  <a className="download-btn" download={file.name} href={base + file.path}>
                    <small>{(file.size / 1048576).toFixed(1)} MB</small>
                    <span>
                      下载 <Download size={14} />
                    </span>
                  </a>
                ) : (
                  <a className="download-btn" href={repo + "/releases/latest"}>
                    <span>
                      发布页 <ArrowUpRight size={14} />
                    </span>
                  </a>
                )}
              </div>
            );
          })}

          <details className="guide-details">
            <summary>
              macOS 安装与升级后录屏权限指引 <ChevronDown size={15} />
            </summary>
            <p>
              Apple M 系列芯片选 Apple Silicon，Intel 处理器选 Intel。打开 APFS DMG 后把「手边」拖入 Applications，推出安装盘后从「应用程序」打开。
            </p>
            <p>
              社区版采用固定自签名证书，未经 Apple 公证。首次打开请参阅{" "}
              <a href="https://support.apple.com/zh-cn/102445" target="_blank" rel="noreferrer">
                Apple 首次打开说明
              </a>
              。从临时签名版升级后，若「录屏与系统录音」开关已开但仍无法截屏，请先选中「手边」点左下角 <code>-</code> 移除旧条目，再点 <code>+</code> 重新添加并重开手边。
            </p>
          </details>

          <details className="guide-details">
            <summary>
              Windows 安装包 SHA-256 校验 <ChevronDown size={15} />
            </summary>
            <p>
              在 PowerShell 中运行 <code>Get-FileHash "安装包路径" -Algorithm SHA256</code>
              ，与下方哈希比对一致即可确认文件完整。
            </p>
            {sha && (
              <div className="sha-row">
                <code>{sha}</code>
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(sha);
                    setCopiedSha(true);
                    setTimeout(() => setCopiedSha(false), 1800);
                  }}
                >
                  {copiedSha ? <Check size={13} /> : <Copy size={13} />}
                  {copiedSha ? "已复制" : "复制"}
                </button>
              </div>
            )}
          </details>
        </div>
      </div>
    </section>
  );
}

function focusDemo() {
  document.querySelector<HTMLButtonElement>("#demo .island")?.click();
  requestAnimationFrame(() => {
    document.querySelector<HTMLInputElement>("#demo input")?.focus({ preventScroll: true });
  });
}

const chapters = [
  [7, "伙伴与降落伞"],
  [19, "在应用间传文件"],
  [32, "筛选口袋文件"],
  [38, "截图识字与对比"],
  [49, "常用与剪贴板"],
  [61, "VDI 投递入口"],
] as const;

function ProductFilm() {
  const player = useRef<HTMLVideoElement>(null);
  const [current, setCurrent] = useState(-1);
  const [failed, setFailed] = useState(false);
  const src = base + "media/at-hand-v3.mp4";

  useEffect(() => {
    if (location.hash === "#film") document.getElementById("film")?.scrollIntoView({ behavior: "instant" });
  }, []);

  function jump(seconds: number) {
    const video = player.current;
    if (!video) return;
    video.currentTime = seconds;
    void video.play().catch(() => {
      if (video.error) setFailed(true);
      else video.focus();
    });
  }

  return (
    <section id="film" className="wrap product-film" aria-labelledby="film-title">
      <div className="film-screen">
        <video ref={player} controls playsInline preload="none" width="1920" height="1080"
          poster={base + "media/at-hand-v3.jpg"} src={src} aria-label="手边产品演示，中文配音与字幕"
          onError={() => setFailed(true)}
          onTimeUpdate={event => {
            const at = event.currentTarget.currentTime;
            setCurrent(chapters.reduce<number>((prev, [start], i) => at >= start ? i : prev, -1));
          }}/>
      </div>
      <div className="film-guide">
        <span className="section-tag">01:14　·　中文配音与字幕</span>
        <h2 id="film-title">看看手边怎么用</h2>
        {failed ? <p role="alert">视频加载失败，请尝试打开下方原片。</p> :
          <ol aria-label="视频章节">
            {chapters.map(([seconds, title], i) => (
              <li key={seconds}>
                <button type="button" aria-current={current === i ? "true" : undefined} onClick={() => jump(seconds)}>
                  <span>{String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</span>
                  {title}
                </button>
              </li>
            ))}
          </ol>}
        <a href={src}>打开 MP4 原片 <ArrowUpRight size={14}/></a>
      </div>
    </section>
  );
}

export default function App() {
  const [theme, setTheme] = useState<SiteTheme>(readInitialTheme);
  const [shape, choose] = useState<keyof typeof dockShapes>(defaultShape);
  const [manifest, setManifest] = useState<Manifest>();
  const [failed, setFailed] = useState(false);
  const [moodIdx, setMoodIdx] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage restrictions.
    }
  }, [theme]);

  const moodWhispers = [
    "叼住 +2 个微信文件",
    "喝口水呀 · 歇歇眼",
    "本周已少敲 2,340 字",
    "已递给你 · 18 ms",
  ];

  useEffect(() => {
    const t = window.setInterval(() => setMoodIdx((n) => (n + 1) % moodWhispers.length), 2600);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(base + "downloads/manifest.json", { cache: "no-cache", signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then(setManifest)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  // Scroll-reveal animation for sections without heavy JS libraries.
  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(".reveal"));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      nodes.forEach((n) => n.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  // Press `/` or Cmd/Ctrl+K anywhere on the site to jump straight into the live HUD demo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("demo")?.scrollIntoView({ behavior: "smooth", block: "center" });
        focusDemo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const selectedBuddy = dockShapes[shape];


  return (
    <div
      id="top"
      className="site-shell"
      data-theme={theme}
      data-companion={shape}
    >
      <header className="site-header">
        <div className="wrap header-inner">
          <Brand />
          <nav>
            <a href="#demo" onClick={focusDemo}>
              在线体验
            </a>
            <a href="#features">核心能力</a>
            <a href="#companions">{shapeKeys.length} 位伙伴</a>
            <a href="#privacy">隐私</a>
            <button
              type="button"
              className="theme-toggle"
              aria-label={theme === "light" ? "切换到暗色主题" : "切换到浅色主题"}
              title={theme === "light" ? "切换到暗色主题" : "切换到浅色主题"}
              onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
            >
              {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}
              <span>{theme === "light" ? "暗色" : "浅色"}</span>
            </button>
            <a href={repo} className="nav-gh" aria-label="GitHub">
              <Github size={16} /> <span>GitHub</span>
            </a>
            <a href="#downloads" className="nav-cta">
              下载 {manifest?.ready ? manifest.version : "桌面版"} <ArrowDown size={14} />
            </a>
          </nav>
        </div>
      </header>

      <main className="hero">
        <div className="wrap hero-inner">
          <div className="hero-intro">
            <div>
              <h1>常用的东西，<br/>都在手边。</h1>
              <p className="hero-sub">
                找回刚复制的文字，暂存跨窗口的文件。<br/>
                按下快捷键，接着做刚才的事。
              </p>
              <div className="hero-actions">
                <a href="#downloads" className="btn-glow"><Download size={17}/> 免费下载</a>
                <a href="#film" className="btn-glass"><CirclePlay size={18}/> 看演示</a>
                <a href="#demo" className="btn-glass" onClick={focusDemo}>试用一下 <ArrowUpRight size={16}/></a>
              </div>
            </div>
            <div className="hero-artwork"><CompanionFace shape="pocket" hero/></div>
          </div>
          <ul className="hero-features">
            <li><Search/>本地搜索</li>
            <li><Clipboard/>剪贴板历史</li>
            <li><Scissors/>截图识字</li>
            <li><Briefcase/>随手暂存</li>
            <li><Send/>VDI 投递</li>
          </ul>

          <div className="hero-buddy-bar" aria-label="切换演示伙伴">
            <span>切换伙伴与主题</span>
            {shapeKeys.map((key) => (
              <button
                key={key}
                aria-pressed={shape === key}
                onClick={() => choose(key)}
                title={`切换为 ${dockShapes[key].name}`}
              >
                <i style={{ background: dockShapes[key].light }} />
                {dockShapes[key].name}
              </button>
            ))}
          </div>

          <Demo shape={shape} />
        </div>
      </main>

      <ProductFilm />

      <section className="wrap telemetry-bar reveal" aria-label="核心规格">
        {telemetry.map(([num, label]) => (
          <div key={label} className="telemetry-cell">
            <strong>{num}</strong>
            <span>{label}</span>
          </div>
        ))}
      </section>

      <section id="features" className="wrap section-block reveal">
        <div className="section-head">
          <span className="section-tag">CAPABILITIES · 01 — 04</span>
          <h2>不止是工具箱，更是顺手的肌肉记忆</h2>
          <p>把高频、琐碎、跨窗口的动作压成一次拖放或一个按键，用完即走，不抢焦点。</p>
        </div>

        <div className="bento-grid">
          {/* Card 1: Featured Capture Pipeline */}
          <article className="bento-card span-2">
            <div className="bento-copy">
              <div className="bento-label">
                <Scissors size={16} /> 截屏全链路 · 吸色 / Diff / 30 秒时光机
              </div>
              <h3>一闪而过的报错、改版前后像素差异，全都在手边</h3>
              <p>
                截图放大镜悬停按 <code>C</code> 直接复制 HEX / RGB；钉住两张图可一键切换卷帘拖动、半透明叠图与像素差异高亮；开启纯内存 30 秒回看后，错过报错弹窗也能用时间轴切回框选识字或合成 8 图工单报告。
              </p>
              <div className="bento-chips">
                <span>按 C 吸色</span>
                <span>两张钉图 Diff</span>
                <span>30s 纯内存回看</span>
                <span>离线 Vision / WinOCR</span>
              </div>
            </div>
            <div className="bento-visual visual-diff" aria-hidden="true">
              <div className="mini-diff-box">
                <div className="mini-diff-a">BEFORE · v0.1</div>
                <div className="mini-diff-b">AFTER · v0.2</div>
                <div className="mini-scan-beam" />
              </div>
              <div className="mini-timeline">
                <span>-9s</span>
                <span className="alert-dot">-6s 捕获报错</span>
                <span>-3s</span>
                <span>刚刚</span>
              </div>
            </div>
          </article>

          {/* Card 2: Companion Pocket */}
          <article className="bento-card">
            <div className="bento-label">
              <Briefcase size={16} /> 灵宠随手口袋 · 叼住即挂起
            </div>
            <h3>微信文件拖给灵宠，随时抄路径或加工</h3>
            <p>
              拖到悬浮灵宠上的文件会静默挂在它身上（不抢焦点、不强弹 VDI，上限默认 10 个可配置 1–50）。点开一键复制单个或全部路径、复制文件、纵/横拼图、转 PNG/JPG、打包带日期 ZIP 或投递 VDI。
            </p>
            <div className="visual-pocket" aria-hidden="true">
              <span className="vp-chip">
                <Paperclip size={12} /> 叼住 3/10
              </span>
              <code>/WeChat/需求终稿.pdf</code>
              <span className="vp-copy">复制路径</span>
            </div>
          </article>

          {/* Card 3: Context Awareness */}
          <article className="bento-card">
            <div className="bento-label">
              <Sparkles size={16} /> 上下文自动变身 · 纯本地识别
            </div>
            <h3>懂你此刻在写代码、聊微信还是连远程</h3>
            <p>
              呼出前纯本地读取前台应用（不录标题、不联网），自动把最匹配的速查类型顶到第一屏：编程优先命令/IP，聊天优先话术/开票，远程自动高亮 VDI 投递。
            </p>
            <div className="visual-modes" aria-hidden="true">
              <span className="active">
                <Terminal size={12} /> VS Code · 命令优先
              </span>
              <span>微信 · 话术开票</span>
              <span>Chrome · 网址表单</span>
              <span>ToDesk · VDI 高亮</span>
            </div>
          </article>

          {/* Card 4: Companion Care & Micro-Emotions */}
          <article className="bento-card span-2 care-bento">
            <div className="bento-copy">
              <div className="bento-label">
                <Heart size={16} /> 陪伴感与微情绪 · 柔和护眼
              </div>
              <h3>有温度的桌边搭子，而不是冷冰冰的弹窗</h3>
              <p>
                叼住文件、复制成功时灵宠会做出轻盈的微动作反馈；可开启柔和护眼/喝水轻提醒（默认 45 分钟，支持自定义提醒间隔），只在桌边探头吐出一句小气泡，绝不打断你的全屏专注；同时纯本地记录本周帮你少敲了多少字。
              </p>
            </div>
            <div className="visual-care" aria-hidden="true">
              <div className="care-avatar">
                <Greeter shape={shape} />
              </div>
              <div className="care-bubble" key={moodIdx}>
                {moodWhispers[moodIdx]}
              </div>
            </div>
          </article>
        </div>
      </section>

      <section id="companions" className="wrap section-block reveal">
        <div className="companion-console">
          <div className="console-left">
            <span className="section-tag">{shapeKeys.length} 位桌边伙伴</span>
            <h2>选一位桌边伙伴</h2>
            <p>
              默认是珊瑚红的小口袋。选一位比特伙伴，面板会跟着换色。把鼠标移到它身上，看看它会说什么。
            </p>

            <div className="holo-stage">
              <div className="holo-pedestal">
                <div className="holo-avatar companion-stage">
                  <CompanionFace key={shape} shape={shape} />
                </div>
              </div>
              <div className="holo-meta">
                <span className="holo-series">
                  <i style={{ background: selectedBuddy.light }} />
                  {selectedBuddy.style}
                </span>
                <h3>{selectedBuddy.name}</h3>
                <p>「{selectedBuddy.note}」</p>
                <a href="#demo" className="text-link" onClick={focusDemo}>
                  试试「{selectedBuddy.name}」 <ArrowUpRight size={14} />
                </a>
              </div>
            </div>
          </div>

          <div className="console-right friends">
            {companionGroups.map(({ label, keys }) => (
              <div key={label} className="buddy-group">
                <span className="buddy-label">{label}</span>
                <div className={keys.length === 3 ? "buddy-grid three" : "buddy-grid five"} role="group" aria-label={label}>
                  {keys.map(key => (
                    <button key={key} aria-pressed={shape === key} data-companion={key}
                      onClick={() => choose(key)}>
                      <Greeter shape={key} />
                      <span>{dockShapes[key].name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="privacy" className="wrap section-block reveal">
        <div className="section-head center">
          <span className="section-tag">LOCAL-FIRST ARCHITECTURE</span>
          <h2>越顺手的工具，越要守住隐私边界</h2>
        </div>
        <div className="commit-grid">
          {commitments.map(({ icon: Icon, title, text }) => (
            <div key={title} className="commit-card">
              <span className="commit-icon">
                <Icon size={19} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <Downloads manifest={manifest} failed={failed} />

      <footer className="site-footer">
        <div className="wrap footer-inner">
          <Brand />
          <a href={repo + "/releases/latest"}>
            更新日志 <ArrowUpRight size={14} />
          </a>
          <a href={repo + "#readme"}>
            完整文档 <ArrowUpRight size={14} />
          </a>
          <a href={repo}>
            GitHub <ArrowUpRight size={14} />
          </a>
          <a href="#top">回到顶部 ↑</a>
        </div>
      </footer>
    </div>
  );
}
