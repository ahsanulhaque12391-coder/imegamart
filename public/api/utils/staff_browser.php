<?php
/**
 * The shop's own browsers. An admin's sign-in leaves a cookie, and from then on that browser's
 * visits, admin pages and test orders reach no ad or analytics platform: index.html starts no tag
 * there and the relays in track/ forward nothing. Counted, they taught Meta and TikTok the shop
 * itself as the buyer (more than half of all PageViews, audit 2026-12-23).
 *
 * The value is a unix time: until then the browser is counted all the same, so that an admin can
 * test the tags (Admin -> Tracking). 1 is long past: not counted.
 */
const STAFF_BROWSER_COOKIE = '_imm_staff';

function isStaffBrowser(): bool
{
    $countedUntil = (string) ($_COOKIE[STAFF_BROWSER_COOKIE] ?? '');
    return ctype_digit($countedUntil) && (int) $countedUntil <= time();
}

/** At every admin sign-in and session check, so its year starts again. Readable by the page. */
function markStaffBrowser(): void
{
    $countedUntil = (string) ($_COOKIE[STAFF_BROWSER_COOKIE] ?? '');
    if (!headers_sent()) {
        setcookie(STAFF_BROWSER_COOKIE, ctype_digit($countedUntil) && (int) $countedUntil > time() ? $countedUntil : '1', [
            'expires' => time() + 365 * 86400, 'path' => '/', 'secure' => cookieIsSecure(), 'httponly' => false, 'samesite' => 'Lax',
        ]);
    }
}
