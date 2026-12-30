-- eReader Roll Book: rally roll books on the Xteink X4 Pro. Books come from the website (website/) as
-- plain text files (FORMAT.md) and are kept in AppFiles/rollbook, so the roll itself never
-- needs the network. Tulips arrive as ready-made strokes; this app only paints them.
--
-- The reader has a 12-character code, made by the website when it is first asked for. It is the login:
-- the app sends it with every request, and its owner types it on the website to sign in.
--
-- Screens: books (what is on the reader), roll (the chart), get (the website's list), settings,
-- code (the sign-in code) and share (the two codes that share one roll book).

local W, H = 480, 800                    -- the screen now, 800 x 480 in landscape: see sync()
local land = false
local HEAD, BAR = 48, 56                 -- above the roll: title and menu (landscape: none); below it: play and speed
local AWAKE_MS = 14400000                -- four hours, the most the reader allows; asked again on every turn
local DRAW_LIMIT = 900                   -- the reader leaves out everything past about 1000 steps a screen
-- rows on screen -> row height, distance column, tulip size; then the odometer reading: digit width and
-- height, bar thickness, distance from the top, room for "Reset to 0" below; last the height of the small digits
local TALL = { min = 4, max = 6, [4] = { 174, 152, 156, 24, 46, 6, 12, 8, 24 }, [5] = { 139, 152, 126, 24, 46, 6, 12, 8, 24 },
  [6] = { 116, 146, 106, 24, 36, 6, 12, 1, 24 } }
local BROAD = { min = 2, max = 4, [2] = { 212, 270, 200, 40, 84, 10, 14, 10, 40 }, [3] = { 141, 226, 134, 32, 54, 8, 12, 1, 30 },
  [4] = { 106, 190, 100, 24, 34, 6, 7, 1, 24 } }

-- the website this app starts out with, such as 'https://example.com'. Empty: the app asks for it.
local HOME = ''
local S = { screen = 'books', rows = 5, wide = 3, turn = 'portrait', address = HOME, key = '', open = '', books = {}, page = 1, pos = {}, mph = 30, kmh = 50 }
local book, cur = nil, 1                 -- the open roll book and the instruction being ridden to
local get = nil                          -- the website's list: { state, msg, list, job }
local ERR, notes_cache = nil, {}

------------------------------------------------------------------ portrait and landscape

-- The reader turns the screen after the callback that asks for it, and gives touches in the turned
-- screen's own coordinates. So the size is read again at the start of every draw and every input.
local function sync()
  local ok, w, h = pcall(function() return ctx.screen.width, ctx.screen.height end)
  w, h = ok and tonumber(w) or 480, ok and tonumber(h) or 800
  if w == W and h == H then return end
  W, H, land, notes_cache = w, h, w > h, {}
  HEAD = land and 0 or 48
  kit.W, kit.H = W, H
end
local function turn_to(o)                -- false when this reader cannot
  local ok, done = pcall(function() return ctx.screen:set_orientation(o) end)
  if ok and done then S.turn = o return true end
  return false
end
local function next_turn()               -- portrait, landscape, and where the firmware has it, inverted landscape
  if S.turn == 'portrait' then turn_to('landscape')
  elseif S.turn ~= 'landscape' or not turn_to('landscape_inverted') then turn_to('portrait') end
end

local function lay()                     -- how the rows are laid out, and how many there are
  local set, n = land and BROAD or TALL, land and S.wide or S.rows
  return set[n], n, set
end

------------------------------------------------------------------ redraws

-- A redraw asked for while the e-ink panel is busy can get lost, and here that would leave an old
-- instruction on screen. So each request is repeated until a frame was drawn, and once more after.
local asked, drawn = 0, 0
local function invalidate() pcall(function() ctx:invalidate() end) end
-- the timer, or nil when the reader refuses one: it keeps 32 waiting at most
local function later(ms, fn)
  local ok, timer = pcall(function()
    return ctx:after(ms, function()
      local ok, e = pcall(fn)
      if not ok then ERR = tostring(e); invalidate() end
    end)
  end)
  return ok and timer or nil
end
local function drop(timer) if timer then pcall(function() timer:cancel() end) end end
local redraw = nil                       -- the one timer behind refresh()
local function refresh()
  asked = asked + 1
  local n, tries = asked, 0
  invalidate()
  local function again()
    if n ~= asked then return end
    tries = tries + 1
    if drawn < n and tries < 12 then invalidate(); redraw = later(80, again)
    elseif tries < 100 then tries = 100; redraw = later(700, again)
    else invalidate() end
  end
  drop(redraw)
  redraw = later(60, again)
end

------------------------------------------------------------------ kept settings

local function save()
  local t = { 'rows=' .. S.rows, 'wide=' .. S.wide, 'turn=' .. S.turn, 'address=' .. S.address, 'key=' .. S.key, 'open=' .. S.open, 'mph=' .. S.mph, 'kmh=' .. S.kmh }
  for id, n in pairs(S.pos) do t[#t + 1] = 'pos_' .. id .. '=' .. n end
  kit.write('state.txt', table.concat(t, '\n') .. '\n')
end
local save_asked = false
local function save_soon()               -- writing takes about 70 ms: not while a turn is being drawn
  if save_asked then return end
  save_asked = true
  if not later(900, function() save_asked = false; save() end) then save_asked = false; save() end
end

local function clean_address(s)
  s = (s or ''):gsub('%s+', ''):gsub('/+$', '')
  if s == '' or s:match('^%a+:/*$') then return HOME end
  if not s:lower():match('^https?://') then       -- plain http only for a server at home
    local home = s:match('^10%.') or s:match('^192%.168%.') or s:match('^172%.[123]%d%.') or s:match('^127%.') or s:match('^[^/]+%.local') or s:match('^[^/]+:%d')
    s = (home and 'http://' or 'https://') .. s
  end
  return s
end
local function clean_key(s) return ((s or ''):upper():gsub('[^A-Z0-9]', '')) end
local function key_shown(k) return k == '' and 'Not set' or (k:gsub('(....)', '%1-'):gsub('-$', '')) end

local function load_state()
  local t = kit.kv(kit.read('state.txt') or '')
  local r = tonumber(t.rows)
  if r and TALL[r] then S.rows = r end
  r = tonumber(t.wide)
  if r and BROAD[r] then S.wide = r end
  if t.turn == 'landscape' or t.turn == 'landscape_inverted' then S.turn = t.turn end
  for _, k in ipairs({ 'mph', 'kmh' }) do
    local v = tonumber(t[k])
    if v and v >= 5 and v <= 160 then S[k] = v // 1 end
  end
  S.address, S.key, S.open = t.address ~= '' and t.address or HOME, t.key or '', t.open or ''
  for k, v in pairs(t) do
    local id = k:match('^pos_(%w+)$')
    if id then S.pos[id] = tonumber(v) end
  end
end

local function dist(v, decimals)
  local sign = v < 0 and '-' or ''
  if v < 0 then v = -v end
  if decimals == 1 then
    v = (v + 5) // 10
    return sign .. (v // 10) .. '.' .. (v % 10)
  end
  return sign .. string.format('%d.%02d', v // 100, v % 100)
end

------------------------------------------------------------------ roll books on the reader

local function fields(line)
  local t = {}
  for f in (line .. '\t'):gmatch('([^\t]*)\t') do t[#t + 1] = f end
  return t
end

local CHUNK = 65536
local function read_file(name)
  local parts, off = {}, 0
  while true do
    if ctx.budget then ctx.budget:extend() end
    local s = ctx.files:read(name, off, CHUNK)
    if type(s) ~= 'string' or s == '' then break end
    parts[#parts + 1] = s
    off = off + #s
    if #s ~= CHUNK then break end
  end
  return table.concat(parts)
end

local function head_of(line)
  local f = fields(line)
  if f[1] ~= 'RB1' or not f[8] then return nil end
  return { id = f[2], rev = tonumber(f[3]) or 0, unit = f[4], decimals = tonumber(f[5]) or 2,
    count = tonumber(f[6]) or 0, length = tonumber(f[7]) or 0, title = f[8] }
end

local function list_books()
  S.books = {}
  local by = {}
  for _, f in ipairs(ctx.files:list() or {}) do
    if f.name:match('%.rbk$') then
      local s = ctx.files:read(f.name, 0, 1024)
      local b = type(s) == 'string' and head_of(s:match('^([^\r\n]*)') or '')
      if b then
        b.file = f.name
        local old = by[b.id]
        if not old then S.books[#S.books + 1] = b; by[b.id] = b
        elseif b.rev > old.rev then for k, v in pairs(b) do old[k] = v end end
      end
    end
  end
  table.sort(S.books, function(a, b) return a.title:lower() < b.title:lower() end)
end

local function find_book(id)
  for _, b in ipairs(S.books) do if b.id == id then return b end end
end

local function remove_files(id, keep)
  for _, f in ipairs(ctx.files:list() or {}) do
    if f.name:match('%.rbk$') and f.name ~= keep then
      local s = ctx.files:read(f.name, 0, 1024)
      local b = type(s) == 'string' and head_of(s:match('^([^\r\n]*)') or '')
      if b and b.id == id then ctx.files:remove(f.name) end
    end
  end
end

local function parse_book(text)
  local b, whole
  for raw in text:gmatch('[^\n]+') do
    local line = raw:gsub('\r$', '')
    if not b then
      b = head_of(line)
      if not b then return nil end
      b.items = {}
    elseif line:sub(1, 2) == 'I\t' then
      local f = fields(line)
      b.items[#b.items + 1] = { total = tonumber(f[2]) or 0, part = tonumber(f[3]) or 0, reset = f[4] == '1',
        cap = tonumber(f[5]), danger = tonumber(f[6]) or 0, speed = (f[7] or ''):match('^%d+'),
        speed_end = (f[7] or ''):sub(-1) == 'x', note = ((f[8] or ''):gsub('|', '\n')), mark = f[9] or '', art = f[10] or '' }
    elseif line:sub(1, 2) == 'E\t' then whole = tonumber(line:sub(3)) == #b.items end
  end
  return whole and #b.items > 0 and b or nil
end

local function awake(ms) pcall(function() if ctx.device and ctx.device.keep_awake then ctx.device:keep_awake(ms) end end) end

local auto = nil                         -- set while the roll plays by itself, see "playing"

local function open_book(id)
  local meta = find_book(id)
  local b = meta and parse_book(read_file(meta.file))
  if not b then
    S.open = ''
    if meta then kit.show({ title = 'This roll book is damaged', lines = { 'Get it from the website again.' }, rows = { { { 'OK', kit.close } } }, cancel = kit.close }) end
    return false
  end
  book, notes_cache, auto = b, {}, nil
  cur = math.max(1, math.min(#b.items, S.pos[id] or 1))
  S.open, S.screen = id, 'roll'
  awake(AWAKE_MS)
  save_soon()
  return true
end

local function close_book()
  auto = nil
  book, notes_cache = nil, {}
  S.open, S.screen = '', 'books'
  awake(0)
  list_books()
  save_soon()
end

local function go(n)
  n = math.max(1, math.min(#book.items, n))
  awake(AWAKE_MS)
  if n == cur then return false end
  cur = n
  S.pos[book.id] = n
  save_soon()
  return true
end

-- the next instruction at or after an odometer reading, looking ahead first, then from the start
local function find_distance(d)
  local function look(from, to)
    for i = from, to do
      local it = book.items[i]
      if it.total >= d and it.total - it.part <= d then return i end
    end
  end
  return look(cur, #book.items) or look(1, cur - 1)
end

------------------------------------------------------------------ playing

-- Play moves the roll on by itself at a set riding speed: an instruction comes up when the distance to
-- it would have been ridden. It is a guess, since the reader cannot measure distance, so rolling by hand
-- while it plays means "I am here now" and the count starts again from there. The roll moves a whole
-- instruction at a time: e-ink is too slow to scroll smoothly.

local SHORTEST = 3000                    -- ms an instruction stays up, however close the next one is

local function speed_name() return book.unit == 'km' and 'kmh' or 'mph' end
local function covered(ms) return ms * S[speed_name()] / 36000 end        -- hundredths of a mile or km

local function count_from_here(carry)
  auto.left, auto.at = math.max(book.items[cur].part + (carry or 0), covered(SHORTEST)), ctx.clock:millis()
end

local function settle()                  -- take off what was ridden since the last look
  local t = ctx.clock:millis()
  auto.left, auto.at = auto.left - covered(t - auto.at), t
end

-- How long until the roll moves, for the button: without it a playing roll looks stopped for minutes.
-- Every new figure redraws the screen, so it goes in steps: 10 seconds in the last minute, 30 below ten
-- minutes, then whole minutes. The second result is the time until the figure changes.
local function time_left(ms)
  local step = ms <= 60000 and 10000 or ms <= 600000 and 30000 or 60000
  local n = math.max(1, math.ceil(ms / step))
  local s = n * step // 1000
  local shown = s < 600 and string.format('%d:%02d', s // 60, s % 60) or s < 3600 and s // 60 .. ' min' or string.format('%d h %02d', s // 3600, s // 60 % 60)
  return shown, ms - (n - 1) * step
end

local play_on
local wait_timer, ticking = nil, false
local function tick(ms) pcall(function() ctx:set_tick(ms) end); ticking = ms > 0 end
local function wait_on()                 -- one timer at a time; if the reader has none to give, its tick does the job
  local mine = {}
  auto.wait = mine
  local ms = math.max(0, auto.left * 36000 / S[speed_name()])
  local change
  auto.shown, change = time_left(ms)
  drop(wait_timer)
  wait_timer = later(math.max(1, math.min(5000, math.floor(math.min(ms, change)) + 1)), function() if auto and auto.wait == mine then play_on() end end)
  if (wait_timer == nil) ~= ticking then tick(wait_timer and 0 or 1000) end
end

function on_tick()
  local ok, e = pcall(function() if auto then play_on() elseif ticking then tick(0) end end)
  if not ok then ERR = tostring(e); invalidate() end
end

play_on = function()
  if S.screen ~= 'roll' or not book or kit.modal() then auto = nil return end
  settle()
  local moved, before = false, auto.shown
  while auto and auto.left <= 0 do
    moved = true
    if cur >= #book.items then auto = nil break end
    local late = auto.left
    go(cur + 1)
    -- a little late: show it anyway. Long asleep: skip what has been passed meanwhile
    if late > -2 * covered(SHORTEST) or book.items[cur].part + late > 0 then count_from_here(late)
    else auto.left = book.items[cur].part + late end
  end
  if auto then wait_on() end
  if moved then refresh() elseif auto and auto.shown ~= before then invalidate() end
end

local function play()
  if cur >= #book.items then go(1) end
  auto = {}
  if book.items[cur].part <= 0 then go(cur + 1) end      -- standing at the start: ride to the next one
  count_from_here()
  wait_on()
end

local function change_speed(d)
  local k = speed_name()
  local v = math.max(5, math.min(k == 'kmh' and 160 or 100, S[k] + d))
  if v == S[k] then return false end
  if auto then settle() end
  S[k] = v
  if auto then wait_on() end
  save_soon()
  return true
end

local function roll_by(d)                -- by hand
  if not go(cur + d) then return false end
  if auto then count_from_here(); wait_on() end
  return true
end

------------------------------------------------------------------ painting

local used = 0                           -- drawing steps in this frame
local function box(gg, x, y, w, h) used = used + 1; gg:rect(x, y, w, h, { fill = true }) end
local function frame(gg, x, y, w, h, lw) used = used + 1; gg:rect(x, y, w, h, { line_width = lw or 1 }) end
local function line(gg, x1, y1, x2, y2, lw) used = used + 1; gg:line(x1, y1, x2, y2, { line_width = lw or 1 }) end
local function text(gg, x, y, s, f) used = used + 1; gg:text(x, y, s, { font = kit.font(f) }) end
local function width(s, f) return kit.width(kit.font(f), s) end

-- block digits: a few filled bars each, far larger than the reader's biggest font
-- letters: t top, m middle, b bottom, L R full height, u l left upper/lower, r s right upper/lower
local BARS = { ['0'] = 'tbLR', ['2'] = 'tmbrl', ['3'] = 'tmbR', ['4'] = 'umR', ['5'] = 'tmbus', ['6'] = 'tmbLs',
  ['7'] = 'tR', ['8'] = 'tmbLR', ['9'] = 'tmbuR', ['-'] = 'm' }
local function cell(c, w, t) return c == '.' and t + 1 or c == '1' and t + 5 or w end
local function digits_width(s, w, t, gap)
  local x = -gap
  for c in s:gmatch('.') do x = x + cell(c, w, t) + gap end
  return x
end
local function fit(s, w, t, gap, room)
  while w > 8 and digits_width(s, w, t, gap) > room do w = w - 1 end
  return w
end
local function digits(gg, s, x, y, w, h, t, gap)
  local m = (h - t) // 2
  for c in s:gmatch('.') do
    if c == '.' then box(gg, x, y + h - t - 1, t + 1, t + 1)
    elseif c == '1' then box(gg, x, y, 5, t); box(gg, x + 5, y, t, h)
    else
      for k in (BARS[c] or ''):gmatch('.') do
        if k == 't' then box(gg, x, y, w, t) elseif k == 'm' then box(gg, x, y + m, w, t) elseif k == 'b' then box(gg, x, y + h - t, w, t)
        elseif k == 'L' then box(gg, x, y, t, h) elseif k == 'R' then box(gg, x + w - t, y, t, h)
        elseif k == 'u' then box(gg, x, y, t, m + t) elseif k == 'l' then box(gg, x, y + m, t, h - m)
        elseif k == 'r' then box(gg, x + w - t, y, t, m + t) else box(gg, x + w - t, y + m, t, h - m) end
      end
    end
    x = x + cell(c, w, t) + gap
  end
end

-- "l54,500,900,500,220;f,..." -> { { 'l', 54, { 500, 900, 500, 220 } }, ... }
local function parse_art(s)
  local out = {}
  for step in s:gmatch('[^;]+') do
    local op, w, rest = step:match('^(%a)(%d*),(.*)$')
    if op then
      local n = {}
      for v in rest:gmatch('-?%d+') do n[#n + 1] = tonumber(v) end
      out[#out + 1] = { op, tonumber(w) or 0, n }
    end
  end
  return out
end

local function draw_art(gg, art, ox, oy, size)
  for _, st in ipairs(art) do
    if used > DRAW_LIMIT then return end
    local op, n = st[1], st[3]
    local function px(v) return (v * size + 500) // 1000 end
    if op == 'd' or op == 'o' then
      if n[3] then
        used = used + 1
        gg:circle(ox + px(n[1]), oy + px(n[2]), px(n[3]), op == 'd' and { fill = true } or { line_width = math.max(1, px(st[2])) })
      end
    elseif #n >= 4 then
      local p = {}
      for i, v in ipairs(n) do p[i] = (i % 2 == 1 and ox or oy) + px(v) end
      used = used + 1
      if op == 'f' then gg:polygon(p, { fill = true })
      elseif op == 'w' then gg:polygon(p, { fill = true, color = 0 })
      else
        local lw = math.max(1, px(st[2]))
        gg:polyline(p, { line_width = lw })
        if lw >= 5 then                  -- round off the corners of a thick line
          for i = 3, #p - 3, 2 do used = used + 1; gg:circle(p[i], p[i + 1], lw // 2, { fill = true }) end
        end
      end
    end
  end
end

-- a note in the biggest letters that fit; `cut` when even the smallest do not
local function lay_note(s, room, high)
  local out
  for _, name in ipairs({ 'large', 'medium', 'small' }) do
    local lh = kit.line_h(name)
    local lines = {}
    for para in (s .. '\n'):gmatch('([^\n]*)\n') do
      local l = ''
      for w in para:gmatch('[^ ]+') do
        local word = w
        local cand = l == '' and word or l .. ' ' .. word
        if width(cand, name) <= room then l = cand
        else
          if l ~= '' then lines[#lines + 1] = l end
          while width(word, name) > room and #word > 1 do
            local a = word
            while #a > 1 and width(a, name) > room do a = kit.drop_last(a) end
            if a == '' then break end
            lines[#lines + 1] = a
            word = word:sub(#a + 1)
          end
          l = word
        end
      end
      lines[#lines + 1] = l
    end
    out = { font = name, lh = lh, lines = lines, max = math.max(1, high // lh) }
    if #lines * lh <= high then return out end
  end
  out.lines[out.max] = kit.drop_last(kit.drop_last(out.lines[out.max])) .. '...'
  return out
end

local function draw_row(gg, i, y)
  local it, L = book.items[i], lay()
  local h, a, b = L[1], L[2], L[3]
  -- distances
  local total, part = dist(it.total, book.decimals), dist(it.part, book.decimals)
  local dh, dt, dy = L[5], L[6], L[7]
  digits(gg, total, 8, y + dy, fit(total, L[4], dt, dt, a - 16), dh, dt, dt)
  if it.reset then text(gg, 8, y + dy + dh + L[8], 'Reset to 0', 'small') end
  local n = tostring(i)
  local nw = width(n, 'small') + 14
  frame(gg, 8, y + h - 45, nw, 36)
  text(gg, 15, y + h - 37, n, 'small')
  local ph, pt = L[9], L[9] // 6
  local pw = fit(part, ph * 13 // 24, pt, pt, a - 16 - nw - 20)
  local pl = digits_width(part, pw, pt, pt)
  frame(gg, a - 9 - pl - 14, y + h - 21 - ph, pl + 16, ph + 12, 2)
  digits(gg, part, a - 15 - pl, y + h - 15 - ph, pw, ph, pt, pt)
  -- tulip
  if not it.parsed then it.parsed, it.marks = parse_art(it.art), parse_art(it.mark) end
  draw_art(gg, it.parsed, a + 1, y + (h - b) // 2, b)
  -- danger, kind of place, speed limit, heading: left to right, wrapping
  local x0, x1 = a + b + 10, W - 8
  local x, yy, any = x0, y + 10, false
  local function flow(w)
    if x > x0 and x + w > x1 then x = x0; yy = yy + 40 end
    local at = x
    x, any = x + w + 10, true
    return at
  end
  if it.danger > 0 then
    local at = flow(it.danger * 14 - 4)
    for k = 0, it.danger - 1 do box(gg, at + k * 14, yy, 9, 21); box(gg, at + k * 14, yy + 25, 9, 9) end
  end
  if #it.marks > 0 then draw_art(gg, it.marks, flow(34), yy, 34) end
  if it.speed then
    local at = flow(36)
    used = used + 1
    gg:circle(at + 18, yy + 17, 17, { line_width = 3 })
    text(gg, at + 18 - width(it.speed, 'small') // 2, yy + 17 - kit.line_h('small') // 2, it.speed, 'small')
    if it.speed_end then line(gg, at + 5, yy + 30, at + 31, yy + 4, 3) end
  end
  if it.cap then
    local s = string.format('%03d', it.cap)
    local lw = width('CAP', 'small') + 6
    local at = flow(lw + digits_width(s, 14, 4, 4))
    text(gg, at, yy + 9, 'CAP', 'small')
    digits(gg, s, at + lw, yy + 4, 14, 26, 4, 4)
  end
  -- note
  if it.note ~= '' then
    local ny = any and yy + 42 or y + 10
    local note = notes_cache[i]
    if not note then note = lay_note(it.note, x1 - x0, y + h - 6 - ny); notes_cache[i] = note end
    for k = 1, math.min(#note.lines, note.max) do text(gg, x0, ny + (k - 1) * note.lh, note.lines[k], note.font) end
  end
  line(gg, a, y, a, y + h)
  line(gg, a + b, y, a + b, y + h)
  line(gg, 0, y + h - 1, W, y + h - 1, 2)
end

local function battery()
  local ok, b = pcall(function() return ctx.device:battery() end)
  return ok and type(b) == 'table' and tonumber(b.percent) or nil
end

-- cut with "..." to a width
local function clip(s, f, room)
  if width(s, f) <= room then return s end
  while #s > 1 and width(s .. '...', f) > room do s = kit.drop_last(s) end
  return s .. '...'
end

-- first row on screen: the instruction just passed stays above the one being ridden to
local function top_row()
  local _, n = lay()
  return math.max(1, math.min(cur - 1, #book.items - n + 1))
end

-- the bar below the roll: left and right edges of minus, play and plus
local function bar_at()
  if land then return 236, 310, 318, 602, 610, 684 end
  return 6, 90, 98, W - 98, W - 90, W - 6
end

local function draw_roll(gg)
  local by = H - BAR + 4
  local ty = land and by or 4            -- landscape has no line above the roll: everything is in the bar
  local th = land and 48 or 40
  kit.button(gg, 6, ty, 84, th, 'Books', { font = 'small' })
  kit.button(gg, W - 90, ty, 84, th, 'Menu', { font = 'small' })
  local n, bat = cur .. ' / ' .. #book.items, battery()
  local low = bat and bat <= 20 and 'Battery ' .. bat .. '%'
  if land then
    text(gg, 102, by + (low and 2 or 14), n, 'small')
    if low then text(gg, 102, by + 25, low, 'small') end
  else
    if low then n = low .. '  ' .. n end
    local nw = width(n, 'small')
    text(gg, W - 100 - nw, 14, n, 'small')
    text(gg, 100, 14, clip(book.title, 'small', W - 100 - nw - 112), 'small')
    line(gg, 0, HEAD - 1, W, HEAD - 1, 2)
  end
  local L, rows = lay()
  local top, h = top_row(), L[1]
  for k = 0, rows - 1 do
    local i = top + k
    if not book.items[i] then break end
    local y = HEAD + k * h
    draw_row(gg, i, y)
    if i < cur then line(gg, 6, y + h - 52, L[2] - 6, y + 10, 3) end      -- done: struck through
    if i == cur then frame(gg, 0, y, W, h, 5) end
  end
  local m1, m2, p1, p2, q1, q2 = bar_at()
  kit.button(gg, m1, by, m2 - m1, 48, '-', { font = 'large' })
  kit.button(gg, q1, by, q2 - q1, 48, '+', { font = 'large' })
  frame(gg, p1, by, p2 - p1, 48, auto and 4 or 2)
  local s = S[speed_name()] .. (book.unit == 'km' and ' km/h' or ' mph')
  s = auto and s .. (cur < #book.items and ',  next ' or ',  end ') .. auto.shown or 'Play  ' .. s
  local f = width(s, 'medium') + 46 <= p2 - p1 and 'medium' or 'small'
  local x = (p1 + p2 - width(s, f) - 30) // 2
  if auto then box(gg, x, by + 14, 7, 20); box(gg, x + 12, by + 14, 7, 20)
  else used = used + 1; gg:polygon({ x, by + 13, x + 19, by + 24, x, by + 35 }, { fill = true }) end
  text(gg, x + 30, by + 24 - kit.line_h(f) // 2, s, f)
end

------------------------------------------------------------------ lists (books and get)

local ROW_H, LIST_Y = 84, 70
-- lists and settings share these cells: one column of 7, or two columns of 3 in landscape
local function cols() return land and 2 or 1 end
local function per() return land and 6 or 7 end
local function pages(n) return math.max(1, (n + per() - 1) // per()) end
local function list_cell(k)              -- x, y, width of cell k
  local w = W // cols()
  return (k - 1) % cols() * w, LIST_Y + (k - 1) // cols() * ROW_H, w
end
local function cell_at(x, y)
  if x < 0 or x >= W or y < LIST_Y or y >= LIST_Y + per() // cols() * ROW_H then return nil end
  return (y - LIST_Y) // ROW_H * cols() + x // (W // cols()) + 1
end

local function title(gg, s, right)
  text(gg, 16, 14, s, 'large')
  if right then kit.button(gg, W - 126, 8, 114, 44, right, { font = 'small' }) end
  line(gg, 0, 60, W, 60, 2)
end

local function paragraphs(gg, y, list, f)
  f = f or 'medium'
  for _, p in ipairs(list) do
    for _, l in ipairs(kit.wrap(p, f, W - 40)) do text(gg, 20, y, l, f); y = y + kit.line_h(f) + 6 end
    y = y + (f == 'small' and 8 or 14)
  end
end

local function draw_list(gg, list, second)
  S.page = math.min(S.page, pages(#list))
  for k = 1, per() do
    local b = list[(S.page - 1) * per() + k]
    if not b then break end
    local x, y, w = list_cell(k)
    text(gg, x + 20, y + 10, clip(b.title, 'large', w - 40), 'large')
    text(gg, x + 20, y + 48, clip(second(b), 'small', w - 40), 'small')
    line(gg, x + 12, y + ROW_H - 2, x + w - 12, y + ROW_H - 2)
  end
  if pages(#list) > 1 then text(gg, 20, H - 132, 'Page ' .. S.page .. ' of ' .. pages(#list) .. '. Swipe or use the side buttons.', 'small') end
end

local function row_at(list, x, y)
  local k = cell_at(x, y)
  return k and list[(S.page - 1) * per() + k]
end

local function about(b) return b.count .. ' instructions, ' .. dist(b.length, b.decimals) .. ' ' .. b.unit end

-- the buttons at the bottom: one across, or two side by side
local function WIDE() return { 20, H - 96, W - 40, 70 } end
local function LEFT() return { 20, H - 96, (W - 52) // 2, 70 } end
local function RIGHT() return { (W - 52) // 2 + 32, H - 96, (W - 52) // 2, 70 } end
local function hit(at, x, y) local r = at(); return x >= r[1] and x < r[1] + r[3] and y >= r[2] and y < r[2] + r[4] end
local function big(gg, at, label, f) local r = at(); kit.button(gg, r[1], r[2], r[3], r[4], label, { font = f or 'large' }) end

local function site() return (S.address:gsub('^%a+://', '')) end

local function draw_books(gg)
  title(gg, 'eReader Roll Book', 'Settings')
  if #S.books == 0 then
    paragraphs(gg, 90, S.address == '' and { 'No roll books on this reader yet.', 'You make them on a website. First enter its address, such as example.com.' } or { 'No roll books on this reader yet.', S.key == '' and 'You make them on the website. To sign in there you need a code, which this reader can get for you now.'
      or 'Make one at ' .. site() .. ', then get it with the button below.',
      S.key == '' and 'Already have a code from another reader? Enter it under Settings.' or 'Your sign-in code is under Settings.' })
  else
    draw_list(gg, S.books, function(b)
      local p = S.pos[b.id]
      if land and p and p > 1 then return 'At number ' .. math.min(p, b.count) .. ' of ' .. b.count .. ', ' .. dist(b.length, b.decimals) .. ' ' .. b.unit end
      return about(b) .. (p and p > 1 and ('. At number ' .. math.min(p, b.count)) or '')
    end)
  end
  big(gg, WIDE, S.address == '' and 'Enter website address' or S.key == '' and 'Get my sign-in code' or 'Get roll books')
  if #S.books > 0 then text(gg, 20, H - 22, 'Hold a roll book to share or remove it.', 'small') end
end

------------------------------------------------------------------ the website

local function keep_wifi(ms) pcall(function() ctx.net:keep_wifi(ms) end) end

local function header(res, name)
  for k, v in pairs(res.headers or {}) do if tostring(k):lower() == name then return type(v) == 'table' and v[1] or v end end
end

local WHY = { no_network = 'No Wi-Fi. Check that the reader is connected.', timeout = 'The website did not answer in time.',
  invalid_argument = 'The website address in Settings is not usable.' }

-- one request; fn(body, response) or fn(nil, message in plain words)
local function fetch(path, fn, method, tries)
  local mine, done = get, false
  local function finish(...)
    if done then return end
    done = true
    if get ~= mine then return end       -- the screen was left meanwhile
    fn(...)
    refresh()
  end
  if S.address == '' then return finish(nil, 'Enter the address of your website in Settings first.') end
  keep_wifi(60000)
  local ok, job, err = pcall(function()
    local o = { url = S.address .. path, method = method or 'GET', headers = { ['X-Reader-Key'] = S.key }, timeout_ms = 25000 }
    if method == 'POST' then o.body = '{}'; o.headers['Content-Type'] = 'application/json'; o.headers['Content-Length'] = '2' end
    return ctx.net:request(o, function(_, r)
      local okc, e = pcall(function()
        local res = type(r) == 'table' and r or {}
        local st = tonumber(res.status or res.code)
        if not st or st == 0 then return finish(nil, WHY[res.err] or ('The website could not be reached (' .. tostring(res.err or 'no answer') .. ').')) end
        if st >= 300 and st < 400 then return finish(nil, 'The website sends the reader to ' .. tostring(header(res, 'location')) .. '. Put the address it really uses in Settings.') end
        if st == 401 then return finish(nil, 'The website does not know this sign-in code. Check it in Settings.') end
        if st == 429 then return finish(nil, 'The website has had too many tries from this network. Wait an hour and try again.') end
        if st == 403 then return finish(nil, 'Only the owner of this roll book can share it.') end
        if st == 404 then return finish(nil, path:find('^/reader/books/') and 'The website no longer has this roll book in your list.' or 'There is no eReader Roll Book website at that address. Check it in Settings.') end
        if st ~= 200 or type(res.body) ~= 'string' then return finish(nil, 'The website answered with error ' .. st .. '.') end
        finish(res.body, res)
      end)
      if not okc then ERR = tostring(e); refresh() end
    end)
  end)
  if not ok then return finish(nil, 'The request failed: ' .. tostring(job)) end
  if not job then
    if err == 'busy' and (tries or 0) < 20 then done = true; return later(300, function() if get == mine then fetch(path, fn, method, (tries or 0) + 1) end end) end
    return finish(nil, WHY[err] or ('The request failed: ' .. tostring(err)))
  end
  mine.job = job
  later(32000, function() finish(nil, WHY.timeout) end)
end

local function status(b)
  if b.busy then return b.busy end
  local have = find_book(b.id)
  if not have then return 'Not on this reader' end
  return have.rev < b.rev and 'Newer on the website' or 'On this reader'
end
local function wanted(b) local have = find_book(b.id); return not have or have.rev < b.rev end

local function load_list()
  get = { state = 'wait', list = {} }
  S.page = 1
  fetch('/reader/books', function(body, res)
    if not body then get.state, get.msg = 'error', res; return end
    if body:sub(1, 3) ~= 'RL1' then get.state, get.msg = 'error', 'There is no eReader Roll Book website at that address. Check it in Settings.'; return end
    for raw in body:gmatch('[^\n]+') do
      local f = fields((raw:gsub('\r$', '')))
      if f[7] and f[1]:match('^%w+$') and #f[1] < 20 then
        get.list[#get.list + 1] = { id = f[1], rev = tonumber(f[2]) or 0, unit = f[3], decimals = tonumber(f[4]) or 2,
          count = tonumber(f[5]) or 0, length = tonumber(f[6]) or 0, title = f[7], role = f[8] }
      end
    end
    get.state = 'list'
  end)
end

-- keep a finished download; the old copy goes only after the new one is safely written
local function keep(b, data)
  local name = b.id .. '-' .. b.rev .. '.rbk'
  local at = 1
  while at <= #data do
    local piece = data:sub(at, at + 262143)
    local ok, err
    if at == 1 then ok, err = ctx.files:write(name, piece) else ok, err = ctx.files:append(name, piece) end
    if not ok then ctx.files:remove(name); return nil, err end
    at = at + #piece
  end
  if ctx.files:size(name) ~= #data then ctx.files:remove(name); return nil, 'incomplete' end
  remove_files(b.id, name)
  return true
end

local download_next
local function download(b)
  if b.busy then return end
  b.failed, b.busy = nil, 'Waiting'
  if not get.running then download_next() end
end

download_next = function()
  if not get then return end
  local b
  for _, x in ipairs(get.list) do if x.busy == 'Waiting' then b = x; break end end
  get.running = b ~= nil
  if not b then return end
  b.busy = 'Downloading'
  local parts, rev = {}, nil
  local function stop(msg)
    b.busy = nil
    if msg then kit.show({ title = b.title .. ' was not downloaded', lines = { msg }, rows = { { { 'OK', kit.close } } }, cancel = kit.close }) end
    list_books()
    later(1, download_next)
  end
  local function part(n)
    fetch('/reader/books/' .. b.id .. '?part=' .. n, function(body, res)
      if not body then return stop(res) end
      local r = tonumber(header(res, 'x-rev'))
      if rev and r ~= rev then return stop('It was changed on the website while downloading. Try again.') end
      rev = r
      parts[#parts + 1] = body
      if n < (tonumber(header(res, 'x-parts')) or 1) then return part(n + 1) end
      local data = table.concat(parts)
      local got = parse_book(data)
      if not got or got.id ~= b.id then return stop('It did not arrive complete. Try again.') end
      b.rev, b.title, b.count, b.length = got.rev, got.title, got.count, got.length
      local ok, err = keep(b, data)
      stop(not ok and ('It could not be saved on the card (' .. tostring(err) .. ').') or nil)
    end)
  end
  part(1)
end

local function draw_get(gg)
  title(gg, 'Get roll books', 'Done')
  if get.state == 'wait' then paragraphs(gg, 90, { 'Asking your website...', 'This can take about ten seconds when Wi-Fi has to start.' })
  elseif get.state == 'error' then
    paragraphs(gg, 90, { get.msg })
    big(gg, WIDE, 'Try again')
  elseif #get.list == 0 then paragraphs(gg, 90, { 'The website has no roll books for the reader. Make one there first, or tick "Offer this roll book to the reader" in its settings.' })
  else
    draw_list(gg, get.list, function(b) return status(b) .. (b.role == 'read' and ', read only' or b.role == 'write' and ', shared' or '') .. '. ' .. about(b) end)
    local n = 0
    for _, b in ipairs(get.list) do if wanted(b) and not b.busy then n = n + 1 end end
    if n > 0 then big(gg, WIDE, n == 1 and 'Get 1 new' or 'Get all ' .. n .. ' new')
    elseif not get.running then text(gg, 20, H - 76, 'Everything is on this reader.', 'medium') end
  end
end

local get_code                           -- asks the website for a code; `path` is /new or /renew

local ask_address

local function open_get()
  if S.address == '' then return ask_address() end
  if S.key == '' then return get_code('/reader/new') end
  S.screen = 'get'
  load_list()
end

local function leave_get()
  if get and get.job then pcall(function() get.job:cancel() end) end
  get = nil
  keep_wifi(1)
  S.screen, S.page = 'books', 1
  list_books()
end

------------------------------------------------------------------ codes

local function open_code() get = nil; S.screen = 'code' end

get_code = function(path)
  get = { state = 'wait', list = {} }
  S.screen = 'code'
  fetch(path, function(body, res)
    local code = body and body:match('^RC1%s+(%w+)')
    if not code or #code ~= 12 then
      get.state, get.msg, get.again = 'error', body and 'There is no eReader Roll Book website at that address. Check it in Settings.' or res, path
      return
    end
    S.key = code
    save()
    -- first use of a renewed code is what retires the old one
    if path == '/reader/renew' then fetch('/reader/books', function() get = nil; keep_wifi(1) end) else get = nil; keep_wifi(1) end
  end, 'POST')
end

local function draw_code(gg)
  title(gg, 'Your sign-in code', 'Done')
  if get and get.state == 'error' then
    paragraphs(gg, 90, { get.msg })
    big(gg, WIDE, 'Try again')
    return
  elseif get and S.key == '' then
    return paragraphs(gg, 90, { 'Getting your code...', 'This can take about ten seconds when Wi-Fi has to start.' })
  end
  if land then                            -- one line, in three groups of four
    frame(gg, 20, 78, W - 40, 80, 3)
    for i = 0, 11 do
      local c = S.key:sub(i + 1, i + 1)
      text(gg, 48 + i * 54 + i // 4 * 28 + (54 - width(c, 'large')) // 2, 103, c, 'large')
    end
  else                                    -- three rows of four, spread out so each letter stands alone
    frame(gg, 40, 100, W - 80, 230, 3)
    for i = 0, 2 do
      for k = 1, 4 do
        local c = S.key:sub(i * 4 + k, i * 4 + k)
        text(gg, 60 + (k - 1) * 90 + (90 - width(c, 'large')) // 2, 124 + i * 64, c, 'large')
      end
      if i < 2 then line(gg, 60, 172 + i * 64, W - 60, 172 + i * 64) end
    end
  end
  paragraphs(gg, land and 176 or 360, { 'Type it at ' .. site() .. ' to sign in and make roll books.', 'It is your login, so keep it to yourself. To share one roll book, hold it in the list and choose Share.' })
  big(gg, LEFT, 'Use another', 'medium')
  big(gg, RIGHT, 'Make a new one', 'medium')
end

local function open_share(b, back)
  if S.address == '' then return ask_address() end
  if S.key == '' then return kit.show({ title = 'Get a sign-in code first', lines = { 'It is under Settings.' }, rows = { { { 'OK', kit.close } } }, cancel = kit.close }) end
  get = { state = 'wait', list = {}, book = b, back = back }
  S.screen = 'share'
  fetch('/reader/books/' .. b.id .. '/share', function(body, res)
    local ro, rw, n = (body or ''):match('^RS1%s+(%d+)%s+(%d+)%s+(%d+)')
    if not ro then get.state, get.msg = 'error', body and 'The website gave an answer this app does not know.' or res
    else get.state, get.ro, get.rw, get.people = 'codes', ro, rw, tonumber(n) end
    keep_wifi(1)
  end, 'POST')
end

local function draw_share(gg)
  title(gg, 'Share', 'Done')
  text(gg, 20, 76, clip(get.book.title, 'medium', W - 40), 'medium')
  if get.state == 'wait' then return paragraphs(gg, 130, { 'Getting the codes...' }) end
  if get.state == 'error' then
    paragraphs(gg, 130, { get.msg })
    return big(gg, WIDE, 'Try again')
  end
  for i, c in ipairs({ { 'Read only', get.ro }, { 'Read and write', get.rw } }) do
    local x, y = 20, 124 + (i - 1) * 180
    if land then x, y = 20 + (i - 1) * 386, 116 end
    frame(gg, x, y, land and 374 or W - 40, 160, 2)
    text(gg, x + 16, y + 12, c[1], 'medium')
    digits(gg, c[2]:sub(1, 3), x + (land and 28 or 40), y + 58, land and 36 or 40, 78, 10, 12)
    digits(gg, c[2]:sub(4), x + (land and 214 or 246), y + 58, land and 36 or 40, 78, 10, 12)
  end
  paragraphs(gg, land and 298 or 500, { 'Someone with a code adds this roll book at ' .. site() .. '.', get.people > 0 and ('Added by ' .. get.people .. (get.people == 1 and ' person' or ' people') .. ' so far.') or 'Stop sharing or change the codes on the website.' })
end

local function leave_codes()
  local back = get and get.back
  if get and get.job then pcall(function() get.job:cancel() end) end
  get = nil
  keep_wifi(1)
  S.screen = back or 'books'
end

------------------------------------------------------------------ settings

local function ask(heading, value, max, fn)
  local ok, e = pcall(function()
    ctx.input:text({ title = heading, text = value, max_bytes = max }, function(_, s)
      if type(s) == 'string' then
        local ok2, e2 = pcall(fn, s)
        if not ok2 then ERR = tostring(e2) end
      end
      refresh()
    end)
  end)
  if not ok then ERR = tostring(e) end
end

local function next_rows()               -- portrait and landscape each keep their own number
  local _, n, set = lay()
  n = n == set.max and set.min or n + 1
  if land then S.wide = n else S.rows = n end
  notes_cache = {}
  save_soon()
end

ask_address = function()
  ask('Website address', S.address == '' and 'https://' or S.address, 200, function(s) S.address = clean_address(s); save() end)
end

-- a code from another reader, or this one's own from before a reset
local function use_code()
  ask('Sign-in code, 12 characters', '', 20, function(s)
    local k = clean_key(s)
    if #k == 12 then S.key = k; S.screen = 'code'; save()
    elseif k ~= '' then kit.show({ title = 'A sign-in code has 12 letters and numbers', rows = { { { 'OK', kit.close } } }, cancel = kit.close }) end
  end)
end

local function code_tap(x, y)
  if get and get.state == 'error' then
    if hit(WIDE, x, y) then get_code(get.again) return true end
    return false
  end
  if get then return false end
  if hit(LEFT, x, y) then use_code() return true end
  if hit(RIGHT, x, y) then
    kit.show({ title = 'Make a new code?', lines = { 'The old one stops working, and the website signs you out. Your roll books stay.' },
      rows = { { { 'Make a new code', function() kit.close(); get_code('/reader/renew') end } }, { { 'Cancel', kit.close } } }, cancel = kit.close })
    return true
  end
  return false
end

local SET = {
  { 'Sign-in code', function() return key_shown(S.key) end, function() if S.key == '' then use_code() else open_code() end end },
  { 'Website address', function() return S.address == '' and 'Not set' or S.address end, function() ask_address() end },
  { 'Instructions on screen', function()
    local _, n, set = lay()
    return n .. (n == set.min and ', larger tulips' or n == set.max and ', smaller tulips' or '')
  end, next_rows },
  { 'Screen', function() return S.turn == 'portrait' and 'Portrait' or S.turn == 'landscape' and 'Landscape' or 'Inverted Landscape' end,
    function() next_turn(); save_soon() end },
}

local function draw_settings(gg)
  title(gg, 'Settings', 'Done')
  for i, s in ipairs(SET) do
    local x, y, w = list_cell(i)
    text(gg, x + 20, y + 10, s[1], 'medium')
    text(gg, x + 20, y + 46, clip(s[2](), 'small', w - 40), 'small')
    line(gg, x + 12, y + ROW_H - 2, x + w - 12, y + ROW_H - 2)
  end
  local _, below = list_cell(#SET + cols())
  paragraphs(gg, below + 16, { 'On the roll, tap the lower half to go forward and the upper half to go back. The two side buttons do the same.',
    'Play moves the roll on by itself at your riding speed. "Next" is the time until it moves. When you pass an instruction, roll by hand to put it right.',
    'To load by USB, copy files from the website to ' .. kit.files_dir('AppFiles/rollbook') .. '.' }, land and 'small' or nil)
end

------------------------------------------------------------------ input

local function say(msg) kit.show({ title = msg, rows = { { { 'OK', kit.close } } }, cancel = kit.close }) end

local roll_menu
roll_menu = function()
  auto = nil                             -- opening the menu pauses
  local rows = {
    { { 'Go to distance', function()
      kit.close()
      ask('Odometer reading, ' .. book.unit, '', 12, function(s)
        if not book then return end        -- the roll was closed meanwhile
        local whole, frac = s:gsub(',', '.'):match('^%s*(%d*)%.?(%d*)%s*$')
        if not whole or whole .. frac == '' or #whole > 5 then return say('That is not a distance.') end
        local i = find_distance((tonumber(whole) or 0) * 100 + (tonumber((frac .. '00'):sub(1, 2)) or 0))
        if i then go(i) else say('No instruction after that distance.') end
      end)
    end } },
    { { 'Go to number', function()
      kit.close()
      ask('Instruction, 1 to ' .. #book.items, '', 6, function(s)
        if not book then return end        -- the roll was closed meanwhile
        local n = tonumber(s:match('^%s*(%d+)%s*$'))
        if n and n >= 1 and n <= #book.items then go(n) else say('There is no instruction with that number.') end
      end)
    end } },
    { { 'Back to the start', function() kit.close(); go(1) end } },
    { { 'Share', function() kit.close(); open_share(book, 'roll') end } },
    { { 'On screen: ' .. select(2, lay()) .. ' (change)', function() next_rows(); roll_menu() end } },
    { { 'Close menu', kit.close } },
  }
  if land then                           -- six rows are too high there: two side by side
    for k = 1, 3 do rows[k] = { rows[2 * k - 1][1], rows[2 * k][1] } end
    for k = 4, 6 do rows[k] = nil end
  end
  kit.show({ title = clip(book.title, 'medium', W - 100), cancel = kit.close, rows = rows })
end

local function book_box(b)
  kit.show({ title = b.title, cancel = kit.close, rows = {
    { { 'Share', function() kit.close(); open_share(b) end } },
    { { 'Remove from this reader', function() remove_files(b.id); S.pos[b.id] = nil; kit.close(); list_books(); save_soon() end } },
    { { 'Cancel', kit.close } } } })
end

local function turn_page(list, d)
  local n = math.max(1, math.min(pages(#list), S.page + d))
  if n == S.page then return false end
  S.page = n
  return true
end

local function shown_list() return S.screen == 'books' and S.books or S.screen == 'get' and get.state == 'list' and get.list or {} end

-- d = 1 forward, -1 back: side buttons and swipes; true when something changed
local function move(d)
  if S.screen == 'roll' then return roll_by(d) end
  return turn_page(shown_list(), d)
end

local function tap(x, y)
  if S.screen == 'roll' then
    local bar = y >= H - BAR
    if land and bar or not land and y < HEAD + 4 then
      if x < 100 then close_book() return true elseif x > W - 100 then roll_menu() return true end
      if not land then return false end
    end
    if bar then
      local m1, m2, p1, p2, q1, q2 = bar_at()
      if x >= m1 - 6 and x < m2 + 4 then return change_speed(-5) elseif x >= q1 - 4 and x < q2 + 6 then return change_speed(5) end
      if x < p1 or x >= p2 then return false end
      if auto then auto = nil else play() end
      return true
    end
    return roll_by(y >= HEAD + (H - BAR - HEAD) // 2 and 1 or -1)
  end
  local corner = y < 60 and x > W - 134
  if S.screen == 'books' then
    if corner then S.screen = 'settings' elseif hit(WIDE, x, y) then open_get()
    else
      local b = row_at(S.books, x, y)
      if not b then return false end
      open_book(b.id)
    end
  elseif S.screen == 'settings' then
    if corner then S.screen = 'books'
    else
      local s = SET[cell_at(x, y) or 0]
      if not s then return false end
      s[3]()
    end
  elseif S.screen == 'code' then
    if corner then leave_codes() else return code_tap(x, y) end
  elseif S.screen == 'share' then
    if corner then leave_codes()
    elseif get.state == 'error' and hit(WIDE, x, y) then open_share(get.book, get.back)
    else return false end
  elseif S.screen == 'get' then
    if corner then leave_get()
    elseif get.state == 'error' and hit(WIDE, x, y) then load_list()
    elseif get.state == 'list' then
      if hit(WIDE, x, y) then for _, b in ipairs(get.list) do if wanted(b) then download(b) end end
      else
        local b = row_at(get.list, x, y)
        if not b then return false end
        download(b)
      end
    else return false end
  end
  return true
end

local SWIPE = { swipe_up = 1, swipe_left = 1, swipe_down = -1, swipe_right = -1 }
local held = false

local function pointer(ev)
  local x, y = ev.x or 0, ev.y or 0
  if ev.phase == 'down' then held = false; return false end
  if (ev.phase == 'hold' or ev.gesture == 'long') and not held then      -- elsewhere a slow press is a tap
    local b = S.screen == 'books' and not kit.modal() and row_at(S.books, x, y)
    if b then held = true; book_box(b); return true end
  end
  if ev.phase ~= 'up' then return false end
  if held then held = false; return false end
  if kit.modal() then return kit.tap_modal(x, y) end
  if SWIPE[ev.gesture] then return move(SWIPE[ev.gesture]) end
  return tap(x, y)
end

function on_input(_, ev)
  if type(ev) ~= 'table' then return false end
  local handled, changed = true, false
  local ok, e = pcall(function()
    sync()
    if ev.type == 'pointer' then changed = pointer(ev)
    elseif ev.type == 'key' then
      if ev.key ~= 'back' and SWIPE['swipe_' .. tostring(ev.key)] == nil then handled = false; return end
      if ev.key == 'back' then           -- the reader goes by the answer to the release: false there leaves the app
        if ev.phase ~= nil and ev.phase ~= 'up' then return end
      elseif not kit.key_accepted(ev) then return end
      if ev.key == 'back' then
        if kit.modal() then kit.close()
        elseif S.screen == 'roll' then close_book()
        elseif S.screen == 'get' then leave_get()
        elseif S.screen == 'code' or S.screen == 'share' then leave_codes()
        elseif S.screen == 'settings' then S.screen = 'books'
        else handled = false; return end
        changed = true
      elseif not kit.modal() then
        local d = (ev.key == 'down' or ev.key == 'right') and 1 or -1
        -- the buttons send the same key however the screen is turned. In landscape the lower one has come round to
        -- the back side, so the two change places; the other way up they are right again
        if S.turn == 'landscape' and (ev.key == 'up' or ev.key == 'down') then d = -d end
        changed = move(d)
      end
    else handled = false end
  end)
  if not ok then ERR = tostring(e); changed = true elseif changed then ERR = nil end
  if changed then refresh() end
  return handled
end

local DRAW = { books = draw_books, roll = draw_roll, get = draw_get, settings = draw_settings, code = draw_code, share = draw_share }

function on_draw(_, gg)
  if not gg then return end
  local owed = asked
  used = 0
  local ok, e = pcall(function()
    sync()
    gg:clear(0)
    DRAW[S.screen](gg)
    if kit.modal() then kit.draw_modal(gg) end
  end)
  if not ok then ERR = tostring(e) end
  if ERR then
    pcall(function()
      gg:rect(0, H - 56, W, 56, { fill = true, color = 0 })
      for i, l in ipairs(kit.wrap('Error: ' .. ERR, 'small', W - 16)) do
        if i <= 2 then gg:text(8, H - 52 + (i - 1) * 24, l, { font = kit.font('small') }) end
      end
    end)
  end
  drawn = owed
end

function on_load()
  local ok, e = pcall(function()
    load_state()
    if not turn_to(S.turn) and S.turn == 'landscape_inverted' then turn_to('landscape') end
    list_books()
    if S.open ~= '' then open_book(S.open) end       -- back to the same instruction after a restart
  end)
  if not ok then ERR = tostring(e) end
end

function on_leave()
  auto = nil
  pcall(save)
  awake(0)
  if get then pcall(S.screen == 'get' and leave_get or leave_codes) end
end

if rawget(_G, '__TEST') then
  __TEST.api = { S = S, cur = function() return cur end, book = function() return book end, get = function() return get end,
    err = function() return ERR end, used = function() return used end, top = top_row, auto = function() return auto end }
end
