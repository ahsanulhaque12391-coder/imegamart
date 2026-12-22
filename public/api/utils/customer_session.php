<?php
/**
 * The signed-in customer, shared by customer-auth.php and track-order.php.
 * A session exists only after the code sent by SMS was entered, so its phone
 * number is proven to belong to this visitor.
 */
require_once __DIR__ . '/cookies.php';

/** Live session for this request, or null. $data is the request body, which may carry the token itself. */
function customerSession(PDO $pdo, array $data = []): ?array
{
    $token = (string) ($data['token'] ?? '');
    if ($token === '') $token = (string) getCookieToken(IM_CUSTOMER_COOKIE); // C1: cookie fallback
    if (strlen($token) !== 64) return null;

    $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
    $stmt->execute(["customer_token_$token"]);
    $row = $stmt->fetch();
    if (!$row) return null;

    $tokenData = json_decode((string) $row['setting_value'], true);
    $valid = is_array($tokenData)
        && ($tokenData['type'] ?? '') === 'customer'
        && strtotime((string) ($tokenData['expiry'] ?? '')) >= time()
        && preg_match('/^01[3-9]\d{8}$/', (string) ($tokenData['phone'] ?? ''));
    if (!$valid) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["customer_token_$token"]);
        return null;
    }
    return $tokenData;
}
