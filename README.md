# 闪找 FlashFind

> **Rust + Tauri 2 驱动的低内存双端（macOS & Windows）桌面离线速查浮窗** — 面向 **研发 / 市场 / 财务**，一键呼出秒找常用 IP、网址、开票信息、命令话术、本地文档正文、截图 OCR 文字与剪贴板历史。

- **配套官网**：`https://fanfan-le.github.io/flashfind/`
- **开源仓库**：`https://github.com/fanfan-le/flashfind`
- **推送更新源**：`https://github.com/fanfan-le/flashfind/releases/latest/download/latest.json`

---

## 核心特性

1. **极致低内存双端原生体验**：Rust 后端 + 系统原生 WebView，空载内存约 **35–55 MB**，安装包约 **10 MB**，支持 macOS（Apple Silicon & Intel）和 Windows 10/11。
2. **常用速查与一键直达**：分类保存常用 **IP/端口、内网网址、公司开票信息、命令/SQL、回复话术**，支持中文拼音首字母（如 `kp` 搜开票）秒找，回车直接打开网页或复制并自动隐藏浮窗，支持团队 JSON 一键导入导出。
3. **本机全文 + 离线 OCR 搜索**：SQLite FTS5 倒排索引，穿透解析 `PDF / Word / Excel / PPT / 代码 / 日志`，并直接调用 **macOS Vision / Windows WinRT 原生离线 OCR** 提取截图与发票照片文字——**100% 离线、零 API Key、封闭 VDI 也能直接跑**。
4. **安全剪贴板留痕 + VDI 合规单向投递**：后台轻量记录剪贴板历史（自动跳过私钥、API Token），一键沉淀为常用速查；支持配置 IT 授权的 VDI 单向导入目录，搜到文件一键投递。
5. **自动推送更新**：内置 `tauri-plugin-updater` + Minisign 签名校验，发版打 Tag 后自动推送更新到所有双端客户端。

---

## 本地开发与调试

```bash
# 1. 安装桌面端依赖
npm install

# 2. 启动桌面真机开发模式（Rust + React 热重载）
npm run tauri:dev

# 3. 启动配套官网本地预览
npm --prefix website install
npm run website:dev
```

---

## GitHub 托管、双端云构建与自动推送更新配置

本仓库已内置两条全自动 GitHub Actions 流水线：
- `.github/workflows/release.yml`：推送 `v*` Tag 自动编译 **macOS (arm64 + x64) + Windows (x64)** 安装包，签名并生成 `latest.json` 发布到 GitHub Releases。
- `.github/workflows/pages.yml`：推送 `main` 分支自动构建并部署配套官网到 GitHub Pages。

### 首次发布 3 步配置
1. 在 GitHub 账号 `fanfan-le` 下创建仓库 `flashfind`，推送当前代码：
   ```bash
   git push -u origin main
   ```
2. 在仓库 **Settings → Secrets and variables → Actions** 中添加更新签名私钥（本机已自动生成在 `~/.tauri/flashfind.key`，切勿提交到仓库）：
   - `TAURI_SIGNING_PRIVATE_KEY`：粘贴 `~/.tauri/flashfind.key` 的完整内容
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：留空（若生成时未设密码）
3. 在仓库 **Settings → Pages → Build and deployment** 中将 Source 设为 **GitHub Actions**。
4. 推送首个版本标签触发双端打包与自动更新推送：
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
