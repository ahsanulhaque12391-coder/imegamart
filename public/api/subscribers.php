<?php
/**
 * Subscribers API
 * GET: Admin — list subscribers
 * POST: Public — subscribe email (rate limited)
 * DELETE: Admin — remove subscriber
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/rate_limit.php';

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// Ensure table exists
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS subscribers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        is_active TINYINT(1) DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
} catch (Exception $e) {}

// ─── GET: Admin — list all subscribers ───
if ($method === 'GET') {
    requireAdmin(['admin', 'moderator']);
    $stmt = $pdo->query("SELECT id, email, is_active, created_at FROM subscribers ORDER BY created_at DESC");
    jsonResponse($stmt->fetchAll());
}

// ─── POST: Public — subscribe (RATE LIMITED) ───
if ($method === 'POST') {
    rateLimit('newsletter_subscribe', 5, 300);

    $data = getInput();
    $email = sanitize($data['email'] ?? '', 255);
    $name = sanitize($data['name'] ?? '', 200);
    
    if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        logAndError('সঠিক ইমেইল দিন', 400);
    }
    
    try {
        $stmt = $pdo->prepare("INSERT INTO subscribers (email) VALUES (?) ON DUPLICATE KEY UPDATE is_active = 1");
        $stmt->execute([$email]);
        serverLog("New subscriber: $email");

        // Send welcome email (non-blocking)
        try {
            require_once __DIR__ . '/utils/mailer.php';
            $displayName = $name ?: explode('@', $email)[0];
            $welcomeHtml = buildWelcomeEmail($displayName);
            sendEmailViaNoReply($email, 'Welcome to iMegaMart', $welcomeHtml);
            serverLog("Welcome email sent to: $email", 'INFO');
        } catch (Exception $mailErr) {
            serverLog("Welcome email failed for {$email}: " . $mailErr->getMessage(), 'ERROR');
        }

        jsonResponse(['success' => true, 'message' => 'সাবস্ক্রাইব সফল হয়েছে!']);
    } catch (Exception $e) {
        logAndError('সাবস্ক্রাইব করতে সমস্যা হয়েছে', 500);
    }
}

// ─── DELETE: Admin — remove subscriber ───
if ($method === 'DELETE') {
    requireAdmin(['admin', 'moderator']);
    $id = intval($_GET['id'] ?? 0);
    if (!$id) logAndError('Subscriber id is required', 400);
    
    $pdo->prepare("DELETE FROM subscribers WHERE id = ?")->execute([$id]);
    serverLog("Subscriber deleted: ID=$id");
    jsonResponse(['success' => true]);
}

// ─── PUT: Admin — toggle active ───
if ($method === 'PUT') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    $id = intval($data['id'] ?? 0);
    $isActive = intval($data['is_active'] ?? 1);
    if (!$id) logAndError('Subscriber id is required', 400);
    
    $pdo->prepare("UPDATE subscribers SET is_active = ? WHERE id = ?")->execute([$isActive, $id]);
    jsonResponse(['success' => true]);
}

// ─── Fallback ───
http_response_code(405);
echo json_encode(['success' => false, 'error' => 'Method not allowed']);
exit;