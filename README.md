<p align="center">
  <img src="assets/icon.svg" alt="FlashFind Logo" width="96" height="96" />
</p>

<h1 align="center">闪找 FlashFind</h1>

<p align="center">
  <strong>Rust + Tauri 2 驱动的低内存双端（macOS & Windows）离线桌面速查浮窗</strong><br/>
  按一下 <code>Alt / Option + Space</code>，50ms 秒找常用 IP / 网址 / 开票信息、本地文档与截图文字、以及剪贴板历史
</p>

<p align="center">
  <a href="https://fanfan-le.github.io/flashfind/"><img src="https://img.shields.io/badge/配套官网-直链免跳转下载-0ea5e9?style=flat-square&logo=googlechrome&logoColor=white" alt="Website" /></a>
  <a href="https://github.com/fanfan-le/flashfind/actions/workflows/release.yml"><img src="https://github.com/fanfan-le/flashfind/actions/workflows/release.yml/badge.svg" alt="Release Build" /></a>
  <a href="https://github.com/fanfan-le/flashfind/actions/workflows/pages.yml"><img src="https://github.com/fanfan-le/flashfind/actions/workflows/pages.yml/badge.svg" alt="Pages Deploy" /></a>
  <img src="https://img.shields.io/badge/Rust-Tauri%202-orange?style=flat-square&logo=rust" alt="Rust + Tauri 2" />
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-6366f1?style=flat-square" alt="macOS & Windows" />
  <img src="https://img.shields.io/badge/Memory-~40%20MB-10b981?style=flat-square" alt="Low Memory" />
</p>

<p align="center">
  <a href="https://fanfan-le.github.io/flashfind/"><strong>🌐 配套官网（支持直接下载）</strong></a> ·
  <a href="#-三类角色高频提效场景">👥 适用人群</a> ·
  <a href="#-核心功能全景">✨ 核心功能</a> ·
  <a href="#-技术架构">🧱 技术架构</a> ·
  <a href="#-安装与快速上手">🚀 快速上手</a> ·
  <a href="#-本地开发与自动发版">🛠️ 开发与发版</a>
</p>

---

## 💡 为什么做「闪找 FlashFind」？

日常办公中，**研发、市场、财务** 每天都在被同一种隐性时间黑洞消耗精力——**“我明明存过/看过/复制过，但死活找不到在哪！”**

* 桌面、下载目录、企微/微信接收文件夹里堆满了 `微信图片_20261210.jpg`、`0110026001.pdf`、`报价单_最终版2_改.xlsx`，**系统搜索搜不到正文和图片里的字**；
* 常用的测试机 **IP、内网后台网址、公司开票抬头/税号、常用命令与标准话术** 散落在备忘录、聊天记录和浏览器书签里，每次都要切来切去翻半天；
* 很多云端 AI 工具必须联网、配 API Key、甚至要把公司合同/财务报表上传云端——**财务不敢用，封闭 VDI 里的研发根本连不上**。

| 对比维度 | 系统自带搜索 / Everything | 常见云端 AI / Electron 工具 | **闪找 FlashFind** |
| :--- | :---: | :---: | :---: |
| **常驻内存占用** | 低 | 高（150–350 MB） | **极低（Rust + Tauri 2，~35–55 MB）** |
| **常用 IP / 网址 / 开票速查** | ❌ 不支持 | ⚠️ 需额外插件 | **✅ 原生内置 + 拼音首字母秒搜 + 团队共享** |
| **穿透 PDF / Word / Excel / PPT 正文** | ❌ 弱或不支持 | ⚠️ 多需上传云端 | **✅ 100% 本地 SQLite FTS5 毫秒级检索** |
| **截图 / 发票拍照文字检索（OCR）** | ❌ 不支持 | ⚠️ 收费或传云端 | **✅ 调用 macOS Vision / Windows WinRT 原生离线 OCR** |
| **数据安全 & 封闭 VDI 环境** | ✅ 本地 | ❌ 依赖外网 / API Key | **✅ 0 外网依赖、0 API Key、封闭 VDI 直接离线跑** |
| **双端安装 & 自动更新** | ⚠️ 单平台居多 | ✅ 支持 | **✅ macOS + Windows 双端签名推送更新 + 官网直链下载** |

---

## 👥 三类角色高频提效场景

### 1. 研发工程师
* **高频速查**：存入测试机/跳板机 IP、内网 DNS（如 `10.20.12.13`）、Gitea / 禅道 / 监控后台网址、常用 `openssl` / `docker` / `sql` 命令，敲几个字母回车秒复制或直达浏览器。
* **排障回溯**：搜一段报错关键字（如 `idle_timeout`、`502`），直接挖出以前保存的日志、Markdown 笔记或 **报错截图 OCR 文字**。
* **VDI 友好**：纯离线绿色运行，可直接单向拷入封闭 VDI 内部使用；宿主机侧支持配置 **IT 授权的 VDI 单向导入目录**，搜到需求文档/测试数据一键投递，减少反复切屏翻目录。

### 2. 财务团队
* **开票信息秒发**：把公司抬头、税号、开户行、电子税务局/网银网址存入速查库，敲拼音首字母 `kp` 回车复制，自动隐藏浮窗原地粘贴。
* **发票与报表海底捞针**：穿透检索 Excel 所有工作表单元格、PDF 文本以及发票/银行回单拍照 OCR 文字——哪怕文件名叫 `微信图片_9821.pdf`，搜 `1280 酒店` 或客户简称照样 50ms 挖出。
* **零泄密红线**：所有索引和记录仅存储在本地 SQLite 数据库中，绝不上传云端。

### 3. 市场与售前
* **打单资料直达**：演示环境链接、标准公司介绍、客户常见回复话术随时呼出；支持将团队常用入口导出为 JSON，新同事入职 10 秒一键导入。
* **标书与 PPT 按页找回**：深入解析 `.pptx` 每一页正文（带 `[第N页]` 标记）与 `.docx` 标书正文，快速定位“提到某客户案例或某报价”的准确文件版本。
* **剪贴板不丢稿**：自动记录最近复制的文案、链接与数字片段，一键转存为永久常用速查项。

### 实测效率对比（典型办公场景）

| 典型任务 | 传统操作方式 | 使用 **闪找 FlashFind** | 耗时变化 |
| :--- | :--- | :--- | :---: |
| 从几十个乱命名 PDF/截图中找某张发票 | 逐个预览打开核对（约 3–5 分钟） | `Alt+Space` 搜金额/商户名（约 2 秒） | **提效 > 90%** |
| 发送公司开票信息 / 打开内网测试系统 | 翻聊天记录或收藏夹（约 20–40 秒） | 敲 `kp` / `cd` 回车直达（约 1 秒） | **提效 > 95%** |
| 在多份标书/PPT 中定位含特定参数的版本 | 逐份打开 `Ctrl+F`（约 5–10 分钟） | 直接搜关键词并右侧预览命中片段（约 3 秒） | **提效 > 95%** |

---

## ✨ 核心功能全景

### 1. 常用速查库（主动存 · 回车直达）
* 支持 5 大分类：**`IP / 端口`**、**`常用网址`**、**`开票 / 财务信息`**、**`命令 / SQL`**、**`话术 / 常用文本`**。
* 支持按角色分组筛选（`全员` / `研发` / `市场` / `财务`）、标签管理、置顶与按使用频率智能排序。
* 支持 **中文全拼 & 拼音首字母检索**（例：`kp` → 开票、`cd` → 禅道、`fp` → 发票）。
* 支持 **团队配置 JSON 一键导出 / 导入**，方便团队沉淀共享常用内网入口与标准模板。

### 2. 本地文档全文 + 离线 OCR 引擎（被动找 · 穿透内容）
* 后台增量索引，按文件修改时间（`mtime`）跳过未变动文件，自动清理已删除记录，极低 CPU/内存占用。
* **支持的文件类型（35+ 格式）**：
  * **办公文档**：`.pdf`、`.docx`、`.xlsx`、`.xls`、`.ods`、`.pptx`（带页码标记）
  * **图片离线 OCR**：`.png`、`.jpg`、`.jpeg`、`.webp`、`.bmp`（自动调用 macOS Vision / Windows WinRT 原生离线 OCR，无需下载几百 MB 的额外模型）
  * **代码、日志与纯文本**：`.txt`、`.md`、`.json`、`.yaml`、`.yml`、`.toml`、`.csv`、`.tsv`、`.log`、`.xml`、`.html`、`.ini`、`.conf`、`.sql`、`.sh`、`.rs`、`.ts`、`.tsx`、`.js`、`.py`、`.go`、`.java`、`.vue` 等

### 3. 安全剪贴板历史
* 轻量后台记录最近 250 条复制内容，自动识别 `url` / `ip` / `code` / `text` 类型，支持置顶与一键转存为常用速查。
* **内置隐私保护过滤**：自动跳过私钥块（`BEGIN PRIVATE KEY`）、`sk-*`、`ghp_*`、`AKIA*`、`Bearer Token` 等高危凭证，避免敏感密钥落盘。

### 4. VDI 合规单向投递（可选）
* 在设置中指定 IT 授权的 VDI 单向导入目录后，搜到的本地文件可一键复制投递进去（重名自动追加时间戳防覆盖），严格遵守企业安全策略，绝不绕过任何管控。

### 5. 双端签名推送更新 & 官网直链下载
* 客户端内置 `tauri-plugin-updater` + Minisign 公私钥签名校验，启动静默检查更新并在托盘/设置内支持一键下载升级并自动重启。
* 配套官网在每次发版后自动将 macOS / Windows 安装包同步至官网同源静态目录，访问者可直接一键下载，无需跳转 GitHub。

---

## 🧱 技术架构

```mermaid
flowchart LR
  UI["React + Vite + Tailwind\n无边框浮窗 UI"] <-- "Tauri IPC" --> Core["Rust Core (Tauri 2)"]
  Core --> Tray["全局快捷键 Alt+Space\n系统托盘常驻"]
  Core --> DB["SQLite WAL + FTS5\n中文分词 / 拼音索引"]
  Core --> Indexer["增量文件扫描器"]
  Indexer --> Office["纯 Rust 解析器\nPDF / DOCX / XLSX / PPTX / 文本"]
  Indexer --> OCR["零体积原生离线 OCR\nmacOS Vision / Windows WinRT"]
  Core --> Clip["剪贴板安全监听\narboard + 密钥过滤"]
  Core --> Updater["tauri-plugin-updater\nGitHub Releases + Minisign 校验"]
```

### 目录结构

```text
flashfind/
├── src/                          # React + TypeScript 桌面浮窗前端
│   ├── App.tsx                   # 主浮窗：统一搜索、键盘导航、右侧预览、更新检查
│   ├── api.ts                    # Tauri IPC 封装（含浏览器预览降级）
│   └── components/
│       ├── QuickItemModal.tsx    # 新增/编辑常用速查项弹窗
│       └── SettingsModal.tsx     # 监控目录、OCR、VDI 导入目录、团队导入导出、软件更新
├── src-tauri/                    # Rust 原生后端（低内存核心）
│   ├── tauri.conf.json           # 窗口、打包与自动更新公钥配置
│   └── src/
│       ├── db.rs                 # SQLite FTS5、中文分词、拼音索引与 CRUD
│       ├── extractor.rs          # PDF/Office/代码解析 + macOS/Windows 原生离线 OCR
│       ├── indexer.rs            # 后台增量目录扫描与防重过滤
│       ├── clipboard.rs          # 剪贴板监听与敏感密钥过滤
│       ├── commands.rs           # 暴露给前端的全部 IPC 命令
│       └── lib.rs                # 插件注册、全局快捷键与系统托盘
├── website/                      # 配套官网（React + Vite + GitHub Pages）
│   └── src/App.tsx               # 在线交互演示 + 同源直链安装包下载
└── .github/workflows/
    ├── release.yml               # 打 Tag 自动编译 macOS(arm64/x64) + Windows(x64) 并发布更新
    └── pages.yml                 # 自动同步最新安装包并部署配套官网到 GitHub Pages
```

---

## ⌨️ 快捷键一览

| 快捷键 | 功能说明 |
| :--- | :--- |
| `Option + Space`（macOS） / `Alt + Space`（Windows） | 全局一键呼出 / 隐藏闪找浮窗 |
| `↑` / `↓` | 上下切换搜索结果并同步刷新右侧预览 |
| `Enter` | 执行主动作（网址 → 浏览器打开；IP/开票/命令/剪贴板 → 秒复制；文件 → 默认程序打开） |
| `⌘ + N` / `Ctrl + N` | 快速新增一条常用速查项 |
| `⌘ + ,` / `Ctrl + ,` | 打开设置（监控目录 / VDI 导入目录 / 团队 JSON / 检查更新） |
| `Esc` | 有输入时清空搜索词；搜索框为空时隐藏浮窗至托盘 |

---

## 🚀 安装与快速上手

### 1. 直接下载安装包（推荐）
打开配套官网 **[https://fanfan-le.github.io/flashfind/](https://fanfan-le.github.io/flashfind/)**，页面会自动识别你的操作系统，点击即可**本站直链下载**（无需跳转 GitHub）：
* **macOS (Apple Silicon / M1–M4)**：`FlashFind_*_aarch64.dmg`
* **macOS (Intel)**：`FlashFind_*_x64.dmg`
* **Windows 10 / 11 (64位)**：`FlashFind_*_x64-setup.exe`

> **macOS 首次打开提示说明**：由于个人开源构建暂未购买 Apple 商业公证证书，如首次打开提示“无法验证开发者”或“文件已损坏”，在终端执行一次以下命令解除隔离属性即可正常使用：
> ```bash
> xattr -cr /Applications/FlashFind.app
> ```

### 2. 首次启动推荐配置（30 秒）
1. 按 `Option/Alt + Space` 呼出浮窗，点右上角 **设置**；
2. 默认已监控「桌面 / 下载 / 文档」，建议把 **企微 / 微信本地文件接收目录** 也加入监控列表；
3. 勾选 **系统原生离线 OCR**，点「保存并刷新索引」，稍等几秒即可用内容关键词秒搜截图与文档；
4. 点「新增速查」录入你常用的测试机 IP、内网系统网址和公司开票信息。

---

## 🛠️ 本地开发与自动发版

### 本地环境要求
* **Node.js** `>= 20`（推荐 v22）
* **Rust** `stable`（`rustc` + `cargo`）

### 本地运行命令
```bash
# 1. 安装桌面端前端依赖
npm install

# 2. 启动 Rust + React 桌面开发模式（热重载）
npm run tauri:dev

# 3. 单独构建校验桌面端前端与 Rust
npm run build
cd src-tauri && cargo check

# 4. 本地预览与构建配套官网
npm --prefix website install
npm run website:dev
npm run website:build
```

### 发布新版本（自动打包双端 + 推送客户端更新 + 同步官网直链）
1. 同步更新 `package.json`、`src-tauri/Cargo.toml` 和 `src-tauri/tauri.conf.json` 中的 `version`（例如改为 `0.2.0`）；
2. 提交代码并推送版本标签：
   ```bash
   git add -A
   git commit -m "chore(release): bump version to v0.2.0"
   git push origin main
   git tag v0.2.0
   git push origin v0.2.0
   ```
3. 接下来全部自动完成：
   * `release.yml` 自动在云端构建 **macOS (arm64 + x64)** 与 **Windows (x64)** 安装包，使用仓库 Secret `TAURI_SIGNING_PRIVATE_KEY` 完成签名并生成 `latest.json`；
   * 已安装旧版本的客户端下次打开或点“检查更新”即可一键平滑升级；
   * `pages.yml` 自动监听发版完成事件，把最新双端安装包同步至官网 `downloads/` 目录供直接下载。

---

## 🔒 安全与隐私声明
* **纯本地数据闭环**：所有文件全文索引、OCR 提取文本、常用速查项及剪贴板记录仅存于本机应用数据目录（`flashfind.db`），无遥测、无云端上传。
* **敏感凭证保护**：剪贴板监听默认自动忽略私钥、API Key 与 Bearer Token。
* **合规边界**：VDI 单向投递功能仅向用户显式配置的 IT 授权目录执行普通文件复制，不涉及任何绕过隔离或违规外传行为。

## 🗺️ Roadmap
- [x] Rust + Tauri 2 低内存双端浮窗框架与系统托盘
- [x] SQLite FTS5 中文分词 + 拼音首字母极速搜索
- [x] PDF / Word / Excel / PPT / 代码日志 + 原生离线 OCR
- [x] 常用 IP / 网址 / 开票 / 命令速查与团队 JSON 共享
- [x] GitHub Releases 签名推送更新 + 配套官网同源直链下载
- [ ] 文件实时变更监听（`notify` crate 文件系统事件驱动增量更新）
- [ ] 可选接入企业内部大模型（OpenAI 兼容接口）实现多文档摘要与问答
- [ ] 支持自定义全局呼出快捷键与亮/暗双主题切换
