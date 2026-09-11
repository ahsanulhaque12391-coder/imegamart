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

// Flip to true (here or define it in config.local.php) only AFTER the frontend
// sends X-CSRF-Token on every POST/PUT/DELETE. While false, CSRF is not enforced.
if (!defined('CSRF_ENFORCE')) {
    define('CSRF_ENFORCE', false);
}

const IM_ADMIN_COOKIE = 'im_admin_token';
const IM_CUSTOMER_COOKIE = 'im_customer_token';
const IM_CSRF_COOKIE = 'im_csrf';

function cookieIsSecure(): bool {
    return (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || ((int)($_SERVER['SERVER_PORT'] ?? 0) === 443);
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

// ── Admin session cookie + CSRF token ──
function setAdminAuthCookie(string $token): void {
    setSessionCookie(IM_ADMIN_COOKIE, $token, 60 * 60 * 24, true);        // 24h, httpOnly
    $csrf = bin2hex(random_bytes(16));
    cacheSet('csrf:' . $token, $csrf, 60 * 60 * 24);
    setSessionCookie(IM_CSRF_COOKIE, $csrf, 60 * 60 * 24, false);         // readable by SPA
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
    $expected = cacheGet('csrf:' . $token);
    return is_string($expected) && hash_equals($expected, (string)$sent);
}
