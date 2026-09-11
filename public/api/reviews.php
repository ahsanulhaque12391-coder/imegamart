<?php
/**
 * Reviews API
 * GET: Public — list approved reviews (optionally by product)
 * POST: Public — submit a review (pending approval, rate limited)
 * PUT: Admin — approve/reject review
 * DELETE: Admin — delete review
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/rate_limit.php';

try {
    $pdo = getDB();
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database connection failed'], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];

// Ensure reviews table exists
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS reviews (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id VARCHAR(50) NOT NULL,
        customer_name VARCHAR(200) NOT NULL,
        email VARCHAR(200) NOT NULL,
        rating TINYINT NOT NULL DEFAULT 5,
        comment TEXT,
        status ENUM('pending','approved','rejected') DEFAULT 'pending',
        is_verified BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )");
} catch (Exception $e) {
    // Table might already exist — that's fine
    // But if it's a real error, log and continue (queries below will fail gracefully)
}

// ─── GET: Public reviews ───
if ($method === 'GET') {
    try {
        $productId = $_GET['product_id'] ?? null;
        
        if ($productId) {
            $stmt = $pdo->prepare("SELECT id, product_id, customer_name, rating, comment, is_verified, created_at FROM reviews WHERE product_id = ? AND status = 'approved' ORDER BY created_at DESC");
            $stmt->execute([$productId]);
        } else {
            // Admin can see all, public sees approved only
            $token = $_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
            $isAdmin = false;
            if (strpos($token, 'Bearer ') === 0) {
                try { requireAdmin(['admin','moderator']); $isAdmin = true; } catch (Exception $e) {}
            }
            
            if ($isAdmin) {
                $stmt = $pdo->query("SELECT id, product_id, customer_name, email, rating, comment, status, is_verified, created_at FROM reviews ORDER BY created_at DESC");
            } else {
                $stmt = $pdo->query("SELECT id, product_id, customer_name, rating, comment, is_verified, created_at FROM reviews WHERE status = 'approved' ORDER BY created_at DESC");
            }
        }
        
        jsonResponse($stmt->fetchAll());
    } catch (Exception $e) {
        serverLog("Reviews GET error: " . $e->getMessage(), 'ERROR');
        jsonResponse([]);
    }
}

// ─── POST: Submit review (public) ───
if ($method === 'POST') {
    try {
        rateLimit('review_submit', 5, 300);
        $data = getInput();
        
        $productId = sanitize($data['productId'] ?? $data['product_id'] ?? '', 50);
        $name = sanitize($data['customerName'] ?? $data['customer_name'] ?? '', 200);
        $email = sanitize($data['email'] ?? '', 200);
        $rating = intval($data['rating'] ?? 5);
        $comment = sanitize($data['comment'] ?? '', 2000);
        
        if (empty($productId) || empty($name) || empty($email) || empty($comment)) {
            logAndError('All fields are required', 400);
        }
        if ($rating < 1 || $rating > 5) {
            logAndError('Rating must be between 1 and 5', 400);
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            logAndError('Invalid email address', 400);
        }
        
        // Check for duplicate review (same email + product within 24h)
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM reviews WHERE email = ? AND product_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 24 HOUR)");
        $stmt->execute([$email, $productId]);
        if ($stmt->fetchColumn() > 0) {
            logAndError('আপনি ইতিমধ্যে এই পণ্যে রিভিউ দিয়েছেন। ২৪ ঘণ্টা পর আবার চেষ্টা করুন।', 429);
        }
        
        // Check if this email has ordered this product (for verified badge)
        $isVerified = false;
        try {
            $stmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE JSON_CONTAINS(items, JSON_OBJECT('productId', ?)) AND customer_email = ?");
            $stmt->execute([$productId, $email]);
            $isVerified = $stmt->fetchColumn() > 0;
        } catch (Exception $e) {
            // orders table might not have this structure — skip verified check
        }
        
        $stmt = $pdo->prepare("INSERT INTO reviews (product_id, customer_name, email, rating, comment, is_verified, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')");
        $stmt->execute([$productId, $name, $email, $rating, $comment, $isVerified ? 1 : 0]);
        
        serverLog("New review submitted for product $productId by $name ($email)");
        jsonResponse(['success' => true, 'message' => 'Review submitted for approval'], 201);
    } catch (Exception $e) {
        // If logAndError already sent response, this won't execute
        serverLog("Reviews POST error: " . $e->getMessage(), 'ERROR');
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'রিভিউ জমা দিতে সমস্যা হয়েছে'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ─── PUT: Admin — update review status ───
if ($method === 'PUT') {
    try {
        requireAdmin(['admin', 'moderator']);
        $data = getInput();
        $id = intval($data['id'] ?? 0);
        if (!$id) logAndError('Review id is required', 400);
        
        $status = $data['status'] ?? '';
        if (!in_array($status, ['approved', 'rejected', 'pending'])) {
            logAndError('Invalid status', 400);
        }
        
        $pdo->prepare("UPDATE reviews SET status = ? WHERE id = ?")->execute([$status, $id]);
        serverLog("Review $id status changed to $status");
        jsonResponse(['success' => true]);
    } catch (Exception $e) {
        serverLog("Reviews PUT error: " . $e->getMessage(), 'ERROR');
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'Review update failed'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ─── DELETE: Admin ───
if ($method === 'DELETE') {
    try {
        requireAdmin(['admin', 'moderator']);
        $id = intval($_GET['id'] ?? 0);
        if (!$id) logAndError('Review id is required', 400);
        
        $pdo->prepare("DELETE FROM reviews WHERE id = ?")->execute([$id]);
        serverLog("Review deleted: ID=$id");
        jsonResponse(['success' => true]);
    } catch (Exception $e) {
        serverLog("Reviews DELETE error: " . $e->getMessage(), 'ERROR');
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'Review delete failed'], JSON_UNESCAPED_UNICODE);
        exit;
    }
}
