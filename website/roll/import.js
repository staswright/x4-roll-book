// GPX and KML files -> roll book instructions. Everything happens in the browser: the file itself is
// never sent anywhere, only the finished roll book is saved. Street names are the exception, and only when
// asked for: a few places around each turn are looked up on a map (streets.js).
//
//   readRoute(file)            -> { title, paths, points, rally, unit }
//   buildItems(route, options) -> { items, marks, line, length, warnings }
//
// A file has the line that was ridden or planned, and maybe waypoints. It does not have the other roads,
// so turns are found from the shape of the line, and tulips show only that line.
import { compile, POINTS, PRESETS } from './tulip.js';

const MAX_FILE = 30 * 1024 * 1024, MAX_ITEMS = 2000;
const MILE = 1609.344, RAD = Math.PI / 180, EARTH = 6371008.8;
export const SENSITIVITY = { few: 65, normal: 36, many: 25 };       // smallest change of direction, degrees

class FileError extends Error {}

// ---------------------------------------------------------------- reading the file

const named = (el, name) => [...el.children].filter(c => c.localName.toLowerCase() === name);
const all = (el, name) => [...el.getElementsByTagName('*')].filter(c => c.localName.toLowerCase() === name);
const textOf = (el, name) => (named(el, name)[0]?.textContent || '').trim();

const tidy = s => s.replace(/\s+/g, ' ').trim();
// descriptions are often HTML
function plain(s) {
  if (/[<&]/.test(s)) s = new DOMParser().parseFromString(s.replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '$&\n'), 'text/html').body.textContent;
  return s.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();
}

function parseXML(s) {
  const parse = t => { const d = new DOMParser().parseFromString(t, 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
  let doc = parse(s);
  if (!doc) {                                  // some apps use a prefix they never declared
    const used = new Set([...s.matchAll(/<\/?([A-Za-z_][\w.-]*):/g)].map(m => m[1]));
    const add = [...used].filter(p => p !== 'xml' && !new RegExp(`xmlns:${p}\\s*=`).test(s)).map(p => ` xmlns:${p}="urn:${p}"`).join('');
    if (add) doc = parse(s.replace(/<(gpx|kml)\b/i, '$&' + add));
  }
  return doc;
}

const place = (lat, lon) => {
  const a = parseFloat(lat), b = parseFloat(lon);
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null;
};

// the rally tags of an OpenRally GPX (openrally.org), by local name; null for an ordinary waypoint
function rallyTags(wpt) {
  const out = {};
  for (const x of named(wpt, 'extensions')) for (const e of x.getElementsByTagName('*')) {
    if (/openrally/i.test(e.namespaceURI || '') || /^openrally:/i.test(e.nodeName)) out[e.localName.toLowerCase()] = { text: e.textContent.trim(), name: e.getAttribute('name') || '' };
  }
  return Number.isFinite(parseFloat(out.distance?.text)) ? out : null;
}

function readGPX(root) {
  const paths = [], points = [];
  const point = (el, order) => {
    const at = place(el.getAttribute('lat'), el.getAttribute('lon'));
    if (at) points.push({ at, name: tidy(textOf(el, 'name')), desc: plain(textOf(el, 'desc') || textOf(el, 'cmt')), sym: textOf(el, 'sym') + ' ' + textOf(el, 'type'), tags: rallyTags(el), order });
  };
  named(root, 'wpt').forEach(el => point(el));
  named(root, 'trk').forEach((trk, i) => {
    const pts = named(trk, 'trkseg').flatMap(seg => named(seg, 'trkpt').map(p => place(p.getAttribute('lat'), p.getAttribute('lon'))).filter(Boolean));
    if (pts.length > 1) paths.push({ name: tidy(textOf(trk, 'name')) || 'Track ' + (i + 1), pts });
  });
  named(root, 'rte').forEach((rte, i) => {
    const pts = [];
    for (const p of named(rte, 'rtept')) {
      const at = place(p.getAttribute('lat'), p.getAttribute('lon'));
      if (at) pts.push(at);
      for (const r of all(p, 'rpt')) { const q = place(r.getAttribute('lat'), r.getAttribute('lon')); if (q) pts.push(q); }     // Garmin's shape points
    }
    if (pts.length < 2) return;
    // a route's own points count as waypoints when they say something, unless a track carries the line
    if (!named(root, 'trk').length) named(rte, 'rtept').forEach(p => { if (textOf(p, 'name') || textOf(p, 'desc') || textOf(p, 'cmt')) point(p, true); });
    paths.push({ name: tidy(textOf(rte, 'name')) || 'Route ' + (i + 1), pts });
  });
  const meta = named(root, 'metadata')[0];
  const unit = meta && all(meta, 'units').map(e => e.textContent.trim().toLowerCase())[0];
  return { title: tidy((meta && textOf(meta, 'name')) || textOf(root, 'name')), paths, points, unit: unit ? (unit === 'metric' ? 'km' : 'mi') : null };
}

function readKML(root) {
  const paths = [], points = [];
  const coords = el => (el?.textContent || '').trim().split(/\s+/).map(c => { const [lon, lat] = c.split(','); return place(lat, lon); }).filter(Boolean);
  for (const pm of all(root, 'placemark')) {
    const name = tidy(textOf(pm, 'name')), desc = plain(textOf(pm, 'description'));
    const lines = all(pm, 'linestring').map(l => coords(named(l, 'coordinates')[0]));
    for (const t of all(pm, 'track')) lines.push(named(t, 'coord').map(c => { const [lon, lat] = c.textContent.trim().split(/\s+/); return place(lat, lon); }).filter(Boolean));
    lines.filter(p => p.length > 1).forEach((pts, i, a) => paths.push({ name: (name || 'Line ' + (paths.length + 1)) + (a.length > 1 ? ' ' + (i + 1) : ''), pts }));
    for (const p of all(pm, 'point')) { const at = coords(named(p, 'coordinates')[0])[0]; if (at) points.push({ at, name, desc, sym: '', tags: null }); }
  }
  const top = named(root, 'document')[0] || named(root, 'folder')[0];
  return { title: tidy(top ? textOf(top, 'name') : ''), paths, points, unit: null };
}

export async function readRoute(file) {
  if (file.size > MAX_FILE) throw new FileError('That file is over 30 MB. Export a shorter part of the route.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new FileError('That is a zipped file, such as a KMZ. Unzip it (rename it to end in .zip if needed) and choose the .kml file inside.');
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  let enc = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : (head.match(/encoding=["']([\w-]+)/) || [])[1] || 'utf-8';
  let s;
  try { s = new TextDecoder(enc).decode(bytes); } catch { s = new TextDecoder().decode(bytes); }
  const doc = parseXML(s.trim()), root = doc?.documentElement, kind = root?.localName.toLowerCase();
  if (!root) throw new FileError('That file could not be read. It may be damaged or cut short.');
  if (kind !== 'gpx' && kind !== 'kml') throw new FileError('That is not a GPX or KML file.');
  const r = kind === 'gpx' ? readGPX(root) : readKML(root);
  if (!r.paths.length && !r.points.length) throw new FileError(all(root, 'networklink').length
    ? 'That KML only links to a map online. Export the map itself and choose that file.' : 'There is no route, track or waypoint in that file.');
  r.title = (r.title || file.name.replace(/\.[^.]*$/, '').replace(/[_]+/g, ' ')).trim().slice(0, 60);
  r.rally = r.points.filter(p => p.tags).length > 1;
  for (const p of r.paths) p.length = lengthOf(p.pts);
  return r;
}

// ---------------------------------------------------------------- the line, in metres

const wrap = a => ((a + 540) % 360 + 360) % 360 - 180;
const step = (a, b) => [wrap(b[1] - a[1]) * RAD * EARTH * Math.cos((a[0] + b[0]) / 2 * RAD), (b[0] - a[0]) * RAD * EARTH];
const lengthOf = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(...step(pts[i - 1], pts[i])); return s; };

const EVERY = 5;              // metres between the samples that turns are looked for in

function measure(pts) {
  // steps under 8 m are mostly the receiver's own wander, which would add up to distance that was not ridden
  const keep = [pts[0]], s = [0], x = [0], y = [0];
  pts.forEach((p, i) => {
    if (!i) return;
    const [dx, dy] = step(keep[keep.length - 1], p), d = Math.hypot(dx, dy);
    if (d < 8 && i < pts.length - 1 || d === 0) return;
    const n = s.length - 1;
    keep.push(p); s.push(s[n] + d); x.push(x[n] + dx); y.push(y[n] + dy);
  });
  const total = s[s.length - 1], n = Math.floor(total / EVERY) + 1;
  let X = new Float64Array(n), Y = new Float64Array(n);
  for (let i = 0, j = 1; i < n; i++) {
    const at = i * EVERY;
    while (j < s.length - 1 && s[j] < at) j++;
    const k = s.length > 1 ? (at - s[j - 1]) / (s[j] - s[j - 1]) : 0;
    X[i] = s.length > 1 ? x[j - 1] + (x[j] - x[j - 1]) * k : 0;
    Y[i] = s.length > 1 ? y[j - 1] + (y[j] - y[j - 1]) * k : 0;
  }
  const soft = v => { const o = new Float64Array(n); for (let i = 0; i < n; i++) { const r = Math.min(2, i, n - 1 - i); let t = 0; for (let k = -r; k <= r; k++) t += v[i + k]; o[i] = t / (2 * r + 1); } return o; };
  X = soft(soft(X)); Y = soft(soft(Y));
  const clampI = i => Math.max(0, Math.min(n - 1, Math.round(i)));
  const L = { pts: keep, s, total, n, X, Y };
  // compass heading from one distance to another
  L.heading = (from, to) => { const a = clampI(from / EVERY), b = clampI(to / EVERY); return Math.atan2(X[b] - X[a], Y[b] - Y[a]) / RAD; };
  L.turnAt = m => m < 12 || m > total - 12 ? 0 : wrap(L.heading(m + 8, m + 40) - L.heading(m - 40, m - 8));
  return L;
}

// stretches where the line changes direction by at least `least` degrees: { s, from, to, turn }
function findTurns(L, least) {
  const out = [];
  let i = 0;
  const t = i => L.turnAt(i * EVERY);
  while (i < L.n) {
    const v = t(i);
    if (Math.abs(v) < least * 0.6) { i++; continue; }
    let j = i, best = i, big = 0;
    // a hairpin passes 180 degrees, where left and right swap sides: still the same turn
    while (j < L.n && Math.abs(t(j)) >= least * 0.6 && (Math.sign(t(j)) === Math.sign(t(Math.max(i, j - 1))) || Math.abs(t(j)) > 120)) { if (Math.abs(t(j)) > big) { big = Math.abs(t(j)); best = j; } j++; }
    if (big >= least) {
      const from = i * EVERY, to = (j - 1) * EVERY, long = to - from > 75;
      let turn = 0;                            // added up, so a loop of 270 degrees stays 270
      for (let m = from - 20, h = L.heading(m - 30, m); m < to + 20; m += 20) { const g = L.heading(m - 10, m + 20); turn += wrap(g - h); h = g; }
      out.push({ s: long ? from + 24 : best * EVERY, from: from + 16, to: to - 16, turn: long || Math.abs(turn) > 150 ? turn : t(best) });
    }
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------- tulips

const straight = () => PRESETS[0].make();

function arrow(angle) {
  if (Math.abs(angle) < 12) return straight();
  const a = Math.round(angle / 5) * 5 * RAD, c = v => Math.max(60, Math.min(940, Math.round(v)));
  return [{ t: 'route', p: [500, 900, 500, 520, c(500 + 420 * Math.sin(a)), c(520 - 420 * Math.cos(a))] }];
}

// keep the corners of a line, drop the points between them
function simplify(p, eps) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const e = d ? Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / d : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (e > far) { far = e; at = i; }
  }
  return far > eps ? [...simplify(p.slice(0, at + 1), eps).slice(0, -1), ...simplify(p.slice(at), eps)] : [a, b];
}

// hairpins, loops and long bends: the real shape, turned so the rider comes in from the bottom
function shape(L, from, to) {
  const i0 = Math.max(0, Math.round((from - 40) / EVERY)), i1 = Math.min(L.n - 1, Math.round((to + 45) / EVERY));
  const h = L.heading(from - 40, from) * RAD, cos = Math.cos(h), sin = Math.sin(h), p = [];
  for (let i = i0; i <= i1; i++) { const dx = L.X[i] - L.X[i0], dy = L.Y[i] - L.Y[i0]; p.push([dx * cos - dy * sin, -(dx * sin + dy * cos)]); }
  const wide = Math.max(...p.map(q => Math.abs(q[0])), 1), up = Math.max(...p.map(q => -q[1]), 1), down = Math.max(...p.map(q => q[1]), 0);
  const k = Math.min(370 / wide, 800 / (up + down)), y0 = 910 - down * k;
  const q = simplify(p.map(([x, y]) => [500 + x * k, y0 + y * k]), 22);
  return q.length > 30 ? null : [{ t: 'route', p: q.flatMap(c => c.map(v => Math.max(40, Math.min(960, Math.round(v))))) }];
}

const tulipFor = (L, t) => (Math.abs(t.turn) > 120 || t.to - t.from > 75) && shape(L, t.from, t.to) || arrow(wrap(t.turn));

// ---------------------------------------------------------------- waypoints

const KINDS = [['time', /\btime ?control\b|\btc ?\d+\b/i], ['fuel', /\b(fuel|petrol|gasoline|gas( station)?|benzin|essence|gasolina)\b/i],
  ['check', /\bcheck ?point\b|\bcp ?\d+\b|\bcontrol\b/i], ['service', /\bservice\b/i], ['finish', /^\s*(finish|end|arriv[eé]e|ziel|meta)\b/i], ['start', /^\s*(start|depart|d[eé]part)\b/i]];
const kindOf = p => (KINDS.find(([, re]) => re.test(p.name) || re.test(p.sym)) || [''])[0];

function noteOf(p) {
  const name = /^(wpt?|waypoint|point|pt)?[ #_.-]*\d*$/i.test(p.name) ? '' : p.name;      // a number says nothing the roll does not
  return [name, p.desc && !name.includes(p.desc) && !/^\d+$/.test(p.desc) ? (p.desc.startsWith(name) ? p.desc.slice(name.length).trim() : p.desc) : ''].filter(Boolean).join('\n').slice(0, 200);
}

// where on the line a waypoint sits. The line can pass a place twice: take the first pass after `after`.
function onLine(L, at, after, reach) {
  const passes = [];
  let best = null;
  for (let i = 1; i < L.pts.length; i++) {
    const [ax, ay] = step(at, L.pts[i - 1]), [dx, dy] = step(L.pts[i - 1], L.pts[i]), dd = dx * dx + dy * dy;
    const k = dd ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / dd)) : 0;
    const d = Math.hypot(ax + dx * k, ay + dy * k), s = L.s[i - 1] + (L.s[i] - L.s[i - 1]) * k;
    if (d > reach) { if (best) passes.push(best); best = null; } else if (!best || d < best.d) best = { d, s };
  }
  if (best) passes.push(best);
  if (!passes.length) return null;
  const near = Math.min(...passes.map(p => p.d)), good = passes.filter(p => p.d <= near + 20);
  return (good.find(p => p.s >= after - 1) || good[0]).s;
}

// where to look for the road before and after an instruction: [lat, lon, heading]. Only turns and the start
// change the road, and a place past the next turn (or before the last one) would be on another road.
function placeAt(L, m) {
  let a = 1, b = L.s.length - 1;
  while (a < b) { const c = (a + b) >> 1; if (L.s[c] < m) a = c + 1; else b = c; }
  const k = (m - L.s[a - 1]) / (L.s[a] - L.s[a - 1] || 1), [p, q] = [L.pts[a - 1], L.pts[a]], r = v => Math.round(v * 1e5) / 1e5;
  return [r(p[0] + (q[0] - p[0]) * k), r(p[1] + wrap(q[1] - p[1]) * k), Math.round(L.heading(m - 10, m + 10))];
}
function waysOf(L, turns) {
  const all = findTurns(L, SENSITIVITY.normal);           // those left out of the roll book count here too
  return turns.map(t => {
    if (!t) return null;
    if (!t.start && t.to - t.from < 1) t = { from: t.from - 15, to: t.to + 20 };      // a waypoint need not sit right on the corner
    let room = L.total - t.to, back = t.from;
    for (const b of all) { if (b.s > t.to + 10) room = Math.min(room, b.from - t.to); if (b.s < t.from - 10) back = Math.min(back, t.from - b.to); }
    const pick = (far, left) => { const f = far.filter(d => d < left - 5); return f.length || left < 4 ? f : [left / 2]; };
    return { start: !!t.start, before: t.start ? [] : pick([12, 25, 45], back).reverse().map(d => placeAt(L, t.from - d)), after: pick(t.start ? [15, 30, 50, 80] : [12, 25, 40, 60], room).map(d => placeAt(L, t.to + d)) };
  });
}

// ---------------------------------------------------------------- the roll book

const uid = () => Math.random().toString(36).slice(2, 10);
const item = (total, o = {}) => {
  const tulip = o.tulip || straight(), point = o.point || '';
  return { id: uid(), total: Math.max(0, Math.round(total)), reset: false, cap: null, danger: 0, speed: null, speedEnd: false, note: '', ...o,
    point, tulip, art: compile(tulip), mark: point ? POINTS[point].art : '' };
};
const compass = h => Math.round((h % 360 + 360) % 360) % 360;

// what the other OpenRally tags become: words in the note
const WORDS = { fn: 'End of neutralization', dt: 'Start of transfer', ft: 'End of transfer', endfuel: 'End of fuel', medical: 'Medical', helicopter: 'Helicopter', police: 'Police', fire: 'Fire',
  spectators: 'Spectators', media: 'Media', radio: 'Radio', begintireservice: 'Tire service', endtireservice: 'End of tire service', toilets: 'Toilets', giveway: 'Give way',
  sensitivezone: 'Sensitive zone', startofassistance: 'Start of assistance', finishofassistance: 'End of assistance', startofzone: 'Start of zone', village: 'Village' };

function rallyItems(route, L, o, warnings) {
  const from = route.unit || 'km', scale = from === o.unit ? 1 : from === 'km' ? 1 / 1.609344 : 1.609344;
  const list = route.points.filter(p => p.tags), marks = [], turns = [];
  let zero = 0, zone = null, after = 0, drawings = 0;
  const items = list.map((p, i) => {
    const t = p.tags, has = k => k in t, d = parseFloat(t.distance.text), next = list[i + 1] && parseFloat(list[i + 1].tags.distance.text);
    const total = (d - zero) * scale * 100;
    const r = { note: noteOf(p) }, add = s => { r.note = (r.note ? r.note + '\n' : '') + s; };
    const fast = v => Math.max(1, Math.min(999, Math.floor(v * scale + 1e-6)));      // a converted limit is rounded down
    if (has('danger')) r.danger = Math.max(0, Math.min(3, parseInt(t.danger.text) || 0));
    if (has('cap') && /^\d+/.test(t.cap.text)) r.cap = Math.min(360, parseInt(t.cap.text));
    if (has('dz') || has('speed')) { const v = parseFloat(t.speed?.text || t.dz?.text); if (v > 0) r.speed = zone = fast(v); else add('Speed zone'); }
    if (has('fz') && r.speed == null) { if (zone) { r.speed = zone; r.speedEnd = true; } else add('End of speed zone'); zone = null; }
    r.point = has('timecontrol') ? 'time' : has('fuel') ? 'fuel' : has('checkpoint') || has('passagecontrol') ? 'check' : has('dss') ? 'start' : has('ass') ? 'finish' : kindOf(p);
    if (has('stop')) add(parseInt(t.stop.text) ? `Stop ${parseInt(t.stop.text)} s` : 'Stop');
    if (has('neutralization')) { const n = parseInt(t.neutralization.text); add(n ? `Neutralized ${n % 60 ? n + ' s' : n / 60 + ' min'}` : 'Neutralized'); }
    for (const k of ['wpm', 'wpe', 'wps', 'wpc', 'wpv', 'wpp', 'wpn']) if (has(k)) add(`${k.toUpperCase()} ${t[k].name}`.trim());
    for (const k in WORDS) if (has(k)) add(WORDS[k]);
    if (has('tulip') || has('notes')) drawings++;
    if (has('reset') || next < d / 2) {          // a slightly smaller distance is a slip in the file, and the editor marks it
      r.reset = i < list.length - 1;
      zero = next < d ? 0 : d;                  // the file either starts over at 0 or keeps counting
    }
    if (L) {
      const s = onLine(L, p.at, after, 100);
      if (s !== null) { after = s; r.tulip = Math.abs(L.turnAt(s)) >= 20 ? arrow(L.turnAt(s)) : straight(); }
    }
    const s = L && after && r.tulip ? after : null;
    turns.push(i ? s !== null && Math.abs(L.turnAt(s)) >= 20 ? { from: s, to: s } : null : L ? { from: after, to: after, start: true } : null);
    r.note = r.note.slice(0, 200);
    marks.push(p.at);
    return item(total, r);
  });
  const plainOnes = route.points.length - list.length;
  if (plainOnes) warnings.push(`${plainOnes} waypoint${plainOnes > 1 ? 's' : ''} without a rally distance left out.`);
  if (drawings) warnings.push(`This file has its own tulip or note drawings (${drawings}). Those are pictures the reader app cannot show, so ${L ? 'tulips are drawn from the line instead' : 'draw those tulips in the editor'}.`);
  return { items, marks, ways: L ? waysOf(L, turns) : [] };
}

// options: { path: number, points: bool, turns: '' | 'few' | 'normal' | 'many', caps: bool, unit: 'mi' | 'km' }
export function buildItems(route, o) {
  const warnings = [], path = route.paths[o.path] || route.paths[0];
  const pts = path ? path.pts : route.points.map(p => p.at);
  const line = pts.length > 1 ? pts : [];
  if (path && !path.L) path.L = measure(path.pts);
  const L = path ? path.L : null, unit = 100 / (o.unit === 'km' ? 1000 : MILE);
  if (route.rally) return { ...rallyItems(route, L, o, warnings), line, warnings };

  if (!path) {
    // waypoints alone: straight lines between them
    warnings.push('This file has waypoints but no route or track, so distances are straight lines. Check them against your odometer.');
    if (!o.points) return { items: [item(0, { point: 'start' })], marks: [], ways: [], line, warnings };
    let s = 0;
    const items = route.points.map((p, i) => {
      if (i) s += Math.hypot(...step(route.points[i - 1].at, p.at));
      const head = (a, b) => { const [dx, dy] = step(a.at, b.at); return Math.atan2(dx, dy) / RAD; }, b = route.points[i + 1], a = route.points[i - 1];
      return item(s * unit, { note: noteOf(p), point: kindOf(p) || (i ? b ? '' : 'finish' : 'start'), danger: Math.min(3, (p.name.match(/!+/) || [''])[0].length),
        tulip: a && b ? arrow(wrap(head(p, b) - head(a, p))) : straight(), cap: b && o.caps ? compass(head(p, b)) : null });
    });
    return { items, marks: route.points.map(p => p.at), ways: [], line, warnings };
  }
  if (L.total / (path.pts.length - 1) > 400) warnings.push('The line in this file is only a few points joined up, so distances are straight lines. Export it as a track for true distances.');

  const bends = findTurns(L, SENSITIVITY[o.turns] || SENSITIVITY.normal);
  const rows = [{ s: 0, point: 'start', note: '' }, { s: L.total, point: 'finish', note: '' }];
  let left = 0, after = 0;
  if (o.points) {
    for (const p of route.points) {
      const s = onLine(L, p.at, after, 100);
      if (s === null) { left++; continue; }
      after = s;
      const end = s < 40 ? rows[0] : s > L.total - 40 ? rows[1] : null, note = noteOf(p), danger = Math.min(3, (p.name.match(/!+/) || [''])[0].length);
      if (end) { end.note = [end.note, note].filter(Boolean).join('\n').slice(0, 200); end.danger = Math.max(end.danger || 0, danger); const k = kindOf(p); if (k && k !== 'start' && k !== 'finish') end.point = k; continue; }
      const turn = bends.filter(b => Math.abs(b.s - s) <= 45 && !b.used).sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
      if (turn) turn.used = true;
      rows.push({ s, note, danger, point: kindOf(p), turn: turn || { s, from: s, to: s, turn: Math.abs(L.turnAt(s)) >= 20 ? L.turnAt(s) : 0 } });
    }
    if (left) warnings.push(`${left} waypoint${left > 1 ? 's' : ''} more than 100 m from the line left out.`);
  }
  if (o.turns) for (const b of bends) if (!b.used && b.s > 40 && b.s < L.total - 40) rows.push({ s: b.s, note: '', point: '', turn: b });
  if (rows.length > MAX_ITEMS) throw new FileError(`That makes ${rows.length} instructions, and a roll book holds ${MAX_ITEMS}. Choose fewer turns or a shorter path.`);
  rows.sort((a, b) => a.s - b.s);
  const marks = [];
  const items = rows.map(r => {
    const out = r.turn && r.turn.to > r.s ? r.turn.to : r.s, i = Math.min(L.n - 1, Math.round(r.s / EVERY));
    marks.push(i * EVERY);
    return item(r.s * unit, { note: r.note, danger: r.danger || 0, point: r.point, tulip: r.turn ? tulipFor(L, r.turn) : straight(),
      cap: o.caps && r.s < L.total - 15 ? compass(L.heading(out + 10, out + 60)) : null });
  });
  // back from metres along the line to places, for the little map
  let j = 1;
  const at = marks.map(m => { while (j < L.s.length - 1 && L.s[j] < m) j++; return L.pts[j - (m < (L.s[j - 1] + L.s[j]) / 2 ? 1 : 0)] || L.pts[0]; });
  const ways = waysOf(L, rows.map((r, i) => !i ? { from: 0, to: 0, start: true } : r.turn && Math.abs(r.turn.turn) >= 12 ? r.turn : null));
  return { items, marks: at, ways, line, warnings };
}

// the line and its instructions as a small picture, north up
export function mapSVG({ line, marks }, w, h) {
  const pts = line.length ? line : marks;
  if (pts.length < 2) return '';
  const o = pts[0], xy = p => { const [x, y] = [wrap(p[1] - o[1]) * Math.cos(o[0] * RAD), p[0] - o[0]]; return [x, -y]; };
  const every = Math.ceil(pts.length / 3000), P = pts.filter((_, i) => i % every === 0 || i === pts.length - 1).map(xy);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = Math.min((w - 24) / (x1 - x0 || 1e-9), (h - 24) / (y1 - y0 || 1e-9)), ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
  const f = ([x, y]) => [(ox + (x - x0) * k).toFixed(1), (oy + (y - y0) * k).toFixed(1)];
  const r = marks.length > 150 ? 2 : marks.length > 50 ? 3 : 4;
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="The route, with a dot at each instruction"><polyline points="${P.map(p => f(p).join(',')).join(' ')}" fill="none" stroke="#000" stroke-width="2" stroke-linejoin="round"/>`
    + marks.map((m, i) => { const [x, y] = f(xy(m)); return `<circle cx="${x}" cy="${y}" r="${i ? r : r + 2}" fill="${i ? '#ffe833' : '#29c5e8'}" stroke="#000"/>`; }).join('') + '</svg>';
}
