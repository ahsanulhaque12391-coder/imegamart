<?php
/**
 * Database and site constants for every entry point that talks to MySQL
 * (config.php, sitemap.php).
 *
 * Source order:
 *   1. The private .env kept OUTSIDE the web root (see utils/env.php):
 *      DB_HOST, DB_NAME, DB_USER, DB_PASS, SETUP_KEY; SITE_DOMAIN is APP_URL.
 *   2. A legacy api/config.local.php, for an installation that still has one.
 *      It only fills what the .env left unset (it uses if (!defined()) guards).
 *
 * Nothing is invented: when the database is not configured, dbConfigured()
 * says so and callers answer with a setup error instead of connecting with
 * placeholder credentials.
 */

// Web requests never print PHP errors or stack traces; they go to the log.
if (PHP_SAPI !== 'cli') {
    ini_set('display_errors', '0');
}

require_once __DIR__ . '/env.php';

foreach (['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASS', 'SETUP_KEY'] as $dbConfigKey) {
    $dbConfigValue = envGet($dbConfigKey);
    if ($dbConfigValue !== null && !defined($dbConfigKey)) {
        define($dbConfigKey, $dbConfigValue);
    }
}
$dbConfigAppUrl = envGet('APP_URL');
if ($dbConfigAppUrl !== null && !defined('SITE_DOMAIN')) {
    define('SITE_DOMAIN', rtrim($dbConfigAppUrl, '/'));
}
unset($dbConfigKey, $dbConfigValue, $dbConfigAppUrl);

$dbConfigLegacy = dirname(__DIR__) . '/config.local.php';
if (is_file($dbConfigLegacy)) {
    require_once $dbConfigLegacy;
}
unset($dbConfigLegacy);

if (!defined('DB_HOST')) {
    define('DB_HOST', 'localhost');
}
if (!defined('DB_PASS')) {
    define('DB_PASS', '');
}
if (!defined('SITE_DOMAIN')) {
    define('SITE_DOMAIN', '*');
}
if (!defined('SETUP_KEY')) {
    define('SETUP_KEY', '');
}

/** True once a database name and user have been configured somewhere. */
function dbConfigured(): bool
{
    return defined('DB_NAME') && (string) DB_NAME !== ''
        && defined('DB_USER') && (string) DB_USER !== '';
}
