<?php
/**
 * Full database backup and restore, shared by Admin → Backups (admin/backup.php)
 * and the daily job (bin/backup_worker.php).
 *
 * A backup is a gzip file with one JSON value per line, so neither side ever
 * holds the whole shop in memory:
 *   {"format":"imegamart-backup","version":2,"kind":"auto",…,"tables":{"orders":312,…}}
 *   ["orders",{"id":1,…}]           one line per row
 *   {"end":true,"rows":4821}        the last line proves the file is complete
 * The older single-object JSON files (version 1, 15 tables) can still be restored.
 *
 * Every table in the database is saved except BACKUP_SKIP_TABLES, so a table
 * added later is covered from its first day. Product photos are files, not
 * rows: they are NOT in here.
 *
 * A restore reads the whole file and checks it against the live tables before
 * it changes anything, saves a safety copy of the current data, then replaces
 * the rows in ONE transaction. Nothing inside that transaction may be DDL
 * (CREATE, ALTER, TRUNCATE…): MySQL commits on DDL, and a restore that failed
 * after that point could no longer be undone.
 */
require_once __DIR__ . '/private_paths.php';
require_once __DIR__ . '/schema_health.php';

const BACKUP_FORMAT = 'imegamart-backup';
const BACKUP_KEEP_DAYS = 14;
/** The daily backup runs after this time (21:00 UTC = 03:00 in Dhaka). */
const BACKUP_DAILY_UTC = '21:00';
const BACKUP_NAME = '/^backup_\d{4}-\d{2}-\d{2}_\d{6}(_[a-f0-9]{8,32})?(_(manual|auto|before-restore))?\.(jsonl\.gz|json|sql|zip)$/';

/** One-time codes, rate limits and "viewing now" pings: worthless an hour later. */
const BACKUP_SKIP_TABLES = [
    'admin_password_resets', 'password_resets', 'customer_otps',
    'order_guard_attempts', 'order_idempotency', 'telegram_rate_limits',
    'product_presence', 'product_view_days',
];

/** Sign-in sessions and reset codes are never saved, so a restore signs everyone out. */
const BACKUP_SETTINGS_FILTER = " WHERE setting_key NOT LIKE 'auth\\_token\\_%' AND setting_key NOT LIKE 'customer\\_token\\_%' AND setting_key NOT LIKE 'reset\\_%'";

/**
 * What was still waiting to be sent when the backup was made has been sent
 * since. Without this, a restore would text and e-mail those customers again
 * and report their purchases to Meta and TikTok a second time.
 */
const BACKUP_STOP_QUEUES = [
    'sms_outbox' => "UPDATE sms_outbox SET status = 'suppressed', last_error = 'Restored from a backup: not sent again', lease_owner = NULL, leased_until = NULL
                      WHERE status IN ('queued', 'processing')",
    'telegram_deliveries' => "UPDATE telegram_deliveries SET status = 'cancelled', result = 'restored_backup', lease_owner = NULL, leased_until = NULL
                      WHERE status IN ('queued', 'retry', 'held', 'processing')",
    'purchase_event_dispatch' => "UPDATE purchase_event_dispatch SET status = 'stopped', response_category = 'restored_backup'
                      WHERE status IN ('retry', 'sending')",
];

function backupJson(array $value): string
{
    return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
}

function backupSelect(string $table, string $what): string
{
    return "SELECT $what FROM " . schemaQuote($table) . ($table === 'site_settings' ? BACKUP_SETTINGS_FILTER : '');
}

/**
 * Write a complete backup, read it back to prove it is whole, and only then
 * give it its real name — a half-written file never shows up in the list.
 *
 * @return array{filename:string, bytes:int, rows:int, tables:array<string,int>}
 */
function backupCreate(PDO $pdo, string $kind = 'manual'): array
{
    $dir = privateBackupsDir();
    // Random part: the file name must not be guessable from the clock.
    $name = 'backup_' . date('Y-m-d_His') . '_' . bin2hex(random_bytes(8)) . "_$kind.jsonl.gz";
    $part = "$dir/$name.part";
    $out = @gzopen($part, 'wb6');
    if ($out === false) {
        throw new RuntimeException('The backup folder cannot be written to');
    }
    @chmod($part, 0600);
    $write = static function (array $value) use ($out): void {
        $line = backupJson($value) . "\n";
        if (gzwrite($out, $line) !== strlen($line)) {
            throw new RuntimeException('Writing the backup failed (is the disk full?)');
        }
    };

    try {
        // One snapshot for every table, so an order never arrives without its items.
        $pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
        $tables = [];
        foreach (array_diff(array_keys(schemaActual($pdo)), BACKUP_SKIP_TABLES) as $table) {
            $tables[$table] = (int) $pdo->query(backupSelect($table, 'COUNT(*)'))->fetchColumn();
        }
        $write([
            'format' => BACKUP_FORMAT, 'version' => 2, 'kind' => $kind, 'created_at' => gmdate('c'),
            'site' => defined('SITE_DOMAIN') ? SITE_DOMAIN : '', 'tables' => $tables,
        ]);
        $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
        foreach ($tables as $table => $_) {
            $stmt = $pdo->query(backupSelect($table, '*'));
            while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                $write([$table, $row]);
            }
            $stmt->closeCursor();
        }
        $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, true);
        $pdo->exec('COMMIT');
        $write(['end' => true, 'rows' => array_sum($tables)]);
        if (!gzclose($out)) {
            throw new RuntimeException('Closing the backup failed (is the disk full?)');
        }
        $out = null;

        foreach (backupOpen($part)['rows'] as $_) {
            /* reading to the end is the check: a damaged or short file throws */
        }
        if (!rename($part, "$dir/$name")) {
            throw new RuntimeException('The finished backup could not be saved');
        }
    } catch (Throwable $e) {
        if ($out !== null) {
            @gzclose($out);
        }
        @unlink($part);
        $pdo->setAttribute(PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, true);
        if ($pdo->inTransaction()) {
            $pdo->exec('ROLLBACK');
        }
        throw $e;
    }

    return ['filename' => $name, 'bytes' => (int) filesize("$dir/$name"), 'rows' => array_sum($tables), 'tables' => $tables];
}

/**
 * Open a backup file of either version.
 *
 * @return array{meta:array{version:int, kind:string, created_at:string, tables:array<string,int>}, rows:Generator}
 *         rows yields [table, row] and throws when the file is damaged or cut short.
 */
function backupOpen(string $path): array
{
    $in = @gzopen($path, 'rb'); // also reads files that are not compressed
    if ($in === false) {
        throw new RuntimeException('The backup file cannot be read');
    }
    $meta = json_decode((string) gzgets($in), true);
    if (is_array($meta) && ($meta['format'] ?? '') === BACKUP_FORMAT && is_array($meta['tables'] ?? null)) {
        $rows = (static function () use ($in): Generator {
            $count = 0;
            while (($line = gzgets($in)) !== false) {
                $value = json_decode($line, true);
                if (is_array($value) && ($value['end'] ?? false) === true) {
                    if ($value['rows'] !== $count) {
                        break;
                    }
                    gzclose($in);
                    return;
                }
                if (!is_array($value) || !is_string($value[0] ?? null) || !is_array($value[1] ?? null)) {
                    throw new RuntimeException('The backup file is damaged at line ' . ($count + 2));
                }
                $count++;
                yield $value;
            }
            throw new RuntimeException('The backup file is incomplete: its end is missing');
        })();
        return ['meta' => $meta, 'rows' => $rows];
    }

    // Version 1: one JSON object, {"meta":{…},"tables":{"orders":[{…}]}}.
    gzrewind($in);
    $old = json_decode((string) stream_get_contents($in), true);
    gzclose($in);
    if (!is_array($old) || !is_array($old['tables'] ?? null)) {
        throw new RuntimeException('This is not an I Mega Mart backup file, or it is incomplete');
    }
    $tables = array_filter($old['tables'], 'is_array');
    return [
        'meta' => [
            'version' => 1, 'kind' => 'manual', 'created_at' => (string) ($old['meta']['exported_at'] ?? ''),
            'tables' => array_map('count', $tables),
        ],
        'rows' => (static function () use ($tables): Generator {
            foreach ($tables as $table => $rows) {
                foreach ($rows as $row) {
                    yield [$table, is_array($row) ? $row : []];
                }
            }
        })(),
    ];
}

/**
 * Would this file restore cleanly? Reads every row and compares it with the
 * live tables. Changes nothing; throws with the reason when the answer is no.
 *
 * @return array{created_at:string, tables:array<string,int>, untouched:string[]}
 */
function backupCheck(PDO $pdo, string $path): array
{
    $live = schemaActual($pdo);
    ['meta' => $meta, 'rows' => $rows] = backupOpen($path);
    if ($meta['tables'] === []) {
        throw new RuntimeException('The backup file holds no tables');
    }
    foreach (array_keys($meta['tables']) as $table) {
        if (!isset($live[$table]) || in_array($table, BACKUP_SKIP_TABLES, true)) {
            throw new RuntimeException("The backup has a table this site cannot restore: $table. Run Admin → Database → Repair and try again");
        }
        if (strcasecmp((string) $live[$table]['engine'], 'InnoDB') !== 0) {
            throw new RuntimeException("Table $table is not InnoDB, so a failed restore could not be undone");
        }
    }

    $found = array_fill_keys(array_keys($meta['tables']), 0);
    $admins = 0;
    foreach ($rows as [$table, $row]) {
        if (!isset($found[$table])) {
            throw new RuntimeException("The backup has rows for a table it does not list: $table");
        }
        $unknown = array_diff(array_keys($row), $live[$table]['columns']);
        if ($row === [] || $unknown !== []) {
            throw new RuntimeException("Row " . ($found[$table] + 1) . " of $table does not fit this site" . ($unknown ? ' (unknown column ' . reset($unknown) . ')' : ''));
        }
        $found[$table]++;
        if ($table === 'admin_users' && (int) ($row['is_active'] ?? 1) === 1 && ($row['password_hash'] ?? '') !== '') {
            $admins++;
        }
    }
    foreach ($meta['tables'] as $table => $expected) {
        if ($found[$table] !== $expected) {
            throw new RuntimeException("The backup should hold $expected rows of $table but has {$found[$table]}");
        }
    }
    if (isset($found['admin_users']) && $admins === 0) {
        throw new RuntimeException('The backup has no active admin account: restoring it would lock everyone out');
    }

    return [
        'created_at' => $meta['created_at'],
        'tables' => $found,
        'untouched' => array_values(array_diff(array_keys($live), array_keys($found), BACKUP_SKIP_TABLES)),
    ];
}

/**
 * Replace the current data with a backup: all of it, or none of it.
 *
 * @return array{tables:array<string,int>, rows:int, untouched:string[], safetyBackup:string}
 */
function backupRestore(PDO $pdo, string $path): array
{
    $check = backupCheck($pdo, $path);
    $safety = backupCreate($pdo, 'before-restore');

    $sqlMode = (string) $pdo->query('SELECT @@SESSION.sql_mode')->fetchColumn();
    // Values go back exactly as they were: old zero dates and id 0 included.
    $pdo->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_AUTO_VALUE_ON_ZERO,NO_ENGINE_SUBSTITUTION', SESSION foreign_key_checks = 0");
    $pdo->beginTransaction();
    try {
        // Locks the orders until the end. One that slipped in after the safety
        // copy would be deleted without a trace, so stop instead.
        $orders = (int) $pdo->query('SELECT COUNT(*) FROM orders FOR UPDATE')->fetchColumn();
        if ($orders !== $safety['tables']['orders']) {
            throw new RuntimeException('An order came in while the safety copy was being made. Nothing was changed; please try again');
        }
        // Numbers already given to customers must not be given out again.
        $orderNumber = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'order_number_next' FOR UPDATE");
        $orderNumber->execute();
        $nextOrder = (int) $orderNumber->fetchColumn();
        $orderNumber->closeCursor();

        foreach (array_keys($check['tables']) as $table) {
            $pdo->exec('DELETE FROM ' . schemaQuote($table));
        }
        $inserts = [];
        foreach (backupOpen($path)['rows'] as [$table, $row]) {
            $columns = implode(', ', array_map('schemaQuote', array_keys($row)));
            $inserts["$table $columns"] ??= $pdo->prepare('INSERT INTO ' . schemaQuote($table)
                . " ($columns) VALUES (" . implode(', ', array_fill(0, count($row), '?')) . ')');
            $inserts["$table $columns"]->execute(array_values($row));
        }
        foreach ($check['tables'] as $table => $expected) {
            $now = (int) $pdo->query('SELECT COUNT(*) FROM ' . schemaQuote($table))->fetchColumn();
            if ($now !== $expected) {
                throw new RuntimeException("Only $now of $expected rows of $table arrived");
            }
        }
        foreach (BACKUP_STOP_QUEUES as $table => $sql) {
            if (isset($check['tables'][$table])) {
                $pdo->exec($sql);
            }
        }
        if ($nextOrder > 0) {
            $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('order_number_next', ?)
                           ON DUPLICATE KEY UPDATE setting_value = GREATEST(CAST(setting_value AS UNSIGNED), CAST(VALUES(setting_value) AS UNSIGNED))")
                ->execute([(string) $nextOrder]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    } finally {
        $pdo->exec('SET SESSION sql_mode = ' . $pdo->quote($sqlMode) . ', SESSION foreign_key_checks = 1');
    }

    return [
        'tables' => $check['tables'], 'rows' => array_sum($check['tables']),
        'untouched' => $check['untouched'], 'safetyBackup' => $safety['filename'],
    ];
}

/** @return array<int, array{filename:string, size:int, created:string, kind:string, orders:?int, products:?int}> newest first */
function backupList(): array
{
    $dir = privateBackupsDir();
    $list = [];
    foreach (scandir($dir) ?: [] as $name) {
        if (!preg_match(BACKUP_NAME, $name, $m)) {
            continue;
        }
        $meta = null;
        if ($m[4] === 'jsonl.gz' && ($in = @gzopen("$dir/$name", 'rb'))) {
            $meta = json_decode((string) gzgets($in), true);
            gzclose($in);
        }
        $list[] = [
            'filename' => $name, 'size' => (int) filesize("$dir/$name"),
            'created' => gmdate('c', (int) filemtime("$dir/$name")), 'kind' => ($m[3] ?? '') ?: 'manual',
            'orders' => $meta['tables']['orders'] ?? null, 'products' => $meta['tables']['products'] ?? null,
        ];
    }
    usort($list, static fn (array $a, array $b): int => strcmp($b['created'], $a['created']));
    return $list;
}

/** Drop backups older than BACKUP_KEEP_DAYS, but never the three newest. */
function backupPrune(): int
{
    $removed = 0;
    foreach (array_slice(backupList(), 3) as $backup) {
        if (strtotime($backup['created']) < time() - BACKUP_KEEP_DAYS * 86400
            && @unlink(privateBackupsDir() . '/' . $backup['filename'])) {
            $removed++;
        }
    }
    return $removed;
}

/** @return array{lastAuto:?string, lastError:?array{at:string, error:string}, due:bool} */
function backupDailyState(?int $now = null): array
{
    $now ??= time();
    $slot = strtotime(gmdate('Y-m-d', $now) . ' ' . BACKUP_DAILY_UTC . ' UTC');
    if ($slot > $now) {
        $slot -= 86400;
    }
    $lastAuto = null;
    foreach (backupList() as $backup) {
        if ($backup['kind'] === 'auto') {
            $lastAuto = $backup['created'];
            break;
        }
    }
    $error = json_decode((string) @file_get_contents(privateBackupsDir() . '/last_error.json'), true);
    $error = is_array($error) ? $error : null;
    return [
        'lastAuto' => $lastAuto,
        'lastError' => $error,
        // After a failure wait half an hour: the job is called every minute.
        'due' => ($lastAuto === null || strtotime($lastAuto) < $slot)
            && ($error === null || strtotime($error['at']) < $now - 1800),
    ];
}

/** The daily job: at most one backup per day, and a failure is kept for the admin page to show. */
function backupRunDaily(PDO $pdo, bool $force = false): ?array
{
    $lock = fopen(privateBackupsDir() . '/daily.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB) || (!$force && !backupDailyState()['due'])) {
        return null;
    }
    $errorFile = privateBackupsDir() . '/last_error.json';
    try {
        $made = backupCreate($pdo, 'auto');
    } catch (Throwable $e) {
        file_put_contents($errorFile, backupJson(['at' => gmdate('c'), 'error' => mb_substr($e->getMessage(), 0, 300)]));
        throw $e;
    }
    @unlink($errorFile);
    return $made + ['removed' => backupPrune()];
}
