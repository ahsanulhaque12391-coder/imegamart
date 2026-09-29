<?php
/**
 * Whether a payment method can take an order right now — the same rule the
 * checkout uses to show a method as available (src/lib/paymentMethods.ts,
 * paymentOptions). Enforced in orders.php so a hidden or unconfigured method
 * cannot be used by calling the API directly, and is never routed through
 * another provider's flow.
 *
 *  - The method's payment_settings row switched off by an admin → unavailable.
 *    A method with no row keeps the historical default: on.
 *  - A Send Money wallet needs the shop's receiving number (Settings → Payment).
 *  - bKash with its merchant gateway on is paid on bKash's own page; Send Money
 *    is then not offered for bKash. The gateway itself is also checked by
 *    bkashGatewayEnabled() in orders.php.
 * No credential is read here.
 */

/** Receiving numbers saved in Settings → Payment (site_settings.site_branding). */
function paymentReceivingNumbers(PDO $pdo): array
{
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'site_branding' LIMIT 1");
        $stmt->execute();
        $raw = $stmt->fetchColumn();
    } catch (PDOException $e) {
        return [];
    }
    $branding = is_string($raw) ? json_decode($raw, true) : null;
    $payment = is_array($branding['payment'] ?? null) ? $branding['payment'] : [];
    $legacy = trim((string) ($payment['paymentNumber'] ?? ''));
    $numbers = [];
    foreach (['bkash', 'nagad', 'rocket', 'upay'] as $method) {
        $numbers[$method] = trim((string) ($payment[$method . 'Number'] ?? ''));
    }
    // Older installs kept one shared number for bKash and Nagad (same migration as the storefront).
    foreach (['bkash', 'nagad'] as $method) {
        if ($numbers[$method] === '' && $legacy !== '') {
            $numbers[$method] = $legacy;
        }
    }
    return $numbers;
}

/**
 * @return array{ok: bool, reason: string}  reason: '', 'unknown', 'disabled', 'no_number', 'gateway_only', 'gateway_off'
 */
function paymentMethodAvailability(PDO $pdo, string $method, bool $gatewayMode = false): array
{
    $allowed = defined('ALLOWED_PAYMENT_METHODS') ? ALLOWED_PAYMENT_METHODS : ['cod', 'bkash', 'nagad', 'rocket', 'upay'];
    if (!in_array($method, $allowed, true)) {
        return ['ok' => false, 'reason' => 'unknown'];
    }

    $row = null;
    try {
        $stmt = $pdo->prepare('SELECT is_enabled, payment_type FROM payment_settings WHERE gateway_name = ? ORDER BY id DESC LIMIT 1');
        $stmt->execute([$method]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    } catch (PDOException $e) {
        $row = null; // no table yet: every method keeps the default (on)
    }
    if ($row !== null && !(int) $row['is_enabled']) {
        return ['ok' => false, 'reason' => 'disabled'];
    }
    if ($method === 'cod') {
        return ['ok' => true, 'reason' => ''];
    }

    $merchant = $row !== null && (string) $row['payment_type'] === 'merchant';
    if ($gatewayMode) {
        return ($method === 'bkash' && $merchant) ? ['ok' => true, 'reason' => ''] : ['ok' => false, 'reason' => 'gateway_off'];
    }
    if ($method === 'bkash' && $merchant) {
        return ['ok' => false, 'reason' => 'gateway_only'];
    }
    $numbers = paymentReceivingNumbers($pdo);
    if (($numbers[$method] ?? '') === '') {
        return ['ok' => false, 'reason' => 'no_number'];
    }
    return ['ok' => true, 'reason' => ''];
}
