<?php
/**
 * C1 — httpOnly auth cookie + CSRF helpers (dual-mode migration).
 *
 * DUAL-MODE / NON-BREAKING: including this file and calling the setters changes
 * nothing about existing header/localStorage auth — it only ADDS cookies. The
 * server keeps accepting the Authorization: Bearer header, and CSRF enforcement
 * stays OFF until you flip CSRF_ENFORCE to true (see below) AFTER the frontend
 * is sending the X-CSRF-Token header.
 *
 * Cutover order (see docs/security-cookie-migration.md):
 *   1. Deploy this + the patched auth/middleware/customer-auth (safe; additive).
 *   2. Deploy the frontend that sends `credentials: 'include'` + X-CSRF-Token
 *      and stops storing tokens in localStorage.
 *   3. Set CSRF_ENFORCE = true (here or in config.local.php) and, once verified,
 *      remove the JSON `token` from the login responses.
 */

require_once __DIR__ . '/../middleware/cache.php';
require_once __DIR__ . '/staff_browser.php';

// On since 2026-10-16: authFetch sends X-CSRF-Token on every POST/PUT/DELETE.
// A config.local.php may still define it false to switch enforcement off.
if (!defined('CSRF_ENFORCE')) {
    define('CSRF_ENFORCE', true);
}

const IM_ADMIN_COOKIE = 'im_admin_token';
/** Admin session: max 5 hours continuous from login, then auto-logout. No sliding renewal. */
const IM_ADMIN_SESSION_SECONDS = 60 * 60 * 5;
const IM_CUSTOMER_COOKIE = 'im_customer_token';
const IM_CSRF_COOKIE = 'im_csrf';

function cookieIsSecure(): bool {
    return (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || ((int)($_SERVER['SERVER_PORT'] ?? 0) === 443);
}

/** ".immbd.com" for immbd.com, www. and the admin's address; '' on localhost or an IP (host-only then). */
function cookieDomain(): string {
    $host = strtolower((string) preg_replace('/:\d+$/', '', (string) ($_SERVER['HTTP_HOST'] ?? '')));
    if ($host === '' || $host === 'localhost' || filter_var($host, FILTER_VALIDATE_IP)) {
        return '';
    }
    $labels = explode('.', $host);
    return count($labels) >= 2 ? '.' . implode('.', array_slice($labels, -2)) : '';
}

/**
 * A cookie the page may read, one copy for every address of the shop. The host-only copy that
 * earlier versions left is expired: a browser sends both, and PHP reads whichever comes first.
 */
function setSharedCookie(string $name, string $value, int $days): void {
    if (headers_sent()) {
        return;
    }
    $flags = ['path' => '/', 'secure' => cookieIsSecure(), 'httponly' => false, 'samesite' => 'Lax'];
    $domain = cookieDomain();
    if ($domain !== '') {
        setcookie($name, '', ['expires' => time() - 86400] + $flags);
        $flags['domain'] = $domain;
    }
    setcookie($name, $value, ['expires' => time() + $days * 86400] + $flags);
}

/** Set (or, with maxAge <= 0, clear) a session cookie with hardened flags. */
function setSessionCookie(string $name, string $value, int $maxAgeSeconds, bool $httpOnly): void {
    if (headers_sent()) {
        return; // never fatal — just skip if output already started
    }
    setcookie($name, $value, [
        'expires'  => $maxAgeSeconds > 0 ? time() + $maxAgeSeconds : time() - 3600,
        'path'     => '/',
        'secure'   => cookieIsSecure(),
        'httponly' => $httpOnly,
        'samesite' => 'Strict',
    ]);
}

/**
 * The CSRF token for a session, derived from the session token with a server
 * key. Stateless on purpose: a cleared cache or temp folder must not lock an
 * admin out of every save.
 */
function csrfForToken(string $token): string {
    $key = hash('sha256', (defined('DB_PASS') ? DB_PASS : '') . ':' . (defined('DB_NAME') ? DB_NAME : '') . ':csrf', true);
    return hash_hmac('sha256', $token, $key);
}

// ── Admin session cookie + CSRF token ──
function setAdminAuthCookie(string $token, ?int $seconds = null): void {
    $seconds = max(1, min(IM_ADMIN_SESSION_SECONDS, $seconds ?? IM_ADMIN_SESSION_SECONDS));
    setSessionCookie(IM_ADMIN_COOKIE, $token, $seconds, true);        // max 5h, httpOnly
    setSessionCookie(IM_CSRF_COOKIE, csrfForToken($token), $seconds, false); // readable by SPA
    markStaffBrowser();
}

/**
 * No sliding renewal: a session dies at most 5 hours after login, however
 * actively the panel is used. The only adjustment is clamping a legacy
 * session issued under the old 30-day rule down to 5 hours from its first
 * use after this change, so no pre-existing session outlives the new cap.
 * Returns the (possibly clamped) expiry string.
 */
function renewAdminSessionIfNeeded(PDO $pdo, string $token, array $tokenData): string {
    $expiry = (string) ($tokenData['expiry'] ?? '');
    $remaining = strtotime($expiry) - time();
    if ($remaining <= IM_ADMIN_SESSION_SECONDS) {
        return $expiry; // includes already-expired; caller rejects those
    }
    $newExpiry = date('Y-m-d H:i:s', time() + IM_ADMIN_SESSION_SECONDS);
    $tokenData['expiry'] = $newExpiry;
    $json = json_encode($tokenData);
    $pdo->prepare("UPDATE site_settings SET setting_value = ? WHERE setting_key = ?")
        ->execute([$json, "auth_token_$token"]);
    setAdminAuthCookie($token, IM_ADMIN_SESSION_SECONDS);
    return $newExpiry;
}

function clearAdminAuthCookie(): void {
    setSessionCookie(IM_ADMIN_COOKIE, '', 0, true);
    setSessionCookie(IM_CSRF_COOKIE, '', 0, false);
}

// ── Customer session cookie ──
function setCustomerAuthCookie(string $token): void {
    setSessionCookie(IM_CUSTOMER_COOKIE, $token, 60 * 60 * 24 * 30, true); // 30d, httpOnly
}

function clearCustomerAuthCookie(): void {
    setSessionCookie(IM_CUSTOMER_COOKIE, '', 0, true);
}

/** Read a 64-char token from a cookie, or '' if absent/invalid. */
function getCookieToken(string $name): string {
    $t = $_COOKIE[$name] ?? '';
    return (is_string($t) && strlen($t) === 64) ? $t : '';
}

/**
 * CSRF check for state-changing requests. Returns true (allow) unless
 * CSRF_ENFORCE is on AND the method mutates AND the header is missing/mismatched.
 */
function verifyCsrfForToken(string $token): bool {
    if (!CSRF_ENFORCE) {
        return true;
    }
    // Only cookie-carried sessions are CSRF-exposed; header (Bearer) clients such
    // as the backup cron are immune (a browser can't set an Authorization header
    // cross-site), so don't require a CSRF token from them.
    if (($_COOKIE[IM_ADMIN_COOKIE] ?? '') === '') {
        return true;
    }
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if (!in_array($method, ['POST', 'PUT', 'DELETE', 'PATCH'], true)) {
        return true;
    }
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if ($sent === '' || $token === '') {
        return false;
    }
    if (hash_equals(csrfForToken($token), (string) $sent)) {
        return true;
    }
    // Sessions opened before the stateless token kept a random one in the cache.
    $legacy = cacheGet('csrf:' . $token);
    return is_string($legacy) && hash_equals($legacy, (string) $sent);
}
