<?php
/* eReader Roll Book on ordinary PHP hosting (7.4 or later): stores the roll books, answers the editor in this
   folder, and gives them to the Xteink X4 Pro app. No database and no packages.

   Who is who: the reader app asks for a 12-character code, and that code is the login, both for the
   reader and on the website. Only its hash is stored. A roll book belongs to the account that made it. Its
   owner can give it two 6-digit codes, one to read and one to read and change; entering one on the
   website adds the book to that account.

   Everything is kept in a folder named rollbook-data beside the web root, or in ./data when that place
   cannot be written. Each stored file starts with a line of PHP that stops, so it shows nothing even if
   somebody finds its address.

   No names, emails or passwords are asked for or kept. Network addresses are used only to limit wrong
   guesses, and only a keyed hash of them is stored. */
declare(strict_types=1);
ini_set('display_errors', '0');

const MAX_BODY = 3145728;
const MAX_ITEMS = 2000;
const MAX_PRIMS = 100;            // drawing steps in one tulip: the reader draws about 1000 a screen
const PART = 60000;               // bytes in one part of a roll book; the reader takes 128 KB at most
const SESSION_DAYS = 90;
const MAX_BOOKS = 200;            // roll books one account can own
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';      // nothing that is easily misread
/* how many times from one place (or account), and in how many seconds. Six digits can be guessed by
   trying them all, so wrong share codes are counted per account, per address and for the whole site. */
const LIMITS = ['new' => [30, 86400], 'login' => [30, 3600], 'share-account' => [10, 3600], 'share-address' => [20, 3600], 'share-all' => [300, 3600],
    'roads-account' => [20, 86400], 'roads-all' => [90, 86400]];
const MAP_SERVICE = 'https://overpass-api.de/api/interpreter';
const GUARD = "<?php http_response_code(404); exit; ?>\n";

class Bad extends Exception {}
function bad(int $status, string $message) { throw new Bad($message, $status); }

/* ---------------------------------------------------------------- stored files */

function data_dir(): string {
    static $dir = null;
    if ($dir !== null) return $dir;
    $env = getenv('ROLLBOOK_DATA');
    $places = $env ? [$env] : [dirname(__DIR__, 2) . '/rollbook-data', __DIR__ . '/data'];
    foreach ($places as $p) if (@is_dir($p) && @is_writable($p)) return $dir = $p;
    foreach ($places as $p) if (@mkdir($p, 0700)) return $dir = $p;
    bad(500, 'The server has no folder it can write to. Make a folder named data inside this one and allow PHP to write there.');
}

function read_data(string $name): ?array {
    $p = data_dir() . '/' . $name . '.php';
    $s = is_file($p) ? file_get_contents($p) : false;
    if ($s === false) return null;
    $v = json_decode(substr($s, strlen(GUARD)), true);
    if (!is_array($v)) throw new RuntimeException("unreadable data file $name");
    return $v;
}

function write_data(string $name, array $v): void {
    $p = data_dir() . '/' . $name . '.php';
    if (!is_dir(dirname($p)) && !mkdir(dirname($p), 0700, true)) throw new RuntimeException('cannot make ' . dirname($p));
    $tmp = $p . '.' . bin2hex(random_bytes(4)) . '.tmp.php';
    $s = GUARD . json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (file_put_contents($tmp, $s) !== strlen($s) || !chmod($tmp, 0600) || !rename($tmp, $p)) {
        @unlink($tmp);
        throw new RuntimeException("cannot write $name");
    }
}

function remove_data(string $name): void { @unlink(data_dir() . '/' . $name . '.php'); }

/* runs fn while no other request changes anything */
function locked(string $which, callable $fn) {
    $h = fopen(data_dir() . "/$which.lock", 'c');
    if (!$h || !flock($h, LOCK_EX)) throw new RuntimeException('cannot lock');
    try { return $fn(); } finally { flock($h, LOCK_UN); fclose($h); }
}

function pick(string $alphabet, int $n): string {
    $s = '';
    for ($i = 0; $i < $n; $i++) $s .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    return $s;
}

/* ---------------------------------------------------------------- checking what comes in */

function num($v, int $lo, int $hi, string $what): int {
    if (!is_int($v) || $v < $lo || $v > $hi) bad(400, "$what must be a whole number from $lo to $hi.");
    return $v;
}
function text($v, int $limit): string {
    if (!is_string($v)) return '';
    $v = trim((string) preg_replace('/[\x00-\x09\x0b-\x1f\x7f]/u', ' ', $v));
    return preg_match('/^.{0,' . $limit . '}/us', $v, $m) ? $m[0] : '';
}
function art($v): string {
    $v = is_string($v) ? $v : '';
    if (strlen($v) > 6000 || !preg_match('/^[lfwod0-9,;\-]*$/D', $v) || substr_count($v, ';') >= MAX_PRIMS)
        bad(400, 'A tulip has too much drawn in it for the reader. Remove some lines or symbols.');
    return $v;
}
function coord($n): int { return is_int($n) || is_float($n) ? max(0, min(1000, (int) $n)) : 0; }

function clean_tulip($items): array {
    $out = [];
    foreach (array_slice(is_array($items) ? $items : [], 0, 60) as $it) {
        if (!is_array($it)) continue;
        $t = $it['t'] ?? '';
        if (in_array($t, ['route', 'road', 'track'], true)) {
            $p = $it['p'] ?? null;
            if (is_array($p) && count($p) >= 4 && count($p) <= 80 && count($p) % 2 === 0)
                $out[] = ['t' => $t, 'p' => array_map('coord', array_values($p))];
        } elseif ($t === 'sym' && is_string($it['s'] ?? null) && preg_match('/^[a-z]{1,16}$/D', $it['s'])) {
            $out[] = ['t' => 'sym', 's' => $it['s'], 'x' => coord($it['x'] ?? 0), 'y' => coord($it['y'] ?? 0)];
        }
    }
    return $out;
}

function clean_book($raw): array {
    if (!is_array($raw)) bad(400, 'That is not a roll book.');
    $items = $raw['items'] ?? [];
    if (!is_array($items) || count($items) > MAX_ITEMS) bad(400, 'A roll book holds up to ' . MAX_ITEMS . ' instructions.');
    $out = [];
    foreach ($items as $it) {
        if (!is_array($it)) bad(400, 'An instruction in this roll book could not be read.');
        $out[] = [
            'id' => text($it['id'] ?? '', 16) ?: bin2hex(random_bytes(4)),
            'total' => num($it['total'] ?? null, 0, 9999999, 'A distance'),
            'reset' => (bool) ($it['reset'] ?? false),
            'cap' => isset($it['cap']) ? num($it['cap'], 0, 360, 'A heading') : null,
            'danger' => num($it['danger'] ?? 0, 0, 3, 'Danger'),
            'speed' => isset($it['speed']) ? num($it['speed'], 1, 999, 'A speed') : null,
            'speedEnd' => (bool) ($it['speedEnd'] ?? false),
            'point' => text($it['point'] ?? '', 16),
            'note' => text($it['note'] ?? '', 200),
            'tulip' => clean_tulip($it['tulip'] ?? []),
            'art' => art($it['art'] ?? ''), 'mark' => art($it['mark'] ?? '')];
    }
    $title = text($raw['title'] ?? '', 60);
    return ['title' => $title !== '' ? $title : 'Untitled roll book', 'unit' => ($raw['unit'] ?? '') === 'km' ? 'km' : 'mi',
        'decimals' => ($raw['decimals'] ?? 2) === 1 ? 1 : 2, 'reader' => ($raw['reader'] ?? true) !== false, 'items' => $out];
}

/* ---------------------------------------------------------------- roll books */

/* whole route length in hundredths, counting across odometer resets */
function route_length(array $items): int {
    $done = $last = 0;
    foreach ($items as $it) {
        $last = $it['total'];
        if ($it['reset']) { $done += $last; $last = 0; }
    }
    return $done + $last;
}

function book_name(string $id): string {
    if (!preg_match('/^[a-z0-9]{8}$/D', $id)) bad(404, 'That roll book is not here.');
    return 'books/' . $id;
}
function create_book($raw, array $acc): array {
    $new = clean_book($raw);
    return locked('write', function () use ($new, $acc) {
        $acc = read_data('accounts/' . $acc['id']) ?: bad(401, 'Sign in to carry on.');
        $owned = 0;
        foreach ($acc['books'] as $id) { $b = read_data("books/$id"); if ($b && $b['owner'] === $acc['id']) $owned++; }
        if ($owned >= MAX_BOOKS) bad(400, 'You have ' . MAX_BOOKS . ' roll books, which is the most there is room for. Delete one first.');
        do { $id = pick('abcdefghjkmnpqrstuvwxyz23456789', 8); } while (read_data("books/$id"));
        $b = ['id' => $id, 'rev' => 1, 'updated' => time(), 'owner' => $acc['id'], 'share' => null, 'people' => []] + $new;
        write_data("books/$id", $b);
        $acc['books'][] = $id;
        write_data('accounts/' . $acc['id'], $acc);
        return $b;
    });
}

/* 'own', 'write', 'read' or '' */
function role(array $b, array $acc): string {
    return $b['owner'] === $acc['id'] ? 'own' : ($b['people'][$acc['id']] ?? '');
}
function get_book(string $id, array $acc, bool $change = false): array {
    $b = read_data(book_name($id));
    $role = $b ? role($b, $acc) : '';
    if ($role === '') bad(404, 'That roll book is not in your list. It may have been deleted, or is no longer shared.');
    if ($change && $role === 'read') bad(403, 'You can read this roll book but not change it. Clone it to make your own.');
    return $b;
}
function own_book(string $id, array $acc): array {
    $b = get_book($id, $acc);
    if (role($b, $acc) !== 'own') bad(403, 'Only the owner of this roll book can share it.');
    return $b;
}
/* what an account may see: never who else has the book, and the share codes only for its owner */
function view(array $b, array $acc): array {
    $role = role($b, $acc);
    $out = array_diff_key($b, ['owner' => 1, 'people' => 1, 'share' => 1]) + ['role' => $role];
    if ($role === 'own') $out += ['share' => $b['share'], 'people' => count($b['people'])];
    return $out;
}
function list_books(array $acc): array {
    $out = [];
    foreach ($acc['books'] as $id) {
        $b = read_data(book_name($id));
        if (!$b || role($b, $acc) === '') continue;
        $out[] = array_diff_key(view($b, $acc), ['items' => 1]) + ['count' => count($b['items']), 'length' => route_length($b['items'])];
    }
    usort($out, function ($a, $b) { return $b['updated'] <=> $a['updated']; });
    return $out;
}

/* ---------------------------------------------------------------- sharing */

function drop_codes(array $b): void {
    foreach ($b['share'] ?? [] as $code) remove_data("shares/$code");
}
/* makes the two codes, or new ones in place of the old. People already added keep the book. */
function share_book(string $id, array $acc, bool $new): array {
    return locked('write', function () use ($id, $acc, $new) {
        $b = own_book($id, $acc);
        if ($b['share'] && !$new) return $b;
        drop_codes($b);
        $b['share'] = [];
        foreach (['read', 'write'] as $role) {
            do { $code = pick('0123456789', 6); } while (read_data("shares/$code"));
            write_data("shares/$code", ['book' => $id, 'role' => $role]);
            $b['share'][$role] = $code;
        }
        write_data("books/$id", $b);
        return $b;
    });
}
function unshare_book(string $id, array $acc): array {
    return locked('write', function () use ($id, $acc) {
        $b = own_book($id, $acc);
        drop_codes($b);
        $b['share'] = null;
        $b['people'] = [];
        write_data("books/$id", $b);
        return $b;
    });
}
function add_shared(string $code, array $acc): array {
    $places = [['share-account', $acc['id']], ['share-address', address()], ['share-all', 'site']];
    foreach ($places as [$kind, $who]) if (over_limit($kind, $who)) bad(429, 'Too many wrong codes. Try again in an hour.');
    return locked('write', function () use ($code, $acc, $places) {
        $s = preg_match('/^[0-9]{6}$/D', $code) ? read_data("shares/$code") : null;
        $b = $s ? read_data('books/' . $s['book']) : null;
        if (!$b || ($b['share'][$s['role']] ?? '') !== $code) {
            foreach ($places as [$kind, $who]) count_try($kind, $who);
            bad(404, 'No roll book has that code. Check the six digits with the person who shared it.');
        }
        $had = role($b, $acc);
        if ($had === 'own') bad(400, 'That is a code for your own roll book, "' . $b['title'] . '".');
        if ($had !== 'write') $b['people'][$acc['id']] = $s['role'];          // a read code never takes writing away
        write_data('books/' . $b['id'], $b);
        $a = read_data('accounts/' . $acc['id']);
        if (!in_array($b['id'], $a['books'], true)) {
            if (count($a['books']) >= 2 * MAX_BOOKS) bad(400, 'Your list is full. Remove a roll book first.');
            $a['books'][] = $b['id'];
            write_data('accounts/' . $a['id'], $a);
        }
        return $b;
    });
}
/* the owner deletes the book for everyone; anyone else only takes it off their own list */
function remove_book(string $id, array $acc): void {
    locked('write', function () use ($id, $acc) {
        $b = get_book($id, $acc);
        if (role($b, $acc) === 'own') { drop_codes($b); remove_data("books/$id"); }
        else { unset($b['people'][$acc['id']]); write_data("books/$id", $b); }
        $a = read_data('accounts/' . $acc['id']);
        $a['books'] = array_values(array_diff($a['books'], [$id]));
        write_data('accounts/' . $a['id'], $a);
    });
}

/* ---------------------------------------------------------------- accounts */

function secret(): string {
    $c = read_data('config');
    if (!$c) $c = locked('write', function () {
        $c = read_data('config');
        if (!$c) write_data('config', $c = ['secret' => bin2hex(random_bytes(32))]);
        return $c;
    });
    return $c['secret'];
}
function clean_code($c): string { return is_string($c) ? (string) preg_replace('/[^A-Z0-9]/', '', strtoupper(substr($c, 0, 64))) : ''; }
/* the code itself is 60 random bits, so a plain keyed hash is enough and keeps lookups quick */
function code_name(string $code): string { return 'codes/' . hash_hmac('sha256', $code, secret()); }

function new_code(string $account): string {
    $code = pick(CODE_LETTERS, 12);
    write_data(code_name($code), ['account' => $account]);
    return $code;
}
function create_account(): string {
    if (over_limit('new', address())) bad(429, 'Too many new codes from this network today. Try again tomorrow.');
    count_try('new', address());
    secret();
    [$acc, $code] = locked('write', function () {
        do { $id = pick('abcdefghjkmnpqrstuvwxyz23456789', 10); } while (read_data("accounts/$id"));
        $code = new_code($id);
        write_data("accounts/$id", $a = ['id' => $id, 'created' => time(), 'gen' => 1, 'code' => code_name($code), 'next' => null, 'books' => []]);
        return [$a, $code];
    });
    $ex = __DIR__ . '/example.json';
    if (is_file($ex)) create_book(json_decode((string) file_get_contents($ex), true), $acc);
    return $code;
}
/* a new code is only pending until it is first used, so a lost answer cannot lock anybody out */
function renew_code(array $acc): string {
    return locked('write', function () use ($acc) {
        $a = read_data('accounts/' . $acc['id']);
        if ($a['next']) remove_data($a['next']);
        $code = new_code($a['id']);
        $a['next'] = code_name($code);
        write_data('accounts/' . $a['id'], $a);
        return $code;
    });
}
function by_code(string $code): ?array {
    if (strlen($code) !== 12) return null;
    $name = code_name($code);
    $c = read_data($name);
    $a = $c ? read_data('accounts/' . $c['account']) : null;
    if (!$a) return null;
    if ($a['next'] === $name) $a = locked('write', function () use ($a, $name) {
        $a = read_data('accounts/' . $a['id']);
        if ($a['next'] !== $name) return $a;
        remove_data($a['code']);
        $a = ['code' => $name, 'next' => null, 'gen' => $a['gen'] + 1] + $a;              // signs the old code out everywhere
        write_data('accounts/' . $a['id'], $a);
        return $a;
    });
    return $a['code'] === $name ? $a : null;
}

/* where a request comes from; behind a proxy on the same machine, what the proxy says */
function address(): string {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    $local = $ip === ($_SERVER['SERVER_ADDR'] ?? '-') || preg_match('/^(127\.|::1$)/', $ip);
    $via = array_map('trim', explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''));
    if ($local && filter_var(end($via), FILTER_VALIDATE_IP)) $ip = end($via);
    $bin = @inet_pton($ip);
    return $bin !== false && strlen($bin) === 16 ? bin2hex(substr($bin, 0, 8)) : $ip;      // one IPv6 home is a whole /64
}
function limit_name(string $kind, string $who): string { return "limits/$kind-" . substr(hash_hmac('sha256', $who, secret()), 0, 24); }
function over_limit(string $kind, string $who): bool {
    $l = read_data(limit_name($kind, $who));
    return $l && $l['from'] > time() - LIMITS[$kind][1] && $l['n'] >= LIMITS[$kind][0];
}
function count_try(string $kind, string $who): void {
    locked('limits', function () use ($kind, $who) {
        $l = read_data(limit_name($kind, $who));
        if (!$l || $l['from'] <= time() - LIMITS[$kind][1]) $l = ['from' => time(), 'n' => 0];
        $l['n']++;
        write_data(limit_name($kind, $who), $l);
        foreach (glob(data_dir() . '/limits/*.php') ?: [] as $f) if (filemtime($f) < time() - 172800) @unlink($f);
    });
}

/* ---------------------------------------------------------------- what the reader downloads */

function flat(string $s): string { return str_replace(["\t", "\n"], [' ', '|'], $s); }

function reader_file(array $b): string {
    $out = implode("\t", ['RB1', $b['id'], $b['rev'], $b['unit'], $b['decimals'], count($b['items']),
        route_length($b['items']), str_replace('|', ' ', flat($b['title']))]) . "\n";
    $base = 0;
    foreach ($b['items'] as $it) {
        $out .= implode("\t", ['I', $it['total'], $it['total'] - $base, $it['reset'] ? '1' : '0', $it['cap'] ?? '', $it['danger'],
            $it['speed'] === null ? '' : $it['speed'] . ($it['speedEnd'] ? 'x' : ''),
            flat(str_replace('|', '/', $it['note'])), $it['mark'], $it['art']]) . "\n";
        $base = $it['reset'] ? 0 : $it['total'];
    }
    return $out . "E\t" . count($b['items']) . "\n";
}

/* cut at line ends into parts the reader can take in one answer */
function parts_of(string $s): array {
    $parts = [];
    $cur = '';
    foreach (explode("\n", rtrim($s, "\n")) as $line) {
        $line .= "\n";
        if ($cur !== '' && strlen($cur) + strlen($line) > PART) { $parts[] = $cur; $cur = ''; }
        $cur .= $line;
    }
    $parts[] = $cur;
    return $parts;
}

/* ---------------------------------------------------------------- street names */

/* The roads beside a few short lines, from OpenStreetMap through its Overpass service. Only the places are
   passed on, never who asks. The service is free and shared: a website that uses it regularly should stay
   under about 100 questions a day, all visitors together, so they are counted (see LIMITS). */
function roads($lines, array $acc): array {
    if (!is_array($lines) || !$lines || count($lines) > 200) bad(400, 'Ask for 1 to 200 turns at a time.');
    $q = '';
    foreach ($lines as $line) {
        if (!is_array($line) || !$line || count($line) > 8) bad(400, 'Those places are not readable.');
        $at = [];
        foreach ($line as $p) {
            $lat = is_array($p) ? ($p[0] ?? null) : null;
            $lon = is_array($p) ? ($p[1] ?? null) : null;
            if (!(is_int($lat) || is_float($lat)) || !(is_int($lon) || is_float($lon)) || abs($lat) > 90 || abs($lon) > 180) bad(400, 'Those places are not readable.');
            $at[] = number_format((float) $lat, 5, '.', '') . ',' . number_format((float) $lon, 5, '.', '');
        }
        $q .= 'way(around:25,' . implode(',', $at) . ')["highway"]["highway"!~"^(footway|steps|corridor|elevator|platform|cycleway|pedestrian|proposed|construction|abandoned|razed)$"];';
    }
    foreach ([['roads-account', $acc['id']], ['roads-all', 'site']] as [$kind, $who])
        if (over_limit($kind, $who)) bad(429, 'Street names have been looked up too often today. Try again tomorrow, or make the roll book without them.');
    foreach ([['roads-account', $acc['id']], ['roads-all', 'site']] as [$kind, $who]) count_try($kind, $who);
    $s = ask_map('[out:json][timeout:25][maxsize:67108864];(' . $q . ');out tags geom;');
    $v = $s === null ? null : json_decode($s, true);
    if (!is_array($v) || !is_array($v['elements'] ?? null) || preg_match('/error|timed out/i', (string) ($v['remark'] ?? '')))
        bad(502, 'The map service did not answer. It is shared and sometimes busy: try again in a minute, or make the roll book without street names.');
    $out = [];
    foreach ($v['elements'] as $e) {
        if (($e['type'] ?? '') !== 'way' || !is_array($e['geometry'] ?? null)) continue;
        $line = [];
        foreach ($e['geometry'] as $p) if (isset($p['lat'], $p['lon'])) array_push($line, round((float) $p['lat'], 5), round((float) $p['lon'], 5));
        if (count($line) < 4) continue;
        $out[] = ['id' => (int) $e['id'], 'kind' => text($e['tags']['highway'] ?? '', 30), 'name' => text($e['tags']['name'] ?? '', 80), 'ref' => text($e['tags']['ref'] ?? '', 30), 'line' => $line];
    }
    return ['roads' => $out];
}
/* the answer as text, or null */
function ask_map(string $query): ?string {
    $url = getenv('ROLLBOOK_ROADS') ?: MAP_SERVICE;
    // the service wants to know which website is asking
    $agent = 'eReader Roll Book (https://' . preg_replace('/[^A-Za-z0-9.:-]/', '', (string) ($_SERVER['HTTP_HOST'] ?? '')) . ')';
    $body = 'data=' . rawurlencode($query);
    @set_time_limit(60);
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        $s = '';
        curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_USERAGENT => $agent, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 40, CURLOPT_ENCODING => '',
            CURLOPT_WRITEFUNCTION => function ($c, $part) use (&$s) { $s .= $part; return strlen($s) > 16000000 ? 0 : strlen($part); }]);
        $done = curl_exec($c) !== false;
        $status = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        $why = curl_error($c);
    } else {
        $s = @file_get_contents($url, false, stream_context_create(['http' => ['method' => 'POST', 'content' => $body, 'timeout' => 40, 'ignore_errors' => true, 'user_agent' => $agent,
            'header' => "Content-Type: application/x-www-form-urlencoded\r\n"]]), 0, 16000000);
        $done = $s !== false;
        $status = preg_match('/ (\d{3})/', $http_response_header[0] ?? '', $m) ? (int) $m[1] : 0;
        $why = 'no curl';
    }
    if ($done && $status === 200) return (string) $s;
    error_log("eReader Roll Book: map service answered $status $why");
    return null;
}

/* ---------------------------------------------------------------- answers */

function send(int $status, $body, string $type = 'application/json', array $headers = []): void {
    http_response_code($status);
    header('Content-Type: ' . $type);
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    foreach ($headers as $k => $v) header("$k: $v");
    echo is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function body(): array {
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') bad(415, 'JSON is needed.');
    $s = (string) file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if (strlen($s) > MAX_BODY) bad(413, 'That roll book is too big.');
    $v = json_decode($s, true);
    if (!is_array($v)) bad(400, 'That was not readable JSON.');
    return $v;
}

function https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}
function cookie(string $value, int $age): void {
    setcookie('rollbook', $value, ['expires' => $age ? time() + $age : 1, 'path' => rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/',
        'secure' => https(), 'httponly' => true, 'samesite' => 'Strict']);
}
function sign_in(array $acc): void {
    $v = $acc['id'] . '.' . $acc['gen'] . '.' . (time() + SESSION_DAYS * 86400);
    cookie($v . '.' . hash_hmac('sha256', $v, secret()), SESSION_DAYS * 86400);
}
function signed_in(): array {
    $c = $_COOKIE['rollbook'] ?? '';
    if (is_string($c) && preg_match('/^(([a-z0-9]{10})\.(\d{1,9})\.(\d{1,12}))\.([0-9a-f]{64})$/D', $c, $m)
        && hash_equals(hash_hmac('sha256', $m[1], secret()), $m[5]) && (int) $m[4] > time()) {
        $a = read_data('accounts/' . $m[2]);
        if ($a && $a['gen'] === (int) $m[3]) return $a;
    }
    bad(401, 'Sign in to carry on.');
}
function by_code_counted($code): ?array {
    if (over_limit('login', address())) bad(429, 'Too many wrong codes from this network. Try again in an hour.');
    $a = by_code(clean_code($code));
    if (!$a) count_try('login', address());
    return $a;
}

function lines(array $rows, array $headers = []): void { send(200, implode("\n", $rows) . "\n", 'text/plain; charset=utf-8', $headers); }

function reader(array $seg, string $m): void {
    if ($seg === ['new'] && $m === 'POST') { lines(['RC1', create_account()]); return; }
    $acc = by_code_counted($_SERVER['HTTP_X_READER_KEY'] ?? '');
    if (!$acc) { send(401, "wrong code\n", 'text/plain; charset=utf-8'); return; }
    if ($seg === ['renew'] && $m === 'POST') { lines(['RC1', renew_code($acc)]); return; }
    if (count($seg) === 3 && $seg[0] === 'books' && $seg[2] === 'share' && $m === 'POST') {
        $b = share_book($seg[1], $acc, false);
        lines(['RS1', $b['share']['read'], $b['share']['write'], (string) count($b['people'])]);
        return;
    }
    if ($m !== 'GET') bad(405, 'Not allowed.');
    if ($seg === ['books']) {
        $rows = ['RL1'];
        foreach (list_books($acc) as $b)
            if ($b['reader'] && $b['count'])
                $rows[] = implode("\t", [$b['id'], $b['rev'], $b['unit'], $b['decimals'], $b['count'], $b['length'], flat($b['title']), $b['role']]);
        lines($rows);
        return;
    }
    if (count($seg) === 2 && $seg[0] === 'books') {
        $b = get_book($seg[1], $acc);
        if (!$b['reader']) bad(404, 'Not on the reader list.');
        $parts = parts_of(reader_file($b));
        $n = $_GET['part'] ?? '1';
        if (!is_string($n) || !ctype_digit($n) || !isset($parts[(int) $n - 1])) bad(404, 'No such part.');
        send(200, $parts[(int) $n - 1], 'text/plain; charset=utf-8', ['X-Parts' => count($parts), 'X-Rev' => $b['rev']]);
        return;
    }
    bad(404, 'Nothing here.');
}

function api(array $seg, string $m): void {
    if ($seg === ['login'] && $m === 'POST') {
        $acc = by_code_counted(body()['code'] ?? '');
        if (!$acc) bad(403, 'That code is not right. It is 12 letters and numbers, shown in the reader app under Settings.');
        sign_in($acc);
        send(200, ['ok' => true]);
        return;
    }
    $acc = signed_in();
    if ($m !== 'GET') $in = body();
    if ($seg === ['logout'] && $m === 'POST') { cookie('', 0); send(200, ['ok' => true]); return; }
    if ($seg === ['add'] && $m === 'POST') {
        $code = is_string($in['code'] ?? null) ? preg_replace('/[\s-]/', '', $in['code']) : '';
        send(200, array_diff_key(view(add_shared((string) $code, $acc), $acc), ['items' => 1]));
        return;
    }
    if ($seg === ['roads'] && $m === 'POST') { send(200, roads($in['lines'] ?? null, $acc)); return; }
    if ($seg === ['books'] && $m === 'GET') { send(200, list_books($acc)); return; }
    if ($seg === ['books'] && $m === 'POST') { send(201, view(create_book($in, $acc), $acc)); return; }
    $id = $seg[0] === 'books' ? ($seg[1] ?? '') : '';
    if (count($seg) === 2 && $id !== '') {
        if ($m === 'GET') { send(200, view(get_book($id, $acc), $acc)); return; }
        if ($m === 'PUT') {
            $new = clean_book($in);
            send(200, view(locked('write', function () use ($id, $in, $new, $acc) {
                $old = get_book($id, $acc, true);
                if (($in['rev'] ?? null) !== $old['rev']) bad(409, 'This roll book was changed somewhere else. Reload to see that version.');
                $b = $new + $old;
                $b['rev']++;
                $b['updated'] = time();
                write_data(book_name($id), $b);
                return $b;
            }), $acc));
            return;
        }
        if ($m === 'DELETE') { remove_book($id, $acc); send(200, ['ok' => true]); return; }
    }
    if (count($seg) === 3 && $id !== '') {
        if ($seg[2] === 'clone' && $m === 'POST') {
            $b = get_book($id, $acc);
            $b['title'] = text($b['title'], 53) . ' (copy)';
            $b['reader'] = true;
            send(201, view(create_book($b, $acc), $acc));
            return;
        }
        if ($seg[2] === 'share' && $m === 'POST') { send(200, array_diff_key(view(share_book($id, $acc, ($in['new'] ?? false) === true), $acc), ['items' => 1])); return; }
        if ($seg[2] === 'share' && $m === 'DELETE') { send(200, array_diff_key(view(unshare_book($id, $acc), $acc), ['items' => 1])); return; }
        if ($seg[2] === 'file' && $m === 'GET') {
            $b = get_book($id, $acc);
            send(200, reader_file($b), 'application/octet-stream', ['Content-Disposition' => "attachment; filename=\"{$b['id']}-{$b['rev']}.rbk\""]);
            return;
        }
    }
    bad(404, 'Nothing here.');
}

try {
    $path = $_GET['_path'] ?? '';
    $seg = array_values(array_filter(explode('/', is_string($path) ? $path : ''), 'strlen'));
    $what = array_shift($seg);
    $m = $_SERVER['REQUEST_METHOD'];
    // hosts often refuse PUT and DELETE, so the editor sends them as POST
    if ($m === 'POST' && in_array($_GET['_method'] ?? '', ['PUT', 'DELETE'], true)) $m = $_GET['_method'];
    if ($what === 'reader') reader($seg, $m);
    elseif ($what === 'api') api($seg ?: [''], $m);
    else bad(404, 'Nothing here.');
} catch (Bad $e) {
    send($e->getCode(), ['error' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('eReader Roll Book: ' . $e->getMessage() . ' at line ' . $e->getLine());
    send(500, ['error' => 'The server hit a problem. The PHP error log has the details.']);
}
