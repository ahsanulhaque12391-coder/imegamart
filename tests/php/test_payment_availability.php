<?php
/**
 * The server-side payment availability rule (utils/payment_availability.php),
 * the same rule the checkout shows. Test database only.
 */

require_once __DIR__ . '/../../public/api/utils/payment_availability.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('payment availability: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);
$pdo->exec('DROP TABLE IF EXISTS payment_settings');

$paBranding = static function (array $payment) use ($pdo): void {
    $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('site_branding', ?)
                   ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")->execute([json_encode(['payment' => $payment])]);
};
$paAvail = static fn (string $m, bool $gw = false): string => ($r = paymentMethodAvailability($pdo, $m, $gw))['ok'] ? 'ok' : $r['reason'];

T::group('payment availability: receiving numbers');
T::same('ok', $paAvail('cod'), 'COD needs nothing (no payment_settings table yet)');
T::same('no_number', $paAvail('upay'), 'a wallet without a saved number is unavailable');
$paBranding(['paymentNumber' => '01711122233', 'bkashNumber' => '', 'nagadNumber' => '', 'rocketNumber' => '', 'upayNumber' => '01812345670']);
T::same('ok', $paAvail('upay'), 'upay with its number is available');
T::same('ok', $paAvail('bkash'), 'bKash falls back to the legacy shared number, like the storefront');
T::same('ok', $paAvail('nagad'), 'Nagad falls back to the legacy shared number, like the storefront');
T::same('no_number', $paAvail('rocket'), 'Rocket has no legacy fallback');
T::same('unknown', $paAvail('card'), 'an unknown method is refused');

T::group('payment availability: admin switches and the bKash gateway');
$pdo->exec("CREATE TABLE payment_settings (id INT AUTO_INCREMENT PRIMARY KEY, gateway_name VARCHAR(50) UNIQUE NOT NULL,
    credentials TEXT, is_enabled TINYINT(1) DEFAULT 0, payment_type VARCHAR(20) DEFAULT 'number')");
$pdo->exec("INSERT INTO payment_settings (gateway_name, is_enabled, payment_type) VALUES
    ('nagad', 0, 'number'), ('cod', 0, 'number'), ('bkash', 1, 'merchant'), ('upay', 1, 'number')");
T::same('disabled', $paAvail('nagad'), 'a switched-off wallet is unavailable even with a number');
T::same('disabled', $paAvail('cod'), 'switched-off COD is unavailable');
T::same('gateway_only', $paAvail('bkash'), 'bKash in merchant mode does not also take Send Money');
T::same('ok', $paAvail('bkash', true), 'bKash in merchant mode takes gateway orders');
T::same('ok', $paAvail('upay'), 'an enabled row plus a number is available');
$pdo->exec("UPDATE payment_settings SET payment_type = 'number' WHERE gateway_name = 'bkash'");
T::same('gateway_off', $paAvail('bkash', true), 'gateway mode is refused when bKash is Send Money only');
T::same('ok', $paAvail('bkash'), 'bKash Send Money works when switched on with a number');

$pdo->exec('DROP TABLE IF EXISTS payment_settings');
