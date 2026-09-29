<?php
/**
 * Convert the store's existing raster images to lossless WebP (plus useful
 * responsive derivatives) — resumable, idempotent and reversible.
 *
 *   php bin/convert_images.php [--root=DIR] [--dirs=images,uploads/products]
 *                              [--backup=DIR --apply] [--update-db] [--report=FILE]
 *
 * Without --apply it only lists what it would do (dry run). With --apply:
 *   1. copies every original it will touch into --backup (REQUIRED, and it must
 *      be outside the web root) — the originals also stay where they are;
 *   2. writes NAME.ll.webp (full size, lossless, pixel-verified) and
 *      NAME.w480.webp / NAME.w960.webp where they are smaller than what is served;
 *   3. records everything in BACKUP/image-manifest.json; a source whose sha1 is
 *      unchanged and whose outputs exist is skipped next time (resumable).
 * With --update-db (after --apply, files already published) stored references
 * are switched to the self-describing delivery URL (see utils/image_variants.php)
 * in products.images, categories.image_url, and the hero_slides / site_branding
 * settings. Only exact path matches are replaced; every change is written to the
 * report so it can be reversed. Favicon/logo files used by browsers and social
 * previews are left alone (their formats are required by those platforms).
 *
 * Needs PHP GD with WebP (on the command line: php -d extension=gd ... if GD is
 * not loaded). Never runs during a page request.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$opts = getopt('', ['root::', 'dirs::', 'backup::', 'apply', 'update-db', 'report::', 'help']);
if (isset($opts['help'])) {
    fwrite(STDOUT, "usage: php bin/convert_images.php [--root=DIR] [--dirs=a,b] [--backup=DIR --apply] [--update-db] [--report=FILE]\n");
    exit(0);
}

$here = dirname(__DIR__);
$root = rtrim((string) ($opts['root'] ?? (is_dir("$here/public_html") ? "$here/public_html" : "$here/public")), '/\\');
$apiDir = is_dir("$root/api") ? "$root/api" : "$here/public/api";
require_once "$apiDir/utils/image_variants.php";

$dirs = array_filter(array_map('trim', explode(',', (string) ($opts['dirs'] ?? 'images,uploads/products'))));
$apply = isset($opts['apply']);
$updateDb = isset($opts['update-db']);
$reportFile = (string) ($opts['report'] ?? '');
$backup = rtrim((string) ($opts['backup'] ?? ''), '/\\');
/** Browser/social formats that must stay as they are (favicons, share images). */
$platformFiles = ['favicon.png', 'favicon.ico', 'logo.png', 'apple-touch-icon.png'];

if (!is_dir($root)) {
    fwrite(STDERR, "root not found: $root\n");
    exit(2);
}
if (!imgLosslessSupported()) {
    fwrite(STDERR, "GD with WebP (IMG_WEBP_LOSSLESS) is not available to this PHP. Try: php -d extension=gd " . implode(' ', array_slice($argv, 0)) . "\nNothing was changed.\n");
    exit(3);
}
if ($apply) {
    if ($backup === '') {
        fwrite(STDERR, "--apply needs --backup=DIR (outside the web root) for the originals and the manifest.\n");
        exit(2);
    }
    $realRoot = realpath($root) ?: $root;
    if (!is_dir($backup) && !@mkdir($backup, 0700, true)) {
        fwrite(STDERR, "cannot create backup dir: $backup\n");
        exit(2);
    }
    $realBackup = realpath($backup) ?: $backup;
    if (strpos(str_replace('\\', '/', $realBackup) . '/', str_replace('\\', '/', $realRoot) . '/') === 0) {
        fwrite(STDERR, "the backup dir must be outside the web root ($realRoot).\n");
        exit(2);
    }
}

$manifestFile = $backup !== '' ? "$backup/image-manifest.json" : '';
$manifest = ($manifestFile !== '' && is_file($manifestFile)) ? (json_decode((string) file_get_contents($manifestFile), true) ?: []) : [];
$report = ['root' => $root, 'apply' => $apply, 'items' => [], 'totals' => [
    'sources' => 0, 'converted' => 0, 'unchanged' => 0, 'skipped' => 0, 'failed' => 0,
    'bytesOriginal' => 0, 'bytesLossless' => 0, 'bytesDerivatives' => 0, 'bytesDeliveredFull' => 0,
], 'exceptions' => [], 'dbChanges' => []];

$sources = [];
foreach ($dirs as $d) {
    $abs = "$root/" . trim($d, '/');
    if (!is_dir($abs)) {
        continue;
    }
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($abs, FilesystemIterator::SKIP_DOTS)) as $f) {
        if ($f->isFile() && preg_match('/\.(jpe?g|png|gif|webp)$/i', $f->getFilename()) && !imgIsGenerated($f->getFilename())) {
            $sources[] = $f->getPathname();
        }
    }
}
sort($sources);

foreach ($sources as $path) {
    $rel = ltrim(str_replace('\\', '/', substr($path, strlen($root))), '/');
    $report['totals']['sources']++;
    $sha1 = sha1_file($path);
    $item = ['path' => $rel, 'bytes' => filesize($path)];
    if (in_array(basename($path), $platformFiles, true)) {
        $item += ['status' => 'skipped', 'reason' => 'platform_format'];
    } elseif (isset($manifest[$rel]) && $manifest[$rel]['sha1'] === $sha1 && ($manifest[$rel]['status'] ?? '') === 'converted'
        && is_file(dirname($path) . '/' . $manifest[$rel]['full']['file'])) {
        $item += ['status' => 'unchanged', 'deliveryUrl' => $manifest[$rel]['deliveryUrl']];
        $report['totals']['unchanged']++;
        $report['items'][] = $item;
        continue;
    } elseif (!$apply) {
        $inspect = imgInspect($path);
        $item += $inspect['ok'] ? ['status' => 'would_convert'] : ['status' => 'skipped', 'reason' => $inspect['reason']];
    } else {
        $backupPath = "$backup/originals/$rel";
        if (!is_file($backupPath)) {
            @mkdir(dirname($backupPath), 0700, true);
            if (!copy($path, $backupPath)) {
                fwrite(STDERR, "backup failed for $rel — stopping before touching it.\n");
                exit(4);
            }
        }
        $r = imgBuildVariants($path);
        $item += ['status' => $r['status'], 'reason' => $r['reason']];
        if ($r['status'] === 'converted') {
            $dirUrl = '/' . trim(dirname($rel) === '.' ? '' : dirname($rel), '/');
            $url = imgDeliveryUrl($dirUrl, $r);
            $item += ['source' => $r['source'], 'full' => $r['full'], 'derivatives' => $r['derivatives'],
                'delivery' => $r['delivery'], 'deliveryUrl' => $url, 'exceptions' => $r['exceptions']];
            $manifest[$rel] = ['sha1' => $sha1, 'status' => 'converted', 'full' => $r['full'], 'deliveryUrl' => $url, 'at' => date('c')];
            $report['totals']['bytesLossless'] += $r['full']['bytes'];
            $report['totals']['bytesDeliveredFull'] += $r['delivery']['bytes'];
            foreach ($r['derivatives'] as $dv) {
                $report['totals']['bytesDerivatives'] += $dv['bytes'];
            }
            foreach ($r['exceptions'] as $e) {
                $report['exceptions'][] = "$rel: $e";
            }
        }
    }
    $report['totals']['bytesOriginal'] += $item['bytes'];
    $key = $item['status'] === 'converted' ? 'converted' : ($item['status'] === 'failed' ? 'failed' : 'skipped');
    if ($item['status'] !== 'would_convert') {
        $report['totals'][$key]++;
    }
    if (($item['reason'] ?? '') !== '' && $item['status'] !== 'converted') {
        $report['exceptions'][] = "$rel: " . $item['reason'];
    }
    $report['items'][] = $item;
    if ($apply && $manifestFile !== '') {
        file_put_contents($manifestFile, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)); // resumable
    }
}

if ($updateDb) {
    if (!$apply) {
        fwrite(STDERR, "--update-db needs --apply (files must be published before references switch).\n");
        exit(2);
    }
    require_once "$apiDir/utils/db_config.php";
    if (!dbConfigured()) {
        fwrite(STDERR, "database not configured (private .env); files were converted, references unchanged.\n");
        exit(5);
    }
    $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $map = [];
    foreach ($report['items'] as $item) {
        $url = $item['deliveryUrl'] ?? '';
        if ($url !== '' && in_array($item['status'], ['converted', 'unchanged'], true)) {
            $map['/' . $item['path']] = $url;
        }
    }
    $swap = static function (string $text) use ($map): string {
        foreach ($map as $old => $new) {
            foreach ([[$old, $new], [str_replace('/', '\\/', $old), str_replace('/', '\\/', $new)]] as [$o, $n]) {
                // exact JSON string values only: "…/a.jpg" (not a.jpg?x or a.jpg2)
                $text = str_replace('"' . $o . '"', '"' . $n . '"', $text);
            }
        }
        return $text;
    };
    $targets = [
        ['SELECT id, images AS v FROM products', 'UPDATE products SET images = ? WHERE id = ?', 'products.images'],
        ["SELECT setting_key AS id, setting_value AS v FROM site_settings WHERE setting_key IN ('hero_slides', 'site_branding')", 'UPDATE site_settings SET setting_value = ? WHERE setting_key = ?', 'site_settings'],
    ];
    foreach ($targets as [$select, $update, $label]) {
        foreach ($pdo->query($select)->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $new = $swap((string) $row['v']);
            if ($new !== (string) $row['v']) {
                $pdo->prepare($update)->execute([$new, $row['id']]);
                $report['dbChanges'][] = ['where' => "$label#" . $row['id'], 'before' => $row['v'], 'after' => $new];
            }
        }
    }
    foreach ($pdo->query('SELECT id, image_url FROM categories WHERE image_url IS NOT NULL')->fetchAll(PDO::FETCH_ASSOC) as $row) {
        if (isset($map[$row['image_url']])) {
            $pdo->prepare('UPDATE categories SET image_url = ? WHERE id = ?')->execute([$map[$row['image_url']], $row['id']]);
            $report['dbChanges'][] = ['where' => 'categories.image_url#' . $row['id'], 'before' => $row['image_url'], 'after' => $map[$row['image_url']]];
        }
    }
    // Cached API responses must not keep serving the old URLs.
    require_once "$apiDir/middleware/cache.php";
    cacheInvalidate('');
}

$t = $report['totals'];
printf("%d sources: %d converted, %d unchanged, %d skipped, %d failed%s\n", $t['sources'], $t['converted'], $t['unchanged'], $t['skipped'], $t['failed'], $apply ? '' : ' (dry run: nothing written)');
printf("bytes: originals %d, lossless full-size %d, derivatives kept %d, full-size delivered %d\n", $t['bytesOriginal'], $t['bytesLossless'], $t['bytesDerivatives'], $t['bytesDeliveredFull']);
if ($report['dbChanges']) {
    printf("database references switched: %d\n", count($report['dbChanges']));
}
if ($reportFile !== '') {
    file_put_contents($reportFile, json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    echo "report: $reportFile\n";
}
exit($t['failed'] > 0 ? 1 : 0);
