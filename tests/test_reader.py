"""The reader app against the real PHP server (Apache on 127.0.0.1:8099, the site in its web root)."""
import json, random, re, http.cookiejar, urllib.request, urllib.error
from harness import *
API = HOST_AT + '/roll/api/'

class Web:
    """The website's requests, as one signed-in person makes them."""
    def __init__(self, code=None):
        self.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        if code: assert self('POST', 'login', {'code': code})[0] == 200
    def __call__(self, m, path, body=None):
        q = ('&' if '?' in path else '?') + '_method=' + m if m in ('PUT', 'DELETE') else ''
        d = None if m == 'GET' else json.dumps(body or {}).encode()
        try:
            with self.o.open(urllib.request.Request(API + path + q, data=d, headers={'Content-Type': 'application/json'} if d else {}, method='GET' if m == 'GET' else 'POST')) as r: s, t = r.status, r.read().decode()
        except urllib.error.HTTPError as e: s, t = e.code, e.read().decode()
        try: return s, json.loads(t)
        except ValueError: return s, t

def main():
    # a code, from nothing
    r = Reader(); r.shot('y_first'); r.label('Enter website address'); r.type('example.com/'); ok(r.api.S.address == 'https://example.com', 'https unless told otherwise')
    r.label('Settings'); r.label('Website address'); r.type(HOST_AT[7:]); ok(r.api.S.address == HOST_AT, 'http for a server at home'); r.label('Done')
    r.shot('y_ready'); r.offline = True; r.label('Get my sign-in code'); ok('No Wi-Fi' in ' '.join(r.wait()), 'no Wi-Fi explained'); r.offline = False
    r.label('Try again'); r.wait(); code = r.api.S.key; ok(re.fullmatch('[A-Z2-9]{12}', code) is not None, 'got a 12-character code ' + code); r.shot('y_code')
    ok(r.g.store['state.txt'].count('key=' + code) == 1, 'kept on the reader'); r.label('Done'); r.shot('y_books')
    me = Web(code.lower()); s, books = me('GET', 'books'); ok(s == 200 and len(books) == 1 and books[0]['role'] == 'own', 'the same code signs in on the website')
    ok(Web()('GET', 'books')[0] == 401 and Web()('POST', 'login', {'code': 'AAAABBBBCCCC'})[0] == 403, 'no code, or a wrong one: refused')
    r.label('Get roll books'); r.wait(); r.label('Get 1 new'); r.wait(); r.label('Done'); r.label('Example loop'); ok(r.api.S.screen == 'roll', 'book downloaded and opened')
    # sharing from the reader
    r.label('Menu'); r.shot('y_menu'); r.label('Share'); r.wait(); r.shot('y_share'); g = r.api.get(); ro, rw = g['ro'], g['rw']
    ok(re.fullmatch(r'\d{6}', ro) and re.fullmatch(r'\d{6}', rw) and ro != rw, f'two six-digit codes {ro} {rw}'); r.label('Done'); ok(r.api.S.screen == 'roll', 'back on the roll')
    bid = books[0]['id']; b = me('GET', 'books/' + bid)[1]; ok(b['share'] == {'read': ro, 'write': rw}, 'the website shows the same codes')
    # a second person
    r2 = Reader(); r2.label('Enter website address'); r2.type(HOST_AT); r2.label('Get my sign-in code'); r2.wait(); code2 = r2.api.S.key; ok(code2 != code, 'another reader, another code'); you = Web(code2)
    ok(you('GET', 'books/' + bid)[0] == 404 and you('POST', f'books/{bid}/clone')[0] == 404 and you('GET', f'books/{bid}/file')[0] == 404, 'cannot see it without a code')
    s, j = you('POST', 'add', {'code': ro[:3] + ' ' + ro[3:]}); ok(s == 200 and j['role'] == 'read' and 'share' not in j, 'read-only code adds it')
    full = you('GET', 'books/' + bid)[1]; ok('share' not in full and 'people' not in full and 'owner' not in full, 'no share codes or account names shown to others')
    ok(you('PUT', 'books/' + bid, full)[0] == 403 and you('POST', f'books/{bid}/share')[0] == 403 and you('DELETE', f'books/{bid}/share')[0] == 403, 'read only: cannot change or share')
    s, c = you('POST', f'books/{bid}/clone'); ok(s == 201 and c['role'] == 'own' and c['share'] is None and c['title'] == 'Example loop (copy)' and c['items'] == full['items'], 'cloned into an own copy')
    c['title'] = 'Mine'; ok(you('PUT', 'books/' + c['id'], c)[0] == 200 and me('GET', 'books/' + bid)[1]['title'] == 'Example loop', 'the clone changes, the original does not'); ok(me('GET', 'books/' + c['id'])[0] == 404, 'and stays private')
    r2.label('Done'); r2.label('Get roll books'); t = r2.wait(); ok(any('read only' in x for x in t) and any(x == 'Mine' for x in t), 'both on the second reader'); r2.shot('y_get')
    r2.label('Example loop'); r2.wait()
    ok([x for x in t if x == 'Example loop'], 'listed'); r2.label('Done')
    y = [a for a in r2.ops if a[0] == 'text' and str(a[3]) == 'Example loop'][-1]; r2.ev(type='pointer', phase='down', x=60, y=int(y[2])); r2.ev(type='pointer', phase='hold', x=60, y=int(y[2])); r2.ev(type='pointer', phase='up', gesture='long', x=60, y=int(y[2])); r2.shot('y_hold'); r2.label('Share'); ok('Only the owner' in ' '.join(r2.wait()), 'only the owner gets the codes'); r2.label('Done')
    ok(you('POST', 'add', {'code': rw})[1]['role'] == 'write', 'read-write code upgrades'); ok(you('POST', 'add', {'code': ro})[1]['role'] == 'write', 'a read-only code does not take that away')
    full = you('GET', 'books/' + bid)[1]; full['title'] = 'Edited by a friend'; s, j = you('PUT', 'books/' + bid, full); ok(s == 200 and me('GET', 'books/' + bid)[1]['title'] == 'Edited by a friend', 'and can change it')
    ok(me('PUT', 'books/' + bid, b)[0] == 409, "the owner's older copy does not overwrite that"); b = me('GET', 'books/' + bid)[1]; ok(b['people'] == 1 and b['share']['read'] == ro, 'owner sees one person; codes survive edits')
    ok(me('PUT', 'books/' + bid, b | {'owner': 'x', 'people': {}, 'share': None, 'id': 'zzzzzzzz'})[0] == 200 and me('GET', 'books/' + bid)[1]['people'] == 1, 'an edit cannot touch ownership or sharing')
    s, j = me('POST', f'books/{bid}/share', {'new': True}); ok(j['share']['read'] != ro and you('POST', 'add', {'code': ro})[0] == 404 and you('GET', 'books/' + bid)[0] == 200, 'new codes: old ones stop, people stay')
    ok(me('POST', 'add', {'code': j['share']['write']})[0] == 400, 'own code explained')
    ok(you('DELETE', 'books/' + bid)[0] == 200 and me('GET', 'books/' + bid)[0] == 200 and you('GET', 'books/' + bid)[0] == 404, 'others only take it off their list')
    you('POST', 'add', {'code': j['share']['write']}); me('DELETE', f'books/{bid}/share'); ok(you('GET', 'books/' + bid)[0] == 404 and you('POST', 'add', {'code': j['share']['read']})[0] == 404, 'stop sharing: everyone out, codes dead')
    for i in range(12): s = you('POST', 'add', {'code': '%06d' % i})[0]
    ok(s == 429, 'guessing share codes is cut off')
    # a new sign-in code
    r.label('Books'); r.label('Settings'); r.shot('y_settings'); r.label('Sign-in code'); r.label('Make a new one'); r.label('Make a new code'); r.wait(); new = r.api.S.key
    ok(new != code and me('GET', 'books')[0] == 401 and Web()('POST', 'login', {'code': code})[0] == 403 and len(Web(new)('GET', 'books')[1]) == 1, 'new code: old one dead, website signed out, books kept')
    r.offline = True; r.label('Make a new one'); r.label('Make a new code'); r.wait(); ok(r.api.S.key == new, 'no Wi-Fi: code unchanged'); r.offline = False; r.label('Done')
    a = urllib.request.Request(HOST_AT + '/reader/renew', headers={'X-Reader-Key': new}, method='POST', data=b'{}'); lost = urllib.request.urlopen(a).read().decode().split()[1]
    ok(len(Web(new)('GET', 'books')[1]) == 1, 'an answer lost on the way locks nobody out'); Web(lost); ok(Web()('POST', 'login', {'code': new})[0] == 403, 'until the newer code is used')
    r.label('Get roll books'); ok('does not know this sign-in code' in ' '.join(r.wait()), 'dead code explained'); r.label('Done'); r.label('Settings'); r.label('Sign-in code'); r.label('Use another'); r.type('short'); r.label('OK'); r.label('Use another'); r.type(lost[:4] + '-' + lost[4:8] + ' ' + lost[8:].lower()); ok(r.api.S.key == lost, 'typed code taken'); r.label('Done'); r.label('Get roll books'); ok(any('website' in x or 'reader' in x for x in r.wait()) and r.api.get()['state'] == 'list', 'and works'); r.label('Done')
    # long book in parts, everything drawable
    w = Web(lost); ex = w('GET', 'books/' + bid)[1]['items']; rnd = random.Random(4); items = []; tot = 0
    for i in range(700):
        it = dict(ex[rnd.randrange(14)]); tot += rnd.randrange(3000); it.update(total=tot, reset=False, note=rnd.choice(['', 'x' * 60, 'Übergang – links|rechts\nBrücke', 'word ' * 39]), cap=rnd.choice([None, 0, 360]), danger=rnd.randrange(4)); items.append(it)
    ok(w('POST', 'books', {'title': 'Long', 'unit': 'km', 'decimals': 1, 'items': items})[0] == 201, 'long book saved'); r.label('Get roll books'); r.wait(); r.label('Long'); r.wait(20000); r.label('Done'); r.label('Long'); ok(len(r.api.book()['items']) == 700, 'long book arrives whole')
    for i in range(1, 700, 9): r.label('Menu'); r.label('Go to number'); r.type(str(i))
    c = r.cost(lambda: (r.key('down'), r.draw())); ok(c < 150000, f'a turn costs {c} steps of 150000')
    # a keyboard answer that comes after the roll was closed is ignored
    for q in ('Go to distance', 'Go to number'):
        if r.api.S.screen != 'roll': r.label('Long')
        r.label('Menu'); r.label(q); r.label('Books'); r.type('3'); ok(r.api.err() is None and r.api.S.screen == 'books', 'late answer to ' + q)
    r.label('Settings'); r.label('Website address'); r.type(''); r.label('Sign-in code'); r.label('Make a new one'); r.label('Make a new code'); ok('Settings first' in ' '.join(r.wait()) and r.api.S.key == lost, 'no address: says so, keeps the code'); r.label('Done'); r.label('Enter website address'); r.type(HOST_AT)
    r.wait(); r.key('back')
    # play: the example's instructions are 0.42, 1.43, 1.25 ... miles apart
    if r.api.S.screen == 'roll': r.label('Books')
    r.label('Example loop' if any(t == 'Example loop' for t in r.draw()) else 'Edited by a friend'); r.label('Menu'); r.label('Back to the start')
    bar = lambda x: r.tap(x, 770); ok(any(t == 'Play  30 mph' for t in r.draw()), 'play button with the speed'); r.shot('y_play')
    bar(240); ok(r.api.cur() == 2 and any(t == '30 mph,  next 1:00' for t in r.draw()), 'play from the start: on the way to the next'); r.shot('y_playing')
    r.wait(50000); a1 = r.api.cur(); r.wait(1000); ok(a1 == 2 and r.api.cur() == 3, '0.42 miles at 30 mph: rolls after 50.4 seconds')
    r.wait(170000); a1 = r.api.cur(); r.wait(3000); ok(a1 == 3 and r.api.cur() == 4, '1.43 miles: after 171.6 seconds')
    r.wait(75000)
    for i in range(6): bar(440)
    ok(any(t.startswith('60 mph,  next ') for t in r.draw()), 'plus while playing'); r.wait(36000); a1 = r.api.cur(); r.wait(3000); ok(a1 == 4 and r.api.cur() == 5, 'the rest goes at the new speed')
    r.wait(20000); r.key('down'); ok(r.api.cur() == 6 and r.api.auto() is not None, 'by hand while playing: goes on'); r.wait(110000); a1 = r.api.cur(); r.wait(4000); ok(a1 == 6 and r.api.cur() == 7, 'and counts from that press')
    bar(240); r.wait(3600000); ok(r.api.cur() == 7, 'pause holds'); bar(240); r.label('Menu'); r.label('Close menu'); ok(r.api.auto() is None, 'menu pauses')
    for i in range(30): bar(40)
    ok(any(t == 'Play  5 mph' for t in r.draw()), 'minus stops at 5'); [bar(440) for i in range(30)]; ok(any(t == 'Play  100 mph' for t in r.draw()), 'plus stops at 100'); bar(240); r.wait(1000000); ok(r.api.cur() == 14 and r.api.auto() is None, 'stops at the end')
    r.wait(2000); r5 = Reader(*r.state()); ok(r5.api.S.mph == 100 and r5.api.auto() is None, 'speed is remembered, playing is not')
    r.label('Menu'); r.label('Back to the start'); bar(240); r.L.execute('clock_ms = clock_ms + 200000'); r.wait(6000); ok(r.api.cur() == 7, f'after a sleep it catches up: at {r.api.cur()}')
    # rows at each size: text stays inside its row
    r.label('Books'); r.label('Long')
    for rows, h in ((6, 116), (4, 174), (5, 139)):
        while r.api.S.rows != rows: r.label('Menu'); r.label(f'On screen: {r.api.S.rows} (change)'); r.label('Close menu')
        for i in range(1, 700, 11):
            r.label('Menu'); r.label('Go to number'); r.type(str(i))
            for op in r.ops:
                if op[0] == 'text' and 52 < int(op[2]) < 740:
                    lh = int(op[4]['font']['line_height']); w = FONTS[lh].getlength(str(op[3]).encode('latin-1').decode()); y = (int(op[2]) - 48) % h
                    assert op[1] + w <= 480 and y + lh <= h + 2, (rows, i, y, str(op[3]))
        r.shot(f'y_rows{rows}')
    ok(True, 'three sizes, text stays in its row'); r.label('Books')
    # landscape: every screen, then the roll with its bar
    def turn(want):
        for i in range(3):
            if want in r.draw(): return
            r.label('Screen')
        assert want in r.draw(), want
    r.neat('books'); r.label('Settings'); r.neat('settings'); turn('Landscape'); ok(r.size() == (800, 480) and r.g.turned_to == 'landscape', 'landscape from Settings'); r.neat('settings, landscape'); r.shot('l_settings')
    ok('3' in r.draw(), 'landscape has its own number of rows'); r.label('Sign-in code'); r.neat('code, landscape'); r.shot('l_code'); r.label('Done'); r.neat('books, landscape'); r.shot('l_books')
    if r.api.S.screen == 'settings': r.label('Done')
    r.label('Get roll books'); r.neat('get, waiting'); r.wait(); r.neat('get, landscape'); r.shot('l_get'); r.label('Done')
    first = [str(a[3]) for a in r.ops if a[0] == 'text' and int(a[4]['font']['line_height']) == 30 and 70 < int(a[2]) < 320]; second = first[1]
    r.label(second); ok(r.api.S.screen == 'roll' and r.api.book()['title'].encode('latin-1').decode() == second, 'the right-hand column opens its own roll book'); r.label('Books')
    r.label('Example loop' if any(t == 'Example loop' for t in r.draw()) else 'Edited by a friend'); r.label('Menu'); r.shot('l_menu')
    btn = [a for a in r.ops if a[0] == 'rect' and int(a[4]) == 56]; ok(len(btn) == 6 and all(int(a[2]) + 56 <= 480 for a in btn), 'all six menu buttons are on the screen')
    r.label('Back to the start'); r.shot('l_roll'); ok(r.api.S.screen == 'roll' and r.api.cur() == 1, 'the roll in landscape')
    r.tap(400, 300); r.tap(400, 300); r.tap(400, 100); ok(r.api.cur() == 2, 'lower half forward, upper half back'); r.key('up'); r.key('down'); r.key('up'); ok(r.api.cur() == 3, 'side buttons change places in landscape'); r.key('right'); r.key('left'); ok(r.api.cur() == 3, 'left and right do not')
    v = r.api.S.mph; r.tap(270, 450); r.tap(270, 450); r.tap(650, 450); ok(r.api.S.mph == max(5, v - 10) + 5, 'minus and plus'); r.tap(170, 450); r.tap(697, 450); ok(r.api.cur() == 3 and r.api.auto() is None, 'gaps in the bar do nothing')
    r.tap(440, 450); ok(r.api.auto() is not None and any(',  next ' in t for t in r.draw()), 'play'); r.shot('l_playing'); r.wait(3600000); ok(r.api.cur() == 14 and r.api.auto() is None, 'plays to the end')
    r.g.ctx.device.battery = r.L.eval('function() return { percent = 12 } end'); r.neat('low battery'); r.shot('l_low'); r.g.ctx.device.battery = r.L.eval('function() return { percent = 64 } end')
    r.label('Menu'); r.label('Share'); r.wait(); r.neat('share, landscape'); r.shot('l_share'); r.label('Done'); r.label('Books'); r.label('Long')
    for rows, h in ((4, 106), (2, 212), (3, 141)):
        while r.api.S.wide != rows: r.label('Menu'); r.label(f'On screen: {r.api.S.wide} (change)'); r.label('Close menu')
        for i in range(1, 700, 11):
            r.label('Menu'); r.label('Go to number'); r.type(str(i)); r.neat(f'{rows} rows, {i}')
            for op in r.ops:
                if op[0] == 'text' and int(op[2]) < 424:
                    lh = int(op[4]['font']['line_height']); y = int(op[2]) % h; assert y + lh <= h + 2, (rows, i, y, str(op[3]))
        r.shot(f'l_rows{rows}')
    ok(r.api.S.rows == 5, 'three sizes in landscape, portrait keeps its own')
    r6 = Reader(*r.state()); ok(r6.size() == (800, 480) and r6.api.S.screen == 'roll' and r6.api.S.wide == 3, 'opens in landscape again, at the same place')
    r.label('Books'); r.label('Settings'); turn('Inverted Landscape'); ok(r.g.turned_to == 'landscape_inverted' and r.size() == (800, 480), 'landscape the other way up'); r.label('Done'); r.label('Long'); a1 = r.api.cur(); r.key('down'); a2 = r.api.cur(); r.key('up'); ok(a2 == a1 + 1 and r.api.cur() == a1, 'there the side buttons are as in portrait'); r.label('Books'); r.label('Settings'); r.label('Screen'); ok(r.size() == (480, 800), 'and back to portrait')
    r.wait(1000); r7 = Reader(*r.state(), old=True); r7.label('Settings'); r7.label('Screen'); a1 = r7.size(); r7.label('Screen'); ok(a1 == (800, 480) and r7.size() == (480, 800) and 'Portrait' in r7.draw(), 'older firmware: portrait and landscape only')
    r8 = Reader(r.state()[0], {k: re.sub('turn=\\w+', 'turn=landscape_inverted', v) for k, v in r.state()[1].items()}, old=True); ok(r8.size() == (800, 480), 'older firmware: the other way up falls back to landscape')
    ok(r.key('back') is True and r.api.S.screen == 'books' and r.key('back') is False, 'Back: settings, books, then leaves the app')
    # play in every orientation: same times, a figure that counts down, few redraws, and no timer needed
    ex = [f for f in r.state()[0].items() if 'Rail crossing' in f[1]][0]; files = {ex[0]: ex[1]}; bid = ex[1].split('\t')[1]; seen = []
    for t in ('portrait', 'landscape', 'landscape_inverted'):
        for speed in (30, 5):
            q = Reader(files, {'state.txt': f'turn={t}\nmph={speed}\nopen={bid}\n'}); plus = 440 if t == 'portrait' else 650; q.tap(440 if t != 'portrait' else 240, q.size()[1] - 28); said, moves = [], []
            if speed == 5:
                for i in range(25): q.tap(plus, q.size()[1] - 28); q.g.run(40)
                ok(q.api.S.mph == 100 and not q.g.refused, f'{t}: 25 quick presses of plus, no timer refused')
            else:
                q.neat(t + ' playing'); q.shot('p_' + t); n = 0; q.L.execute('INV = 0 local old = ctx.invalidate ctx.invalidate = function(self, ...) INV = INV + 1 return old(self, ...) end')
                for s in range(230):
                    c = q.api.cur(); q.wait(1000)
                    if q.api.cur() != c: moves.append((s, q.api.cur()))
                    w = [x for x in q.draw() if 'next ' in x][0].split('next ')[1]
                    if not said or said[-1] != w: said.append(w)
                ok(said[:6] == ['0:50', '0:40', '0:30', '0:20', '0:10', '3:00'], f'{t}: counts down {said[:12]}'); ok(int(q.g.INV) < 40, f'{int(q.g.INV)} redraws asked for in 230 seconds'); seen.append(moves)
    ok(seen[0] == seen[1] == seen[2] and [m[1] for m in seen[0]] == [3, 4], f'the roll moves at the same moments in all three: {seen[0]}')
    q = Reader(files, {'state.txt': f'turn=landscape\nmph=30\nopen={bid}\n'}); q.g.no_timers = True; q.tap(440, 450); q.wait(53000); ok(q.api.cur() == 3, 'no timers at all: still plays'); q.tap(440, 450); q.wait(3000); ok(q.g.tick is None and q.api.auto() is None, 'and stops ticking when paused')
    # random taps, with keyboard answers in time and late
    random.seed(2)
    for i in range(6000):
        q = random.random(); n = len(r.g.inputs)
        if q < .65: r.tap(random.randrange(r.size()[0]), random.randrange(r.size()[1]), random.choice(['tap'] * 5 + ['swipe_up', 'swipe_down', 'long']))
        elif q < .9: r.key(random.choice(['up', 'down', 'left', 'right', 'back']))
        else: r.wait(random.randrange(3000))
        if len(r.g.inputs) and (len(r.g.inputs) > n or random.random() < .05): r.type(random.choice(['', '3', '12.5', 'abc', lost]))
    ok(True, '6000 random taps and presses'); print('all passed')
if __name__ == '__main__': main()
