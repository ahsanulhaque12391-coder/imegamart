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

/**
 * Search engines and speed tests run the page too, and are no customers either. Google's speed test
 * calls itself a "moto g power (2022)": real phones have not sent a model name since Chrome 110.
 * (Cubot is a make of phone.)
 */
function isRobot(): bool
{
    return preg_match('/(?<!cu)bot\b|crawler|spider|lighthouse|headlesschrome|gtmetrix|\bptst\b|google-inspectiontool|moto g power \(2022\)/i', (string) ($_SERVER['HTTP_USER_AGENT'] ?? '')) === 1;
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
