"""GPX and KML import: made-up rides with known turns, rally files, and the import box.
Needs serve.sh running and: pip install playwright. To add real files, name folders of them as arguments."""
import os, sys
from playwright.sync_api import sync_playwright
U = 'http://127.0.0.1:8099/'; OUT = '/tmp/shots/'; os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME') or next((p for p in ('/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') if os.path.exists(p)), None)
import glob, json, math, random, re
os.makedirs('/tmp/routes',exist_ok=True)
import urllib.request; code=urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8099/roll/reader/new',data=b'{}',method='POST')).read().decode().split()[1]
def ok(c,n): print(('ok    ' if c else 'FAIL  ')+n); return c
LAT0,LON0=39.5,-105.9
def ll(x,y): return LAT0+y/111194.93, LON0+x/(111194.93*math.cos(math.radians(LAT0)))
def ride(cmds,step=12,noise=0,seed=1,still=False):
    """('go',m) ('turn',deg) sharp, ('bend',deg,radius). Returns points, sharp turns [(s,deg)], length"""
    r=random.Random(seed); x=y=s=0; h=20; pts=[(0,0)]; T=[]
    for c in cmds:
        if c[0]=='go':
            n=max(1,round(c[1]/step))
            for _ in range(n): d=c[1]/n; x+=d*math.sin(math.radians(h)); y+=d*math.cos(math.radians(h)); s+=d; pts.append((x,y))
        elif c[0]=='turn': T.append((s,c[1])); h+=c[1]
        else:
            L=abs(math.radians(c[1]))*c[2]; n=max(2,round(L/step))
            T.append((s+L/2,c[1],c[2]))
            for _ in range(n): h+=c[1]/n/2; d=L/n; x+=d*math.sin(math.radians(h)); y+=d*math.cos(math.radians(h)); h+=c[1]/n/2; s+=d; pts.append((x,y))
    # GPS error wanders, it is not independent from point to point
    ex=ey=0; out=[]
    for i,(a,b) in enumerate(pts):
        ex=.9*ex+r.gauss(0,noise*.44); ey=.9*ey+r.gauss(0,noise*.44); out.append(ll(a+ex,b+ey))
        if still and i%60==59: out+= [ll(a+ex+r.gauss(0,1),b+ey+r.gauss(0,1)) for _ in range(40)]
    return out,T,s,pts
def gpx(pts,wpts='',name='Test ride',ns=''): return f'<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"{ns}><metadata><name>{name}</name></metadata>{wpts}<trk><name>T</name><trkseg>'+''.join(f'<trkpt lat="{a:.7f}" lon="{b:.7f}"/>' for a,b in pts)+'</trkseg></trk></gpx>'
bad=0

def T(c,n):
    global bad
    bad+=not ok(c,n)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=CHROME); c=b.new_context(viewport={'width':1360,'height':900}); g=c.new_page(); errs=[]
    g.on('pageerror',lambda e:errs.append(str(e)))
    g.goto(U+'roll/'); g.fill('#code',code); g.click('button.main'); g.wait_for_selector('.books')
    g.evaluate("import('./import.js').then(m=>{window.M=m})"); g.wait_for_timeout(300)
    def run(text,name='x.gpx',**o):
        o={'path':0,'points':True,'turns':'normal','caps':True,'unit':'km'}|o
        return g.evaluate("""async([t,n,o])=>{try{const r=await M.readRoute(new File([t],n));if(r.paths[o.path])0;const t0=performance.now();const b=M.buildItems(r,o);return {title:r.title,rally:r.rally,paths:r.paths.map(p=>[p.name,p.pts.length,p.length]),n:r.points.length,items:b.items.map(i=>({...i,mark:0})),marks:b.marks.length,w:b.warnings,ms:performance.now()-t0,map:M.mapSVG(b,400,200).length}}catch(e){return {error:e.constructor.name+': '+e.message}}}""",[text,name,o])
    CM=[('go',800),('turn',90),('go',400),('turn',-90),('go',1500),('bend',60,400),('go',600),('turn',-60),('go',300),('turn',130),('go',900),('bend',180,18),('go',700),('turn',-45),('go',500),('bend',-90,250),('go',400),('turn',90),('go',80),('turn',-90),('go',600)]
    for step,noise,still in ((12,0,0),(12,3,0),(20,4,1),(400,0,0),(3,2,1)):
        pts,tr,L,_=ride(CM,step,noise,still=still); r=run(gpx(pts))
        want=[t for t in tr if len(t)==2 or t[2]<50]; k=L/(r['items'][-1]['total']*10); got=[(i['total']*10*k,i) for i in r['items'][1:-1]]
        hit=[min(got,key=lambda q:abs(q[0]-t[0])) for t in want] if got else []
        far=max([abs(h[0]-t[0]) for h,t in zip(hit,want)] or [9999]); side=all((h[1]['tulip'][0]['p'][-2]-500)*t[1]>0 for h,t in zip(hit,want) if abs(t[1])<150)
        T((len(got)>=len(want)-(noise>=3)) and (far<max(45,L*.015) or len(got)<len(want)) and side and abs(r['items'][-1]['total']*10-L)<L*.03, f"every {step} m, {noise} m error{', stops' if still else ''}: {[round(t[0]) for t in want if min(abs(q[0]-t[0]) for q in got)>60] or ''} {len(got)}/{len(want)} turns, off by {far:.0f} m at most, length {r['items'][-1]['total']*10} of {L:.0f} m")
    m=x=0; worst=0
    for sd in range(60):
        q=random.Random(sd); pts,tr,L,_=ride(CM,q.choice([5,10,15,25]),q.choice([1,2,3]),seed=sd,still=sd%3==0); r=run(gpx(pts)); got=[i['total']*10 for i in r['items'][1:-1]]; want=[t[0] for t in tr if len(t)==2 or t[2]<50]; m+=sum(min([abs(a-w*r['items'][-1]['total']*10/L) for a in got])>60 for w in want); x+=sum(min(abs(a-w*r['items'][-1]['total']*10/L) for w in want)>60 for a in got); worst=max(worst,abs(r['items'][-1]['total']*10/L-1))
    T(m<=5 and x<=10 and worst<.03,f'60 noisy rides, 480 turns: {m} missed, {x} extra, length within {worst*100:.1f}%')
    pts,tr,L,_=ride(CM,12,3); few,norm,many=[len(run(gpx(pts),turns=t)['items']) for t in ('few','normal','many')]; T(few<norm<many,f'sensitivity {few} < {norm} < {many}')
    r=run(gpx(pts),turns=''); T(len(r['items'])==2,'no turns: start and finish'); r=run(gpx(pts),unit='mi'); T(abs(r['items'][-1]['total']/100*1609.344-L)<L*.03,'miles')
    r=run(gpx(ride(CM,12,0)[0])); caps=[i['cap'] for i in r['items']]; T(abs(caps[0]-20)<=3 and abs(caps[1]-110)<=3 and abs(caps[2]-20)<=3 and caps[-1] is None,f'headings {caps[:4]}')
    # waypoints: at a turn, on a straight, off the line, start, a place passed twice
    pts,tr,L,xy=ride([('go',1000),('turn',90),('go',1000),('turn',90),('go',1000),('turn',90),('go',1000),('turn',90),('go',600)],12,2)
    W=lambda x,y,n,e='':(lambda q:f'<wpt lat="{q[0]}" lon="{q[1]}"><name>{n}</name>{e}</wpt>')(ll(x,y))
    at=lambda s:min(((abs(s-i*12.05),k) for i,k in enumerate(xy)))[1]
    w=W(*xy[0],'Camp')+W(*at(1000),'Gas station')+W(*at(1500),'Bridge !!','<desc>&lt;b&gt;Narrow&lt;/b&gt;&lt;br&gt;one lane</desc>')+W(5000,5000,'Far away')+W(*xy[0],'007')+W(*at(3500),'CP 2')+W(*at(4300),'Tree & gate'.replace('&','&amp;'))
    r=run(gpx(pts,w)); I=r['items']; print('   ',[(i['total']/100,i['point'],i['note'],i['danger']) for i in I])
    T(I[0]['note']=='Camp' and I[0]['point']=='start','waypoint at the start joins the start'); T([i for i in I if i['point']=='fuel'][0]['tulip'][0]['p'][-2]>700,'fuel stop at a turn: one instruction with the turn')
    br=[i for i in I if 'Bridge' in i['note']][0]; T(br['danger']==2 and br['note']=='Bridge !!\nNarrow\none lane','note, HTML removed, danger marks'); T('1 waypoint more than 100 m' in ' '.join(r['w']),'far waypoint reported')
    tr2=[i for i in I if 'Tree' in i['note']][0]['total']; T(abs(tr2-430)<8,'place passed twice: second pass used'); T(all(a['total']<=b['total'] for a,b in zip(I,I[1:])),'in order')
    # other shapes of file
    pt=ride(CM,400,0)[0]; rte='<gpx xmlns="http://www.topografix.com/GPX/1/1"><rte><name>My route</name>'+''.join(f'<rtept lat="{a}" lon="{b}">{"<name>Left at church</name>" if i==3 else ""}</rtept>' for i,(a,b) in enumerate(pt))+'</rte></gpx>'
    r=run(rte); T(any(i['note']=='Left at church' for i in r['items']) and r['paths'][0][0]=='My route','GPX route with instructions')
    r=run('<gpx>'+''.join(f'<wpt lat="{a}" lon="{b}"><name>P{i}</name></wpt>' for i,(a,b) in enumerate(pt[:6]))+'</gpx>'); T(len(r['items'])==6 and 'straight lines' in r['w'][0],'waypoints only')
    kml='<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Map ride</name><Folder><Placemark><name>Line</name><LineString><coordinates>'+' '.join(f'{b:.6f},{a:.6f},0' for a,b in pts)+'</coordinates></LineString></Placemark><Placemark><name>Fuel here</name><Point><coordinates>%f,%f</coordinates></Point></Placemark></Folder></Document></kml>'%(ll(*at(1500))[::-1])
    r=run(kml,'a.kml'); T(r['title']=='Map ride' and any(i['point']=='fuel' for i in r['items']) and len(r['items'])>=6,'KML line and point')
    gxt='<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><gx:Track>'+''.join(f'<when>x</when><gx:coord>{b} {a} 0</gx:coord>' for a,b in pts)+'</gx:Track></Placemark></kml>'
    r=run(gxt,'My_ride.kml'); T(not r.get('error') and r['title']=='My ride' and len(r['items'])>=5,'KML track with an undeclared prefix '+str(r.get('error','')))
    for t,n,wd in (('PK\x03\x04','a.kmz','zipped'),('hello','a.gpx','could not be read'),('<html/>','a.xml','not a GPX'),('<gpx/>','a.gpx','no route'),(gpx(pts)[:3000],'a.gpx','cut short')): T(wd in run(t,n).get('error',''),'explains: '+wd)
    # rally files
    OR=os.environ.get('OPENRALLY')      # example.gpx from github.com/openrally/openrally
    ex=open(OR).read() if OR else None
    if ex: r=run(ex,'example.gpx'); I=r['items']; T(r['rally'] and len(I)==ex.count('<wpt '),f'official rally sample: {len(I)} instructions'); T(I[1]['speed']==65 and I[2]['speedEnd'] and I[3]['danger']==3 and I[5]['point']=='fuel' and '15 min' in I[5]['note'] and 'WPM 1' in [i['note'] for i in I],'speed zones, danger, fuel, waypoint types'); print('   ',r['w'])
    if ex: r=run(ex,unit='mi'); T(r['items'][1]['speed']==40 and abs(r['items'][11]['total']-round(10/1.609344*100))<=1500,'rally file in miles: limits converted, rounded down')
    q=lambda d,e='':f'<wpt lat="1" lon="1"><extensions><openrally:distance>{d}</openrally:distance>{e}</extensions></wpt>'; O=' xmlns:openrally="http://www.openrally.org/xmlschemas/GpxExtensions/v1.0.3"'
    for seq in ((0,5,9,2,4),(0,5,9,11,13)):
        r=run(f'<gpx{O}>'+''.join(q(d,'<openrally:reset/>' if d==9 else '') for d in seq)+'</gpx>'); T([i['total'] for i in r['items']]==[0,500,900,200,400] and [i['reset'] for i in r['items']]==[False,False,True,False,False],'odometer reset, distances '+str(seq))
    # real files: nothing breaks
    n=e=0; slow=0
    for f in sorted(sum((glob.glob(d+'/**/*.gpx',recursive=True)+glob.glob(d+'/**/*.kml',recursive=True) for d in sys.argv[1:]),[])):
        for o in ({'turns':'many'},{'points':False,'unit':'mi'}):
            r=run(open(f,encoding='utf-8',errors='replace').read(),os.path.basename(f),**o); n+=1
            if 'error' in r:
                if not r['error'].startswith('FileError'): T(False,f+' '+r['error'])
                e+=1
            else:
                slow=max(slow,r['ms']); assert all(isinstance(i['total'],int) and len(i['art'])<6000 and i['art'].count(';')<100 for i in r['items']),f
                if o.get('turns') and r['paths'] and r['paths'][0][1]>400: print('    ',os.path.basename(f)[:40],r['paths'][0][1],'points',round(r['paths'][0][2]/1000,1),'km ->',len(r['items']))
    T(True,f'{n} runs on real files, {e} refused with a reason, slowest {slow:.0f} ms')
    big=ride([('go',900),('turn',90),('go',700),('turn',-90)]*250,5,2)[0]; r=run(gpx(big)); T('error' not in r and r['ms']<4000,f"400 km, {len(big)} points: {len(r.get('items',[]))} instructions in {r.get('ms',0):.0f} ms")
    # through the dialog, saved and downloaded
    open('/tmp/routes/ride.gpx','w').write(gpx(ride(CM,12,3)[0],W(*ride(CM,12,0)[3][20],'Ford !!'),'Sunday &lt;loop&gt; &amp; back'))
    g.set_input_files('#route','/tmp/routes/ride.gpx'); g.wait_for_selector('.import'); g.wait_for_timeout(300); g.screenshot(path=OUT+'i_dialog.png'); a=g.inner_text('.result strong'); g.select_option('[name=turns]','many'); b2=g.inner_text('.result strong'); T(a!=b2,f'live count: {a} / {b2}'); g.select_option('[name=turns]','normal')
    g.click('.import [value=yes]'); g.wait_for_selector('.row'); g.click('.row[data-i="6"]'); g.wait_for_timeout(300); g.screenshot(path=OUT+'i_editor.png'); T(g.input_value('#title')=='Sunday <loop> & back' and g.locator('.row').count()==int(a.split()[0]),'saved and opened')
    g.goto(U+'roll/#/'); g.wait_for_selector('.bring'); g.wait_for_timeout(200); g.screenshot(path=OUT+'i_list.png')
    open('/tmp/routes/bad.gpx','w').write('nope'); g.set_input_files('#route','/tmp/routes/bad.gpx'); g.wait_for_selector('dialog[open]'); T('could not be read' in g.inner_text('dialog'),'bad file explained'); g.click('dialog button'); T(g.locator('dialog button').count()==1,'one OK button')
    g.set_viewport_size({'width':390,'height':780}); g.set_input_files('#route','/tmp/routes/ride.gpx'); g.wait_for_selector('.import'); g.wait_for_timeout(200); g.screenshot(path=OUT+'i_phone.png')
    T(not errs,'no page errors '+str(errs))
print('failures:',bad)
sys.exit(bad > 0)
