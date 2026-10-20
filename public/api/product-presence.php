<?php
/**
 * Live "N people are viewing this" for a product page.
 *
 * REAL concurrency, never a random number: each open product page sends a
 * heartbeat, and the answer is the number of DISTINCT other sessions that have
 * beaten within the window. If nobody else is looking, the answer is 0 and the
 * storefront shows nothing — inventing a viewer would be a lie told to make a
 * sale, which is exactly what this endpoint exists to avoid.
 *
 * The count EXCLUDES the caller. "3 people are viewing this" should mean three
 * other people; counting yourself inflates every product to at least 1.
 *
 * Privacy: the browser sends a random per-tab id it generated. It is never
 * stored raw — only a salted hash, which cannot be linked back to a person, and
 * rows are deleted as soon as they go stale.
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';

/** A viewer counts as present for this long after their last heartbeat. */
const PRESENCE_WINDOW_SECONDS = 60;
/** Rows older than this are deleted; nothing is kept as history. */
const PRESENCE_SWEEP_SECONDS = 300;

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);
}

// A heartbeat every 30s per open tab is normal; this only stops abuse.
rateLimit('product_presence', 120, 60);

$data = getInput();
$productId = intval($data['productId'] ?? 0);
$sessionId = (string) ($data['sessionId'] ?? '');

if ($productId <= 0 || strlen($sessionId) < 16 || strlen($sessionId) > 100) {
    jsonResponse(['success' => false, 'error' => 'Invalid request'], 400);
}

// Salted with a server-side secret so a stored hash cannot be reversed by
// guessing session ids. SETUP_KEY is already private and per-installation.
$sessionHash = hash('sha256', (defined('SETUP_KEY') ? SETUP_KEY : 'presence') . '|' . $sessionId);

try {
    $pdo = getDB();

    // Created on demand: a storefront that has never had the installer run for
    // this feature should still serve product pages, just without the badge.
    $pdo->exec("CREATE TABLE IF NOT EXISTS product_presence (
        product_id INT NOT NULL,
        session_hash CHAR(64) NOT NULL,
        last_seen DATETIME NOT NULL,
        PRIMARY KEY (product_id, session_hash),
        INDEX idx_presence_seen (product_id, last_seen)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->prepare(
        'INSERT INTO product_presence (product_id, session_hash, last_seen) VALUES (?, ?, NOW())
         ON DUPLICATE KEY UPDATE last_seen = NOW()'
    )->execute([$productId, $sessionHash]);

    // Distinct visitors per product per day (Asia/Dhaka), kept for a week. The
    // same salted hash, so still nothing that identifies a person.
    $pdo->exec("CREATE TABLE IF NOT EXISTS product_view_days (
        product_id INT NOT NULL,
        view_date DATE NOT NULL,
        session_hash CHAR(64) NOT NULL,
        PRIMARY KEY (product_id, view_date, session_hash)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $today = (new DateTime('now', new DateTimeZone('Asia/Dhaka')))->format('Y-m-d');
    $pdo->prepare('INSERT IGNORE INTO product_view_days (product_id, view_date, session_hash) VALUES (?, ?, ?)')
        ->execute([$productId, $today, $sessionHash]);
    $pdo->exec("DELETE FROM product_view_days WHERE view_date < (CURDATE() - INTERVAL 7 DAY)");
    $todayStmt = $pdo->prepare('SELECT COUNT(*) FROM product_view_days WHERE product_id = ? AND view_date = ?');
    $todayStmt->execute([$productId, $today]);
    $viewedToday = (int) $todayStmt->fetchColumn();

    // NOTE: `INTERVAL ? SECOND` binds as a string and MySQL evaluates it as
    // INTERVAL 0 under native prepared statements (config.php sets
    // ATTR_EMULATE_PREPARES => false). Bound, the sweep below became
    // `last_seen < NOW()` and deleted the whole table on every request, and
    // the count became `last_seen >= NOW()` and answered 0 forever — the badge
    // would simply never appear. Both values are our own constants above, so
    // cast them hard and interpolate, the same way order_guard.php does.
    $sweepSeconds = max(1, (int) PRESENCE_SWEEP_SECONDS);
    $windowSeconds = max(1, (int) PRESENCE_WINDOW_SECONDS);

    // Sweep on write rather than on a cron: this table is only ever as big as
    // the last few minutes of traffic.
    $pdo->exec("DELETE FROM product_presence WHERE last_seen < (NOW() - INTERVAL $sweepSeconds SECOND)");

    $stmt = $pdo->prepare(
        "SELECT COUNT(*) FROM product_presence
          WHERE product_id = ? AND session_hash <> ? AND last_seen >= (NOW() - INTERVAL $windowSeconds SECOND)"
    );
    $stmt->execute([$productId, $sessionHash]);

    jsonResponse([
        'success' => true,
        'others' => (int) $stmt->fetchColumn(),
        'today' => $viewedToday,
        'windowSeconds' => PRESENCE_WINDOW_SECONDS,
    ]);
} catch (Exception $e) {
    // A badge is never worth a broken product page.
    serverLog('Product presence failed (non-critical): ' . $e->getMessage(), 'WARN');
    jsonResponse(['success' => false, 'others' => 0, 'today' => 0], 200);
}
