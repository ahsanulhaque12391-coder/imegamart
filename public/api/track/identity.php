<?php
/**
 * First-party advertising identifiers, set by the SERVER.
 *
 * Why this file exists
 * -------------------
 * The browser used to write `_imm_uid` (365 days), `_fbc` and `_ttclid`
 * (90 days) with document.cookie. On iOS and macOS Safari that does not last:
 * WebKit's Intelligent Tracking Prevention caps the lifetime of any cookie
 * written by script to SEVEN DAYS. So an iPhone customer who clicked an ad and
 * came back a fortnight later arrived with no click id at all, and the sale was
 * attributed to nobody.
 *
 * A cookie set by the server in a Set-Cookie response header is not capped that
 * way. Same cookie, same domain, same value — written from here instead of from
 * JavaScript, and it survives the full window on every browser.
 *
 * What it sets
 * ------------
 *   _imm_uid  365d  our own visitor id, used as external_id for CAPI matching
 *   _fbc       90d  Meta click id, built from ?fbclid= on the landing page
 *   _fbp       90d  Meta browser id. Generated here when absent so a visitor
 *                   who never accepted cookies (so fbevents.js never loaded)
 *                   still has a stable id for server-side matching. The pixel
 *                   reuses an existing _fbp rather than minting its own, so
 *                   the two agree when it does load.
 *   _ttclid    90d  TikTok click id, from ?ttclid=
 *
 * None are HttpOnly: the browser still reads them when it builds a CAPI
 * payload, and they are advertising ids rather than credentials.
 *
 * This endpoint writes nothing to the database and reads no personal data. It
 * is called once per page load with whatever click ids are in the URL.
 */

require_once __DIR__ . '/../config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
    exit;
}

const IDENTITY_UID_DAYS = 365;
const IDENTITY_CLICK_DAYS = 90;

/** A click id is an opaque provider token; keep it strictly to safe characters. */
function identitySafeClickId(?string $value): string
{
    $value = trim((string) $value);
    if ($value === '' || strlen($value) > 400) {
        return '';
    }
    return preg_match('/^[A-Za-z0-9._\-]+$/', $value) === 1 ? $value : '';
}

function identityCookieSecure(): bool
{
    return (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || ((int) ($_SERVER['SERVER_PORT'] ?? 0) === 443);
}

/**
 * SameSite=Lax, not Strict: a visitor arriving from a Facebook or TikTok ad is
 * a cross-site navigation, and Strict would withhold the cookie on exactly the
 * request that matters most.
 */
function identitySetCookie(string $name, string $value, int $days): void
{
    if (headers_sent()) {
        return;
    }
    setcookie($name, $value, [
        'expires'  => time() + ($days * 86400),
        'path'     => '/',
        'secure'   => identityCookieSecure(),
        'httponly' => false,
        'samesite' => 'Lax',
    ]);
}

/** ".immbd.com" for immbd.com / www.immbd.com; '' on localhost or an IP (host-only then). */
function identityCookieDomain(): string
{
    $host = strtolower((string) preg_replace('/:\d+$/', '', (string) ($_SERVER['HTTP_HOST'] ?? '')));
    if ($host === '' || $host === 'localhost' || filter_var($host, FILTER_VALIDATE_IP)) {
        return '';
    }
    $labels = explode('.', $host);
    return count($labels) >= 2 ? '.' . implode('.', array_slice($labels, -2)) : '';
}

/**
 * The Meta pixel writes _fbc/_fbp on Domain=.immbd.com while this file used
 * to write host-only copies, so every request carried two of each and PHP
 * read whichever the browser listed first. Now the domain cookie is the only
 * copy: same value re-set there, and the stale host-only one expired.
 */
function identitySetSharedCookie(string $name, string $value, int $days): void
{
    $domain = identityCookieDomain();
    if ($domain === '' || headers_sent()) {
        identitySetCookie($name, $value, $days);
        return;
    }
    setcookie($name, '', ['expires' => time() - 86400, 'path' => '/', 'secure' => identityCookieSecure(), 'httponly' => false, 'samesite' => 'Lax']);
    setcookie($name, $value, [
        'expires'  => time() + ($days * 86400),
        'path'     => '/',
        'domain'   => $domain,
        'secure'   => identityCookieSecure(),
        'httponly' => false,
        'samesite' => 'Lax',
    ]);
}

$input = json_decode(file_get_contents('php://input') ?: '{}', true);
if (!is_array($input)) {
    $input = [];
}

$out = [];

// ── _imm_uid — our own visitor id ────────────────────────────────────────────
$uid = (string) ($_COOKIE['_imm_uid'] ?? '');
if ($uid === '' || !preg_match('/^[A-Za-z0-9._\-]{8,64}$/', $uid)) {
    $uid = base_convert((string) time(), 10, 36) . '.' . bin2hex(random_bytes(6));
}
// Re-set every time so the 365 days roll forward for a returning visitor.
identitySetCookie('_imm_uid', $uid, IDENTITY_UID_DAYS);
$out['fpcId'] = $uid;

// ── _fbc — Meta click id ─────────────────────────────────────────────────────
$fbclid = identitySafeClickId($input['fbclid'] ?? '');
$existingFbc = (string) ($_COOKIE['_fbc'] ?? '');
if ($fbclid !== '') {
    // A fresh click always wins: the customer clicked a NEW ad, and attributing
    // the sale to the older one would credit the wrong campaign.
    $fbc = 'fb.1.' . (time() * 1000) . '.' . $fbclid;
    identitySetSharedCookie('_fbc', $fbc, IDENTITY_CLICK_DAYS);
    $out['fbc'] = $fbc;
} elseif ($existingFbc !== '') {
    identitySetSharedCookie('_fbc', $existingFbc, IDENTITY_CLICK_DAYS);
    $out['fbc'] = $existingFbc;
}

// ── _fbp — Meta browser id ───────────────────────────────────────────────────
$fbp = (string) ($_COOKIE['_fbp'] ?? '');
if ($fbp === '' || !preg_match('/^fb\.1\.\d+\.\d+$/', $fbp)) {
    // The shape fbevents.js uses: fb.<subdomainIndex>.<creationMs>.<random>.
    $fbp = 'fb.1.' . (time() * 1000) . '.' . random_int(1000000000, 9999999999);
}
identitySetSharedCookie('_fbp', $fbp, IDENTITY_CLICK_DAYS);
$out['fbp'] = $fbp;

// ── _ttclid — TikTok click id ────────────────────────────────────────────────
$ttclid = identitySafeClickId($input['ttclid'] ?? '');
$existingTtclid = (string) ($_COOKIE['_ttclid'] ?? '');
if ($ttclid !== '') {
    identitySetCookie('_ttclid', $ttclid, IDENTITY_CLICK_DAYS);
    $out['ttclid'] = $ttclid;
} elseif ($existingTtclid !== '') {
    identitySetCookie('_ttclid', $existingTtclid, IDENTITY_CLICK_DAYS);
    $out['ttclid'] = $existingTtclid;
}

echo json_encode(['success' => true] + $out);
