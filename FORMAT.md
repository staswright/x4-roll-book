# How a reader app talks to the website

Anything a new reader needs is on this page.

The address is the website's, such as `https://example.com`, followed by the paths below. The same paths
also work under `/roll/`. Every request
except the first carries the 12-character sign-in code in the header `X-Reader-Key`. Answers are UTF-8
text, fields split by tabs. Distances are whole hundredths of a mile or kilometre.

| Request | Answer |
| --- | --- |
| `POST /reader/new` | `RC1`, then a new sign-in code (a new account) |
| `POST /reader/renew` | `RC1`, then a replacement code. The old one works until the new one is first used |
| `GET /reader/books` | `RL1`, then one line for each roll book |
| `GET /reader/books/<id>?part=1` | The roll book. Header `X-Parts` says how many parts, `X-Rev` the revision |
| `POST /reader/books/<id>/share` | `RS1`, the read-only code, the read-write code, people added. Owner only |

A line of the list:

    id  revision  unit(mi|km)  decimals(1|2)  instructions  length  title  role(own|write|read)

A roll book, also what "Save file for USB" gives (`<id>-<revision>.rbk`):

    RB1  id  revision  unit  decimals  instructions  length  title
    I  total  since-last  reset(0|1)  cap  danger(0-3)  speed(30, or 30x where it ends)  note  mark  tulip
    E  instructions

In a note `|` is a line break. `mark` and `tulip` are drawing steps split by `;` on a 1000 x 1000 square:

    l<w>,x,y,x,y...  line of width w     f,x,y,...  filled shape     w,x,y,...  white shape
    o<w>,x,y,r       circle              d,x,y,r    filled circle

A file without a matching `E` line is treated as incomplete.
