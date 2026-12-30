"""Windows runner only. Launch the actual portable EXE with disposable data."""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

exe = Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(dir=os.environ['RUNNER_TEMP'], ignore_cleanup_errors=True) as temp, sync_playwright() as pw:
    profile = Path(temp) / 'Luce CI'
    profile.mkdir()
    marker = 'CI 旧人设 070'
    data = profile / 'settings.json'
    data.write_text(json.dumps({'settings': {'protocol':'demo', 'persona':marker, 'alwaysOnTop':False}}), encoding='utf-8')
    env = dict(os.environ, APPDATA=temp, LOCALAPPDATA=temp)
    proc = subprocess.Popen([str(exe), '--user-data-dir='+str(profile), '--remote-debugging-port=0',
                             '--force-device-scale-factor=1.25'], env=env)
    try:
        port = profile / 'DevToolsActivePort'
        deadline = time.monotonic()+80
        while not port.exists() or not port.stat().st_size:
            if proc.poll() is not None or time.monotonic()>deadline:
                raise RuntimeError('Portable process did not expose a local test page')
            time.sleep(.25)
        browser = pw.chromium.connect_over_cdp('http://127.0.0.1:'+port.read_text().splitlines()[0])
        ctx = browser.contexts[0]
        def window(suffix):
            for _ in range(100):
                for page in ctx.pages:
                    if page.url.endswith('/ui/'+suffix+'.html'):
                        page.set_default_timeout(12000)
                        return page
                ctx.pages[0].wait_for_timeout(150) if ctx.pages else time.sleep(.15)
            raise RuntimeError('Missing '+suffix)
        pet = window('index')
        def visible(page):
            page.wait_for_function("""() => screenX >= screen.availLeft-10 && screenY >= screen.availTop-10 &&
              screenX+outerWidth <= screen.availLeft+screen.availWidth+10 &&
              screenY+outerHeight <= screen.availTop+screen.availHeight+10""")
        visible(pet)
        with ctx.expect_page(timeout=16000) as opened:
            pet.click('#settings-toggle')
            pet.wait_for_timeout(700)
            print('IPC rejection:', pet.evaluate("document.body.innerText.includes('无权')"), flush=True)
        settings = opened.value
        settings.wait_for_url('**/ui/settings.html')
        visible(settings)
        settings.click('#jump-persona')
        expect(settings.locator('#persona')).to_have_value(marker)
        with settings.expect_event('close'):
            settings.click('#cancel')
        print('PASS settings and saved profile')
        pet.click('#chat-toggle')
        pet.wait_for_function('innerWidth>400')
        visible(pet)
        pet.click('#message')
        pet.keyboard.insert_text('CI 聊天')
        old = pet.evaluate('innerWidth')
        pet.click('#resize-chat')
        pet.wait_for_function('w=>innerWidth>w',arg=old)
        visible(pet)
        pet.click('#resize-chat')
        pet.wait_for_function('w=>innerWidth===w',arg=old)
        expect(pet.locator('#message')).to_have_value('CI 聊天')
        pet.click('#close')
        pet.wait_for_function('innerWidth<300')
        print('PASS chat, expand, restore and draft')
        pet.click('#buddy-toggle')
        pet.click('#focus-start')
        expect(pet.locator('#timer-stop')).to_be_enabled()
        pause = pet.locator('#timer-pause')
        pause.dblclick()
        expect(pause).to_have_text('继续')
        expect(pet.locator('#focus-start')).to_be_disabled()
        expect(pet.locator('#remind-start')).to_be_disabled()
        clock = pet.locator('#clock')
        expect(clock).to_contain_text('专注 · 已暂停')
        frozen = clock.inner_text()
        pet.click('#buddy-close')
        expect(pet.locator('#buddy-toggle')).to_have_text('已暂停')
        pet.wait_for_timeout(1600)
        pet.click('#buddy-toggle')
        expect(clock).to_have_text(frozen)
        pause.click()
        expect(pause).to_have_text('暂停')
        expect(clock).not_to_contain_text('已暂停')
        running = clock.inner_text()
        expect(clock).not_to_have_text(running)
        pet.click('#timer-stop')
        expect(pause).to_be_disabled()
        pet.fill('#reminder', 'CI' * 20)
        pet.click('#remind-start')
        pause.click()
        expect(clock).to_contain_text('CI' * 20 + ' · 已暂停')
        assert pet.locator('#companion').evaluate('el => el.scrollWidth <= el.clientWidth')
        pet.click('#timer-stop')
        expect(pet.locator('#focus-start')).to_be_enabled()
        print('PASS focus pause, reopen, resume, reminder and paused cancel')
        expect(pet.locator('#buddy-status')).to_contain_text('已取消')
        pet.click('#buddy-close')
        pet.click('#close')
        pet.wait_for_function('innerWidth<300')
        visible(pet)
        with pet.expect_event('close'):
            pet.click('#quit')
        if proc.wait(timeout=30)!=0:
            raise RuntimeError('Portable process failed to exit cleanly')
        print('PASS companion IPC, close button and portable exit')
    finally:
        if proc.poll() is None:
            subprocess.run(['taskkill','/PID',str(proc.pid),'/T','/F'],check=False)
