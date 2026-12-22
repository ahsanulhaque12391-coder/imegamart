<?php
/**
 * Checkout leads: automatic draft capture (no customer checkbox; rows record
 * capture_mode = 'automatic' and captured_at), the draft lifecycle, and
 * the two Telegram events it produces ("অসম্পূর্ণ চেকআউট — সম্ভাব্য লিড" and
 * "অর্ডার নিশ্চিত হয়েছে").
 *
 * A draft is NOT an order: it reserves no stock, creates no invoice, courier
 * booking, Purchase event, SMS or customer email. Telegram observes existing
 * order events and never repeats their business side effects.
 *
 * States (guarded transitions):
 *   active                 captured draft, customer still at checkout
 *   lead_eligible          idle past the threshold; the lead alert was created (once)
 *   checkout_submitted     submission held for review (no order yet)
 *   awaiting_confirmation  accepted order, waiting for staff confirmation (COD / send money)
 *   awaiting_payment       accepted online order still unpaid at the gateway
 *   converted              the linked order was confirmed
 *   discarded              cart cleared, risk, discarded (or, historically, consent withdrawn)
 *   expired                retention elapsed; personal data removed
 * Staff follow-up (new / contacted / not_interested) is a separate column and
 * can never confirm an order or mark a payment.
 *
 * Every time comparison uses the DATABASE clock (dbNow()); functions accept an
 * explicit $now so tests can move time without waiting.
 */

require_once __DIR__ . '/db_time.php';
require_once __DIR__ . '/logger.php';
require_once __DIR__ . '/phone.php';
require_once __DIR__ . '/order_guard.php';
require_once __DIR__ . '/order_lines.php';
require_once __DIR__ . '/order_workflow.php';
require_once __DIR__ . '/client_ip.php';
require_once __DIR__ . '/telegram_dispatch.php';

/**
 * How new drafts are captured. Rows saved while the old opt-in checkbox existed
 * keep their consent_purpose / consent_version / consent_at unchanged; new rows
 * leave those NULL and record capture_mode / captured_at instead.
 */
const LEAD_CAPTURE_MODE = 'automatic';
const LEAD_OWNER_COOKIE = 'im_checkout';

const LEAD_ACTIVE = 'active';
const LEAD_ELIGIBLE = 'lead_eligible';
const LEAD_SUBMITTED = 'checkout_submitted';
const LEAD_AWAITING_CONFIRMATION = 'awaiting_confirmation';
const LEAD_AWAITING_PAYMENT = 'awaiting_payment';
const LEAD_CONVERTED = 'converted';
const LEAD_DISCARDED = 'discarded';
const LEAD_EXPIRED = 'expired';
const LEAD_OPEN_STATES = [LEAD_ACTIVE, LEAD_ELIGIBLE];
const LEAD_FOLLOW_UPS = ['new', 'contacted', 'not_interested'];

const LEAD_IDLE_DEFAULT = 15;
const LEAD_RETENTION_DEFAULT = 30;

function leadNow(PDO $pdo, ?string $now = null): string
{
    return $now ?? dbNow($pdo);
}

/** Add seconds to a DB-clock timestamp without any timezone conversion. */
function leadAt(string $base, int $seconds): string
{
    $dt = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', substr($base, 0, 19), new DateTimeZone('UTC'));
    if ($dt === false) {
        $dt = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    }
    return $dt->modify(($seconds >= 0 ? '+' : '') . $seconds . ' seconds')->format('Y-m-d H:i:s');
}

/**
 * Effective operational settings. The private .env gives the defaults
 * (CHECKOUT_LEAD_IDLE_MINUTES / CHECKOUT_LEAD_RETENTION_DAYS); an admin value
 * saved in site_settings wins. Both are clamped.
 */
function leadSettings(PDO $pdo): array
{
    $idle = (int) (telegramEnvValue('CHECKOUT_LEAD_IDLE_MINUTES') ?: LEAD_IDLE_DEFAULT);
    $retention = (int) (telegramEnvValue('CHECKOUT_LEAD_RETENTION_DAYS') ?: LEAD_RETENTION_DEFAULT);
    $capture = true;
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'checkout_lead_settings' LIMIT 1");
        $stmt->execute();
        $saved = json_decode((string) $stmt->fetchColumn(), true);
        if (is_array($saved)) {
            $idle = isset($saved['idleMinutes']) ? (int) $saved['idleMinutes'] : $idle;
            $retention = isset($saved['retentionDays']) ? (int) $saved['retentionDays'] : $retention;
            $capture = !array_key_exists('captureEnabled', $saved) || (bool) $saved['captureEnabled'];
        }
    } catch (PDOException $e) {
        /* defaults */
    }
    return [
        'captureEnabled' => $capture,
        'idleMinutes' => max(5, min(1440, $idle)),
        'retentionDays' => max(1, min(365, $retention)),
    ];
}

/** The draft owner is a random secret in an httpOnly cookie; only its hash is stored. */
function leadOwnerHash(string $secret): string
{
    return hash('sha256', 'checkout-owner:' . $secret);
}

function leadOwnerHashFromCookie(): ?string
{
    $secret = $_COOKIE[LEAD_OWNER_COOKIE] ?? '';
    return (is_string($secret) && preg_match('/^[0-9a-f]{64}$/', $secret)) ? leadOwnerHash($secret) : null;
}

function leadCleanName(string $name): string
{
    $name = preg_replace('/[\x00-\x1F\x7F]/u', ' ', $name) ?? '';
    $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');
    return mb_substr(strip_tags($name), 0, 100);
}

/**
 * Read-only version of the order gate's phone checks. Draft saves must never
 * count as order attempts (that would lock a real customer out), so this only
 * READS the blacklist, allowlist, pattern rules and active cooldowns.
 */
function leadRiskBlocked(PDO $pdo, string $phone): bool
{
    $config = guardConfig($pdo);
    if (empty($config['enabled'])) {
        return false; // mirrors guardEvaluateOrder(): structural validation only
    }
    if (guardActiveCooldown($pdo, 'phone', $phone) > 0) {
        return true;
    }
    if (PHP_SAPI !== 'cli') {
        $ip = trustedClientIpLabel();
        if ($ip !== '' && guardActiveCooldown($pdo, 'ip', $ip) > 0) {
            return true;
        }
    }
    if (guardIsBlacklisted($pdo, $phone)) {
        return true;
    }
    return !guardIsAllowlisted($pdo, $phone) && bdPhoneSuspiciousPattern($phone, $config) !== '';
}

function leadFindOpen(PDO $pdo, string $ownerHash): ?array
{
    $stmt = $pdo->prepare('SELECT * FROM checkout_attempts WHERE open_owner = ? LIMIT 1');
    $stmt->execute([$ownerHash]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

/** Cancel lead deliveries for an attempt that were not sent yet. */
function leadCancelUnsent(PDO $pdo, int $attemptId, string $reason): int
{
    try {
        $stmt = $pdo->prepare(
            "UPDATE telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
                SET d.status = 'cancelled', d.result = ?, d.lease_owner = NULL, d.leased_until = NULL
              WHERE e.attempt_id = ? AND e.event_type = 'lead' AND d.status IN ('queued', 'retry', 'held')"
        );
        $stmt->execute([substr('suppressed_' . $reason, 0, 40), $attemptId]);
        return $stmt->rowCount();
    } catch (PDOException $e) {
        return 0; // Telegram tables not migrated yet: nothing to cancel
    }
}

/** Close an open attempt; $wipe removes the personal data (minimisation). */
function leadCloseAttempt(PDO $pdo, array $attempt, string $state, string $reason, bool $wipe, string $now): void
{
    $sets = 'state = ?, closed_reason = ?, open_owner = NULL';
    $params = [$state, substr($reason, 0, 40)];
    if ($reason === 'consent_withdrawn') {
        $sets .= ', consent_withdrawn_at = ?';
        $params[] = $now;
    }
    if ($wipe) {
        $sets .= ', customer_name = NULL, phone = NULL, items_json = NULL, data_hash = NULL';
    }
    $params[] = (int) $attempt['id'];
    $pdo->prepare("UPDATE checkout_attempts SET $sets WHERE id = ?")->execute($params);
    leadCancelUnsent($pdo, (int) $attempt['id'], $reason);
}

function leadNewRefs(): array
{
    return ['CA' . bin2hex(random_bytes(12)), 'LD' . strtoupper(bin2hex(random_bytes(4)))];
}

/**
 * Save (create or update) this browser session's draft.
 *
 * Capture is automatic: there is no customer checkbox, and a legacy client's
 * `consent` field (true, false or missing) is ignored — it neither blocks the
 * save nor is written anywhere as consent.
 *
 * @param array $in {name, phone, items:[{productId, variant, quantity}], source, clientSeq}
 * @return array{saved:bool, attemptRef:?string, state:?string, reason:string}
 */
function leadSaveDraft(PDO $pdo, array $in, string $ownerHash, ?string $now = null): array
{
    $now = leadNow($pdo, $now);
    $none = static function (string $reason, ?array $open = null): array {
        return ['saved' => false, 'attemptRef' => $open['attempt_ref'] ?? null, 'state' => $open['state'] ?? null, 'reason' => $reason];
    };
    $open = leadFindOpen($pdo, $ownerHash);

    $items = $in['items'] ?? null;
    if (is_array($items) && $items === []) {
        if ($open) {
            leadCloseAttempt($pdo, $open, LEAD_DISCARDED, 'cart_cleared', true, $now);
        }
        return $none('cart_empty');
    }
    $normalized = orderNormalizeLines($items);
    if (!$normalized['ok']) {
        return $none('invalid_items', $open);
    }

    $name = leadCleanName((string) ($in['name'] ?? ''));
    $canonical = bdPhoneCanonicalize((string) ($in['phone'] ?? ''));
    if (mb_strlen($name) < 2 || !$canonical['ok']) {
        return $none('incomplete', $open);
    }
    $phone = $canonical['local'];

    // Invalid, suspicious, blacklisted or cooling-down numbers never become
    // actionable leads — and an existing draft that turns risky is closed.
    if (leadRiskBlocked($pdo, $phone)) {
        if ($open) {
            leadCloseAttempt($pdo, $open, LEAD_DISCARDED, 'risk', true, $now);
        }
        return $none('blocked');
    }

    $source = ($in['source'] ?? '') === 'buy_now' ? 'buy_now' : 'cart';
    $seq = max(1, min(PHP_INT_MAX, (int) ($in['clientSeq'] ?? 1)));
    $lines = $normalized['lines'];
    $itemsJson = json_encode($lines, JSON_UNESCAPED_UNICODE);
    $hash = hash('sha256', json_encode([$name, $phone, $lines], JSON_UNESCAPED_UNICODE));

    if ($open) {
        // Only meaningful changes move the inactivity clock; an older request
        // (lower clientSeq) can never overwrite a newer one.
        $stmt = $pdo->prepare(
            "UPDATE checkout_attempts
                SET last_activity_at = IF(data_hash <=> ?, last_activity_at, ?),
                    customer_name = ?, phone = ?, items_json = ?, source = ?, data_hash = ?,
                    client_seq = ?
              WHERE id = ? AND open_owner = ? AND client_seq < ?"
        );
        $stmt->execute([$hash, $now, $name, $phone, $itemsJson, $source, $hash, $seq,
            (int) $open['id'], $ownerHash, $seq]);
        if ($stmt->rowCount() === 0) {
            return $none('stale', $open);
        }
        return ['saved' => true, 'attemptRef' => $open['attempt_ref'], 'state' => $open['state'], 'reason' => ''];
    }

    for ($try = 0; $try < 3; $try++) {
        [$attemptRef, $leadRef] = leadNewRefs();
        try {
            $pdo->prepare(
                "INSERT INTO checkout_attempts
                    (attempt_ref, lead_ref, owner_hash, open_owner, source, state, customer_name, phone, items_json,
                     data_hash, client_seq, capture_mode, captured_at, last_activity_at)
                 VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$attemptRef, $leadRef, $ownerHash, $ownerHash, $source, $name, $phone, $itemsJson,
                $hash, $seq, LEAD_CAPTURE_MODE, $now, $now]);
            return ['saved' => true, 'attemptRef' => $attemptRef, 'state' => LEAD_ACTIVE, 'reason' => ''];
        } catch (PDOException $e) {
            if ($e->getCode() !== '23000') {
                throw $e;
            }
            // Another tab of the same session won the race: update its draft instead.
            $open = leadFindOpen($pdo, $ownerHash);
            if ($open) {
                return leadSaveDraft($pdo, $in, $ownerHash, $now);
            }
        }
    }
    return $none('conflict');
}

/**
 * Explicit discard by the customer (or cart cleared): suppress unsent alerts.
 * The removed checkbox's "consent_withdrawn" signal — still sent by a stale,
 * cached page — is obsolete and no longer deletes a current draft.
 */
function leadDiscardOwned(PDO $pdo, string $ownerHash, string $reason, ?string $now = null): bool
{
    if ($reason === 'consent_withdrawn') {
        return false;
    }
    $open = leadFindOpen($pdo, $ownerHash);
    if (!$open) {
        return false;
    }
    $reason = in_array($reason, ['cart_cleared', 'customer_discarded'], true) ? $reason : 'customer_discarded';
    leadCloseAttempt($pdo, $open, LEAD_DISCARDED, $reason, true, leadNow($pdo, $now));
    return true;
}

/**
 * The customer replaced valid details with invalid or empty ones. Forget the
 * old name and number (the draft stays open, so fixing them saves again) and
 * cancel any lead alert not yet sent — an alert must never go out with stale
 * details. An older request (lower clientSeq) cannot undo a newer save.
 */
function leadClearContact(PDO $pdo, string $ownerHash, int $clientSeq, ?string $now = null): bool
{
    $open = leadFindOpen($pdo, $ownerHash);
    if (!$open || !in_array($open['state'], LEAD_OPEN_STATES, true)) {
        return false;
    }
    $seq = max(1, $clientSeq);
    $stmt = $pdo->prepare(
        'UPDATE checkout_attempts SET customer_name = NULL, phone = NULL, data_hash = NULL, client_seq = ?
          WHERE id = ? AND open_owner = ? AND client_seq < ?'
    );
    $stmt->execute([$seq, (int) $open['id'], $ownerHash, $seq]);
    if ($stmt->rowCount() === 0) {
        return false;
    }
    leadCancelUnsent($pdo, (int) $open['id'], 'contact_cleared');
    return true;
}

/**
 * An order was ACCEPTED (201). Only same-session evidence (this browser's
 * draft cookie) links it. A phone match alone is only annotated for staff
 * review — families share numbers and anyone can type anyone's number.
 */
function leadOnOrderAccepted(PDO $pdo, ?string $ownerHash, string $orderId, bool $paymentPending, string $phone, ?string $now = null): string
{
    $now = leadNow($pdo, $now);
    if ($ownerHash !== null) {
        $open = leadFindOpen($pdo, $ownerHash);
        if ($open) {
            $pdo->beginTransaction();
            try {
                $stmt = $pdo->prepare(
                    "UPDATE checkout_attempts
                        SET state = ?, order_id = ?, submitted_at = ?, open_owner = NULL
                      WHERE id = ? AND open_owner = ?"
                );
                $stmt->execute([$paymentPending ? LEAD_AWAITING_PAYMENT : LEAD_AWAITING_CONFIRMATION,
                    $orderId, $now, (int) $open['id'], $ownerHash]);
                // Accepted checkout stops "did not checkout" alerts immediately.
                leadCancelUnsent($pdo, (int) $open['id'], 'checkout_submitted');
                $pdo->commit();
                return 'linked';
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $e;
            }
        }
    }
    if ($phone !== '') {
        $pdo->prepare(
            "UPDATE checkout_attempts SET possible_order_id = ?
              WHERE phone = ? AND state IN ('active', 'lead_eligible') AND possible_order_id IS NULL
                AND last_activity_at >= ?"
        )->execute([$orderId, $phone, leadAt($now, -86400)]);
    }
    return 'annotated';
}

/** A submission was held for manual review (202): no order yet, but no lead alert either. */
function leadOnReviewHeld(PDO $pdo, ?string $ownerHash, string $reviewRef, ?string $now = null): void
{
    if ($ownerHash === null) {
        return;
    }
    $open = leadFindOpen($pdo, $ownerHash);
    if (!$open) {
        return;
    }
    $pdo->prepare(
        "UPDATE checkout_attempts SET state = ?, review_ref = ?, submitted_at = ?, open_owner = NULL
          WHERE id = ? AND open_owner = ?"
    )->execute([LEAD_SUBMITTED, $reviewRef, leadNow($pdo, $now), (int) $open['id'], $ownerHash]);
    leadCancelUnsent($pdo, (int) $open['id'], 'checkout_submitted');
}

/** Staff approved a held submission: it is now an order awaiting confirmation. */
function leadOnReviewApproved(PDO $pdo, string $reviewRef, string $orderId): void
{
    $pdo->prepare(
        "UPDATE checkout_attempts SET order_id = ?, state = ?
          WHERE review_ref = ? AND state = ?"
    )->execute([$orderId, LEAD_AWAITING_CONFIRMATION, $reviewRef, LEAD_SUBMITTED]);
}

/**
 * The backend confirmed an order (the ONLY trigger for the confirmation
 * notification). Creates one canonical event with one delivery per subscribed
 * destination, converts the linked draft, cancels its unsent lead alerts, and
 * schedules an edit of every lead message that was already delivered.
 * Must be called after the confirming transaction has committed.
 */
function leadOnOrderConfirmed(PDO $pdo, string $orderId, ?string $now = null): array
{
    $now = leadNow($pdo, $now);
    $stmt = $pdo->prepare('SELECT * FROM checkout_attempts WHERE order_id = ? ORDER BY id DESC LIMIT 1');
    $stmt->execute([$orderId]);
    $attempt = $stmt->fetch(PDO::FETCH_ASSOC) ?: null;

    $pdo->beginTransaction();
    try {
        $event = telegramEnqueue($pdo, 'order_confirmed:' . $orderId, 'order_confirmed',
            $attempt ? (int) $attempt['id'] : null, $orderId);
        $edits = 0;
        if ($attempt && $attempt['state'] !== LEAD_CONVERTED) {
            $pdo->prepare(
                "UPDATE checkout_attempts SET state = ?, converted_at = ?, open_owner = NULL WHERE id = ? AND state <> ?"
            )->execute([LEAD_CONVERTED, $now, (int) $attempt['id'], LEAD_CONVERTED]);
            leadCancelUnsent($pdo, (int) $attempt['id'], 'converted');
            $mark = $pdo->prepare(
                "UPDATE telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
                    SET d.edit_status = 'pending', d.edit_next_at = ?
                  WHERE e.attempt_id = ? AND e.event_type = 'lead' AND d.status = 'sent'
                    AND d.provider_message_id IS NOT NULL AND d.edit_status IS NULL"
            );
            $mark->execute([$now, (int) $attempt['id']]);
            $edits = $mark->rowCount();
        }
        $pdo->commit();
        return ['event' => $event, 'converted' => $attempt !== null, 'editsScheduled' => $edits];
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

// ── Safe hooks for the existing order flow: never throw, never block ─────────

function leadHookOrderAccepted(PDO $pdo, string $orderId, bool $paymentPending, string $phone): void
{
    try {
        leadOnOrderAccepted($pdo, leadOwnerHashFromCookie(), $orderId, $paymentPending, $phone);
    } catch (Throwable $e) {
        serverLog('Checkout lead link skipped: ' . $e->getMessage(), 'WARN');
    }
}

function leadHookReviewHeld(PDO $pdo, string $reviewRef): void
{
    try {
        leadOnReviewHeld($pdo, leadOwnerHashFromCookie(), $reviewRef);
    } catch (Throwable $e) {
        serverLog('Checkout lead review link skipped: ' . $e->getMessage(), 'WARN');
    }
}

function leadHookReviewApproved(PDO $pdo, string $reviewRef, string $orderId): void
{
    try {
        leadOnReviewApproved($pdo, $reviewRef, $orderId);
    } catch (Throwable $e) {
        serverLog('Checkout lead approval link skipped: ' . $e->getMessage(), 'WARN');
    }
}

/** Call AFTER the new order has committed. The alert is flagged when the customer looks risky. */
function telegramOrderPlaced(PDO $pdo, string $orderId): void
{
    try {
        telegramEnqueue($pdo, 'order_new:' . $orderId, 'order_new', null, $orderId);
    } catch (Throwable $e) {
        serverLog('Telegram risk check skipped: ' . telegramRedact($e->getMessage()), 'WARN');
    }
}

/**
 * Call AFTER the transaction that set status = 'confirmed' has committed. Every
 * confirmation path calls this, so it also sends the order's Purchase.
 */
function telegramOrderConfirmed(PDO $pdo, string $orderId): void
{
    try {
        leadOnOrderConfirmed($pdo, $orderId);
    } catch (Throwable $e) {
        serverLog('Telegram order confirmation skipped: ' . telegramRedact($e->getMessage()), 'WARN');
    }
    try {
        require_once __DIR__ . '/server_tracking.php';
        purchaseOnOrderConfirmed($pdo, $orderId);
    } catch (Throwable $e) {
        serverLog('Purchase on confirmation skipped: ' . $e->getMessage(), 'WARN');
    }
}

// ── Cron: inactivity scan and retention ──────────────────────────────────────

/**
 * Drafts idle past the threshold become lead_eligible and get ONE lead event.
 * Two workers cannot both claim a draft (guarded UPDATE), and the event key is
 * unique per attempt, so a revisit never produces a second "new lead".
 */
function leadScanIdle(PDO $pdo, int $idleMinutes, ?string $now = null, int $limit = 100): array
{
    $now = leadNow($pdo, $now);
    $cutoff = leadAt($now, -60 * max(1, $idleMinutes));
    $counts = ['leads' => 0, 'blocked' => 0];

    $stmt = $pdo->prepare(
        "SELECT id FROM checkout_attempts
          WHERE state = 'active' AND last_activity_at <= ? AND consent_withdrawn_at IS NULL AND phone IS NOT NULL
          ORDER BY last_activity_at ASC LIMIT " . max(1, (int) $limit)
    );
    $stmt->execute([$cutoff]);
    foreach (array_column($stmt->fetchAll(PDO::FETCH_ASSOC), 'id') as $id) {
        $pdo->beginTransaction();
        try {
            $claim = $pdo->prepare(
                "UPDATE checkout_attempts SET state = 'lead_eligible', lead_eligible_at = ?
                  WHERE id = ? AND state = 'active' AND last_activity_at <= ? AND phone IS NOT NULL"
            );
            $claim->execute([$now, (int) $id, $cutoff]);
            if ($claim->rowCount() !== 1) {
                $pdo->rollBack();
                continue;
            }
            $row = $pdo->prepare('SELECT * FROM checkout_attempts WHERE id = ?');
            $row->execute([(int) $id]);
            $attempt = $row->fetch(PDO::FETCH_ASSOC);
            if (!$attempt['phone'] || leadRiskBlocked($pdo, (string) $attempt['phone'])) {
                leadCloseAttempt($pdo, $attempt, LEAD_DISCARDED, 'risk', true, $now);
                $pdo->commit();
                $counts['blocked']++;
                continue;
            }
            telegramEnqueue($pdo, 'lead:' . $attempt['attempt_ref'], 'lead', (int) $id, null);
            $pdo->commit();
            $counts['leads']++;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            serverLog('Lead scan failed for attempt ' . $id . ': ' . telegramRedact($e->getMessage()), 'WARN');
        }
    }
    return $counts;
}

/**
 * Retention: unconverted drafts older than the limit lose their personal data
 * and pending alerts. Real orders are never touched. Deleting a local lead does
 * not remove a Telegram message that was already delivered.
 */
function leadExpire(PDO $pdo, int $retentionDays, ?string $now = null, int $limit = 500): int
{
    $now = leadNow($pdo, $now);
    $cutoff = leadAt($now, -86400 * max(1, $retentionDays));
    $stmt = $pdo->prepare(
        "SELECT id FROM checkout_attempts
          WHERE state <> 'converted' AND COALESCE(last_activity_at, created_at) < ?
            AND (customer_name IS NOT NULL OR phone IS NOT NULL OR items_json IS NOT NULL)
          LIMIT " . max(1, (int) $limit)
    );
    $stmt->execute([$cutoff]);
    $count = 0;
    foreach (array_column($stmt->fetchAll(PDO::FETCH_ASSOC), 'id') as $id) {
        leadCancelUnsent($pdo, (int) $id, 'expired');
        $pdo->prepare(
            "UPDATE checkout_attempts
                SET state = IF(state IN ('active', 'lead_eligible'), 'expired', state),
                    closed_reason = COALESCE(closed_reason, 'retention'), open_owner = NULL,
                    customer_name = NULL, phone = NULL, items_json = NULL, data_hash = NULL
              WHERE id = ?"
        )->execute([(int) $id]);
        $count++;
    }
    return $count;
}

// ── Catalogue resolution and message rendering ───────────────────────────────

/**
 * Resolve draft lines against the real catalogue. Unavailable products stay
 * listed but are marked; the subtotal is an ESTIMATE of available items only.
 */
function leadCatalogueItems(PDO $pdo, array $lines): array
{
    $ids = array_values(array_unique(array_map(static fn ($l) => (int) ($l['productId'] ?? 0), $lines)));
    $products = [];
    if ($ids) {
        $stmt = $pdo->prepare('SELECT id, name, price, stock FROM products WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
        $stmt->execute($ids);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $p) {
            $products[(int) $p['id']] = $p;
        }
    }
    $out = [];
    $subtotal = 0.0;
    foreach ($lines as $line) {
        $p = $products[(int) ($line['productId'] ?? 0)] ?? null;
        $qty = (int) ($line['quantity'] ?? 1);
        if ($p === null) {
            $out[] = ['name' => 'পণ্য #' . (int) ($line['productId'] ?? 0), 'variant' => (string) ($line['variant'] ?? ''), 'quantity' => $qty, 'price' => null, 'note' => 'এখন পাওয়া যাচ্ছে না'];
            continue;
        }
        $name = html_entity_decode((string) $p['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $available = (int) $p['stock'] >= $qty;
        $price = (float) $p['price'];
        if ($available) {
            $subtotal += $price * $qty;
        }
        $out[] = ['name' => $name, 'variant' => (string) ($line['variant'] ?? ''), 'quantity' => $qty, 'price' => $price,
            'note' => $available ? '' : ((int) $p['stock'] > 0 ? 'পর্যাপ্ত স্টক নেই' : 'স্টক শেষ')];
    }
    return ['lines' => $out, 'subtotal' => $subtotal];
}

/**
 * Customer- and catalogue-supplied text for a plain-text Telegram message. No
 * parse_mode is ever sent, so there is no markup to inject; this also stops
 * Telegram auto-linking @mentions, /commands, #tags and URLs, and strips
 * controls, zero-width and bidi-override characters.
 */
function telegramNeutralize(string $text, int $max = 80): string
{
    $text = preg_replace('/[\x00-\x1F\x7F\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u', ' ', $text) ?? '';
    $text = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
    $text = strtr($text, ['@' => '＠', '/' => '∕', '#' => '＃', '.' => '․', ':' => '∶', '$' => '＄', '<' => '‹', '>' => '›']);
    return mb_strlen($text) > $max ? mb_substr($text, 0, $max - 1) . '…' : $text;
}

function telegramMoney(float $amount): string
{
    return '৳' . number_format($amount, $amount == floor($amount) ? 0 : 2);
}

function telegramDhakaTime(PDO $pdo, ?string $dbTime): string
{
    if (!$dbTime) {
        return '—';
    }
    try {
        return orderDbToDhaka($dbTime, dbClockOffset($pdo)) . ' (ঢাকা)';
    } catch (Throwable $e) {
        return substr($dbTime, 0, 16);
    }
}

/** Summarise item lines within a bound; oversized carts say how many were left out. */
function telegramItemLines(array $lines, bool $withPrice): string
{
    $out = [];
    foreach (array_slice($lines, 0, 15) as $l) {
        $variant = trim((string) ($l['variant'] ?? '')) !== '' ? ' (' . telegramNeutralize((string) $l['variant'], 40) . ')' : '';
        $row = '• ' . telegramNeutralize((string) $l['name'], 70) . $variant . ' × ' . (int) $l['quantity'];
        if ($withPrice && isset($l['price']) && $l['price'] !== null) {
            $row .= ' — ' . telegramMoney((float) $l['price'] * (int) $l['quantity']);
        }
        if (!empty($l['note'])) {
            $row .= ' [' . $l['note'] . ']';
        }
        $out[] = $row;
    }
    if (count($lines) > 15) {
        $out[] = '…আরও ' . (count($lines) - 15) . 'টি পণ্য';
    }
    return implode("\n", $out);
}

function telegramBound(string $text): string
{
    // Telegram's limit is 4096 characters; stay well inside it.
    return mb_strlen($text) > 3900 ? mb_substr($text, 0, 3899) . '…' : $text;
}

/** Lead alert text; $convertedOrderId turns it into the "Converted" edit. */
function leadRenderMessage(PDO $pdo, array $attempt, string $convertedOrderId = ''): string
{
    $lines = json_decode((string) ($attempt['items_json'] ?? '[]'), true) ?: [];
    $catalogue = leadCatalogueItems($pdo, $lines);
    $header = 'I Mega Mart — অসম্পূর্ণ চেকআউট' . ($convertedOrderId !== '' ? ' → রূপান্তরিত ✅' : '');
    $parts = [
        $header,
        'লিড: ' . $attempt['lead_ref'],
        'নাম: ' . telegramNeutralize((string) ($attempt['customer_name'] ?? '—'), 60),
        'মোবাইল: ' . preg_replace('/\D/', '', (string) ($attempt['phone'] ?? '')),
        'পণ্য:',
        telegramItemLines($catalogue['lines'], true),
        'আনুমানিক পণ্যমূল্য: ' . telegramMoney($catalogue['subtotal']) . ' (ডেলিভারি ও ছাড় এখনো নির্ধারিত হয়নি)',
        'সর্বশেষ কার্যক্রম: ' . telegramDhakaTime($pdo, $attempt['last_activity_at'] ?? null),
        $convertedOrderId !== '' ? 'অর্ডার জমা ও নিশ্চিত হয়েছে: ' . $convertedOrderId : 'অর্ডার জমা হয়নি',
    ];
    if ($convertedOrderId === '' && !empty($attempt['possible_order_id'])) {
        $parts[] = 'একই নম্বরে একটি অর্ডার আছে (' . $attempt['possible_order_id'] . ') — মিলিয়ে দেখুন';
    }
    return telegramBound(implode("\n", $parts));
}

const TELEGRAM_PAYMENT_LABELS = ['cod' => 'ক্যাশ অন ডেলিভারি', 'bkash' => 'bKash', 'nagad' => 'Nagad', 'rocket' => 'Rocket', 'upay' => 'upay'];

/** Wallet methods whose payment a human has to verify before dispatch. */
const TELEGRAM_MFS_METHODS = ['bkash', 'nagad', 'rocket', 'upay'];

/**
 * A send-money value shown exactly as stored, or null when it is unusable.
 *
 * Deliberately NOT telegramNeutralize(): that swaps lookalikes in for "." and
 * ":" so Telegram will not auto-link them, which would silently corrupt a value
 * the shop owner has to type into their wallet app to find the payment.
 * orders.php already constrains both fields, so re-asserting the charset here
 * means a legacy or admin-entered row still cannot inject anything, and
 * anything that fails is reported as missing rather than shown mangled.
 */
function telegramMfsValue($raw, string $pattern): ?string
{
    $value = trim((string) $raw);
    if ($value === '') {
        return null;
    }
    return preg_match($pattern, $value) === 1 ? $value : null;
}

function telegramOrderLines(PDO $pdo, int $dbOrderId): array
{
    $items = $pdo->prepare('SELECT product_name AS name, variant, quantity, price FROM order_items WHERE order_id = ?');
    $items->execute([$dbOrderId]);
    return array_map(static function (array $r): array {
        $r['name'] = html_entity_decode((string) $r['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        return $r;
    }, $items->fetchAll(PDO::FETCH_ASSOC));
}

const PATHAO_RISK_LABELS = ['fraud_customer' => 'প্রতারক গ্রাহক', 'risky_customer' => 'ঝুঁকিপূর্ণ গ্রাহক'];

/**
 * Why a new order should be checked by hand before it is confirmed; empty when
 * nothing stands out. Every source is advisory: one that fails is skipped,
 * never read as a verdict, and nothing here ever blocks the order.
 */
function orderRiskReasons(PDO $pdo, array $order): array
{
    $phone = preg_replace('/\D/', '', (string) $order['customer_phone']);
    $reasons = [];
    try {
        if (leadRiskBlocked($pdo, $phone)) {
            $reasons[] = 'নম্বরটি ব্লকলিস্টে আছে বা সন্দেহজনক';
        }
    } catch (Throwable $e) {
        /* guard tables not migrated */
    }
    $stmt = $pdo->prepare(
        "SELECT COUNT(*) FROM orders WHERE customer_phone = ? AND order_id <> ? AND LOWER(status) IN ('cancelled', 'returned')"
    );
    $stmt->execute([(string) $order['customer_phone'], (string) $order['order_id']]);
    $bad = (int) $stmt->fetchColumn();
    if ($bad > 0) {
        $reasons[] = "এই নম্বরের আগের {$bad}টি অর্ডার বাতিল বা ফেরত হয়েছে";
    }
    require_once __DIR__ . '/../courier/PathaoMerchantRating.php';
    if (PathaoMerchantRating::configured()) {
        try {
            $rating = (new PathaoMerchantRating($pdo))->rating($phone);
            if (isset(PATHAO_RISK_LABELS[$rating])) {
                $reasons[] = 'Pathao রেটিং: ' . PATHAO_RISK_LABELS[$rating];
            }
        } catch (Throwable $e) {
            serverLog('Pathao rating skipped for risk alert: ' . $e->getMessage(), 'WARN');
        }
    }
    return $reasons;
}


/**
 * Customer email for the owner's Telegram alert, exactly as stored or null.
 * Not telegramNeutralize(): that swaps lookalikes for "@"/"." and would
 * corrupt the address. orders.php validates it on the way in; re-asserting
 * the charset here means a legacy row still cannot inject anything.
 */
function telegramCustomerEmail($raw): ?string
{
    $value = trim((string) $raw);
    if ($value === '' || mb_strlen($value) > 190) {
        return null;
    }
    return preg_match('/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/', $value) === 1 ? $value : null;
}

/** New-order alert; any $reasons turn it into a "check before confirming" warning. */
function orderPlacedMessage(PDO $pdo, array $order, array $reasons): string
{
    $method = strtolower((string) ($order['payment'] ?? 'cod'));
    $parts = [
        $reasons ? '⚠️ I Mega Mart — ঝুঁকিপূর্ণ অর্ডার, কনফার্মের আগে যাচাই করুন' : '🛒 I Mega Mart — নতুন অর্ডার',
        'অর্ডার: ' . $order['order_id'],
        'নাম: ' . telegramNeutralize(html_entity_decode((string) $order['customer_name'], ENT_QUOTES | ENT_HTML5, 'UTF-8'), 60),
        'মোবাইল: ' . preg_replace('/\D/', '', (string) $order['customer_phone']),
        'ঠিকানা: ' . telegramNeutralize(html_entity_decode(trim($order['address'] . ', ' . $order['district'], ', '), ENT_QUOTES | ENT_HTML5, 'UTF-8'), 160),
    ];
    $email = telegramCustomerEmail($order['customer_email'] ?? null);
    if ($email !== null) {
        $parts[] = 'ইমেইল: ' . $email;
    }
    if (!empty($order['notes'])) {
        $parts[] = 'নোট: ' . telegramNeutralize(html_entity_decode((string) $order['notes'], ENT_QUOTES | ENT_HTML5, 'UTF-8'), 200);
    }
    if ($reasons) {
        $parts[] = 'কারণ:';
        $parts[] = '• ' . implode("\n• ", $reasons);
    }
    array_push($parts,
        'পণ্য:',
        telegramItemLines(telegramOrderLines($pdo, (int) $order['id']), true),
        'মোট: ' . telegramMoney((float) $order['total']),
        'পেমেন্ট: ' . (TELEGRAM_PAYMENT_LABELS[$method] ?? telegramNeutralize($method, 20)),
        'সময়: ' . telegramDhakaTime($pdo, $order['created_at'] ?? null)
    );
    return telegramBound(implode("\n", $parts));
}

/** Confirmation text from the immutable order snapshot and final total. */
function orderConfirmedMessage(PDO $pdo, string $orderId, ?string $leadRef): ?string
{
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE order_id = ? LIMIT 1');
    $stmt->execute([$orderId]);
    $order = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$order) {
        return null;
    }
    $lines = telegramOrderLines($pdo, (int) $order['id']);

    $method = strtolower((string) ($order['payment'] ?? 'cod'));
    $paid = strtolower((string) ($order['payment_status'] ?? '')) === 'paid';
    // COD confirmation never means paid.
    $status = $paid ? 'পরিশোধিত' : ($method === 'cod' ? 'ডেলিভারির সময় সংগ্রহ করা হবে' : 'পরিশোধ যাচাই বাকি');

    $parts = [
        'I Mega Mart — অর্ডার নিশ্চিত হয়েছে',
        'অর্ডার: ' . $order['order_id'],
        'নাম: ' . telegramNeutralize(html_entity_decode((string) $order['customer_name'], ENT_QUOTES | ENT_HTML5, 'UTF-8'), 60),
        'মোবাইল: ' . preg_replace('/\D/', '', (string) $order['customer_phone']),
        'পণ্য:',
        telegramItemLines($lines, true),
        'মোট: ' . telegramMoney((float) $order['total']),
        'পেমেন্ট: ' . (TELEGRAM_PAYMENT_LABELS[$method] ?? telegramNeutralize($method, 20)) . ' — ' . $status,
    ];

    $email = telegramCustomerEmail($order['customer_email'] ?? null);
    if ($email !== null) {
        array_splice($parts, 4, 0, ['ইমেইল: ' . $email]);
    }

    // MFS send-money evidence. These payments are verified by hand in the
    // wallet app, so the alert is not actionable without them — and an MFS
    // order that arrived with nothing to check says so loudly instead of
    // looking complete.
    if (in_array($method, TELEGRAM_MFS_METHODS, true)) {
        $sender = telegramMfsValue($order['payment_phone'] ?? null, '/^01[3-9][0-9]{8}$/');
        $txn = telegramMfsValue($order['payment_txn_id'] ?? null, '/^[A-Z0-9]{6,20}$/');
        $parts[] = 'প্রেরকের নম্বর: ' . ($sender ?? '⚠️ দেওয়া হয়নি');
        $parts[] = 'ট্রানজেকশন আইডি: ' . ($txn ?? '⚠️ দেওয়া হয়নি');
        $sameTxn = otherOrdersWithTxn($pdo, [$order['order_id'] => (string) $txn])[$order['order_id']] ?? [];
        if ($sameTxn) {
            $parts[] = '⚠️ একই ট্রানজেকশন আইডি অন্য অর্ডারেও আছে: ' . implode(', ', array_column($sameTxn, 'orderId')) . '। টাকা মিলিয়ে না দেখে পাঠাবেন না।';
        }
        if ($sender === null || $txn === null) {
            $parts[] = '⚠️ যাচাইয়ের তথ্য অসম্পূর্ণ — পাঠানোর আগে গ্রাহকের সাথে কথা বলুন।';
        } elseif (!$paid) {
            $parts[] = '🔎 ' . (TELEGRAM_PAYMENT_LABELS[$method] ?? $method) . ' অ্যাপে ট্রানজেকশনটি মিলিয়ে নিন।';
        }
    }

    $parts[] = 'সময়: ' . telegramDhakaTime($pdo, $order['confirmed_at'] ?? $order['created_at'] ?? null);
    $parts[] = 'সংশ্লিষ্ট লিড: ' . ($leadRef ?: 'নেই');

    return telegramBound(implode("\n", $parts));
}

function telegramTestMessage(PDO $pdo, string $destAlias, string $botAlias): string
{
    return implode("\n", [
        'I Mega Mart — পরীক্ষামূলক নোটিফিকেশন',
        'গন্তব্য: ' . $destAlias . ' (বট প্রোফাইল: ' . $botAlias . ')',
        'সময়: ' . telegramDhakaTime($pdo, dbNow($pdo)),
        'এটি একটি পরীক্ষা। কোনো গ্রাহকের তথ্য নেই।',
    ]);
}
