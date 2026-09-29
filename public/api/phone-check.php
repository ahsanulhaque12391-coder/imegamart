<?php
/**
 * Public phone preflight — a usability aid ONLY.
 *
 * This endpoint never sends SMS, never initiates payment, never creates an
 * order and never calls a courier. orders.php re-decides everything anyway, so
 * a client that skips or fakes this call gains nothing.
 *
 * The response deliberately does not distinguish "blacklisted" from "matched a
 * pattern": blacklist membership and private reasons must not leak to the
 * public. Both return the same `blocked` verdict and the same Bangla message.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/utils/phone.php';
require_once __DIR__ . '/utils/order_guard.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    logAndError('Only POST allowed', 405);
}

// Cheap enough to be generous, tight enough to stop enumeration of the list.
rateLimit('phone_check_public', 30, 300);

$data = getInput();
$raw = (string) ($data['phone'] ?? '');
if (strlen($raw) > 40) {
    $raw = substr($raw, 0, 40);
}

$canonical = bdPhoneCanonicalize($raw);
if (!$canonical['ok']) {
    jsonResponse([
        'success' => true,
        'verdict' => 'invalid',
        'message' => bdPhoneFormatMessage(),
    ]);
}

$pdo = getDB();
$config = guardConfig($pdo);

// Same public verdict for both, so the response cannot be used to probe the
// blacklist. No reason code is returned.
$blocked = guardIsBlacklisted($pdo, $canonical['local'])
    || (!guardIsAllowlisted($pdo, $canonical['local'])
        && bdPhoneSuspiciousPattern($canonical['local'], $config) !== '');

if ($blocked) {
    jsonResponse([
        'success' => true,
        'verdict' => 'blocked',
        'message' => bdPhoneSuspiciousMessage(),
    ]);
}

jsonResponse([
    'success' => true,
    'verdict' => 'ok',
    // A valid format never means the SIM is active or belongs to the buyer.
    'message' => '',
]);
