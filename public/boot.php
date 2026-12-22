<?php
/**
 * Home page entry. Serves index.html with the active hero banner's <link rel=preload>
 * and slide data inlined, so a phone starts downloading the Largest Contentful
 * Paint image while it is still parsing the HTML — not after the settings
 * request has come back (~1 s on 4G). .htaccess routes every SPA path here.
 *
 * The shell is one file for every route, so this also tells crawlers what the
 * file cannot: a real 404 status for a path the app will show "not found" for,
 * and a canonical that points at the page itself rather than the home page.
 *
 * Fails safe: any error serves the plain index.html, and a product page whose
 * slug could not be checked is served as a page, never as a 404.
 */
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
// getDB() ends the request itself with a JSON 503 when the database is down, which no
// catch can stop. A visitor still gets the page: those lookups are only made for "/" and
// for a product, so the plain shell with a 200 is the answer in both cases.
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
    if (!$known && preg_match('#^/product/([^/]+)$#', $route, $m)) {
        // The lookup is case-insensitive; the canonical is the lower-case form.
        $stmt = getDB()->prepare('SELECT * FROM products WHERE slug = ? LIMIT 1');
        $stmt->execute([rawurldecode($m[1])]);
        $product = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($product) {
            $known = true;
            $route = '/product/' . rawurlencode(strtolower((string) $product['slug']));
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
        // Same srcset/sizes the boot script and the React <img> build, so the
        // browser reuses this one download for all three.
        $q = strpos($img, '?');
        $path = $q !== false ? substr($img, 0, $q) : $img;
        parse_str($q !== false ? substr($img, $q + 1) : '', $p);
        $iw = (int) ($p['iw'] ?? 0);
        $widths = array_values(array_filter(array_map('intval', explode(',', (string) ($p['v'] ?? ''))), fn ($w) => $w > 0 && $w < $iw));
        sort($widths);
        $sizes = '(min-width: 1024px) 1248px, 60vw';
        if ($iw > 0 && $widths && preg_match('#^(/(?:[^/?\#]+/)*)([^/?\#]+?)(?:\.ll)?\.(?:jpe?g|png|gif|webp)$#i', $path, $m)) {
            $set = [];
            foreach ($widths as $w) {
                $set[] = $m[1] . $m[2] . '.w' . $w . '.webp ' . $w . 'w';
            }
            $set[] = $path . ' ' . $iw . 'w';
            $inject .= '<link rel="preload" as="image" fetchpriority="high" imagesrcset="' . htmlspecialchars(implode(', ', $set), ENT_QUOTES) . '" imagesizes="' . $sizes . '">';
        } elseif (preg_match('#^(/|https://)#', $img)) {
            $inject .= '<link rel="preload" as="image" fetchpriority="high" href="' . htmlspecialchars($img, ENT_QUOTES) . '">';
        }
        $inject .= '<script>window.__imBootHero=' . json_encode($first, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>';
        // The shell <img> itself, parsed with the HTML: a script-inserted image is
        // sometimes not registered as the LCP candidate by Chrome; a parser one is.
        $attrs = isset($set)
            ? 'src="' . htmlspecialchars($path, ENT_QUOTES) . '" srcset="' . htmlspecialchars(implode(', ', $set), ENT_QUOTES) . '" sizes="' . $sizes . '" width="' . $iw . '" height="' . (int) ($p['ih'] ?? 0) . '"'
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
    $canon = htmlspecialchars($siteUrl . $route, ENT_QUOTES);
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
        $tags = array_filter([
            'name="description"' => $desc, 'property="og:description"' => $desc, 'name="twitter:description"' => $desc,
            'property="og:title"' => $title, 'name="twitter:title"' => $title, 'property="og:image:alt"' => $title,
            'property="og:image"' => $img, 'name="twitter:image"' => $img, 'property="og:type"' => 'product',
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
        $html = preg_replace_callback('#<title>[^<]*</title>#', fn () => '<title>' . $esc($title . ' | I Mega Mart') . '</title>', $html, 1) ?? $html;
    }
}
if ($inject !== '') {
    $html = preg_replace('#<meta name="viewport"[^>]*>#', '$0' . $inject, $html, 1);
}
$served = true;
echo $html;
