<div align="center">

<img src="assets/icon.svg" width="84" height="84" alt="手边 At Hand" />

# 手边 · At Hand

**趴在桌边的离线全能工作搭子**

Rust + Tauri 2 驱动 · macOS & Windows 双端原生 · ~7.5 MB · 100% 本地离线、零遥测

[官网在线体验与下载](https://fanfan-le.github.io/at-hand/) · [GitHub Releases](https://github.com/fanfan-le/at-hand/releases/latest)

</div>

---

## 核心能力

### 1. 灵宠「随手口袋」与 VDI 投递
- **打开随手口袋**：点主面板的「随手口袋」（紧凑窗口显示「口袋」），右键灵宠，或在面板内按 `Ctrl / ⌘ + 6`。空口袋也能打开，支持选取文件、拖入文件，或复制文件后在口袋里按 `Ctrl / ⌘ + V` 粘贴。
- **直接拖给灵宠挂起**：把微信、聊天工具或桌面上的文件直接拖到屏幕边上的悬浮灵宠身上，灵宠静默「叼住」并亮起文件数量角标，不打断当前窗口。
- **文件圆环**：悬停黄色数量角标，查看最近加入的 6 个文件。点击文件复制路径，点圆心「全部」打开口袋，移出圆环自动收起。
- **聊天附件**：已下载的文件优先保留原路径。Windows 也支持提供标准文件描述和内容的附件，单次最多 64 MiB，复制的是临时路径，正常退出手边时清理。macOS 需要聊天工具提供本地文件路径。如果聊天工具没有交出可读文件，请先下载或另存后再拖入。
- **一键复制路径与批量加工**：悬停或点击灵宠展开后，可一键复制单个或全部文件路径、定位原文件、复制系统文件对象、多图纵拼长图 / 横拼对比、首图转 PNG / JPG、打包带时间戳 ZIP。
- **暂存上限可配置**：默认最多暂存 10 个文件，可在「偏好设置」或「随手口袋」自由调整（1–50 个）。
- **合规 VDI 单向投递**：向 IT 授权导入目录复制文件、打包 ZIP 或解压到独立文件夹，确认后执行，投递记录仅留本机。

### 2. 截屏全链路：吸色 · 钉图 Diff · 30 秒报错回看 · 识字 · 报告
- **放大镜顺手吸色**：截图悬停放大镜实时显示像素色块与 `#HEX`，按 `C` 复制 HEX、按 `Shift + C` 复制 `RGB`。
- **复制钉图文字**：鼠标移到钉图上，点「复制文字」，或聚焦钉图后按 `O`。首次使用本机识字，之后可直接复用结果。`Ctrl / ⌘ + C` 仍复制图片。对比时仅处理本张钉图，不含叠加的另一张图。快捷键可在偏好设置调整。
- **两张钉图叠加 Diff 对比**：钉住 2 张及以上截图后，点钉图右上角对比按钮即可切换 **卷帘拖动 / 半透明叠图 / 像素差异高亮（带差异百分比）**。
- **30 秒纯内存闪过报错回看**：默认关闭、不写磁盘。在「工具箱 → 隐私」开启后每 3 秒缓存 1 帧（最多 10 帧 / 18 MiB），错过闪退或 Toast 报错时点「回看」即可用时间轴切回并框选识字。
- **离线 OCR、标注与问题报告**：macOS 使用原生 Vision、Windows 使用系统 OCR；支持框选识字自动复制、接长图、读二维码、提取表格、遮挡敏感行，以及最多 8 张图的问题报告拼接导出。

### 3. 上下文自动变身与秒级本地检索
- **按前台软件自动排序**：呼出面板前纯本地识别当前前台应用（不记录窗口标题、不联网），自动切换 **编程 / 沟通 / 浏览 / 远程 VDI** 模式，把最匹配的速查类型顶到第一屏，支持一键暂停。
- **统一检索**：同时搜索本地文档正文（PDF / Word / Excel / PPT / 代码 / 日志）、图片 OCR 文字、剪贴板历史与常用速查库（支持中文全拼与拼音首字母）。
- **划词处理与顺序填表**：选中文字按 `Ctrl + Shift + 6` 提取链接/邮箱/IP 或转换格式；多选记录可合并、对比，或按 `F8` 在目标表单中逐格顺序粘贴；常用开票资料可单独复制抬头或税号。

### 4. 19 位悬浮伙伴与陪伴微情绪
- **全局换色**：4 位石犀 + 15 位机械伙伴，点选任意一位即可同步更换悬浮入口与整套面板配色；支持贴边停靠或自由摆放，默认**悬停预览**。停留 300 毫秒即可查看，移开约半秒自动收起。点击或滚动后保持展开，点击外部或按 Esc 收起。在「偏好设置 → 灵宠唤出方式」可改为「悬停直接展开」或「仅点击展开」。
- **最高层级不遮挡**：呼出面板自动置顶于浏览器与全屏空间之上，用完自动收起。
- **微情绪与柔和护眼**：叼住文件、复制成功时灵宠会做出轻盈反馈；可选每 45 分钟柔和护眼/喝水轻提醒（支持关闭或调整间隔），并在本机记录每周陪伴小统计。

<p align="center">
  <img src="assets/companion-atlas.png" width="492" alt="四款石犀与十五款机械伙伴，右下角是拖入文件时出现的送货无人机"/><br/>
  <b>4 位石犀 · 15 位机械伙伴 · 拖文件自动变身送货无人机</b>
</p>

---

## 安装与首次使用

从 [官网](https://fanfan-le.github.io/at-hand/#downloads) 或 [GitHub Releases](https://github.com/fanfan-le/at-hand/releases/latest) 下载对应系统的安装包：

- **macOS（Apple Silicon / Intel）**
  1. 打开 APFS DMG，将「手边 At Hand」拖入 `Applications`，推出安装盘后从「应用程序」打开（若拖不动，可选中应用依次按 `⌘C`、`⇧⌘A`、`⌘V`）。
  2. 若当前版本未经过 Apple 公证，首次打开遇到验证提示请核对发布来源与版本，参阅 [Apple 首次打开说明](https://support.apple.com/zh-cn/102445)。
  3. **录屏权限提示**：截图与 30 秒回看需要「系统设置 → 隐私与安全性 → 录屏与系统录音」权限。覆盖更新临时签名版后，若开关已开启仍无法截屏，请先选中「手边 At Hand」点左下角 `-` 移除旧条目，再点 `+` 重新添加并重启手边。
- **Windows（x64）**
  1. 下载安装包后可在官网对照 EXE 的 SHA-256（PowerShell 运行 `Get-FileHash "安装包路径" -Algorithm SHA256`）。
  2. 若启动后未见主窗口，悬停/点击屏幕边缘悬浮伙伴或按 `Alt + Space` 即可呼出。

已安装用户可随时在「偏好设置 → 检查更新」升级（应用也会在启动时及此后每小时静默检查，确认后才安装）。

---

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `⌥ Space` / `Alt + Space` | 呼出或收起手边面板 |
| `⌘ / Ctrl + Shift + 1` | 区域截图（悬停按 `C` 复制 HEX、`Shift + C` 复制 RGB） |
| `⌘ / Ctrl + Shift + 2` | 框选识字并直接复制 |
| `Ctrl + Shift + 6` | 划词处理（双端均为 Control，可在工具箱关闭） |
| `F8` | 顺序粘贴多选文本队列 |
| `⌘ / Ctrl + 1–5` | 切换 最近 / 常用 / 文件 / 剪贴板 / VDI 投递 |
| `⌘ / Ctrl + N` / `,` | 新增常用速查 / 打开偏好设置 |
| `O` / `Shift + P` | 截图内提取文字 / 钉图（2 张以上可叠加 Diff 对比） |

> 截图与识字快捷键均可在「偏好设置 → 截图快捷键」自定义，支持单键 `F1–F24` 或任意组合键。

---

## 隐私与本地架构

- **纯本地数据闭环**：文件索引、OCR、剪贴板记录、随手口袋加工与上下文识别全部在本机运行，无遥测、无云端同步。只有你在划词处理里主动点「翻译」或「网页搜索」并确认时，才会在浏览器打开对应页面。
- **敏感缓存默认关闭**：剪贴板监听会过滤常见格式的私钥与 API Token；30 秒回看与剪贴板图片历史默认关闭、仅存内存不落盘，关闭开关或退出应用即清空。
- **本地存储位置**：索引与常用库保存于系统应用数据目录（`flashfind.db`），可在「工具箱 → 备份」导出明文 JSON（导出前请检查敏感信息）。

---

## 开发与发布

### 环境要求
- Node.js 22+
- Rust stable toolchain
- macOS（Xcode Command Line Tools）或 Windows（WebView2 + MSVC）

### 本地开发与测试
```bash
npm ci
npm run tauri:dev

# 前端与官网构建
npm run build
npm run website:build

# 运行单元测试（Node + Rust）
node --test tests/capture.test.cjs tests/companions.test.cjs tests/records.test.cjs
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

### macOS 安装盘与可选 Apple 公证
本地运行 `npm run tauri:build` 与 CI 共用 `scripts/tauri.mjs` + `scripts/package-dmg.sh`：先构建 `.app`，再生成干净的 APFS 安装盘并自动做只读挂载、签名与逐文件校验。若本地仅验证打包且无更新签名私钥，可运行：

```bash
npm run tauri:build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

如需正式签名与公证，在仓库 Actions Secrets 中配置 `APPLE_CERTIFICATE`（Base64 `.p12`）、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_ID`、`APPLE_PASSWORD`、`APPLE_TEAM_ID`（参阅 [Tauri macOS 签名文档](https://v2.tauri.app/distribute/sign/macos/)）。

### 发布新版本
1. 同步更新 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 与 `src-tauri/tauri.conf.json` 中的 `version`；
2. 更新 `.github/workflows/release.yml` 中的发布说明；
3. 以 `release: vX.Y.Z` 为提交标题推送到 `main`（自动构建 macOS arm64/x64 + Windows x64、发布 GitHub Release、生成 `latest.json` 并同步部署官网）。
