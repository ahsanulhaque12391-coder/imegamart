<?php
/**
 * The entry of every shop page (.htaccess routes them here). Serves index.html with
 * the page's largest picture already in it — the active hero banner on the home page,
 * the photo on a product page — so a phone downloads and shows it while the app is
 * still loading, not after the app has asked the server for it (~1 s on 4G).
 *
 * The shell is one file for every route, so this also tells crawlers what the
 * file cannot: a real 404 status for a path the app will show "not found" for,
 * and the page's own title, description and canonical rather than the home page's.
 *
 * Fails safe: any error serves the plain index.html, and a product page whose
 * slug could not be checked is served as a page, never as a 404.
 */

/**
 * The srcset React builds for this picture (src/components/ui/optimized-image.tsx),
 * so the browser downloads one file for both.
 *
 * @return string '' for a picture without sized copies
 */
function bootSrcset(string $url, int $maxWidth): string
{
    $path = (string) strtok($url, '?');
    parse_str((string) parse_url($url, PHP_URL_QUERY), $about);
    $full = (int) ($about['iw'] ?? 0);
    $widths = array_filter(array_map('intval', explode(',', (string) ($about['v'] ?? ''))), fn ($w) => $w > 0 && $w < $full);
    if (!$widths || !preg_match('#^(/(?:[^/?\#]+/)*)([^/?\#]+?)(?:\.ll)?\.(?:jpe?g|png|gif|webp)$#i', $path, $m)) {
        return '';
    }
    sort($widths);
    $set = [];
    foreach ($widths as $w) {
        $set[$w] = "$m[1]$m[2].w$w.webp {$w}w";
    }
    $set[$full] = "$path {$full}w";
    return implode(', ', array_filter($set, fn ($w) => $w <= $maxWidth, ARRAY_FILTER_USE_KEY));
}

$html = @file_get_contents(__DIR__ . '/index.html');
if ($html === false) {
    http_response_code(500);
    exit;
}
// Lower case: the app's router matches paths case-insensitively.
$route = strtolower(rtrim((string) strtok($_SERVER['REQUEST_URI'] ?? '/', '?'), '/')) ?: '/';
$known = in_array($route, ['/', '/shop', '/cart', '/checkout', '/track-order', '/contact', '/faq', '/login', '/profile',
    '/order-confirmed', '/shipping-policy', '/return-policy', '/refund-policy', '/privacy-policy', '/terms', '/about', '/wishlist', '/compare', '/bkash/callback'], true);
$siteUrl = 'https://immbd.com';
$inject = '';
$head = [];        // title and description of a page that has its own
$query = '';       // the part of the query string that makes it another page
// getDB() ends the request itself with a JSON 503 when the database is down, which no
// catch can stop. A visitor still gets the page: lookups are only made for "/", a product
// and a category, so the plain shell with a 200 is the answer in all three cases.
$plain = $html;
$served = false;
ob_start();
register_shutdown_function(function () use (&$served, $plain) {
    if ($served) {
        return;
    }
    ob_end_clean();
    http_response_code(200);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-cache');
    echo $plain;
});
try {
    require_once __DIR__ . '/api/config.php';
    require_once __DIR__ . '/api/middleware/cache.php';
    if (defined('SITE_DOMAIN') && SITE_DOMAIN !== '*') {
        $siteUrl = rtrim(SITE_DOMAIN, '/');
    }
    require_once __DIR__ . '/api/utils/page_head.php';
    if (isset(PAGE_HEAD[$route])) {
        $head = array_combine(['title', 'description'], PAGE_HEAD[$route]);
    }
    if ($route === '/shop' && is_string($_GET['cat'] ?? null) && $_GET['cat'] !== '') {
        $category = categoryPageHead(getDB(), $_GET['cat']);
        if ($category) {
            $head = $category;
            $query = $category['query'];
        }
    }
    if (!$known && preg_match('#^/product/([^/]+)$#', $route, $m)) {
        // The lookup is case-insensitive; the canonical is the lower-case form.
        $stmt = getDB()->prepare('SELECT * FROM products WHERE slug = ? LIMIT 1');
        $stmt->execute([rawurldecode($m[1])]);
        $product = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($product) {
            $known = true;
            $route = '/product/' . rawurlencode(strtolower((string) $product['slug']));
            require_once __DIR__ . '/api/utils/image_variants.php';
            $photo = imgDescribeStoredUrl((json_decode((string) ($product['images'] ?? ''), true) ?: [])[0] ?? '');
            if (is_string($photo) && preg_match('#^(/|https://)#', $photo)) {
                // Largest width and sizes as in src/lib/productPhoto.ts.
                $set = bootSrcset($photo, 960);
                $sizes = '(min-width: 1280px) 640px, (min-width: 1024px) 400px, (min-width: 768px) 340px, (min-width: 640px) 592px, calc(100vw - 32px)';
                $page = '<div class="boot-photo"><div><img src="' . htmlspecialchars($photo, ENT_QUOTES) . '"'
                    . ($set !== '' ? ' srcset="' . htmlspecialchars($set, ENT_QUOTES) . '" sizes="' . $sizes . '"' : '')
                    . ' alt="" fetchpriority="high"></div><p><i></i><i></i><i></i></p></div>';
                $html = preg_replace_callback('#<div class="boot-wrap" id="boot-page">.*?<!--/boot-page-->#s', fn () => $page, $html, 1) ?? $html;
                // ProductSkeleton keeps showing it until the product has loaded.
                $inject .= '<script>window.__imBootPhoto=' . json_encode(['slug' => strtolower((string) $product['slug']), 'src' => $photo],
                    JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>';
            }
        }
    }
    $slides = $route === '/' ? cacheGet('boot:hero_slides') : [];
    if ($route === '/' && !is_array($slides)) {
        $stmt = getDB()->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'hero_slides'");
        $stmt->execute();
        $slides = json_decode((string) $stmt->fetchColumn(), true);
        if (!is_array($slides)) {
            $slides = [];
        }
        cacheSet('boot:hero_slides', $slides, 120);
    }
    $first = null;
    foreach ($slides as $s) {
        if (is_array($s) && !empty($s['isActive']) && !empty($s['image']) && is_string($s['image'])) {
            $first = $s;
            break;
        }
    }
    if ($first) {
        $img = $first['image'];
        $sizes = '(min-width: 1024px) 1248px, 60vw';
        $set = bootSrcset($img, 1920);
        $path = (string) strtok($img, '?');
        parse_str((string) parse_url($img, PHP_URL_QUERY), $about);
        if ($set !== '') {
            $inject .= '<link rel="preload" as="image" fetchpriority="high" imagesrcset="' . htmlspecialchars($set, ENT_QUOTES) . '" imagesizes="' . $sizes . '">';
        } elseif (preg_match('#^(/|https://)#', $img)) {
            $inject .= '<link rel="preload" as="image" fetchpriority="high" href="' . htmlspecialchars($img, ENT_QUOTES) . '">';
        }
        $inject .= '<script>window.__imBootHero=' . json_encode($first, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>';
        // The shell <img> itself, parsed with the HTML: a script-inserted image is
        // sometimes not registered as the LCP candidate by Chrome; a parser one is.
        $attrs = $set !== ''
            ? 'src="' . htmlspecialchars($path, ENT_QUOTES) . '" srcset="' . htmlspecialchars($set, ENT_QUOTES) . '" sizes="' . $sizes . '" width="' . (int) $about['iw'] . '" height="' . (int) ($about['ih'] ?? 0) . '"'
            : (preg_match('#^(/|https://)#', $img) ? 'src="' . htmlspecialchars($img, ENT_QUOTES) . '"' : '');
        if ($attrs !== '') {
            $shellImg = '<img ' . $attrs . ' alt="" fetchpriority="high" decoding="async" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain">';
            // Matched by id: an exact copy of the box's style stopped matching when the shell was restyled.
            $html = preg_replace_callback('#(<div id="boot-hero" style="[^"]*)"></div>#',
                fn ($m) => $m[1] . ';position:relative">' . $shellImg . '</div>', $html, 1) ?? $html;
        }
    }
} catch (Throwable $e) {
    $inject = '';
    // Database down: a product slug that could not be checked is a page, not a 404.
    $known = $known || preg_match('#^/product/[^/]+$#', $route) === 1;
}

// After config.php, which sets JSON/API headers on include.
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
if (!$known) {
    http_response_code(404); // the app renders its own "not found" page; crawlers now get the status too
} elseif ($route !== '/') {
    $canon = htmlspecialchars($siteUrl . $route . $query, ENT_QUOTES);
    $html = preg_replace_callback('#(<link rel="canonical" data-rh="true" href="|<meta property="og:url" data-rh="true" content=")[^"]*#',
        fn ($m) => $m[1] . $canon, $html, 2) ?? $html;
    if (!empty($product)) {
        // Link previews (Facebook, WhatsApp) do not run the app: they read these tags as served.
        $title = trim((string) ($product['seo_title'] ?? '')) ?: (string) $product['name'];
        $desc = trim((string) ($product['seo_description'] ?? '')) ?: trim((string) ($product['short_description'] ?? ''));
        if ($desc === '') {
            $desc = mb_substr(trim(preg_replace('/\s+/u', ' ', strip_tags((string) ($product['description'] ?? '')))), 0, 155);
        }
        $imgs = json_decode((string) ($product['images'] ?? ''), true);
        $img = is_array($imgs) && is_string($imgs[0] ?? null) ? (string) strtok($imgs[0], '?') : '';
        $img = str_starts_with($img, '/') ? $siteUrl . $img : (str_starts_with($img, 'https://') ? $img : '');
        $head = ['title' => $title . ' | I Mega Mart', 'description' => $desc, 'tags' => [
            'property="og:title"' => $title, 'name="twitter:title"' => $title, 'property="og:image:alt"' => $title,
            'property="og:image"' => $img, 'name="twitter:image"' => $img, 'property="og:type"' => 'product',
        ]];
    }
    if ($head) {
        $desc = $head['description'];
        $tags = array_filter(($head['tags'] ?? []) + [
            'name="description"' => $desc, 'property="og:description"' => $desc, 'name="twitter:description"' => $desc,
            'property="og:title"' => $head['title'], 'name="twitter:title"' => $head['title'],
        ], fn ($v) => $v !== '');
        // Names/descriptions are stored HTML-escaped by the admin save
        // ("kids&#39; toys"): decode first, then escape once with ENT_COMPAT
        // so ' stays plain in the double-quoted attribute and no entity is
        // double-encoded for Google to print literally.
        $esc = function ($v) {
            // Decode until stable: re-saving in admin compounds escaping.
            for ($i = 0; $i < 3; $i++) {
                $decoded = html_entity_decode($v, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                if ($decoded === $v) break;
                $v = $decoded;
            }
            return htmlspecialchars($v, ENT_COMPAT | ENT_HTML5, 'UTF-8');
        };
        $html = preg_replace_callback('#(<meta ((?:name|property)="[^"]+") data-rh="true" content=")[^"]*#',
            fn ($m) => isset($tags[$m[2]]) ? $m[1] . $esc($tags[$m[2]]) : $m[0], $html) ?? $html;
        $html = preg_replace_callback('#<title>[^<]*</title>#', fn () => '<title>' . $esc($head['title']) . '</title>', $html, 1) ?? $html;
    }
}
if ($inject !== '') {
    $html = preg_replace('#<meta name="viewport"[^>]*>#', '$0' . $inject, $html, 1);
}
$served = true;
echo $html;
