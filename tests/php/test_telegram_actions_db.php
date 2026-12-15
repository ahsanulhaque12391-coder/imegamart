<?php
/**
 * Confirm / Cancel buttons on the Telegram new-order alert, against a real
 * MySQL test database with a mock Telegram transport (no network, no real bot).
 */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/order_workflow.php';
require_once __DIR__ . '/../../public/api/utils/telegram_schema.php';
require_once __DIR__ . '/../../public/api/utils/checkout_leads.php';
require_once __DIR__ . '/../../public/api/utils/telegram_actions.php';
require_once __DIR__ . '/../../public/api/utils/server_tracking.php';

if (!function_exists('sanitize')) {
    // config.php's sanitize(), which orderApplyChange() uses; config.php itself sends headers.
    function sanitize(string $value, int $maxLen = 500): string
    {
        return mb_substr(htmlspecialchars(strip_tags(trim($value)), ENT_QUOTES | ENT_HTML5, 'UTF-8'), 0, $maxLen);
    }
}

$pdo = testDb();
if ($pdo === null) {
    T::group('telegram/actions: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);
orderWorkflowSchema($pdo);
foreach (['telegram_deliveries', 'telegram_events', 'telegram_rate_limits', 'telegram_destinations', 'telegram_bots',
    'checkout_attempts', 'order_timeline', 'purchase_events', 'purchase_event_dispatch', 'purchase_context'] as $table) {
    $pdo->exec("DROP TABLE IF EXISTS `$table`");
}
orderWorkflowSchema($pdo);
telegramSchemaApply($pdo);
$pdo->exec("INSERT INTO products (id, name, price, stock) VALUES (1, 'ডেস্ক ল্যাম্প', 1150, 10)");

// ── Mock Telegram ────────────────────────────────────────────────────────────
$tg = ['calls' => [], 'seq' => 500];
telegramTransport(static function (string $method, array $params, string $token) use (&$tg): array {
    $botId = explode(':', $token)[0];
    $tg['calls'][] = ['method' => $method, 'bot' => $botId] + $params;
    $ok = static fn ($result): array => ['http' => 200, 'body' => json_encode(['ok' => true, 'result' => $result]), 'sent' => true, 'error' => ''];
    if ($method === 'getMe') {
        return $ok(['id' => (int) $botId, 'is_bot' => true, 'username' => 'imm_orders_bot']);
    }
    if ($method === 'getChat') {
        $chat = (string) $params['chat_id'];
        return $ok($chat[0] === '-' ? ['id' => (int) $chat, 'type' => 'supergroup', 'title' => 'Team']
            : ['id' => (int) $chat, 'type' => 'private', 'first_name' => 'Owner']);
    }
    if ($method === 'sendMessage') {
        $tg['seq']++;
        return $ok(['message_id' => $tg['seq']]);
    }
    return $ok(true);
}, true);
$calls = static function (string $method) use (&$tg): array {
    return array_values(array_filter($tg['calls'], static fn ($c) => $c['method'] === $method));
};
$lastSend = static function (string $chat) use ($calls): ?array {
    $sends = array_values(array_filter($calls('sendMessage'), static fn ($c) => (string) $c['chat_id'] === $chat));
    return $sends ? $sends[count($sends) - 1] : null;
};

$env = [
    'TELEGRAM_ENABLED' => 'true',
    'TELEGRAM_BOT_ALIASES' => 'ORDERS',
    'TELEGRAM_BOT_ORDERS_TOKEN' => '3333333333:' . str_repeat('c', 35),
    'TELEGRAM_DESTINATION_ALIASES' => 'OWNER,TEAM',
    'TELEGRAM_DEST_OWNER_BOT_ALIAS' => 'ORDERS', 'TELEGRAM_DEST_OWNER_CHAT_ID' => '5550001',
    'TELEGRAM_DEST_TEAM_BOT_ALIAS' => 'ORDERS', 'TELEGRAM_DEST_TEAM_CHAT_ID' => '-1009999999999',
];
telegramEnvOverride($env, true);
telegramVerifyBots($pdo);
telegramVerifyDestinations($pdo);
telegramSaveDestination($pdo, 'OWNER', ['enabled' => true, 'subOrder' => true]);
telegramSaveDestination($pdo, 'TEAM', ['enabled' => true, 'subOrder' => true, 'allowOverlap' => true]);

$t0 = dbNow($pdo);
$clock = 0;
$mkOrder = static function (string $orderId) use ($pdo): void {
    $pdo->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, total, payment, status)
                   VALUES (?, 'রহিম উদ্দিন', '01712845630', 'ঢাকা', 'বাসা ১২', 1150, 60, 1210, 'cod', 'pending')")->execute([$orderId]);
    $id = (int) $pdo->lastInsertId();
    $pdo->prepare("INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total) VALUES (?, 1, 'ডেস্ক ল্যাম্প', '', 1, 1150, 1150)")->execute([$id]);
};
// Place an order and run the worker; returns the alert sent to each chat.
$alert = static function (string $orderId) use ($pdo, $mkOrder, $lastSend, $t0, &$clock): array {
    $mkOrder($orderId);
    telegramOrderPlaced($pdo, $orderId);
    $clock += 60;
    // Two passes, a few seconds apart: a chat takes one message per second.
    foreach ([0, 5] as $later) {
        $now = leadAt($t0, $clock + $later);
        foreach (telegramClaimBatch($pdo, 'w1', 50, $now) as $id) {
            telegramDispatchOne($pdo, $id, 'w1', $now);
        }
    }
    return ['owner' => $lastSend('5550001'), 'team' => $lastSend('-1009999999999')];
};
$tap = static function (string $data, array $msg, string $from = '5550001') use ($pdo): array {
    $chat = (string) $msg['chat_id'];
    return telegramHandleCallback($pdo, 'ORDERS', [
        'id' => 'cb' . mt_rand(), 'data' => $data,
        'from' => ['id' => (int) $from, 'first_name' => 'Owner'],
        'message' => ['message_id' => $msg['_id'], 'chat' => ['id' => (int) $chat, 'type' => $chat[0] === '-' ? 'supergroup' : 'private'],
            'text' => (string) $msg['text']],
    ]);
};
$withId = static function (?array $send, int $id): array {
    return ($send ?? ['chat_id' => '0', 'text' => '']) + ['_id' => $id];
};
$status = static function (string $orderId) use ($pdo): string {
    $s = $pdo->prepare('SELECT status FROM orders WHERE order_id = ?');
    $s->execute([$orderId]);
    return (string) $s->fetchColumn();
};
$purchases = static function (string $orderId) use ($pdo): int {
    try {
        $s = $pdo->prepare('SELECT COUNT(*) FROM purchase_events WHERE order_id = ?');
        $s->execute([$orderId]);
        return (int) $s->fetchColumn();
    } catch (PDOException $e) {
        return 0;
    }
};
$msgIdOf = static function (string $orderId, string $chat) use ($pdo): int {
    $s = $pdo->prepare("SELECT d.provider_message_id FROM telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
                         WHERE e.order_id = ? AND e.event_type = 'order_new' AND d.chat_id = ?");
    $s->execute([$orderId, $chat]);
    return (int) $s->fetchColumn();
};

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/actions: buttons appear only when switched on, and only where a tap can be allowed');
$off = $alert('IMTG0');
T::ok($off['owner'] !== null && !isset($off['owner']['reply_markup']), 'with the buttons off the alert has no buttons');
telegramActionsSetEnabled($pdo, 'ORDERS', true);
T::same(true, telegramActionsEnabledFor($pdo, 'ORDERS'), 'the switch is stored per bot');
$a1 = $alert('IMTG1');
T::same('oc:IMTG1', $a1['owner']['reply_markup']['inline_keyboard'][0][0]['callback_data'] ?? null, 'the private-chat alert carries Confirm');
T::same('ox:IMTG1', $a1['owner']['reply_markup']['inline_keyboard'][0][1]['callback_data'] ?? null, 'and Cancel');
T::ok(!isset($a1['team']['reply_markup']), 'a group gets no buttons while TELEGRAM_ACTION_USER_IDS is empty');
$m1 = $withId($a1['owner'], $msgIdOf('IMTG1', '5550001'));

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/actions: who and what may be tapped');
T::same('forbidden', $tap('oC:IMTG1', $m1, '999')['result'], 'someone other than the private chat owner is refused');
T::same('unknown_message', $tap('oC:IMTG1', ['_id' => 9999] + $m1)['result'], 'a message this site did not send is refused');
T::same('unknown_message', $tap('oC:IMTG0', $m1)['result'], 'another order id on this message is refused');
T::same('bad_data', $tap('zz', $m1)['result'], 'unknown button data is refused');
T::same('pending', $status('IMTG1'), 'none of those changed the order');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/actions: confirm takes two taps and sends the Purchase once');
$tg['calls'] = [];
T::same('asked', $tap('oc:IMTG1', $m1)['result'], 'the first tap only asks');
T::same('oC:IMTG1', $calls('editMessageReplyMarkup')[0]['reply_markup']['inline_keyboard'][0][0]['callback_data'] ?? null, 'and swaps in "Yes, confirm"');
T::same('pending', $status('IMTG1'), 'the order is still pending after the first tap');
$tg['calls'] = [];
$done = $tap('oC:IMTG1', $m1);
T::same(['confirmed', 'confirmed', 'IMTG1'], [$done['result'], $done['after'], $done['orderId']], 'the second tap confirms');
T::same('confirmed', $status('IMTG1'), 'the order is confirmed');
$edit = $calls('editMessageText')[0] ?? [];
T::ok(strpos((string) ($edit['text'] ?? ''), '✅ কনফার্ম করা হয়েছে — Owner') !== false, 'the alert now says who confirmed it');
T::same([], $edit['reply_markup']['inline_keyboard'] ?? null, 'and its buttons are gone');
T::same(1, count($calls('answerCallbackQuery')), 'the tap is answered');
$tl = $pdo->query("SELECT actor_id, actor_label, from_value, to_value FROM order_timeline WHERE order_id = 'IMTG1'")->fetch();
T::same([null, 'Telegram: Owner (5550001)', 'received', 'confirmed'], array_values($tl ?: []), 'the timeline records the Telegram user');
T::same(1, (int) $pdo->query("SELECT COUNT(*) FROM order_guard_audit WHERE action = 'order_update' AND target = 'IMTG1'")->fetchColumn(), 'and the audit log too');
telegramOrderConfirmed($pdo, 'IMTG1'); // what the webhook runs after answering Telegram
T::same(1, $purchases('IMTG1'), 'one Purchase is recorded');
$again = $tap('oC:IMTG1', $m1);
T::same(['refused', ''], [$again['result'], $again['after']], 'a repeated tap is refused and sends nothing more');
T::same(1, $purchases('IMTG1'), 'still one Purchase');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/actions: cancel, and an order already handled on the admin page');
$m2 = $withId($alert('IMTG2')['owner'], $msgIdOf('IMTG2', '5550001'));
T::same('asked', $tap('ox:IMTG2', $m2)['result'], 'Cancel asks first');
T::same('pending', $status('IMTG2'), 'nothing is cancelled by the first tap');
$c = $tap('oX:IMTG2', $m2);
T::same(['cancelled', ''], [$c['result'], $c['after']], 'the second tap cancels and triggers no Purchase');
T::same('cancelled', $status('IMTG2'), 'the order is cancelled');
T::same(0, $purchases('IMTG2'), 'no Purchase for a cancelled order');
$m3 = $withId($alert('IMTG3')['owner'], $msgIdOf('IMTG3', '5550001'));
$pdo->exec("UPDATE orders SET status = 'cancelled' WHERE order_id = 'IMTG3'");
$tg['calls'] = [];
T::same('refused', $tap('oC:IMTG3', $m3)['result'], 'an order cancelled on the admin page cannot be confirmed from its old alert');
T::ok(strpos((string) ($calls('editMessageText')[0]['text'] ?? ''), 'অর্ডারের অবস্থা এখন: বাতিল') !== false, 'the alert shows its current state instead');
T::same(0, $purchases('IMTG3'), 'and no Purchase is sent');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/actions: allowlist and switch-off');
telegramEnvOverride($env + ['TELEGRAM_ACTION_USER_IDS' => '777, 888'], true);
$a4 = $alert('IMTG4');
T::same('oc:IMTG4', $a4['team']['reply_markup']['inline_keyboard'][0][0]['callback_data'] ?? null, 'with an allowlist the group alert gets buttons');
$m4 = $withId($a4['team'], $msgIdOf('IMTG4', '-1009999999999'));
T::same('forbidden', $tap('oC:IMTG4', $m4, '5550001')['result'], 'a group member not on the list is refused');
T::same('confirmed', $tap('oC:IMTG4', $m4, '888')['result'], 'a listed user can confirm in the group');
$m5 = $withId($alert('IMTG5')['owner'], $msgIdOf('IMTG5', '5550001'));
T::same('forbidden', $tap('oC:IMTG5', $m5, '5550001')['result'], 'with a list, even the private chat owner must be on it');
telegramActionsSetEnabled($pdo, 'ORDERS', false);
T::same('disabled', $tap('oC:IMTG5', $m5, '777')['result'], 'once switched off, taps do nothing');
T::same('pending', $status('IMTG5'), 'and the order is untouched');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/actions: webhook secret');
$secret = telegramWebhookSecret('ORDERS');
T::ok(is_string($secret) && preg_match('/^[a-f0-9]{64}$/', $secret) === 1, 'the secret is 64 hex characters (Telegram allows A-Z a-z 0-9 _ -)');
T::same(null, telegramWebhookSecret('NOBOT'), 'an unknown bot has no secret');
telegramEnvOverride(['TELEGRAM_BOT_ORDERS_TOKEN' => '3333333333:' . str_repeat('d', 35)] + $env, true);
T::ok(telegramWebhookSecret('ORDERS') !== $secret, 'a rotated token changes the secret');

telegramEnvOverride(null, true);
telegramTransport(null, true);
