"""Prepare a verified At Hand bundle and optionally update an existing AI Space entry."""
import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
HOME = Path(os.getenv("LOCALAPPDATA") or Path.home() / ".local/share") / "AtHandPublisher"
REPO = "https://github.com/fanfan-le/at-hand"
ARCH = {"Windows-x64": "x64-setup.exe", "macOS-Apple-Silicon": "aarch64.dmg", "macOS-Intel": "x64.dmg"}
GUIDE = "00-使用说明.txt"
VERSION = r"\d+\.\d+\.\d+"
LIMIT = 300 * 1024 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


# A version bump alone does not invalidate license notices. Dependency changes need review.
def dependencies():
    npm = json.loads((ROOT / "package-lock.json").read_text("utf8"))
    npm.pop("version")
    npm["packages"][""].pop("version")
    rust = (ROOT / "src-tauri/Cargo.lock").read_text("utf8")
    rust = re.sub(r'(?m)^name = "flashfind"\nversion = "[^"]+"', "flashfind", rust)
    return sha((json.dumps(npm, sort_keys=True) + rust).encode())


# Keep the private destination and all browser data outside the public repository.
def target(url):
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password
            and re.fullmatch(r"/applications/[\w-]+", parsed.path)
            and not parsed.query and not parsed.fragment, "请配置不带查询参数的 HTTPS 作品详情页地址")
    return url


# Only import the public examples, instructions and notices. No installers or extra files.
def template_files(source):
    items = {}
    with zipfile.ZipFile(source) as z:
        for file in z.infolist():
            name = file.filename
            if name != GUIDE and not re.fullmatch(r"(?:示例文件|第三方许可)/(?:npm/)?[^/\\]+\.txt", name):
                continue
            require(file.file_size <= 16 * 1024 * 1024 and name not in items, "模板附件异常")
            items[name] = z.read(file)
    require(GUIDE in items and "第三方许可/Rust-NOTICES.txt" in items
            and any(n.startswith("示例文件/") for n in items), "模板缺少使用说明、示例或许可文件")
    return items


# Pin approved static attachments and the dependency set for future releases.
def configure(url, source):
    url = target(url)
    items = template_files(source)
    HOME.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(HOME / "template.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in items.items():
            z.writestr(name, data)
    config = {"url": url, "dependencies": dependencies(), "template": sha((HOME / "template.zip").read_bytes())}
    (HOME / "config.json").write_text(json.dumps(config, indent=2), "utf8")
    print("已保存到本机", HOME)


# Fetch only fixed GitHub paths. Limit reads and never print redirected download URLs.
def download(path, limit):
    with urllib.request.urlopen(REPO + path, timeout=90) as response:
        data = response.read(limit + 1)
    require(0 < len(data) <= limit, "发布资源为空或超过大小限制")
    return data


# GitHub's release asset list exposes a SHA-256 for each attachment without needing a token.
def release(version, fetch=download):
    require(re.fullmatch(VERSION, version), "请使用正式版本号")
    tag = "v" + version
    html = fetch("/releases/expanded_assets/" + tag, 4 * 1024 * 1024).decode()
    base = "/releases/download/" + tag + "/"
    files = {folder + "/" + tag + "_" + suffix: tag + "_" + suffix for folder, suffix in ARCH.items()}
    files["latest.json"] = "latest.json"
    blobs = {}
    for path, name in files.items():
        # Match the digest in this attachment's row, never a neighboring installer.
        rows = [row for row in html.split("</li>") if f'href="/fanfan-le/at-hand{base}{name}"' in row]
        hashes = set(re.findall(r"sha256:([0-9a-f]{64})", rows[0])) if len(rows) == 1 else set()
        require(len(hashes) == 1, f"缺少 {name} 或其校验值。请等双端正式发布完成后再试")
        data = fetch(base + name, LIMIT if name != "latest.json" else 1024 * 1024)
        require(sha(data) in hashes, name + " 校验失败")
        blobs[path] = data
    manifest = json.loads(blobs.pop("latest.json"))
    require(manifest["version"] == version, "更新清单版本不一致")
    bullets = [line[2:].replace("**", "").replace("\u3000", "。").strip()
               for line in manifest["notes"].splitlines() if line.startswith("- ")]
    require(bullets, "未找到发布说明，请检查正式版更新清单")
    return blobs, tag + " " + "".join(bullets)


# Retain the previous installation guide, replacing only its release-specific paragraph and links.
def bundle(home, version, blobs, notes):
    items = template_files(home / "template.zip")
    guide = items[GUIDE].decode("utf-8-sig").replace("\r\n", "\n")
    parts = guide.split("\n\n", 2)
    require(len(parts) == 3 and parts[2].startswith("一、"), "使用说明模板格式已变更")
    for name in [GUIDE, "第三方许可/Rust-NOTICES.txt"]:
        text = "\n\n".join([parts[0], notes, parts[2]]) if name == GUIDE else items[name].decode("utf-8-sig")
        # Windows installer filenames use an underscore immediately after the version.
        items[name] = re.sub(r"v" + VERSION + r"(?=\b|_)", "v" + version, text).encode("utf-8-sig")
    items["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {name}\n" for name, data in blobs.items()).encode()
    dest = home / f"At-Hand-{version}-Windows-macOS.zip"
    with tempfile.TemporaryDirectory(dir=home) as folder:
        tmp = Path(folder) / dest.name
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in {**items, **blobs}.items():
                z.writestr(name, data)
        require(tmp.stat().st_size <= LIMIT, "ZIP 超出 300 MB")
        with zipfile.ZipFile(tmp) as z:
            require(z.testzip() is None and all(z.read(k) == v for k, v in blobs.items()), "ZIP 校验失败")
        tmp.replace(dest)
    return dest


# Only touch the version paragraph and release link. Keep all author-edited instructions intact.
def updated_guide(original, old, new, notes):
    link = REPO + "/releases/tag/v"
    text, count = re.subn(r"(?m)^v" + re.escape(old) + r"[ \t]+[^\r\n]+", lambda _: notes, original)
    require(count == 1 and text.count(link + old) == 1, "原作品说明格式已变化，未覆盖现有内容")
    return text.replace(link + old, link + new)


# Use the normal edit form so existing media, ratings and contest snapshots remain untouched.
def edit(page, url, version, path, notes):
    require(page.url == url + "/edit", "未进入指定作品的编辑页")
    field = lambda name: page.get_by_role("textbox", name=name, exact=True)
    require(field("应用名称*").input_value() == "手边 At Hand", "作品不是手边 At Hand")
    version_box = page.get_by_role("textbox", name=re.compile(r"^版本号"))
    old = version_box.input_value().strip()
    require(re.fullmatch(VERSION, old), "无法确认作品的当前版本")
    if old == version:
        print(f"作品已是 v{version}，跳过上传")
        return
    require(tuple(map(int, old.split("."))) < tuple(map(int, version.split("."))), "拒绝回退到旧版")
    guide = field("使用与维护说明*")
    updated = updated_guide(guide.input_value(), old, version, notes)
    guide.fill(updated)
    version_box.fill(version)
    with page.expect_file_chooser() as picker:
        page.get_by_role("button", name="选择 ZIP 文件", exact=True).click()
    picker.value.set_files(str(path))
    page.get_by_text(path.name, exact=True).wait_for()
    require(page.url == url + "/edit" and version_box.input_value() == version
            and guide.input_value() == updated and field("应用名称*").input_value() == "手边 At Hand",
            "提交前检查失败，请检查作品表单")
    print(f"提交 v{old} → v{version}，请勿重复提交", flush=True)
    page.get_by_role("button", name="保存修改", exact=True).click(timeout=30000)
    page.wait_for_url(url, timeout=180000)
    page.get_by_role("heading", name="手边 At Hand", exact=True).wait_for()
    page.get_by_text(re.compile(r"^v" + re.escape(version) + r"\s*·\s*[\d.]+ MB$")).wait_for()
    print("已核实作品详情页版本", version, url)


# A dedicated browser profile lets the owner sign in normally. Never read cookies or credentials.
def browser(url, login, version=None, path=None, notes=None):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        profile = HOME / "chrome"
        # First use allows interactive sign-in without a separate setup command.
        interactive = login or not (profile / "Default").is_dir()
        context = pw.chromium.launch_persistent_context(
            str(profile), channel="chrome", headless=not interactive,
            accept_downloads=False,
        )
        try:
            page = context.pages[0] if context.pages else context.new_page()
            page.set_default_timeout(15000)
            page.goto(url + "/edit", wait_until="domcontentloaded", timeout=60000)
            if login:
                print("请在专用 Chrome 窗口登录，进入手边的编辑页后会自动关闭窗口，不会提交。", flush=True)
            elif interactive:
                print("请在专用 Chrome 窗口完成登录，进入手边编辑页后将自动继续。", flush=True)
            page.get_by_role("textbox", name="应用名称*", exact=True).wait_for(timeout=300000 if interactive else 20000)
            if login:
                require(page.url == url + "/edit" and page.get_by_role(
                    "textbox", name="应用名称*", exact=True).input_value() == "手边 At Hand", "请确认作品和账号")
                print("登录正常，可以运行 npm run aispace -- --publish")
            else:
                edit(page, url, version, path, notes)
        finally:
            context.close()


# Packaging is local by default. Submission requires the explicit publish action.
def main():
    cli = argparse.ArgumentParser(description="默认只准备交付包，不提交。使用当前仓库版本，不轮询构建。")
    actions = cli.add_mutually_exclusive_group()
    actions.add_argument("--setup", nargs=2, metavar=("URL", "ZIP"), help="使用已有交付包初始化本机配置")
    actions.add_argument("--login", action="store_true", help="在独立 Chrome 中登录或续期")
    actions.add_argument("--publish", action="store_true", help="打包后更新原作品并核对版本")
    args = cli.parse_args()
    if args.setup:
        configure(*args.setup)
        return
    require((HOME / "config.json").exists(), "请先使用 --setup 配置原作品地址与模板 ZIP")
    config = json.loads((HOME / "config.json").read_text("utf8"))
    url = target(config["url"])
    if args.login:
        browser(url, True)
        return
    require(dependencies() == config["dependencies"], "依赖已变动，请核对更新许可文件后重新 --setup")
    require(sha((HOME / "template.zip").read_bytes()) == config["template"], "模板有变动，请重新 --setup")
    version = json.loads((ROOT / "package.json").read_text("utf8"))["version"]
    print("正在校验 GitHub 正式版 v" + version, flush=True)
    blobs, notes = release(version)
    path = bundle(HOME, version, blobs, notes)
    print(notes, "\n", path, flush=True)
    if args.publish:
        browser(url, False, version, path, notes)
    else:
        print("仅生成交付包，未上传。")


if __name__ == "__main__":
    try:
        main()
    except ModuleNotFoundError:
        sys.exit("请安装 Python Playwright，再使用登录或上传功能")
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        sys.exit(f"未能完成操作，请检查网络、正式版及配置。{exc}")
    except Exception as exc:
        # Browser diagnostics may include private page content. Avoid logging them in automation.
        sys.exit(f"无法确认上传结果（{type(exc).__name__}）。请核对作品版本。登录失效时运行 npm run aispace -- --login。")
