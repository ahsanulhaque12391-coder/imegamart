<?php
/**
 * Build the cPanel release archive from the current, freshly built frontend.
 *
 *   npm run build
 *   php deploy/release/build_release.php --name=deploymega01 [--out=DIR]
 *
 * A release for someone who will not edit files on the server can carry a
 * PRE-FILLED private .env instead of the blank template:
 *
 *   VITE_SITE_URL=https://example.com npm run build
 *   php deploy/release/build_release.php --name=NAME --env-file=/private/place/NAME.env
 *
 * The env file may only use keys listed in env.template, and its APP_URL must be
 * the https origin the frontend was built for. That archive holds live
 * credentials: never commit, email or publish it.
 *
 * Produces DIR/<name>/ (the release tree) and DIR/<name>.zip. Paths use forward
 * slashes under ONE top folder, so extracting never overwrites a live site.
 *   <name>/public_html/  document root: SPA build + PHP API + .htaccess
 *   <name>/private/      .env (blank, or pre-filled) + blank .env.example — goes OUTSIDE public_html
 *   <name>/bin/          CLI/cron: SMS + Telegram workers, admin-path generator, image converter
 *   <name>/database/     migrate.php (additive, safe to re-run)
 *   <name>/DEPLOYMENT_BN.md, <name>/RELEASE_MANIFEST.txt (+ START_HERE_BN.md when pre-filled)
 *
 * Refuses a stale build. Never copies config.local.php, an .env, logs, the
 * development login endpoint or the bKash debug page. Never touches the
 * repository's own .env or dist/.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

function fail(string $message): void
{
    fwrite(STDERR, 'build_release: ' . $message . PHP_EOL);
    exit(1);
}

/** Every file under $dir as forward-slash relative paths. */
function listFiles(string $dir): array
{
    $out = [];
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $file) {
        if ($file->isFile()) {
            $out[] = str_replace('\\', '/', substr($file->getPathname(), strlen($dir) + 1));
        }
    }
    sort($out);
    return $out;
}

function putFile(string $path, string $contents): void
{
    if (!is_dir(dirname($path)) && !mkdir(dirname($path), 0755, true)) {
        fail("cannot create " . dirname($path));
    }
    if (file_put_contents($path, $contents) === false) {
        fail("cannot write $path");
    }
}

function copyFile(string $from, string $to): void
{
    if (!is_file($from)) {
        fail("missing source file $from");
    }
    putFile($to, (string) file_get_contents($from));
}

function removeTree(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($it as $f) {
        $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    }
    rmdir($dir);
}

/** A .env value written so utils/env.php reads it back unchanged. */
function envFileValue(string $value): string
{
    if (!preg_match('/[\s#"\'\\\\]/', $value)) {
        return $value;
    }
    return '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], $value) . '"';
}

$repo = dirname(__DIR__, 2);
$opts = getopt('', ['name::', 'out::', 'env-file::']);
$name = $opts['name'] ?? 'immbd02';
if (!preg_match('/^[A-Za-z0-9._-]+$/', $name)) {
    fail('invalid --name');
}
$outDir = rtrim($opts['out'] ?? dirname($repo) . '/' . $name . '-release', '/\\');
$dist = $repo . '/dist';
$tree = $outDir . '/' . $name;
$zipPath = $outDir . '/' . $name . '.zip';

// Files in the build that must never reach a server, with the reason.
$exclude = [
    '#^api/config\.local[^/]*\.php$#i'              => 'legacy credentials file (use private/.env)',
    '#(^|/)dev-login\.php$#i'                        => 'development-only login endpoint',
    '#^api/bkash/debug\.php$#i'                      => 'unauthenticated bKash debug page',
    '#^logs/(?!\.htaccess$)#'                        => 'local log file',
    '#\.(log|map|bak|orig|swp|tmp|sql|zip)$#i'       => 'log, source map, backup or dump',
    '#(^|/)\.env($|\.)#'                             => 'environment file',
    '#(^|/)(\.DS_Store|Thumbs\.db|desktop\.ini)$#i' => 'OS metadata',
    '#(^|/)\.git(/|$)#'                              => 'Git metadata',
];
$excludedBy = static function (string $rel) use ($exclude): ?string {
    foreach ($exclude as $pattern => $reason) {
        if (preg_match($pattern, $rel)) {
            return $reason;
        }
    }
    return null;
};

// 1. The build must be fresh: newer than every source that feeds it.
if (!is_file("$dist/index.html")) {
    fail('dist/index.html is missing — run `npm run build` first.');
}
$builtAt = filemtime("$dist/index.html");
foreach (['src', 'public'] as $sourceDir) {
    foreach (listFiles("$repo/$sourceDir") as $rel) {
        if ($sourceDir === 'public' && $excludedBy($rel) !== null) {
            continue; // e.g. a local log file that changes on every request
        }
        if (filemtime("$repo/$sourceDir/$rel") > $builtAt) {
            fail("dist/ is older than $sourceDir/$rel — run `npm run build` again.");
        }
    }
}
foreach (['index.html', 'vite.config.ts', 'package.json', 'tailwind.config.ts'] as $rel) {
    if (is_file("$repo/$rel") && filemtime("$repo/$rel") > $builtAt) {
        fail("dist/ is older than $rel — run `npm run build` again.");
    }
}

// The template's keys, in order. The template itself must stay blank.
$envTemplate = (string) file_get_contents(__DIR__ . '/env.template');
$templateKeys = [];
foreach (preg_split('/\R/', $envTemplate) as $line) {
    if (preg_match('/^\s*([A-Z0-9_]+)\s*=(.*)$/', $line, $m)) {
        if (trim($m[2]) !== '') {
            fail("env.template must stay blank, but {$m[1]} has a value");
        }
        $templateKeys[] = $m[1];
    }
}

// Optional pre-filled .env: known keys only, one line per value, and a frontend
// built for the same address the backend will use.
$filled = null;
$appUrl = '';
if (isset($opts['env-file'])) {
    require_once "$repo/public/api/utils/env.php";
    $envFile = (string) $opts['env-file'];
    if (!is_file($envFile)) {
        fail("--env-file not found: $envFile");
    }
    $filled = array_filter(envParseFile($envFile), static fn ($v) => $v !== '');
    $unknown = array_diff(array_keys($filled), $templateKeys);
    if ($unknown) {
        fail('--env-file has keys env.template does not list: ' . implode(', ', $unknown));
    }
    foreach ($filled as $key => $value) {
        if (preg_match('/[\r\n]/', $value)) {
            fail("$key contains a line break");
        }
    }
    $appUrl = $filled['APP_URL'] ?? '';
    if (!preg_match('#^https://[a-z0-9-]+(\.[a-z0-9-]+)+$#i', $appUrl)) {
        fail('--env-file needs APP_URL as https://host, with no path and no trailing slash');
    }
    $builtFor = preg_match('/<link rel="canonical" href="([^"]*)"/', (string) file_get_contents("$dist/index.html"), $cm) ? $cm[1] : '';
    if ($builtFor !== $appUrl) {
        fail("dist/ was built for '$builtFor', not APP_URL $appUrl — run: VITE_SITE_URL=$appUrl npm run build");
    }
}

// 2. Fresh output (only our own two paths are ever removed).
if (!is_dir($outDir) && !mkdir($outDir, 0755, true)) {
    fail("cannot create $outDir");
}
removeTree($tree);
if (is_file($zipPath)) {
    unlink($zipPath);
}

// 3. Document root.
$excluded = [];
foreach (listFiles($dist) as $rel) {
    $reason = $excludedBy($rel);
    if ($reason !== null) {
        $excluded[] = "$rel — $reason";
        continue;
    }
    copyFile("$dist/$rel", "$tree/public_html/$rel");
}

// Runtime directories. The code creates them with their guard file only when
// they are missing, so a pre-created directory must ship its guard itself.
$denyAll = "# Deny every web request. PHP itself still reads and writes here.\n"
    . "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n"
    . "<IfModule !mod_authz_core.c>\n    Order allow,deny\n    Deny from all\n</IfModule>\n";
$noScripts = "# Uploaded media only: no directory listings, never execute a script.\n"
    . "Options -Indexes\n"
    . "<FilesMatch \"\\.(php|phar|phtml|php[0-9]|pht|cgi|pl|py|sh)$\">\n"
    . "    <IfModule mod_authz_core.c>\n        Require all denied\n    </IfModule>\n"
    . "    <IfModule !mod_authz_core.c>\n        Order allow,deny\n        Deny from all\n    </IfModule>\n"
    . "</FilesMatch>\n";
putFile("$tree/public_html/uploads/.htaccess", $noScripts);
putFile("$tree/public_html/uploads/products/.htaccess", $noScripts);
// Backups/logs live in private/ outside the document root (Phase-1 fix).
// Only deny-all guards ship in the old web-root locations so legacy URLs
// stay 403; no backup or log file is ever created under public_html again.
putFile("$tree/public_html/storage/.htaccess", $denyAll);
putFile("$tree/public_html/storage/backups/.htaccess", $denyAll);
putFile("$tree/public_html/logs/.htaccess", $denyAll);
putFile("$tree/private/backups/.htaccess", $denyAll);
putFile("$tree/private/logs/.htaccess", $denyAll);

// 4. Private configuration — outside the document root. .env.example is always blank.
if ($filled === null) {
    putFile("$tree/private/.env", $envTemplate);
} else {
    $lines = [];
    foreach (preg_split('/\R/', $envTemplate) as $line) {
        if (preg_match('/^\s*([A-Z0-9_]+)\s*=\s*$/', $line, $m) && isset($filled[$m[1]])) {
            $line = $m[1] . '=' . envFileValue($filled[$m[1]]);
        }
        $lines[] = $line;
    }
    putFile("$tree/private/.env", implode("\n", $lines));
    // Read it back with the site's own parser: the server must see exactly what was meant.
    $readBack = envParseFile("$tree/private/.env");
    foreach ($templateKeys as $key) {
        if (($readBack[$key] ?? '') !== ($filled[$key] ?? '')) {
            fail("private/.env would be misread at $key");
        }
    }
    // robots.txt names the sitemap by its absolute address.
    $robots = "$tree/public_html/robots.txt";
    putFile($robots, (string) preg_replace('/^Sitemap:.*$/m', "Sitemap: $appUrl/sitemap.xml", (string) file_get_contents($robots)));
}
putFile("$tree/private/.env.example", $envTemplate);
copyFile("$repo/private/.htaccess", "$tree/private/.htaccess");

// 5. CLI tools, migrations and instructions.
foreach (['sms_worker.php', 'generate_admin_path.php', 'migrate_guard_sms.php', 'telegram_worker.php', 'backup_worker.php', 'telegram_setup.php', 'convert_images.php', 'add_image_sizes.php'] as $bin) {
    copyFile("$repo/bin/$bin", "$tree/bin/$bin");
}
foreach (['migrate.php', 'rollback_telegram_leads.sql'] as $db) {
    copyFile("$repo/database/$db", "$tree/database/$db");
}
copyFile(__DIR__ . '/DEPLOYMENT_BN.md', "$tree/DEPLOYMENT_BN.md");
foreach (['TELEGRAM_LEADS_BN.md', 'IMAGES_AND_SPEED_BN.md', 'REQUIREMENTS_MATRIX.md', 'PAYMENT_LOGO_SOURCES.md'] as $doc) {
    copyFile("$repo/docs/$doc", "$tree/docs/$doc");
}

// Short, address-specific steps for a pre-filled release. Names settings, never their values.
if ($filled !== null) {
    $has = static fn (string $key): bool => isset($filled[$key]);
    $todo = [];
    if (!$has('DB_NAME') || !$has('DB_USER') || !$has('DB_PASS')) {
        $todo[] = '`private/.env`-এ `DB_NAME`, `DB_USER`, `DB_PASS` ফাঁকা — cPanel → MySQL Databases থেকে বসান, নইলে সাইট 503 “Setup incomplete” দেখাবে।';
    }
    if ($has('MIM_SMS_USERNAME') && !$has('MIM_SMS_SENDER')) {
        $todo[] = '`MIM_SMS_SENDER` ফাঁকা — MIM প্যানেলের Sender ID বসালে তবেই SMS যাবে।';
    }
    if ($has('TELEGRAM_BOT_ALIASES') && !$has('TELEGRAM_DEST_OWNER_CHAT_ID')) {
        $todo[] = 'Telegram chat ID ফাঁকা — বটে Start চাপুন, তারপর `php ~/bin/telegram_setup.php find-chats MAIN` চালিয়ে পাওয়া chat_id `TELEGRAM_DESTINATION_ALIASES=OWNER`, `TELEGRAM_DEST_OWNER_BOT_ALIAS=MAIN`, `TELEGRAM_DEST_OWNER_CHAT_ID=`-এ বসান।';
    }
    $start = "# শুরু করুন — `$name` ($appUrl)\n\n"
        . "> **এই আর্কাইভের `private/.env` আগে থেকেই পূরণ করা — এতে লাইভ পাসওয়ার্ড ও কী আছে।** আর্কাইভটি কাউকে পাঠাবেন না,\n"
        . "> কোথাও আপলোড করে শেয়ার করবেন না। কাজ শেষে কম্পিউটার ও সার্ভার থেকে zip ফাইলটি মুছে দিন।\n\n"
        . "বিস্তারিত ব্যাখ্যা: `DEPLOYMENT_BN.md`। সংক্ষেপে:\n\n"
        . "1. cPanel → File Manager → **হোম ডিরেক্টরিতে** (`/home/CPANEL_USER`) zip আপলোড → Extract।\n"
        . "   *Settings → Show Hidden Files* চালু করুন।\n"
        . "2. `$name/public_html/`-এর **ভিতরের সব** → ডোমেইনের document root (সাধারণত `public_html`; addon ডোমেইনে সেই ডোমেইনের ফোল্ডার)।\n"
        . "   `$name/private/`, `bin/`, `database/` → হোম ডিরেক্টরিতে, document root-এর **পাশে**, কখনো ভিতরে নয়।\n"
        . "3. `private/.env`-এ পারমিশন **600**।\n"
        . "4. ব্রাউজারে একবার: `$appUrl/api/setup.php?key=` + `private/.env`-এর `SETUP_KEY`-এর মান।\n"
        . "   উত্তরে প্রথম অ্যাডমিনের ইমেইল ও **এককালীন পাসওয়ার্ড** থাকবে — এখনই টুকে রাখুন।\n"
        . "5. আলাদা মাইগ্রেশন লাগবে না: ধাপ ৪-এর ইনস্টলার সব টেবিল, কলাম ও ইনডেক্স নিজেই তৈরি করে। পরে কিছু বাদ পড়লে\n"
        . "   অ্যাডমিন → **Database** পেজ (বা লগইনের পর অ্যাডমিন প্যানেল) তা স্বয়ংক্রিয়ভাবে যোগ করে — কিছু মোছে না।\n"
        . "6. `private/.env`-এ `SETUP_KEY=` লাইনটি **ফাঁকা** করে সেভ করুন।\n"
        . "7. Cron Jobs: `DEPLOYMENT_BN.md`-এর ধাপ ৮ (SMS/ইমেইল ও Telegram worker)।\n"
        . "8. অ্যাডমিন: `$appUrl` + `private/.env`-এর `ADMIN_LOGIN_PATH` → লগইন → পাসওয়ার্ড বদলান → MFA চালু করুন।\n"
        . "9. MIM প্যানেলে API key Activate এবং এই সার্ভারের IP ও ডোমেইন whitelist করুন।\n"
        . "10. cPanel → Email Deliverability-তে `" . (string) parse_url($appUrl, PHP_URL_HOST) . "`-এর SPF/DKIM ঠিক করুন।\n"
        . "11. অ্যাডমিন → Order Guard & SMS → Telegram: বট **Verify** → OWNER চালু → টেস্ট নোটিফিকেশন।\n"
        . "12. `DEPLOYMENT_BN.md`-এর ধাপ ১০ অনুযায়ী যাচাই।\n"
        . ($todo ? "\n## এখনো বাকি\n\n- " . implode("\n- ", $todo) . "\n" : '');
    putFile("$tree/START_HERE_BN.md", $start);
}

// 6. Manifest: provenance, exclusions, and a checksum for every file.
$commit = trim((string) @shell_exec('git -C ' . escapeshellarg($repo) . ' rev-parse --short HEAD 2>&1'));
$dirty = trim((string) @shell_exec('git -C ' . escapeshellarg($repo) . ' status --porcelain 2>&1'));
$dirtyCount = $dirty === '' ? 0 : count(preg_split('/\R/', $dirty));
$files = listFiles($tree);
$manifest = "I Mega Mart release $name\n"
    . 'Built (UTC):        ' . gmdate('Y-m-d H:i:s') . "\n"
    . 'Frontend build:     ' . gmdate('Y-m-d H:i:s', $builtAt) . " UTC (dist/index.html)\n"
    . "Source:             branch working tree at commit $commit"
    . ($dirtyCount ? " plus $dirtyCount uncommitted change(s)" : '') . "\n"
    . 'Private .env:       ' . ($filled === null ? 'blank template' : "PRE-FILLED for $appUrl (" . count($filled) . ' values) — contains live credentials') . "\n"
    . 'Files:              ' . (count($files) + 1) . " (including this manifest)\n\n"
    . "Excluded from the build output:\n"
    . ($excluded ? '  ' . implode("\n  ", $excluded) : '  (none)') . "\n\n"
    . "SHA-256                                                           bytes  path\n";
foreach ($files as $rel) {
    $manifest .= hash_file('sha256', "$tree/$rel") . '  ' . str_pad((string) filesize("$tree/$rel"), 9, ' ', STR_PAD_LEFT) . "  $rel\n";
}
putFile("$tree/RELEASE_MANIFEST.txt", $manifest);

// 7. Archive.
$zip = new ZipArchive();
if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
    fail("cannot create $zipPath");
}
$dirs = [];
foreach (listFiles($tree) as $rel) {
    for ($d = dirname($rel); $d !== '.' && $d !== ''; $d = dirname($d)) {
        $dirs[$d] = true;
    }
}
$zip->addEmptyDir("$name");
$zip->setExternalAttributesName("$name/", ZipArchive::OPSYS_UNIX, 040755 << 16);
ksort($dirs);
foreach (array_keys($dirs) as $d) {
    $zip->addEmptyDir("$name/$d");
    $zip->setExternalAttributesName("$name/$d/", ZipArchive::OPSYS_UNIX, 040755 << 16);
}
foreach (listFiles($tree) as $rel) {
    $entry = "$name/$rel";
    $zip->addFile("$tree/$rel", $entry);
    $mode = $rel === 'private/.env' ? 0100600 : 0100644;
    $zip->setExternalAttributesName($entry, ZipArchive::OPSYS_UNIX, $mode << 16);
}
if (!$zip->close()) {
    fail('writing the archive failed');
}

echo "Release tree: $tree" . PHP_EOL;
echo "Archive:      " . realpath($zipPath) . PHP_EOL;
echo 'Size:         ' . filesize($zipPath) . ' bytes' . PHP_EOL;
echo 'SHA-256:      ' . hash_file('sha256', $zipPath) . PHP_EOL;
echo 'Excluded:     ' . count($excluded) . ' file(s) from dist/' . PHP_EOL;
if ($filled !== null) {
    echo 'Private .env: PRE-FILLED (' . count($filled) . " values). Keep this archive and $tree private." . PHP_EOL;
}
