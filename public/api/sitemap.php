<?php
/**
 * Dynamic Sitemap Generator
 * Generates XML sitemap from products and categories in DB
 */
header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=3600');

// Load config without JSON content-type override
$localConfig = __DIR__ . '/config.local.php';
if (file_exists($localConfig)) {
    require_once $localConfig;
} else {
    define('DB_HOST', 'localhost');
    define('DB_NAME', 'your_database_name');
    define('DB_USER', 'your_database_user');
    define('DB_PASS', 'your_database_password');
}

$domain = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://imegamartbd.com';

echo '<?xml version="1.0" encoding="UTF-8"?>';
echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

// Static pages
$staticPages = [
    ['loc' => '/', 'priority' => '1.0', 'changefreq' => 'daily'],
    ['loc' => '/shop', 'priority' => '0.9', 'changefreq' => 'daily'],
    ['loc' => '/track-order', 'priority' => '0.6', 'changefreq' => 'monthly'],
    ['loc' => '/contact', 'priority' => '0.5', 'changefreq' => 'monthly'],
    ['loc' => '/faq', 'priority' => '0.5', 'changefreq' => 'monthly'],
    ['loc' => '/shipping-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/return-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
    ['loc' => '/refund-policy', 'priority' => '0.3', 'changefreq' => 'monthly'],
];

foreach ($staticPages as $page) {
    echo '<url>';
    echo '<loc>' . $domain . htmlspecialchars($page['loc']) . '</loc>';
    echo '<changefreq>' . $page['changefreq'] . '</changefreq>';
    echo '<priority>' . $page['priority'] . '</priority>';
    echo '</url>';
}

// Dynamic: Products
try {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER, DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
    );

    // Products (products table tracks created_at, not updated_at)
    $stmt = $pdo->query("SELECT slug, created_at FROM products WHERE stock > 0 ORDER BY created_at DESC LIMIT 5000");
    while ($row = $stmt->fetch()) {
        echo '<url>';
        echo '<loc>' . $domain . '/product/' . htmlspecialchars($row['slug']) . '</loc>';
        echo '<lastmod>' . date('Y-m-d', strtotime($row['created_at'])) . '</lastmod>';
        echo '<changefreq>weekly</changefreq>';
        echo '<priority>0.8</priority>';
        echo '</url>';
    }

    // Categories
    $stmt = $pdo->query("SELECT slug FROM categories WHERE is_active = 1 ORDER BY sort_order");
    while ($row = $stmt->fetch()) {
        echo '<url>';
        echo '<loc>' . $domain . '/shop?cat=' . htmlspecialchars($row['slug']) . '</loc>';
        echo '<changefreq>weekly</changefreq>';
        echo '<priority>0.7</priority>';
        echo '</url>';
    }
} catch (PDOException $e) {
    // Silently skip DB pages if connection fails
}

echo '</urlset>';
