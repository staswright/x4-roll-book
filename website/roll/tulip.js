// Tulips: the drawing model, the ready-made junctions and symbols, and the strokes the reader draws.
//
// A tulip is a list of things on a 1000 x 1000 square, entry at the bottom:
//   { t: 'route' | 'road' | 'track', p: [x, y, x, y, ...] }   { t: 'sym', s: name, x, y }
// compile() turns it into "art", the only thing the reader sees: steps split by ';'
//   l<w>,x,y,x,y...  line of width w       f,x,y,...  filled shape     w,x,y,...  white shape
//   o<w>,x,y,r       circle                d,x,y,r    filled circle
// so new symbols can be added here without touching the reader app.

export const MAX_STEPS = 100;

const START = [500, 900], MID = [500, 520];
const route = (...pts) => ({ t: 'route', p: [...START, ...pts] });
const road = (...p) => ({ t: 'road', p });
const ring = (cx, cy, r, from, to, n) => {
  const p = [];
  for (let i = 0; i <= n; i++) {
    const a = (from + (to - from) * i / n) * Math.PI / 180;
    p.push(Math.round(cx + r * Math.sin(a)), Math.round(cy - r * Math.cos(a)));
  }
  return p;
};

const R = 170, CY = 470;
const roundabout = exit => {
  const out = { 1: [90, [940, CY]], 2: [0, [500, 70]], 3: [-90, [60, CY]] }[exit];
  const arms = [[90, [940, CY]], [0, [500, 70]], [-90, [60, CY]]].filter(a => a[0] !== out[0]);
  return [
    { t: 'road', p: ring(500, CY, R, 0, 360, 16) },
    ...arms.map(([a, end]) => road(...ring(500, CY, R, a, a, 1).slice(0, 2), ...end)),
    route(...ring(500, CY, R, 180, out[0], { 1: 3, 2: 6, 3: 9 }[exit]), ...out[1]),
  ];
};

export const PRESETS = [
  { name: 'Straight on', make: () => [route(500, 90)] },
  { name: 'Bear left', make: () => [route(...MID, 230, 130)] },
  { name: 'Bear right', make: () => [route(...MID, 770, 130)] },
  { name: 'Turn left', make: () => [route(...MID, 80, 520)] },
  { name: 'Turn right', make: () => [route(...MID, 920, 520)] },
  { name: 'Sharp left', make: () => [route(500, 420, 150, 760)] },
  { name: 'Sharp right', make: () => [route(500, 420, 850, 760)] },
  { name: 'U-turn left', make: () => [route(500, 340, 430, 220, 320, 220, 250, 340, 250, 830)] },
  { name: 'Crossroads, straight on', make: () => [road(80, 520, 920, 520), route(500, 90)] },
  { name: 'Crossroads, left', make: () => [road(...MID, 920, 520), road(...MID, 500, 90), route(...MID, 80, 520)] },
  { name: 'Crossroads, right', make: () => [road(...MID, 80, 520), road(...MID, 500, 90), route(...MID, 920, 520)] },
  { name: 'T junction, left', make: () => [road(...MID, 920, 520), route(...MID, 80, 520)] },
  { name: 'T junction, right', make: () => [road(...MID, 80, 520), route(...MID, 920, 520)] },
  { name: 'Fork, keep left', make: () => [road(...MID, 770, 130), route(...MID, 230, 130)] },
  { name: 'Fork, keep right', make: () => [road(...MID, 230, 130), route(...MID, 770, 130)] },
  { name: 'Straight on, road on left', make: () => [road(...MID, 80, 520), route(500, 90)] },
  { name: 'Straight on, road on right', make: () => [road(...MID, 920, 520), route(500, 90)] },
  { name: 'Leave the road, left', make: () => [road(...MID, 500, 90), route(...MID, 130, 300)] },
  { name: 'Leave the road, right', make: () => [road(...MID, 500, 90), route(...MID, 870, 300)] },
  { name: 'Roundabout, first exit', make: () => roundabout(1) },
  { name: 'Roundabout, second exit', make: () => roundabout(2) },
  { name: 'Roundabout, third exit', make: () => roundabout(3) },
];

// symbols: strokes around a middle point, about 200 across
export const SYMBOLS = {
  house: { name: 'House', art: 'l16,-80,-10,-80,90,80,90,80,-10;f,-110,0,0,-100,110,0' },
  tree: { name: 'Tree', art: 'd,0,-35,65;l24,0,20,0,100' },
  gate: { name: 'Gate', art: 'l20,-100,-60,-100,80;l20,100,-60,100,80;l12,-100,-30,100,-30;l12,-100,20,100,20;l12,-100,65,100,65' },
  sign: { name: 'Sign', art: 'l14,-90,-90,90,-90,90,10,-90,10,-90,-90;l18,0,10,0,100' },
  stop: { name: 'Stop sign', art: 'f,-40,-95,40,-95,95,-40,95,40,40,95,-40,95,-95,40,-95,-40;w,-60,-14,60,-14,60,14,-60,14' },
  lights: { name: 'Traffic lights', art: 'l14,-45,-105,45,-105,45,105,-45,105,-45,-105;d,0,-65,24;o10,0,0,22;d,0,65,24' },
  water: { name: 'Water crossing', art: 'l16,-120,-40,-80,-70,-40,-40,0,-10,40,-40,80,-70,120,-40;l16,-120,40,-80,10,-40,40,0,70,40,40,80,10,120,40' },
  bridge: { name: 'Bridge', art: 'l18,-110,-90,-70,-50,-70,50,-110,90;l18,110,-90,70,-50,70,50,110,90' },
  rail: { name: 'Railway', art: 'l14,-140,-28,140,-28;l14,-140,28,140,28;l14,-100,-60,-100,60;l14,-35,-60,-35,60;l14,35,-60,35,60;l14,100,-60,100,60' },
  pole: { name: 'Power line', art: 'l16,0,-110,0,110;l16,-75,-70,75,-70;l16,-50,-25,50,-25' },
  rocks: { name: 'Rocks', art: 'f,-110,70,-70,-20,-10,-40,20,70;f,30,70,50,10,90,0,115,70' },
  fence: { name: 'Fence', art: 'l12,-130,0,130,0;l12,-105,-35,-75,35;l12,-75,-35,-105,35;l12,-15,-35,15,35;l12,15,-35,-15,35;l12,75,-35,105,35;l12,105,-35,75,35' },
};

// what kind of place an instruction is: drawn in a 1000 square, shown about 34 dots across
export const POINTS = {
  start: { name: 'Start', art: 'l70,180,60,180,960;f,200,90,900,300,200,520' },
  finish: { name: 'Finish', art: 'l70,140,60,140,960;l50,140,90,900,90,900,560,140,560;f,140,90,390,90,390,325,140,325;f,640,90,900,90,900,325,640,325;f,390,325,640,325,640,560,390,560' },
  check: { name: 'Checkpoint', art: 'l70,180,60,180,960;l60,180,100,880,100,880,540,180,540' },
  time: { name: 'Time control', art: 'o80,500,520,400;l80,500,280,500,520,680,620' },
  fuel: { name: 'Fuel', art: 'f,140,80,620,80,620,940,140,940;w,230,180,530,180,530,420,230,420;l60,620,480,760,480,760,760,880,760,880,330,760,210' },
  service: { name: 'Service', art: 'l150,250,900,640,420;o110,700,300,200;w,700,300,820,40,1000,180' },
};

export const lengthOf = p => {
  let s = 0;
  for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return s;
};

// cut `by` off the end of a line, so the arrowhead's point is where the line ended
function shorten(p, by) {
  const q = p.slice();
  while (q.length >= 4) {
    const n = q.length, dx = q[n - 2] - q[n - 4], dy = q[n - 1] - q[n - 3], d = Math.hypot(dx, dy);
    if (d > by || (q.length === 4 && d > 0)) {
      const k = Math.max(0, d - by) / d;
      q[n - 2] = Math.round(q[n - 4] + dx * k);
      q[n - 1] = Math.round(q[n - 3] + dy * k);
      return q;
    }
    by -= d;
    q.length = n - 2;
  }
  return p.slice(0, 4);
}

function dashes(p, on, off) {
  const out = [];
  let left = on, drawing = true, cur = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    let x = p[i - 2], y = p[i - 1];
    let d = Math.hypot(p[i] - x, p[i + 1] - y);
    const ux = d ? (p[i] - x) / d : 0, uy = d ? (p[i + 1] - y) / d : 0;
    while (d > left) {
      x += ux * left; y += uy * left; d -= left;
      if (drawing) { cur.push(x, y); out.push(cur); }
      drawing = !drawing;
      cur = [x, y];
      left = drawing ? on : off;
    }
    left -= d;
    if (drawing) cur.push(p[i], p[i + 1]);
  }
  if (drawing && cur.length >= 4) out.push(cur);
  return out;
}

const SYM = 1.25;           // symbols are drawn a little larger than their outlines above
const shift = (art, dx, dy) => art.split(';').map(step => {
  const [op, ...n] = step.split(',');
  const v = n.map(c => Math.round(Number(c) * SYM));
  if (op[0] === 'o' || op === 'd') return [op, v[0] + dx, v[1] + dy, v[2]].join(',');
  return [op, ...v.map((c, i) => c + (i % 2 ? dy : dx))].join(',');
}).join(';');

export function compile(items) {
  const out = [];
  const each = t => items.filter(it => it.t === t);
  for (const it of each('road')) out.push('l26,' + it.p.join(','));
  for (const it of each('track')) {
    for (const d of dashes(it.p, 75, 50)) out.push('l26,' + d.map(Math.round).join(','));
  }
  for (const it of each('sym')) if (SYMBOLS[it.s]) out.push(shift(SYMBOLS[it.s].art, it.x, it.y));
  for (const { p } of each('route')) {
    const n = p.length, x = p[n - 2], y = p[n - 1];
    const body = shorten(p, 130);
    const bx = body[body.length - 2], by = body[body.length - 1];
    const d = Math.hypot(x - bx, y - by) || 1, ux = (x - bx) / d, uy = (y - by) / d;
    out.push('l54,' + body.join(','));
    out.push('f,' + [x, y, bx - uy * 85, by + ux * 85, bx + uy * 85, by - ux * 85].map(Math.round).join(','));
    out.push(`d,${p[0]},${p[1]},58`);
  }
  return out.join(';');
}

export const steps = art => (art ? art.split(';').length : 0);
export const mirror = items => items.map(it => it.t === 'sym' ? { ...it, x: 1000 - it.x }
  : { ...it, p: it.p.map((v, i) => i % 2 ? v : 1000 - v) });

// art -> SVG shapes, the way the reader app paints it: `px` is the size of the square in dots
export function artSVG(art, ox, oy, px) {
  if (!art) return '';
  const s = v => (v * px / 1000), X = v => (ox + s(v)).toFixed(1), Y = v => (oy + s(v)).toFixed(1);
  const pts = n => n.map((v, i) => i % 2 ? Y(v) : X(v)).join(' ');
  return art.split(';').map(step => {
    const [op, ...rest] = step.split(','), n = rest.map(Number), k = op[0];
    const w = Math.max(1, Math.round(s(Number(op.slice(1)))));
    if (k === 'l') return `<polyline points="${pts(n)}" fill="none" stroke="#000" stroke-width="${w}" stroke-linejoin="round"/>`;
    if (k === 'f') return `<polygon points="${pts(n)}" fill="#000"/>`;
    if (k === 'w') return `<polygon points="${pts(n)}" fill="#fff"/>`;
    if (k === 'o') return `<circle cx="${X(n[0])}" cy="${Y(n[1])}" r="${s(n[2]).toFixed(1)}" fill="none" stroke="#000" stroke-width="${w}"/>`;
    if (k === 'd') return `<circle cx="${X(n[0])}" cy="${Y(n[1])}" r="${s(n[2]).toFixed(1)}" fill="#000"/>`;
    return '';
  }).join('');
}
