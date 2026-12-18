"""Check the floating pocket in a browser without touching the host clipboard."""
import sys, subprocess, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
url = 'http://127.0.0.1:14982/'
s = subprocess.Popen(['node', 'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '14982', '--strictPort'], stdout=subprocess.DEVNULL)
try:
    for i in range(80):
        try:
            urllib.request.urlopen(url, timeout=0.4).close()
            break
        except Exception:
            time.sleep(0.12)
    assert s.poll() is None
    with sync_playwright() as pw:
        for engine in ['webkit'] if sys.platform == 'darwin' else ['chrome']:
            b = pw.webkit.launch() if engine == 'webkit' else pw.chromium.launch(channel='chrome')
            p = b.new_page(viewport=dict(width=1280, height=800))
            p.set_default_timeout(10000)
            errors = []
            p.on('pageerror', lambda e: errors.append(str(e)))
            p.goto(url)
            pet = p.locator('button.island')

            def btn(label):
                return p.get_by_role('button', name=label, exact=True)

            def drop(names):
                p.evaluate("names=>{const dt=new DataTransfer();for(const name of names)dt.items.add(new File(['example'],name));document.querySelector('.island-dock').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}))}", names)

            def dock(x, y, scale):
                p.evaluate('async ([x,y,scale])=>{const {setDock}=await import(\'/src/dock.ts\');await setDock({shape:"peek",dock_x:x,dock_y:y,pet_percent:scale,free:false});}', [x, y, scale])
            badge = p.locator('.orbit-count')
            files = p.locator('.orbit-file')
            try:
                pet.wait_for()
                print(engine, pet.bounding_box())
                assert abs(pet.bounding_box()['width'] - 81.4) < 1
                pet.click()
                btn('偏好设置').click()
                slider = p.locator('#pet-size')
                assert slider.input_value() == '110'
                slider.press('Home')
                assert slider.input_value() == '90'
                btn('默认大小').click()
                assert slider.input_value() == '110'
                slider.press('End')
                assert slider.input_value() == '150'
                btn('保存设置').click()
                btn('收起').first.click()
                p.mouse.move(200, 40)
                p.reload()
                pet.wait_for()
                assert abs(pet.bounding_box()['width'] - 111) < 1, pet.bounding_box()
                drop(['sample.txt'])
                badge.click()
                files.first.wait_for()
                assert pet.is_visible() and (not p.locator('#pocket-list').is_visible())
                badge.click()
                files.first.wait_for(state='hidden')
                drop([str(i) + '.txt' for i in range(6)])
                for scale in [90, 110, 150]:
                    for x, y in [(0, 0.5), (1, 0.5), (0.5, 0), (0.5, 1), (1, 0), (0, 1)]:
                        p.mouse.move(100, 100)
                        dock(x, y, scale)
                        badge.hover()
                        files.nth(5).wait_for()
                        badge.click()
                        files.first.wait_for()
                        p.wait_for_function("()=>[...document.querySelectorAll('.orbit-file,.orbit-all,.orbit-count')].every(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})", timeout=4000)
                        assert not p.locator('#pocket-list').is_visible()
                        p.keyboard.press('Escape')
                        files.first.wait_for(state='hidden')
                print(engine, 'tested 18 placements with 6 files')
                p.mouse.move(500, 460)
                badge.hover()
                files.first.wait_for()
                p.mouse.move(200, 150)
                files.first.wait_for(state='hidden')
                badge.click()
                files.first.wait_for()
                p.locator('.orbit-all').click()
                p.locator('#pocket-list').wait_for()
                assert not errors, errors
                print(engine, 'size + save + badge + all OK')
            except Exception as e:
                print(locals().get('scale'), locals().get('x'), locals().get('y'))
                print(engine, str(e)[:570], errors, p.locator('body').inner_text()[:180])
                p.screenshot(path=str(Path.cwd().parent / ('pocket-smoke-' + engine + '.png')))
                raise
            finally:
                b.close()
finally:
    s.terminate()
    s.wait()
