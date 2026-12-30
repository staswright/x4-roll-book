<?php
// stands in for the .htaccess files when serve.sh runs PHP's own server
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (!preg_match('#^/roll/((?:api|reader)/.*)$#', $path, $m) && !preg_match('#^/(reader/.*)$#', $path, $m)) return false;
$_GET['_path'] = $m[1];
$_SERVER['SCRIPT_NAME'] = '/roll/api.php';
require $_SERVER['DOCUMENT_ROOT'] . '/roll/api.php';
