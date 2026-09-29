<?php
/**
 * One clock for timestamps that MySQL will compare.
 *
 * PHP's date() renders in php.ini's date.timezone; MySQL's NOW() renders in the
 * server/session time_zone. These are frequently different (on this development
 * machine they are four hours apart), and mixing them silently breaks every
 * "written by PHP, compared against NOW()" window: attempt counters never
 * accumulate, cooldowns never fire, retry schedules come due immediately.
 *
 * Rather than hope the two agree, measure the difference once per request and
 * render every stored timestamp in the database's own frame of reference.
 */

/** Seconds MySQL's rendered clock runs ahead of PHP's. Measured once. */
function dbClockOffset(PDO $pdo): int
{
    static $offset = null;
    if ($offset !== null) {
        return $offset;
    }
    try {
        $stmt = $pdo->prepare('SELECT TIMESTAMPDIFF(SECOND, ?, NOW()) AS d');
        $stmt->execute([date('Y-m-d H:i:s')]);
        $row = $stmt->fetch();
        $offset = (int) ($row['d'] ?? 0);
    } catch (Throwable $e) {
        $offset = 0;
    }
    return $offset;
}

/** "now" as MySQL would render it. */
function dbNow(PDO $pdo): string
{
    return date('Y-m-d H:i:s', time() + dbClockOffset($pdo));
}

/** A point $seconds from now, in the database's clock. Negative works too. */
function dbAt(PDO $pdo, int $seconds): string
{
    return date('Y-m-d H:i:s', time() + dbClockOffset($pdo) + $seconds);
}

/** Start of tomorrow plus a few minutes, in the database's clock. */
function dbTomorrowEarly(PDO $pdo, int $pastMidnightSeconds = 300): string
{
    $dbNowTs = time() + dbClockOffset($pdo);
    $midnight = strtotime('tomorrow', $dbNowTs);
    return date('Y-m-d H:i:s', $midnight + $pastMidnightSeconds);
}
