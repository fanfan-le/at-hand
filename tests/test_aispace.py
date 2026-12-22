"""Offline publisher checks. Browser traffic only reaches an intercepted example.org form."""
import base64
import json
import runpy
import tempfile
import unittest
import zipfile
from pathlib import Path

app = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/publish-aispace.py"))
URL = "https://example.org/applications/test-entry"
OLD = "0.2.9"
NEW = "0.2.10"
NOTES = "v0.2.10 保留新增窗口。"
ORIGINAL = f"示例操作\n\nv{OLD} 上一版。\n\n版本记录 {app['REPO']}/releases/tag/v{OLD}\n问题反馈"


# Simulate GitHub's asset rows and an independent file download.
def fixture(missing="", corrupt=""):
    files = {f"v{NEW}_{suffix}": suffix.encode() for suffix in app["ARCH"].values()}
    files["latest.json"] = json.dumps({"version": NEW, "notes": "- **保留新增窗口**。"}).encode()
    rows = "".join(f'<li><a href="/fanfan-le/at-hand/releases/download/v{NEW}/{name}"></a>'
                   f'sha256:{app["sha"](data)}</li>' for name, data in files.items() if name != missing)
    if corrupt:
        files[corrupt] = b"changed"
    return lambda path, limit: rows.encode() if "expanded_assets" in path else files[Path(path).name]


class Publisher(unittest.TestCase):
    def test_complete_release(self):
        blobs, notes = app["release"](NEW, fixture())
        self.assertEqual(notes, NOTES)
        self.assertEqual(len(blobs), 3)
        with tempfile.TemporaryDirectory() as folder:
            home = Path(folder)
            with zipfile.ZipFile(home / "template.zip", "w") as z:
                z.writestr(app["GUIDE"], f"手边 v{OLD}\n\n旧说明\n\n一、示例 v{OLD}_x64-setup.exe")
                z.writestr("第三方许可/Rust-NOTICES.txt", f"手边 v{OLD}")
                z.writestr("示例文件/demo.txt", "示例")
                z.writestr("Windows-x64/obsolete.exe", "old")
                z.writestr("extra.txt", "extra")
            with zipfile.ZipFile(app["bundle"](home, NEW, blobs, notes)) as z:
                self.assertEqual(len(z.namelist()), 7)
                guide = z.read(app["GUIDE"]).decode()
                self.assertIn(NOTES, guide)
                self.assertIn(f"v{NEW}_x64-setup.exe", guide)
                self.assertNotIn(OLD, guide)
                for name, data in blobs.items():
                    self.assertEqual(z.read(name), data)
                    self.assertIn(app["sha"](data).encode(), z.read("SHA256SUMS.txt"))

    def test_incomplete_or_tampered(self):
        for fetch in [fixture(missing=f"v{NEW}_x64.dmg"), fixture(corrupt="latest.json"),
                      fixture(corrupt=f"v{NEW}_x64-setup.exe")]:
            with self.assertRaises(ValueError):
                app["release"](NEW, fetch)

    def test_unknown_guide_is_never_overwritten(self):
        with self.assertRaises(ValueError):
            app["updated_guide"]("custom text", OLD, NEW, NOTES)

    # Exercise real browser controls, ZIP selection and a single submission without a live account.
    def test_form(self):
        from playwright.sync_api import sync_playwright
        with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
            zip_path = Path(folder) / "demo.zip"
            with zipfile.ZipFile(zip_path, "w") as z:
                z.writestr("demo.txt", "test")
            browser = pw.chromium.launch(channel="chrome")
            page = browser.new_page()
            page.set_default_timeout(3000)
            form = f"""<form method="post" action="{URL}" enctype="multipart/form-data">
            <input aria-label="应用名称*" name="title" value="手边 At Hand">
            <input aria-label="版本号（当前版本）" name="version" value="{OLD}">
            <textarea aria-label="使用与维护说明*" name="guide">{ORIGINAL}</textarea>
            <button type="button" onclick="document.querySelector('#zip').click()">选择 ZIP 文件</button>
            <input type="hidden" name="preview">
            <input id="zip" name="zip" type="file" onchange="
              const file=this.files[0], reader=new FileReader();
              reader.onload=()=>{{
                this.form.elements.preview.value=reader.result;
                document.querySelector('span').textContent=file.name;
              }};
              reader.readAsDataURL(file)">
            <span></span><button>保存修改</button></form>"""
            submissions = []

            def handle(route):
                if route.request.url == URL + "/edit":
                    route.fulfill(content_type="text/html; charset=utf-8", body=form)
                elif route.request.url == URL and route.request.method == "POST":
                    submissions.append(route.request.post_data_buffer)
                    route.fulfill(content_type="text/html; charset=utf-8",
                                  body=f"<h1>手边 At Hand</h1><div>v{NEW} · 20.2 MB</div>")
                else:
                    route.abort()

            page.route("**/*", handle)
            page.goto(URL + "/edit")
            app["edit"](page, URL, OLD, zip_path, NOTES)
            with self.assertRaises(ValueError):
                app["edit"](page, URL, "0.2.8", zip_path, NOTES)
            page.get_by_label("应用名称*").fill("另一作品")
            with self.assertRaises(ValueError):
                app["edit"](page, URL, NEW, zip_path, NOTES)
            self.assertEqual(submissions, [])
            page.get_by_label("应用名称*").fill("手边 At Hand")
            app["edit"](page, URL, NEW, zip_path, NOTES)
            self.assertEqual(len(submissions), 1)
            for expected in [NOTES, "/tag/v" + NEW, "示例操作", "问题反馈", "demo.zip"]:
                self.assertIn(expected.encode(), submissions[0])
            # Intercepted multipart requests omit file bytes. Verify the fixture's FileReader preview.
            self.assertIn(base64.b64encode(zip_path.read_bytes()), submissions[0])
            browser.close()


if __name__ == "__main__":
    unittest.main()
