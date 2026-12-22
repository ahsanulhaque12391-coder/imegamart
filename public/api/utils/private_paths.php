<?php
/**
 * Private (outside-web-root) storage paths: DB backups and server logs.
 *
 * Phase-1 security fix (2026-12-20): backups/logs used to live under the
 * document root (public_html/storage/backups, public_html/logs) protected
 * only by .htaccess. One layer failing (nginx serving statics, .htaccess
 * lost in a deploy) would expose the full DB backup. They now live in the
 * same private/ directory as .env, which is outside the document root.
 *
 * Resolution mirrors utils/env.php so every layout agrees on one private/:
 *   1. IMEGAMART_ENV_DIR           — explicit private directory
 *   2. <repo>/private              — local dev layout (utils->api->public->root)
 *   3. <docroot>/../private        — cPanel/VPS: public_html/../private
 * The first candidate that exists wins; if none exists the first candidate
 * is created. IMEGAMART_ENV_FILE's directory is also honoured.
 */

function privateBaseDir(): string
{
    static $base = null;
    if ($base !== null) {
        return $base;
    }

    $candidates = [];
    $explicitDir = getenv('IMEGAMART_ENV_DIR');
    if (is_string($explicitDir) && $explicitDir !== '') {
        $candidates[] = rtrim($explicitDir, "/\\");
    }
    $explicitFile = getenv('IMEGAMART_ENV_FILE');
    if (is_string($explicitFile) && $explicitFile !== '') {
        $candidates[] = dirname($explicitFile);
    }
    // utils/ -> api/ -> public_html/ -> site root, then private/ beside it.
    $candidates[] = dirname(__DIR__, 3) . '/private';
    $docRoot = $_SERVER['DOCUMENT_ROOT'] ?? '';
    if (is_string($docRoot) && $docRoot !== '') {
        $candidates[] = dirname(rtrim($docRoot, "/\\")) . '/private';
    }

    foreach ($candidates as $candidate) {
        if (is_dir($candidate)) {
            return $base = $candidate;
        }
    }
    return $base = $candidates[0];
}

/** Create (0700) and return a private subdirectory, with a deny-all guard. */
function privateSubDir(string $name): string
{
    $dir = privateBaseDir() . '/' . $name;
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    // Defence in depth: if private/ is ever copied inside a document root,
    // Apache still denies every request for these directories.
    $guard = $dir . '/.htaccess';
    if (is_dir($dir) && !file_exists($guard)) {
        @file_put_contents($guard, "# Deny every web request. PHP itself still reads and writes here.\n"
            . "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n"
            . "<IfModule !mod_authz_core.c>\n    Order allow,deny\n    Deny from all\n</IfModule>\n");
    }
    return $dir;
}

function privateBackupsDir(): string
{
    return privateSubDir('backups');
}

function privateLogsDir(): string
{
    return privateSubDir('logs');
}

/**
 * One-time migration: move legacy web-root backups/logs into private/.
 * Safe to call on every request — it no-ops once the old dirs are empty.
 * Old directories are left in place with only their deny .htaccess, so the
 * old URLs keep returning 403 instead of falling through to the SPA shell.
 */
function migrateLegacyPrivateFiles(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;

    $docRoot = dirname(__DIR__, 2); // public_html/

    $oldBackups = $docRoot . '/storage/backups';
    if (is_dir($oldBackups)) {
        $files = glob($oldBackups . '/backup_*.{json,sql,zip}', GLOB_BRACE) ?: [];
        if ($files) {
            $newDir = privateBackupsDir();
            foreach ($files as $file) {
                $target = $newDir . '/' . basename($file);
                if (!file_exists($target)) {
                    @rename($file, $target) || @copy($file, $target);
                }
                if (file_exists($target)) {
                    @chmod($target, 0600);
                    @unlink($file); // never leave a copy in the web root
                }
            }
        }
    }

    $oldLog = $docRoot . '/logs/server.log';
    if (is_file($oldLog)) {
        $newLog = privateLogsDir() . '/server.log';
        if (!file_exists($newLog)) {
            @rename($oldLog, $newLog) || @copy($oldLog, $newLog);
        }
        if (file_exists($newLog)) {
            @chmod($newLog, 0600);
            @unlink($oldLog);
        }
        foreach (glob($docRoot . '/logs/server.*.log') ?: [] as $rotated) {
            $target = privateLogsDir() . '/' . basename($rotated);
            if (!file_exists($target)) {
                @rename($rotated, $target) || @copy($rotated, $target);
            }
            if (file_exists($target)) {
                @unlink($rotated);
            }
        }
    }
}
