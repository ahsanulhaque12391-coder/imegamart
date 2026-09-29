<?php
/**
 * Private backend environment loader.
 *
 * Secrets (MIM SMS credentials) live ONLY in a .env file kept outside the web
 * document root. This loader is the single place that reads it.
 *
 * Path resolution is explicit so a web request (cwd = document root) and a
 * cPanel cron/CLI worker (cwd = home directory, or anything) both load the same
 * intended file:
 *   1. IMEGAMART_ENV_FILE      — absolute path, set in the cron command or vhost
 *   2. IMEGAMART_ENV_DIR/.env  — absolute directory, same idea
 *   3. <repo>/private/.env     — local Windows development layout
 *   4. <docroot>/../private/.env — cPanel: public_html/../private/.env
 *
 * Values are held in a static array only. We deliberately do NOT call putenv()
 * or populate $_ENV/$_SERVER: that would expose the API key to phpinfo(),
 * var_dump($_SERVER) style debugging, and any spawned subprocess.
 *
 * No Composer is available on this deployment, so this is a self-contained
 * parser rather than vlucas/phpdotenv. It supports exactly the syntax used by
 * .env.example: KEY=VALUE, optional single/double quotes, # comments, blank
 * lines. Anything else is ignored rather than guessed at.
 */

/** Candidate .env paths in priority order. */
function envCandidatePaths(): array
{
    // An explicitly named file or directory is EXCLUSIVE. Falling back to a
    // default path when the named one is missing would silently load different
    // credentials than the operator asked for — the wrong direction to fail in.
    $explicitFile = getenv('IMEGAMART_ENV_FILE');
    if (is_string($explicitFile) && $explicitFile !== '') {
        return [$explicitFile];
    }

    $explicitDir = getenv('IMEGAMART_ENV_DIR');
    if (is_string($explicitDir) && $explicitDir !== '') {
        return [rtrim($explicitDir, "/\\") . '/.env'];
    }

    $paths = [];

    // <repo>/private/.env — utils/ -> api/ -> public/ -> repo root
    $paths[] = dirname(__DIR__, 3) . '/private/.env';

    // cPanel: the document root is public_html; keep the file one level above it.
    $docRoot = $_SERVER['DOCUMENT_ROOT'] ?? '';
    if (is_string($docRoot) && $docRoot !== '') {
        $paths[] = dirname(rtrim($docRoot, "/\\")) . '/private/.env';
    }

    return $paths;
}

/** Parse a .env file into a key => value map. Never logs values. */
function envParseFile(string $path): array
{
    $out = [];
    $handle = @fopen($path, 'r');
    if ($handle === false) {
        return $out;
    }

    while (($line = fgets($handle)) !== false) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') {
            continue;
        }
        // Tolerate "export KEY=VALUE" as written by some shells.
        if (strncmp($line, 'export ', 7) === 0) {
            $line = trim(substr($line, 7));
        }
        $eq = strpos($line, '=');
        if ($eq === false) {
            continue;
        }
        $key = trim(substr($line, 0, $eq));
        if ($key === '' || !preg_match('/^[A-Z0-9_]+$/i', $key)) {
            continue;
        }
        $value = trim(substr($line, $eq + 1));
        $len = strlen($value);
        if ($len >= 2) {
            $first = $value[0];
            $last = $value[$len - 1];
            if (($first === '"' && $last === '"') || ($first === "'" && $last === "'")) {
                $value = substr($value, 1, -1);
                // Only double quotes carry escapes, matching common dotenv behaviour.
                if ($first === '"') {
                    $value = str_replace(['\\n', '\\r', '\\"', '\\\\'], ["\n", "\r", '"', '\\'], $value);
                }
            }
        }
        $out[$key] = $value;
    }
    fclose($handle);

    return $out;
}

/** Load and memoise the private environment. */
function envAll(): array
{
    static $loaded = null;
    static $sourcePath = null;

    if ($loaded !== null) {
        return $loaded;
    }

    $loaded = [];
    foreach (envCandidatePaths() as $path) {
        if ($path !== '' && is_file($path) && is_readable($path)) {
            $loaded = envParseFile($path);
            $sourcePath = $path;
            break;
        }
    }

    $GLOBALS['__imegamart_env_source'] = $sourcePath;

    return $loaded;
}

/** Absolute path of the .env actually loaded, or null. Path only — never values. */
function envSourcePath(): ?string
{
    envAll();
    return $GLOBALS['__imegamart_env_source'] ?? null;
}

function envGet(string $key, ?string $default = null): ?string
{
    $all = envAll();
    $value = $all[$key] ?? null;
    if ($value === null || $value === '') {
        return $default;
    }
    return $value;
}

function envBool(string $key, bool $default = false): bool
{
    $raw = envGet($key);
    if ($raw === null) {
        return $default;
    }
    return in_array(strtolower(trim($raw)), ['1', 'true', 'yes', 'on'], true);
}

function envInt(string $key, int $default): int
{
    $raw = envGet($key);
    if ($raw === null || !is_numeric(trim($raw))) {
        return $default;
    }
    return (int) trim($raw);
}

/**
 * Non-sensitive diagnostics for the admin panel: whether a value is present,
 * never the value itself. Used by the SMS status endpoint.
 */
function envPresence(array $keys): array
{
    $all = envAll();
    $out = [];
    foreach ($keys as $key) {
        $out[$key] = isset($all[$key]) && trim((string) $all[$key]) !== '';
    }
    return $out;
}

/**
 * Warn (in the server log only) if the private file is group/world readable.
 * Windows returns permissive modes, so the check is POSIX-only.
 */
function envCheckPermissions(): ?string
{
    $path = envSourcePath();
    if ($path === null || DIRECTORY_SEPARATOR !== '/') {
        return null;
    }
    $perms = @fileperms($path);
    if ($perms === false) {
        return null;
    }
    $mode = $perms & 0777;
    if (($mode & 0077) !== 0) {
        return sprintf('.env is mode %04o; tighten it to 0600 or 0640.', $mode);
    }
    return null;
}
