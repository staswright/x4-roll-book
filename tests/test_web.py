"""The website in a real browser, as two people. Needs serve.sh running and: pip install playwright"""
import os, sys
from playwright.sync_api import sync_playwright
U = 'http://127.0.0.1:8099/'; OUT = '/tmp/shots/'; os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME') or next((p for p in ('/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') if os.path.exists(p)), None)
import urllib.request
R=U+'roll/'; S=OUT; bad=0
def T(c,n):
    global bad; print(('ok    ' if c else 'FAIL  ')+n); bad+=not c
def new(): return urllib.request.urlopen(urllib.request.Request(R+'reader/new',data=b'{}',method='POST')).read().decode().split()[1]
c1,c2=new(),new()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME); errs=[]
    def person(code,w=1360,h=900):
        c=b.new_context(viewport={'width':w,'height':h}); c.grant_permissions(['clipboard-read','clipboard-write']); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
        g.goto(R); g.wait_for_selector('#code'); return g
    a=person(c1); a.keyboard.type('wrongcode123'); T(a.input_value('#code')=='WRON-GCOD-E123','dashes added while typing'); a.click('button.main'); a.wait_for_selector('.warn:not(:empty)'); a.screenshot(path=S+'z_sign.png'); T('not right' in a.inner_text('.warn'),'wrong code explained')
    a.fill('#code',c1.lower()); a.click('button.main'); a.wait_for_selector('.books'); a.click('[data-do=share]'); a.wait_for_selector('dialog[open]'); a.click('[data-act=start]'); a.wait_for_selector('.code'); a.wait_for_timeout(200); a.screenshot(path=S+'z_share.png')
    ro,rw=[x.replace(' ','') for x in a.locator('.code output').all_inner_texts()]; a.click('[data-copy] >> nth=0'); a.wait_for_timeout(100); T(a.evaluate('navigator.clipboard.readText()')==ro,'copy button'); a.click('dialog .main'); a.wait_for_selector('.tag'); T('Shared' in a.inner_text('.tag'),'list says shared')
    f=person(c2); f.fill('#code',c2); f.click('button.main'); f.wait_for_selector('.books'); f.fill('#join','000 000' if ro!='000000' else '111111'); f.click('.join button'); f.wait_for_selector('#toast:not(:empty)'); T('No roll book has that code' in f.inner_text('#toast'),'unknown code explained')
    f.fill('#join',ro); f.click('.join button'); f.wait_for_selector('.tag'); f.wait_for_timeout(200); f.screenshot(path=S+'z_list.png'); T('read only' in f.inner_text('.tag'),'added read only'); T(f.locator('.books li',has=f.locator('.tag')).locator('[data-do=share]').count()==0,'no share button on it')
    f.locator('.books li',has=f.locator('.tag')).locator('a').click(); f.wait_for_selector('.row'); f.click('.row[data-i="5"]'); f.wait_for_timeout(200); f.screenshot(path=S+'z_read.png'); T(f.locator('.panel input,.panel textarea,#undo,.add,#settings').count()==0 and f.get_attribute('#title','readonly') is not None,'read-only view has nothing to edit')
    f.keyboard.press('Control+Enter'); T(f.locator('.row').count()==14,'shortcuts off too')
    f.click('#clone'); f.wait_for_selector('#total'); T('(copy)' in f.input_value('#title') and f.locator('#share').count()==1,'clone opens, editable and own'); f.fill('#note','my own note'); f.wait_for_selector('.state:text-is("Saved")')
    f.goto(R+'#/'); f.wait_for_selector('.join'); f.fill('#join',rw); f.click('.join button'); f.wait_for_selector('.tag:text("you can change it")'); shared=f.locator('.books li',has=f.locator('.tag')).locator('a').get_attribute('href')
    f.goto(R+shared); f.wait_for_selector('#total'); T(f.locator('#share').count()==0,'read-write: editor, but no Share')
    a.goto(R+shared); a.wait_for_selector('#total'); T('my own' not in a.input_value('#note'),'the original is untouched by the clone')
    f.fill('#note','changed by a friend'); f.wait_for_selector('.state:text-is("Saved")'); a.wait_for_timeout(300)
    a.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); a.wait_for_function if 0 else a.wait_for_timeout(700); T(a.input_value('#note')=='changed by a friend','coming back shows the change')
    a.fill('#note','owner'); a.wait_for_selector('.state:text-is("Saved")'); f.fill('#note','late'); f.wait_for_selector('#toast button'); T('changed somewhere else' in f.inner_text('#toast'),'clash is told, not overwritten')
    a.click('#share'); a.wait_for_selector('.code'); T('Added by 1 person' in a.inner_text('dialog'),'one person shown'); a.click('[data-act=stop]'); a.click('[data-act=stop]'); a.wait_for_selector('[data-act=start]'); a.keyboard.press('Escape')
    f.goto(R+'#/'); f.wait_for_selector('.books'); f.wait_for_timeout(200); T(f.locator('.tag').count()==0,'gone from the other list')
    a.goto(R+'#/'); a.wait_for_selector('.books'); a.click('[data-do=clone]'); a.wait_for_selector('#total'); a.goto(R+'#/'); a.wait_for_selector('.books'); a.wait_for_timeout(300); T(a.locator('.books li').count()==2,'own clone'); a.click('[data-do=delete] >> nth=0'); a.click('dialog .danger'); a.wait_for_timeout(500); T(a.locator('.books li').count()==1,'delete')
    m=person(c1,390,800); m.fill('#code',c1); m.click('button.main'); m.wait_for_selector('.books'); m.wait_for_timeout(200); T(m.evaluate('document.documentElement.scrollWidth')<=390,'phone width'); m.screenshot(path=S+'z_phone.png'); m.click('[data-do=share]'); m.click('[data-act=start]'); m.wait_for_selector('.code'); m.wait_for_timeout(200); m.screenshot(path=S+'z_phone2.png')
    T(m.evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth"),'share box fits a phone')
    a.click('#out'); a.wait_for_selector('#code'); T(True,'sign out'); T(not errs,'no page errors '+str(errs))
print('failures',bad)
sys.exit(bad > 0)
