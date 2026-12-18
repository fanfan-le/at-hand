import { useEffect, useId, useState, type CSSProperties, type PointerEvent } from "react";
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
  Paperclip,
  Scissors,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { Demo } from "./Demo";
import { Ambient } from "./Ambient";
import { Greeter, animeFriends, dockShapes, pixelFriends, stoneFriends, techFriends } from "../../assets/Greeter";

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
  files: Partial<Record<Platform, { name: string; path: string; size: number; sha256?: string }>>;
}

const telemetry = [
  ["~7.5 MB", "Rust 原生安装包"],
  ["0 B", "云端文件上传与遥测"],
  ["≤ 18 MiB", "30 秒纯内存回看上限"],
  ["19 位", "石犀 / 科技 / 动漫 / 像素伙伴"],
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

function trackSpotlight(e: PointerEvent<HTMLElement>) {
  if (e.pointerType !== "mouse") return;
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
}

// Theme-aware brand mark: adapts backdrop, glow, and accents to light/dark mode and active companion.
function BrandMark() {
  const uid = useId().replace(/:/g, "");
  const id = (name: string) => `${uid}-${name}`;
  return (
    <svg className="brand-mark" width="38" height="38" viewBox="0 0 256 256" aria-hidden="true">
      <defs>
        <linearGradient id={id("bg")} x2=".3" y2="1">
          <stop stopColor="var(--brand-bg-top)" />
          <stop offset=".62" stopColor="var(--brand-bg-mid)" />
          <stop offset="1" stopColor="var(--brand-bg-bot)" />
        </linearGradient>
        <radialGradient id={id("aurora")} cx=".44" cy=".42" r=".58">
          <stop stopColor="var(--brand-aurora)" stopOpacity="var(--brand-aurora-op)" />
          <stop offset="1" stopColor="var(--brand-accent)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("rim")} x1=".17" y1="0" x2=".7" y2="1">
          <stop stopColor="var(--brand-rim-a)" />
          <stop offset=".45" stopColor="var(--brand-accent)" />
          <stop offset="1" stopColor="var(--brand-rim-b)" />
        </linearGradient>
        <linearGradient id={id("metal")} x1=".15" y1=".16" x2=".68" y2=".98">
          <stop stopColor="#fff" />
          <stop offset=".36" stopColor="var(--brand-shell-hi)" />
          <stop offset=".74" stopColor="var(--brand-shell-mid)" />
          <stop offset="1" stopColor="var(--brand-shell-low)" />
        </linearGradient>
        <linearGradient id={id("shell")} x1=".25" y1=".12" x2=".88" y2=".87">
          <stop stopColor="#fff" />
          <stop offset=".46" stopColor="var(--brand-shell-hi)" />
          <stop offset=".76" stopColor="var(--brand-shell-mid)" />
          <stop offset="1" stopColor="var(--brand-shell-low)" />
        </linearGradient>
        <linearGradient id={id("glass")} x1=".4" y1="0" x2=".58" y2="1">
          <stop stopColor="#1b2b48" />
          <stop offset=".45" stopColor="#091124" />
          <stop offset="1" stopColor="var(--alloy, #101d3b)" />
        </linearGradient>
        <linearGradient id={id("ice")} x1=".2" y1="0" x2=".77" y2="1">
          <stop stopColor="#f8ffff" />
          <stop offset=".38" stopColor="var(--brand-glow)" />
          <stop offset=".76" stopColor="var(--brand-accent)" />
          <stop offset="1" stopColor="var(--brand-accent)" />
        </linearGradient>
        <linearGradient id={id("edge")} gradientUnits="userSpaceOnUse" x1="20" x2="236">
          <stop stopColor="var(--brand-accent)" />
          <stop offset=".46" stopColor="var(--brand-glow)" />
          <stop offset="1" stopColor="var(--brand-accent)" />
        </linearGradient>
        <radialGradient id={id("shine")}>
          <stop stopColor="var(--brand-glow)" stopOpacity=".65" />
          <stop offset="1" stopColor="var(--brand-glow)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("light")} x2=".08" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset=".78" stopColor="var(--brand-glow)" />
        </linearGradient>
        <linearGradient id={id("shelf")} x2="0" y2="1">
          <stop stopColor="var(--brand-shelf-top)" />
          <stop offset=".45" stopColor="var(--brand-shelf-mid)" />
          <stop offset="1" stopColor="var(--brand-shelf-bot)" />
        </linearGradient>
        <g id={id("eye")}>
          <ellipse rx="29" ry="41" fill={`url(#${id("shine")})`} />
          <rect x="-11" y="-21" width="22" height="42" rx="11" fill="var(--brand-glow)" />
          <rect x="-9" y="-20" width="18" height="38" rx="9" fill={`url(#${id("light")})`} />
        </g>
        <g id={id("paw")}>
          <path fill="var(--brand-paw-shadow)" d="M-27 0Q-23-22 0-22T27 0Q28 23 0 23T-27 0Z" />
          <path fill={`url(#${id("metal")})`} d="M-23-3C-20-25 20-25 23-3C25 14 20 17 0 17S-25 14-23-3Z" />
          <path fill="none" d="M-15-8Q-10-15 1-15" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          <path d="M-8 16V9M8 16V9" stroke="var(--brand-accent)" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      </defs>
      <rect x="4" y="4" width="248" height="248" rx="60" fill={`url(#${id("bg")})`} />
      <rect x="4" y="4" width="248" height="248" rx="60" fill={`url(#${id("aurora")})`} stroke={`url(#${id("rim")})`} strokeWidth="4" />
      <g transform="rotate(-9 131 132)">
        <path fill={`url(#${id("metal")})`} d="M56 95C33 92 29 57 44 34C49 26 55 26 64 32Q93 53 91 77Z" />
        <path fill="var(--brand-accent)" d="M53 45Q74 54 76 78L54 83Q44 68 53 45Z" />
        <g transform="translate(0 6)">
          <path fill={`url(#${id("metal")})`} d="M157 69C154 48 172 24 196 20C214 18 215 70 192 84Z" />
          <path fill="var(--brand-accent)" d="M173 66Q176 43 195 35Q202 60 187 73Z" />
          <path fill={`url(#${id("ice")})`} d="M174 65Q179 50 193 46Q191 61 184 69Z" />
        </g>
        <path d="M40 128C40 79 77 51 134 51C193 51 231 88 230 141C229 190 183 206 123 206C62 206 37 177 40 128Z" fill={`url(#${id("shell")})`} stroke="var(--brand-shell-stroke)" strokeWidth="2.5" />
        <path d="M113 60Q164 50 199 86Q169 61 113 60Z" fill="white" opacity=".8" />
        <path d="M206 107Q220 123 215 154" fill="none" stroke="var(--brand-accent)" strokeWidth="13" strokeLinecap="round" />
        <path d="M207 110Q216 124 213 145" fill="none" stroke="var(--brand-glow)" strokeWidth="6" strokeLinecap="round" />
        <path d="M50 128C52 88 87 71 131 71C174 71 201 94 201 131C201 168 166 183 118 183C70 183 47 159 50 128Z" fill={`url(#${id("glass")})`} stroke="var(--brand-visor-stroke)" strokeWidth="4" />
        <path fill="var(--brand-glow)" opacity=".18" d="M60 124Q67 76 139 78Q97 88 60 124Z" />
        <use href={`#${id("eye")}`} x="100" y="118" />
        <use href={`#${id("eye")}`} x="159" y="118" />
        <g transform="translate(-1 3)">
          <path fill="#061837" opacity=".48" d="M41 149Q67 116 103 148Q120 164 115 183Q76 192 54 176Z" />
          <path fill={`url(#${id("metal")})`} d="M34 159C48 127 85 127 102 150C121 178 100 196 73 196C41 196 25 183 34 159Z" stroke="#fff" strokeWidth="2" />
          <g transform="translate(-4 5)">
            <path d="M89 153C92 169 61 181 49 167C34 151 27 121 32 92C33 86 37 84 41 92Q55 128 89 153Z" fill="var(--brand-accent)" opacity=".72" />
            <path d="M89 147C93 163 63 174 49 159C36 144 28 116 32 89Q34 79 40 88Q54 122 87 143Z" fill={`url(#${id("ice")})`} stroke="#fff" strokeLinejoin="round" strokeWidth="3" />
            <path d="M38 94Q48 136 75 161Q89 156 87 146Q56 125 38 94Z" fill="var(--brand-accent)" opacity=".45" />
            <path d="M39 105Q42 131 54 145" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
          </g>
        </g>
      </g>
      <path fill={`url(#${id("shelf")})`} d="M23 202H233Q224 242 190 242H66Q31 242 23 202Z" />
      <path fill="none" d="M21 202H235" stroke={`url(#${id("edge")})`} strokeWidth="7" strokeLinecap="round" />
      <use href={`#${id("paw")}`} x="74" y="203" />
      <use href={`#${id("paw")}`} x="181" y="203" />
    </svg>
  );
}

function Brand() {
  return (
    <a href="#top" className="brand">
      <BrandMark />
      <span>
        手边 <em>At Hand</em>
      </span>
    </a>
  );
}

function Downloads({ manifest, failed }: { manifest?: Manifest; failed: boolean }) {
  const [copiedSha, setCopiedSha] = useState(false);
  const sha = manifest?.files.winExe?.sha256;

  return (
    <section id="downloads" className="wrap section-block reveal">
      <div className="download-shell" onPointerMove={trackSpotlight}>
        <div className="download-intro">
          <span className="section-tag">FREE &amp; OPEN SOURCE · MACOS / WINDOWS</span>
          <h2>把「手边」放到你的桌边</h2>
          <p>
            已安装旧版？直接在「偏好设置 → 检查更新」即可升级。手边会在启动时及此后每小时静默检查一次，安装前始终需要你确认。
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
              <div key={key} className="platform-card" onPointerMove={trackSpotlight}>
                <span className="platform-icon">
                  <Icon size={20} />
                </span>
                <div className="platform-meta">
                  <strong>{name}</strong>
                  <span>{arch}</span>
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
              Apple M 系列芯片选 Apple Silicon，Intel 处理器选 Intel。打开 APFS DMG 后把「手边 At
              Hand」拖入 Applications，推出安装盘后从「应用程序」打开。
            </p>
            <p>
              若当前版本未经过 Apple 公证，首次打开请参阅{" "}
              <a href="https://support.apple.com/zh-cn/102445" target="_blank" rel="noreferrer">
                Apple 首次打开说明
              </a>
              。覆盖更新临时签名版后，若「录屏与系统录音」开关已开但仍无法截屏，请先选中「手边 At
              Hand」点左下角 <code>-</code> 移除旧条目，再点 <code>+</code> 重新添加并重开手边。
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

export default function App() {
  const mac = /Mac/.test(navigator.platform);
  const [theme, setTheme] = useState<SiteTheme>(readInitialTheme);
  const [shape, choose] = useState<keyof typeof dockShapes>("peek");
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
  const stoneKeys = Object.keys(stoneFriends) as (keyof typeof stoneFriends)[];
  const techKeys = Object.keys(techFriends) as (keyof typeof techFriends)[];
  const animeKeys = Object.keys(animeFriends) as (keyof typeof animeFriends)[];
  const pixelKeys = Object.keys(pixelFriends) as (keyof typeof pixelFriends)[];
  const seriesLabel =
    shape in stoneFriends
      ? "石犀系列 · 4 位"
      : shape in techFriends
        ? "科技伙伴 · 5 位"
        : shape in animeFriends
          ? "动漫国风伙伴 · 5 位"
          : "复古像素伙伴 · 5 位";

  return (
    <div
      id="top"
      className="site-shell"
      data-theme={theme}
      data-companion={shape}
      style={{ "--buddy-glow": selectedBuddy.light } as CSSProperties}
    >
      <Ambient />

      <header className="site-header">
        <div className="wrap header-inner">
          <Brand />
          <nav>
            <a href="#demo" onClick={focusDemo}>
              交互体验
            </a>
            <a href="#features">核心能力</a>
            <a href="#companions">19 位伙伴</a>
            <a href="#privacy">隐私架构</a>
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
              下载 {manifest?.ready ? manifest.version : "v0.2.9"} <ArrowDown size={14} />
            </a>
          </nav>
        </div>
      </header>

      <main className="hero">
        <div className="wrap hero-inner">
          <div className="hero-eyebrow">
            <a href="#downloads" className="hero-pill">
              <span className="pulse-dot" />
              <span>
                {manifest?.ready ? `${manifest.version} 已发布` : "v0.2.9 已发布"} · 动漫与像素新灵宠 ·
                习惯自学习排序 · 官网浅/暗主题
              </span>
              <ArrowUpRight size={13} />
            </a>
            <span className="hero-kbd">
              <kbd>{mac ? "⌥ Option" : "Alt"}</kbd> + <kbd>Space</kbd> 随叫随到
            </span>
          </div>

          <h1>
            趴在桌边的
            <br />
            <em>离线全能工作搭子。</em>
          </h1>

          <p className="hero-sub">
            把文件拖给灵宠静默叼住、一键复制路径或拼图；按当前软件自动切换速查；
            <br className="desktop-br" />
            截图顺手吸色、两张钉图卷帘/像素 Diff、30 秒纯内存报错回看——Rust 原生驱动，文件与截图在本机处理。
          </p>

          <div className="hero-actions">
            <a href="#downloads" className="btn-glow">
              <Download size={17} /> 免费下载桌面版
            </a>
            <a href="#demo" className="btn-glass" onClick={focusDemo}>
              直接在线试玩 <ArrowDown size={15} />
            </a>
          </div>

          <div className="hero-buddy-bar" aria-label="快捷切换演示伙伴光效">
            <span>点选伙伴即时切换全站主题：</span>
            {(["peek", "ball", "pill", "fox", "whale", "frog", "jelly"] as const).map((key) => (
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
          <article className="bento-card span-2" onPointerMove={trackSpotlight}>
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
          <article className="bento-card" onPointerMove={trackSpotlight}>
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
          <article className="bento-card" onPointerMove={trackSpotlight}>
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
          <article className="bento-card span-2 care-bento" onPointerMove={trackSpotlight}>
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
        <div className="companion-console" onPointerMove={trackSpotlight}>
          <div className="console-left">
            <span className="section-tag">19 COMPANIONS · GLOBAL THEME ENGINE</span>
            <h2>选一位伙伴，整套界面随之变色</h2>
            <p>
              4 位石犀 + 5 位科技伙伴 + 5 位动漫国风 + 5 位复古像素，共用同一套高精度图集与主题引擎。拖入文件时，送货无人机会即时飞来接应。
            </p>

            <div className="holo-stage">
              <div className="holo-pedestal">
                <span className="radar r1" />
                <span className="radar r2" />
                <div className="holo-avatar companion-stage">
                  <Greeter key={shape} shape={shape} />
                </div>
              </div>
              <div className="holo-meta">
                <span className="holo-series">
                  <i style={{ background: selectedBuddy.light }} />
                  {seriesLabel}
                </span>
                <h3>{selectedBuddy.name}</h3>
                <p>「{selectedBuddy.note}」</p>
                <a href="#demo" className="text-link" onClick={focusDemo}>
                  回到顶部看「{selectedBuddy.name}」HUD <ArrowUpRight size={14} />
                </a>
              </div>
            </div>
          </div>

          <div className="console-right friends">
            <div className="buddy-group">
              <span className="buddy-label">石犀四款</span>
              <div className="buddy-grid four" role="group" aria-label="石犀伙伴">
                {stoneKeys.map((key) => (
                  <button
                    key={key}
                    aria-pressed={shape === key}
                    data-companion={key}
                    onClick={() => choose(key)}
                  >
                    <Greeter shape={key} />
                    <span>{dockShapes[key].name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="buddy-group">
              <span className="buddy-label">科技伙伴 · 五款</span>
              <div className="buddy-grid five" role="group" aria-label="科技伙伴">
                {techKeys.map((key) => (
                  <button
                    key={key}
                    aria-pressed={shape === key}
                    data-companion={key}
                    onClick={() => choose(key)}
                  >
                    <Greeter shape={key} />
                    <span>{dockShapes[key].name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="buddy-group">
              <span className="buddy-label">动漫国风 · 五款</span>
              <div className="buddy-grid five" role="group" aria-label="动漫国风伙伴">
                {animeKeys.map((key) => (
                  <button
                    key={key}
                    aria-pressed={shape === key}
                    data-companion={key}
                    onClick={() => choose(key)}
                  >
                    <Greeter shape={key} />
                    <span>{dockShapes[key].name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="buddy-group">
              <span className="buddy-label">复古像素 · 五款</span>
              <div className="buddy-grid five" role="group" aria-label="复古像素伙伴">
                {pixelKeys.map((key) => (
                  <button
                    key={key}
                    aria-pressed={shape === key}
                    data-companion={key}
                    onClick={() => choose(key)}
                  >
                    <Greeter shape={key} />
                    <span>{dockShapes[key].name}</span>
                  </button>
                ))}
              </div>
            </div>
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
            <div key={title} className="commit-card" onPointerMove={trackSpotlight}>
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
