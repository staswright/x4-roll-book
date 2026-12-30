"""Street names on import, with a stand-in for the map service on port 8098. Needs serve.sh running and playwright."""
import http.server, json, math, os, random, re, sys, threading, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
U = 'http://127.0.0.1:8099/'; OUT = '/tmp/shots/'; os.makedirs(OUT, exist_ok=True); os.makedirs('/tmp/routes', exist_ok=True)
CHROME = os.environ.get('CHROME') or next((p for p in ('/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') if os.path.exists(p)), None)
LAT0, LON0 = 39.5, -105.9; KX = 111194.93 * math.cos(math.radians(LAT0)); KY = 111194.93
ll = lambda x, y: (LAT0 + y / KY, LON0 + x / KX); xy = lambda a, o: ((o - LON0) * KX, (a - LAT0) * KY)
bad = 0
def T(c, n):
    global bad; bad += not c; print(('ok    ' if c else 'FAIL  ') + n)

MAP, ASKED, MODE = [], [], ['ok']            # MAP: (id, tags, [(x, y), ...])
def gap(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; k = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy or 1))); return math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy)
class Overpass(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        q = urllib.parse.parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode())['data'][0]; ASKED.append((q, self.headers['User-Agent']))
        if MODE[0] != 'ok':
            s, b = {'busy': (504, b'<html>busy</html>'), 'slow': (200, b'{"elements":[],"remark":"runtime error: Query timed out"}'), 'junk': (200, b'<html>')}[MODE[0]]
            self.send_response(s); self.end_headers(); self.wfile.write(b); return
        assert re.fullmatch(r'\[out:json\]\[timeout:25\]\[maxsize:\d+\];\((way\(around:25(,-?\d+\.\d{5},-?\d+\.\d{5})+\)\["highway"\]\["highway"!~"\^\([a-z|]+\)\$"\];)+\);out tags geom;', q), q[:300]
        el = {}
        for m in re.findall(r'around:25,([-\d.,]+)', q):
            v = list(map(float, m.split(','))); P = [xy(*v[i:i + 2]) for i in range(0, len(v), 2)]
            for i, t, g in MAP:
                if any(gap(p, a, b) <= 25 for p in P for a, b in zip(g, g[1:])) or any(gap(c, a, b) <= 25 for c in g for a, b in zip(P, P[1:])):
                    el[i] = {'type': 'way', 'id': i, 'tags': {'highway': 'residential'} | t, 'geometry': [dict(zip(('lat', 'lon'), ll(*c))) for c in g]}
        b = json.dumps({'version': 0.6, 'elements': list(el.values())}).encode(); self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8098), Overpass); threading.Thread(target=srv.serve_forever, daemon=True).start()

def road(name, *g, **t):                      # cut into pieces at every 150 m, as map data is
    if name: t['name'] = name
    out = [g[0]]
    for a, b in zip(g, g[1:]):
        n = max(1, round(math.dist(a, b) / 150)); out += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    for a, b in zip(out, out[1:]): MAP.append((len(MAP) + 1, dict(t), [a, b]))
def track(corners, noise=0, seed=1, wpt=''):
    r = random.Random(seed); P = []; ex = ey = 0
    for a, b in zip(corners, corners[1:]):
        n = max(1, round(math.dist(a, b) / 12)); P += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
    P.append(corners[-1]); s = ''
    for x, y in P: ex = .9 * ex + r.gauss(0, noise * .44); ey = .9 * ey + r.gauss(0, noise * .44); s += '<trkpt lat="%.7f" lon="%.7f"/>' % ll(x + ex, y + ey)
    return f'<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Street test</name></metadata>{wpt}<trk><trkseg>{s}</trkseg></trk></gpx>'
def new_code(): return urllib.request.urlopen(urllib.request.Request(U + 'roll/reader/new', data=b'{}', method='POST')).read().decode().split()[1]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME); c = b.new_context(viewport={'width': 1360, 'height': 1000}); c.route('**/fonts.googleapis.com/**', lambda r: r.abort()); g = c.new_page(); errs = []
    g.on('pageerror', lambda e: errs.append(str(e)))
    def sign_in():
        g.goto(U + 'roll/'); g.context.clear_cookies(); g.goto(U + 'roll/#/'); g.reload(); g.fill('#code', new_code()); g.click('button.main'); g.wait_for_selector('.books')
    sign_in()
    api = lambda body: g.evaluate("async b=>{const r=await fetch('api/roads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return [r.status,await r.json()]}", body)
    def box(text, tick=True):
        if g.locator('dialog[open]').count(): g.click('dialog [value=no]')
        open('/tmp/routes/s.gpx', 'w').write(text); g.set_input_files('#route', '/tmp/routes/s.gpx'); g.wait_for_selector('.import'); g.wait_for_timeout(150)
        if tick: g.check('[name=streets]'); done()
        return g.inner_text('.streets')
    def done(): g.wait_for_function("(e=>e&&e.textContent&&!e.textContent.startsWith('Looking'))(document.querySelector('.streets'))"); g.wait_for_timeout(50)
    def notes():
        g.click('.import [value=yes]'); g.wait_for_selector('.row'); g.wait_for_timeout(100); i = g.evaluate("location.hash.split('/').pop()"); r = g.evaluate("async i=>(await (await fetch('api/books/'+i)).json()).items.map(x=>x.note)", i)
        g.goto(U + 'roll/#/'); g.wait_for_selector('.bring'); g.wait_for_timeout(150); return r

    road('North Mill Road', (0, -300), (0, 1000)); road('Oak Street', (-500, 1000), (0, 1000), (900, 1000)); road(None, (900, 1000), (900, 1600), highway='track'); road('Forest Road 512', (300, 1600), (900, 1600), (1500, 1600)); road('Three Flags Highway', (1500, 1200), (1500, 2600), highway='trunk', ref='US 395;US 6')
    road('Frontage Road', (22, -300), (22, 975)); road('Quarry Lane', (-300, 500), (300, 500)); road('Sky Bridge Way', (600, 700), (600, 1300))
    road('Old <b>Barn</b> Road', (900, 2600), (1500, 2600)); road(None, (900, 1900), (900, 2600), ref='CR 7')
    ride = [(0, 0), (0, 1000), (900, 1000), (900, 1600), (1500, 1600), (1500, 2600), (900, 2600), (900, 2000)]
    want = ['On North Mill Rd', 'Onto Oak St', '', 'Onto Forest Rd 512', 'Onto US 395', 'Onto Old <b>Barn</b> Rd', 'Onto CR 7', '']
    said = box(track(ride), tick=False); T(said == '' and not ASKED, 'nothing is looked up unless asked for')
    T('Street test' == g.input_value('.import [name=title]'), 'the import box'); g.check('[name=streets]'); done(); said = g.inner_text('.streets'); g.screenshot(path=OUT + 's_dialog.png'); T(said.startswith('Street names found for 6 of 7 places.'), said)
    q, ua = ASKED[0]; T(len(ASKED) == 1 and 'https://127.0.0.1:8099' in ua, 'one question for the whole book, and it says which website asks: ' + ua)
    k = len(re.findall(r'-?\d+\.\d{5},-?\d+\.\d{5}', q)); T(k <= 8 * 7, f'{k} places sent, not the {track(ride).count("<trkpt")} in the file')
    g.select_option('[name=unit]', 'km'); done(); g.uncheck('[name=caps]'); done(); T(len(ASKED) == 1, 'changing the unit or headings asks nothing again')
    g.uncheck('[name=streets]'); g.wait_for_timeout(100); T(g.inner_text('.streets') == '', 'and it can be switched off'); g.check('[name=streets]'); done()
    n = notes(); T(n == want, 'names in the notes: ' + repr(n))
    box(track(ride, 4, 3)); n = notes(); T(n == want, 'the same with 4 m GPS error')
    # a bend in the road itself, and waypoints that say it already
    MAP.clear(); road('River Road', (0, 0), (0, 600), (600, 600)); road('Side Street', (0, 600), (0, 1200)); W = lambda x, y, s: '<wpt lat="%f" lon="%f"><name>%s</name></wpt>' % (*ll(x, y), s)
    box(track([(0, 0), (0, 600), (600, 600)])); T(notes() == ['On River Rd', 'Stay on River Rd', ''], 'the road itself bends')
    box(track([(0, 0), (0, 600), (0, 1200)], wpt=W(0, 300, 'Gas'))); T(notes() == ['On River Rd', 'Gas', ''], 'no turn, no name')
    box(track([(0, 0), (0, 600), (600, 600)], wpt=W(0, 600, 'Turn right to stay on River Road'))); T(notes() == ['On River Rd', 'Turn right to stay on River Road', ''], 'not said twice')
    box(track([(0, 0), (0, 600), (600, 600)], wpt=W(0, 600, 'Church'))); T(notes()[1] == 'Church\nStay on River Rd', 'added below a note from the file')
    # made-up towns: a grid of named and unnamed roads, noisy rides
    right = wrong = none = 0
    for seed in range(12):
        r = random.Random(seed); MAP.clear(); S = r.choice([90, 140, 220]); off = r.uniform(-6, 6); V = [f'V{i} Street' if r.random() > .2 else None for i in range(8)]; H = [f'H{i} Avenue' if r.random() > .2 else None for i in range(8)]
        for i in range(8): road(V[i], (i * S + off, -50), (i * S + off, 8 * S)); road(H[i], (-50, i * S + off), (8 * S, i * S + off))
        x, y, d = 0, 0, 0; path = [(0, 0)]; w = [V[0]]
        while x < 6 and y < 6:
            if d == 0: y += r.choice([1, 2]); y = min(y, 7)
            else: x += r.choice([1, 2]); x = min(x, 7)
            path.append((x * S, y * S)); d = 1 - d; w.append(H[y] if d else V[x])
        w = w[:-1] if len(w) > len(path) - 1 else w
        box(track(path, 3, seed)); n = notes()[:-1]
        if len(n) != len(w): print('    ', seed, 'other turns found', len(n), len(w)); continue
        for a, e in zip(n, w):
            e = (e or '').replace('Street', 'St').replace('Avenue', 'Ave'); a = re.sub('^(Onto|On|Stay on) ', '', a); right += a == e; none += a == '' and e != ''; wrong += a not in ('', e)
            if a != e: print('    ', seed, S, repr(a), repr(e))
    T(right > 60 and wrong <= 1 and none <= right * .05, f'made-up towns: {right} right, {wrong} wrong, {none} left out')
    # trouble
    MAP.clear(); road('River Road', (0, 0), (0, 600), (600, 600))
    sign_in()
    for m in ('busy', 'slow', 'junk'): MODE[0] = m; s = box(track([(0, 0), (0, 600), (600, 600)])); T('did not answer' in s and g.is_enabled('.import [value=yes]'), f'{m}: explained, and the book can still be made')
    T(notes() == ['', '', ''], 'made without names'); MODE[0] = 'ok'
    for body in ({}, {'lines': []}, {'lines': [[]]}, {'lines': [[['1', 2]]]}, {'lines': [[[91, 0]]]}, {'lines': [[[1, 2]] * 9]}, {'lines': [[[1, 2]]] * 201}, {'lines': 'x'}, {'lines': [[[1]]]}):
        s, r = api(body); T(s == 400, f'refused: {str(body)[:40]}')
    n0 = len(ASKED); st = [api({'lines': [[[39.5, -105.9]]]})[0] for _ in range(20)]; T(st == [200] * 17 + [429] * 3 and len(ASKED) - n0 == 17, f'20 a day for one account {st}')
    T('too often today' in box(track([(0, 0), (0, 600), (600, 600)])), 'and the box says so'); g.click('dialog [value=no]')
    total = len(ASKED)
    for _ in range(6):
        if total >= 90: break
        sign_in(); st = [api({'lines': [[[39.5, -105.9]]]})[0] for _ in range(20)]; total = len(ASKED)
    T(len(ASKED) == 90 and st[-1] == 429, f'{len(ASKED)} questions a day for the whole site')
    g.context.clear_cookies(); T(api({'lines': [[[39.5, -105.9]]]})[0] == 401, 'only when signed in')
    g.set_viewport_size({'width': 390, 'height': 780}); sign_in(); box(track(ride), tick=False); g.screenshot(path=OUT + 's_phone.png')
    T(not errs, 'no page errors ' + str(errs))
srv.shutdown(); print('failures:', bad); sys.exit(bad > 0)
