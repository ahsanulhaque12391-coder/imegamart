<?php
/**
 * One-time backfill: create the derivative widths that are missing next to each
 * uploaded image (product photos, banner, categories — today the new
 * .w240/.w320.webp at quality 72) with the current
 * IMG_DERIVATIVE_WIDTHS / IMG_LOSSY_QUALITY from utils/image_variants.php.
 *
 *   php bin/add_image_sizes.php [--root=DIR] [--dirs=uploads] [--backup=DIR --apply]
 *
 * Without --apply it is a dry run (lists the missing widths). With --apply every
 * original is first copied to --backup (REQUIRED, outside the web root). Existing
 * .wNNN.webp files are never rewritten — their names are cached as immutable —
 * and originals are never modified, so a second run creates nothing (idempotent).
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$opts = getopt('', ['root::', 'dirs::', 'backup::', 'apply', 'help']);
if (isset($opts['help'])) {
    fwrite(STDOUT, "usage: php bin/add_image_sizes.php [--root=DIR] [--dirs=a,b] [--backup=DIR --apply]\n");
    exit(0);
}

$here = dirname(__DIR__);
$root = rtrim((string) ($opts['root'] ?? (is_dir("$here/public_html") ? "$here/public_html" : "$here/public")), '/\\');
$apiDir = is_dir("$root/api") ? "$root/api" : "$here/public/api";
require_once "$apiDir/utils/image_variants.php";

$dirs = array_filter(array_map('trim', explode(',', (string) ($opts['dirs'] ?? 'uploads'))));
$apply = isset($opts['apply']);
$backup = rtrim((string) ($opts['backup'] ?? ''), '/\\');

if (!is_dir($root)) {
    fwrite(STDERR, "root not found: $root\n");
    exit(2);
}
if (!imgLosslessSupported()) {
    fwrite(STDERR, "GD with WebP is not available to this PHP (try: php -d extension=gd ...). Nothing was changed.\n");
    exit(3);
}
if ($apply) {
    if ($backup === '') {
        fwrite(STDERR, "--apply needs --backup=DIR (outside the web root) for the originals.\n");
        exit(2);
    }
    if (!is_dir($backup) && !@mkdir($backup, 0700, true)) {
        fwrite(STDERR, "cannot create backup dir: $backup\n");
        exit(2);
    }
    $realRoot = str_replace('\\', '/', realpath($root) ?: $root);
    $realBackup = str_replace('\\', '/', realpath($backup) ?: $backup);
    if (strpos($realBackup . '/', $realRoot . '/') === 0) {
        fwrite(STDERR, "the backup dir must be outside the web root ($realRoot).\n");
        exit(2);
    }
}

$totals = ['sources' => 0, 'created' => 0, 'createdBytes' => 0, 'skipped' => 0];
foreach ($dirs as $d) {
    $abs = "$root/" . trim($d, '/');
    if (!is_dir($abs)) {
        continue;
    }
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($abs, FilesystemIterator::SKIP_DOTS)) as $f) {
        if (!$f->isFile() || !preg_match('/\.(jpe?g|png|gif|webp)$/i', $f->getFilename()) || imgIsGenerated($f->getFilename())) {
            continue;
        }
        $path = $f->getPathname();
        $rel = ltrim(str_replace('\\', '/', substr($path, strlen($root))), '/');
        $totals['sources']++;

        if (!$apply) {
            $stem = imgStem(basename($path));
            $missing = [];
            foreach (IMG_DERIVATIVE_WIDTHS as $w) {
                if (!is_file(dirname($path) . "/$stem.w$w.webp")) {
                    $missing[] = "w$w";
                }
            }
            echo "$rel: missing " . ($missing ? implode(', ', $missing) : 'nothing') . "\n";
            continue;
        }

        $backupPath = "$backup/originals/$rel";
        if (!is_file($backupPath)) {
            @mkdir(dirname($backupPath), 0700, true);
            if (!copy($path, $backupPath)) {
                fwrite(STDERR, "backup failed for $rel — stopping before touching it.\n");
                exit(4);
            }
        }
        $r = imgAddMissingDerivatives($path);
        $created = [];
        foreach ($r['created'] as $w => $bytes) {
            $created[] = "w$w ({$bytes} B)";
            $totals['created']++;
            $totals['createdBytes'] += $bytes;
        }
        $totals['skipped'] += count($r['skipped']);
        echo "$rel: " . ($created ? 'created ' . implode(', ', $created) : 'nothing created')
            . ($r['skipped'] ? ' | skipped ' . implode(', ', $r['skipped']) : '') . "\n";
    }
}
echo json_encode($totals) . "\n";
