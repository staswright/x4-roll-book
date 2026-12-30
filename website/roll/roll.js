// One row of the roll, laid out in the same dots as the X4 Pro app (reader/app/src/main.lua):
// 480 across, 150 high at five rows a screen. Distances | tulip | notes.
import { artSVG } from './tulip.js';

export const ROW = { w: 480, h: 150, a: 152, b: 136 };

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { esc };

export const shown = (hundredths, decimals) => {
  const neg = hundredths < 0 ? '-' : '', v = Math.abs(hundredths);
  return neg + (decimals === 1 ? (Math.round(v / 10) / 10).toFixed(1) : (v / 100).toFixed(2));
};

// block digits, as the reader draws them: each is a few filled bars [x, y, w, h] on a w x h box
export function digitBars(c, w, h, t) {
  const m = Math.floor((h - t) / 2), r = w - t;
  const top = [0, 0, w, t], mid = [0, m, w, t], bot = [0, h - t, w, t];
  const L = [0, 0, t, h], Rr = [r, 0, t, h], ul = [0, 0, t, m + t], ll = [0, m, t, h - m], ur = [r, 0, t, m + t], lr = [r, m, t, h - m];
  return { 0: [top, bot, L, Rr], 1: [[0, 0, 5, t], [5, 0, t, h]], 2: [top, mid, bot, ur, ll], 3: [top, mid, bot, Rr], 4: [ul, mid, Rr],
    5: [top, mid, bot, ul, lr], 6: [top, mid, bot, L, lr], 7: [top, Rr], 8: [top, mid, bot, L, Rr], 9: [top, mid, bot, ul, Rr],
    '-': [mid] }[c] || [];
}

const cell = (c, w, t) => c === '.' ? t + 1 : c === '1' ? t + 5 : w;
export function digitsWidth(s, w, t, gap) {
  let x = 0;
  for (const c of s) x += cell(c, w, t) + gap;
  return x - gap;
}

export function digits(s, x, y, w, h, t, gap) {
  let out = '';
  for (const c of s) {
    if (c === '.') { out += `<rect x="${x}" y="${y + h - t - 1}" width="${t + 1}" height="${t + 1}"/>`; x += t + 1 + gap; continue; }
    for (const [bx, by, bw, bh] of digitBars(c, w, h, t)) out += `<rect x="${x + bx}" y="${y + by}" width="${bw}" height="${bh}"/>`;
    x += cell(c, w, t) + gap;
  }
  return out;
}

const fitWidth = (s, w, t, gap, room) => {
  while (w > 8 && digitsWidth(s, w, t, gap) > room) w--;
  return w;
};

// the reader's own font is not known here: about 0.56 of the line height a letter
const CHAR = 0.56;
export function wrapNote(note, room, high) {
  let lines = [];
  for (const lh of [30, 24, 20]) {
    const max = Math.floor(room / (lh * CHAR));
    lines = [];
    for (const para of note.split('\n')) {
      let line = '';
      for (let word of para.split(/ +/)) {
        while (word.length > max) { if (line) { lines.push(line); line = ''; } lines.push(word.slice(0, max)); word = word.slice(max); }
        const next = line ? line + ' ' + word : word;
        if (next.length > max) { lines.push(line); line = word; } else line = next;
      }
      lines.push(line);
    }
    if (lines.length * lh <= high) return { lh, lines, fits: true };
  }
  return { lh: 20, lines: lines.slice(0, Math.floor(high / 20)), fits: false };
}

export const base = (items, i) => i === 0 || items[i - 1].reset ? 0 : items[i - 1].total;

export function rowSVG(book, i) {
  const it = book.items[i], { w, h, a, b } = ROW;
  let o = '';
  const total = shown(it.total, book.decimals), part = shown(it.total - base(book.items, i), book.decimals);
  const dw = fitWidth(total, 24, 6, 6, a - 16);
  o += digits(total, 8, 12, dw, 46, 6, 6);
  if (it.reset) o += `<text x="8" y="86" font-size="17" font-weight="600">Reset to 0</text>`;
  const nw = String(i + 1).length * 12 + 14;
  o += `<rect x="8.5" y="${h - 45.5}" width="${nw}" height="36" fill="none" stroke="#000"/>`
    + `<text x="${8 + nw / 2}" y="${h - 20}" font-size="19" text-anchor="middle">${i + 1}</text>`;
  const pw = fitWidth(part, 13, 4, 4, a - 16 - nw - 20), pl = digitsWidth(part, pw, 4, 4);
  o += `<rect x="${a - 9 - pl - 14}" y="${h - 45}" width="${pl + 16}" height="36" fill="none" stroke="#000" stroke-width="2"/>`
    + digits(part, a - 15 - pl, h - 39, pw, 24, 4, 4);
  o += artSVG(it.art, a + 1, Math.round((h - b) / 2), b);
  const x0 = a + b + 10, x1 = w - 8;
  let x = x0, y = 10, used = false;
  const flow = width => { if (x > x0 && x + width > x1) { x = x0; y += 40; } const at = x; x += width + 10; used = true; return at; };
  if (it.danger) {
    const at = flow(it.danger * 14 - 4);
    for (let k = 0; k < it.danger; k++) o += `<rect x="${at + k * 14}" y="${y}" width="9" height="21"/><rect x="${at + k * 14}" y="${y + 25}" width="9" height="9"/>`;
  }
  if (it.mark) o += artSVG(it.mark, flow(34), y, 34);
  if (it.speed != null) {
    const s = String(it.speed), at = flow(36);
    o += `<circle cx="${at + 18}" cy="${y + 17}" r="17" fill="none" stroke="#000" stroke-width="3"/>`
      + `<text x="${at + 18}" y="${y + 23}" font-size="${s.length > 2 ? 14 : 18}" text-anchor="middle" font-weight="600">${s}</text>`;
    if (it.speedEnd) o += `<line x1="${at + 5}" y1="${y + 30}" x2="${at + 31}" y2="${y + 4}" stroke="#000" stroke-width="3"/>`;
  }
  if (it.cap != null) {
    const s = String(it.cap).padStart(3, '0'), at = flow(40 + digitsWidth(s, 14, 4, 4));
    o += `<text x="${at}" y="${y + 25}" font-size="16">CAP</text>` + digits(s, at + 40, y + 4, 14, 26, 4, 4);
  }
  const ny = used ? y + 42 : 10;
  if (it.note) {
    const n = wrapNote(it.note, x1 - x0, h - 6 - ny);
    n.lines.forEach((l, k) => { o += `<text x="${x0}" y="${ny + k * n.lh + n.lh * 0.78}" font-size="${n.lh * 0.8}">${esc(l)}</text>`; });
  }
  o += `<path d="M${a}.5 0V${h}M${a + b}.5 0V${h}" stroke="#000" fill="none"/><path d="M0 ${h - 1}H${w}" stroke="#000" stroke-width="2"/>`;
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${o}</svg>`;
}

// what a rider would trip over: shown under the fields. (On the reader a row is 139 high, not 150:
// the play button takes the rest.)
export function problems(book, i) {
  const it = book.items[i], out = [];
  if (it.total < base(book.items, i)) out.push('This distance is shorter than the one before it.');
  let lines = 0, x = 0;
  for (const wd of [it.danger ? it.danger * 14 - 4 : 0, it.mark ? 34 : 0, it.speed != null ? 36 : 0, it.cap != null ? 90 : 0]) {
    if (!wd) continue;
    if (!lines || x + wd > 174) { lines++; x = 0; }
    x += wd + 10;
  }
  const ny = lines ? 10 + (lines - 1) * 40 + 42 : 10;
  if (it.note && !wrapNote(it.note, 174, 139 - 6 - ny).fits) out.push('The note is too long to show in full on the reader.');
  return out;
}
