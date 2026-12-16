import React, { useEffect, useMemo, useState } from "react";
import {
  Zap,
  Download,
  Search,
  ShieldCheck,
  Cpu,
  CloudDownload,
  Server,
  Receipt,
  Megaphone,
  FileSearch,
  ClipboardCheck,
  CheckCircle2,
  Send,
  Loader2,
} from "lucide-react";

const REPO = "fanfan-le/flashfind";
const BASE_URL = import.meta.env.BASE_URL || "/";

interface DirectFileInfo {
  name: string;
  size: number;
  path: string;
}

interface DownloadManifest {
  ready: boolean;
  version: string;
  publishedAt: string | null;
  notes: string;
  files: {
    macArm?: DirectFileInfo;
    macIntel?: DirectFileInfo;
    winExe?: DirectFileInfo;
  };
}

interface DemoEntry {
  title: string;
  kind: string;
  role: string;
  value: string;
  keywords: string;
}

const DEMO_ENTRIES: DemoEntry[] = [
  {
    title: "内网测试 DNS 服务器",
    kind: "IP",
    role: "研发",
    value: "10.20.12.13",
    keywords: "dns ip 10.20 测试 内网 yanfa",
  },
  {
    title: "公司标准开票信息（税号/开户行）",
    kind: "开票",
    role: "财务",
    value: "税号：91310115MA1K48921X · 招商银行基本户",
    keywords: "kp kaipiao 开票 税号 财务 fapiao",
  },
  {
    title: "微信图片_发票9821.pdf（离线 OCR 命中）",
    kind: "PDF / OCR",
    role: "财务",
    value: "命中内容：北京云栖酒店 住宿费 ¥1,280.00（2026-12-16）",
    keywords: "fp fapiao 发票 1280 酒店 住宿 报销",
  },
  {
    title: "某省厅数据安全二期方案_终稿.pptx [第7页]",
    kind: "PPTX",
    role: "市场",
    value: "命中内容：支持纯本地化离线部署与信创全栈适配，预算 48 万内",
    keywords: "ppt 方案 省厅 48万 市场 报价 信创",
  },
  {
    title: "envoy_502_排查笔记.md",
    kind: "MD",
    role: "研发",
    value: "命中内容：将 cluster idle_timeout 调至 45s 避免 upstream reset",
    keywords: "502 envoy timeout 报错 研发 日志",
  },
];

function detectPlatform(): "macArm" | "winExe" {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("win")) return "winExe";
  return "macArm";
}

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const [manifest, setManifest] = useState<DownloadManifest | null>(null);
  const [demoQuery, setDemoQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadTip, setDownloadTip] = useState<string | null>(null);
  const platform = useMemo(() => detectPlatform(), []);

  useEffect(() => {
    fetch(`${BASE_URL}downloads/manifest.json?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: DownloadManifest | null) => {
        if (data) setManifest(data);
      })
      .catch(() => {});
  }, []);

  const showTip = (msg: string) => {
    setDownloadTip(msg);
    setTimeout(() => {
      setDownloadTip((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const triggerDirectDownload = (file: DirectFileInfo | undefined, label: string) => {
    if (!file) {
      showTip(`「${label}」安装包正在首次云端打包中，完成后刷新本页即可一键直链下载`);
      return;
    }
    const href = `${BASE_URL}${file.path}`;
    const a = document.createElement("a");
    a.href = href;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showTip(`已开始直接下载：${file.name}（${formatMB(file.size)}）`);
  };

  const primaryMeta = useMemo(() => {
    if (platform === "winExe") {
      return {
        label: "直接下载 Windows 安装包 (x64)",
        file: manifest?.files.winExe,
      };
    }
    return {
      label: "直接下载 macOS 安装包 (Apple Silicon)",
      file: manifest?.files.macArm,
    };
  }, [platform, manifest]);

  const demoMatches = useMemo(() => {
    const q = demoQuery.trim().toLowerCase();
    if (!q) return DEMO_ENTRIES;
    return DEMO_ENTRIES.filter((d) =>
      `${d.title} ${d.value} ${d.keywords} ${d.role}`.toLowerCase().includes(q)
    );
  }, [demoQuery]);

  return (
    <div className="min-h-screen bg-[#090d14] text-zinc-100">
      {/* Navbar */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#090d14]/80 border-b border-zinc-800/80">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-sky-500/20">
              <Zap className="w-4 h-4 text-slate-950 fill-slate-950" />
            </div>
            <span className="font-bold tracking-tight text-base">闪找 FlashFind</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-sky-300 font-mono">
              {manifest?.version ?? "v0.1.0"}
            </span>
          </div>
          <nav className="flex items-center gap-4 text-sm text-zinc-400">
            <a href="#features" className="hover:text-zinc-100 hidden sm:inline">
              核心能力
            </a>
            <a href="#roles" className="hover:text-zinc-100 hidden sm:inline">
              三方提效
            </a>
            <a
              href="#downloads"
              className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 text-xs font-semibold"
            >
              直接下载
            </a>
          </nav>
        </div>
      </header>

      {/* Inline Toast */}
      {downloadTip && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-xl bg-[#161b22] border border-sky-500/60 shadow-2xl text-xs text-zinc-100 flex items-center gap-2">
          <Download className="w-4 h-4 text-sky-400 shrink-0" />
          <span>{downloadTip}</span>
        </div>
      )}

      {/* Hero Section */}
      <section className="relative overflow-hidden pt-16 pb-20 px-5">
        <div className="absolute inset-x-0 -top-24 h-80 bg-gradient-to-b from-sky-500/15 via-indigo-500/5 to-transparent blur-3xl pointer-events-none" />
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center relative">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-medium">
              <Cpu className="w-3.5 h-3.5" />
              Rust + Tauri 2 驱动 · 内存低至 ~40 MB · macOS & Windows 双端
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-tight">
              按一下 <span className="text-sky-400">Alt + Space</span>，
              <br />
              找回你电脑里的一切。
            </h1>
            <p className="text-zinc-400 text-base leading-relaxed max-w-xl">
              面向<strong>研发、市场、财务</strong>打造的纯离线桌面速查浮窗。把常用的{" "}
              <strong className="text-zinc-200">IP / 网址 / 开票信息 / 命令</strong>、散落的{" "}
              <strong className="text-zinc-200">PDF / Excel / PPT / 截图文字</strong>，以及{" "}
              <strong className="text-zinc-200">剪贴板历史</strong> 装进同一个 50ms 极速搜索框。
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={() => triggerDirectDownload(primaryMeta.file, primaryMeta.label)}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 transition-colors shadow-lg shadow-sky-500/20"
              >
                {primaryMeta.file ? (
                  <Download className="w-4 h-4" />
                ) : (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                {primaryMeta.file
                  ? `${primaryMeta.label} (${formatMB(primaryMeta.file.size)})`
                  : "首版安装包云端构建中..."}
              </button>
              <a
                href="#downloads"
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-zinc-800/80 border border-zinc-700 text-zinc-200 text-sm hover:bg-zinc-800 transition-colors"
              >
                选择其它系统版本
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400 pt-1">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                本站直链下载，无需跳转 GitHub
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                100% 离线，封闭 VDI 可用 · 支持签名推送更新
              </span>
            </div>
          </div>

          {/* Interactive Launcher Preview */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl bg-[#11161f] border border-zinc-700/80 shadow-2xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[#161b22] border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                  <span className="ml-2 font-medium text-zinc-200">
                    在线交互体验 · 试试输入 kp / 10.20 / 发票 / 502
                  </span>
                </div>
                <span className="font-mono text-[11px] text-sky-400">1.4 ms</span>
              </div>

              <div className="p-4 space-y-3">
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#0d1117] border border-sky-500/60">
                  <Search className="w-4 h-4 text-sky-400 shrink-0" />
                  <input
                    type="text"
                    value={demoQuery}
                    onChange={(e) => setDemoQuery(e.target.value)}
                    placeholder="输入关键词或拼音首字母（如 kp、10.20、发票、502）..."
                    className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  {demoMatches.map((item) => (
                    <button
                      key={item.title}
                      onClick={() => {
                        navigator.clipboard?.writeText(item.value).catch(() => {});
                        setCopiedId(item.title);
                        setTimeout(() => setCopiedId(null), 1600);
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-[#0d1117]/80 hover:bg-sky-500/10 border border-zinc-800 hover:border-sky-500/40 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {item.title}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                            {item.role}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-400 truncate mt-0.5 font-mono">
                          {item.value}
                        </div>
                      </div>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 shrink-0">
                        {copiedId === item.title ? "✓ 已复制" : item.kind}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Role Scenarios */}
      <section id="roles" className="py-16 px-5 border-t border-zinc-800/80 bg-[#0c111a]">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold">一个浮窗，解决三类角色每天的“找不到”</h2>
            <p className="text-sm text-zinc-400">
              从内网 IP 到开票税号，从散落的企微报价单到乱命名的发票截图，全部秒级直达
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="p-6 rounded-2xl bg-[#11161f] border border-zinc-800 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                <Server className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold">研发工程师</h3>
              <ul className="text-xs text-zinc-400 space-y-2 leading-relaxed">
                <li>• 常用测试机 IP、内网系统网址、SSH/OpenSSL 命令一键秒搜秒贴</li>
                <li>• 搜报错日志、配置文件、报错截图 OCR 文字，50ms 定位原文件</li>
                <li>• 100% 离线绿色运行，可直接拷入封闭 VDI 内部使用；宿主机支持合规一键投递至 VDI 导入目录</li>
              </ul>
            </div>
            <div className="p-6 rounded-2xl bg-[#11161f] border border-zinc-800 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                <Receipt className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold">财务团队</h3>
              <ul className="text-xs text-zinc-400 space-y-2 leading-relaxed">
                <li>• 公司开票抬头、税号、基本户、网银/电子税务局网址随敲随出（敲 kp 即出）</li>
                <li>• 穿透 Excel 所有工作表与 PDF/发票拍照 OCR，哪怕文件名叫微信图片也能按金额和商户秒找</li>
                <li>• 数据全存本机 SQLite，零云端上传，严格守住财务数据安全红线</li>
              </ul>
            </div>
            <div className="p-6 rounded-2xl bg-[#11161f] border border-zinc-800 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-fuchsia-500/15 text-fuchsia-400 flex items-center justify-center">
                <Megaphone className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold">市场与售前</h3>
              <ul className="text-xs text-zinc-400 space-y-2 leading-relaxed">
                <li>• 演示环境链接、客户案例库、标准回复话术随时呼出粘贴，支持团队 JSON 一键共享配置</li>
                <li>• 深入检索 PPT 每一页与标书 Word 正文，快速找回“提到某客户或某报价”的准确版本</li>
                <li>• 剪贴板自动留痕，上午复制过的文案、链接随时回溯并一键沉淀为常用速查</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Core Tech Features */}
      <section id="features" className="py-16 px-5 border-t border-zinc-800/80">
        <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              icon: <Cpu className="w-5 h-5 text-sky-400" />,
              title: "Rust 原生低内存",
              desc: "基于 Tauri 2 + Rust 构建，释放掉 Electron 沉重内核，后台常驻内存仅约 40 MB。",
            },
            {
              icon: <FileSearch className="w-5 h-5 text-cyan-400" />,
              title: "全文 + 拼音 + 离线 OCR",
              desc: "内置 SQLite FTS5 中文分词与拼音首字母索引，调用系统原生离线 OCR 提取截图文字。",
            },
            {
              icon: <ClipboardCheck className="w-5 h-5 text-emerald-400" />,
              title: "安全剪贴板留痕",
              desc: "自动过滤私钥与 API Token，防手滑丢失灵感，一键转为永久常用速查项。",
            },
            {
              icon: <CloudDownload className="w-5 h-5 text-indigo-400" />,
              title: "签名自动推送更新",
              desc: "内置 Minisign 签名校验，发版后客户端静默检测、一键无感升级。",
            },
          ].map((f) => (
            <div
              key={f.title}
              className="p-5 rounded-2xl bg-[#11161f] border border-zinc-800 space-y-2.5"
            >
              <div>{f.icon}</div>
              <h3 className="text-sm font-semibold">{f.title}</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Direct Downloads Section */}
      <section id="downloads" className="py-16 px-5 border-t border-zinc-800/80 bg-[#0c111a]">
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold">本站直接下载 闪找 FlashFind</h2>
              <p className="text-xs text-zinc-400 mt-1">
                当前版本：
                <span className="font-mono text-sky-300 ml-1">
                  {manifest?.version ?? "v0.1.0"}
                </span>
                {manifest?.ready ? (
                  <span className="ml-2 text-emerald-400">● 直链安装包已就绪（点击直接下载）</span>
                ) : (
                  <span className="ml-2 text-amber-400">● 首版安装包正在云端自动构建，稍后刷新本页即可直链下载</span>
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                key: "macArm" as const,
                title: "macOS (Apple Silicon)",
                sub: "M1 / M2 / M3 / M4 · .dmg 安装包",
                file: manifest?.files.macArm,
              },
              {
                key: "macIntel" as const,
                title: "macOS (Intel)",
                sub: "x86_64 · .dmg 安装包",
                file: manifest?.files.macIntel,
              },
              {
                key: "winExe" as const,
                title: "Windows (64位)",
                sub: "Windows 10 / 11 · .exe / .msi 安装包",
                file: manifest?.files.winExe,
              },
            ].map((card) => (
              <button
                key={card.key}
                onClick={() => triggerDirectDownload(card.file, card.title)}
                className="text-left p-5 rounded-2xl bg-[#11161f] border border-zinc-800 hover:border-sky-500/60 transition-colors space-y-2"
              >
                <div className="text-sm font-semibold">{card.title}</div>
                <div className="text-xs text-zinc-400">{card.sub}</div>
                <div className="text-xs text-sky-400 font-mono pt-1 flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" />
                  {card.file ? `直接下载 (${formatMB(card.file.size)})` : "云端打包中，稍后可下载"}
                </div>
              </button>
            ))}
          </div>

          <div className="p-5 rounded-2xl bg-[#11161f] border border-zinc-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-zinc-100">macOS 首次安装打开说明（未购买 Apple 商业公证证书）</div>
                <p className="text-zinc-400 leading-relaxed">
                  双击 .dmg 将 FlashFind 拖入「应用程序」后，若系统提示“无法验证开发者”，可在「系统设置 → 隐私与安全性」点击“仍要打开”，或终端执行一次：
                  <code className="mx-1 px-1.5 py-0.5 rounded bg-zinc-800 text-sky-300 font-mono">
                    xattr -cr /Applications/FlashFind.app
                  </code>
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                navigator.clipboard
                  ?.writeText("xattr -cr /Applications/FlashFind.app")
                  .catch(() => {});
                showTip("✓ 已复制 macOS 解除隔离命令");
              }}
              className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sky-300 font-mono shrink-0"
            >
              一键复制命令
            </button>
          </div>

          <div className="p-5 rounded-2xl bg-[#11161f] border border-zinc-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-zinc-100">企业合规与 VDI 友好承诺</div>
                <p className="text-zinc-400 leading-relaxed">
                  所有文件索引、截图 OCR 与常用速查数据仅存储在本机 SQLite 数据库中，不上传云端；VDI 单向投递严格基于 IT 授权目录进行合规复制，绝不绕过任何安全策略。
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-emerald-300 font-mono shrink-0">
              <Send className="w-3.5 h-3.5" />
              Local-First
            </span>
          </div>
        </div>
      </section>

      <footer className="py-8 px-5 border-t border-zinc-800/80 text-center text-xs text-zinc-500">
        闪找 FlashFind · Built with Rust + Tauri 2 + React · {REPO}
      </footer>
    </div>
  );
}
