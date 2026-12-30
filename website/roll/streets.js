// Street names, only when asked for. A few points on either side of each turn go to this website, which
// asks OpenStreetMap which roads run there. The matching is done here: the road that is followed out of the
// turn gets its name in the note, not simply the nearest one.

const REACH = 25, PER_ASK = 200;         // metres from the line; turns in one question

// buildItems says for each instruction which places to look at; those the map has not been asked about yet
const keyOf = w => w.before.concat(w.after).map(p => p.join()).join(' ');

export function roadsWanted(made, known) {
  const seen = new Set();
  return made.ways.filter(w => { if (!w || !w.after.length) return false; const k = keyOf(w); if (known.asked.has(k) || seen.has(k)) return false; return seen.add(k); });
}

// ask(lines) -> the roads near those lines. known = { asked: Set, roads: Map } is kept while the box is open
export async function fetchRoads(made, known, ask, progress) {
  const want = roadsWanted(made, known);
  for (let i = 0; i < want.length; i += PER_ASK) {
    if (want.length > PER_ASK) progress?.(i, want.length);
    const part = want.slice(i, i + PER_ASK);
    for (const r of (await ask(part.map(w => w.before.concat(w.after)))).roads) known.roads.set(r.id, r);
    for (const w of part) known.asked.add(keyOf(w));
  }
}

const SHORT = { road: 'Rd', street: 'St', avenue: 'Ave', drive: 'Dr', lane: 'Ln', highway: 'Hwy', boulevard: 'Blvd', court: 'Ct', circle: 'Cir', trail: 'Trl', parkway: 'Pkwy', place: 'Pl', terrace: 'Ter' };
const SIDES = /^(north|south|east|west|northeast|northwest|southeast|southwest|[ns][ew]?|[ew])$/i;

// "North Mill Road" -> "North Mill Rd", "Forest Road 512" -> "Forest Rd 512", as on the signs
function shorten(name) {
  const w = name.split(' ');
  let i = w.length - 1;
  if (i > 1 && (/\d/.test(w[i]) || SIDES.test(w[i]))) i--;
  if (i > 0) w[i] = SHORT[w[i].toLowerCase()] || w[i];
  return w.join(' ');
}
const first = s => (s || '').split(';')[0].trim();
// big roads are signed by number, the others by name
const nameOf = r => (/^(motorway|trunk)(_link)?$/.test(r.kind) ? first(r.ref) || first(r.name) : first(r.name) || first(r.ref));

const M = 111194.93, turned = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };     // a road has no direction

// the name of the road that fits these places best, '' when it has none, null when no road is there
function roadAt(places, roads) {
  if (!places.length) return null;
  const cos = Math.cos(places[0][0] * Math.PI / 180), fit = new Map();
  places.forEach(([lat, lon, head], n) => {
    for (const r of roads) {
      if (lat < r.box[0] || lat > r.box[1] || lon < r.box[2] || lon > r.box[3]) continue;
      let best = Infinity;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const ax = (r.line[i + 1] - lon) * M * cos, ay = (r.line[i] - lat) * M, dx = (r.line[i + 3] - lon) * M * cos - ax, dy = (r.line[i + 2] - lat) * M - ay;
        const dd = dx * dx + dy * dy, k = dd ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / dd)) : 0;
        const d = Math.hypot(ax + dx * k, ay + dy * k) + (dd && turned(Math.atan2(dx, dy) * 180 / Math.PI, head) > 35 ? 30 : 0);       // a road that crosses here
        if (d < best) best = d;
      }
      if (best > 40) continue;
      // a road is cut into pieces at every junction: the pieces with one name count as one road
      const key = nameOf(r) || '#' + r.id;
      if (!fit.has(key)) fit.set(key, places.map(() => 40));
      const f = fit.get(key);
      f[n] = Math.min(f[n], best);
    }
  });
  let name = null, low = REACH - 7;
  for (const [key, f] of fit) { const mean = f.reduce((a, b) => a + b, 0) / f.length; if (mean < low) { low = mean; name = key[0] === '#' ? '' : key; } }
  return name;
}

// writes the names into the notes; says how many turns got one and how many are left without
export function nameStreets(made, known) {
  const roads = [...known.roads.values()];
  for (const r of roads) if (!r.box) {
    const lat = r.line.filter((_, i) => i % 2 === 0), lon = r.line.filter((_, i) => i % 2), pad = 0.0004, min = a => a.reduce((x, y) => Math.min(x, y)), max = a => a.reduce((x, y) => Math.max(x, y));
    const wide = pad / Math.max(0.05, Math.cos(lat[0] * Math.PI / 180));
    r.box = [min(lat) - pad, max(lat) + pad, min(lon) - wide, max(lon) + wide];
  }
  let named = 0, blank = 0;
  made.items.forEach((it, i) => {
    const w = made.ways[i];
    if (!w || !w.after.length) return;
    const name = roadAt(w.after, roads);
    if (!name) { blank++; return; }
    const short = shorten(name), note = it.note.toLowerCase();
    named++;
    if (note.includes(name.toLowerCase()) || note.includes(short.toLowerCase())) return;         // the file said it already
    const line = (w.start ? 'On ' : roadAt(w.before, roads) === name ? 'Stay on ' : 'Onto ') + short;
    if (it.note.length + line.length < 200) it.note = (it.note ? it.note + '\n' : '') + line;
  });
  return { named, blank };
}
