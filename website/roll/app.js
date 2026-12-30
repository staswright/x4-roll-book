import { PRESETS, SYMBOLS, POINTS, MAX_STEPS, compile, steps, mirror, artSVG } from './tulip.js';
import { rowSVG, shown, base, problems, esc } from './roll.js';
import { readRoute, buildItems, mapSVG } from './import.js';
import { roadsWanted, fetchRoads, nameStreets } from './streets.js';

const app = document.getElementById('app'), toastEl = document.getElementById('toast'), ask = document.getElementById('ask');
const $ = (s, el = app) => el.querySelector(s), $$ = (s, el = app) => [...el.querySelectorAll(s)];
const NAME = 'eReader Roll Book';
const MARK = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="#ffe833"/><path d="M24 48V28H42" fill="none" stroke="#0a1220" stroke-width="7"/><circle cx="24" cy="48" r="7" fill="#0a1220"/><path d="M40 15 56 28 40 41z" fill="#0a1220"/></svg>';
const BRAND = `<a class="brand" href="../">${MARK}<span>${NAME}</span></a>`;
const uid = () => Math.random().toString(36).slice(2, 10);

async function api(method, path, body) {
  let r;
  try {
    // hosts often refuse PUT and DELETE, so both travel as POST
    const send = method !== 'GET';
    r = await fetch('api/' + path + (method === 'PUT' || method === 'DELETE' ? '?_method=' + method : ''), { method: send ? 'POST' : 'GET',
      headers: send ? { 'Content-Type': 'application/json' } : {}, body: send ? JSON.stringify(body || {}) : undefined });
  } catch { throw Object.assign(new Error('The server cannot be reached.'), { status: 0 }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'The server answered ' + r.status + '.'), { status: r.status });
  return j;
}

let toastTimer;
function toast(text, label, fn) {
  clearTimeout(toastTimer);
  toastEl.textContent = text;
  if (label) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { toastEl.textContent = ''; fn(); };
    toastEl.append(b);
  }
  toastTimer = setTimeout(() => { toastEl.textContent = ''; }, label ? 8000 : 4000);
}

function confirmBox(title, text, yes) {
  return new Promise(done => {
    ask.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p>${esc(text)}</p>
      <div class="end">${yes ? `<button value="no">Cancel</button><button value="yes" class="danger">${esc(yes)}</button>` : '<button value="no" class="main">OK</button>'}</div></form>`;
    ask.returnValue = 'no';
    ask.onclose = () => done(ask.returnValue === 'yes');
    ask.showModal();
  });
}

const distance = v => {
  const s = String(v).trim().replace(',', '.');
  if (!/^\d{1,5}(\.\d{0,2})?$|^\.\d{1,2}$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
};
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// ---------------------------------------------------------------- pages

function signIn(then) {
  document.title = 'Sign in - ' + NAME;
  app.innerHTML = `<form class="signin">${BRAND}<h1>Sign in</h1>
    <label>Your sign-in code<input name="code" id="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-JKLM" maxlength="20" required></label>
    <p class="hint">12 letters and numbers. On the reader, open ${NAME} and choose Settings to see it.</p>
    <button class="main">Sign in</button><p class="warn" role="alert"></p></form>`;
  const box = $('#code');
  box.focus();
  box.oninput = () => {                       // dashes appear by themselves while typing at the end
    if (box.selectionStart !== box.value.length) return;
    box.value = box.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12).replace(/(.{4})(?=.)/g, '$1-');
  };
  $('form').onsubmit = async e => {
    e.preventDefault();
    const b = $('button');
    b.disabled = true;
    try { await api('POST', 'login', { code: box.value }); then(); }
    catch (err) { $('.warn').textContent = err.message; b.disabled = false; box.select(); }
  };
}

const ROLE = { own: '', write: 'Shared with you, you can change it', read: 'Shared with you, read only' };

async function booksPage() {
  const list = await api('GET', 'books');
  document.title = 'Roll books - ' + NAME;
  app.innerHTML = `<div class="page">${BRAND}<header class="bar"><h1>Roll books</h1>
      <button class="quiet" id="out">Sign out</button></header>
    <form class="new"><label>New roll book<input name="title" maxlength="60" required placeholder="Sunday loop, stage 1"></label>
      <label>Distances in<select name="unit"><option value="mi">Miles</option><option value="km">Kilometres</option></select></label>
      <button class="main">Create</button></form>
    <div class="bring"><button id="bring">Import a GPX or KML file</button><input type="file" id="route" accept=".gpx,.kml,.kmz,.xml" hidden>
      <p class="hint">Makes a roll book from a route, a recorded track or waypoints.</p></div>
    <form class="join"><label for="join">Add a roll book shared with you</label><div><input id="join" inputmode="numeric" autocomplete="off" placeholder="6-digit code" maxlength="9" required><button>Add</button></div></form>
    ${list.length ? `<ul class="books">${list.map(b => `<li data-id="${b.id}">
      <a href="#/book/${b.id}"><strong>${esc(b.title)}</strong><span class="hint">${plural(b.count, 'instruction')}, ${shown(b.length, b.decimals)} ${b.unit}${b.reader ? '' : '. Not sent to the reader'}</span>
        ${b.role !== 'own' ? `<span class="tag">${ROLE[b.role]}</span>` : b.share ? `<span class="tag">Shared${b.people ? ', added by ' + plural(b.people, 'person').replace('persons', 'people') : ''}</span>` : ''}</a>
      ${b.role === 'own' ? '<button data-do="share">Share</button>' : ''}<button data-do="clone">Clone</button>
      <button data-do="delete" class="danger">${b.role === 'own' ? 'Delete' : 'Remove'}</button></li>`).join('')}</ul>`
    : '<p>No roll books yet. Name the first one above and choose Create.</p>'}</div>`;
  $('select').value = localStorage.getItem('unit') === 'km' ? 'km' : 'mi';
  $('.new').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, unit = f.unit.value;
    localStorage.setItem('unit', unit);
    try { location.hash = '#/book/' + (await api('POST', 'books', { title: f.title.value, unit, decimals: 2, items: [blank(0, 'start')] })).id; }
    catch (err) { toast(err.message); }
  };
  $('.join').onsubmit = async e => {
    e.preventDefault();
    try { const b = await api('POST', 'add', { code: $('#join').value }); await booksPage(); toast(`"${b.title}" added. ${b.role === 'write' ? 'You can change it.' : 'It is read only; clone it to make your own.'}`); }
    catch (err) { if (err.status === 401) fail(err); else { toast(err.message); $('#join')?.select(); } }
  };
  $('#bring').onclick = () => $('#route').click();
  $('#route').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    $('#bring').disabled = true;
    try { importBox(await readRoute(file)); }
    catch (err) { console.warn(err); await confirmBox('That file was not imported', err.constructor.name === 'FileError' ? err.message : 'Something in it could not be read.'); }
    finally { if ($('#bring')) $('#bring').disabled = false; }
  };
  $('#out').onclick = async () => { await api('POST', 'logout', {}).catch(() => {}); signIn(route); };
  $$('.books button').forEach(b => { b.onclick = async () => {
    const id = b.closest('li').dataset.id, meta = list.find(x => x.id === id);
    try {
      if (b.dataset.do === 'share') return shareBox(meta, booksPage);
      if (b.dataset.do === 'clone') return await clone(meta);
      if (meta.role === 'own') {
        if (!await confirmBox('Delete this roll book?', `"${meta.title}" is removed from the website for good${meta.people ? ', for everyone it is shared with too' : ''}. A copy already on a reader stays there.`, 'Delete')) return;
      } else if (!await confirmBox('Remove this roll book from your list?', `"${meta.title}" stays with its owner. To get it back you need its code again.`, 'Remove')) return;
      await api('DELETE', 'books/' + id);
      await booksPage();
    } catch (err) { fail(err); }
  }; });
}

// choose what goes into the roll book, with the result shown before anything is saved
function importBox(route) {
  const unit = route.unit || (localStorage.getItem('unit') === 'km' ? 'km' : 'mi');
  const longest = route.paths.reduce((best, p, i) => p.length > route.paths[best].length ? i : best, 0);
  const far = p => (p.length / (unit === 'km' ? 1000 : 1609.344)).toFixed(1) + ' ' + unit;
  ask.innerHTML = `<form method="dialog" class="import"><h2>Make a roll book from this file</h2>
    <label>Title<input name="title" maxlength="60" required></label>
    ${route.paths.length > 1 ? `<label>Path to follow<select name="path">${route.paths.map((p, i) => `<option value="${i}">${esc(p.name.slice(0, 60))}, ${far(p)}</option>`).join('')}</select></label>` : ''}
    ${route.rally ? '<p>This is a rally roadbook file. Distances, headings, danger marks, speed zones and controls come from it.</p>' : `
    ${route.points.length ? `<label class="tick"><input type="checkbox" name="points" checked>Add the ${plural(route.points.length, 'waypoint')} in the file</label>` : ''}
    ${route.paths.length ? `<label>Turns to add<select name="turns"><option value="few">Sharp turns only</option><option value="normal" selected>Clear turns</option><option value="many">Every bend</option><option value="">None</option></select></label>` : ''}
    <label class="tick"><input type="checkbox" name="caps" checked>Add the heading (CAP) after each instruction</label>`}
    ${route.paths.length ? `<div><label class="tick"><input type="checkbox" name="streets">Add street names</label>
      <p class="hint">Sends the places of the turns, not the file or who you are, to a map service. Names from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>.</p></div>` : ''}
    <label>Distances in<select name="unit"><option value="mi">Miles</option><option value="km">Kilometres</option></select></label>
    <div class="map"></div>
    <div role="status" class="result"></div>
    <div class="end"><button value="no" formnovalidate>Cancel</button><button class="main" value="yes">Create roll book</button></div></form>`;
  const f = ask.querySelector('form'), make = f.querySelector('.main');
  let made = null, turnNo = 0, streets = '', trouble = '';
  const known = { asked: new Set(), roads: new Map() };
  f.elements.title.value = route.title;
  f.unit.value = unit;
  if (f.path) f.path.value = longest;
  // street names: looked up once for each turn, and kept while this box is open
  const look = async () => {
    const mine = ++turnNo, on = f.streets?.checked;
    streets = trouble = '';
    show();
    if (!on || !made) return;
    if (roadsWanted(made, known).length) {
      make.disabled = true;
      const say = t => { if (mine === turnNo) f.querySelector('.streets').textContent = t; };
      say('Looking up street names...');
      try { await fetchRoads(made, known, async lines => { if (mine !== turnNo || !ask.open || !f.isConnected) throw new Error('stopped'); return api('POST', 'roads', { lines: lines.map(l => l.map(p => p.slice(0, 2))) }); }, (n, all) => say(`Looking up street names, ${n} of ${all} turns...`)); }
      catch (err) { if (mine === turnNo) trouble = err.message; }
      if (mine !== turnNo || !f.isConnected) return;
    }
    if (!trouble) {
      const r = nameStreets(made, known);
      streets = r.named ? `Street names found for ${r.named} of ${plural(r.named + r.blank, 'place')}.${r.blank ? ' The others have none on the map.' : ''} Names can be wrong where roads run side by side.` : 'The map has no street names for these turns.';
    }
    show(true);
  };
  const show = keep => {
    if (!keep) {
      made = null;
      try { made = buildItems(route, { path: f.path ? Number(f.path.value) : 0, points: !!f.points?.checked, turns: f.turns?.value || '', caps: !!f.caps?.checked, unit: f.unit.value }); }
      catch (err) { f.querySelector('.map').innerHTML = ''; f.querySelector('.result').innerHTML = `<p class="warn">${esc(err.constructor.name === 'FileError' ? err.message : 'This file could not be turned into a roll book.')}</p>`; }
    }
    make.disabled = !made;
    if (!made) return;
    const b = { items: made.items, decimals: 2, unit: f.unit.value }, long = made.items.filter((_, i) => problems(b, i).some(p => p.startsWith('The note'))).length;
    let sum = 0, last = 0;
    for (const it of made.items) { last = it.total; if (it.reset) { sum += last; last = 0; } }
    f.querySelector('.map').innerHTML = mapSVG(made, 400, 200);
    f.querySelector('.result').innerHTML = `<p><strong>${plural(made.items.length, 'instruction')}, ${shown(sum + last, 2)} ${b.unit}</strong></p><p class="streets${trouble ? ' warn' : ''}">${esc(trouble || streets)}</p>`
      + [...made.warnings, long ? `${plural(long, 'note')} too long to show in full on the reader.` : ''].filter(Boolean).map(w => `<p class="hint">${esc(w)}</p>`).join('')
      + (route.rally ? '' : '<p class="hint">The file does not show side roads or hazards. Check every instruction before you ride it.</p>');
  };
  f.oninput = e => { if (e.target.name !== 'title') look(); };
  f.onsubmit = async e => {
    if (e.submitter?.value !== 'yes') return;
    e.preventDefault();
    make.disabled = true;
    try {
      const saved = await api('POST', 'books', { title: f.elements.title.value, unit: f.unit.value, decimals: 2, items: made.items });
      localStorage.setItem('unit', f.unit.value);
      ask.close();
      location.hash = '#/book/' + saved.id;
    } catch (err) {
      make.disabled = false;
      if (err.status === 401) { ask.close(); return fail(err); }
      f.querySelector('.result').innerHTML = `<p class="warn">${esc(err.message)}</p>`;
    }
  };
  ask.onclose = null;
  show();
  ask.showModal();
}

async function clone(b) {
  const made = await api('POST', 'books/' + b.id + '/clone', {});
  location.hash = '#/book/' + made.id;
  toast('Cloned. This copy is yours to change.');
}

// the two share codes of a roll book; `then` runs when the box closes
async function shareBox(b, then) {
  let live = b.share ? b : null, touched = false;
  const spaced = c => c.slice(0, 3) + ' ' + c.slice(3);
  const act = async (method, body) => { live = await api(method, 'books/' + b.id + '/share', body); touched = true; b.share = live.share; b.people = live.people; draw(); };
  const row = (title, text, code) => `<div class="code"><div><strong>${title}</strong><span class="hint">${text}</span></div><output>${spaced(code)}</output><button type="button" data-copy="${code}">Copy</button></div>`;
  const draw = () => {
    const on = live && live.share;
    ask.innerHTML = `<form method="dialog"><h2>Share "${esc(b.title)}"</h2>
      ${on ? `<p>Give someone one of these codes. They enter it on this website, signed in with their own code.</p>
        ${row('Read only', 'They can view it, download it and clone it.', live.share.read)}${row('Read and write', 'They can also change this roll book.', live.share.write)}
        <p class="hint">${live.people ? `Added by ${plural(live.people, 'person').replace('persons', 'people')}. ` : ''}New codes stop the old ones from working, but people already added stay. Stop sharing removes everyone.</p>
        <div class="end"><button type="button" class="danger" data-act="stop">Stop sharing</button><button type="button" data-act="new">Make new codes</button><button class="main">Done</button></div>`
      : `<p>This makes two 6-digit codes: one lets people read the roll book, the other lets them change it too.</p>
        <div class="end"><button>Cancel</button><button type="button" class="main" data-act="start">Make share codes</button></div>`}
      <p class="warn" role="alert"></p></form>`;
    ask.querySelectorAll('[data-copy]').forEach(x => { x.onclick = async () => {
      try { await navigator.clipboard.writeText(x.dataset.copy); x.textContent = 'Copied'; } catch { x.textContent = 'Select it to copy'; }
    }; });
    ask.querySelectorAll('[data-act]').forEach(x => { x.onclick = async () => {
      if (x.dataset.act === 'stop' && live.people && x.dataset.sure !== '1') { x.dataset.sure = '1'; x.textContent = 'Stop and remove everyone?'; return; }
      x.disabled = true;
      try { await act(x.dataset.act === 'stop' ? 'DELETE' : 'POST', x.dataset.act === 'new' ? { new: true } : {}); }
      catch (err) { x.disabled = false; ask.querySelector('.warn').textContent = err.message; }
    }; });
  };
  ask.onclose = () => { if (touched && then) then(); };
  draw();
  ask.showModal();
}

// ---------------------------------------------------------------- editor

const blank = (total, point = '') => {
  const tulip = PRESETS[0].make();
  return { id: uid(), total, reset: false, cap: null, danger: 0, speed: null, speedEnd: false, point, note: '',
    tulip, art: compile(tulip), mark: point ? POINTS[point].art : '' };
};

let fixed = false;             // a roll book this account may only read
let book = null, sel = 0, tool = 'move', picked = null;          // picked: index of the chosen thing in the tulip
let undo = [], redo = [], saveTimer = null, saving = null, dirty = false, blocked = false;

const cur = () => book.items[sel];
const snap = () => JSON.stringify({ items: book.items, sel });

let lastTag = null, lastAt = 0;
// call before a change; changes with the same tag in quick succession undo as one
function before(tag) {
  const now = Date.now();
  if (!tag || tag !== lastTag || now - lastAt > 1500) { undo.push(snap()); if (undo.length > 100) undo.shift(); }
  redo = [];
  lastTag = tag || null;
  lastAt = now;
}

function step(from, to) {
  if (!from.length) return;
  to.push(snap());
  const s = JSON.parse(from.pop());
  book.items = s.items;
  sel = Math.min(s.sel, book.items.length - 1);
  picked = null;
  lastTag = null;
  drawRoll();
  drawPanel();
  changed();
}

function state(text, bad) { const s = $('.state'); if (s) { s.textContent = text; s.classList.toggle('warn', !!bad); } }

function changed() {
  dirty = true;
  const u = $('#undo'), r = $('#redo');
  if (u) { u.disabled = !undo.length; r.disabled = !redo.length; }
  if (blocked) return;
  state('Saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(store, 700);
}

async function store() {
  clearTimeout(saveTimer);
  if (saving) await saving;
  if (!dirty || blocked || !book) return;
  const b = book;
  dirty = false;
  saving = api('PUT', 'books/' + b.id, b).then(r => { b.rev = r.rev; if (book === b && !dirty) state('Saved'); }, err => {
    dirty = true;
    if (book !== b) { toast('The last change was not saved. ' + err.message); return; }
    if (err.status === 409) {
      blocked = true;
      state('Not saved', true);
      toast(err.message, 'Reload', () => { dirty = false; editorPage(b.id); });
    } else if (err.status === 401) { state('Signed out', true); blocked = true; toast('You were signed out. Sign in again in another tab, then choose Save.', 'Save', () => { blocked = false; store(); }); }
    else { state('Not saved', true); toast(err.message, 'Try again', store); if (err.status === 0 || err.status >= 500) saveTimer = setTimeout(store, 8000); }
  });
  await saving;
  saving = null;
}
window.addEventListener('beforeunload', e => { if (dirty) { store(); e.preventDefault(); } });

async function editorPage(id, at = 0) {
  book = await api('GET', 'books/' + id);
  fixed = book.role === 'read';
  if (!book.items.length) book.items.push(blank(0, 'start'));
  sel = 0; picked = null; tool = 'move'; undo = []; redo = []; dirty = false; blocked = false; lastTag = null;
  document.title = book.title + ' - ' + NAME;
  app.innerHTML = `<div class="editor"><header class="top"><a class="brand mark" href="../" aria-label="${NAME} home">${MARK}</a><a class="button" href="#/">Roll books</a>
      <input id="title" aria-label="Roll book title" maxlength="60" value="${esc(book.title)}">
      ${fixed ? '<button id="usb">Save file for USB</button>' : '<button id="settings">Book settings</button>'}${book.role === 'own' ? '<button id="share">Share</button>' : ''}<button id="clone"${fixed ? ' class="main"' : ''}>${fixed ? 'Clone to make changes' : 'Clone'}</button>
      ${fixed ? '<span class="state">Read only</span>' : '<button id="undo" disabled>Undo</button><button id="redo" disabled>Redo</button><span class="state" role="status">Saved</span>'}</header>
    <section class="holder" aria-label="The roll"><div class="roller"></div><div class="roll"></div><div class="roller"></div></section>
    <section class="panel" aria-label="Instruction"></section></div>`;
  sel = Math.min(at, book.items.length - 1);
  $('#clone').onclick = async () => { try { await store(); if (!dirty) await clone(book); } catch (err) { fail(err); } };
  if ($('#share')) $('#share').onclick = () => shareBox(book);
  if (fixed) {
    $('#title').readOnly = true;
    $('#usb').onclick = usbFile;
    drawRoll();
    drawPanel();
    return;
  }
  $('#title').oninput = e => { book.title = e.target.value; document.title = book.title + ' - ' + NAME; changed(); };
  $('#undo').onclick = () => step(undo, redo);
  $('#redo').onclick = () => step(redo, undo);
  $('#settings').onclick = settingsBox;
  drawRoll();
  drawPanel();
}

function rowLabel(i) {
  const it = book.items[i];
  return `Instruction ${i + 1}, ${shown(it.total, book.decimals)} ${book.unit}${it.note ? ', ' + it.note : ''}`;
}

function drawRoll() {
  $('.roll').innerHTML = book.items.map((_, i) => `<button class="row" data-i="${i}"></button>`).join('')
    + (fixed ? '' : '<button class="add">Add instruction at the end</button>');
  book.items.forEach((_, i) => drawRow(i));
  $('.roll').onclick = e => {
    if (e.target.closest('.add')) return insert(book.items.length);
    const b = e.target.closest('.row');
    if (b) { choose(Number(b.dataset.i)); $('.editor').classList.add('editing'); }
  };
  showRow();
}

function drawRow(i) {
  const b = $(`.row[data-i="${i}"]`);
  if (!b) return;
  b.innerHTML = rowSVG(book, i);
  b.setAttribute('aria-label', rowLabel(i));
  b.setAttribute('aria-current', i === sel);
}

function showRow() { $(`.row[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }

function choose(i) {
  const old = sel;
  sel = i;
  picked = null;
  tool = 'move';
  $(`.row[data-i="${old}"]`)?.setAttribute('aria-current', false);
  $(`.row[data-i="${i}"]`)?.setAttribute('aria-current', true);
  showRow();
  drawPanel();
}

function insert(at) {
  before();
  const prev = book.items[at - 1];
  book.items.splice(at, 0, blank(!prev || prev.reset ? 0 : prev.total));
  sel = at;
  picked = null;
  tool = 'move';
  drawRoll();
  drawPanel();
  $('.editor').classList.add('editing');
  $('#total').focus();
  $('#total').select();
  changed();
}

function remove() {
  before();
  book.items.splice(sel, 1);
  if (!book.items.length) book.items.push(blank(0, 'start'));
  sel = Math.min(sel, book.items.length - 1);
  picked = null;
  drawRoll();
  drawPanel();
  changed();
  toast('Instruction deleted.', 'Undo', () => step(undo, redo));
}

const thumb = art => `<svg viewBox="0 0 1000 1000" aria-hidden="true">${artSVG(art, 0, 0, 1000)}</svg>`;

function readPanel() {
  const it = cur(), row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
  $('.panel').innerHTML = `<div class="panelhead"><button class="back">Show the roll</button><h2>Instruction ${sel + 1} of ${book.items.length}</h2></div>
    <div class="cols"><svg class="draw" viewBox="0 0 1000 1000" role="img" aria-label="Tulip">${artSVG(it.art, 0, 0, 1000)}</svg>
    <dl class="facts">${row('Total', shown(it.total, book.decimals) + ' ' + book.unit)}${row('Since last', shown(it.total - base(book.items, sel), book.decimals) + ' ' + book.unit)}
      ${row('Odometer', it.reset && 'Reset to 0 here')}${row('Note', esc(it.note))}${row('Danger', '!'.repeat(it.danger))}${row('Heading (CAP)', it.cap ?? '')}
      ${row('Speed limit', it.speed && it.speed + (it.speedEnd ? ' ends here' : ''))}${row('Kind of place', POINTS[it.point]?.name)}</dl></div>`;
  $('.back').onclick = () => { $('.editor').classList.remove('editing'); showRow(); };
}

function drawPanel() {
  if (fixed) return readPanel();
  const it = cur(), n = sel + 1;
  $('.panel').innerHTML = `<div class="panelhead"><button class="back">Show the roll</button><h2>Instruction ${n} of ${book.items.length}</h2>
      <button id="del" class="danger">Delete</button><button id="add" class="main" title="Ctrl and Enter">Add instruction below</button></div>
    <div class="cols"><div class="tulip"><div class="board">
      <svg class="draw" viewBox="0 0 1000 1000" tabindex="0" role="application" aria-label="Tulip drawing. Choose a line or symbol, then use the arrow keys to move it and Delete to remove it."></svg>
      <div class="tools" role="toolbar" aria-label="Drawing tools"><button data-tool="move">Move</button><button data-tool="road">Draw road</button><button data-tool="track">Draw track</button>
        <button id="rm">Remove</button><button id="flip">Mirror</button></div></div>
      <p class="hint" id="toolhint"></p><p class="warn" id="full" role="alert"></p>
      <h3>Junctions</h3><div class="thumbs" id="presets">${PRESETS.map((p, i) => `<button data-i="${i}" title="${p.name}" aria-label="${p.name}">${thumb(compile(p.make()))}</button>`).join('')}</div>
      <h3>Symbols</h3><div class="thumbs" id="symbols">${Object.entries(SYMBOLS).map(([k, s]) => `<button data-s="${k}" title="${s.name}" aria-label="${s.name}"><svg viewBox="320 320 360 360" aria-hidden="true">${artSVG(compile([{ t: 'sym', s: k, x: 500, y: 500 }]), 0, 0, 1000)}</svg></button>`).join('')}</div>
    </div>
    <div class="fields">
      <div class="pair"><label>Total (${book.unit})<input id="total" inputmode="decimal" autocomplete="off"></label>
        <label>Since last (${book.unit})<input id="part" inputmode="decimal" autocomplete="off"></label></div>
      <p class="hint">Changing the total moves only this instruction. Changing the distance since the last one moves everything after it too.</p>
      <label class="tick"><input type="checkbox" id="reset">Reset the odometer to 0 here</label>
      <label>Note<textarea id="note" maxlength="200"></textarea></label>
      <div id="problems" role="status"></div>
      <fieldset class="seg"><legend>Danger</legend>${['None', '!', '!!', '!!!'].map((t, i) => `<label><input type="radio" name="danger" value="${i}"><span>${t}</span></label>`).join('')}</fieldset>
      <div class="pair"><label>Heading (CAP)<input id="cap" inputmode="numeric" placeholder="0 to 360" autocomplete="off"></label>
        <label>Speed limit<input id="speed" inputmode="numeric" autocomplete="off"></label></div>
      <label class="tick"><input type="checkbox" id="speedEnd">The speed limit ends here</label>
      <label>Kind of place<select id="point"><option value="">Nothing special</option>${Object.entries(POINTS).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join('')}</select></label>
    </div></div>`;
  $('#note').value = it.note;
  $('#cap').value = it.cap ?? '';
  $('#speed').value = it.speed ?? '';
  $('#speedEnd').checked = it.speedEnd;
  $('#reset').checked = it.reset;
  $('#point').value = it.point;
  $(`[name=danger][value="${it.danger}"]`).checked = true;
  fillDistances();
  wireFields();
  wireTulip();
  drawTulip();
  drawProblems();
}

function fillDistances(except) {
  const it = cur();
  if (except !== 'total') $('#total').value = shown(it.total, 2);
  if (except !== 'part') $('#part').value = shown(it.total - base(book.items, sel), 2);
}

function drawProblems() { $('#problems').innerHTML = problems(book, sel).map(p => `<p class="warn">${p}</p>`).join(''); }

function after(all) {
  if (all) for (let i = sel; i < book.items.length; i++) drawRow(i);
  else { drawRow(sel); drawRow(sel + 1); }
  drawProblems();
  changed();
}

// adds d to every total from i on, up to the next odometer reset
function moveFrom(i, d) {
  for (let j = i; j < book.items.length; j++) {
    book.items[j].total = Math.max(0, book.items[j].total + d);
    if (book.items[j].reset) break;
  }
}

function wireFields() {
  const mark = (el, bad) => { el.setAttribute('aria-invalid', bad); el.style.borderColor = bad ? 'var(--stop)' : ''; };
  const number = (id, lo, hi, key) => {
    $(id).oninput = e => {
      const s = e.target.value.trim(), v = s === '' ? null : /^\d+$/.test(s) ? Number(s) : NaN;
      const bad = v !== null && !(v >= lo && v <= hi);
      mark(e.target, bad);
      if (bad) return;
      before(key + sel);
      cur()[key] = v;
      after();
    };
  };
  $('#total').oninput = e => {
    const v = distance(e.target.value);
    mark(e.target, v === null);
    if (v === null) return;
    before('total' + sel);
    cur().total = v;
    fillDistances('total');
    after();
  };
  $('#part').oninput = e => {
    const v = distance(e.target.value);
    mark(e.target, v === null);
    if (v === null) return;
    before('part' + sel);
    moveFrom(sel, base(book.items, sel) + v - cur().total);
    fillDistances('part');
    after(true);
  };
  for (const id of ['#total', '#part']) $(id).onchange = e => { if (distance(e.target.value) !== null) fillDistances(); };
  $('#reset').onchange = e => {
    before();
    const it = cur();
    if (e.target.checked) { it.reset = true; moveFrom(sel + 1, -it.total); } else { it.reset = false; moveFrom(sel + 1, it.total); }
    after(true);
  };
  $('#note').oninput = e => { before('note' + sel); cur().note = e.target.value; after(); };
  number('#cap', 0, 360, 'cap');
  number('#speed', 1, 999, 'speed');
  $('#speedEnd').onchange = e => { before(); cur().speedEnd = e.target.checked; after(); };
  $('#point').onchange = e => { before(); cur().point = e.target.value; cur().mark = POINTS[e.target.value]?.art || ''; after(); };
  $$('[name=danger]').forEach(r => { r.onchange = () => { before(); cur().danger = Number(r.value); after(); }; });
  $('#add').onclick = () => insert(sel + 1);
  $('#del').onclick = remove;
  $('.back').onclick = () => { $('.editor').classList.remove('editing'); showRow(); };
}

// ---------------------------------------------------------------- drawing a tulip

const HINTS = {
  move: 'Drag a white handle to bend or stretch the chosen line. Drag a blue dot to add a bend.',
  road: 'Drag across the drawing to add a road you do not take.',
  track: 'Drag across the drawing to add a track, shown dashed.',
};

function setTulip(items, tag) {
  const art = compile(items);
  if (steps(art) > MAX_STEPS) { $('#full').textContent = 'That is more than the reader can draw in one tulip. Remove a line or symbol first.'; return false; }
  $('#full').textContent = '';
  before(tag);
  cur().tulip = items;
  cur().art = art;
  drawTulip();
  after();
  return true;
}

function drawTulip(ghost) {
  const it = cur(), t = it.tulip, p = picked === null ? null : t[picked];
  let o = '', under = '';
  if (p && p.p) {
    under = `<polyline class="line" points="${p.p.join(' ')}"/>`;
    for (let i = 0; i + 3 < p.p.length; i += 2) o += `<circle class="mid" cx="${(p.p[i] + p.p[i + 2]) / 2}" cy="${(p.p[i + 1] + p.p[i + 3]) / 2}" r="15"/>`;
    for (let i = p.t === 'route' ? 2 : 0; i < p.p.length; i += 2) o += `<circle class="grip" cx="${p.p[i]}" cy="${p.p[i + 1]}" r="26"/>`;
  } else if (p) under = `<circle cx="${p.x}" cy="${p.y}" r="165" fill="var(--marker)" opacity=".75"/>`;
  if (ghost) o += `<line x1="${ghost[0]}" y1="${ghost[1]}" x2="${ghost[2]}" y2="${ghost[3]}" stroke="#0b57c2" stroke-width="24"${tool === 'track' ? ' stroke-dasharray="75 50"' : ''}/>`;
  $('.draw').innerHTML = under + artSVG(it.art, 0, 0, 1000) + o;
  $$('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
  $('#toolhint').textContent = HINTS[tool];
  $('#rm').disabled = picked === null || p?.t === 'route';
}

const near = (x, y, a, b) => Math.hypot(x - a, y - b);
function toLine(x, y, p) {
  let best = 1e9;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], d = dx * dx + dy * dy;
    const k = d ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / d)) : 0;
    best = Math.min(best, near(x, y, p[i] + dx * k, p[i + 1] + dy * k));
  }
  return best;
}

function wireTulip() {
  const el = $('.draw');
  const at = e => {
    const r = el.getBoundingClientRect(), f = v => Math.max(0, Math.min(1000, Math.round(v * 100) * 10));
    return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)];
  };
  // ends jump to the corners of other lines, so junctions meet exactly
  const snapTo = (x, y, skip) => {
    let best = 40, out = [x, y];
    cur().tulip.forEach((it, k) => {
      if (!it.p || k === skip) return;
      for (let i = 0; i < it.p.length; i += 2) { const d = near(x, y, it.p[i], it.p[i + 1]); if (d < best) { best = d; out = [it.p[i], it.p[i + 1]]; } }
    });
    return out;
  };
  let drag = null;
  el.onpointerdown = e => {
    if (e.button) return;
    const [x, y] = at(e), t = cur().tulip;
    el.setPointerCapture(e.pointerId);
    if (tool !== 'move') { drag = { kind: 'new', from: snapTo(x, y) }; return; }
    const p = picked === null ? null : t[picked];
    if (p?.p) {
      for (let i = p.t === 'route' ? 2 : 0; i < p.p.length; i += 2) if (near(x, y, p.p[i], p.p[i + 1]) < 50) { drag = { kind: 'point', i }; return; }
      for (let i = 0; i + 3 < p.p.length; i += 2) {
        if (p.p.length < 40 && near(x, y, (p.p[i] + p.p[i + 2]) / 2, (p.p[i + 1] + p.p[i + 3]) / 2) < 40) { drag = { kind: 'bend', i: i + 2 }; return; }
      }
    }
    let best = 60, hit = null;
    t.forEach((it, k) => { const d = it.p ? toLine(x, y, it.p) : Math.max(0, near(x, y, it.x, it.y) - 90); if (d < best) { best = d; hit = k; } });
    picked = hit;
    if (hit !== null && t[hit].t === 'sym') drag = { kind: 'sym', dx: t[hit].x - x, dy: t[hit].y - y };
    drawTulip();
  };
  el.onpointermove = e => {
    if (!drag) return;
    const [x, y] = at(e);
    if (drag.kind === 'new') { drag.to = snapTo(x, y); drawTulip([...drag.from, ...drag.to]); return; }
    const items = structuredClone(cur().tulip), p = items[picked];
    drag.tag ||= 'drag' + uid();
    if (drag.kind === 'sym') { p.x = Math.max(0, Math.min(1000, x + drag.dx)); p.y = Math.max(0, Math.min(1000, y + drag.dy)); }
    else {
      if (drag.kind === 'bend') { p.p.splice(drag.i, 0, x, y); drag = { kind: 'point', i: drag.i, tag: drag.tag }; }
      const [sx, sy] = snapTo(x, y, picked);
      p.p[drag.i] = sx; p.p[drag.i + 1] = sy;
    }
    lastAt = Date.now();
    setTulip(items, drag.tag);
  };
  el.onpointerup = el.onpointercancel = () => {
    const d = drag;
    drag = null;
    if (d?.kind === 'new') {
      if (d.to && near(...d.from, ...d.to) > 80) {
        const items = [...cur().tulip, { t: tool, p: [...d.from, ...d.to] }];
        if (setTulip(items)) picked = items.length - 1;
      }
      drawTulip();
    }
  };
  el.onkeydown = e => {
    const mv = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); $('#rm').click(); }
    if (!mv || picked === null || cur().tulip[picked].t === 'route') return;
    e.preventDefault();
    const items = structuredClone(cur().tulip), p = items[picked], lim = v => Math.max(0, Math.min(1000, v));
    if (p.p) p.p = p.p.map((v, i) => lim(v + mv[i % 2])); else { p.x = lim(p.x + mv[0]); p.y = lim(p.y + mv[1]); }
    setTulip(items, 'keys' + picked);
  };
  $$('[data-tool]').forEach(b => { b.onclick = () => { tool = b.dataset.tool; if (tool !== 'move') picked = null; drawTulip(); }; });
  $('#rm').onclick = () => {
    if (picked === null || cur().tulip[picked].t === 'route') return;
    const items = cur().tulip.filter((_, k) => k !== picked);
    picked = null;
    setTulip(items);
  };
  $('#flip').onclick = () => setTulip(mirror(cur().tulip));
  $('#presets').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const items = [...PRESETS[b.dataset.i].make(), ...cur().tulip.filter(x => x.t === 'sym')];
    picked = null; tool = 'move';
    setTulip(items);
  };
  $('#symbols').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    // the first corner that is still free
    const spots = [[790, 790], [210, 790], [790, 230], [210, 230]], t = cur().tulip;
    const [x, y] = spots.find(([a, c]) => t.every(q => q.p ? toLine(a, c, q.p) > 150 : near(a, c, q.x, q.y) > 150)) || spots[0];
    const items = [...t, { t: 'sym', s: b.dataset.s, x, y }];
    tool = 'move';
    if (setTulip(items)) picked = items.length - 1;
    drawTulip();
  };
}

async function usbFile() {
  await store();
  if (dirty) return;
  const a = document.createElement('a');
  a.href = 'api/books/' + book.id + '/file';
  a.download = '';
  a.click();
}

function settingsBox() {
  ask.innerHTML = `<form method="dialog"><h2>Book settings</h2>
    <label>Distances in<select name="unit"><option value="mi">Miles</option><option value="km">Kilometres</option></select></label>
    <p class="hint">This changes the label only. Distances already entered are not converted.</p>
    <label>Show distances to<select name="decimals"><option value="2">Hundredths (12.34)</option><option value="1">Tenths (12.3)</option></select></label>
    <label class="tick"><input type="checkbox" name="reader">Offer this roll book to the reader</label>
    <div><button type="button" id="usb">Save file for USB</button>
      <p class="hint">Without Wi-Fi, copy that file to AppFiles/rollbook on the reader.</p></div>
    <div class="end"><button class="main">Done</button></div></form>`;
  const f = ask.querySelector('form');
  f.unit.value = book.unit; f.decimals.value = book.decimals; f.reader.checked = book.reader;
  f.onchange = () => {
    book.unit = f.unit.value; book.decimals = Number(f.decimals.value); book.reader = f.reader.checked;
    drawRoll(); drawPanel(); changed();
  };
  ask.querySelector('#usb').onclick = usbFile;
  ask.onclose = null;
  ask.showModal();
}

document.addEventListener('keydown', e => {
  if (!book || fixed || !$('.editor') || ask.open || !(e.ctrlKey || e.metaKey)) return;
  if (e.key === 'Enter') { e.preventDefault(); insert(sel + 1); }
  const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox' && e.target.type !== 'radio';
  if (typing) return;
  if (e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); }
  if (e.key.toLowerCase() === 'y') { e.preventDefault(); step(redo, undo); }
});

// ---------------------------------------------------------------- which page

function fail(err) {
  if (err.status === 401) return signIn(route);
  if (err.status === 404) { toast(err.message); location.hash = '#/'; return; }
  if (!app.innerHTML) app.innerHTML = `<div class="page"><h1>${NAME}</h1><p>${esc(err.message)}</p><p><button>Try again</button></p></div>`, $('button').onclick = () => location.reload();
  else toast(err.message);
}

async function route() {
  if (book && dirty && !blocked) await store();
  book = null;
  const [, page, id] = location.hash.split('/');
  try {
    if (page === 'book' && id) await editorPage(id);
    else await booksPage();
  } catch (err) { fail(err); }
}
window.addEventListener('hashchange', route);
// coming back to the page: show what others changed meanwhile, unless something here is still unsaved
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !book || dirty || saving || ask.open || book.role === 'own' && !book.people) return;
  const b = book;
  try { const now = await api('GET', 'books/' + b.id); if (book === b && !dirty && !saving && (now.rev !== b.rev || now.role !== b.role)) { await editorPage(b.id, sel); toast('Updated: someone changed this roll book.'); } }
  catch (err) { if (book === b) fail(err); }
});
route();
