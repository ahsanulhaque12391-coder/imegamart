<?php
/**
 * Admin entry-path resolver.
 *
 * The admin path lives in ADMIN_LOGIN_PATH in the private .env. It is NOT in
 * the storefront bundle, public settings, sitemap, robots.txt or any analytics
 * payload — which is the whole point, since today the literal "/loginto@dmin"
 * ships inside the main JS chunk every visitor downloads.
 *
 * The client asks "is the path I am already on the admin entry?" and gets a
 * yes/no. It never asks "what is the admin path?", so this endpoint cannot be
 * used to read the secret — only to confirm a full guess, which is exactly the
 * strength of the URL itself.
 *
 * To be explicit: a secret URL is defence against casual discovery and nothing
 * more. Every admin API enforces authentication and role checks independently,
 * and knowing this path grants no access on its own.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/utils/env.php';
require_once __DIR__ . '/middleware/rate_limit.php';

// Admin surfaces must never be indexed or cached anywhere.
header('X-Robots-Tag: noindex, nofollow, noarchive, nosnippet');
header('Cache-Control: no-store, no-cache, must-revalidate, private');
header('Pragma: no-cache');
header('Referrer-Policy: no-referrer');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(404);
    echo json_encode(['match' => false]);
    exit;
}

// Bound brute force. Only WRONG guesses count (see below), but a client that
// is locked out is refused here, before anything is compared, so a lockout
// cannot be walked around by guessing the right path. Counting every probe,
// as before, locked the real admin out after ~20 page loads in five minutes.
$probeFile = rateLimitFilePath('admin_entry_probe');
$probeState = is_file($probeFile) ? json_decode((string) @file_get_contents($probeFile), true) : null;
if (is_array($probeState) && (int) ($probeState['blocked_until'] ?? 0) > time()) {
    rateLimit('admin_entry_probe', 20, 300); // answers 429 with Retry-After
}

/**
 * Normalise a path for comparison: leading slash, no trailing slash, no query,
 * no traversal. Returns '' when the input cannot be a valid entry path.
 */
function adminEntryNormalize(string $path): string
{
    $path = trim($path);
    if ($path === '' || strlen($path) > 120) {
        return '';
    }
    // Strip any query/fragment a caller might have included.
    $path = preg_replace('/[?#].*$/', '', $path) ?? '';
    if (strpos($path, '..') !== false || strpos($path, "\0") !== false) {
        return '';
    }
    if ($path[0] !== '/') {
        $path = '/' . $path;
    }
    $path = rtrim($path, '/');
    if ($path === '') {
        return '';
    }
    // Only characters that can appear in a routable slug.
    if (!preg_match('#^/[A-Za-z0-9@._~/-]{1,119}$#', $path)) {
        return '';
    }
    return $path;
}

$configured = adminEntryNormalize((string) envGet('ADMIN_LOGIN_PATH', ''));
if ($configured === '') {
    // Not configured yet: no admin entry exists at any URL.
    serverLog('admin-entry probe while ADMIN_LOGIN_PATH is unset', 'INFO');
    http_response_code(404);
    echo json_encode(['match' => false]);
    exit;
}

$data = getInput();
$candidate = adminEntryNormalize((string) ($data['path'] ?? ''));

// The admin SPA lives under <entry>/... so accept the entry and its subpaths.
$isMatch = false;
if ($candidate !== '') {
    $isMatch = hash_equals($configured, $candidate)
        || strncmp($candidate, $configured . '/', strlen($configured) + 1) === 0;
}

if (!$isMatch) {
    // Only a wrong guess counts toward the lockout.
    rateLimit('admin_entry_probe', 20, 300);
    // A normal 404, identical to any unknown URL. Old predictable entry paths
    // land here and are NOT redirected to the new one.
    http_response_code(404);
    echo json_encode(['match' => false]);
    exit;
}

// Confirmed. Return the base path so the SPA router can mount its admin routes.
// This is only ever sent to a caller that already knew the full path.
echo json_encode(['match' => true, 'base' => $configured]);
