#!/bin/sh
# Serves website/ on http://127.0.0.1:8099 with PHP's own server, on a throwaway data folder.
# The tests expect this. Street names come from the stand-in map that test_streets.py starts, not the real one.
# (On the real host Apache does what router.php does here, from the .htaccess files.)
cd "$(dirname "$0")/.." || exit 1
ROLLBOOK_DATA=$(mktemp -d) ROLLBOOK_ROADS=http://127.0.0.1:8098/ PHP_CLI_SERVER_WORKERS=4 exec php -S 127.0.0.1:8099 -t website tests/router.php
