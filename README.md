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
  <a href="#常用操作">常用操作</a> ·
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

## 常用操作

点击屏幕顶部的闪找胶囊，或按 `Option + Space` / `Alt + Space`，直接搜索所有常用内容。旧条目无需迁移，原有分组不再影响搜索。需要缩小范围时，打开「速查」右侧的类型菜单。

| 要做的事 | 操作 |
| --- | --- |
| 复制地址或端口 | 搜到 `10.20.12.13:8080` 这样的地址，按 F1 查看详情，可单独复制主机或端口。 |
| 查开票资料 | 按行保存「名称：示例公司」「税号：示例税号」，详情里点字段复制单项，回车复制整份。 |
| 回复客户 | 在详情里临时改写话术后复制。切换条目后恢复原文，修改模板请用编辑按钮。 |
| 投递文件到云桌面 | 点击搜索框下方「VDI 投递」，或选中一个文件，按 `⌘ / Ctrl + 5` 带入。 |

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
* 支持按类型筛选、标签管理、置顶与按使用频率智能排序。
* 支持 **中文全拼 & 拼音首字母检索**（例：`kp` → 开票、`cd` → 禅道、`fp` → 发票）。
* 支持 **团队配置 JSON 一键导出 / 导入**，方便团队沉淀共享常用内网入口与标准模板。

### 2. 本地文档全文 + 离线 OCR 引擎（被动找 · 穿透内容）
* 后台增量索引，按文件修改时间（`mtime`）跳过未变动文件，自动清理已删除记录，极低 CPU/内存占用。
* 在「全部」或「文件」中打开「文件格式」，可选 PDF、Word、PPT、表格、图片、文本文档、代码、配置或已索引的具体扩展名。选择后保留搜索词，切换到文件结果，按格式筛选后再返回前 30 项。选择「全部格式」可取消筛选。
* **支持的文件类型（35+ 格式）**：
  * **办公文档**：`.pdf`、`.docx`、`.xlsx`、`.xls`、`.ods`、`.pptx`（带页码标记）
  * **图片离线 OCR**：`.png`、`.jpg`、`.jpeg`、`.webp`、`.bmp`（自动调用 macOS Vision / Windows WinRT 原生离线 OCR，无需下载几百 MB 的额外模型）
  * **代码、日志与纯文本**：`.txt`、`.md`、`.json`、`.yaml`、`.yml`、`.toml`、`.csv`、`.tsv`、`.log`、`.xml`、`.html`、`.ini`、`.conf`、`.sql`、`.sh`、`.rs`、`.ts`、`.tsx`、`.js`、`.py`、`.go`、`.java`、`.vue` 等

### 3. 安全剪贴板历史
* 轻量后台记录最近 250 条复制内容，自动识别 `url` / `ip` / `code` / `text` 类型，支持置顶与一键转存为常用速查。
* **内置隐私保护过滤**：自动跳过私钥块（`BEGIN PRIVATE KEY`）、`sk-*`、`ghp_*`、`AKIA*`、`Bearer Token` 等高危凭证，避免敏感密钥落盘。

### 4. VDI 合规单向投递（可选）
1. 从 Finder 或资源管理器把一个或多个文件拖到顶部胶囊，松开后会弹出待确认列表。也可以在搜索框下方点「VDI 投递」。也能搜 `vid`、`vdi` 或「投递」。选中文件时，主入口和快捷键会自动带入该文件。
2. 可多选、追加或移除文件。相同路径只保留一次，不同目录的同名文件分别保留，文件夹会被跳过。选择 IT 授权的导入目录。核对路径后点「确认投递」，闪找会记住目录，后续也能在偏好设置中更换。
3. 逐个复制并显示实际写入路径。失败可点「重试失败项」，已成功的文件不会再次复制。投递中追加的文件需再次确认。源文件保留，重名会自动改名。目录不可用时请检查挂载或重选目录。复制完成只表示写入了该目录，云桌面侧的导入状态由企业系统决定。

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
│       ├── Island.tsx            # 独立的顶部胶囊
│       ├── VdiModal.tsx          # 文件、导入目录与投递确认
│       └── SettingsModal.tsx     # 监控目录、OCR、VDI 导入目录、团队导入导出、软件更新
├── src-tauri/                    # Rust 原生后端（低内存核心）
│   ├── tauri.conf.json           # 窗口、打包与自动更新公钥配置
│   └── src/
│       ├── db.rs                 # SQLite FTS5、中文分词、拼音索引与 CRUD
│       ├── extractor.rs          # PDF/Office/代码解析 + macOS/Windows 原生离线 OCR
│       ├── indexer.rs            # 后台增量目录扫描与防重过滤
│       ├── clipboard.rs          # 剪贴板监听与敏感密钥过滤
│       ├── drops.rs              # 接收并去重系统拖入的文件
│       ├── layout.rs             # 屏幕工作区、窗口尺寸与相对位置
│       ├── commands.rs           # 暴露给前端的全部 IPC 命令
│       └── lib.rs                # 插件注册、全局快捷键与系统托盘
├── website/                      # 配套官网（React + Vite + GitHub Pages）
│   └── src/App.tsx               # 在线交互演示 + 同源直链安装包下载
└── .github/workflows/
    ├── release.yml               # 打 Tag 自动编译 macOS(arm64/x64) + Windows(x64) 并发布更新
    └── pages.yml                 # 自动同步最新安装包并部署配套官网到 GitHub Pages
```

---

## 窗口与区域截图

* 启动时只显示顶部 112 × 32 的胶囊。单击展开，按右上角减号收起。托盘菜单可在本次运行中隐藏胶囊，仍可使用全局快捷键。
* 离开窗口或 45 秒无操作后自动收起。打开设置、编辑条目、投递文件或保留临时改写时暂停自动收起。
* 从托盘、胶囊或全局快捷键唤起时，闪找优先出现在鼠标所在屏幕的可用区域。拖动顶部空白位置移动，拖动边缘调整大小。隐藏浮窗时会记住尺寸与相对位置。
* 使用右上角的窗口大小按钮在紧凑窗口（552 × 336）与双栏窗口（864 × 540）之间切换。宽度不足 700 时采用单栏，点击底部「查看详情」查看当前条目。最小尺寸为 420 × 320，单位均为逻辑像素。
* 在浮窗中点击搜索框右侧的截图图标，等浮窗隐藏后拖选区域。用 `⌘ + V` 或 `Ctrl + V` 粘贴到目标应用，按 `Esc` 可取消框选。macOS 调用系统交互式截屏，Windows 调用系统截图工具，需要相应的系统组件与权限。系统截图工具是否另存文件由系统设置决定。闪找不保存截图副本，也不会把这张图片直接加入文字剪贴板历史。

## ⌨️ 快捷键一览

除全局呼出外，以下快捷键在浮窗内使用。

| 快捷键 | 功能说明 |
| :--- | :--- |
| `Option + Space`（macOS） / `Alt + Space`（Windows） | 全局一键呼出 / 隐藏闪找浮窗 |
| `⌘ / Ctrl + K` | 回到搜索框并选中搜索词 |
| `⌘ / Ctrl + 1 / 2 / 3 / 4` | 切换全部、速查、文件、剪贴板 |
| `⌘ / Ctrl + 5` | 打开 VDI 投递，确认后才复制 |
| `F1` 或 `⌘ / Ctrl + Enter` | 在窄窗口中切换列表和详情 |
| `⌘ / Ctrl + Shift + 1` | 框选截图到系统剪贴板 |
| `↑` / `↓` | 上下切换搜索结果并同步刷新预览 |
| `Enter` | 执行主动作（网址 → 浏览器打开；IP/开票/命令/剪贴板 → 秒复制；文件 → 默认程序打开） |
| `⌘ + N` / `Ctrl + N` | 快速新增一条常用速查项 |
| `⌘ + ,` / `Ctrl + ,` | 打开设置（监控目录 / VDI 导入目录 / 团队 JSON / 检查更新） |
| `Esc` | 逐层退出弹窗、详情、搜索词或分类筛选，最后收起浮窗 |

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
1. 同步更新 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 和 `src-tauri/tauri.conf.json` 中的 `version`（例如改为 `0.2.0`）；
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

## 认证与凭据

闪找没有用户登录、会话或访问令牌刷新流程。桌面操作使用当前系统用户的文件权限。旧数据中的 `role` 只为导入导出兼容保留，从未承担访问控制。

* **本地请求**　[搜索框](src/App.tsx) 通过 [前端 API](src/api.ts) 调用 Tauri 的 `search_all`。[Rust 命令](src-tauri/src/commands.rs) 从进程共享状态取出 [SQLite 数据库](src-tauri/src/db.rs)，查询速查项、文件和剪贴板，将结果返回窗口。此过程不发送登录请求，也不携带 Bearer Token。
* **VDI**　[投递窗口](src/components/VdiModal.tsx) 传入源文件路径和用户确认的目标目录。[后端](src-tauri/src/commands.rs) 核对已保存的路径后执行文件复制。目录权限和挂载由操作系统及企业环境管理，闪找不收集云桌面密码，也不能验证该目录是否经过 IT 授权。
* **软件更新**　[客户端配置](src-tauri/tauri.conf.json) 包含公开的更新地址和签名验证公钥。启动后会检查更新。[发布工作流](.github/workflows/release.yml) 通过 GitHub Actions Secrets 获取发布令牌、更新签名私钥及口令，[官网部署](.github/workflows/pages.yml) 使用工作流权限。这些凭据不用于用户登录。
* **本地敏感数据**　[剪贴板监听](src-tauri/src/clipboard.rs) 按格式排除部分凭据，无法覆盖所有密码和令牌。速查项、导出的 JSON 和全文索引没有同样的过滤。不要将密钥写进速查项或放进索引目录，分享 JSON 前先检查内容。

## 🔒 安全与隐私声明
* **纯本地数据闭环**：所有文件全文索引、OCR 提取文本、常用速查项及剪贴板记录仅存于本机应用数据目录（`flashfind.db`），无遥测、无云端上传。
* **敏感凭证保护**：剪贴板监听会过滤特定格式的私钥、API Key 与 Bearer Token。普通密码等内容仍可能被记录，可从偏好设置关闭监听。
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
