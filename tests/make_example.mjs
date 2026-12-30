// Writes website/roll/example.json, the roll book a new installation starts with.
import fs from 'fs';
import { PRESETS, POINTS, compile } from '../website/roll/tulip.js';
const pick = n => PRESETS.find(p => p.name === n).make();
const sym = (s, x, y) => ({ t: 'sym', s, x, y });
const I = (total, name, o = {}, extra = []) => {
  const tulip = [...pick(name), ...extra], point = o.point || '';
  return { id: 'ex' + total, total, reset: false, cap: null, danger: 0, speed: null, speedEnd: false, note: '', ...o, point,
    tulip, art: compile(tulip), mark: point ? POINTS[point].art : '' };
};
const items = [
  I(0, 'Straight on', { point: 'start', note: 'Zero the odometer at the gate post' }, [sym('gate', 790, 790)]),
  I(42, 'T junction, right', { cap: 85, note: 'Paved road' }, [sym('stop', 790, 790)]),
  I(185, 'Leave the road, left', { cap: 30, note: 'Onto gravel' }, [sym('sign', 790, 790)]),
  I(310, 'Straight on', { danger: 2, note: 'Ford, deep on the left' }, [sym('water', 500, 480)]),
  I(368, 'Fork, keep right', { cap: 62 }, [sym('tree', 500, 200)]),
  I(555, 'Crossroads, left', { danger: 1, cap: 340, note: 'Traffic from the right' }),
  I(720, 'Straight on, road on right', { speed: 30, note: 'Farm' }, [sym('house', 210, 300)]),
  I(781, 'Straight on', { speed: 30, speedEnd: true, note: 'Last house' }, [sym('house', 790, 480)]),
  I(1034, 'Sharp left', { danger: 3, note: 'Drop on the outside, washed out edge' }, [sym('rocks', 790, 400)]),
  I(1290, 'Roundabout, second exit', { cap: 270, note: 'Follow Millbrook' }),
  I(1412, 'Turn right', { point: 'fuel', reset: true, note: 'Fuel stop, 15 minutes' }),
  I(65, 'Crossroads, straight on', { note: 'Rail crossing after' }, [sym('rail', 500, 330)]),
  I(230, 'Bear left', { cap: 210 }, [sym('pole', 790, 300)]),
  I(498, 'Straight on', { point: 'finish', note: 'Finish at the barn' }, [sym('house', 210, 480)]),
];
fs.writeFileSync(new URL('../website/roll/example.json', import.meta.url), JSON.stringify({ title: 'Example loop', unit: 'mi', decimals: 2, reader: true, items }));
