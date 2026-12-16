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
  ScanLine,
  FolderSearch,
  Clipboard,
  LockKeyhole,
} from "lucide-react";
import logo from "../../assets/icon.svg";
import { Demo } from "./Demo";
import { Waves } from "./Waves";

const base = import.meta.env.BASE_URL;
const repo = "https://github.com/fanfan-le/flashfind";
const platforms = [
  ["macArm", "macOS", "Apple Silicon", Laptop],
  ["macIntel", "macOS", "Intel", Laptop],
  ["winExe", "Windows", "x64", Monitor],
] as const;
type Platform = (typeof platforms)[number][0];
interface Manifest {
  ready: boolean;
  version: string;
  files: Partial<Record<Platform, { name: string; path: string; size: number }>>;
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
    "从剪贴板找回最近复制的文字。常用的地址和回复可以直接存进速查库。",
  ],
  [
    ScanLine,
    "只需要屏幕上的一小块？",
    "在浮窗中点截图，闪找自动让开。拖选区域后，直接粘贴到聊天或文档。",
  ],
  [
    Send,
    "要把文件送进云桌面？",
    "把多个文件拖到顶部胶囊，核对文件和 IT 授权目录后一次投递。失败的文件可以单独重试。",
  ],
  [
    LockKeyhole,
    "没有网络也能用吗？",
    "搜索和文字识别都在本机完成，无需登录。联网时可以检查更新，离线时照常查找。",
  ],
] as const;

function Brand() {
  return (
    <a href="#top" className="brand">
      <img src={logo} width="36" height="36" alt="" />
      闪找 <span>FlashFind</span>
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
        <p className="kicker">下载闪找</p>
        <h2>选择你的系统</h2>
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
            如何选择和安装 macOS 版本？ <ChevronDown size={16} />
          </summary>
          <p>
            打开苹果菜单中的「关于本机」。芯片名称为 Apple M 系列时选择 Apple Silicon，处理器为 Intel
            时选择 Intel。打开下载的 DMG，把闪找拖到「应用程序」。当前版本未经过 Apple
            公证，遇到安全提示请先核实下载来源。
          </p>
        </details>
      </div>
    </section>
  );
}

export default function App() {
  const mac = /Mac/.test(navigator.platform);
  return (
    <>
      <div id="top" className="sky">
        <header className="wrap">
          <Brand />
          <nav>
            <a href="#demo">体验搜索</a>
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
              按下 <kbd>{mac ? "⌥ Option" : "Alt"}</kbd> <span>+</span> <kbd>Space</kbd> 呼出闪找
            </p>
            <h1>
              随手一搜，<em>一闪即达。</em>
            </h1>
            <p className="intro">
              闲时只留一枚顶部胶囊，展开就能搜速查、文档和剪贴板。
              <br className="mobile-break" />
              本地搜索，离线可用。
            </p>
            <div className="cta">
              <a href="#downloads" className="primary-glass">
                <Download size={18} /> 下载闪找
              </a>
              <a href="#demo">
                试用交互演示 <ArrowDown size={16} />
              </a>
            </div>
          </div>
          <Waves />
          <Demo />
          <p className="caption">输入关键词试试，点右上角「−」收起为胶囊 · 仅使用示例数据</p>
        </main>
      </div>
      <section id="features" className="wrap features">
        <div>
          <p className="kicker">使用场景</p>
          <h2>
            少切几次窗口，
            <br />
            接着做手头的事。
          </h2>
          <p>
            搜地址，分开复制主机和端口。搜开票资料，点一下就能复制税号。搜客户回复，临时改写后再复制，原话术照常保留。
          </p>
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
