<?php
/**
 * Checkout leads + Telegram delivery against a real MySQL test database, with
 * a mock Telegram transport and an injected clock (no 15-minute waits, no
 * network, no real bot, synthetic names and numbers only).
 */

require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
require_once __DIR__ . '/../../public/api/utils/telegram_schema.php';
require_once __DIR__ . '/../../public/api/utils/checkout_leads.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('telegram/db: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);
foreach (['telegram_deliveries', 'telegram_events', 'telegram_rate_limits', 'telegram_destinations', 'telegram_bots', 'checkout_attempts'] as $tgTable) {
    $pdo->exec("DROP TABLE IF EXISTS `$tgTable`");
}
$tgSchema = array_merge(telegramSchemaApply($pdo), telegramSchemaApply($pdo));
T::group('telegram/db: schema');
T::same(0, count(array_filter($tgSchema, static fn ($r) => $r['status'] !== 'OK')), 'the additive schema applies twice without error');

$pdo->exec("INSERT INTO products (id, name, price, stock) VALUES (1, 'ডেস্ক ল্যাম্প', 1150, 10), (2, 'স্পিকার @promo https://x.test', 2000, 0)");

$t0 = dbNow($pdo);
$at = static fn (float $minutes): string => leadAt($t0, (int) round($minutes * 60));
$q = static function (string $sql, array $params = []) use ($pdo): array {
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return $stmt->fetchAll(PDO::FETCH_ASSOC);
};
$deliveriesFor = static fn (string $key): array => $q(
    'SELECT d.* FROM telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id WHERE e.event_key = ? ORDER BY d.id', [$key]);
$runWorker = static function (string $now, string $worker = 'w1', int $limit = 50) use ($pdo): array {
    $out = [];
    foreach (telegramClaimBatch($pdo, $worker, $limit, $now) as $id) {
        $out[$id] = telegramDispatchOne($pdo, $id, $worker, $now);
    }
    return $out;
};
$mkOrder = static function (string $orderId, string $phone) use ($pdo): void {
    $pdo->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, total, payment, status)
                   VALUES (?, 'রহিম উদ্দিন', ?, 'ঢাকা', 'গোপন ঠিকানা ১২৩', 2300, 2360, 'cod', 'pending')")->execute([$orderId, $phone]);
    $id = (int) $pdo->lastInsertId();
    $pdo->prepare("INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total) VALUES (?, 1, 'ডেস্ক ল্যাম্প', '', 2, 1150, 2300)")->execute([$id]);
};
$confirm = static function (string $orderId, string $now) use ($pdo): array {
    $pdo->prepare("UPDATE orders SET status = 'confirmed' WHERE order_id = ?")->execute([$orderId]);
    return leadOnOrderConfirmed($pdo, $orderId, $now);
};
$owner = static fn (int $n): string => leadOwnerHash(str_repeat((string) $n, 64));
$draft = static fn (array $over = []): array => array_merge([
    'name' => 'রহিম উদ্দিন', 'phone' => '01715839274', 'items' => [['productId' => 1, 'quantity' => 2, 'variant' => '']],
    'source' => 'cart', 'clientSeq' => 1,
], $over);

// ── Mock Telegram ────────────────────────────────────────────────────────────
$tg = ['calls' => [], 'mode' => [], 'seq' => 100];
telegramTransport(static function (string $method, array $params, string $token) use (&$tg): array {
    $botId = explode(':', $token)[0];
    $tg['calls'][] = ['method' => $method, 'bot' => $botId, 'chat' => (string) ($params['chat_id'] ?? ''),
        'thread' => $params['message_thread_id'] ?? null, 'text' => (string) ($params['text'] ?? ''), 'messageId' => $params['message_id'] ?? null];
    $ok = static fn ($result): array => ['http' => 200, 'body' => json_encode(['ok' => true, 'result' => $result]), 'sent' => true, 'error' => ''];
    $err = static fn (int $code, string $desc, array $extra = []): array => ['http' => $code,
        'body' => json_encode(array_merge(['ok' => false, 'error_code' => $code, 'description' => $desc], $extra)), 'sent' => true, 'error' => ''];
    if ($method === 'getMe') {
        $names = ['1111111111' => 'imega_mart_bot', '2222222222' => 'imm_leads_bot', '5555555555' => 'another_shop_bot'];
        return $ok(['id' => (int) $botId, 'is_bot' => true, 'username' => $names[$botId] ?? 'x_bot']);
    }
    if ($method === 'getChat') {
        $chat = (string) $params['chat_id'];
        if ($chat === '-1007777777777') {
            return $ok(['id' => (int) $chat, 'type' => 'channel', 'title' => 'Public']);
        }
        return $ok($chat[0] === '-' ? ['id' => (int) $chat, 'type' => 'supergroup', 'title' => 'Team', 'is_forum' => true]
            : ['id' => (int) $chat, 'type' => 'private', 'first_name' => 'Owner']);
    }
    switch ($tg['mode'][$botId . '|' . ($params['chat_id'] ?? '')] ?? 'ok') {
        case '429':
            return $err(429, 'Too Many Requests: retry after 7', ['parameters' => ['retry_after' => 7]]);
        case 'timeout':
            return ['http' => 0, 'body' => null, 'sent' => true, 'error' => 'curl 28: timed out https://api.telegram.org/bot' . $token . '/' . $method];
        case 'forbidden':
            return $err(403, 'Forbidden: bot was blocked by the user');
        case 'revoked':
            return $err(401, 'Unauthorized');
    }
    $tg['seq']++;
    return $ok(['message_id' => $tg['seq']]);
}, true);
$sendsTo = static function (string $bot, string $chat, string $needle = '') use (&$tg): int {
    return count(array_filter($tg['calls'], static fn ($c) => $c['method'] === 'sendMessage' && $c['bot'] === $bot
        && $c['chat'] === $chat && ($needle === '' || strpos($c['text'], $needle) !== false)));
};

$tokA = '1111111111:' . str_repeat('a', 35);
$tgEnv = [
    'TELEGRAM_ENABLED' => 'true',
    'TELEGRAM_BOT_ALIASES' => 'MAIN,LEADS,DUPE',
    'TELEGRAM_BOT_MAIN_TOKEN' => $tokA,
    'TELEGRAM_BOT_MAIN_EXPECTED_USERNAME' => 'imega_mart_bot',
    'TELEGRAM_BOT_LEADS_TOKEN' => '2222222222:' . str_repeat('b', 35),
    'TELEGRAM_BOT_DUPE_TOKEN' => $tokA,
    'TELEGRAM_DESTINATION_ALIASES' => 'OWNER,SALES,TEAM,COPY,CHAN,SALES2',
    'TELEGRAM_DEST_OWNER_BOT_ALIAS' => 'MAIN', 'TELEGRAM_DEST_OWNER_CHAT_ID' => '5550001',
    'TELEGRAM_DEST_SALES_BOT_ALIAS' => 'LEADS', 'TELEGRAM_DEST_SALES_CHAT_ID' => '-1001234567890123', 'TELEGRAM_DEST_SALES_MESSAGE_THREAD_ID' => '7',
    'TELEGRAM_DEST_TEAM_BOT_ALIAS' => 'MAIN', 'TELEGRAM_DEST_TEAM_CHAT_ID' => '-1009999999999',
    'TELEGRAM_DEST_COPY_BOT_ALIAS' => 'DUPE', 'TELEGRAM_DEST_COPY_CHAT_ID' => '5550001',
    'TELEGRAM_DEST_CHAN_BOT_ALIAS' => 'MAIN', 'TELEGRAM_DEST_CHAN_CHAT_ID' => '-1007777777777',
    'TELEGRAM_DEST_SALES2_BOT_ALIAS' => 'LEADS', 'TELEGRAM_DEST_SALES2_CHAT_ID' => '5550001',
];
telegramEnvOverride($tgEnv, true);

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: bot identity, chat checks and activation');
$bots = telegramVerifyBots($pdo);
T::same('verified', $bots['MAIN']['status'], 'getMe binds MAIN to its verified bot id');
T::same('imega_mart_bot', $bots['MAIN']['username'], 'the expected username @imega_mart_bot matches');
T::same('MAIN', $bots['DUPE']['duplicateOf'] ?? null, 'a second alias for the same bot is detected');
$dests = telegramVerifyDestinations($pdo);
T::same('verified', $dests['OWNER']['status'], 'a private chat is accepted');
T::same('verified', $dests['SALES']['status'], 'a forum topic in a supergroup is accepted');
T::same('channel_not_allowed', $dests['CHAN']['status'], 'a channel is refused for customer alerts');
T::same([], telegramActiveDestinations($pdo, telegramRegistry(), 'lead'), 'fresh destinations stay inactive until explicitly enabled');
T::same(false, telegramSaveDestination($pdo, 'CHAN', ['enabled' => true, 'subLead' => true])['ok'], 'a refused chat cannot be enabled');
foreach ([['OWNER', true, true], ['SALES', true, false], ['TEAM', false, true], ['COPY', true, true]] as [$alias, $lead, $order]) {
    T::same(true, telegramSaveDestination($pdo, $alias, ['enabled' => true, 'subLead' => $lead, 'subOrder' => $order])['ok'], "$alias can be enabled");
}
$overlap = telegramSaveDestination($pdo, 'SALES2', ['enabled' => true, 'subLead' => true]);
T::same([false, 'OWNER'], [$overlap['ok'], $overlap['overlapWith'] ?? null], 'a different bot in the same chat needs explicit approval');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: automatic, minimal draft capture (no checkbox)');
T::same(false, leadSaveDraft($pdo, $draft(['phone' => '0171583']), $owner(1), $at(0))['saved'], 'a partial number is not saved');
T::same(false, leadSaveDraft($pdo, $draft(['name' => 'র']), $owner(1), $at(0))['saved'], 'a missing name is not saved');
T::same('blocked', leadSaveDraft($pdo, $draft(['phone' => '01711111111']), $owner(1), $at(0))['reason'], 'a suspicious-pattern number never becomes a lead');
$pdo->exec("INSERT INTO order_guard_list (list_type, phone, reason) VALUES ('blacklist', '01799990001', 'test')");
T::same('blocked', leadSaveDraft($pdo, $draft(['phone' => '01799990001']), $owner(1), $at(0))['reason'], 'a blacklisted number never becomes a lead');
T::same(0, count($q('SELECT id FROM checkout_attempts')), 'rejected drafts leave no row');
$s1 = leadSaveDraft($pdo, $draft(), $owner(1), $at(0));
T::ok($s1['saved'] && preg_match('/^CA[0-9a-f]{24}$/', (string) $s1['attemptRef']) === 1, 'a valid draft is captured automatically with an opaque server reference');
$row1 = $q('SELECT * FROM checkout_attempts WHERE attempt_ref = ?', [$s1['attemptRef']])[0];
T::same(['01715839274', 'automatic', $at(0)], [$row1['phone'], $row1['capture_mode'], $row1['captured_at']], 'normalized phone, capture mode and capture time are stored');
T::same([null, null, null], [$row1['consent_purpose'], $row1['consent_version'], $row1['consent_at']], 'no consent record is fabricated for an automatic capture');
T::same([['productId' => 1, 'quantity' => 2, 'variant' => '']], json_decode($row1['items_json'], true), 'only product id, option and quantity are stored');
$forged = leadSaveDraft($pdo, $draft(['attemptRef' => $s1['attemptRef'], 'name' => 'অন্য কেউ']), $owner(2), $at(10));
T::ok($forged['saved'] && $forged['attemptRef'] !== $s1['attemptRef'], 'another session presenting the id gets its own draft, never access');
T::same('রহিম উদ্দিন', $q('SELECT customer_name FROM checkout_attempts WHERE attempt_ref = ?', [$s1['attemptRef']])[0]['customer_name'], 'the original draft is untouched');
leadDiscardOwned($pdo, $owner(2), 'customer_discarded', $at(10));
$tab2 = leadSaveDraft($pdo, $draft(['items' => [['productId' => 1, 'quantity' => 3]], 'clientSeq' => 5]), $owner(1), $at(1));
T::same($s1['attemptRef'], $tab2['attemptRef'], 'a second tab of the same session updates the same draft');
T::same('stale', leadSaveDraft($pdo, $draft(['name' => 'পুরনো', 'clientSeq' => 3]), $owner(1), $at(2))['reason'], 'an older autosave cannot overwrite a newer one');
leadSaveDraft($pdo, $draft(['items' => [['productId' => 1, 'quantity' => 3]], 'clientSeq' => 6]), $owner(1), $at(5));
T::same($at(1), $q('SELECT last_activity_at FROM checkout_attempts WHERE attempt_ref = ?', [$s1['attemptRef']])[0]['last_activity_at'],
    'repeating identical data (a refresh) does not reset the inactivity clock');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: one lead alert after inactivity, none before');
T::same(0, leadScanIdle($pdo, 15, $at(14))['leads'], 'no alert before the 15-minute threshold');
T::same(1, leadScanIdle($pdo, 15, $at(16.5))['leads'], 'one alert after the threshold');
$leadKey1 = 'lead:' . $s1['attemptRef'];
$lead1 = $deliveriesFor($leadKey1);
T::same(2, count($lead1), 'one delivery per canonical recipient (OWNER and its duplicate alias COPY collapse)');
T::same(0, leadScanIdle($pdo, 15, $at(20))['leads'], 'a repeated scan creates no second lead');
$sent = $runWorker($at(20));
T::same(['sent', 'sent'], array_values($sent), 'both lead deliveries are sent');
T::same(1, $sendsTo('1111111111', '5550001', 'অসম্পূর্ণ চেকআউট'), 'OWNER receives the lead once via MAIN');
$salesCall = array_values(array_filter($tg['calls'], static fn ($c) => $c['method'] === 'sendMessage' && $c['chat'] === '-1001234567890123'))[0];
T::same(['2222222222', 7], [$salesCall['bot'], $salesCall['thread']], 'SALES receives it via LEADS in topic 7, chat id intact');
T::ok(strpos($salesCall['text'], 'ডেস্ক ল্যাম্প × 3 — ৳3,450') !== false && strpos($salesCall['text'], 'অর্ডার জমা হয়নি') !== false,
    'the lead shows catalogue name, quantity, estimated price and "no order yet"');
T::ok(strpos($salesCall['text'], 'ডেলিভারি ও ছাড় এখনো নির্ধারিত হয়নি') !== false, 'shipping and discounts are shown as pending, not invented');
leadSaveDraft($pdo, $draft(['items' => [['productId' => 1, 'quantity' => 1]], 'clientSeq' => 9]), $owner(1), $at(25));
T::same('lead_eligible', $q('SELECT state FROM checkout_attempts WHERE attempt_ref = ?', [$s1['attemptRef']])[0]['state'], 'revisiting a notified draft updates it');
T::same(0, leadScanIdle($pdo, 15, $at(50))['leads'], '…without a second "new lead" alert');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: accepted checkout suppresses the queued lead; one confirmation');
$s3 = leadSaveDraft($pdo, $draft(['phone' => '01819264730']), $owner(3), $at(30));
leadScanIdle($pdo, 15, $at(46));
T::same(['queued', 'queued'], array_column($deliveriesFor('lead:' . $s3['attemptRef']), 'status'), 'the lead is queued');
$mkOrder('IMTEST0003', '01819264730');
T::same('linked', leadOnOrderAccepted($pdo, $owner(3), 'IMTEST0003', false, '01819264730', $at(47)), 'the accepted order is linked by session');
T::same(['cancelled', 'cancelled'], array_column($deliveriesFor('lead:' . $s3['attemptRef']), 'status'), 'accepted checkout cancels the unsent lead before confirmation');
T::same('awaiting_confirmation', $q('SELECT state FROM checkout_attempts WHERE attempt_ref = ?', [$s3['attemptRef']])[0]['state'], 'a COD order awaits confirmation');
$conf3 = $confirm('IMTEST0003', $at(49));
T::same(2, $conf3['event']['deliveries'], 'confirmation goes to OWNER and TEAM (COPY collapses into OWNER)');
T::same(false, $confirm('IMTEST0003', $at(49.5))['event']['created'], 'a second confirmation creates no second event');
$runWorker($at(50));
$ownerConf = array_values(array_filter($tg['calls'], static fn ($c) => $c['chat'] === '5550001' && strpos($c['text'], 'IMTEST0003') !== false));
T::same(1, count($ownerConf), 'OWNER gets exactly one confirmation');
T::ok(strpos($ownerConf[0]['text'], 'অর্ডার নিশ্চিত হয়েছে') !== false && strpos($ownerConf[0]['text'], 'মোট: ৳2,360') !== false, 'it uses the final order total');
T::ok(strpos($ownerConf[0]['text'], 'ক্যাশ অন ডেলিভারি — ডেলিভারির সময় সংগ্রহ করা হবে') !== false, 'COD confirmation never claims payment');
T::ok(strpos($ownerConf[0]['text'], 'গোপন ঠিকানা') === false, 'the address is never sent to Telegram');
T::same(0, $sendsTo('2222222222', '-1001234567890123', 'IMTEST0003'), 'a leads-only destination gets no confirmation');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: conversion after a delivered lead edits it through the original bot');
$mkOrder('IMTEST0001', '01715839274');
leadOnOrderAccepted($pdo, $owner(1), 'IMTEST0001', false, '01715839274', $at(55));
$conv = $confirm('IMTEST0001', $at(56));
T::same(2, $conv['editsScheduled'], 'both delivered lead messages are scheduled for a Converted edit');
$runWorker($at(57));
$edits = telegramProcessEdits($pdo, 'w1', $at(58));
T::same(2, $edits['edited'], 'both lead messages are edited');
$editCalls = array_values(array_filter($tg['calls'], static fn ($c) => $c['method'] === 'editMessageText'));
$byChat = array_column($editCalls, 'bot', 'chat');
T::same(['5550001' => '1111111111', '-1001234567890123' => '2222222222'], $byChat, 'each edit uses the bot that sent the original message');
T::ok(strpos($editCalls[0]['text'], 'রূপান্তরিত') !== false && strpos($editCalls[0]['text'], 'IMTEST0001') !== false, 'the edit says Converted and links the order');
T::same(1, count($q("SELECT id FROM telegram_events WHERE event_type = 'lead' AND event_key = ?", [$leadKey1])), 'conversion never creates a second lead');
T::same('converted', $q('SELECT state FROM checkout_attempts WHERE attempt_ref = ?', [$s1['attemptRef']])[0]['state'], 'the lead is Converted');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: one broken recipient never blocks the others');
$mkOrder('IMTEST0004', '01913572468');
$tg['mode'] = ['1111111111|5550001' => 'timeout', '1111111111|-1009999999999' => '429'];
$c4 = $confirm('IMTEST0004', $at(60));
T::same([true, 2], [$c4['event']['created'], $c4['event']['deliveries']], 'an order confirmed with no draft at all (no capture, or a failed autosave) still notifies');
$r4 = $runWorker($at(61));
sort($r4);
T::same(['retry', 'unknown'], array_values($r4), 'timeout → Unknown, 429 → retry, independently');
T::same([], $runWorker($at(61)), 'nothing is resent immediately: Unknown waits for a human, 429 waits for retry_after');
$tg['mode'] = [];
$runWorker($at(62));
T::same(1, $sendsTo('1111111111', '5550001', 'IMTEST0004'), 'the ambiguous recipient was not blindly resent');
$team4 = array_values(array_filter($deliveriesFor('order_confirmed:IMTEST0004'), static fn ($d) => $d['dest_alias'] === 'TEAM'))[0];
T::same(['sent', 2], [$team4['status'], $sendsTo('1111111111', '-1009999999999', 'IMTEST0004')],
    'the rate-limited recipient succeeds after retry_after (one 429 attempt, one accepted send)');
$errors = implode(' ', array_column($q('SELECT last_error FROM telegram_deliveries WHERE last_error IS NOT NULL'), 'last_error'));
T::ok(strpos($errors, str_repeat('a', 35)) === false, 'no stored error contains a token');
$mkOrder('IMTEST0005', '01618273645');
$tg['mode'] = ['1111111111|-1009999999999' => 'forbidden'];
$confirm('IMTEST0005', $at(63));
$r5 = $runWorker($at(64));
sort($r5);
T::same(['failed', 'sent'], array_values($r5), 'a bot removed from one chat fails there; the other recipient still gets it');
$tg['mode'] = ['2222222222|-1001234567890123' => 'revoked'];
$s4 = leadSaveDraft($pdo, $draft(['phone' => '01532957140']), $owner(4), $at(64));
leadScanIdle($pdo, 15, $at(80));
$runWorker($at(81));
T::same('unauthorized', $q("SELECT status FROM telegram_bots WHERE alias = 'LEADS'")[0]['status'], 'a revoked token disables only that profile');
$s5 = leadSaveDraft($pdo, $draft(['phone' => '01745820193']), $owner(5), $at(66));
leadScanIdle($pdo, 15, $at(82));
T::same(['OWNER'], array_column($deliveriesFor('lead:' . $s5['attemptRef']), 'dest_alias'), 'later leads skip the revoked bot without falling back to another one');
$tg['mode'] = [];
$runWorker($at(83));
T::same([], $q("SELECT id FROM telegram_deliveries WHERE status IN ('queued', 'retry')"), 'no delivery is left waiting before the next scenario');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: two workers never claim the same delivery');
$mkOrder('IMTEST0006', '01876340251');
$confirm('IMTEST0006', $at(90));
$claimA = telegramClaimBatch($pdo, 'worker-A', 1, $at(91));
$claimB = telegramClaimBatch($pdo, 'worker-B', 10, $at(91));
T::same([1, 1, []], [count($claimA), count($claimB), array_values(array_intersect($claimA, $claimB))], 'each delivery is leased to exactly one worker');
foreach ($claimA as $id) {
    telegramDispatchOne($pdo, $id, 'worker-A', $at(91));
}
foreach ($claimB as $id) {
    T::same('missing', telegramDispatchOne($pdo, $id, 'worker-A', $at(91)), 'a worker cannot send a delivery leased to another');
    telegramDispatchOne($pdo, $id, 'worker-B', $at(91));
}

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: legacy consent flags, invalidated details, cart clear, risk at dispatch, expiry');
$s6 = leadSaveDraft($pdo, $draft(['phone' => '01987452036']), $owner(6), $at(100));
leadScanIdle($pdo, 15, $at(116));
$legacy6 = leadSaveDraft($pdo, $draft(['phone' => '01987452036', 'consent' => ['granted' => false, 'version' => 'v1'], 'clientSeq' => 2]), $owner(6), $at(117));
$row6 = $q('SELECT * FROM checkout_attempts WHERE attempt_ref = ?', [$s6['attemptRef']])[0];
T::same([true, 'lead_eligible', '01987452036'], [$legacy6['saved'], $row6['state'], $row6['phone']], 'a legacy consent=false flag neither blocks capture nor discards the draft');
T::same(false, leadDiscardOwned($pdo, $owner(6), 'consent_withdrawn', $at(117)), 'the removed checkbox\'s "consent withdrawn" signal deletes nothing');
T::same(['queued'], array_values(array_unique(array_column($deliveriesFor('lead:' . $s6['attemptRef']), 'status'))), 'the lead alert is still queued');
T::same(true, leadClearContact($pdo, $owner(6), 3, $at(118)), 'details replaced by invalid ones are cleared');
$row6 = $q('SELECT * FROM checkout_attempts WHERE attempt_ref = ?', [$s6['attemptRef']])[0];
T::same([null, null], [$row6['phone'], $row6['customer_name']], '…the stale name and number are forgotten');
T::same(['cancelled'], array_values(array_unique(array_column($deliveriesFor('lead:' . $s6['attemptRef']), 'status'))), '…and the unsent alert is cancelled, so it never goes out with stale details');
T::same(false, leadClearContact($pdo, $owner(6), 2, $at(118)), 'an older request cannot clear a newer save');
$s7 = leadSaveDraft($pdo, $draft(['phone' => '01390561872']), $owner(7), $at(118));
leadSaveDraft($pdo, $draft(['items' => []]), $owner(7), $at(119));
T::same('discarded', $q('SELECT state FROM checkout_attempts WHERE attempt_ref = ?', [$s7['attemptRef']])[0]['state'], 'clearing the cart discards the draft');
$s8 = leadSaveDraft($pdo, $draft(['phone' => '01715820394']), $owner(8), $at(120));
leadScanIdle($pdo, 15, $at(136));
$pdo->exec("INSERT INTO order_guard_list (list_type, phone, reason) VALUES ('blacklist', '01715820394', 'late')");
$runWorker($at(137));
T::same(['suppressed_risk'], array_values(array_unique(array_column($deliveriesFor('lead:' . $s8['attemptRef']), 'result'))), 'a number blacklisted before dispatch is suppressed');
$s9 = leadSaveDraft($pdo, $draft(['phone' => '01817364950']), $owner(9), $at(140));
T::ok(leadExpire($pdo, 30, leadAt($at(140), 31 * 86400)) >= 1, 'retention expires old unconverted drafts');
$row9 = $q('SELECT state, phone, items_json FROM checkout_attempts WHERE attempt_ref = ?', [$s9['attemptRef']])[0];
T::same(['expired', null, null], [$row9['state'], $row9['phone'], $row9['items_json']], 'expiry removes the personal data');
T::same('01715839274', $q('SELECT phone FROM checkout_attempts WHERE attempt_ref = ?', [$s1['attemptRef']])[0]['phone'], 'converted leads keep their link to the real order');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: Telegram off, test dedupe, no replay, changed address, identity');
telegramEnvOverride(array_merge($tgEnv, ['TELEGRAM_ENABLED' => '']), true);
$s10 = leadSaveDraft($pdo, $draft(['phone' => '01912846375']), $owner(10), $at(150));
leadScanIdle($pdo, 15, $at(166));
T::same(0, count($deliveriesFor('lead:' . $s10['attemptRef'])), 'with Telegram off, a lead is recorded but nothing is queued');
telegramEnvOverride($tgEnv, true);
T::same(0, count($deliveriesFor('lead:' . $s10['attemptRef'])), 'turning it back on never replays the old lead');
$pdo->beginTransaction();
$test1 = telegramEnqueue($pdo, 'test:OWNER:' . str_repeat('ab', 16), 'test', null, null, 'OWNER');
$test2 = telegramEnqueue($pdo, 'test:OWNER:' . str_repeat('ab', 16), 'test', null, null, 'OWNER');
$pdo->commit();
T::same([true, 1, false, 0], [$test1['created'], $test1['deliveries'], $test2['created'], $test2['deliveries']], 'a double-clicked test send is one delivery');

$mkOrder('IMTEST0007', '01612837465');
$confirm('IMTEST0007', $at(170));
telegramSaveDestination($pdo, 'TEAM', ['enabled' => false, 'subOrder' => true]);
$teamRow = array_values(array_filter($deliveriesFor('order_confirmed:IMTEST0007'), static fn ($d) => $d['dest_alias'] === 'TEAM'))[0];
T::same(['cancelled', 'unsubscribed'], [$teamRow['status'], $teamRow['result']], 'disabling a destination cancels its unsent jobs');
telegramSaveDestination($pdo, 'TEAM', ['enabled' => true, 'subOrder' => true]);
T::same(2, count($deliveriesFor('order_confirmed:IMTEST0007')), 're-enabling does not replay the event');
telegramEnvOverride(array_merge($tgEnv, ['TELEGRAM_DEST_OWNER_CHAT_ID' => '5550002']), true);
$callsBefore = count($tg['calls']);
$runWorker($at(172));
$ownerRow = array_values(array_filter($deliveriesFor('order_confirmed:IMTEST0007'), static fn ($d) => $d['dest_alias'] === 'OWNER'))[0];
T::same('destination_changed', $ownerRow['result'], 'a job for a changed address is cancelled…');
T::same(0, count(array_filter(array_slice($tg['calls'], $callsBefore), static fn ($c) => $c['chat'] === '5550002')), '…never rerouted to the new chat');
T::same(false, in_array('OWNER', array_column(telegramActiveDestinations($pdo, telegramRegistry(), 'order_confirmed'), 'alias'), true), 'the new address is inactive until verified and enabled');
telegramEnvOverride($tgEnv, true);

telegramEnvOverride(array_merge($tgEnv, ['TELEGRAM_BOT_MAIN_TOKEN' => '1111111111:' . str_repeat('z', 35)]), true);
T::same('verified', telegramVerifyBots($pdo)['MAIN']['status'], 'a rotated token for the same bot keeps its identity');
telegramEnvOverride(array_merge($tgEnv, ['TELEGRAM_BOT_MAIN_TOKEN' => '5555555555:' . str_repeat('y', 35), 'TELEGRAM_BOT_MAIN_EXPECTED_USERNAME' => '']), true);
T::same('identity_mismatch', telegramVerifyBots($pdo)['MAIN']['status'], 'a token for a different bot is held as an identity change');
$mkOrder('IMTEST0008', '01798265430');
$confirm('IMTEST0008', $at(180));
T::same(false, in_array('MAIN', array_column($deliveriesFor('order_confirmed:IMTEST0008'), 'bot_alias'), true), 'no job is queued for the unaccepted bot');
T::same(true, telegramAcceptIdentity($pdo, 'MAIN'), 'the new identity can be accepted explicitly');
T::same(0, (int) $q("SELECT MAX(enabled) m FROM telegram_destinations WHERE bot_alias = 'MAIN'")[0]['m'], 'its destinations must be re-enabled deliberately');
$mainLead = array_values(array_filter($deliveriesFor($leadKey1), static fn ($d) => $d['bot_alias'] === 'MAIN'));
T::same(['1111111111'], array_values(array_unique(array_column($mainLead, 'bot_id'))), 'MAIN\'s old deliveries keep the original bot identity after the change');
telegramEnvOverride($tgEnv, true);

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: a draft with cleared details waits for a correction');
$s12 = leadSaveDraft($pdo, $draft(['phone' => '01834759206']), $owner(12), $at(200));
leadClearContact($pdo, $owner(12), 2, $at(201));
T::same(0, leadScanIdle($pdo, 15, $at(220))['leads'], 'no lead alert while the details are invalid');
T::same('active', $q('SELECT state FROM checkout_attempts WHERE attempt_ref = ?', [$s12['attemptRef']])[0]['state'], '…and the draft is not discarded');
T::same(true, leadSaveDraft($pdo, $draft(['phone' => '01834759206', 'clientSeq' => 3]), $owner(12), $at(221))['saved'], 'valid details save the same draft again');
T::same(1, leadScanIdle($pdo, 15, $at(237))['leads'], 'one alert after inactivity with the corrected details');

// ─────────────────────────────────────────────────────────────────────────────
T::group('telegram/db: drafts have no business side effects');
T::same(10, (int) $q('SELECT stock FROM products WHERE id = 1')[0]['stock'], 'drafts reserve no stock');
T::same(0, count($q("SELECT id FROM sms_outbox")), 'drafts and Telegram queue no SMS or e-mail');

telegramTransport(null, true);
telegramEnvOverride(null, true);
