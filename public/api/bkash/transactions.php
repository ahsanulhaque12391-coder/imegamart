<?php
/**
 * Payment Transactions API — Admin view of all bKash transactions
 * GET: List transactions with optional filters
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/../middleware/auth.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    jsonResponse(array('success' => false, 'error' => 'Method not allowed'), 405);
}

requireAdmin(array('admin', 'moderator'));

try {
    $pdo = getDB();

    // Ensure table exists
    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_transactions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        payment_method VARCHAR(30) NOT NULL,
        payment_id VARCHAR(100) DEFAULT NULL,
        trx_id VARCHAR(100) DEFAULT NULL,
        amount DECIMAL(10,2) DEFAULT 0,
        payer_reference VARCHAR(100) DEFAULT NULL,
        status VARCHAR(30) DEFAULT 'initiated',
        raw_response TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_order_id (order_id),
        INDEX idx_payment_id (payment_id),
        INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    // Filters
    $status = isset($_GET['status']) ? preg_replace('/[^a-z_]/', '', $_GET['status']) : '';
    $search = isset($_GET['search']) ? trim($_GET['search']) : '';
    $page = max(1, intval(isset($_GET['page']) ? $_GET['page'] : 1));
    $limit = min(100, max(10, intval(isset($_GET['limit']) ? $_GET['limit'] : 50)));
    $offset = ($page - 1) * $limit;

    $where = array();
    $params = array();

    if ($status && $status !== 'all') {
        $where[] = 'status = ?';
        $params[] = $status;
    }

    if ($search) {
        $where[] = '(order_id LIKE ? OR payment_id LIKE ? OR trx_id LIKE ?)';
        $searchParam = '%' . $search . '%';
        $params[] = $searchParam;
        $params[] = $searchParam;
        $params[] = $searchParam;
    }

    $whereSQL = count($where) > 0 ? 'WHERE ' . implode(' AND ', $where) : '';

    // Count
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM payment_transactions $whereSQL");
    $countStmt->execute($params);
    $total = intval($countStmt->fetchColumn());

    // Fetch
    $stmt = $pdo->prepare("SELECT id, order_id, payment_method, payment_id, trx_id, amount, payer_reference, status, created_at, updated_at FROM payment_transactions $whereSQL ORDER BY created_at DESC LIMIT $limit OFFSET $offset");
    $stmt->execute($params);
    $transactions = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Status summary
    $summaryStmt = $pdo->query("SELECT status, COUNT(*) as count, SUM(amount) as total_amount FROM payment_transactions GROUP BY status");
    $summary = array();
    foreach ($summaryStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $summary[$row['status']] = array(
            'count' => intval($row['count']),
            'total' => floatval($row['total_amount']),
        );
    }

    jsonResponse(array(
        'success' => true,
        'data' => $transactions,
        'total' => $total,
        'page' => $page,
        'limit' => $limit,
        'summary' => $summary,
    ));

} catch (Exception $e) {
    if (function_exists('serverLog')) {
        serverLog('Payment transactions API error: ' . $e->getMessage(), 'ERROR');
    }
    jsonResponse(array('success' => false, 'error' => $e->getMessage()), 500);
}
