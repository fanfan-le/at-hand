import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  FolderSearch,
  Github,
  Laptop,
  LockKeyhole,
  Monitor,
  Scissors,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import logo from "../../assets/icon.svg";
import { Demo } from "./Demo";
import { Greeter, companions, dockShapes, stoneFriends } from "../../assets/Greeter";
import { Waves } from "./Waves";

const base = import.meta.env.BASE_URL;
const repo = "https://github.com/fanfan-le/at-hand";
const platforms = [
  ["macArm", "macOS", "Apple Silicon (M 系列)", Laptop],
  ["macIntel", "macOS", "Intel 处理器", Laptop],
  ["winExe", "Windows", "x64 安装包", Monitor],
] as const;
type Platform = (typeof platforms)[number][0];

interface Manifest {
  ready: boolean;
  version: string;
  files: Partial<Record<Platform, { name: string; path: string; size: number; sha256?: string }>>;
}

const pillars = [
  {
    icon: Scissors,
    kicker: "截屏全链路",
    title: "吸色 · 钉图对比 · 30 秒报错回看",
    desc: "截图放大镜悬停按 C 顺手复制 HEX / RGB；钉住两张图可一键卷帘、半透明叠图或像素差异高亮；开启 30 秒纯内存回看后，一闪而过的报错弹窗也能用时间轴切回框选识字或合成 8 图工单报告。",
    tags: ["按 C 吸色", "两张钉图 Diff", "30 秒纯内存回看", "离线 Vision / WinOCR", "问题报告"],
    accent: "blue",
  },
  {
    icon: Briefcase,
    kicker: "灵宠随手口袋",
    title: "往它怀里一扔，拽出来就是成品",
    desc: "把散落的截图、表格和文档拖到屏幕边上的灵宠，悬浮角标实时记数。点开口袋即可一键纵拼长图、横拼对比、单图转 PNG / JPG、打带时间戳 ZIP，或经 IT 授权目录安全投递到 VDI 云桌面。",
    tags: ["桌边拖拽暂存", "纵 / 横拼长图", "转 PNG / JPG", "带日期 ZIP", "VDI 投递"],
    accent: "amber",
  },
  {
    icon: Sparkles,
    kicker: "上下文自动变身",
    title: "呼出那一刻，就知道你要找什么",
    desc: "呼出面板前纯本地识别前台应用（不录标题、不联网），自动切换编程、沟通、浏览或远程模式：在 VS Code 优先推命令与地址，在微信优先推话术与开票，在远程桌面高亮 VDI 投递，随时可一键暂停。",
    tags: ["编程模式", "沟通模式", "浏览模式", "远程 VDI 模式", "零云端读取"],
    accent: "violet",
  },
  {
    icon: FolderSearch,
    kicker: "秒级速查与效率工具箱",
    title: "文件正文、剪贴板、划词与顺序填表",
    desc: "全文索引本地文档与截图文字，支持拼音首字母检索；选中文字按 Ctrl + Shift + 6 提取链接或转换格式；多选内容按 F8 逐格顺序粘贴，常用开票资料可单独复制抬头或税号。",
    tags: ["正文 + 截图检索", "Ctrl+Shift+6 划词", "F8 顺序粘贴", "开票按字段复制", "便笺 / 模板"],
    accent: "teal",
  },
] as const;

const commitments = [
  {
    icon: LockKeyhole,
    title: "100% 本地闭环，零遥测",
    text: "文件索引、OCR 识字、图片拼接、剪贴板历史和前台场景识别全部在本机完成，绝不上传你的文件和屏幕内容。",
  },
  {
    icon: ShieldCheck,
    title: "敏感缓存默认关闭，不落盘",
    text: "30 秒回看与剪贴板图片历史默认关闭且仅存于内存（设容量上限），关闭开关或退出应用立刻清空。",
  },
  {
    icon: Cpu,
    title: "Rust 原生轻巧，更新完全可控",
    text: "基于 Rust + 系统原生框架构建，约 7 MB 安装包低内存常驻。每小时静默检查更新，需你明确确认才会安装。",
  },
] as const;

function Brand() {
  return (
    <a href="#top" className="brand">
      <img src={logo} width="34" height="34" alt="" />
      手边 <span>At Hand</span>
    </a>
  );
}

function Downloads({ manifest, failed }: { manifest?: Manifest; failed: boolean }) {
  return (
    <section id="downloads" className="wrap download-grid">
      <div>
        <p className="kicker">免费开源 · macOS &amp; Windows</p>
        <h2>把「手边」放到你的桌边</h2>
        <p>
          已安装旧版手边？打开「偏好设置 → 检查更新」即可无缝升级。手边会在启动时及此后每小时自动检查一次，安装前始终需要你的确认。
        </p>
        <div className="version-pill">
          <CheckCircle2 size={15} />
          <span>
            {manifest?.ready
              ? `当前最新版本：${manifest.version}`
              : failed
                ? "暂时无法加载安装包列表，可前往 GitHub 下载。"
                : manifest
                  ? "本站直链安装包尚未同步。"
                  : "正在读取最新版本信息…"}
          </span>
        </div>
        <a className="releases" href={repo + "/releases/latest"}>
          查看完整更新日志与全部安装包 <ArrowUpRight size={15} />
        </a>
      </div>
      <div>
        {platforms.map(([key, name, arch, Icon]) => {
          const file = manifest?.ready && manifest.files?.[key];
          return (
            <div key={key} className="platform">
              <div className="platform-icon">
                <Icon size={21} />
              </div>
              <div className="platform-meta">
                <strong>{name}</strong>
                <span>{arch}</span>
              </div>
              {file ? (
                <a className="platform-btn" download={file.name} href={base + file.path}>
                  <small>{(file.size / 1048576).toFixed(1)} MB</small>
                  下载 <Download size={15} />
                </a>
              ) : (
                <a className="platform-btn" href={repo + "/releases/latest"}>
                  前往发布页 <ArrowUpRight size={15} />
                </a>
              )}
            </div>
          );
        })}

        <details>
          <summary>
            如何选择与安装 macOS 版本？（含升级后录屏权限说明） <ChevronDown size={16} />
          </summary>
          <p>
            点击左上角苹果菜单 →「关于本机」：Apple M 系列芯片选 Apple Silicon，Intel 处理器选
            Intel。打开 DMG 把「手边 At Hand」拖到 Applications，推出安装盘后从「应用程序」打开。
          </p>
          <p>
            若当前版本尚未经过 Apple 公证，首次打开遇到验证提示请核对来源和版本，参阅
            <a href="https://support.apple.com/zh-cn/102445" target="_blank" rel="noreferrer">
              Apple 说明
            </a>
            。覆盖更新临时签名版本后，如果系统设置里「录屏与系统录音」开关已开但仍无法截屏，请先选中「手边
            At Hand」点下方 <code>-</code> 移除旧条目，再点 <code>+</code> 重新添加并重启手边。
          </p>
        </details>

        <details>
          <summary>
            Windows 提示下载不常见，如何核对 SHA-256？ <ChevronDown size={16} />
          </summary>
          <p>
            请先核对发布来源、文件属性中的数字签名和下方校验值。若浏览器报告恶意文件或校验值不符，请停止安装。
          </p>
          {manifest?.files.winExe?.sha256 && (
            <p>
              在 PowerShell 中运行{" "}
              <code>Get-FileHash "安装包完整路径" -Algorithm SHA256</code>，对照下方本页 EXE 的
              SHA-256：
              <code className="sha-box">{manifest.files.winExe.sha256}</code>
            </p>
          )}
        </details>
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
  const [shape, choose] = useState<keyof typeof dockShapes>("peek");
  const [manifest, setManifest] = useState<Manifest>();
  const [failed, setFailed] = useState(false);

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

  const selectedBuddy = dockShapes[shape];
  const stoneKeys = Object.keys(stoneFriends) as (keyof typeof stoneFriends)[];
  const mechKeys = Object.keys(companions) as (keyof typeof companions)[];

  return (
    <>
      <div id="top" className="sky">
        <header className="wrap">
          <Brand />
          <nav>
            <a href="#demo" onClick={focusDemo}>
              在线体验
            </a>
            <a href="#features">核心能力</a>
            <a href="#companions">19 位伙伴</a>
            <a href="#privacy">隐私与轻量</a>
            <a href={repo} className="github" aria-label="GitHub">
              <Github size={17} /> <span>GitHub</span>
            </a>
            <a href="#downloads" className="nav-download">
              下载 {manifest?.ready ? manifest.version : ""} <ArrowDown size={14} />
            </a>
          </nav>
        </header>

        <main>
          <div className="headline">
            <div className="eyebrow-row">
              <a href="#downloads" className="eyebrow-ver">
                <Sparkles size={13} />
                {manifest?.ready ? `${manifest.version} 现已发布` : "v0.2.0 现已发布"} · 随手口袋 /
                钉图 Diff / 30 秒回看
              </a>
              <p className="keys">
                按下 <kbd>{mac ? "⌥ Option" : "Alt"}</kbd> <span>+</span> <kbd>Space</kbd> 随叫随到
              </p>
            </div>
            <h1>
              趴在桌边，<em>顺手搞定一切。</em>
            </h1>
            <p className="intro">
              不只是搜文件和剪贴板——按当前软件自动切换速查，截图吸色 / 钉图 Diff 对比 / 30
              秒报错回看，
              <br className="desktop-break" />
              把散落图片和文件扔进灵宠「随手口袋」一键拼图、打包或投递 VDI。
            </p>
            <div className="cta">
              <a href="#downloads" className="primary-glass">
                <Download size={18} /> 免费下载桌面版
              </a>
              <a href="#demo" onClick={focusDemo}>
                在线试玩核心功能 <ArrowDown size={16} />
              </a>
            </div>
            <ul className="trust-strip" aria-label="产品特性">
              <li>Rust 原生 · 约 7 MB</li>
              <li>100% 本地离线 · 零遥测</li>
              <li>19 位石犀与机械伙伴</li>
              <li>macOS &amp; Windows 双端</li>
            </ul>
          </div>
          <Waves />
          <Demo shape={shape} />
        </main>
      </div>

      <section id="features" className="wrap section-block">
        <div className="section-head">
          <p className="kicker">为什么是「手边」</p>
          <h2>从「找得到」进化到「顺手做完」</h2>
          <p>
            把原本要在截图工具、取色器、拼图软件、压缩工具和云桌面之间来回切窗的高频动作，收进一只趴在屏幕边上的离线搭子。
          </p>
        </div>

        <div className="bento-grid">
          {pillars.map(({ icon: Icon, kicker, title, desc, tags, accent }) => (
            <article key={title} className={`bento-card accent-${accent}`}>
              <div className="bento-top">
                <span className="bento-icon">
                  <Icon size={21} />
                </span>
                <span className="bento-kicker">{kicker}</span>
              </div>
              <h3>{title}</h3>
              <p>{desc}</p>
              <div className="bento-tags">
                {tags.map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="companions" className="companions-band">
        <div className="wrap companions-grid">
          <div className="companion-spotlight" data-companion={shape}>
            <p className="kicker light-kicker">19 位悬浮伙伴 · 全局换色</p>
            <h2>今天，让哪位搭子趴在桌边？</h2>
            <p className="spotlight-desc">
              点选任意一位伙伴，不仅更换桌边探头、漂浮或打盹的待机动画，整套搜索、截图与口袋面板都会同步切换专属配色。拖入文件时，送货无人机会立刻飞来接应。
            </p>

            <div className="spotlight-stage">
              <div className="spotlight-avatar companion-stage">
                <Greeter key={shape} shape={shape} />
              </div>
              <div className="spotlight-info">
                <span className="spotlight-badge">
                  <i style={{ background: selectedBuddy.light }} />
                  {shape in stoneFriends ? "石犀系列" : "机械伙伴"}
                </span>
                <h3>{selectedBuddy.name}</h3>
                <p>「{selectedBuddy.note}」</p>
                <a href="#demo" className="spotlight-try" onClick={focusDemo}>
                  在顶部预览「{selectedBuddy.name}」主题 <ArrowUpRight size={15} />
                </a>
              </div>
            </div>
          </div>

          <div className="friends-wall friends">
            <div className="wall-group">
              <span className="wall-label">石犀四款</span>
              <div className="wall-grid four" role="group" aria-label="石犀伙伴">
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

            <div className="wall-group">
              <span className="wall-label">机械伙伴十五款</span>
              <div className="wall-grid five" role="group" aria-label="机械伙伴">
                {mechKeys.map((key) => (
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

      <section id="privacy" className="wrap section-block privacy-section">
        <div className="section-head center">
          <p className="kicker">本地优先与隐私边界</p>
          <h2>顺手，更要让你放心常驻</h2>
        </div>
        <div className="commit-grid">
          {commitments.map(({ icon: Icon, title, text }) => (
            <div key={title} className="commit-card">
              <span className="commit-icon">
                <Icon size={20} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <Downloads manifest={manifest} failed={failed} />

      <footer className="wrap">
        <Brand />
        <a href={repo + "/releases/latest"}>
          更新日志 <ArrowUpRight size={14} />
        </a>
        <a href={repo + "#readme"}>
          使用说明 <ArrowUpRight size={14} />
        </a>
        <a href={repo}>
          GitHub <ArrowUpRight size={14} />
        </a>
        <a href="#top">回到顶部 ↑</a>
      </footer>
    </>
  );
}
