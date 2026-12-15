<?php
/**
 * Telegram routing and delivery: which destinations receive an event, one
 * delivery per canonical recipient, leased dispatch with per-delivery retry,
 * cross-worker rate limiting, identity verification, and the "Converted" edit
 * of already-delivered lead messages through their ORIGINAL bot.
 *
 * Guarantees:
 * - One canonical event per lead / confirmation; one delivery per
 *   (event, verified bot id, chat, topic) — enforced by a unique key, so a
 *   duplicate alias or a repeated click can never double-send.
 * - Each delivery snapshots its bot/chat/topic and the destination revision at
 *   enqueue time; it is never rerouted if an alias is later edited.
 * - A failure, 429 or ambiguous timeout affects only that delivery.
 * - An ambiguous timeout is 'unknown' and is never resent automatically.
 * - No automatic failover to another bot.
 * - No network call is ever made while a database transaction is open.
 */

require_once __DIR__ . '/telegram_registry.php';
require_once __DIR__ . '/telegram_client.php';
require_once __DIR__ . '/db_time.php';
require_once __DIR__ . '/logger.php';
require_once __DIR__ . '/checkout_leads.php';
require_once __DIR__ . '/telegram_actions.php';

const TELEGRAM_EVENT_TYPES = ['lead', 'order_confirmed', 'order_new', 'test'];
const TELEGRAM_RETRY_BACKOFF = [60, 300, 900, 1800];

/** Current revision row per registered destination; created (inactive) on first sight. */
function telegramDestinationRows(PDO $pdo, array $registry): array
{
    $rows = [];
    foreach ($registry['destinations'] as $alias => $dest) {
        if ($dest['status'] !== 'ok') {
            $rows[$alias] = ['registry' => $dest, 'row' => null];
            continue;
        }
        $pdo->prepare(
            "INSERT IGNORE INTO telegram_destinations (alias, revision, bot_alias, chat_id, thread_id)
             VALUES (?, ?, ?, ?, ?)"
        )->execute([$alias, $dest['revision'], $dest['botAlias'], $dest['chatId'], $dest['threadId']]);
        $stmt = $pdo->prepare('SELECT * FROM telegram_destinations WHERE alias = ? AND revision = ? LIMIT 1');
        $stmt->execute([$alias, $dest['revision']]);
        $rows[$alias] = ['registry' => $dest, 'row' => $stmt->fetch(PDO::FETCH_ASSOC) ?: null];
    }
    return $rows;
}

function telegramBotRows(PDO $pdo): array
{
    $out = [];
    try {
        foreach ($pdo->query('SELECT * FROM telegram_bots')->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $out[$row['alias']] = $row;
        }
    } catch (PDOException $e) {
        /* not migrated */
    }
    return $out;
}

/**
 * Destinations that should receive $type right now: registered in .env, bot
 * verified with the same identity the destination was activated for, chat
 * verified, enabled and subscribed. Same-chat overlap between DIFFERENT bots
 * is included only when every overlapping destination explicitly allows it.
 */
function telegramActiveDestinations(PDO $pdo, array $registry, string $type, ?string $onlyAlias = null): array
{
    if (!$registry['enabled'] && $type !== 'test') {
        return [];
    }
    $bots = telegramBotRows($pdo);
    $targets = [];
    foreach (telegramDestinationRows($pdo, $registry) as $alias => $entry) {
        if ($onlyAlias !== null && $alias !== $onlyAlias) {
            continue;
        }
        $row = $entry['row'];
        $dest = $entry['registry'];
        if ($row === null || $dest['status'] !== 'ok') {
            continue;
        }
        $bot = $bots[$dest['botAlias']] ?? null;
        if (!$bot || $bot['status'] !== 'verified' || (string) $bot['bot_id'] === '') {
            continue;
        }
        if ((string) $row['bot_id'] !== (string) $bot['bot_id'] || $row['chat_verified_at'] === null) {
            continue; // activated for a different bot identity, or chat never verified
        }
        if ($type !== 'test') {
            if (!(int) $row['enabled']) {
                continue;
            }
            if (!(int) $row[$type === 'lead' ? 'sub_lead' : 'sub_order']) {
                continue;
            }
        }
        $targets[] = [
            'alias' => $alias, 'revision' => $dest['revision'], 'botAlias' => $dest['botAlias'],
            'botId' => (string) $bot['bot_id'], 'chatId' => $dest['chatId'], 'threadId' => $dest['threadId'],
            'allowOverlap' => (bool) $row['allow_overlap'],
        ];
    }

    // Same chat+topic reached by different bots = two visible alerts. Keep only
    // the first unless all of them opted in explicitly.
    $byChat = [];
    foreach ($targets as $t) {
        $byChat[$t['chatId'] . '|' . $t['threadId']][] = $t;
    }
    $final = [];
    foreach ($byChat as $group) {
        $botIds = array_unique(array_column($group, 'botId'));
        if (count($botIds) > 1 && in_array(false, array_column($group, 'allowOverlap'), true)) {
            $final[] = $group[0];
            serverLog('Telegram: same-chat overlap without explicit approval; only ' . $group[0]['alias'] . ' receives it', 'WARN');
            continue;
        }
        foreach ($group as $t) {
            $final[] = $t;
        }
    }
    return $final;
}

/**
 * Create the canonical event (idempotent by key) and, only when it is new,
 * one delivery per active destination. DB writes only — safe inside a caller's
 * transaction. Re-enabling a destination later never replays old events.
 */
/**
 * Master on/off for Telegram alerting, stored in site_settings under
 * `telegram_alert_settings` and edited from Admin -> Settings -> Alerts.
 *
 * These are KILL-SWITCHES layered above the per-destination subLead/subOrder
 * flags: turning one off stops that alert type reaching every destination,
 * whatever each destination is individually subscribed to. Turning it back on
 * restores exactly the previous per-destination behaviour, because nothing
 * about those rows is changed.
 *
 * Both default to ON. A kill-switch that defaulted to OFF would silently stop
 * alerts the moment this code shipped, on installations that are working today.
 */
function telegramAlertSettings(PDO $pdo): array
{
    $lead = true;
    $order = true;
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'telegram_alert_settings' LIMIT 1");
        $stmt->execute();
        $saved = json_decode((string) $stmt->fetchColumn(), true);
        if (is_array($saved)) {
            $lead = !array_key_exists('leadAlertsEnabled', $saved) || (bool) $saved['leadAlertsEnabled'];
            $order = !array_key_exists('orderAlertsEnabled', $saved) || (bool) $saved['orderAlertsEnabled'];
        }
    } catch (PDOException $e) {
        /* settings unreadable: fail OPEN, matching the shipped default */
    }
    return ['leadAlertsEnabled' => $lead, 'orderAlertsEnabled' => $order];
}

/** Whether this event type may be queued at all right now. */
function telegramAlertTypeEnabled(PDO $pdo, string $type): bool
{
    // A test message is the admin proving their own setup works, so it is not
    // gated — otherwise "is this configured?" becomes untestable while off.
    if ($type === 'test') {
        return true;
    }
    $settings = telegramAlertSettings($pdo);
    if ($type === 'lead') {
        return $settings['leadAlertsEnabled'];
    }
    return $settings['orderAlertsEnabled'];
}

function telegramEnqueue(PDO $pdo, string $eventKey, string $type, ?int $attemptId, ?string $orderId, ?string $onlyAlias = null): array
{
    // Master kill-switch, checked before anything is written: an event that is
    // switched off leaves no event row and no deliveries behind, so switching
    // it back on cannot flush a backlog of stale alerts at the shop owner.
    if (!telegramAlertTypeEnabled($pdo, $type)) {
        return ['eventId' => 0, 'created' => false, 'deliveries' => 0, 'disabled' => true];
    }
    $insert = $pdo->prepare(
        'INSERT IGNORE INTO telegram_events (event_key, event_type, attempt_id, order_id) VALUES (?, ?, ?, ?)'
    );
    $insert->execute([substr($eventKey, 0, 100), $type, $attemptId, $orderId]);
    $created = $insert->rowCount() === 1;
    $stmt = $pdo->prepare('SELECT id FROM telegram_events WHERE event_key = ? LIMIT 1');
    $stmt->execute([substr($eventKey, 0, 100)]);
    $eventId = (int) $stmt->fetchColumn();
    if (!$created) {
        return ['eventId' => $eventId, 'created' => false, 'deliveries' => 0];
    }

    $count = 0;
    $add = $pdo->prepare(
        "INSERT IGNORE INTO telegram_deliveries
            (event_id, dest_alias, dest_revision, bot_alias, bot_id, chat_id, thread_id, status, max_attempts)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)"
    );
    foreach (telegramActiveDestinations($pdo, telegramRegistry(), $type, $onlyAlias) as $t) {
        $add->execute([$eventId, $t['alias'], $t['revision'], $t['botAlias'], $t['botId'], $t['chatId'], $t['threadId'],
            $type === 'test' ? 1 : 5]);
        $count += $add->rowCount();
    }
    return ['eventId' => $eventId, 'created' => true, 'deliveries' => $count];
}

// ── Rate limiting shared by every worker (per verified bot and per chat) ─────

function telegramRateNextAllowed(PDO $pdo, string $scope): ?string
{
    $stmt = $pdo->prepare('SELECT next_allowed_at FROM telegram_rate_limits WHERE scope_key = ?');
    $stmt->execute([$scope]);
    $value = $stmt->fetchColumn();
    return $value === false ? null : (string) $value;
}

/** Push a scope's next allowed time forward (e.g. Telegram's retry_after). */
function telegramRatePush(PDO $pdo, string $scope, string $until): void
{
    $pdo->prepare(
        'INSERT INTO telegram_rate_limits (scope_key, next_allowed_at) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE next_allowed_at = GREATEST(next_allowed_at, VALUES(next_allowed_at))'
    )->execute([$scope, $until]);
}

/** Take a send slot for a chat. Returns null when allowed, else the time to retry. */
function telegramRateTake(PDO $pdo, string $scope, string $now, int $intervalSeconds): ?string
{
    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT next_allowed_at FROM telegram_rate_limits WHERE scope_key = ? FOR UPDATE');
        $stmt->execute([$scope]);
        $next = $stmt->fetchColumn();
        if ($next !== false && (string) $next > $now) {
            $pdo->commit();
            return (string) $next;
        }
        $pdo->prepare(
            'INSERT INTO telegram_rate_limits (scope_key, next_allowed_at) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE next_allowed_at = VALUES(next_allowed_at)'
        )->execute([$scope, leadAt($now, $intervalSeconds)]);
        $pdo->commit();
        return null;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        return null; // never let the limiter itself block delivery forever
    }
}

// ── Claim, dispatch, record ──────────────────────────────────────────────────

/**
 * Claim due deliveries with a lease. At most $perDestination per destination
 * per run, so one failing or slow chat cannot monopolise a cron run.
 */
function telegramClaimBatch(PDO $pdo, string $workerId, int $limit = 20, ?string $now = null, int $perDestination = 3, int $leaseSeconds = 120): array
{
    $now = leadNow($pdo, $now);
    $stmt = $pdo->prepare(
        "SELECT id, dest_alias FROM telegram_deliveries
          WHERE status IN ('queued', 'retry')
            AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
            AND (leased_until IS NULL OR leased_until <= ?)
          ORDER BY COALESCE(next_attempt_at, created_at) ASC, id ASC
          LIMIT " . max(1, $limit * 4)
    );
    $stmt->execute([$now, $now]);
    $perDest = [];
    $claimed = [];
    $claim = $pdo->prepare(
        "UPDATE telegram_deliveries SET status = 'processing', lease_owner = ?, leased_until = ?
          WHERE id = ? AND status IN ('queued', 'retry') AND (leased_until IS NULL OR leased_until <= ?)"
    );
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        if (count($claimed) >= $limit || ($perDest[$row['dest_alias']] ?? 0) >= $perDestination) {
            continue;
        }
        $claim->execute([$workerId, leadAt($now, $leaseSeconds), (int) $row['id'], $now]);
        if ($claim->rowCount() === 1) {
            $claimed[] = (int) $row['id'];
            $perDest[$row['dest_alias']] = ($perDest[$row['dest_alias']] ?? 0) + 1;
        }
    }
    return $claimed;
}

/** Update a delivery this worker still leases. */
function telegramRecord(PDO $pdo, int $id, string $workerId, array $fields): void
{
    $fields['lease_owner'] = null;
    $fields['leased_until'] = null;
    $sets = [];
    $params = [];
    foreach ($fields as $column => $value) {
        if ($column === 'attempts+1') {
            $sets[] = 'attempts = attempts + 1';
            continue;
        }
        $sets[] = "`$column` = ?";
        $params[] = $value;
    }
    $params[] = $id;
    $params[] = $workerId;
    $pdo->prepare('UPDATE telegram_deliveries SET ' . implode(', ', $sets) . ' WHERE id = ? AND lease_owner = ?')->execute($params);
}

/**
 * Final checks immediately before sending. Returns ['send' => text] or
 * ['stop' => status, 'result' => reason].
 */
function telegramPrepare(PDO $pdo, array $d, array $event, array $registry): array
{
    if (!$registry['enabled'] && $event['event_type'] !== 'test') {
        return ['stop' => 'cancelled', 'result' => 'telegram_disabled'];
    }
    $dest = $registry['destinations'][$d['dest_alias']] ?? null;
    if ($dest === null || $dest['status'] !== 'ok' || $dest['revision'] !== $d['dest_revision']) {
        return ['stop' => 'cancelled', 'result' => 'destination_changed']; // never rerouted
    }
    $bots = telegramBotRows($pdo);
    $bot = $bots[$d['bot_alias']] ?? null;
    if (!$bot || $bot['status'] !== 'verified' || (string) $bot['bot_id'] !== (string) $d['bot_id']) {
        return ['stop' => 'held', 'result' => $bot && $bot['status'] === 'identity_mismatch' ? 'identity_mismatch' : 'bot_unavailable'];
    }
    if ($event['event_type'] !== 'test') {
        $stmt = $pdo->prepare('SELECT enabled, sub_lead, sub_order FROM telegram_destinations WHERE alias = ? AND revision = ?');
        $stmt->execute([$d['dest_alias'], $d['dest_revision']]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        $subscribed = $row && (int) $row['enabled']
            && ($event['event_type'] === 'lead' ? (int) $row['sub_lead'] : (int) $row['sub_order']);
        if (!$subscribed) {
            return ['stop' => 'cancelled', 'result' => 'unsubscribed'];
        }
    }

    if ($event['event_type'] === 'lead') {
        $stmt = $pdo->prepare('SELECT * FROM checkout_attempts WHERE id = ?');
        $stmt->execute([(int) $event['attempt_id']]);
        $attempt = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$attempt) {
            return ['stop' => 'cancelled', 'result' => 'suppressed_deleted'];
        }
        if ($attempt['state'] !== LEAD_ELIGIBLE) {
            return ['stop' => 'cancelled', 'result' => 'suppressed_' . substr((string) $attempt['state'], 0, 28)];
        }
        if ($attempt['consent_withdrawn_at'] !== null || !$attempt['phone']) {
            return ['stop' => 'cancelled', 'result' => 'suppressed_consent'];
        }
        if (leadRiskBlocked($pdo, (string) $attempt['phone'])) {
            return ['stop' => 'cancelled', 'result' => 'suppressed_risk'];
        }
        return ['send' => leadRenderMessage($pdo, $attempt)];
    }
    if ($event['event_type'] === 'order_confirmed') {
        $stmt = $pdo->prepare('SELECT status FROM orders WHERE order_id = ?');
        $stmt->execute([(string) $event['order_id']]);
        $status = strtolower((string) $stmt->fetchColumn());
        if ($status === '' || in_array($status, ['cancelled', 'returned'], true)) {
            return ['stop' => 'cancelled', 'result' => 'order_not_confirmed'];
        }
        $leadRef = null;
        if ($event['attempt_id']) {
            $l = $pdo->prepare('SELECT lead_ref FROM checkout_attempts WHERE id = ?');
            $l->execute([(int) $event['attempt_id']]);
            $leadRef = $l->fetchColumn() ?: null;
        }
        $text = orderConfirmedMessage($pdo, (string) $event['order_id'], $leadRef);
        return $text === null ? ['stop' => 'cancelled', 'result' => 'order_missing'] : ['send' => $text];
    }
    if ($event['event_type'] === 'order_new') {
        // Risk is evaluated here, in the worker, so the courier lookups never slow checkout.
        $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_id = ? LIMIT 1');
        $stmt->execute([(string) $event['order_id']]);
        $order = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$order || in_array(strtolower((string) $order['status']), ['cancelled', 'returned'], true)) {
            return ['stop' => 'cancelled', 'result' => 'order_not_open'];
        }
        return ['send' => orderPlacedMessage($pdo, $order, orderRiskReasons($pdo, $order))];
    }
    return ['send' => telegramTestMessage($pdo, $d['dest_alias'], $d['bot_alias'])];
}

function telegramChatInterval(string $chatId): int
{
    // Private chats tolerate ~1 message/second; groups ~20/minute.
    return $chatId[0] === '-' ? 3 : 1;
}

/**
 * Send one claimed delivery. Returns the resulting status.
 */
function telegramDispatchOne(PDO $pdo, int $id, string $workerId, ?string $now = null): string
{
    $now = leadNow($pdo, $now);
    $stmt = $pdo->prepare('SELECT * FROM telegram_deliveries WHERE id = ? AND lease_owner = ? AND status = ?');
    $stmt->execute([$id, $workerId, 'processing']);
    $d = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$d) {
        return 'missing';
    }
    $ev = $pdo->prepare('SELECT * FROM telegram_events WHERE id = ?');
    $ev->execute([(int) $d['event_id']]);
    $event = $ev->fetch(PDO::FETCH_ASSOC);
    $registry = telegramRegistry();

    $prep = $event ? telegramPrepare($pdo, $d, $event, $registry) : ['stop' => 'cancelled', 'result' => 'event_missing'];
    if (isset($prep['stop'])) {
        telegramRecord($pdo, $id, $workerId, ['status' => $prep['stop'], 'result' => $prep['result']]);
        return $prep['stop'];
    }

    // Coordinated limits: never rotate bots to get around them.
    $botScope = 'bot:' . $d['bot_id'];
    $chatScope = 'chat:' . $d['bot_id'] . ':' . $d['chat_id'];
    $botNext = telegramRateNextAllowed($pdo, $botScope);
    $wait = ($botNext !== null && $botNext > $now) ? $botNext : telegramRateTake($pdo, $chatScope, $now, telegramChatInterval((string) $d['chat_id']));
    if ($wait !== null) {
        telegramRecord($pdo, $id, $workerId, ['status' => 'queued', 'next_attempt_at' => $wait, 'result' => 'rate_spaced']);
        return 'deferred';
    }

    $params = ['chat_id' => (string) $d['chat_id'], 'text' => $prep['send'], 'link_preview_options' => ['is_disabled' => true]];
    if ((string) $d['thread_id'] !== '') {
        $params['message_thread_id'] = (int) $d['thread_id'];
    }
    if ($event['event_type'] === 'order_new' && telegramActionsEnabledFor($pdo, (string) $d['bot_alias'])
        && telegramActionsUsableIn((string) $d['chat_id'])) {
        $params['reply_markup'] = telegramOrderKeyboard((string) $event['order_id']);
    }
    // No transaction is open here.
    $res = telegramCall((string) $d['bot_alias'], 'sendMessage', $params);

    if ($res['ok']) {
        $messageId = (string) ($res['result']['message_id'] ?? '');
        telegramRecord($pdo, $id, $workerId, [
            'status' => 'sent', 'result' => 'ok', 'attempts+1' => true, 'provider_message_id' => $messageId,
            'sent_at' => $now, 'last_error' => null,
        ]);
        // A conversion that raced with this send gets a corrective edit instead.
        if ($event['event_type'] === 'lead') {
            $s = $pdo->prepare('SELECT state FROM checkout_attempts WHERE id = ?');
            $s->execute([(int) $event['attempt_id']]);
            if ($s->fetchColumn() === LEAD_CONVERTED) {
                $pdo->prepare("UPDATE telegram_deliveries SET edit_status = 'pending', edit_next_at = ? WHERE id = ? AND edit_status IS NULL")
                    ->execute([$now, $id]);
            }
        }
        return 'sent';
    }

    $attempts = (int) $d['attempts'] + 1;
    $error = substr($res['category'] . ': ' . $res['description'], 0, 300);
    switch ($res['category']) {
        case 'rate_limited':
            $until = leadAt($now, $res['retryAfter'] + 1);
            telegramRatePush($pdo, $botScope, $until);
            telegramRatePush($pdo, $chatScope, $until);
            $status = $attempts >= (int) $d['max_attempts'] + 3 ? 'failed' : 'retry';
            telegramRecord($pdo, $id, $workerId, ['status' => $status, 'result' => 'rate_limited', 'attempts+1' => true,
                'next_attempt_at' => $until, 'last_error' => $error]);
            return $status;
        case 'network':
        case 'server_error':
            // Not accepted (network: never sent; 5xx: rejected) — bounded retry.
            $status = $attempts >= (int) $d['max_attempts'] ? 'failed' : 'retry';
            $delay = TELEGRAM_RETRY_BACKOFF[min($attempts - 1, count(TELEGRAM_RETRY_BACKOFF) - 1)];
            telegramRecord($pdo, $id, $workerId, ['status' => $status, 'result' => $res['category'], 'attempts+1' => true,
                'next_attempt_at' => leadAt($now, $delay), 'last_error' => $error]);
            return $status;
        case 'ambiguous':
            // It may have been delivered: sendMessage has no idempotency key, so
            // resending could duplicate. Surface it for a human instead.
            telegramRecord($pdo, $id, $workerId, ['status' => 'unknown', 'result' => 'ambiguous_timeout', 'attempts+1' => true, 'last_error' => $error]);
            return 'unknown';
        case 'unauthorized':
            // This profile's token is revoked: stop using it; other bots continue.
            $pdo->prepare("UPDATE telegram_bots SET status = 'unauthorized', last_error = ? WHERE alias = ?")
                ->execute([substr($error, 0, 255), $d['bot_alias']]);
            telegramRecord($pdo, $id, $workerId, ['status' => 'failed', 'result' => 'unauthorized', 'attempts+1' => true, 'last_error' => $error]);
            return 'failed';
        default:
            // 400/403/404: definitive (chat not found, bot blocked/kicked, bad topic).
            telegramRecord($pdo, $id, $workerId, ['status' => 'failed', 'result' => $res['category'], 'attempts+1' => true, 'last_error' => $error]);
            return 'failed';
    }
}

/**
 * Update delivered lead messages to "Converted" through the bot that sent
 * them (matched by verified bot id). Never sends a new lead message; a
 * failure only marks the edit, never the order.
 */
function telegramProcessEdits(PDO $pdo, string $workerId, ?string $now = null, int $limit = 20): array
{
    $now = leadNow($pdo, $now);
    $counts = ['edited' => 0, 'unavailable' => 0, 'retry' => 0, 'failed' => 0];
    $stmt = $pdo->prepare(
        "SELECT d.*, e.attempt_id FROM telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
          WHERE d.edit_status IN ('pending', 'retry') AND d.status = 'sent' AND d.provider_message_id IS NOT NULL
            AND (d.edit_next_at IS NULL OR d.edit_next_at <= ?)
          ORDER BY d.id ASC LIMIT " . max(1, $limit)
    );
    $stmt->execute([$now]);
    $registry = telegramRegistry();
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $d) {
        $claim = $pdo->prepare("UPDATE telegram_deliveries SET edit_status = 'editing', lease_owner = ? WHERE id = ? AND edit_status IN ('pending', 'retry')");
        $claim->execute([$workerId, (int) $d['id']]);
        if ($claim->rowCount() !== 1) {
            continue;
        }
        $finish = static function (string $status, ?string $error = null, ?string $next = null) use ($pdo, $d, $now): void {
            $pdo->prepare(
                'UPDATE telegram_deliveries SET edit_status = ?, edit_attempts = edit_attempts + 1, edit_next_at = ?,
                        edited_at = IF(? = \'edited\', ?, edited_at), last_error = COALESCE(?, last_error), lease_owner = NULL
                  WHERE id = ?'
            )->execute([$status, $next, $status, $now, $error, (int) $d['id']]);
        };

        // The original sender: any registered alias whose VERIFIED identity is
        // this delivery's bot id. Another bot is never asked to edit it.
        $alias = null;
        foreach (telegramBotRows($pdo) as $row) {
            if ($row['status'] === 'verified' && (string) $row['bot_id'] === (string) $d['bot_id']
                && ($registry['bots'][$row['alias']]['status'] ?? '') === 'ok') {
                $alias = $row['alias'];
                break;
            }
        }
        $a = $pdo->prepare('SELECT * FROM checkout_attempts WHERE id = ?');
        $a->execute([(int) $d['attempt_id']]);
        $attempt = $a->fetch(PDO::FETCH_ASSOC);
        if ($alias === null || !$attempt || !$attempt['order_id']) {
            $finish('unavailable', $alias === null ? 'original bot no longer available' : 'lead data unavailable');
            $counts['unavailable']++;
            continue;
        }
        $res = telegramCall($alias, 'editMessageText', [
            'chat_id' => (string) $d['chat_id'],
            'message_id' => (int) $d['provider_message_id'],
            'text' => leadRenderMessage($pdo, $attempt, (string) $attempt['order_id']),
            'link_preview_options' => ['is_disabled' => true],
        ]);
        if ($res['ok'] || stripos($res['description'], 'message is not modified') !== false) {
            $finish('edited');
            $counts['edited']++;
        } elseif (in_array($res['category'], ['rejected', 'forbidden', 'not_found', 'unauthorized'], true)) {
            $finish('unavailable', substr('edit ' . $res['category'] . ': ' . $res['description'], 0, 300));
            $counts['unavailable']++;
        } elseif ((int) $d['edit_attempts'] + 1 >= 5) {
            $finish('failed', substr('edit ' . $res['category'] . ': ' . $res['description'], 0, 300));
            $counts['failed']++;
        } else {
            // Editing a known message id is idempotent, so retrying is safe.
            $delay = $res['category'] === 'rate_limited' ? $res['retryAfter'] + 1 : 300;
            $finish('retry', null, leadAt($now, $delay));
            $counts['retry']++;
        }
    }
    return $counts;
}

/** Leases left behind by a crashed run go back to the queue. */
function telegramReleaseStaleLeases(PDO $pdo, ?string $now = null): void
{
    $now = leadNow($pdo, $now);
    $pdo->prepare(
        "UPDATE telegram_deliveries SET status = 'queued', lease_owner = NULL, leased_until = NULL
          WHERE status = 'processing' AND leased_until IS NOT NULL AND leased_until <= ?"
    )->execute([$now]);
    $pdo->prepare(
        "UPDATE telegram_deliveries SET edit_status = 'retry', lease_owner = NULL
          WHERE edit_status = 'editing' AND updated_at <= ?"
    )->execute([leadAt($now, -600)]);
}

// ── Setup / diagnostics (explicit operations only, never per checkout) ───────

/**
 * getMe for every registered bot. Binds the alias to the verified numeric bot
 * id; a token rotated for the SAME bot keeps its identity; a DIFFERENT bot is
 * held as identity_mismatch until an admin accepts it explicitly.
 */
function telegramVerifyBots(PDO $pdo): array
{
    $registry = telegramRegistry();
    $rows = telegramBotRows($pdo);
    $results = [];
    foreach ($registry['bots'] as $alias => $bot) {
        if ($bot['status'] !== 'ok') {
            $results[$alias] = ['status' => $bot['status']];
            continue;
        }
        $res = telegramCall($alias, 'getMe', [], 8);
        if (!$res['ok']) {
            $status = $res['category'] === 'unauthorized' || $res['category'] === 'not_found' ? 'unauthorized' : 'error';
            $pdo->prepare(
                "INSERT INTO telegram_bots (alias, status, last_error) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE status = VALUES(status), last_error = VALUES(last_error)"
            )->execute([$alias, $status, substr($res['category'] . ': ' . $res['description'], 0, 255)]);
            $results[$alias] = ['status' => $status, 'error' => $res['description']];
            continue;
        }
        $id = (string) ($res['result']['id'] ?? '');
        $username = (string) ($res['result']['username'] ?? '');
        if (empty($res['result']['is_bot']) || $id === '' || $id !== $bot['claimedBotId']) {
            $results[$alias] = ['status' => 'error', 'error' => 'getMe did not return this token\'s bot'];
            continue;
        }
        if ($bot['expectedUsername'] !== '' && strcasecmp($bot['expectedUsername'], $username) !== 0) {
            $pdo->prepare(
                "INSERT INTO telegram_bots (alias, status, observed_bot_id, observed_username, last_error) VALUES (?, 'username_mismatch', ?, ?, ?)
                 ON DUPLICATE KEY UPDATE status = VALUES(status), observed_bot_id = VALUES(observed_bot_id),
                     observed_username = VALUES(observed_username), last_error = VALUES(last_error)"
            )->execute([$alias, $id, $username, 'expected @' . $bot['expectedUsername']]);
            $results[$alias] = ['status' => 'username_mismatch', 'username' => $username];
            continue;
        }
        $existing = $rows[$alias] ?? null;
        if ($existing && (string) $existing['bot_id'] !== '' && (string) $existing['bot_id'] !== $id) {
            $pdo->prepare(
                "UPDATE telegram_bots SET status = 'identity_mismatch', observed_bot_id = ?, observed_username = ?,
                        last_error = 'token now belongs to a different bot' WHERE alias = ?"
            )->execute([$id, $username, $alias]);
            $results[$alias] = ['status' => 'identity_mismatch', 'username' => $username];
            continue;
        }
        $pdo->prepare(
            "INSERT INTO telegram_bots (alias, bot_id, username, status, verified_at, observed_bot_id, observed_username, last_error)
             VALUES (?, ?, ?, 'verified', NOW(), NULL, NULL, NULL)
             ON DUPLICATE KEY UPDATE bot_id = VALUES(bot_id), username = VALUES(username), status = 'verified',
                 verified_at = NOW(), observed_bot_id = NULL, observed_username = NULL, last_error = NULL"
        )->execute([$alias, $id, $username]);
        $results[$alias] = ['status' => 'verified', 'username' => $username, 'botId' => $id];
    }

    // Two aliases for one bot: allowed, but reported. Dedup and rate limits are
    // keyed by the verified bot id, so the duplicate cannot bypass either.
    $seen = [];
    foreach ($results as $alias => $r) {
        if (($r['status'] ?? '') === 'verified') {
            if (isset($seen[$r['botId']])) {
                $results[$alias]['duplicateOf'] = $seen[$r['botId']];
                $pdo->prepare('UPDATE telegram_bots SET last_error = ? WHERE alias = ?')
                    ->execute(['same bot as ' . $seen[$r['botId']], $alias]);
            } else {
                $seen[$r['botId']] = $alias;
            }
        }
    }
    // Profiles removed from .env keep their history rows, without any token.
    foreach ($rows as $alias => $row) {
        if (!isset($registry['bots'][$alias])) {
            $pdo->prepare("UPDATE telegram_bots SET status = 'unregistered' WHERE alias = ?")->execute([$alias]);
        }
    }
    return $results;
}

/** Explicitly accept that an alias now points to a different bot. Its destinations must be re-enabled. */
function telegramAcceptIdentity(PDO $pdo, string $alias): bool
{
    $stmt = $pdo->prepare(
        "UPDATE telegram_bots SET bot_id = observed_bot_id, username = observed_username, status = 'verified',
                verified_at = NOW(), observed_bot_id = NULL, observed_username = NULL, last_error = NULL
          WHERE alias = ? AND status = 'identity_mismatch' AND observed_bot_id IS NOT NULL"
    );
    $stmt->execute([$alias]);
    if ($stmt->rowCount() !== 1) {
        return false;
    }
    $pdo->prepare('UPDATE telegram_destinations SET enabled = 0 WHERE bot_alias = ?')->execute([$alias]);
    return true;
}

/**
 * getChat for each registered destination through its own bot. Channels and
 * public groups are refused: customer details go only to a private chat or a
 * restricted group. A topic id requires a forum supergroup.
 */
function telegramVerifyDestinations(PDO $pdo): array
{
    $registry = telegramRegistry();
    $bots = telegramBotRows($pdo);
    $results = [];
    foreach (telegramDestinationRows($pdo, $registry) as $alias => $entry) {
        $dest = $entry['registry'];
        if ($dest['status'] !== 'ok' || $entry['row'] === null) {
            $results[$alias] = ['status' => $dest['status']];
            continue;
        }
        $bot = $bots[$dest['botAlias']] ?? null;
        if (!$bot || $bot['status'] !== 'verified') {
            $results[$alias] = ['status' => 'bot_not_verified'];
            continue;
        }
        $res = telegramCall($dest['botAlias'], 'getChat', ['chat_id' => $dest['chatId']], 8);
        if (!$res['ok']) {
            $results[$alias] = ['status' => 'chat_error', 'error' => $res['description']];
            continue;
        }
        $chat = $res['result'];
        $type = (string) ($chat['type'] ?? '');
        $isForum = !empty($chat['is_forum']);
        $problem = '';
        if ($type === 'channel') {
            $problem = 'channel_not_allowed';
        } elseif (in_array($type, ['group', 'supergroup'], true) && !empty($chat['username'])) {
            $problem = 'public_group_not_allowed';
        } elseif ($dest['threadId'] !== '' && !($type === 'supergroup' && $isForum)) {
            $problem = 'topic_needs_forum_group';
        } elseif (!in_array($type, ['private', 'group', 'supergroup'], true)) {
            $problem = 'unsupported_chat';
        }
        $pdo->prepare(
            'UPDATE telegram_destinations SET chat_type = ?, chat_is_forum = ?, chat_verified_at = ?, bot_id = ?
              WHERE alias = ? AND revision = ?'
        )->execute([$type, $isForum ? 1 : 0, $problem === '' ? dbNow($pdo) : null, $problem === '' ? $bot['bot_id'] : null,
            $alias, $dest['revision']]);
        if ($problem !== '') {
            $pdo->prepare('UPDATE telegram_destinations SET enabled = 0 WHERE alias = ? AND revision = ?')->execute([$alias, $dest['revision']]);
        }
        $results[$alias] = ['status' => $problem === '' ? 'verified' : $problem, 'chatType' => $type];
    }
    return $results;
}

/**
 * Admin activation for a registered destination. Only non-secret settings are
 * stored. Enabling requires a verified bot and chat; same-chat overlap with a
 * different bot requires explicit approval.
 */
function telegramSaveDestination(PDO $pdo, string $alias, array $input): array
{
    $registry = telegramRegistry();
    $rows = telegramDestinationRows($pdo, $registry);
    if (!isset($rows[$alias]) || $rows[$alias]['row'] === null) {
        return ['ok' => false, 'error' => 'এই গন্তব্যটি .env-এ নিবন্ধিত বা সম্পূর্ণ নয়।'];
    }
    $row = $rows[$alias]['row'];
    $dest = $rows[$alias]['registry'];
    $enabled = !empty($input['enabled']);
    $subLead = !empty($input['subLead']);
    $subOrder = !empty($input['subOrder']);
    $allowOverlap = !empty($input['allowOverlap']);
    $label = mb_substr(trim(strip_tags((string) ($input['label'] ?? ''))), 0, 80);

    if ($enabled) {
        $bots = telegramBotRows($pdo);
        $bot = $bots[$dest['botAlias']] ?? null;
        if (!$bot || $bot['status'] !== 'verified') {
            return ['ok' => false, 'error' => 'আগে বট যাচাই করুন (Verify bots)।'];
        }
        if ($row['chat_verified_at'] === null || (string) $row['bot_id'] !== (string) $bot['bot_id']) {
            return ['ok' => false, 'error' => 'আগে এই গন্তব্যের চ্যাট যাচাই করুন (Verify destinations)।'];
        }
        if ($subLead || $subOrder) {
            foreach ($rows as $otherAlias => $other) {
                $o = $other['row'];
                if ($otherAlias === $alias || $o === null || !(int) $o['enabled']) {
                    continue;
                }
                $sameChat = (string) $o['chat_id'] === (string) $row['chat_id'] && (string) $o['thread_id'] === (string) $row['thread_id'];
                $sharesEvent = ($subLead && (int) $o['sub_lead']) || ($subOrder && (int) $o['sub_order']);
                if ($sameChat && $sharesEvent && (string) $o['bot_id'] !== (string) $row['bot_id']
                    && (!$allowOverlap || !(int) $o['allow_overlap'])) {
                    return ['ok' => false, 'error' => "একই চ্যাটে '$otherAlias' অন্য বট দিয়ে একই ইভেন্ট পায় — এতে দুটি বার্তা যাবে। "
                        . 'ইচ্ছাকৃত হলে দুটি গন্তব্যেই "একই চ্যাটে দুই বট" অনুমতি দিন।', 'overlapWith' => $otherAlias];
                }
            }
        }
    }
    $pdo->prepare(
        'UPDATE telegram_destinations SET enabled = ?, sub_lead = ?, sub_order = ?, allow_overlap = ?, label = ?
          WHERE id = ?'
    )->execute([$enabled ? 1 : 0, $subLead ? 1 : 0, $subOrder ? 1 : 0, $allowOverlap ? 1 : 0, $label, (int) $row['id']]);

    // Disabling or unsubscribing cancels this destination's unsent jobs.
    if (!$enabled || !$subLead || !$subOrder) {
        $pdo->prepare(
            "UPDATE telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
                SET d.status = 'cancelled', d.result = 'unsubscribed'
              WHERE d.dest_alias = ? AND d.status IN ('queued', 'retry', 'held')
                AND ((? = 0) OR (e.event_type = 'lead' AND ? = 0) OR (e.event_type IN ('order_confirmed', 'order_new') AND ? = 0))"
        )->execute([$alias, $enabled ? 1 : 0, $subLead ? 1 : 0, $subOrder ? 1 : 0]);
    }
    return ['ok' => true, 'error' => ''];
}
