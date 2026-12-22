<?php
/**
 * Bot Prerender — Serves static HTML with full OG/meta tags for crawlers
 * Detects Facebook, Google, Twitter, TikTok, LinkedIn bots
 * Serves proper meta tags for product, shop, and generic pages
 */
require_once __DIR__ . '/api/config.php';
require_once __DIR__ . '/api/utils/page_head.php';

$uri = $_SERVER['REQUEST_URI'] ?? '/';
$uri = strtok($uri, '?'); // strip query string for matching

// ── Detect page type ──
// Slugs may hold spaces or non-ASCII ("Combo Offer"), so take the whole segment and decode it.
$isProduct = preg_match('#^/product/([^/]+)#', $uri, $productMatch);
$page = strtolower(rtrim($uri, '/')) ?: '/';

$pdo = getDB();
$siteUrl = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://immbd.com';

// Fetch site settings (supports both legacy flat keys and new site_branding JSON blob)
$siteName = 'I Mega Mart';
$siteDesc = 'Baby walkers, bouncers and kids toys in Bangladesh. Cash on delivery nationwide.';
$siteLogo = $siteUrl . '/brand/og-image-v2.png';
try {
    $stmt = $pdo->query("SELECT setting_key AS `key`, setting_value AS `value` FROM site_settings WHERE setting_key = 'site_branding'");
    while ($row = $stmt->fetch()) {
        if ($row['key'] === 'site_branding' && $row['value']) {
            $branding = json_decode($row['value'], true);
            if (is_array($branding)) {
                if (!empty($branding['siteName'])) $siteName = $branding['siteName'];
                if (!empty($branding['logoUrl'])) {
                    $logo = trim($branding['logoUrl']);
                    // Skip data:/blob: URIs (cannot be shared across origins)
                    if ($logo && strpos($logo, 'data:') !== 0 && strpos($logo, 'blob:') !== 0 && !preg_match('#^/(logo|logo-mark)\.(png|webp)$#', $logo)) {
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
    $slug = rawurldecode($productMatch[1]);
    try {
        $stmt = $pdo->prepare("SELECT id, name, slug, short_description, description, price, original_price, images, stock, brand, category, sku, rating, review_count FROM products WHERE slug = ? LIMIT 1");
        $stmt->execute([$slug]);
        $p = $stmt->fetch();
        if (!$p) {
            http_response_code(404); // a removed product is a real 404 for crawlers, not a 200 with generic tags
        }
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
            $meta['url'] = $siteUrl . '/product/' . rawurlencode(strtolower($p['slug']));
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
                'name' => plain($p['name']),
                'description' => plain($desc),
                'image' => !empty($images[0]) ? resolveUrl($images[0], $siteUrl) : $siteLogo,
                'sku' => $p['sku'] ?: $p['id'],
                'brand' => ['@type' => 'Brand', 'name' => plain($p['brand'] ?: $siteName)],
                'offers' => [
                    '@type' => 'Offer',
                    'price' => number_format($price, 2, '.', ''),
                    'priceCurrency' => 'BDT',
                    'availability' => $inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
                    'url' => $meta['url'],
                    'seller' => ['@type' => 'Organization', 'name' => $siteName],
                    // Same 30-day validity the React ProductJsonLd sends; without
                    // it Google flags the offer and may drop the price snippet.
                    'priceValidUntil' => date('Y-m-d', strtotime('+30 days')),
                    'shippingDetails' => [
                        '@type' => 'OfferShippingDetails',
                        'shippingRate' => ['@type' => 'MonetaryAmount', 'value' => 130, 'currency' => 'BDT'],
                        'shippingDestination' => ['@type' => 'DefinedRegion', 'addressCountry' => 'BD'],
                        'deliveryTime' => [
                            '@type' => 'ShippingDeliveryTime',
                            'handlingTime' => ['@type' => 'QuantitativeValue', 'minValue' => 0, 'maxValue' => 1, 'unitCode' => 'DAY'],
                            'transitTime' => ['@type' => 'QuantitativeValue', 'minValue' => 2, 'maxValue' => 5, 'unitCode' => 'DAY'],
                        ],
                    ],
                    'hasMerchantReturnPolicy' => [
                        '@type' => 'MerchantReturnPolicy',
                        'applicableCountry' => 'BD',
                        'returnPolicyCategory' => 'https://schema.org/MerchantReturnFiniteReturnWindow',
                        'merchantReturnDays' => 7,
                        'returnMethod' => 'https://schema.org/ReturnByMail',
                        'returnFees' => 'https://schema.org/ReturnFeesCustomerResponsibility',
                    ],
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
} elseif (isset(PAGE_HEAD[$page])) {
    [$meta['title'], $meta['description']] = PAGE_HEAD[$page];
    $meta['url'] = $siteUrl . $page;
    try {
        $cat = $page === '/shop' && is_string($_GET['cat'] ?? null) ? categoryPageHead($pdo, $_GET['cat']) : null;
        if ($cat) {
            $meta['title'] = $cat['title'];
            $meta['description'] = $cat['description'];
            // A shared category link must open that category, not the whole shop.
            $meta['url'] .= $cat['query'];
            if ($cat['image']) $meta['image'] = resolveUrl($cat['image'], $siteUrl);
        }
    } catch (Exception $e) {}
}

// ── Render minimal HTML shell ──
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300, stale-while-revalidate=60');
header('X-Prerender: bot');

$html = '<!DOCTYPE html>
<html lang="en" dir="ltr">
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
    <meta property="og:url" content="' . e($meta['url']) . '" />
    <meta property="og:type" content="' . e($meta['type']) . '" />
    <meta property="og:site_name" content="' . e($siteName) . '" />
    <meta property="og:locale" content="en_US" />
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
function plain(string $s): string {
    // Admin save (sanitize()) stores text HTML-escaped, so a stored
    // description may already hold "kids&#39; toys". Decode first or the
    // escape below double-encodes it to "kids&amp;#39;" and Google prints
    // the entity literally in the snippet.
    // Repeat: re-saving an already-escaped value in admin compounds it
    // ("kids&amp;#39;"), so decode until stable (capped).
    for ($i = 0; $i < 3; $i++) {
        $decoded = html_entity_decode($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        if ($decoded === $s) break;
        $s = $decoded;
    }
    return $s;
}

function e(string $s): string {
    // ENT_COMPAT: attributes here are double-quoted, so ' stays plain text
    // (kids' toys) while & < > " are still escaped.
    return htmlspecialchars(plain($s), ENT_COMPAT | ENT_HTML5, 'UTF-8');
}

function mtag(string $property, $content): string {
    return '    <meta property="' . e($property) . '" content="' . e((string)$content) . '" />' . "\n";
}

function resolveUrl(string $url, string $base): string {
    if (str_starts_with($url, 'http')) return $url;
    return rtrim($base, '/') . '/' . ltrim($url, '/');
}
