<?php
/**
 * Telegram webhook for the order buttons (utils/telegram_actions.php).
 *
 * Registered per bot by `php bin/telegram_setup.php actions-on ALIAS`, as
 * /api/telegram/webhook.php?bot=ALIAS with that bot's secret token. A call
 * without the matching X-Telegram-Bot-Api-Secret-Token header is refused, so
 * nobody but Telegram can press a button here.
 */

require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/telegram_actions.php';

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

function telegramWebhookRespond(int $status, bool $finish = false): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    $body = json_encode(['ok' => $status < 300]);
    header('Content-Length: ' . strlen($body));
    header('Connection: close');
    echo $body;
    if (!$finish) {
        exit;
    }
    // Hand the connection back, then keep running (same as the PayPulse webhook).
    ignore_user_abort(true);
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
        return;
    }
    while (ob_get_level() > 0) {
        ob_end_flush();
    }
    flush();
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    telegramWebhookRespond(405);
}
$alias = (string) ($_GET['bot'] ?? '');
$secret = preg_match(TELEGRAM_ALIAS_PATTERN, $alias) ? telegramWebhookSecret($alias) : null;
$given = (string) ($_SERVER['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN'] ?? '');
if ($secret === null || $given === '' || !hash_equals($secret, $given)) {
    telegramWebhookRespond(403);
}

$update = json_decode((string) file_get_contents('php://input', false, null, 0, 65536), true);
$callback = is_array($update) && is_array($update['callback_query'] ?? null) ? $update['callback_query'] : null;
if ($callback === null) {
    telegramWebhookRespond(200); // only callback_query is subscribed; anything else is ignored
}

$pdo = getDB();
try {
    $result = telegramHandleCallback($pdo, $alias, $callback);
} catch (Throwable $e) {
    // 200 anyway: a Telegram retry of the same tap cannot help.
    serverLog('Telegram webhook failed: ' . telegramRedact($e->getMessage()), 'ERROR');
    telegramWebhookRespond(200);
}

telegramWebhookRespond(200, true);
if ($result['after'] === 'confirmed') {
    // Lead update, the "order confirmed" alert and the Purchase, as on the admin page.
    telegramOrderConfirmed($pdo, $result['orderId']);
}
