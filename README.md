# eReader Roll Book

Rally roll books on an e-reader: make them on the website, share them with a six-digit code, and roll
through them on the bike. The first reader it supports is the Xteink X4 Pro.

![The roll playing in landscape and in portrait](previews/play.png)

![The editor on the website](previews/editor.png)

You host the website yourself, on ordinary PHP hosting. More pictures are in `previews/`.

| Path | What it is |
| --- | --- |
| `website/` | The website: front page, and the editor in `roll/` |
| `ereader-roll-book-upload.zip` | The same files, ready to extract into a web root |
| `readers/xteink-x4-pro/` | The reader app, ready to install, and its source in `app/` |
| `tests/` | The checks used while building it |
| `previews/` | Pictures of the website and the reader screens |
| `FORMAT.md` | What a reader and the website say to each other |
| `LICENSE`, `NOTICE.md` | The license, and work by others that is included |

## Put the website up

Any hosting with PHP 7.4 or later and Apache's rewrite module will do. There is no database.

1. Extract `ereader-roll-book-upload.zip` into the web root of its own domain or subdomain. It has an
   `index.html`, so do not extract it over another website.
2. Include the hidden files `.htaccess` and `roll/.htaccess`. Without them the reader gets a 404.
3. Use https. The sign-in code travels with every request.

Roll books are kept in `rollbook-data`, beside the web root, or in `roll/data` if PHP cannot write there.
Back that folder up. Uploading the website again does not touch it.

## Install the app on an Xteink X4 Pro

Needs stock Licorice 26111201 or later. Put the website up first: the reader gets its code from it.

1. Copy the `.xtapp` file to the top folder of the reader's card by USB.
2. On the reader open All Files, tap the file, then Install.
3. Open eReader Roll Book, enter the address of your website, and tap "Get my sign-in code".
4. Type that code on the website. Write it down too: it is the login, and it cannot be looked up.

To save people typing the address, put it in `HOME` near the top of `app/src/main.lua` and rebuild.

## Street names

"Add street names" in the import box looks up the road after each turn and puts its name in the note, such
as "Onto Oak St". It is off until ticked. The browser sends a few places around each turn to `roll/api.php`,
which asks Overpass, a free and shared OpenStreetMap service. Only the places and the website's address are
passed on, not who asked. The host must allow PHP to open outgoing connections.

Overpass asks websites that use it regularly to stay under about 100 questions a day, all visitors together.
One import is usually one question. The limits are in `LIMITS` at the top of `api.php`: 90 a day for the
site and 20 for one account. For more, or for commercial use, set `MAP_SERVICE` there to a paid or own
Overpass server. The credit to OpenStreetMap in the import box has to stay.

`tests/test_streets.py` uses a stand-in for the map service, so it does not show whether the real one answers.

## What it keeps

No names, emails or passwords. The server stores roll books, a keyed hash of each sign-in code, who has
been given which roll book (as random ids), and short-lived counters of wrong tries under a hash of the
network address. GPX and KML files are read in the browser and never uploaded; only for street names, if
asked for, places around the turns are looked up on a map. Fonts are part of the
website, so visitors' browsers contact no other company. Your web host may keep its own access logs.

Anyone with the app can get a code. The limits against misuse are at the top of `website/roll/api.php`.

## On the ride

- Forward: lower side button, tap the lower half, or swipe up.
- Back: upper side button, tap the upper half, or swipe down.
- The thick frame is the instruction you are riding to. The one above it is struck through.
- Play, at the bottom, rolls the chart by itself at the riding speed shown. Minus and plus change it by 5.
  It is an estimate from the distances in the book. When you pass an instruction, roll by hand: Play goes
  on from there. Opening the menu pauses it. While it plays, the button shows about how long until the roll moves.
- Settings, Screen turns the whole app: portrait, landscape, and on newer firmware Inverted Landscape
  (for which side the buttons and cable are on). In landscape the menu buttons are in the bottom bar, and
  2, 3 or 4 instructions fit instead of 4, 5 or 6. The app remembers the choice.
- In landscape the side buttons change places: the one that is the upper one in portrait goes forward. Inverted
  Landscape keeps them as in portrait. A Bluetooth page turner looks the same to the app, so it changes too.

There is no GPS and no distance counting. You roll it by hand, like paper.

## Add another reader

Give it a folder under `readers/` and have it make the requests in `FORMAT.md`. Tulips arrive as lines
and shapes on a 1000 x 1000 square, so they fit any screen. Then add it to the list in
`website/index.html`.

## Change and rebuild

The website has no build step. The X4 Pro app is built with <https://github.com/jdfree3/XteinkStuff>:

    pip install lupa cryptography pillow
    python3 XteinkStuff/tools/build_app.py readers/xteink-x4-pro

Raise `version` in `app/manifest.json` each time, and never change `app_id`.

To run the tests, build the app once, then:

    sh tests/serve.sh &
    python3 tests/test_reader.py
    python3 tests/test_web.py
    python3 tests/test_import.py
    python3 tests/test_streets.py

They were written on Linux: `tests/harness.py` names the font it draws the pictures with. Codes are
limited to 30 a day here too, so restart `serve.sh` if they stop coming. `test_import.py` prints two FAIL
lines that are a known limit: with very noisy GPS data the "Clear turns" setting misses a gentle 45
degree turn. "Every bend" is meant for those.

After changing the website, make the upload zip again:

    cd website && rm -f ../ereader-roll-book-upload.zip && zip -r ../ereader-roll-book-upload.zip . -x '*.DS_Store'

## License

MIT, see `LICENSE`. The included work by others is listed in `NOTICE.md`. Street names come from
OpenStreetMap contributors. This is an independent project, not affiliated with or endorsed by Xteink.
