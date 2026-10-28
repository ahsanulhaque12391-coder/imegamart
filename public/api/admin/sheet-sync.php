<?php
/**
 * Google Sheets order export — server-side.
 *
 * The Apps Script web-app URL used to be published in site_branding and the
 * browser posted the orders to it directly, so anyone who read the public
 * settings could call the script (which clears and rewrites the sheet).
 * The URL now never leaves the server: this endpoint reads it from the
 * site_branding row and does the POST itself. Admin role only.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    jsonResponse(['success' => false, 'error' => 'Method not allowed'], 405);
}
requireAdmin(['admin']);

$pdo = getDB();
$stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'site_branding'");
$stmt->execute();
$branding = json_decode((string) $stmt->fetchColumn(), true) ?: [];
$webhookUrl = trim((string) ($branding['googleSheetWebhookUrl'] ?? ''));
if ($webhookUrl === '' || !preg_match('#^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$#', $webhookUrl)) {
    logAndError('Set a valid Google Apps Script web-app URL (https://script.google.com/macros/s/.../exec) first.', 400);
}

$orderColumns = 'id, order_id, customer_name, customer_phone, district, address, subtotal, delivery, total, payment, status, tracking_number, courier_name, created_at';
$existing = $pdo->query('SHOW COLUMNS FROM orders')->fetchAll(PDO::FETCH_COLUMN);
foreach (['discount', 'payment_phone', 'payment_txn_id'] as $optional) {
    if (in_array($optional, $existing, true)) $orderColumns .= ", $optional";
}
$orders = $pdo->query("SELECT $orderColumns FROM orders ORDER BY created_at DESC LIMIT 2000")->fetchAll();

$itemsByOrder = [];
if ($orders) {
    $ids = array_column($orders, 'id');
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $itemStmt = $pdo->prepare("SELECT order_id, product_name, quantity FROM order_items WHERE order_id IN ($placeholders)");
    $itemStmt->execute($ids);
    foreach ($itemStmt->fetchAll() as $item) {
        $itemsByOrder[$item['order_id']][] = $item['product_name'] . ' (x' . (int) $item['quantity'] . ')';
    }
}

$payload = [];
foreach ($orders as $o) {
    $payload[] = [
        'order_id' => $o['order_id'],
        'customer_name' => $o['customer_name'],
        'customer_phone' => $o['customer_phone'],
        'district' => $o['district'],
        'address' => $o['address'],
        'products' => implode(', ', $itemsByOrder[$o['id']] ?? []),
        'subtotal' => (float) $o['subtotal'],
        'delivery' => (float) $o['delivery'],
        'discount' => (float) ($o['discount'] ?? 0),
        'total' => (float) $o['total'],
        'payment' => $o['payment'],
        'payment_phone' => (string) ($o['payment_phone'] ?? ''),
        'payment_txn_id' => (string) ($o['payment_txn_id'] ?? ''),
        'status' => $o['status'],
        'courier_name' => (string) ($o['courier_name'] ?? ''),
        'tracking_number' => (string) ($o['tracking_number'] ?? ''),
        'date' => $o['created_at'],
    ];
}

$ch = curl_init($webhookUrl);
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode(['orders' => $payload], JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true, // Apps Script answers with a 302 to the result page
    CURLOPT_MAXREDIRS => 3,
    CURLOPT_TIMEOUT => 30,
    CURLOPT_SSL_VERIFYPEER => true,
]);
$body = curl_exec($ch);
$http = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$err = curl_error($ch);
curl_close($ch);

if ($err || $http < 200 || $http >= 400) {
    serverLog('Sheet sync failed: HTTP ' . $http . ' ' . ($err ?: substr((string) $body, 0, 200)), 'ERROR');
    jsonResponse(['success' => false, 'error' => 'Google Sheets did not accept the export. Check the web-app URL and its deployment access.'], 502);
}
serverLog('Sheet sync: ' . count($payload) . ' orders sent');
jsonResponse(['success' => true, 'count' => count($payload)]);
