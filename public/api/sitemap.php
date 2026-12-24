<?php
/**
 * Dynamic Sitemap Generator
 * Generates XML sitemap from products and categories in DB
 */
header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=3600');

// Load config without JSON content-type override
require_once __DIR__ . '/utils/db_config.php';
require_once __DIR__ . '/utils/page_head.php';

$domain = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://immbd.com';

echo '<?xml version="1.0" encoding="UTF-8"?>';
echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

// Static pages
$staticPages = [
    ['loc' => '/', 'priority' => '1.0', 'changefreq' => 'daily'],
    ['loc' => '/shop', 'priority' => '0.9', 'changefreq' => 'daily'],
    ['loc' => '/offers', 'priority' => '0.7', 'changefreq' => 'daily'],
    ['loc' => '/track-order', 'priority' => '0.6', 'changefreq' => 'monthly'],
    ['loc' => '/contact', 'priority' => '0.5', 'changefreq' => 'monthly'],
    ['loc' => '/faq', 'priority' => '0.5', 'changefreq' => 'monthly'],
    ['loc' => '/shipping-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/return-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/refund-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/privacy-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/terms', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/about', 'priority' => '0.3', 'changefreq' => 'monthly'],
];

foreach ($staticPages as $page) {
    echo '<url>';
    echo '<loc>' . $domain . htmlspecialchars($page['loc']) . '</loc>';
    echo '<changefreq>' . $page['changefreq'] . '</changefreq>';
    echo '<priority>' . $page['priority'] . '</priority>';
    echo '</url>';
}

// No database configured yet: serve the static pages only.
if (!dbConfigured()) {
    echo '</urlset>';
    exit;
}

// Dynamic: Products
try {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER, DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
    );

    // products.php adds edited_at at the first save after an update of the shop.
    $changed = $pdo->query("SHOW COLUMNS FROM products LIKE 'edited_at'")->fetch() ? 'COALESCE(edited_at, created_at)' : 'created_at';
    $stmt = $pdo->query("SELECT slug, $changed AS changed_at FROM products WHERE stock > 0 ORDER BY created_at DESC LIMIT 5000");
    while ($row = $stmt->fetch()) {
        echo '<url>';
        echo '<loc>' . $domain . '/product/' . htmlspecialchars(rawurlencode(strtolower($row['slug']))) . '</loc>'; // a slug may hold spaces
        echo '<lastmod>' . date('Y-m-d', strtotime($row['changed_at'])) . '</lastmod>';
        echo '<changefreq>weekly</changefreq>';
        echo '<priority>0.8</priority>';
        echo '</url>';
    }

    // Categories
    $stmt = $pdo->query("SELECT slug FROM categories WHERE is_active = 1 ORDER BY sort_order");
    while ($row = $stmt->fetch()) {
        echo '<url>';
        echo '<loc>' . $domain . htmlspecialchars(categoryPath($row['slug'])) . '</loc>';
        echo '<changefreq>weekly</changefreq>';
        echo '<priority>0.7</priority>';
        echo '</url>';
    }
} catch (PDOException $e) {
    // Silently skip DB pages if connection fails
}

echo '</urlset>';
