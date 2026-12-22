<?php
/**
 * The single authoritative purchase rule, and one stable identity per order.
 *
 * THE DEFECT THIS REPLACES (captured, not assumed):
 *   trackPurchase() in the browser generated its own UUID and had no parameter
 *   through which a server id could be supplied, while orders.php generated a
 *   second, unrelated id for its own CAPI call. For order IMD3A132F32156 the
 *   server sent event_id 1b2bc25c-113f-4ce9-a02d-d1dd28a01408; the browser sent
 *   a different UUID for the same purchase. Meta and TikTok deduplicate on
 *   event_id, so the two could never match and the purchase was reported twice.
 *
 * Now: the backend mints ONE event id per eligible order, persists it, and the
 * browser is handed that id. Retries reuse it, along with the original
 * occurrence time, which is what the platforms require for deduplication.
 *
 * What this does NOT claim: that deduplication is guaranteed outside each
 * platform's supported window, or that ad-platform totals will match ours.
 */
require_once __DIR__ . '/db_time.php';
require_once __DIR__ . '/logger.php';

/** Order states that can never be a purchase. */
const PURCHASE_INELIGIBLE_STATUS = ['cancelled', 'rejected', 'blocked', 'failed', 'refunded', 'needs_review', 'test'];

/**
 * The shop's own test orders ("Test Order …" in the name or notes). There is
 * no test status, so the words are the mark. They are kept, never deleted, but
 * are not sales: no Purchase is sent and no revenue figure counts them.
 * shortcut: a phrase match, not a flag; add an is_test column if staff need a toggle.
 */
const ORDER_TEST_SQL = "(customer_name LIKE '%test order%' OR COALESCE(notes, '') LIKE '%test order%')";

function orderIsTest(array $order): bool
{
    return stripos((string) ($order['customer_name'] ?? '') . ' ' . (string) ($order['notes'] ?? ''), 'test order') !== false;
}

/** Platforms we emit a server copy to. Each retries independently. */
const PURCHASE_PLATFORMS = ['meta', 'tiktok', 'ga4'];

/**
 * Minutes to wait after the 1st, 2nd, … failed try before the cron worker tries
 * again. A try that timed out may have arrived all the same; Meta and TikTok
 * recognise a repeated event_id for 48 hours only, so the last automatic try
 * comes about 31 hours after the first.
 */
const PURCHASE_RETRY_AFTER = [1 => 5, 2 => 30, 3 => 120, 4 => 480, 5 => 1200];
const PURCHASE_MAX_ATTEMPTS = 6;
/** Older failures (also those from before the automatic tries existed) are only sent when an admin asks. */
const PURCHASE_RETRY_WINDOW_SQL = '(first_sent_at > NOW() - INTERVAL 48 HOUR)';
/** Each send gives up within seconds: "sending" for this long means the request died half way. */
const PURCHASE_STUCK_MINUTES = 15;
const PURCHASE_STUCK_SQL = "(status = 'sending' AND updated_at < NOW() - INTERVAL " . PURCHASE_STUCK_MINUTES . " MINUTE)";

function purchaseEventsSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS purchase_events (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        event_id CHAR(36) NOT NULL,
        occurred_at DATETIME NOT NULL,
        currency CHAR(3) NOT NULL DEFAULT 'BDT',
        items_value DECIMAL(12,2) NOT NULL DEFAULT 0,
        shipping DECIMAL(12,2) NOT NULL DEFAULT 0,
        discount DECIMAL(12,2) NOT NULL DEFAULT 0,
        order_total DECIMAL(12,2) NOT NULL DEFAULT 0,
        payment_method VARCHAR(20) NOT NULL DEFAULT 'cod',
        eligibility VARCHAR(40) NOT NULL DEFAULT 'eligible',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_purchase_order (order_id),
        UNIQUE KEY uniq_purchase_event (event_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    // The column was VARCHAR(20): "online_payment_verified" (23 characters)
    // was rejected under strict SQL mode, so no online-paid order could ever
    // be recorded as a purchase. Widen existing tables in place.
    try {
        $width = $pdo->query(
            "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns
              WHERE table_schema = DATABASE() AND table_name = 'purchase_events' AND column_name = 'eligibility'"
        )->fetchColumn();
        if ($width !== false && (int) $width < 40) {
            $pdo->exec("ALTER TABLE purchase_events MODIFY eligibility VARCHAR(40) NOT NULL DEFAULT 'eligible'");
        }
    } catch (PDOException $e) {
        /* a concurrent request may already have widened it */
    }

    // One row per (order, platform): emission is recorded per destination so a
    // failure on one platform never re-emits to another.
    $pdo->exec("CREATE TABLE IF NOT EXISTS purchase_event_dispatch (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        platform VARCHAR(16) NOT NULL,
        source VARCHAR(10) NOT NULL DEFAULT 'server',
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        attempts INT NOT NULL DEFAULT 0,
        response_category VARCHAR(40) DEFAULT NULL,
        last_error VARCHAR(500) DEFAULT NULL,
        first_sent_at DATETIME DEFAULT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_dispatch (order_id, platform, source),
        INDEX idx_dispatch_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    // What the customer's browser looked like at checkout. Purchase is sent
    // later, from the admin's confirmation, where none of this is available.
    $pdo->exec("CREATE TABLE IF NOT EXISTS purchase_context (
        order_id VARCHAR(50) NOT NULL PRIMARY KEY,
        fbc VARCHAR(255) DEFAULT NULL,
        fbp VARCHAR(255) DEFAULT NULL,
        fbclid VARCHAR(255) DEFAULT NULL,
        ttclid VARCHAR(255) DEFAULT NULL,
        ttp VARCHAR(255) DEFAULT NULL,
        client_ip VARCHAR(64) DEFAULT NULL,
        user_agent VARCHAR(500) DEFAULT NULL,
        visitor_id VARCHAR(100) DEFAULT NULL,
        ga_client_id VARCHAR(100) DEFAULT NULL,
        ga_session_id VARCHAR(20) DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    // Added 2026-10-20: the TikTok pixel's _ttp cookie, so the server Purchase
    // can be matched to the pixel session. Older installs get the column here.
    // Added 2026-11-12: the GA4 session id, so the server purchase lands in the
    // buyer's session instead of "Unassigned".
    try {
        $have = $pdo->query(
            "SELECT column_name FROM information_schema.columns
              WHERE table_schema = DATABASE() AND table_name = 'purchase_context' AND column_name IN ('ttp', 'ga_session_id')"
        )->fetchAll(PDO::FETCH_COLUMN);
        if (!in_array('ttp', $have, true)) {
            $pdo->exec("ALTER TABLE purchase_context ADD COLUMN ttp VARCHAR(255) DEFAULT NULL AFTER ttclid");
        }
        if (!in_array('ga_session_id', $have, true)) {
            $pdo->exec("ALTER TABLE purchase_context ADD COLUMN ga_session_id VARCHAR(20) DEFAULT NULL AFTER ga_client_id");
        }
    } catch (PDOException $e) {
        /* a concurrent request may already have added it */
    }
}

const PURCHASE_CONTEXT_FIELDS = ['fbc', 'fbp', 'fbclid', 'ttclid', 'ttp', 'client_ip', 'user_agent', 'visitor_id', 'ga_client_id', 'ga_session_id'];

/** Store the checkout browser's identifiers for the Purchase sent at confirmation. */
function purchaseSaveContext(PDO $pdo, string $orderId, array $context): void
{
    purchaseEventsSchema($pdo);
    $values = [];
    foreach (PURCHASE_CONTEXT_FIELDS as $field) {
        $value = trim((string) ($context[$field] ?? ''));
        $values[] = $value === '' ? null : substr($value, 0, $field === 'user_agent' ? 500 : 255);
    }
    $pdo->prepare(
        'INSERT IGNORE INTO purchase_context (order_id, ' . implode(', ', PURCHASE_CONTEXT_FIELDS) . ')
         VALUES (?' . str_repeat(', ?', count(PURCHASE_CONTEXT_FIELDS)) . ')'
    )->execute(array_merge([$orderId], $values));
}

function purchaseContext(PDO $pdo, string $orderId): array
{
    purchaseEventsSchema($pdo);
    $stmt = $pdo->prepare('SELECT *, UNIX_TIMESTAMP(created_at) AS created_ts FROM purchase_context WHERE order_id = ? LIMIT 1');
    $stmt->execute([$orderId]);
    return $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
}

/** GA4's client id is the last two dot-parts of the _ga cookie (GA1.1.<id>.<ts>). */
function purchaseGaClientId(string $gaCookie): string
{
    $parts = explode('.', $gaCookie);
    return count($parts) >= 4 ? $parts[count($parts) - 2] . '.' . $parts[count($parts) - 1] : '';
}

/** GA4's session id from the stream cookie _ga_<stream>: "GS1.1.<sid>.…" or "GS2.1.s<sid>$…". */
function purchaseGaSessionId(array $cookies): string
{
    foreach ($cookies as $name => $value) {
        if (strpos((string) $name, '_ga_') === 0 && preg_match('/^GS\d\.\d\.s?(\d{9,12})(?:\D|$)/', (string) $value, $m)) {
            return $m[1];
        }
    }
    return '';
}

/**
 * THE single eligibility rule. Every caller — checkout, review approval,
 * payment callback, admin — asks this and nothing else.
 *
 * COD:    an accepted order after phone/risk checks is a purchase. Payment
 *         stays pending until the courier actually collects; that is the
 *         established business definition for this shop and it is deliberate.
 * Online: an accepted order AND a verified successful gateway payment.
 *
 * @return array{eligible:bool, reason:string}
 */
function purchaseEligibility(array $order): array
{
    $status = strtolower(trim((string) ($order['status'] ?? '')));
    if ($status === '' ) {
        return ['eligible' => false, 'reason' => 'unknown_status'];
    }
    if (in_array($status, PURCHASE_INELIGIBLE_STATUS, true)) {
        return ['eligible' => false, 'reason' => 'status_' . $status];
    }
    if (orderIsTest($order)) {
        return ['eligible' => false, 'reason' => 'test_order'];
    }

    $payment = strtolower(trim((string) ($order['payment'] ?? 'cod')));
    if ($payment === 'cod') {
        return ['eligible' => true, 'reason' => 'cod_accepted'];
    }

    // Online payment: require evidence the gateway actually settled it. A
    // transaction id the customer typed is a claim, not a verification; only a
    // backend-verified payment counts.
    $verified = !empty($order['payment_verified'])
        || in_array(strtolower((string) ($order['payment_status'] ?? '')), ['paid', 'completed', 'verified'], true);
    if (!$verified) {
        return ['eligible' => false, 'reason' => 'online_payment_unverified'];
    }

    return ['eligible' => true, 'reason' => 'online_payment_verified'];
}

/**
 * Mint (or fetch) the one purchase event for an order.
 *
 * Returns null when the order is not eligible. Calling it repeatedly for the
 * same order always returns the SAME event id and occurrence time — that is
 * what makes a retry a retry rather than a second purchase.
 *
 * @return array|null {event_id, occurred_at, items_value, shipping, discount, order_total, currency}
 */
function purchaseEventFor(PDO $pdo, array $order, array $amounts = [], bool $allowTestOrder = false): ?array
{
    purchaseEventsSchema($pdo);

    $orderId = (string) ($order['order_id'] ?? '');
    if ($orderId === '') {
        return null;
    }

    $verdict = purchaseEligibility($order);
    // Admin test-purchase override: bypass ONLY the test-order mark, never a
    // cancelled/blocked/unverified order. The minted row records the override.
    if (!$verdict['eligible'] && $allowTestOrder && $verdict['reason'] === 'test_order') {
        $verdict = ['eligible' => true, 'reason' => 'test_override'];
    }
    if (!$verdict['eligible']) {
        return null;
    }

    $existing = $pdo->prepare("SELECT *, UNIX_TIMESTAMP(occurred_at) AS occurred_ts FROM purchase_events WHERE order_id = ? LIMIT 1");
    $existing->execute([$orderId]);
    $row = $existing->fetch();
    if ($row) {
        // Already minted. Same id, same occurrence time, every time.
        return $row;
    }

    // GA4's purchase `value` is the sum of item price x quantity. Shipping and
    // tax are separate fields, and a discount is allocated once — never both
    // subtracted from items and sent again as a discount.
    $itemsValue = (float) ($amounts['items_value'] ?? 0);
    $shipping = (float) ($amounts['shipping'] ?? 0);
    $discount = (float) ($amounts['discount'] ?? 0);
    $orderTotal = (float) ($amounts['order_total'] ?? 0);

    $eventId = purchaseUuidV4();
    try {
        $pdo->prepare(
            "INSERT INTO purchase_events
                (order_id, event_id, occurred_at, currency, items_value, shipping, discount, order_total, payment_method, eligibility)
             VALUES (?, ?, ?, 'BDT', ?, ?, ?, ?, ?, ?)"
        )->execute([
            $orderId, $eventId, dbNow($pdo),
            $itemsValue, $shipping, $discount, $orderTotal,
            strtolower((string) ($order['payment'] ?? 'cod')),
            $verdict['reason'],
        ]);
    } catch (PDOException $e) {
        // A concurrent request won the unique key. Read its row rather than
        // minting a second identity for the same order.
        if ($e->getCode() !== '23000') {
            throw $e;
        }
    }

    $existing->execute([$orderId]);
    $row = $existing->fetch();
    return $row ?: null;
}

/** RFC 4122 v4, so the id is a valid event_id for every platform. */
function purchaseUuidV4(): string
{
    $b = random_bytes(16);
    $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
    $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}

/**
 * Claim the right to emit one (order, platform, source) copy.
 * Returns true only for the first caller — later calls, refreshes, repeated
 * callbacks and back-navigation all return false and send nothing.
 */
function purchaseClaimDispatch(PDO $pdo, string $orderId, string $platform, string $source = 'server'): bool
{
    purchaseEventsSchema($pdo);
    try {
        $stmt = $pdo->prepare(
            "INSERT INTO purchase_event_dispatch (order_id, platform, source, status, attempts, first_sent_at)
             VALUES (?, ?, ?, 'sending', 1, NOW())"
        );
        $stmt->execute([$orderId, $platform, $source]);
        return true;
    } catch (PDOException $e) {
        if ($e->getCode() !== '23000') {
            throw $e;
        }
        // Already claimed. A copy that did not get through may be re-claimed
        // within the attempt budget; one that was sent, or is being sent right
        // now, may not. The conditional UPDATE is the lock: only one wins.
        $retry = $pdo->prepare(
            "UPDATE purchase_event_dispatch
                SET status = 'sending', attempts = attempts + 1, first_sent_at = COALESCE(first_sent_at, NOW())
              WHERE order_id = ? AND platform = ? AND source = ? AND attempts < " . PURCHASE_MAX_ATTEMPTS . "
                AND (status IN ('retry', 'failed', 'stopped') OR " . PURCHASE_STUCK_SQL . ")"
        );
        $retry->execute([$orderId, $platform, $source]);
        return $retry->rowCount() === 1;
    }
}

/** Record the outcome of one platform copy. Never equates HTTP 200 with attribution. */
function purchaseRecordDispatch(PDO $pdo, string $orderId, string $platform, string $status, string $category = '', string $error = '', string $source = 'server'): void
{
    purchaseEventsSchema($pdo);
    try {
        $pdo->prepare(
            "UPDATE purchase_event_dispatch
                SET status = ?, response_category = ?, last_error = ?
              WHERE order_id = ? AND platform = ? AND source = ?"
        )->execute([$status, mb_substr($category, 0, 40), mb_substr($error, 0, 500), $orderId, $platform, $source]);
    } catch (PDOException $e) {
        serverLog('Purchase dispatch record failed: ' . $e->getMessage(), 'WARN');
    }
}

/**
 * Release a failed copy for another try. The claim counted this attempt, so it
 * is not counted again here; after the last one the copy simply stays 'failed'.
 */
function purchaseReleaseDispatch(PDO $pdo, string $orderId, string $platform, string $source = 'server'): void
{
    try {
        $pdo->prepare(
            "UPDATE purchase_event_dispatch SET status = 'retry'
              WHERE order_id = ? AND platform = ? AND source = ? AND attempts < " . PURCHASE_MAX_ATTEMPTS
        )->execute([$orderId, $platform, $source]);
    } catch (PDOException $e) {
        /* non-fatal */
    }
}

/**
 * Failed copies whose next automatic try is due, oldest first.
 *
 * @return array<string, string[]> order id => platforms
 */
function purchaseRetryDue(PDO $pdo, int $limit = 50): array
{
    purchaseEventsSchema($pdo);
    $due = [PURCHASE_STUCK_SQL];
    foreach (PURCHASE_RETRY_AFTER as $attempts => $minutes) {
        $due[] = "(status = 'retry' AND attempts = $attempts AND updated_at < NOW() - INTERVAL $minutes MINUTE)";
    }
    $out = [];
    foreach ($pdo->query("SELECT order_id, platform FROM purchase_event_dispatch
                           WHERE source = 'server' AND attempts < " . PURCHASE_MAX_ATTEMPTS . ' AND ' . PURCHASE_RETRY_WINDOW_SQL . '
                             AND (' . implode(' OR ', $due) . ')
                           ORDER BY updated_at LIMIT ' . max(1, $limit))->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $out[(string) $row['order_id']][] = (string) $row['platform'];
    }
    return $out;
}

/** No more automatic tries for this order, e.g. because it was cancelled meanwhile. */
function purchaseStopRetries(PDO $pdo, string $orderId, string $why): void
{
    $pdo->prepare("UPDATE purchase_event_dispatch SET status = 'stopped', response_category = ?
                    WHERE order_id = ? AND source = 'server' AND status IN ('retry', 'sending')")
        ->execute([mb_substr($why, 0, 40), $orderId]);
}

/** Current dispatch rows for one order, keyed by platform (server source). A 'retry' nobody will try any more reads as 'failed'. */
function purchaseDispatchStatuses(PDO $pdo, string $orderId): array
{
    purchaseEventsSchema($pdo);
    $stmt = $pdo->prepare(
        "SELECT platform, IF(status = 'retry' AND NOT " . PURCHASE_RETRY_WINDOW_SQL . ", 'failed', status) AS status, attempts
           FROM purchase_event_dispatch WHERE order_id = ? AND source = 'server'"
    );
    $stmt->execute([$orderId]);
    $out = [];
    foreach ($stmt->fetchAll() as $row) {
        $out[(string) $row['platform']] = ['status' => (string) $row['status'], 'attempts' => (int) $row['attempts']];
    }
    return $out;
}

/** Redacted diagnostics for the admin panel. */
function purchaseDiagnostics(PDO $pdo, int $limit = 50): array
{
    purchaseEventsSchema($pdo);
    $limit = max(1, min(200, $limit));
    $stmt = $pdo->query(
        "SELECT e.order_id, e.event_id, e.occurred_at, e.order_total, e.items_value,
                e.shipping, e.payment_method, e.eligibility,
                d.platform, d.source, d.status, d.attempts, d.response_category
           FROM purchase_events e
           LEFT JOIN purchase_event_dispatch d ON d.order_id = e.order_id
          ORDER BY e.id DESC LIMIT $limit"
    );
    return $stmt->fetchAll();
}
