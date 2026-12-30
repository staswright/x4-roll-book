"""A stand-in for the reader: runs the built app under Lua 5.5 and fetches from a real server.
Pictures of the screens go to /tmp/shots. Needs: pip install lupa pillow."""
import json, os, random, shutil, subprocess, sys, threading, urllib.request, urllib.error
from lupa import lua55
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); 
OUT = '/tmp/shots'; os.makedirs(OUT, exist_ok=True);
SERIF = '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'
FONTS = {lh: ImageFont.truetype(SERIF, px) for lh, px in ((20, 19), (24, 23), (30, 28))}   # sizes that matched device photos
HOST_AT = 'http://127.0.0.1:8099'
def ok(c, n):
    print(('ok    ' if c else 'FAIL  ') + n); assert c, n

HOST = r'''
io, os, load, loadfile, dofile_, collectgarbage, print = nil, nil, nil, nil, dofile, nil, nil
files, store, timers, inputs, awake, clock_ms = files or {}, store or {}, {}, {}, 0, 100000
local function M(t) local o = {} for k, f in pairs(t) do o[k] = type(f) == 'function' and function(self, ...) assert(self == o, 'colon call: ' .. k) return f(...) end or f end return o end
local function font(lh) local f = M({ measure = function(s) return py_measure(lh, s) end }) f.line_height = lh return f end
local function name(n) return type(n) == 'string' and #n <= 64 and not n:find('[^a-z0-9._-]') end
gg = setmetatable({}, { __index = function(_, k) return function(_, ...) py_rec(k, ...) return true end end })
ctx = {
  invalidate = function(self) assert(self == ctx) end,
  after = function(self, ms, fn) assert(math.type(ms) == 'integer' and ms >= 1) 
    -- as the reader's rules say: 32 waiting at most, and the next one is refused without an error
    if no_timers or #timers >= 32 then refused = (refused or 0) + 1 return nil, 'limit_exceeded' end
    local t = { at = clock_ms + ms, fn = fn } timers[#timers + 1] = t
    return { cancel = function(self) for i, x in ipairs(timers) do if x == t then table.remove(timers, i) break end end end } end,
  set_tick = function(self, ms) assert(self == ctx and math.type(ms) == 'integer') tick = ms > 0 and ms or nil end,
  storage = M({ write = function(n, d) store[n] = d return true end, read = function(n) if store[n] then return store[n] end return nil, 'not_found' end }),
  files = M({ path = '/AppFiles/rollbook',
    list = function() local t = {} for n, d in pairs(files) do t[#t + 1] = { name = n, size = #d } end return t end,
    read = function(n, off, len) assert(name(n), n) if not files[n] then return nil, 'not_found' end off = off or 0 len = len or 65536 assert(len <= 65536) return files[n]:sub(off + 1, off + len) end,
    write = function(n, d) assert(name(n), n) assert(#d <= 262144) if card_full then return nil, 'card_full' end files[n] = d return true end,
    append = function(n, d) assert(#d <= 262144) files[n] = files[n] .. d return true end,
    size = function(n) return files[n] and #files[n] end, remove = function(n) files[n] = nil return true end }),
  fonts = { small = font(20), medium = font(24), large = font(30) },
  clock = M({ millis = function() return clock_ms end }),
  device = M({ keep_awake = function(ms) awake = ms end, battery = function() return { percent = 64 } end }),
  screen = M({ width = 480, height = 800, orientation = 'portrait', set_orientation = function(o)
    if o == 'landscape_inverted' and no_inverted then return nil, 'invalid_argument' end
    assert(o == 'portrait' or o == 'landscape' or o == 'landscape_inverted', o) turned = o return true end }),
  budget = { extend = function() end },
  input = M({ text = function(o, fn) assert(#o.title <= 64 and #o.text <= o.max_bytes and o.max_bytes <= 256) inputs[#inputs + 1] = { o = o, fn = fn } end }),
  net = M({ keep_wifi = function() end, request = function(o, fn)
    local job = {} function job:cancel() job.dead = true end
    timers[#timers + 1] = { at = clock_ms + 50, fn = function() if job.dead then return end
      local st, body, parts, rev = py_get(o.url, o.headers['X-Reader-Key'], o.method, o.body)
      if st == 0 then fn(ctx, { ok = false, err = 'no_network' }) return end
      assert(#body < 131072, 'answer too long for the reader')
      fn(ctx, { ok = true, status = st, body = body, headers = { ['x-parts'] = parts, ['x-rev'] = rev } }) end }
    return job end }),
}
__TEST = {}
-- as on the reader: the screen turns after the callback that asked for it
function settle_screen() if turned then local l = turned ~= 'portrait'
  ctx.screen.width, ctx.screen.height, ctx.screen.orientation, turned_to, turned = l and 800 or 480, l and 480 or 800, l and 'landscape' or 'portrait', turned, nil end end
function run(ms) local stop = clock_ms + ms
  while true do local best for i, t in ipairs(timers) do if t.at <= stop and (not best or t.at < timers[best].at) then best = i end end
    if tick and on_tick and (not best or timers[best].at > clock_ms + tick) then
      if clock_ms + tick > stop then break end
      clock_ms = clock_ms + tick settle_screen() on_tick(ctx, tick) goto more end
    if not best then break end local t = table.remove(timers, best) clock_ms = math.max(clock_ms, t.at) settle_screen() t.fn(ctx) ::more:: end
  clock_ms = stop end
'''

class Reader:
    def __init__(self, files=None, store=None, old=False):
        self.L = lua55.LuaRuntime(unpack_returned_tuples=True, encoding='latin-1'); g = self.g = self.L.globals(); self.ops = []
        g.py_measure = lambda lh, s: int(FONTS[int(lh)].getlength(s.encode('latin-1').decode('utf-8', 'replace')))
        g.py_rec = lambda *a: self.ops.append(a); g.py_get = self.net; self.offline = False
        if files is not None: g.files, g.store = self.L.table_from(files), self.L.table_from(store)
        self.L.execute(HOST); self.L.execute("dofile_([[%s/../readers/xteink-x4-pro/build/index.lua]])" % HERE)
        g.no_inverted = old; g.on_load(g.ctx); self.api = self.L.eval('__TEST.api'); self.draw()
    def net(self, url, key, method='GET', body=None):
        if self.offline: return 0, '', None, None
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'X-Reader-Key': key} | ({'Content-Type': 'application/json'} if body else {}), method=method, data=body.encode() if body else None)) as r: return r.status, r.read().decode('latin-1'), r.headers.get('X-Parts'), r.headers.get('X-Rev')
        except urllib.error.HTTPError as e: return e.code, e.read().decode('latin-1'), None, None
        except urllib.error.URLError: return 0, '', None, None
    def state(self): return dict(self.g.files), dict(self.g.store)
    def draw(self):
        self.ops.clear(); self.g.settle_screen(); self.g.on_draw(self.g.ctx, self.g.gg); assert self.api.err() is None, self.api.err(); assert len(self.ops) < 1000, len(self.ops)
        return [str(a[3]).encode('latin-1').decode('utf-8', 'replace') for a in self.ops if a[0] == 'text']
    def ev(self, **k): self.g.settle_screen(); r = self.g.on_input(self.g.ctx, self.L.table_from(k)); self.g.run(1); return r
    def tap(self, x, y, gesture='tap'): self.ev(type='pointer', phase='down', x=x, y=y); self.ev(type='pointer', phase='up', gesture=gesture, x=x, y=y); return self.draw()
    def label(self, s):
        self.draw(); a = [a for a in self.ops if a[0] == 'text' and str(a[3]) == s]; assert a, (s, self.draw()); return self.tap(int(a[-1][1]) + 3, int(a[-1][2]) + 5)
    def key(self, k): self.g.run(400); r = self.ev(type='key', key=k, phase='down'); u = self.ev(type='key', key=k, phase='up'); self.draw(); return u if k == 'back' else r
    def wait(self, ms=5000): self.g.run(ms); return self.draw()
    def type(self, s): i = self.g.inputs[len(self.g.inputs)]; i.fn(self.g.ctx, s); return self.draw()
    def cost(self, act):
        self.L.execute('COST = 0 debug.sethook(function() COST = COST + 100 end, "", 100)')
        try: act()
        finally: self.L.execute('debug.sethook()')
        return int(self.g.COST)
    def size(self): self.g.settle_screen(); return int(self.g.ctx.screen.width), int(self.g.ctx.screen.height)
    def neat(self, what):
        """every text on the screen and none over another"""
        self.draw(); W, H = self.size(); seen = []
        for a in self.ops:
            if a[0] != 'text' or not str(a[3]).strip(): continue
            lh = int(a[4]['font']['line_height']); x, y, t = int(a[1]), int(a[2]), str(a[3]).encode('latin-1').decode('utf-8', 'replace'); w = FONTS[lh].getlength(t)
            assert x >= 0 and y >= 0 and x + w <= W and y + lh <= H, (what, 'off the screen', t, x, y, w)
            for X, Y, X2, Y2, T in seen: assert x >= X2 or X >= x + w or y >= Y2 or Y >= y + lh, (what, 'overlap', t, T)
            seen.append((x, y, x + w, y + lh, t))
    def shot(self, name):
        self.draw(); W, H = self.size(); k = 2; im = Image.new('L', (W * k, H * k), 255); d = ImageDraw.Draw(im)
        big = {lh: ImageFont.truetype(SERIF, f.size * k) for lh, f in FONTS.items()}
        for op in self.ops:
            n, a = op[0], op[1:]; o = a[-1] if lua55.lua_type(a[-1]) == 'table' else None
            fill = bool(o and o['fill']); col = 255 if o and o['color'] == 0 else 0; lw = int((o and o['line_width']) or 1) * k
            if n == 'rect':
                x, y, w, h = [int(v) * k for v in a[:4]]
                d.rectangle((x, y, x + w - 1, y + h - 1), fill=col if fill else None, outline=None if fill else 0, width=lw)
            elif n == 'line': d.line([int(v) * k for v in a[:4]], fill=0, width=lw)
            elif n == 'circle': x, y, r = [int(v) * k for v in a[:3]]; d.ellipse((x - r, y - r, x + r, y + r), fill=0 if fill else None, outline=0, width=lw)
            elif n in ('polyline', 'polygon'):
                p = [int(v) * k for v in a[0].values()]; p = list(zip(p[::2], p[1::2]))
                d.polygon(p, fill=col) if n == 'polygon' else d.line(p, fill=0, width=lw)
            elif n == 'text': d.text((int(a[0]) * k, int(a[1]) * k), str(a[2]).encode('latin-1').decode('utf-8', 'replace'), font=big[int(o['font']['line_height'])], fill=0)
        im = im.resize((W, H), Image.LANCZOS); im.save(f'{OUT}/{name}.png'); return im

