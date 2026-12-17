<div align="center">

<img src="assets/icon.svg" width="82" alt="手边图标" />

<h1>手边 · At Hand</h1>

<strong>刚复制的地址、刚改过的文件、刚截下的重点，都在手边。</strong>

<p>macOS 与 Windows 桌面工具<br/>本地搜索 · 剪贴板历史 · 常用速查 · 离线 OCR · VDI 文件投递</p>

<p>
  <a href="https://fanfan-le.github.io/at-hand/#downloads"><img src="https://img.shields.io/badge/下载_macOS-Apple_Silicon_·_Intel-152743?style=for-the-badge" alt="下载 macOS 版" /></a>
  <a href="https://fanfan-le.github.io/at-hand/#downloads"><img src="https://img.shields.io/badge/下载_Windows-x64-1963dd?style=for-the-badge" alt="下载 Windows 版" /></a>
</p>

<p>
  <a href="https://github.com/fanfan-le/at-hand/releases/latest"><img src="https://img.shields.io/github/v/release/fanfan-le/at-hand?label=Release&amp;color=2563eb" alt="最新发布" /></a>
  <img src="https://img.shields.io/badge/Tauri-2-087f8c" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Rust-React_·_TypeScript-5268bb" alt="Rust 与 React" />
</p>

<p>
  <a href="#start">快速上手</a> · <a href="#capture">截图与钉图</a> · <a href="#dock">悬浮入口</a> · <a href="#find">搜索与速查</a> · <a href="#keys">快捷键</a> · <a href="#privacy">隐私</a> · <a href="#dev">开发</a>
</p>

<img src="assets/overview.svg" alt="手边示意图，左侧搜索春季展览，右侧高亮会议时间并钉在桌面" width="100%" />

</div>

> [!NOTE]
> [v0.1.5](https://github.com/fanfan-le/at-hand/releases/tag/v0.1.5) 带来了 4 款石犀伙伴、随伙伴切换的面板配色、VDI 双栏拖拽投递和 F1–F24 快捷键。已安装手边的用户可打开「偏好设置 → 检查更新」。升级后，发现新版本时会自动提醒。

<a id="start"></a>

## 第一次使用

1. 从[官网](https://fanfan-le.github.io/at-hand/#downloads)或 [GitHub Releases](https://github.com/fanfan-le/at-hand/releases/latest) 选择你的系统和处理器。macOS 版尚未经过 Apple 公证。从「闪找 FlashFind」升级前请先退出旧版，应用标识和数据库目录保持不变。
2. 按 **Option + Space**（macOS）或 **Alt + Space**（Windows）唤起手边。在偏好设置中选择文件夹，按需开启图片文字识别和剪贴板记录。
3. 输入文件名、正文片段或拼音首字母。按 ↑ ↓ 切换结果，回车打开文件或复制内容。也可以先在[官网试一试](https://fanfan-le.github.io/at-hand/#demo)。

**Windows 下载和启动**　v0.1.5 的 EXE 和 MSI 没有 Windows 发布者签名。浏览器提示「不常下载」时，请先核对来源和校验值。若提示恶意文件或哈希不符，请停止安装。若启动后没有主窗口，请查看右侧悬浮伙伴或系统托盘。出现异常时请记录 Windows 版本、系统架构和错误提示，反馈前遮盖个人路径。

<a id="capture"></a>

## 框出重点，钉在桌面

**只想复制屏幕上的一行字？** 在手边面板按 `⌘ / Ctrl + Shift + 2`，框住文字，松开鼠标就会离线识别并复制，悬浮入口显示耗时。仅在允许截屏和复制的环境中使用。识别失败不会清空原剪贴板。

复制网址、编号时建议先核对。普通截图框选后按 `O` 或点「提取文字」，可以修改结果再复制。Windows 使用系统 OCR 语言包，macOS 使用 Vision。只识别选区和已绘制的标注，不上传图像。开启剪贴板历史后，复制的文字也会按现有设置保存在本机。

从面板点剪刀，或按 `⌘ / Ctrl + Shift + 1`。手边隐藏后，在面板所在屏幕拖出选区。工具条随选区出现，标注和导出都使用原图像素。

| 你想做的事 | 操作 |
| --- | --- |
| 精调选区（开发版） | 放大镜显示原图像素。拖动边角调整范围，拖动尺寸标签移动选区。方向键移动 1 像素，Shift 加方向键调整右边或下边，双击选区复制。 |
| 给同事指出问题 | 画箭头、矩形或椭圆，用画笔圈出细节，点「文字」输入说明，回车完成文字。 |
| 标出时间或遮住信息 | 用「高亮」保留底下的文字。要隐藏内容时用「遮挡」覆盖完整区域，导出前再检查一次。 |
| 对照原图继续工作 | 点「钉图」或按 `Shift + P`，截图在原位置保持置顶。拖动图片换位置，滚轮缩放，双击复原。移入图片可复制、保存或关闭。 |
| 复制或存档 | 按 `⌘ / Ctrl + C` 复制，`⌘ / Ctrl + S` 保存 PNG。只输出选区和标注。按 `Esc` 取消截图，已有剪贴板内容不变。 |

Windows 从当前显示器读取画面。macOS 需要屏幕录制权限，截屏时使用私有临时目录，读取后清理。钉图仅保留在本次运行中，重要图片请另存。图片不会写进手边的文字剪贴板历史。

<a id="dock"></a>

## 选一个顺手的悬浮入口

在「偏好设置 → 悬浮入口」里选造型和位置。共有 19 款伙伴，选择时可预览配色，点击「保存设置」后搜索、详情和投递面板同步换色。初次使用默认由探头小犀在右侧居中探出半个身子。已有的伙伴和停靠位置会保留。系统开启减少动态效果时保持静止。

<p align="center">
  <img src="assets/shixi.png" width="290" alt="四款石犀伙伴，左上探头、右上打盹、左下递信、右下捧星"/><br/>
  <b>探头小犀　·　瞌睡小犀　·　飞递小犀　·　星愿小犀</b>
</p>

<table>
<tr>
<td align="center" width="33%"><img src="assets/otter.svg" height="70" alt="歪头眨眼的小海獭"/><br/><b>小海獭</b><br/>从屏幕边探出脸，容易找到</td>
<td align="center" width="33%"><img src="assets/bunny.svg" height="70" alt="兔子"/><br/><b>奶糖兔</b><br/>浅色轮廓，在深色背景上容易辨认</td>
<td align="center" width="33%"><img src="assets/cat.svg" height="70" alt="星星猫"/><br/><b>星星猫</b><br/>深色尖耳，适合浅色桌面</td>
</tr>
<tr>
<td align="center"><img src="assets/panda.svg" height="70" alt="团子熊猫"/><br/><b>团子熊猫</b></td>
<td align="center"><img src="assets/fox.svg" height="70" alt="枫叶狐"/><br/><b>枫叶狐</b></td>
<td align="center"><img src="assets/dino.svg" height="70" alt="薄荷龙"/><br/><b>薄荷龙</b></td>
</tr>
<tr>
<td align="center"><img src="assets/bot.svg" height="70" alt="蓝莓机甲"/><br/><b>蓝莓机甲</b></td>
<td align="center"><img src="assets/duck.svg" height="70" alt="柠檬鸭"/><br/><b>柠檬鸭</b></td>
<td align="center"><img src="assets/astro.svg" height="70" alt="小宇航员"/><br/><b>小宇航员</b></td>
</tr>
<tr>
<td align="center"><img src="assets/whale.svg" height="70" alt="海盐鲸"/><br/><b>海盐鲸</b></td>
<td align="center"><img src="assets/jelly.svg" height="70" alt="樱花水母"/><br/><b>樱花水母</b></td>
<td align="center"><img src="assets/ghost.svg" height="70" alt="月光幽灵"/><br/><b>月光幽灵</b></td>
</tr>
<tr>
<td align="center"><img src="assets/frog.svg" height="70" alt="青柠蛙"/><br/><b>青柠蛙</b></td>
<td align="center"><img src="assets/mushroom.svg" height="70" alt="莓果菇"/><br/><b>莓果菇</b></td>
<td align="center"><img src="assets/shiba.svg" height="70" alt="橘子柴"/><br/><b>橘子柴</b></td>
</tr>
</table>

- **贴边**　选择左、右、上、下任一侧。直接拖动可调整位置或换边，松手后吸附到最近的一侧。
- **自由摆放**　把入口拖到顺手的位置。保存相对位置，切换造型仍沿用该位置。「恢复默认」可以找回右侧入口。
- **展开和收起**　点击入口展开。点面板外、点击「收起」或闲置 45 秒可收回。编辑、打开设置、投递、保留临时改写或下载更新时暂停自动收起。托盘可暂时隐藏入口。
- **窗口大小**　紧凑窗口为 552 × 336，双栏窗口为 864 × 540，最小为 420 × 320。宽度不足 700 时，点「查看详情」切换到预览。拖动面板顶部空白处可临时移动，调整过的尺寸会保留。

<a id="find"></a>

## 搜索与速查

首页交错展示最近复制的文字、最近修改的已索引文件和常用项。首次启动不写入示例条目。旧条目无需迁移，在「常用」右侧可按类型筛选。

| 要做的事 | 操作 |
| --- | --- |
| 复制地址或端口 | 搜到 `10.20.12.13:8080` 这样的地址，按 F1 查看详情，可单独复制主机或端口。 |
| 查开票资料 | 按行保存「名称：示例公司」「税号：示例税号」，详情里点字段复制单项，回车复制整份。 |
| 回复客户 | 在详情里临时改写话术后复制。切换条目后恢复原文，修改模板请用编辑按钮。 |
| 投递文件到云桌面 | 点击搜索框下方「VDI 投递」，或选中一个文件，按 `⌘ / Ctrl + 5` 带入。 |

### 1. 常用速查库
* 支持 5 大分类：**`IP / 端口`**、**`常用网址`**、**`开票 / 财务信息`**、**`命令 / SQL`**、**`话术 / 常用文本`**。
* 支持按类型筛选、标签管理、置顶与按使用频率智能排序。
* 支持 **中文全拼 & 拼音首字母检索**（例：`kp` → 开票、`cd` → 禅道、`fp` → 发票）。
* 支持 **团队配置 JSON 一键导出 / 导入**，方便团队沉淀共享常用内网入口与标准模板。

### 2. 本地文档全文 + 离线 OCR 引擎
* 后台增量索引，按文件修改时间（`mtime`）跳过未变动文件，自动清理已删除记录。
* 在「全部」或「文件」中打开「文件格式」，可选 PDF、Word、PPT、表格、图片、文本文档、代码、配置或已索引的具体扩展名。选择后保留搜索词，切换到文件结果，按格式筛选后再返回前 30 项。选择「全部格式」可取消筛选。
* **支持的文件类型（35+ 格式）**：
  * **办公文档**：`.pdf`、`.docx`、`.xlsx`、`.xls`、`.ods`、`.pptx`（带页码标记）
  * **图片离线 OCR**：`.png`、`.jpg`、`.jpeg`、`.webp`、`.bmp`（自动调用 macOS Vision / Windows WinRT 原生离线 OCR，无需下载几百 MB 的额外模型）
  * **代码、日志与纯文本**：`.txt`、`.md`、`.json`、`.yaml`、`.yml`、`.toml`、`.csv`、`.tsv`、`.log`、`.xml`、`.html`、`.ini`、`.conf`、`.sql`、`.sh`、`.rs`、`.ts`、`.tsx`、`.js`、`.py`、`.go`、`.java`、`.vue` 等

### 3. 文字剪贴板历史

关闭监听后，首页和搜索不显示之前的剪贴板内容，旧记录仍保留。
* 轻量后台记录最近 250 条复制内容，自动识别 `url` / `ip` / `code` / `text` 类型，支持置顶与一键转存为常用速查。
* **内置隐私保护过滤**：自动跳过私钥块（`BEGIN PRIVATE KEY`）、`sk-*`、`ghp_*`、`AKIA*`、`Bearer Token` 等高危凭证，普通密码仍有可能被记录。

### 4. VDI 合规单向投递（可选）

手边在本机记住当前目录及最近 5 个其他目录。点「最近目录」切换，确认投递或保存设置后生效。目录断开时请重新挂载或另选目录。偏好设置里可移除历史记录，原文件和目录不受影响。

1. 点击主窗口的「VDI 投递」标签，或搜 `vid`、`vdi` 和「投递」进入。顶部搜索框可筛选左栏文件名。切到其他标签再回来，文件夹、筛选词和投递清单都会保留。直接切换标签不会添加文件。要带入选中文件，请在详情点「VDI 投递」或按 `⌘ / Ctrl + 5`。也可以从 Finder 或资源管理器把多个文件拖到悬浮伙伴上。
2. 左栏可浏览最近文件或选择本机文件夹。单击多选，拖到右栏或点「添加选中的文件」，双击可快速添加。右栏点「已有文件」只读查看导入目录，点「返回清单」核对待投递文件。松手仅添加到清单，确认前可移除。相同路径只保留一次，不同目录的同名文件分别保留，文件夹会被跳过。选择 IT 授权的导入目录。核对路径后点「确认投递」，手边会记住目录，后续也能在偏好设置中更换。
3. 默认按原文件逐个复制并显示实际写入路径。失败可点「重试失败项」，已成功的文件不会再次复制。投递中追加的文件需再次确认。源文件保留，重名会自动改名。目录不可用时请检查挂载或重选目录。复制完成只表示写入了该目录，云桌面侧的导入状态由企业系统决定。

**开发版的 ZIP 投递**　选「打包 ZIP」可将待投递文件合成一包，同名文件按序号区分。选「解压 ZIP」将每个压缩包展开到独立的新目录。两种方式都要确认后才写入。每包最多 2000 个条目，解压后合计最多 1 GiB，最多 32 层路径。加密包、链接和不安全路径会被拒绝。导入目录需允许创建和重命名临时目录。

### 5. 双端签名推送更新 & 官网直链下载
* 客户端内置 `tauri-plugin-updater` + Minisign 公私钥签名校验，在启动时及此后约每 6 小时自动检查，失败后会在恢复联网时或约 15 分钟后重试。发现新版本时尝试发送一次系统通知，悬浮入口和面板也会提示。可在设置里查看说明，确认后才下载安装并重启。
* 配套官网在每次发版后自动将 macOS / Windows 安装包同步至官网同源静态目录，访问者可直接一键下载，无需跳转 GitHub。

<a id="keys"></a>

## 快捷键

打开「偏好设置 → 截图快捷键」，点击要改的按键、按下新组合，再点「保存设置」。按 Esc 取消录入。可单按 F1–F24 或搭配修饰键。F1 分配给截图或框选识字后，仍可按 ⌘ / Ctrl + Enter 查看详情。v0.1.5 默认只在面板内响应，需勾选「在其他应用中也可启动截图和框选识字」才能在收起时使用。开发版首次使用默认开启全局截图，保留已保存的开关，也可从托盘启动截图或框选识字。若系统拒绝注册，换一个组合再保存。

以下为默认值。标注工具只在框选完成后响应，输入文字时不触发。

| 快捷键 | 功能说明 |
| :--- | :--- |
| `Option + Space`（macOS） / `Alt + Space`（Windows） | 全局一键呼出 / 隐藏手边浮窗 |
| `⌘ / Ctrl + K` | 回到搜索框并选中搜索词 |
| `⌘ / Ctrl + 1 / 2 / 3 / 4` | 切换最近、常用、文件、剪贴板 |
| `⌥ / Alt + 1–9` | 直接执行对应结果的主操作 |
| `⌘ / Ctrl + D` | 将剪贴板文字存为常用、定位文件或切换常用项置顶 |
| `⌘ / Ctrl + 5` | 打开 VDI 投递，确认后才复制 |
| `F1` 或 `⌘ / Ctrl + Enter` | 在窄窗口中切换列表和详情 |
| `⌘ / Ctrl + Shift + 1` | 开始框选截图 |
| `⌘ / Ctrl + Shift + 2` | 框选后立即识字并复制 |
| `O` | 框选前切换识字模式，框选后提取文字并校对 |
| `A` / `R` / `E` / `P` | 箭头、矩形、椭圆、画笔 |
| `T` / `H` / `M` | 文字、高亮、遮挡 |
| `Shift + P` | 将选区钉在桌面 |
| `⌘ / Ctrl + Z`、`⌘ / Ctrl + Shift + Z` | 撤销、重做标注 |
| `↑` / `↓` | 上下切换搜索结果并同步刷新预览 |
| `Enter` | 执行主动作（网址 → 浏览器打开；IP/开票/命令/剪贴板 → 秒复制；文件 → 默认程序打开） |
| `⌘ + N` / `Ctrl + N` | 快速新增一条常用速查项 |
| `⌘ + ,` / `Ctrl + ,` | 打开设置（监控目录 / VDI 导入目录 / 团队 JSON / 检查更新） |
| `Esc` | 逐层退出弹窗、详情、搜索词或分类筛选，最后收起浮窗 |

<a id="privacy"></a>

## 本地数据与权限

手边没有用户登录、会话或访问令牌刷新流程。桌面操作使用当前系统用户的文件权限。旧数据中的 `role` 只为导入导出兼容保留，从未承担访问控制。

* **本地请求**　[搜索框](src/App.tsx) 通过 [前端 API](src/api.ts) 调用 Tauri 的 `search_all`。[Rust 命令](src-tauri/src/commands.rs) 从进程共享状态取出 [SQLite 数据库](src-tauri/src/db.rs)，查询速查项、文件和剪贴板，将结果返回窗口。此过程不发送登录请求，也不携带 Bearer Token。
* **VDI**　[投递标签页](src/components/VdiPanel.tsx) 传入源文件路径和用户确认的目标目录。[后端](src-tauri/src/commands.rs) 核对已保存的路径后执行文件复制或 ZIP 投递。目录权限和挂载由操作系统及企业环境管理，手边不收集云桌面密码，也不能验证该目录是否经过 IT 授权。
* **软件更新**　[客户端配置](src-tauri/tauri.conf.json) 包含公开的更新地址和签名验证公钥。启动后会检查更新。[发布工作流](.github/workflows/release.yml) 通过 GitHub Actions Secrets 获取发布令牌、更新签名私钥及口令，[官网部署](.github/workflows/pages.yml) 使用工作流权限。这些凭据不用于用户登录。
* **本地敏感数据**　[剪贴板监听](src-tauri/src/clipboard.rs) 按格式排除部分凭据，无法覆盖所有密码和令牌。速查项、导出的 JSON 和全文索引没有同样的过滤。不要将密钥写进速查项或放进索引目录，分享 JSON 前先检查内容。

### 安全与隐私
* **纯本地数据闭环**：所有文件全文索引、OCR 提取文本、常用速查项及剪贴板记录仅存于本机应用数据目录（`flashfind.db`），无遥测、无云端上传。
* **敏感凭证保护**：剪贴板监听会过滤特定格式的私钥、API Key 与 Bearer Token。普通密码等内容仍可能被记录，可从偏好设置关闭监听。
* **合规边界**：VDI 单向投递功能仅向用户显式配置的 IT 授权目录写入确认的文件、ZIP 或解压目录，不涉及任何绕过隔离或违规外传行为。

<a id="dev"></a>

## 本地开发

运行 `npm run dev` 可浏览前端示例。浏览器使用示例画面进行标注，也可以主动选择本地图片。钉图仅在当前网页内浮动。桌面置顶、离线识字与系统全局快捷键需运行 Tauri 客户端。

### 本地环境要求
* **Node.js** `>= 20`（推荐 v22）
* **Rust** `stable`（`rustc` + `cargo`）

### 本地运行命令
```bash
# 1. 安装桌面端前端依赖
npm ci

# 2. 启动 Rust + React 桌面开发模式（热重载）
npm run tauri:dev

# 3. 单独构建校验桌面端前端与 Rust
npm run build
cargo check --manifest-path src-tauri/Cargo.toml

# 4. 本地预览与构建配套官网
npm --prefix website ci
npm run website:dev
npm run website:build
```

### 发布新版本（自动打包双端 + 推送客户端更新 + 同步官网直链）
1. 同步更新 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 和 `src-tauri/tauri.conf.json` 中的 `version`（例如改为 `0.2.0`）；
2. 更新发布说明。推送到 main 时，如果提交标题为 `release: v0.2.0` 且变更了 Tauri 版本配置，工作流会核对版本并自动发布，无需再推送标签。也可以使用下面的标签方式。
   ```bash
   git add -A
   git commit -m "chore(release): bump version to v0.2.0"
   git push origin main
   git tag v0.2.0
   git push origin v0.2.0
   ```
3. 接下来全部自动完成：
   * `release.yml` 自动在云端构建 **macOS (arm64 + x64)** 与 **Windows (x64)** 安装包，使用仓库 Secret `TAURI_SIGNING_PRIVATE_KEY` 签署应用更新并生成 `latest.json`。
   * Windows 发布者签名可选。若持有允许在 CI 导入的受信代码签名证书，将其 Base64 编码和密码分别配置为仓库 Secrets `WINDOWS_SIGNING_PFX_BASE64` 和 `WINDOWS_SIGNING_PFX_PASSWORD`。两项均未配置时仅签署应用更新。配置后，发布前会校验 EXE 和 MSI 的 Authenticode 签名。即便签名有效，新文件仍可能触发浏览器提醒。
   * 已安装旧版本的客户端下次打开或点“检查更新”即可一键平滑升级；
   * 发布成功后直接调用 `pages.yml`，校验版本、大小及可用的 SHA-256，把最新双端安装包同步至官网 `downloads/` 目录供直接下载。

<details>
<summary>技术架构与源码目录</summary>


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
at-hand/
├── src/                          # React + TypeScript 桌面浮窗前端
│   ├── App.tsx                   # 主浮窗：统一搜索、键盘导航、右侧预览、更新检查
│   ├── api.ts                    # Tauri IPC 封装（含浏览器预览降级）
│   ├── shot/                     # 选区、标注、PNG 输出与钉图
│   └── components/
│       ├── QuickItemModal.tsx    # 新增/编辑常用速查项弹窗
│       ├── Island.tsx            # 可拖动的悬浮入口
│       ├── VdiPanel.tsx          # 在主窗口切换导入目录、核对并投递文件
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
│       ├── screenshot.rs         # 桌面捕获、钉图窗口和图片导出
│       ├── commands.rs           # 主面板 IPC 命令
│       └── lib.rs                # 插件注册、全局快捷键与系统托盘
├── website/                      # 配套官网（React + Vite + GitHub Pages）
│   └── src/App.tsx               # 在线交互演示 + 同源直链安装包下载
└── .github/workflows/
    ├── release.yml               # 打 Tag 自动编译 macOS(arm64/x64) + Windows(x64) 并发布更新
    └── pages.yml                 # 自动同步最新安装包并部署配套官网到 GitHub Pages
```

</details>

<details>
<summary>常用项搜索基准测试</summary>

在项目根目录执行以下命令可复现常用项搜索基准。在内存 SQLite 中写入 5,000 条模拟记录，对每种查询计时 25 次，输出中位数和第 95 百分位数。计时不含窗口唤起、文件检索和渲染。

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml quick_search_benchmark -- --ignored --nocapture
```

</details>

## 🗺️ Roadmap
- [x] Rust + Tauri 2 低内存双端浮窗框架与系统托盘
- [x] SQLite FTS5 中文分词 + 拼音首字母极速搜索
- [x] PDF / Word / Excel / PPT / 代码日志 + 原生离线 OCR
- [x] 常用 IP / 网址 / 开票 / 命令速查与团队 JSON 共享
- [x] GitHub Releases 签名推送更新 + 配套官网同源直链下载
- [ ] 文件实时变更监听（`notify` crate 文件系统事件驱动增量更新）
- [ ] 可选接入企业内部大模型（OpenAI 兼容接口）实现多文档摘要与问答
- [ ] 支持自定义全局呼出快捷键与亮/暗双主题切换
