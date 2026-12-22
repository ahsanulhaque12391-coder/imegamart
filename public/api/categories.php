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


// Auto-add google_category / parent_id columns if missing
function ensureCategoryColumns(PDO $pdo): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;
    try {
        foreach (['google_category' => 'VARCHAR(500) DEFAULT NULL', 'parent_id' => 'INT DEFAULT NULL'] as $col => $def) {
            $result = $pdo->query("SHOW COLUMNS FROM categories LIKE '$col'");
            if (!$result->fetch()) {
                $pdo->exec("ALTER TABLE categories ADD COLUMN $col $def");
                serverLog("Auto-added column: categories.$col", 'INFO');
            }
        }
    } catch (Exception $e) {
        serverLog("ensureCategoryColumns: " . $e->getMessage(), 'WARNING');
    }
}

/**
 * The parent a category may be saved under, or null for a top-level category.
 * Subcategories are one level deep: the parent must itself be top-level, and a
 * category that already has subcategories cannot become one.
 */
function categoryParentId(PDO $pdo, $raw, int $selfId = 0): ?int {
    $parentId = intval($raw);
    if ($parentId <= 0) return null;
    if ($parentId === $selfId) logAndError('A category cannot be its own parent', 400);
    $stmt = $pdo->prepare("SELECT parent_id FROM categories WHERE id = ?");
    $stmt->execute([$parentId]);
    $parent = $stmt->fetch();
    if (!$parent) logAndError('Parent category not found', 400);
    if ($parent['parent_id'] !== null) logAndError('A subcategory cannot have its own subcategories', 400);
    if ($selfId) {
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM categories WHERE parent_id = ?");
        $stmt->execute([$selfId]);
        if ($stmt->fetchColumn() > 0) logAndError('This category has subcategories, so it cannot be placed under another category', 400);
    }
    return $parentId;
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
        SELECT c.id, c.name, c.slug, c.icon, c.image_url, c.google_category, c.parent_id,
               COALESCE(pc.cnt, 0) AS product_count, 
               c.is_active, c.sort_order 
        FROM categories c 
        LEFT JOIN (SELECT category_slug, COUNT(*) AS cnt FROM products GROUP BY category_slug) pc 
          ON pc.category_slug = c.slug 
        ORDER BY c.sort_order ASC
    ");
    $categories = $stmt->fetchAll();
    // Names saved through sanitize() hold entities ("&amp;"); the storefront renders plain text.
    foreach ($categories as &$category) {
        $category['name'] = html_entity_decode((string) $category['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }
    unset($category);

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
    $parentId = categoryParentId($pdo, $data['parentId'] ?? $data['parent_id'] ?? null);
    $stmt = $pdo->prepare("INSERT INTO categories (name, slug, icon, image_url, is_active, sort_order, google_category, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        sanitize($data['name'] ?? '', 200),
        sanitize($data['slug'] ?? '', 200),
        sanitize($data['icon'] ?? 'ShoppingBasket', 50),
        $data['imageUrl'] ?? $data['image_url'] ?? null,
        intval($data['isActive'] ?? $data['is_active'] ?? 1),
        intval($data['sortOrder'] ?? $data['sort_order'] ?? 0),
        $data['googleCategory'] ?? $data['google_category'] ?? null,
        $parentId,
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
    // array_key_exists: null is a real value here (move back to top level).
    if (array_key_exists('parentId', $data) || array_key_exists('parent_id', $data)) {
        $fields[] = "parent_id = ?";
        $params[] = categoryParentId($pdo, $data['parentId'] ?? $data['parent_id'] ?? null, $id);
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
    
    ensureCategoryColumns($pdo);
    // Its subcategories become top-level categories instead of pointing at a missing parent.
    $pdo->prepare("UPDATE categories SET parent_id = NULL WHERE parent_id = ?")->execute([$id]);
    $pdo->prepare("DELETE FROM categories WHERE id = ?")->execute([$id]);
    cacheInvalidate('categories:');
    serverLog("Category deleted: ID=$id");
    jsonResponse(['success' => true]);
}
