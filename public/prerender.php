<?php
/**
 * Bot Prerender — Serves static HTML with full OG/meta tags for crawlers
 * Detects Facebook, Google, Twitter, TikTok, LinkedIn bots
 * Serves proper meta tags for product, shop, and generic pages
 */
require_once __DIR__ . '/api/config.php';

$uri = $_SERVER['REQUEST_URI'] ?? '/';
$uri = strtok($uri, '?'); // strip query string for matching

// ── Detect page type ──
$isProduct = preg_match('#^/product/([a-zA-Z0-9_-]+)#', $uri, $productMatch);
$isShop = str_starts_with($uri, '/shop');
$isCategory = $isShop && !empty($_GET['cat']);

$pdo = getDB();
$siteUrl = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://imegamartbd.com';

// Fetch site settings (supports both legacy flat keys and new site_branding JSON blob)
$siteName = 'I Mega Mart';
$siteDesc = 'বাংলাদেশের বিশ্বস্ত অনলাইন শপ';
$siteLogo = $siteUrl . '/logo.png';
try {
    $stmt = $pdo->query("SELECT `key`, `value` FROM settings WHERE `key` IN ('siteName','siteDescription','logoUrl','site_branding')");
    while ($row = $stmt->fetch()) {
        if ($row['key'] === 'siteName' && $row['value']) $siteName = $row['value'];
        if ($row['key'] === 'siteDescription' && $row['value']) $siteDesc = $row['value'];
        if ($row['key'] === 'logoUrl' && $row['value']) $siteLogo = resolveUrl($row['value'], $siteUrl);
        if ($row['key'] === 'site_branding' && $row['value']) {
            $branding = json_decode($row['value'], true);
            if (is_array($branding)) {
                if (!empty($branding['siteName'])) $siteName = $branding['siteName'];
                if (!empty($branding['siteTagline']) && $siteDesc === 'বাংলাদেশের বিশ্বস্ত অনলাইন শপ') $siteDesc = $branding['siteTagline'];
                if (!empty($branding['logoUrl'])) {
                    $logo = trim($branding['logoUrl']);
                    // Skip data:/blob: URIs (cannot be shared across origins)
                    if ($logo && strpos($logo, 'data:') !== 0 && strpos($logo, 'blob:') !== 0) {
                        $siteLogo = resolveUrl($logo, $siteUrl);
                    }
                }
            }
        }
    }
} catch (Exception $e) {}

// ── Build meta tags based on page type ──
$meta = [
    'title' => $siteName,
    'description' => $siteDesc,
    'image' => $siteLogo,
    'url' => $siteUrl . $uri,
    'type' => 'website',
    'extra' => '',
];

if ($isProduct && !empty($productMatch[1])) {
    $slug = $productMatch[1];
    try {
        $stmt = $pdo->prepare("SELECT id, name, slug, short_description, description, price, original_price, images, stock, brand, category, sku, rating, review_count FROM products WHERE slug = ? LIMIT 1");
        $stmt->execute([$slug]);
        $p = $stmt->fetch();
        if ($p) {
            $images = json_decode($p['images'] ?? '[]', true) ?: [];
            $desc = strip_tags($p['short_description'] ?: $p['description'] ?: '');
            $desc = mb_substr(trim(preg_replace('/\s+/', ' ', $desc)), 0, 300);
            $price = (float)$p['price'];
            $originalPrice = (float)($p['original_price'] ?? 0);
            $inStock = (int)$p['stock'] > 0;

            $meta['title'] = $p['name'] . ' | ' . $siteName;
            $meta['description'] = $desc ?: $p['name'];
            $meta['image'] = !empty($images[0]) ? resolveUrl($images[0], $siteUrl) : $siteLogo;
            $meta['url'] = $siteUrl . '/product/' . $p['slug'];
            $meta['type'] = 'product';

            // Product-specific OG tags
            $extra = '';
            $extra .= mtag('product:price:amount', $price);
            $extra .= mtag('product:price:currency', 'BDT');
            $extra .= mtag('product:availability', $inStock ? 'in stock' : 'out of stock');
            $extra .= mtag('product:condition', 'new');
            $extra .= mtag('product:retailer_item_id', $p['id']);
            if ($p['brand']) $extra .= mtag('product:brand', $p['brand']);
            if ($p['category']) $extra .= mtag('product:category', $p['category']);
            if ($p['sku']) $extra .= mtag('product:retailer_part_no', $p['sku']);
            if ($originalPrice > $price) {
                $extra .= mtag('product:original_price:amount', $originalPrice);
                $extra .= mtag('product:original_price:currency', 'BDT');
                $extra .= mtag('product:sale_price:amount', $price);
                $extra .= mtag('product:sale_price:currency', 'BDT');
            }

            // Additional images
            for ($i = 1; $i < min(count($images), 5); $i++) {
                $extra .= '    <meta property="og:image" content="' . e(resolveUrl($images[$i], $siteUrl)) . '" />' . "\n";
            }

            // JSON-LD Product
            $jsonLd = [
                '@context' => 'https://schema.org',
                '@type' => 'Product',
                'name' => $p['name'],
                'description' => $desc,
                'image' => !empty($images[0]) ? resolveUrl($images[0], $siteUrl) : $siteLogo,
                'sku' => $p['sku'] ?: $p['id'],
                'brand' => ['@type' => 'Brand', 'name' => $p['brand'] ?: $siteName],
                'offers' => [
                    '@type' => 'Offer',
                    'price' => number_format($price, 2, '.', ''),
                    'priceCurrency' => 'BDT',
                    'availability' => $inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                    'url' => $meta['url'],
                    'seller' => ['@type' => 'Organization', 'name' => $siteName],
                ],
            ];
            if ($p['rating'] && $p['review_count']) {
                $jsonLd['aggregateRating'] = [
                    '@type' => 'AggregateRating',
                    'ratingValue' => $p['rating'],
                    'reviewCount' => $p['review_count'],
                    'bestRating' => '5',
                ];
            }
            $extra .= '    <script type="application/ld+json">' . json_encode($jsonLd, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . '</script>' . "\n";

            $meta['extra'] = $extra;
        }
    } catch (Exception $e) {}
} elseif ($isCategory && !empty($_GET['cat'])) {
    $catSlug = $_GET['cat'];
    try {
        $stmt = $pdo->prepare("SELECT name, image_url FROM categories WHERE slug = ? LIMIT 1");
        $stmt->execute([$catSlug]);
        $cat = $stmt->fetch();
        if ($cat) {
            $meta['title'] = $cat['name'] . ' | ' . $siteName;
            $meta['description'] = $cat['name'] . ' — ' . $siteName . ' এ সেরা দামে কিনুন';
            if ($cat['image_url']) $meta['image'] = resolveUrl($cat['image_url'], $siteUrl);
        }
    } catch (Exception $e) {}
}

// ── Render minimal HTML shell ──
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300, stale-while-revalidate=60');
header('X-Prerender: bot');

$html = '<!DOCTYPE html>
<html lang="bn" dir="ltr">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>' . e($meta['title']) . '</title>
    <meta name="description" content="' . e($meta['description']) . '" />
    <link rel="canonical" href="' . e($meta['url']) . '" />

    <!-- Open Graph -->
    <meta property="og:title" content="' . e($meta['title']) . '" />
    <meta property="og:description" content="' . e($meta['description']) . '" />
    <meta property="og:image" content="' . e($meta['image']) . '" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="' . e($meta['url']) . '" />
    <meta property="og:type" content="' . e($meta['type']) . '" />
    <meta property="og:site_name" content="' . e($siteName) . '" />
    <meta property="og:locale" content="bn_BD" />
' . $meta['extra'] . '
    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="' . e($meta['title']) . '" />
    <meta name="twitter:description" content="' . e($meta['description']) . '" />
    <meta name="twitter:image" content="' . e($meta['image']) . '" />
</head>
<body>
    <h1>' . e($meta['title']) . '</h1>
    <p>' . e($meta['description']) . '</p>
    <p><a href="' . e($meta['url']) . '">' . e($meta['url']) . '</a></p>
</body>
</html>';

echo $html;
exit;

// ── Helpers ──
function e(string $s): string {
    return htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

function mtag(string $property, $content): string {
    return '    <meta property="' . e($property) . '" content="' . e((string)$content) . '" />' . "\n";
}

function resolveUrl(string $url, string $base): string {
    if (str_starts_with($url, 'http')) return $url;
    return rtrim($base, '/') . '/' . ltrim($url, '/');
}
