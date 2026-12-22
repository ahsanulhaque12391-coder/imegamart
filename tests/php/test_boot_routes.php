<?php
/**
 * boot.php answers every page URL of the shop: a 404 status for a path the app
 * has no page for, a canonical of its own for each page it has, and the hero
 * banner inlined on "/". This runs the real file on the real index.html — one
 * PHP process per request, config.php and the cache stubbed, no database.
 */

T::group('boot.php: status, canonical and hero per route');

$brDir = sys_get_temp_dir() . '/boot_routes_' . getmypid();
@mkdir($brDir . '/api/middleware', 0700, true);
@mkdir($brDir . '/api/utils', 0700, true);
copy(__DIR__ . '/../../public/api/utils/image_variants.php', $brDir . '/api/utils/image_variants.php');
copy(__DIR__ . '/../../public/boot.php', $brDir . '/boot.php');
copy(__DIR__ . '/../../index.html', $brDir . '/index.html');
file_put_contents($brDir . '/api/middleware/cache.php', '<?php function cacheGet($k) { return null; } function cacheSet($k, $v, $t = 300) {}');
file_put_contents($brDir . '/api/config.php', <<<'PHP'
<?php
define('SITE_DOMAIN', 'https://shop.test/');
header('Content-Type: application/json'); // the real one does; boot.php must override it
function getDB()
{
    if (BOOT_DB_DOWN) {
        if (BOOT_DB_DOWN === 'exit') { // what the real getDB() does when it cannot connect
            http_response_code(503);
            echo '{"success":false}';
            exit;
        }
        throw new RuntimeException('database is down');
    }
    return new class {
        public function prepare($sql)
        {
            return new class($sql) {
                private $sql;
                private $arg;
                public function __construct($sql) { $this->sql = $sql; }
                public function execute($args = []) { $this->arg = $args[0] ?? null; return true; }
                public function fetchColumn()
                {
                    return json_encode([['isActive' => true, 'image' => '/uploads/hero/a.webp?iw=1600&ih=640&v=640,960']]);
                }
                public function fetch($mode = null)
                {
                    // Case-insensitive, like the live table's collation.
                    return strcasecmp((string) $this->arg, 'Music-Bouncer') === 0
                        ? ['slug' => 'Music-Bouncer', 'name' => 'Kids&#39; Bouncer', 'images' => '["/uploads/p/b.webp?iw=1200&ih=1200&v=480,960"]']
                        : false;
                }
            };
        }
    };
}
PHP);
file_put_contents($brDir . '/run.php', <<<'PHP'
<?php
define('BOOT_DB_DOWN', $argv[2] ?? '');
$_SERVER['REQUEST_URI'] = $argv[1];
ob_start();
// Registered from inside a shutdown function so it runs after boot.php's own.
register_shutdown_function(fn () => register_shutdown_function(function () {
    $html = ob_get_clean();
    echo json_encode(['code' => http_response_code() ?: 200, 'html' => $html]);
}));
require __DIR__ . '/boot.php';
PHP);

// [status, canonical, og:url, html]
$brGet = function (string $uri, string $dbDown = '') use ($brDir): array {
    $out = shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($brDir . '/run.php') . ' ' . escapeshellarg($uri) . ($dbDown !== '' ? ' ' . $dbDown : ''));
    $r = json_decode((string) $out, true) ?: ['code' => 0, 'html' => ''];
    preg_match('#<link rel="canonical" data-rh="true" href="([^"]*)#', $r['html'], $c);
    preg_match('#<meta property="og:url" data-rh="true" content="([^"]*)#', $r['html'], $o);
    return [$r['code'], $c[1] ?? null, $o[1] ?? null, $r['html']];
};

// The template's own canonical: the build replaces this placeholder with the site origin.
$brHome = '__SITE_ORIGIN__';

[$code, $canon, $ogUrl, $html] = $brGet('/');
T::same(200, $code, 'home is a page');
T::same([$brHome, $brHome], [$canon, $ogUrl], 'home keeps the template canonical, even with a hero slide (its image path must not leak into it)');
T::ok(strpos($html, 'imagesrcset="/uploads/hero/a.w640.webp 640w, /uploads/hero/a.w960.webp 960w, /uploads/hero/a.webp 1600w"') !== false, 'home preloads the hero banner');
T::ok((bool) preg_match('#<div id="boot-hero" style="[^"]*;position:relative"><img src="/uploads/hero/a\.webp" srcset="[^"]+" sizes="[^"]+" width="1600" height="640"#', $html), 'home has the hero <img> in the shell box, whatever the box is styled like');
T::ok(strpos($html, 'window.__imBootHero={') !== false, 'home inlines the slide for the boot script');

[$code, $canon, $ogUrl] = $brGet('/shop');
T::same([200, 'https://shop.test/shop', 'https://shop.test/shop'], [$code, $canon, $ogUrl], 'a known page gets its own canonical and og:url');
[$code, $canon, , $html] = $brGet('/Shop/?utm_source=x');
T::same([200, 'https://shop.test/shop'], [$code, $canon], 'case, trailing slash and query string do not change the page');
T::ok(strpos($html, 'window.__imBootHero=') === false, 'only home carries the hero');

[$code, $canon, , $html] = $brGet('/product/MUSIC-bouncer');
T::same([200, 'https://shop.test/product/music-bouncer'], [$code, $canon], 'a product is found in any case and canonicalised to lower case');
T::ok(strpos($html, "<title>Kids' Bouncer | I Mega Mart</title>") !== false, 'a product page has its own title before the app runs');
T::ok(strpos($html, '<div class="boot-photo"><div><img src="/uploads/p/b.webp?iw=1200&amp;ih=1200&amp;v=480,960" srcset="/uploads/p/b.w480.webp 480w, /uploads/p/b.w960.webp 960w" sizes="') !== false
    && strpos($html, 'id="boot-hero"') === false && strpos($html, '</div></div>', strpos($html, 'boot-photo')) !== false, 'and its photo, in place of the home page banner, no larger than the gallery asks for');
T::ok(strpos($html, 'window.__imBootPhoto={"slug":"music-bouncer"') !== false, 'whose address is left for the app');
[$code, $canon] = $brGet('/product/no-such-product');
T::same([404, $brHome], [$code, $canon], 'an unknown product is a 404');
foreach (['/terms', '/about', '/wishlist', '/compare'] as $brPage) {
    [$code, $canon] = $brGet($brPage);
    T::same([200, 'https://shop.test' . $brPage], [$code, $canon], $brPage . ' is a page');
}
[$code] = $brGet('/no/such/page');
T::same(404, $code, 'an unknown path is a 404');

[$code, , , $html] = $brGet('/', 'down');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '__imBootHero=') === false, 'database down: home is still served, without the hero');
[$code] = $brGet('/product/anything', 'down');
T::same(200, $code, 'database down: a product page is not turned into a 404');
[$code] = $brGet('/no-such-page', 'down');
T::same(404, $code, 'database down: an unknown path is still a 404');

// The real getDB() does not throw when it cannot connect: it prints a JSON 503 and exits.
[$code, , , $html] = $brGet('/', 'exit');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '"success"') === false, 'database unreachable: home is the shell, not the JSON error');
[$code, , , $html] = $brGet('/product/anything', 'exit');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '"success"') === false, 'database unreachable: a product page is the shell, not the JSON error');
[$code] = $brGet('/no-such-page', 'exit');
T::same(404, $code, 'database unreachable: an unknown path is still a 404');

foreach (['/api/middleware/cache.php', '/api/utils/image_variants.php', '/api/config.php', '/run.php', '/boot.php', '/index.html'] as $brFile) {
    @unlink($brDir . $brFile);
}
@rmdir($brDir . '/api/middleware');
@rmdir($brDir . '/api/utils');
@rmdir($brDir . '/api');
@rmdir($brDir);
