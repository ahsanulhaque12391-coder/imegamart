<?php
/**
 * Verify a release archive before it goes anywhere near a server.
 *
 *   php deploy/release/verify_release.php --extract=<empty dir>
 *        [--secrets-from=<file>,<file>...] [--filled-env=<file>] <zip>
 *
 * Checks: layout and path safety, required files, forbidden files, .env files
 * whose keys are exactly the ones the packaged code reads, no known secret value
 * anywhere (reported as counts, never printed), every /assets/ reference
 * resolvable, PHP syntax of every packaged .php file, and a clean extraction
 * that matches RELEASE_MANIFEST.txt byte for byte.
 *
 * Without --filled-env both .env files must be blank. With it (a release built
 * with build_release.php --env-file), private/.env must hold exactly that file's
 * values, .env.example stays blank, the frontend and robots.txt must name the
 * same APP_URL, and no value from it may appear in any file but private/.env.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

// getopt() stops at the first bare argument, so options come first.
$opts = getopt('', ['extract:', 'secrets-from::', 'filled-env::'], $firstArg);
$zipPath = $argv[$firstArg] ?? '';
$extractTo = $opts['extract'] ?? '';
if ($zipPath === '' || !is_file($zipPath) || $extractTo === '') {
    fwrite(STDERR, "usage: php verify_release.php --extract=<empty dir> [--secrets-from=a,b] [--filled-env=file] <zip>\n");
    exit(2);
}
$repo = dirname(__DIR__, 2);
$filledPath = (string) ($opts['filled-env'] ?? '');
if ($filledPath !== '' && !is_file($filledPath)) {
    fwrite(STDERR, "--filled-env not found: $filledPath\n");
    exit(2);
}

$results = [];
$check = static function (string $label, bool $ok, string $detail = '') use (&$results): void {
    $results[] = [$ok, $label, $detail];
};

$zip = new ZipArchive();
if ($zip->open($zipPath, ZipArchive::RDONLY) !== true) {
    fwrite(STDERR, "cannot open $zipPath\n");
    exit(2);
}
$entries = [];
for ($i = 0; $i < $zip->numFiles; $i++) {
    $entries[] = $zip->getNameIndex($i);
}
$top = explode('/', $entries[0])[0];
$files = array_values(array_filter($entries, static fn ($e) => substr($e, -1) !== '/'));
$rel = array_map(static fn ($e) => substr($e, strlen($top) + 1), $files);
$has = static fn (string $path) => in_array($path, $rel, true);
$content = static fn (string $path) => (string) $zip->getFromName("$top/$path");

// ── Layout and path safety ───────────────────────────────────────────────────
$badPaths = array_filter($entries, static fn ($e) => strpos($e, '\\') !== false || strpos($e, '..') !== false || $e[0] === '/' || strpos($e, "$top/") !== 0);
$check('single top folder, forward slashes, no absolute or ../ paths', $badPaths === [], $badPaths ? implode(', ', array_slice($badPaths, 0, 5)) : "top folder: $top/");

// ── Required files ───────────────────────────────────────────────────────────
$required = [
    'public_html/index.html', 'public_html/.htaccess', 'public_html/robots.txt',
    'public_html/api/config.php', 'public_html/api/utils/db_config.php', 'public_html/api/utils/env.php',
    'public_html/api/setup.php', 'public_html/api/products.php', 'public_html/api/orders.php',
    'public_html/api/admin-entry.php', 'public_html/api/admin/orders-manage.php',
    'public_html/api/bkash/create.php', 'public_html/api/utils/order_lines.php', 'public_html/api/utils/bkash_binding.php',
    'public_html/api/utils/product_media.php', 'public_html/api/sms/SmsDispatcher.php',
    'public_html/uploads/.htaccess', 'public_html/uploads/products/.htaccess',
    'public_html/storage/backups/.htaccess', 'public_html/logs/.htaccess',
    'private/backups/.htaccess', 'private/logs/.htaccess',
    'private/.env', 'private/.env.example', 'private/.htaccess',
    'bin/sms_worker.php', 'bin/generate_admin_path.php', 'database/migrate.php',
    'bin/telegram_worker.php', 'bin/telegram_setup.php', 'bin/backup_worker.php', 'database/rollback_telegram_leads.sql',
    'public_html/api/checkout-draft.php', 'public_html/api/utils/telegram_dispatch.php', 'public_html/api/admin/leads.php',
    'DEPLOYMENT_BN.md', 'docs/TELEGRAM_LEADS_BN.md', 'RELEASE_MANIFEST.txt',
    'bin/convert_images.php', 'public_html/api/utils/image_variants.php', 'public_html/api/upload.php',
    'docs/IMAGES_AND_SPEED_BN.md', 'docs/REQUIREMENTS_MATRIX.md', 'public_html/favicon.png',
    'public_html/api/admin/database.php', 'public_html/api/utils/schema_health.php',
    'public_html/api/utils/install_schema.php', 'public_html/api/utils/schema_manifest.php',
];
if ($filledPath !== '') {
    $required[] = 'START_HERE_BN.md';
}
$missing = array_values(array_filter($required, static fn ($r) => !$has($r)));
$check('required files present (' . count($required) . ')', $missing === [], implode(', ', $missing));

$assetJs = preg_grep('#^public_html/assets/[^/]+\.js$#', $rel);
$assetCss = preg_grep('#^public_html/assets/[^/]+\.css$#', $rel);
// A logo is either emitted as its own file or, below Vite's 4 KB inline
// limit, embedded in a JS chunk; the embedded copy keeps the source viewBox.
$bundleJs = '';
foreach ($assetJs as $path) {
    $bundleJs .= $content($path);
}
$logos = [];
foreach (['bkash-logo-white.svg', 'nagad-logo.png', 'rocket-logo.png', 'upay-logo.png'] as $logo) {
    $stem = pathinfo($logo, PATHINFO_FILENAME);
    $found = (bool) preg_grep('#^public_html/assets/' . preg_quote($stem, '#') . '-[^/]+\.(svg|png|webp)$#', $rel);
    $source = "$repo/src/assets/payment/$logo";
    // An inlined picture is the whole file as base64; Rocket and Nagad are served as smaller WebP copies.
    foreach ([$source, substr($source, 0, -4) . '.webp'] as $file) {
        $found = $found || (substr($logo, -4) === '.png' && is_file($file) && strpos($bundleJs, base64_encode((string) file_get_contents($file))) !== false);
    }
    if (!$found && substr($logo, -4) === '.svg' && is_file($source)
        && preg_match('/viewBox="([^"]+)"/', (string) file_get_contents($source), $vb)) {
        // Vite URL-encodes an inlined SVG data URI, so accept either spelling.
        foreach ([$vb[1], rawurlencode($vb[1])] as $needle) {
            $found = $found || strpos($bundleJs, $needle) !== false;
        }
    }
    $logos[$stem] = $found;
}
$check('built assets present (JS, CSS, payment logos)', count($assetJs) > 0 && count($assetCss) > 0 && !in_array(false, $logos, true),
    count($assetJs) . ' JS, ' . count($assetCss) . ' CSS, logos: ' . implode(', ', array_keys(array_filter($logos))));

// ── Forbidden files ──────────────────────────────────────────────────────────
$forbidden = [
    '#config\.local#i', '#(^|/)dev-login\.php$#i', '#^public_html/api/bkash/debug\.php$#', '#\.(log|map|sql|bak)$#i',
    '#(^|/)node_modules/#', '#(^|/)\.git(/|$)#', '#(^|/)(tests?|e2e|staging|deploy|\.staging-build|test-results|playwright-report|coverage)/#',
    '#mockbkash#i', '#^public_html/storage/backups/(?!\.htaccess$)#', '#^public_html/uploads/(?!(products/)?\.htaccess$)#',
    '#^public_html/logs/(?!\.htaccess$)#', '#^private/(backups|logs)/(?!\.htaccess$)#',
];
$bad = [];
foreach ($rel as $path) {
    // Files the release is required to ship were vetted by name above (e.g. the
    // DDL-only database/rollback_telegram_leads.sql); every other .sql is a dump.
    if (in_array($path, $required, true)) {
        continue;
    }
    foreach ($forbidden as $pattern) {
        if (preg_match($pattern, $path)) {
            $bad[] = $path;
            break;
        }
    }
    if (preg_match('#(^|/)\.env#', $path) && !in_array($path, ['private/.env', 'private/.env.example'], true)) {
        $bad[] = $path;
    }
}
$check('no secrets files, logs, dumps, tests, dev tools or VCS data', $bad === [], implode(', ', array_slice($bad, 0, 8)));

// ── Environment files: keys = what the code reads; values blank or exactly as supplied ──
$envKeys = static function (string $text): array {
    $keys = [];
    $nonBlank = [];
    foreach (preg_split('/\R/', $text) as $line) {
        if (preg_match('/^\s*([A-Z0-9_]+)\s*=(.*)$/', $line, $m)) {
            $keys[] = $m[1];
            if (trim($m[2]) !== '') {
                $nonBlank[] = $m[1];
            }
        }
    }
    return [$keys, $nonBlank];
};
[$envList, $envFilled] = $envKeys($content('private/.env'));
[$exampleList, $exampleFilled] = $envKeys($content('private/.env.example'));
if ($filledPath === '') {
    $check('private/.env and .env.example: every value blank', $envFilled === [] && $exampleFilled === [], implode(', ', array_merge($envFilled, $exampleFilled)));
} else {
    // Parsed with the site's own loader, exactly as the server will read it.
    require_once "$repo/public/api/utils/env.php";
    $nonEmpty = static fn (array $a): array => array_filter($a, static fn ($v) => $v !== '');
    $want = $nonEmpty(envParseFile($filledPath));
    $got = $nonEmpty(envParseFile('data://text/plain;base64,' . base64_encode($content('private/.env'))));
    ksort($want);
    ksort($got);
    $differs = array_keys(array_diff_assoc($want, $got) + array_diff_assoc($got, $want));
    $check('private/.env holds exactly the supplied values; .env.example blank', $differs === [] && $exampleFilled === [],
        $differs ? 'differs at: ' . implode(', ', $differs) : count($got) . ' values, PRE-FILLED' . ($exampleFilled ? '; .env.example has values' : ''));
    $appUrl = $want['APP_URL'] ?? '';
    $canonical = strpos($content('public_html/index.html'), '<link rel="canonical" href="' . $appUrl . '"') !== false;
    $sitemap = strpos($content('public_html/robots.txt'), "Sitemap: $appUrl/sitemap.xml") !== false;
    $check('frontend and robots.txt name APP_URL', $appUrl !== '' && $canonical && $sitemap,
        $appUrl . ($canonical ? '' : '; index.html canonical differs') . ($sitemap ? '' : '; robots.txt sitemap differs'));
}
$check('.env and .env.example list the same keys', $envList === $exampleList, count($envList) . ' keys');

$php = '';
foreach ($rel as $path) {
    if (substr($path, -4) === '.php') {
        $php .= $content($path) . "\n";
    }
}
$mailSuffixes = ['HOST', 'PORT', 'USERNAME', 'PASSWORD', 'ENCRYPTION', 'FROM_ADDRESS', 'FROM_NAME'];
$unused = [];
foreach ($envList as $key) {
    if (preg_match('/^(CUSTOMER|ADMIN|ORDER)_MAIL_(' . implode('|', $mailSuffixes) . ')$/', $key, $m)) {
        $ok = strpos($php, "_MAIL_'") !== false && strpos($php, "'" . $m[2] . "'") !== false;
    } elseif (preg_match('/^TELEGRAM_(BOT|DEST)_[A-Z][A-Z0-9]*_(TOKEN|EXPECTED_USERNAME|BOT_ALIAS|CHAT_ID|MESSAGE_THREAD_ID)$/', $key, $m)) {
        // Per-alias keys are built from a validated alias, never read literally.
        $ok = strpos($php, 'TELEGRAM_' . $m[1] . '_{$alias}_' . $m[2]) !== false;
    } else {
        $ok = strpos($php, "'$key'") !== false;
    }
    if (!$ok) {
        $unused[] = $key;
    }
}
$check('every .env key is read by the packaged code', $unused === [], implode(', ', $unused));
preg_match_all("/(?:env(?:Get|Int|Bool)|telegramEnvValue)\\(\\s*'([A-Z0-9_]+)'/", $php, $read);
$processOnly = ['IMEGAMART_ENV_FILE', 'IMEGAMART_ENV_DIR', 'IMEGAMART_API_DIR'];
$notListed = array_values(array_diff(array_unique($read[1]), $envList, $processOnly));
$check('every key the code reads is in .env (except process-level IMEGAMART_*)', $notListed === [], implode(', ', $notListed));

// ── Known secret values must not appear anywhere (but a pre-filled private/.env) ──
$sources = array_filter(explode(',', (string) ($opts['secrets-from'] ?? '')));
$sources[] = "$repo/public/api/config.local.php";
$sources[] = "$repo/private/.env";
if ($filledPath !== '') {
    $sources[] = $filledPath;
}
$secrets = [];
foreach (array_unique($sources) as $src) {
    if (!is_file($src)) {
        continue;
    }
    $text = (string) file_get_contents($src);
    preg_match_all("/define\\(\\s*'([A-Z0-9_]+)'\\s*,\\s*'((?:[^'\\\\]|\\\\.)*)'/", $text, $m1, PREG_SET_ORDER);
    preg_match_all('/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n#]*)"?\s*$/m', $text, $m2, PREG_SET_ORDER);
    foreach (array_merge($m1, $m2) as [, $key, $value]) {
        // Secrets are classified by what the setting IS, not by how it looks:
        // hosts, ports, sender names and public URLs are not secrets.
        if (!preg_match('/(PASS|PASSWORD|SECRET|_KEY$|TOKEN|LOGIN_PATH|^DB_NAME$|^DB_USER$)/', $key)) {
            continue;
        }
        $value = stripslashes(trim($value));
        if (strlen($value) >= 6) {
            $secrets[$value] = "$key from " . basename(dirname($src)) . '/' . basename($src);
        }
    }
}
$hits = [];
foreach ($rel as $path) {
    if ($filledPath !== '' && $path === 'private/.env') {
        continue; // the one place a pre-filled release is meant to hold them
    }
    $body = $content($path);
    foreach ($secrets as $value => $src) {
        if ($value !== '' && strpos($body, $value) !== false) {
            $hits[] = "a value from $src in $path";
        }
    }
}
$check('no known secret value in any file' . ($filledPath !== '' ? ' but private/.env' : '') . ' (' . count($secrets) . ' values from ' . count(array_unique($secrets)) . ' private files checked)', $hits === [], implode('; ', array_slice($hits, 0, 5)));

// ── Every /assets/ reference resolves ────────────────────────────────────────
$missingAssets = [];
foreach ($rel as $path) {
    if (!preg_match('#^public_html/(index\.html|assets/[^/]+\.(js|css))$#', $path)) {
        continue;
    }
    preg_match_all('#/assets/([A-Za-z0-9_.@-]+\.(?:js|css|svg|png|webp|jpe?g|woff2?|ttf|gif|ico|mp4))#', $content($path), $refs);
    foreach (array_unique($refs[1]) as $asset) {
        if (!$has("public_html/assets/$asset")) {
            $missingAssets[] = "$asset (from $path)";
        }
    }
}
$check('every /assets/ reference in index.html, JS and CSS exists', $missingAssets === [], implode(', ', array_slice(array_unique($missingAssets), 0, 5)));

// ── Clean extraction matching the manifest ───────────────────────────────────
if (file_exists($extractTo) && count(scandir($extractTo)) > 2) {
    fwrite(STDERR, "--extract directory must be empty or absent\n");
    exit(2);
}
@mkdir($extractTo, 0755, true);
$check('archive extracts cleanly', $zip->extractTo($extractTo), $extractTo);
$zip->close();
$root = rtrim($extractTo, '/\\') . '/' . $top;
$mismatch = [];
$listed = 0;
foreach (preg_split('/\R/', (string) file_get_contents("$root/RELEASE_MANIFEST.txt")) as $line) {
    if (preg_match('/^([0-9a-f]{64})\s+(\d+)\s+(.+)$/', $line, $m)) {
        $listed++;
        $f = "$root/{$m[3]}";
        if (!is_file($f) || hash_file('sha256', $f) !== $m[1] || filesize($f) !== (int) $m[2]) {
            $mismatch[] = $m[3];
        }
    }
}
$check("extracted files match RELEASE_MANIFEST.txt ($listed listed, " . count($files) . ' in archive)', $mismatch === [] && $listed === count($files) - 1, implode(', ', array_slice($mismatch, 0, 5)));

// ── PHP syntax of every packaged file ────────────────────────────────────────
$lintFail = [];
$phpCount = 0;
foreach ($rel as $path) {
    if (substr($path, -4) !== '.php') {
        continue;
    }
    $phpCount++;
    $out = (string) shell_exec(escapeshellarg(PHP_BINARY) . ' -l ' . escapeshellarg("$root/$path") . ' 2>&1');
    if (strpos($out, 'No syntax errors') === false) {
        $lintFail[] = $path;
    }
}
$check("PHP syntax (php -l, PHP " . PHP_VERSION . ") of $phpCount packaged files", $lintFail === [], implode(', ', $lintFail));

$failed = 0;
foreach ($results as [$ok, $label, $detail]) {
    $failed += $ok ? 0 : 1;
    echo ($ok ? 'PASS  ' : 'FAIL  ') . $label . ($detail !== '' ? "  [$detail]" : '') . PHP_EOL;
}
echo PHP_EOL . ($failed ? "$failed check(s) FAILED" : 'All ' . count($results) . ' checks passed') . PHP_EOL;
exit($failed ? 1 : 0);
