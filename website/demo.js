/* The reader on the front page: the example roll book, drawn by the editor's own code (roll/roll.js).
   Without it the page keeps its still picture. */
import { rowSVG } from './roll/roll.js';

const box = document.getElementById('demo');
const screen = box.querySelector('.reader-screen'), keys = box.querySelector('.reader-keys');
const ROWS = 5;
let cur = 4;

fetch('roll/example.json').then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).then(book => {
  const n = book.items.length;
  const draw = () => {
    const top = Math.max(0, Math.min(cur - 1, n - ROWS));
    let rows = '';
    for (let i = top; i < top + ROWS; i++) rows += `<div class="${i === cur ? 'now' : i < cur ? 'done' : ''}">${rowSVG(book, i)}</div>`;
    screen.innerHTML = `<div class="reader-top"><span>${book.title}</span><span>${cur + 1} / ${n}</span></div>${rows}`;
    keys.querySelector('[data-roll="-1"]').disabled = cur === 0;
    keys.querySelector('[data-roll="1"]').disabled = cur === n - 1;
  };
  const roll = d => { cur = Math.max(0, Math.min(n - 1, cur + d)); draw(); };
  keys.addEventListener('click', e => { const b = e.target.closest('[data-roll]'); if (b) roll(Number(b.dataset.roll)); });
  keys.hidden = false;
  draw();
}).catch(() => {});
