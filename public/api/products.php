<?php
/**
 * Products API — Performance Optimized
 * GET: Public — browse products with pagination + caching
 * POST/PUT/DELETE: Admin only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';

$pdo = getDB();

// Auto-add missing product columns if needed
function ensureProductColumns(PDO $pdo): void {
    static $checked = false;
    if ($checked) return;
    $checked = true;

    $existing = [];
    $result = $pdo->query("SHOW COLUMNS FROM products");
    while ($col = $result->fetch()) {
        $existing[] = $col['Field'];
    }

    $required = [
        'name' => 'VARCHAR(500) NOT NULL',
        'slug' => 'VARCHAR(500) NOT NULL',
        'description' => 'LONGTEXT',
        'short_description' => 'TEXT',
        'price' => 'DECIMAL(10,2) DEFAULT 0',
        'original_price' => 'DECIMAL(10,2) DEFAULT NULL',
        'images' => 'JSON',
        'media' => 'JSON',
        'category' => 'VARCHAR(200)',
        'category_slug' => 'VARCHAR(200)',
        'category_id' => 'INT DEFAULT NULL',
        'stock' => 'INT DEFAULT 0',
        'sku' => 'VARCHAR(100) DEFAULT NULL',
        'weight' => 'VARCHAR(50) DEFAULT NULL',
        'brand' => 'VARCHAR(200) DEFAULT NULL',
        'is_featured' => 'TINYINT(1) DEFAULT 0',
        'is_trending' => 'TINYINT(1) DEFAULT 0',
        'is_best_seller' => 'TINYINT(1) DEFAULT 0',
        'is_new_arrival' => 'TINYINT(1) DEFAULT 0',
        'is_flash_sale' => 'TINYINT(1) DEFAULT 0',
        'flash_sale_end_date' => 'DATETIME DEFAULT NULL',
        'rating' => 'DECIMAL(2,1) DEFAULT 0',
        'review_count' => 'INT DEFAULT 0',
        'tags' => 'JSON',
        'variants' => 'JSON',
        'attributes' => 'JSON',
        'specifications' => 'JSON',
    ];

    foreach ($required as $col => $definition) {
        if (!in_array($col, $existing)) {
            try {
                $pdo->exec("ALTER TABLE products ADD COLUMN `$col` $definition");
                serverLog("Auto-added missing column: products.$col", 'INFO');
            } catch (PDOException $e) {
                serverLog("Failed to add column products.$col: " . $e->getMessage(), 'WARNING');
            }
        }
    }
}
$method = $_SERVER['REQUEST_METHOD'];

// Read raw input once and cache it (php://input can only be read once)
$_SERVER['_RAW_INPUT'] = file_get_contents('php://input');

// Support _method override for hosts that block PUT/DELETE
if ($method === 'POST') {
    $input = json_decode($_SERVER['_RAW_INPUT'], true);
    if (!empty($input['_method']) && in_array(strtoupper($input['_method']), ['PUT', 'DELETE'])) {
        $method = strtoupper($input['_method']);
        // Store remaining data without _method key
        $_SERVER['_RAW_INPUT'] = json_encode(array_diff_key($input, ['_method' => 1]));
    }
}

// ─── GET: Public product listing with caching ───
if ($method === 'GET') {
    $cat = sanitize($_GET['category'] ?? '', 200);
    $search = sanitize($_GET['search'] ?? '', 200);
    $slug = sanitize($_GET['slug'] ?? '', 500);
    $page = max(1, intval($_GET['page'] ?? 1));
    $limit = min(100, max(1, intval($_GET['limit'] ?? 50)));
    $offset = ($page - 1) * $limit;

    // Build cache key from query params
    $cacheKey = "products:list:" . md5("$cat|$search|$slug|$page|$limit");
    $cached = cacheGet($cacheKey);

    if ($cached !== null) {
        // Cache HIT — add header for debugging
        header('X-Cache: HIT');
        header('Cache-Control: public, max-age=60');
        jsonResponse($cached);
    }

    // Cache MISS — query DB
    header('X-Cache: MISS');

    $selectCols = "id, name, slug, short_description, price, original_price, images, media, category, category_slug, category_id, stock, sku, weight, brand, is_featured, is_trending, is_best_seller, is_new_arrival, is_flash_sale, flash_sale_end_date, rating, review_count, tags, variants, attributes, specifications, created_at";

    $sql = "SELECT $selectCols FROM products WHERE 1=1";
    $countSql = "SELECT COUNT(*) FROM products WHERE 1=1";
    $params = [];

    if ($slug) {
        // Single product by slug — include description
        $sql = "SELECT $selectCols, description FROM products WHERE slug = ?";
        $countSql = "SELECT COUNT(*) FROM products WHERE slug = ?";
        $params[] = $slug;
    } else {
        if ($cat) {
            $sql .= " AND category_slug = ?";
            $countSql .= " AND category_slug = ?";
            $params[] = $cat;
        }
        if ($search) {
            $sql .= " AND (name LIKE ? OR sku LIKE ? OR tags LIKE ?)";
            $countSql .= " AND (name LIKE ? OR sku LIKE ? OR tags LIKE ?)";
            $s = "%$search%";
            $params = array_merge($params, [$s, $s, $s]);
        }
    }

    // Get total count
    $countStmt = $pdo->prepare($countSql);
    $countStmt->execute($params);
    $totalItems = (int)$countStmt->fetchColumn();

    if (!$slug) {
        $sql .= " ORDER BY created_at DESC LIMIT ? OFFSET ?";
        $params[] = $limit;
        $params[] = $offset;
    }

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $products = $stmt->fetchAll();

    // Parse JSON fields
    foreach ($products as &$p) {
        $p['images'] = json_decode($p['images'] ?? '[]', true) ?: [];
        $p['tags'] = json_decode($p['tags'] ?? '[]', true) ?: [];
        $p['variants'] = json_decode($p['variants'] ?? 'null', true);
        $p['attributes'] = json_decode($p['attributes'] ?? '[]', true) ?: [];
        $p['specifications'] = json_decode($p['specifications'] ?? 'null', true);
        $p['media'] = json_decode($p['media'] ?? '[]', true) ?: [];
    }

    $response = [
        'data' => $products,
        'pagination' => [
            'page' => $page,
            'limit' => $limit,
            'total' => $totalItems,
            'totalPages' => max(1, ceil($totalItems / $limit)),
        ],
    ];

    // Cache for 2 minutes (products change occasionally)
    cacheSet($cacheKey, $response, 120);
    header('Cache-Control: public, max-age=60');
    jsonResponse($response);
}

// ─── POST: Create product (Admin only) ───
if ($method === 'POST') {
    requireAdmin(['admin', 'moderator']);
    
    try {
        ensureProductColumns($pdo);
    } catch (Exception $e) {
        serverLog("ensureProductColumns failed: " . $e->getMessage(), 'ERROR');
        // Continue anyway — columns may already exist
    }
    
    $data = getInput();

    if (empty($data['name']) || empty($data['slug'])) {
        // Also check if data was received at all
        if (empty($data)) {
            logAndError('No data received. Check Content-Type header and request body.', 400);
        }
        logAndError('Product name and slug are required. Received: ' . json_encode(array_keys($data)), 400);
    }

    try {
        // Ensure all required columns exist
        $columns = [];
        $result = $pdo->query("SHOW COLUMNS FROM products");
        while ($col = $result->fetch()) {
            $columns[] = $col['Field'];
        }

        // Build dynamic insert based on actual table columns
        $insertCols = [];
        $insertVals = [];
        $insertParams = [];

        $fieldMap = [
            'name' => sanitize($data['name'] ?? '', 500),
            'slug' => sanitize($data['slug'] ?? '', 500),
            'description' => $data['description'] ?? '',
            'short_description' => $data['shortDescription'] ?? $data['short_description'] ?? null,
            'price' => floatval($data['price'] ?? 0),
            'original_price' => isset($data['originalPrice']) ? floatval($data['originalPrice']) : (isset($data['original_price']) ? floatval($data['original_price']) : null),
            'images' => json_encode($data['images'] ?? [], JSON_UNESCAPED_UNICODE),
            'media' => json_encode($data['media'] ?? [], JSON_UNESCAPED_UNICODE),
            'category' => $data['category'] ?? '',
            'category_slug' => $data['categorySlug'] ?? $data['category_slug'] ?? '',
            'category_id' => intval($data['categoryId'] ?? $data['category_id'] ?? 0) ?: null,
            'stock' => intval($data['stock'] ?? 0),
            'sku' => $data['sku'] ?? null,
            'weight' => $data['weight'] ?? null,
            'brand' => $data['brand'] ?? null,
            'is_featured' => intval($data['isFeatured'] ?? $data['is_featured'] ?? 0),
            'is_trending' => intval($data['isTrending'] ?? $data['is_trending'] ?? 0),
            'is_best_seller' => intval($data['isBestSeller'] ?? $data['is_best_seller'] ?? 0),
            'is_new_arrival' => intval($data['isNewArrival'] ?? $data['is_new_arrival'] ?? 0),
            'is_flash_sale' => intval($data['isFlashSale'] ?? $data['is_flash_sale'] ?? 0),
            'flash_sale_end_date' => $data['flashSaleEndDate'] ?? $data['flash_sale_end_date'] ?? null,
            'tags' => json_encode($data['tags'] ?? [], JSON_UNESCAPED_UNICODE),
            'variants' => json_encode($data['variants'] ?? null, JSON_UNESCAPED_UNICODE),
            'attributes' => json_encode($data['attributes'] ?? [], JSON_UNESCAPED_UNICODE),
            'specifications' => json_encode($data['specifications'] ?? null, JSON_UNESCAPED_UNICODE),
        ];

        foreach ($fieldMap as $col => $val) {
            if (in_array($col, $columns)) {
                $insertCols[] = $col;
                $insertVals[] = '?';
                $insertParams[] = $val;
            }
        }

        $sql = "INSERT INTO products (" . implode(', ', $insertCols) . ") VALUES (" . implode(', ', $insertVals) . ")";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($insertParams);

        // Invalidate product caches
        cacheInvalidate('products:');

        serverLog("Product created: " . ($data['name'] ?? 'unnamed'));
        jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()], 201);
    } catch (PDOException $e) {
        serverLog("Product create failed: " . $e->getMessage() . " | Params: " . json_encode($insertParams ?? []), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Failed to create product. Please check required fields and try again.'], 500);
    } catch (Exception $e) {
        serverLog("Product create unexpected error: " . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'An unexpected error occurred. Please try again.'], 500);
    }
}

// ─── PUT: Update product (Admin only) ───
if ($method === 'PUT') {
    requireAdmin(['admin', 'moderator']);
    ensureProductColumns($pdo);
    $data = getInput();
    $id = intval($data['id'] ?? 0);
    if (!$id) logAndError('Product id is required', 400);

    // Get actual table columns
    $existingCols = [];
    $result = $pdo->query("SHOW COLUMNS FROM products");
    while ($col = $result->fetch()) {
        $existingCols[] = $col['Field'];
    }

    $allowed = ['name','slug','description','short_description','price','original_price','category','category_slug','category_id','stock','sku','weight','brand','is_featured','is_trending','is_best_seller','is_new_arrival','is_flash_sale','flash_sale_end_date'];
    $fields = [];
    $params = [];

    $camelMap = [
        'shortDescription' => 'short_description', 'originalPrice' => 'original_price',
        'categorySlug' => 'category_slug', 'categoryId' => 'category_id',
        'isFeatured' => 'is_featured', 'isTrending' => 'is_trending',
        'isBestSeller' => 'is_best_seller', 'isNewArrival' => 'is_new_arrival',
        'isFlashSale' => 'is_flash_sale', 'flashSaleEndDate' => 'flash_sale_end_date',
        'weight' => 'weight', 'brand' => 'brand',
    ];

    foreach ($data as $k => $v) {
        $col = $camelMap[$k] ?? $k;
        if (in_array($col, $allowed) && in_array($col, $existingCols)) { $fields[] = "$col = ?"; $params[] = $v; }
    }
    $jsonFields = ['images', 'tags', 'variants', 'attributes', 'specifications', 'media'];
    foreach ($jsonFields as $jf) {
        if (isset($data[$jf]) && in_array($jf, $existingCols)) {
            $fields[] = "$jf = ?";
            $params[] = json_encode($data[$jf], JSON_UNESCAPED_UNICODE);
        }
    }

    if (empty($fields)) logAndError('No fields to update', 400);
    
    try {
        $params[] = $id;
        $pdo->prepare("UPDATE products SET " . implode(', ', $fields) . " WHERE id = ?")->execute($params);
        cacheInvalidate('products:');
        serverLog("Product updated: ID=$id");
        jsonResponse(['success' => true]);
    } catch (PDOException $e) {
        serverLog("Product update failed: " . $e->getMessage(), 'ERROR');
        logAndError('Failed to update product: ' . $e->getMessage(), 500, 'ERROR');
    }
}

// ─── DELETE: Remove product(s) (Admin only) ───
if ($method === 'DELETE') {
    requireAdmin(['admin', 'moderator']);
    
    // Support bulk delete via comma-separated ids
    $idParam = $_GET['id'] ?? '';
    $ids = array_filter(array_map('intval', explode(',', $idParam)));
    
    if (empty($ids)) logAndError('Product id is required', 400);
    
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $pdo->prepare("DELETE FROM products WHERE id IN ($placeholders)")->execute($ids);
    cacheInvalidate('products:');

    serverLog("Product(s) deleted: IDs=" . implode(',', $ids));
    jsonResponse(['success' => true, 'deleted' => count($ids)]);
}

// ─── Fallback: Method not allowed ───
http_response_code(405);
echo json_encode(['success' => false, 'error' => 'Method not allowed']);
exit;
