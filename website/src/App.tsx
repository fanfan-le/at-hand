import { useEffect, useState } from "react";
import {
  ArrowDown,
  Send,
  ArrowUpRight,
  Github,
  Download,
  Laptop,
  Monitor,
  ChevronDown,
  Scissors,
  FolderSearch,
  Clipboard,
  LockKeyhole,
} from "lucide-react";
import logo from "../../assets/icon.svg";
import { Demo } from "./Demo";
import { Greeter, dockShapes } from "../../assets/Greeter";
import { Waves } from "./Waves";

const base = import.meta.env.BASE_URL;
const repo = "https://github.com/fanfan-le/at-hand";
const platforms = [
  ["macArm", "macOS", "Apple Silicon", Laptop],
  ["macIntel", "macOS", "Intel", Laptop],
  ["winExe", "Windows", "x64", Monitor],
] as const;
type Platform = (typeof platforms)[number][0];
interface Manifest {
  ready: boolean;
  version: string;
  files: Partial<Record<Platform, { name: string; path: string; size: number; sha256?: string }>>;
}
const features = [
  [
    FolderSearch,
    "只记得文档里的一句话？",
    "搜正文，也搜截图中的文字。在「文件格式」中选 PDF、表格、图片或具体扩展名，缩小查找范围。",
  ],
  [
    Clipboard,
    "刚复制的内容被覆盖了？",
    "从剪贴板找回最近复制的文字。选中文字后按 Ctrl + Shift + 6，可以提取网址、转换格式，或确认后在浏览器中翻译、搜索。右键可删除单条，也能多选后合并、对比、批量删除，或在表单中按 F8 逐条粘贴。",
  ],
  [
    Scissors,
    "只需要屏幕上的一小块？",
    "截图和识字快捷键默认全局生效。按 Ctrl / ⌘ + Shift + 1 截取当前画面，打开偏好设置也能用。框选后可以接长图、读取二维码、提取表格和遮挡敏感行。标注后点「加入报告」，多张截图和复现步骤会自动编号，可合成一张图粘贴到工单。按 Ctrl / ⌘ + Shift + 2 框选文字，松开即可识别并复制。",
  ],
  [
    Send,
    "要把文件送进云桌面？",
    "右键悬浮伙伴打开工具箱，暂存散落的文件，或在「VDI 投递」把左栏文件拖到右栏。可以保留原文件、把多个文件打成一个 ZIP，或将 ZIP 解压到独立文件夹。核对 IT 授权的导入目录后再确认。",
  ],
  [
    LockKeyhole,
    "没有网络也能用吗？",
    "本地搜索、识字、便笺、填空模板和文本处理均可离线使用。剪贴板记录可暂停，图片历史默认关闭。启动时及之后每小时自动检查更新，发现新版本会提醒你。确认后才会下载安装。",
  ],
] as const;

function Brand() {
  return (
    <a href="#top" className="brand">
      <img src={logo} width="36" height="36" alt="" />
      手边 <span>At Hand</span>
    </a>
  );
}

function Downloads() {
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
  return (
    <section id="downloads" className="wrap download-grid">
      <div>
        <p className="kicker">macOS 和 Windows</p>
        <h2>选择你的系统</h2>
        <p>
          已安装手边？在「偏好设置」中检查更新。手边会在启动时及此后约每 6
          小时会自动检查一次。
        </p>
        <p>
          {manifest?.ready
            ? manifest.version
            : failed
              ? "暂时无法加载安装包列表。"
              : manifest
                ? "本站安装包尚未同步。"
                : "正在读取安装包列表…"}
        </p>
        <a className="releases" href={repo + "/releases/latest"}>
          在 GitHub 查看最新版本 <ArrowUpRight size={15} />
        </a>
      </div>
      <div>
        {platforms.map(([key, name, arch, Icon]) => {
          const file = manifest?.ready && manifest.files?.[key];
          return (
            <div key={key} className="platform">
              <Icon size={23} />
              <strong>{name}</strong>
              <span>{arch}</span>
              {file ? (
                <a download={file.name} href={base + file.path}>
                  <small>{(file.size / 1048576).toFixed(1)} MB</small> 下载 <Download size={15} />
                </a>
              ) : (
                <a href={repo + "/releases"}>
                  查看发布页 <ArrowUpRight size={15} />
                </a>
              )}
            </div>
          );
        })}
        <details>
          <summary>
            Windows 提示下载不常见，怎么核对？ <ChevronDown size={16} />
          </summary>
          <p>
            请先核对发布来源、文件属性中的数字签名和下方校验值。若浏览器报告恶意文件或校验值不符，请停止安装。
          </p>
          {manifest?.files.winExe?.sha256 && (
            <p>
              在 PowerShell 中运行 <code>Get-FileHash "安装包完整路径" -Algorithm SHA256</code>，
              对照本页 EXE 的 SHA-256。相同只代表文件一致。
              <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all" }}>
                {manifest.files.winExe.sha256}
              </code>
            </p>
          )}
        </details>
        <details>
          <summary>
            如何选择和安装 macOS 版本？ <ChevronDown size={16} />
          </summary>
          <p>
            打开苹果菜单中的「关于本机」。芯片名称为 Apple M 系列时选择 Apple Silicon，处理器为 Intel
            时选择 Intel。打开 DMG，把「手边 At Hand」拖到 Applications，推出安装盘后从「应用程序」打开。
          </p>
          <p>
            拖不动时，选中应用，依次按 ⌘C、⇧⌘A、⌘V。若当前版本未经过 Apple 公证，
            遇到验证提示请核对来源和版本，参阅
            <a href="https://support.apple.com/zh-cn/102445" target="_blank" rel="noreferrer">Apple 说明</a>。
            若提示恶意软件或文件损坏，请停止安装。
          </p>
        </details>
      </div>
    </section>
  );
}

function focusDemo() {
  document.querySelector<HTMLButtonElement>("#demo .island")?.click();
  requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>("#demo .demo-tabs button")?.click();
    document.querySelector<HTMLInputElement>("#demo input")?.focus({ preventScroll: true });
  });
}

export default function App() {
  const mac = /Mac/.test(navigator.platform);
  const [shape, choose] = useState<keyof typeof dockShapes>("peek");
  return (
    <>
      <div id="top" className="sky">
        <header className="wrap">
          <Brand />
          <nav>
            <a href="#demo" onClick={focusDemo}>
              试一试
            </a>
            <a href="#features">功能</a>
            <a href={repo} className="github" aria-label="GitHub">
              <Github size={18} /> <span>GitHub</span>
            </a>
            <a href="#downloads" className="nav-download">
              下载 <ArrowDown size={15} />
            </a>
          </nav>
        </header>
        <main>
          <div className="headline">
            <p className="keys">
              按下 <kbd>{mac ? "⌥ Option" : "Alt"}</kbd> <span>+</span> <kbd>Space</kbd> 呼出手边
            </p>
            <h1>
              刚用过的，<em>还在手边。</em>
            </h1>
            <p className="intro">
              找回上一条复制的地址，打开刚改过的文件。
              <br className="mobile-break" />
              一个快捷键，接着做。
            </p>
            <div className="cta">
              <a href="#downloads" className="primary-glass">
                <Download size={18} /> 选择下载版本
              </a>
              <a href="#demo" onClick={focusDemo}>
                试试搜索 <ArrowDown size={16} />
              </a>
            </div>
          </div>
          <Waves />
          <Demo shape={shape} />
        </main>
      </div>
      <section id="features" className="wrap features">
        <div>
          <p className="kicker">用手边做什么</p>
          <h2>
            少翻几次文件夹，
            <br />
            少问一次「发哪了」。
          </h2>
          <p>
            常用的开票资料能单独复制税号。反复发的回复可以临时改几个字，原文还在。用完自动收起，给正在做的事留出空间。
          </p>
          <div className="friends">
            <p className="kicker">悬浮伙伴</p>
            <h3>今天，谁陪你工作？</h3>
            <p>点选任意一位伙伴，试试它的专属配色。把文件拖到悬浮入口，送货无人机会来接应。</p>
            <div role="group" aria-label="悬浮伙伴">
              {(Object.keys(dockShapes) as (keyof typeof dockShapes)[]).map((key) => (
                <button
                  key={key}
                  aria-pressed={shape === key}
                  data-companion={key}
                  onClick={() => choose(key)}
                >
                  <Greeter shape={key} />
                  {dockShapes[key].name}
                </button>
              ))}
            </div>
            <a href="#demo" className="releases" onClick={focusDemo}>
              试用{dockShapes[shape].name}主题 <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
        <div>
          {features.map(([Icon, title, text]) => (
            <article key={title}>
              <Icon size={22} />
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <Downloads />
      <footer className="wrap">
        <Brand />
        <a href={repo + "#readme"}>
          使用说明 <ArrowUpRight size={14} />
        </a>
        <a href="#top">回到顶部 ↑</a>
      </footer>
    </>
  );
}
