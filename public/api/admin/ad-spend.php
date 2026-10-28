<?php
/**
 * Admin Ad Spend: the money put into Facebook/TikTok/Google ads, entered by
 * hand per day, so the Money page can show net profit (gross profit − ads).
 *
 * GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD   rows in range (both optional) + total
 * POST {spendDate, platform, amount, note}  add one entry (admin/moderator)
 * DELETE ?id=N                          remove one entry (admin)
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';

const AD_SPEND_PLATFORMS = ['facebook', 'tiktok', 'google', 'other'];

function adSpendSchema(PDO $pdo): void
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS ad_spend (
        id INT AUTO_INCREMENT PRIMARY KEY,
        spend_date DATE NOT NULL,
        platform VARCHAR(20) NOT NULL DEFAULT 'facebook',
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        note VARCHAR(200) DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ad_spend_date (spend_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function adSpendDate(?string $raw): ?string
{
    $raw = trim((string) $raw);
    if ($raw === '') return null;
    $d = DateTime::createFromFormat('Y-m-d', $raw);
    return $d && $d->format('Y-m-d') === $raw ? $raw : false;
}

$pdo = getDB();
adSpendSchema($pdo);
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    requireAdmin(['admin']);
    $from = adSpendDate($_GET['from'] ?? null);
    $to = adSpendDate($_GET['to'] ?? null);
    if ($from === false || $to === false) logAndError('Dates must be YYYY-MM-DD', 400);
    $where = [];
    $params = [];
    if ($from) { $where[] = 'spend_date >= ?'; $params[] = $from; }
    if ($to) { $where[] = 'spend_date <= ?'; $params[] = $to; }
    $sql = 'SELECT id, spend_date, platform, amount, note FROM ad_spend'
        . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
        . ' ORDER BY spend_date DESC, id DESC LIMIT 500';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = [];
    $total = 0.0;
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $rows[] = ['id' => (int) $r['id'], 'spendDate' => $r['spend_date'], 'platform' => $r['platform'], 'amount' => (float) $r['amount'], 'note' => (string) ($r['note'] ?? '')];
        $total += (float) $r['amount'];
    }
    header('Cache-Control: no-store, private');
    jsonResponse(['rows' => $rows, 'total' => round($total, 2)]);
}

if ($method === 'POST') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    $date = adSpendDate($data['spendDate'] ?? null);
    if (!$date) logAndError('A date (YYYY-MM-DD) is required', 422);
    $platform = strtolower(trim((string) ($data['platform'] ?? 'facebook')));
    if (!in_array($platform, AD_SPEND_PLATFORMS, true)) logAndError('Unknown platform', 422);
    $amount = (float) ($data['amount'] ?? 0);
    if (!is_finite($amount) || $amount <= 0 || $amount > 10000000) logAndError('Amount must be a positive number', 422);
    $note = sanitize((string) ($data['note'] ?? ''), 200);
    $pdo->prepare('INSERT INTO ad_spend (spend_date, platform, amount, note) VALUES (?, ?, ?, ?)')
        ->execute([$date, $platform, round($amount, 2), $note !== '' ? $note : null]);
    serverLog("Ad spend added: $platform $amount on $date");
    jsonResponse(['success' => true, 'id' => (int) $pdo->lastInsertId()], 201);
}

if ($method === 'DELETE') {
    requireAdmin(['admin']);
    $id = (int) ($_GET['id'] ?? 0);
    if ($id <= 0) logAndError('id is required', 400);
    $pdo->prepare('DELETE FROM ad_spend WHERE id = ?')->execute([$id]);
    serverLog("Ad spend deleted: id=$id");
    jsonResponse(['success' => true]);
}

logAndError('Method not allowed', 405);
