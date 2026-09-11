<?php
/**
 * Categories API — Performance Optimized
 * GET: Public — list categories (cached 5 min)
 * POST/PUT/DELETE: Admin only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';

$pdo = getDB();


// Auto-add google_category column if missing
function ensureCategoryColumns(PDO $pdo): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        $result = $pdo->query("SHOW COLUMNS FROM categories LIKE 'google_category'");
        if (!$result->fetch()) {
            $pdo->exec("ALTER TABLE categories ADD COLUMN google_category VARCHAR(500) DEFAULT NULL");
            serverLog("Auto-added column: categories.google_category", 'INFO');
        }
    } catch (Exception $e) {
        serverLog("ensureCategoryColumns: " . $e->getMessage(), 'WARNING');
    }
}

$method = $_SERVER['REQUEST_METHOD'];

// Read raw input once and cache it
$_SERVER['_RAW_INPUT'] = file_get_contents('php://input');

// Support _method override for hosts that block PUT/DELETE
if ($method === 'POST') {
    $input = json_decode($_SERVER['_RAW_INPUT'], true);
    if (!empty($input['_method']) && in_array(strtoupper($input['_method']), ['PUT', 'DELETE'])) {
        $method = strtoupper($input['_method']);
        $_SERVER['_RAW_INPUT'] = json_encode(array_diff_key($input, ['_method' => 1]));
    }
}

// ─── GET: Public (cached) ───
if ($method === 'GET') {
    $cacheKey = 'categories:all';
    $cached = cacheGet($cacheKey);
    
    if ($cached !== null) {
        header('X-Cache: HIT');
        header('Cache-Control: public, max-age=300');
        jsonResponse($cached);
    }

    header('X-Cache: MISS');
    ensureCategoryColumns($pdo);
    $stmt = $pdo->query("
        SELECT c.id, c.name, c.slug, c.icon, c.image_url, c.google_category,
               COALESCE(pc.cnt, 0) AS product_count, 
               c.is_active, c.sort_order 
        FROM categories c 
        LEFT JOIN (SELECT category_slug, COUNT(*) AS cnt FROM products GROUP BY category_slug) pc 
          ON pc.category_slug = c.slug 
        ORDER BY c.sort_order ASC
    ");
    $categories = $stmt->fetchAll();
    
    // Cache for 5 minutes (categories rarely change)
    cacheSet($cacheKey, $categories, 300);
    header('Cache-Control: public, max-age=300');
    jsonResponse($categories);
}

// ─── POST: Create (Admin) ───
if ($method === 'POST') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    
    if (empty($data['name']) || empty($data['slug'])) {
        logAndError('Category name and slug are required', 400);
    }
    
    ensureCategoryColumns($pdo);
    $stmt = $pdo->prepare("INSERT INTO categories (name, slug, icon, image_url, is_active, sort_order, google_category) VALUES (?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        sanitize($data['name'] ?? '', 200),
        sanitize($data['slug'] ?? '', 200),
        sanitize($data['icon'] ?? 'ShoppingBasket', 50),
        $data['imageUrl'] ?? $data['image_url'] ?? null,
        intval($data['isActive'] ?? $data['is_active'] ?? 1),
        intval($data['sortOrder'] ?? $data['sort_order'] ?? 0),
        $data['googleCategory'] ?? $data['google_category'] ?? null,
    ]);
    
    cacheInvalidate('categories:');
    serverLog("Category created: " . ($data['name'] ?? ''));
    jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()], 201);
}

// ─── PUT: Update (Admin) ───
if ($method === 'PUT') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    $id = intval($data['id'] ?? 0);
    if (!$id) logAndError('Category id is required', 400);

    $fields = [];
    $params = [];
    ensureCategoryColumns($pdo);
    $map = ['name', 'slug', 'icon', 'sort_order', 'is_active', 'google_category'];
    $camelMap = ['sortOrder' => 'sort_order', 'isActive' => 'is_active', 'googleCategory' => 'google_category'];

    foreach ($data as $k => $v) {
        $col = $camelMap[$k] ?? $k;
        if (in_array($col, $map)) { $fields[] = "$col = ?"; $params[] = $v; }
    }
    if (isset($data['imageUrl']) || isset($data['image_url'])) {
        $fields[] = "image_url = ?";
        $params[] = $data['imageUrl'] ?? $data['image_url'];
    }

    if (empty($fields)) logAndError('No fields to update', 400);
    $params[] = $id;
    $pdo->prepare("UPDATE categories SET " . implode(', ', $fields) . " WHERE id = ?")->execute($params);
    
    cacheInvalidate('categories:');
    serverLog("Category updated: ID=$id");
    jsonResponse(['success' => true]);
}

// ─── DELETE: Remove (Admin) ───
if ($method === 'DELETE') {
    requireAdmin(['admin', 'moderator']);
    $id = intval($_GET['id'] ?? 0);
    if (!$id) logAndError('Category id is required', 400);
    
    $pdo->prepare("DELETE FROM categories WHERE id = ?")->execute([$id]);
    cacheInvalidate('categories:');
    serverLog("Category deleted: ID=$id");
    jsonResponse(['success' => true]);
}
