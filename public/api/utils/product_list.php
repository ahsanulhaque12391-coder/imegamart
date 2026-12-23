<?php
/**
 * The products as the storefront reads them. products.php answers with this list and boot.php
 * draws a page's first screen from it, so both say the same: prices, order, stock, pictures.
 */
require_once __DIR__ . '/../middleware/cache.php';
require_once __DIR__ . '/product_media.php';
require_once __DIR__ . '/image_variants.php';

/**
 * One page of products (or, with a slug, that product and its description), newest first.
 *
 * @param callable(): PDO $db     only called when the answer is not in the cache
 * @param array{cat?:string, search?:string, slug?:string, page?:int, limit?:int} $ask
 * @param bool            $hit    set to whether it came from the cache
 * @return array{data: list<array<string, mixed>>, pagination: array<string, int>}
 */
function productList(callable $db, array $ask = [], bool $viewerIsAdmin = false, bool &$hit = true): array
{
    ['cat' => $cat, 'search' => $search, 'slug' => $slug, 'page' => $page, 'limit' => $limit] = $ask + ['cat' => '', 'search' => '', 'slug' => '', 'page' => 1, 'limit' => 50];
    // Cost price is the shop's margin: only a signed-in admin's request carries
    // it, and that request has its own cache entry so the two shapes never mix.
    $cacheKey = 'products:list:' . md5("$cat|$search|$slug|$page|$limit|" . ($viewerIsAdmin ? 'admin' : 'public'));
    $cached = cacheGet($cacheKey);
    $hit = $cached !== null;
    if ($hit) {
        return $cached;
    }
    $pdo = $db();

    $selectCols = 'id, name, slug, short_description, price, original_price, images, media, category, category_slug, category_id, stock, sku, weight, brand, is_featured, is_trending, is_best_seller, is_new_arrival, is_flash_sale, flash_sale_end_date, rating, review_count, tags, variants, attributes, specifications, created_at';
    // Columns added after an install may not exist yet, and reading must never run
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
    $countSql = 'SELECT COUNT(*) FROM products WHERE 1=1';
    $params = [];

    if ($slug) {
        // Single product by slug — include description
        $sql = "SELECT $selectCols, description FROM products WHERE slug = ?";
        $countSql = 'SELECT COUNT(*) FROM products WHERE slug = ?';
        $params[] = $slug;
    } else {
        if ($cat) {
            $sql .= ' AND category_slug = ?';
            $countSql .= ' AND category_slug = ?';
            $params[] = $cat;
        }
        if ($search) {
            $sql .= ' AND (name LIKE ? OR sku LIKE ? OR tags LIKE ?)';
            $countSql .= ' AND (name LIKE ? OR sku LIKE ? OR tags LIKE ?)';
            $s = "%$search%";
            $params = array_merge($params, [$s, $s, $s]);
        }
    }

    // Get total count
    $countStmt = $pdo->prepare($countSql);
    $countStmt->execute($params);
    $totalItems = (int) $countStmt->fetchColumn();

    if (!$slug) {
        $sql .= ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
        $params[] = $limit;
        $params[] = ($page - 1) * $limit;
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

    // Cache for 2 minutes (products change occasionally); every write invalidates it. An address
    // without a product is not kept: whoever tries made-up addresses would fill the cache.
    if ($products || !$slug) {
        cacheSet($cacheKey, $response, 120);
    }
    return $response;
}
