<?php
/**
 * Products API — Performance Optimized
 * GET: Public — browse products with pagination + caching
 * POST/PUT/DELETE: Admin only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/product_media.php';
require_once __DIR__ . '/utils/image_variants.php';

/**
 * The cost price a request is asking for, or NULL when it is not stating one.
 *
 * Blank, missing and non-numeric all mean "not known" and must stay NULL.
 * Coercing them to 0 would be the costly mistake here: a zero cost reports
 * the entire sale as profit, and it does it silently, on every report, for
 * as long as nobody notices.
 */
/**
 * Image URLs come back from the admin form exactly as served, i.e. with the
 * "?iw=&ih=&v=" descriptors imgDescribeStoredUrl() adds at serve time. Stored
 * URLs must stay bare: the descriptors are recomputed on every read, and the
 * variant pipeline locates files by the bare path.
 */
function productStoredImages($images): array
{
    if (!is_array($images)) {
        return [];
    }
    return array_values(array_map(static function ($u) {
        if (is_string($u) && strncmp($u, '/uploads/', 9) === 0 && ($q = strpos($u, '?')) !== false) {
            return substr($u, 0, $q);
        }
        return $u;
    }, $images));
}

function productCostPrice(array $data): ?float
{
    $raw = $data['costPrice'] ?? $data['cost_price'] ?? null;
    if ($raw === null || $raw === '' || !is_numeric($raw)) {
        return null;
    }
    $value = round((float) $raw, 2);
    return $value < 0 ? null : $value;
}

/**
 * Product FAQs: a list of {question, answer}. Blank rows are dropped so an
 * admin who adds a row and leaves it empty does not publish an empty accordion.
 */
function productNormalizeFaqs($raw): array
{
    if (!is_array($raw)) {
        return [];
    }
    $out = [];
    foreach ($raw as $row) {
        if (!is_array($row)) {
            continue;
        }
        $q = trim((string) ($row['question'] ?? ''));
        $a = trim((string) ($row['answer'] ?? ''));
        if ($q === '' || $a === '') {
            continue;
        }
        $out[] = ['question' => mb_substr($q, 0, 300), 'answer' => mb_substr($a, 0, 2000)];
        if (count($out) >= 30) {
            break;
        }
    }
    return $out;
}

/** Box contents: a list of non-empty strings ("1 x USB cable"). */
function productNormalizeBoxContents($raw): array
{
    if (!is_array($raw)) {
        return [];
    }
    $out = [];
    foreach ($raw as $line) {
        if (is_array($line)) {
            continue;
        }
        $text = trim((string) $line);
        if ($text === '') {
            continue;
        }
        $out[] = mb_substr($text, 0, 200);
        if (count($out) >= 40) {
            break;
        }
    }
    return $out;
}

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
        'cost_price' => 'DECIMAL(10,2) DEFAULT NULL',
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
        'faqs' => 'JSON',
        'box_contents' => 'JSON',
        'allow_preorder' => 'TINYINT(1) DEFAULT 0',
        // Sales made before/outside this shop, added to the real order count shown on cards.
        'sold_base' => 'INT DEFAULT 0',
        'show_stock_badge' => 'TINYINT(1) DEFAULT 0',
        // Checkout form embedded at the bottom of the product page (Buy Now scrolls to it).
        'inline_checkout' => 'TINYINT(1) DEFAULT 0',
        // Search-result title and snippet; empty means the name and short description are used.
        'seo_title' => 'VARCHAR(255) DEFAULT NULL',
        'seo_description' => 'VARCHAR(500) DEFAULT NULL',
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

/**
 * Send a product response with a validator. `no-cache` still lets a browser keep
 * a copy, but it must revalidate every time (a cheap 304 when nothing changed).
 * It used to be `public, max-age=60`, which let a browser reuse a pre-save copy
 * for a minute: an admin re-opening a product after saving saw the old videos,
 * and saving again wrote them back; a shopper's reload kept showing the old media.
 */
function productsRespond(array $response, string $cacheState): void {
    $etag = '"' . sha1(json_encode($response, JSON_UNESCAPED_UNICODE)) . '"';
    header('X-Cache: ' . $cacheState);
    header('Cache-Control: no-cache');
    header('ETag: ' . $etag);
    foreach (explode(',', (string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) as $candidate) {
        // mod_deflate appends -gzip to the ETag of a compressed response.
        $candidate = preg_replace('/-(gzip|br)"$/', '"', preg_replace('#^W/#', '', trim($candidate)));
        if ($candidate === $etag) {
            http_response_code(304);
            exit;
        }
    }
    jsonResponse($response);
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

    // Cost price is the shop's margin: only a signed-in admin's request carries
    // it, and that request has its own cache entry so the two shapes never mix.
    $viewerIsAdmin = optionalAdminUser() !== null;
    // Build cache key from query params
    $cacheKey = "products:list:" . md5("$cat|$search|$slug|$page|$limit|" . ($viewerIsAdmin ? 'admin' : 'public'));
    $cached = cacheGet($cacheKey);

    if ($cached !== null) {
        productsRespond($cached, 'HIT');
    }

    $selectCols = "id, name, slug, short_description, price, original_price, images, media, category, category_slug, category_id, stock, sku, weight, brand, is_featured, is_trending, is_best_seller, is_new_arrival, is_flash_sale, flash_sale_end_date, rating, review_count, tags, variants, attributes, specifications, created_at";
    // Columns added after an install may not exist yet, and GET must never run
    // DDL (ensureProductColumns() is a write-path concern). Select the optional
    // ones only where they are present, so an un-migrated database serves the
    // catalogue as before instead of 500-ing the whole storefront.
    $productCols = [];
    $colRes = $pdo->query('SHOW COLUMNS FROM products');
    while ($c = $colRes->fetch()) {
        $productCols[] = $c['Field'];
    }
    foreach (['cost_price', 'faqs', 'box_contents', 'allow_preorder', 'sold_base', 'show_stock_badge', 'inline_checkout', 'seo_title', 'seo_description'] as $optional) {
        if ($optional === 'cost_price' && !$viewerIsAdmin) {
            continue;
        }
        if (in_array($optional, $productCols, true)) {
            $selectCols .= ", $optional";
        }
    }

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

    // Real units sold per product: every order that was not cancelled, rejected or
    // still pending. Never breaks the catalogue if the order tables are absent.
    $soldByProduct = [];
    try {
        $soldRes = $pdo->query(
            "SELECT oi.product_id, SUM(oi.quantity) AS qty FROM order_items oi
               JOIN orders o ON o.id = oi.order_id
              WHERE LOWER(o.status) NOT IN ('pending','cancelled','rejected','blocked','failed','refunded','returned','needs_review','test')
              GROUP BY oi.product_id"
        );
        foreach ($soldRes->fetchAll() as $row) {
            $soldByProduct[(string) $row['product_id']] = (int) $row['qty'];
        }
    } catch (Throwable $e) {
        /* no orders yet, or tables not installed: every count is the base alone */
    }

    // Parse JSON fields
    foreach ($products as &$p) {
        // Variant descriptors are added at serve time from the files on disk,
        // so images uploaded before the WebP pipeline still get a srcset.
        $p['images'] = array_map('imgDescribeStoredUrl', json_decode($p['images'] ?? '[]', true) ?: []);
        $p['tags'] = json_decode($p['tags'] ?? '[]', true) ?: [];
        $p['variants'] = json_decode($p['variants'] ?? 'null', true);
        $p['attributes'] = json_decode($p['attributes'] ?? '[]', true) ?: [];
        $p['specifications'] = json_decode($p['specifications'] ?? 'null', true);
        // Optional PDP content: absent stays absent so the storefront can skip
        // the whole section rather than render an empty heading. The keys may
        // be missing entirely on a database that has not been migrated yet.
        $p['faqs'] = json_decode($p['faqs'] ?? '[]', true) ?: [];
        $p['boxContents'] = json_decode($p['box_contents'] ?? '[]', true) ?: [];
        $p['allowPreorder'] = (bool) ($p['allow_preorder'] ?? 0);
        // Public sold count = real shop orders only; admin-entered sold_base is
        // unverifiable social proof and must not inflate it (audit 2026-12-20).
        $p['sold_count'] = $soldByProduct[(string) $p['id']] ?? 0;
        // Lower-case slugs: the lookup is case-insensitive, so old mixed-case
        // links keep working while every canonical/sitemap URL is the same.
        $p['slug'] = strtolower((string) $p['slug']);
        // Names saved through sanitize() hold entities ("&amp;"); the storefront renders plain text.
        foreach (['name', 'category'] as $field) {
            $p[$field] = html_entity_decode((string) ($p[$field] ?? ''), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        }
        if (!$viewerIsAdmin) {
            // The public gets the sum above, never the padding. Stock is the
            // cart's quantity limit, so it cannot be hidden outright: it is
            // capped unless the shop chose to show the exact number.
            unset($p['sold_base']);
            if (empty($p['show_stock_badge'])) {
                // shortcut: 100 = ORDER_MAX_QTY_PER_LINE (utils/order_lines.php), the most one cart line may hold; change both together
                $p['stock'] = min((int) $p['stock'], 100);
                foreach (is_array($p['variants']) ? $p['variants'] : [] as $i => $v) {
                    if (is_array($v) && isset($v['stock'])) {
                        $p['variants'][$i]['stock'] = min((int) $v['stock'], 100);
                    }
                }
            }
        }
        $p['showStockBadge'] = (bool) ($p['show_stock_badge'] ?? 0);
        $p['inlineCheckout'] = (bool) ($p['inline_checkout'] ?? 0);
        // Only validated, canonical media ever leaves the server — a legacy or
        // tampered row is cleaned here rather than trusted by the storefront.
        $p['media'] = productMediaSanitizeStored(json_decode($p['media'] ?? '[]', true));
    }
    unset($p);

    $response = [
        'data' => $products,
        'pagination' => [
            'page' => $page,
            'limit' => $limit,
            'total' => $totalItems,
            'totalPages' => max(1, ceil($totalItems / $limit)),
        ],
    ];

    // Cache for 2 minutes (products change occasionally); every write invalidates it.
    cacheSet($cacheKey, $response, 120);
    productsRespond($response, 'MISS');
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

    $mediaResult = productMediaNormalizeInput($data['media'] ?? []);
    if (!$mediaResult['ok']) {
        jsonResponse(['success' => false, 'error' => $mediaResult['error'], 'field' => 'media'], 422);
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
            // What the shop pays for it. Blank stays NULL rather than 0: an
            // unknown cost must read as unknown, not as free stock.
            'cost_price' => productCostPrice($data),
            'images' => json_encode(productStoredImages($data['images'] ?? []), JSON_UNESCAPED_UNICODE),
            'media' => json_encode($mediaResult['items'], JSON_UNESCAPED_UNICODE),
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
            'faqs' => json_encode(productNormalizeFaqs($data['faqs'] ?? []), JSON_UNESCAPED_UNICODE),
            'box_contents' => json_encode(productNormalizeBoxContents($data['boxContents'] ?? $data['box_contents'] ?? []), JSON_UNESCAPED_UNICODE),
            'allow_preorder' => intval($data['allowPreorder'] ?? $data['allow_preorder'] ?? 0),
            'sold_base' => max(0, intval($data['soldBase'] ?? $data['sold_base'] ?? 0)),
            'show_stock_badge' => intval($data['showStockBadge'] ?? $data['show_stock_badge'] ?? 0),
            'inline_checkout' => intval($data['inlineCheckout'] ?? $data['inline_checkout'] ?? 0),
            'seo_title' => $data['seoTitle'] ?? $data['seo_title'] ?? null,
            'seo_description' => $data['seoDescription'] ?? $data['seo_description'] ?? null,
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

    if (array_key_exists('media', $data)) {
        $mediaResult = productMediaNormalizeInput($data['media']);
        if (!$mediaResult['ok']) {
            jsonResponse(['success' => false, 'error' => $mediaResult['error'], 'field' => 'media'], 422);
        }
        // [] is a real value here: it is how an admin removes every video.
        $data['media'] = $mediaResult['items'];
    }

    // Get actual table columns
    $existingCols = [];
    $result = $pdo->query("SHOW COLUMNS FROM products");
    while ($col = $result->fetch()) {
        $existingCols[] = $col['Field'];
    }

    $allowed = ['name','slug','description','short_description','price','cost_price','original_price','category','category_slug','category_id','stock','sku','weight','brand','is_featured','is_trending','is_best_seller','is_new_arrival','is_flash_sale','flash_sale_end_date','allow_preorder','sold_base','show_stock_badge','inline_checkout','seo_title','seo_description'];
    $fields = [];
    $params = [];

    $camelMap = [
        'shortDescription' => 'short_description', 'originalPrice' => 'original_price',
        'costPrice' => 'cost_price',
        'allowPreorder' => 'allow_preorder',
        'soldBase' => 'sold_base', 'showStockBadge' => 'show_stock_badge', 'inlineCheckout' => 'inline_checkout',
        'seoTitle' => 'seo_title', 'seoDescription' => 'seo_description',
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
    // FAQ and box-contents arrive camelCase from the admin form; normalise both
    // shape and key before they reach the JSON writer below. An empty array is
    // a real value — it is how an admin removes every entry.
    if (array_key_exists('boxContents', $data)) {
        $data['box_contents'] = $data['boxContents'];
    }
    if (array_key_exists('faqs', $data)) {
        $data['faqs'] = productNormalizeFaqs($data['faqs']);
    }
    if (array_key_exists('box_contents', $data)) {
        $data['box_contents'] = productNormalizeBoxContents($data['box_contents']);
    }

    if (isset($data['images'])) {
        $data['images'] = productStoredImages($data['images']);
    }
    $jsonFields = ['images', 'tags', 'variants', 'attributes', 'specifications', 'media', 'faqs', 'box_contents'];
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
