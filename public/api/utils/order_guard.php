<?php
/**
 * The authoritative order gate.
 *
 * Runs inside the PHP order endpoint before an order is accepted, payment is
 * initiated, stock is reserved or any notification is scheduled. A forged direct
 * API request reaches exactly the same decision as the browser, because the
 * browser's checks are only a usability aid.
 *
 * What this is NOT: a second fraud system. src/lib/fraudChecker.ts stays an
 * advisory admin-side UI aid, and courier history stays a manual check. This
 * gate only decides whether a submission may become an order.
 */
require_once __DIR__ . '/phone.php';
require_once __DIR__ . '/client_ip.php';
require_once __DIR__ . '/logger.php';
require_once __DIR__ . '/db_time.php';

const GUARD_DECISION_ACCEPT      = 'accept';
const GUARD_DECISION_INVALID     = 'reject_invalid_phone';
const GUARD_DECISION_BLACKLIST   = 'reject_blacklisted';
const GUARD_DECISION_SUSPICIOUS  = 'reject_suspicious_pattern';
const GUARD_DECISION_COOLDOWN    = 'reject_cooldown';
const GUARD_DECISION_REVIEW      = 'needs_review';

/** Admin-tunable, non-secret settings. Stored in site_settings, not .env. */
function guardConfig(PDO $pdo): array
{
    static $cache = null;
    if ($cache !== null) {
        return $cache;
    }

    $defaults = [
        'enabled'               => true,
        'repeated_digit_run'    => 7,
        'sequential_run'        => 7,
        'blocked_numbers'       => [],
        'phone_attempt_limit'   => 5,      // failed submissions ...
        'phone_window_seconds'  => 600,    // ... within 10 minutes ...
        'cooldown_seconds'      => 1800,   // ... trigger a 30 minute cooldown
        'ip_attempt_limit'      => 20,     // IP velocity uses its own, looser threshold
        'ip_window_seconds'     => 600,
        'ip_cooldown_seconds'   => 900,
        'attempt_retention_days' => 30,
    ];

    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'order_guard'");
        $stmt->execute();
        $row = $stmt->fetch();
        if ($row && is_string($row['setting_value'])) {
            $saved = json_decode($row['setting_value'], true);
            if (is_array($saved)) {
                $defaults = array_merge($defaults, $saved);
            }
        }
    } catch (PDOException $e) {
        // Settings table unavailable — defaults are safe and restrictive enough.
    }

    $cache = $defaults;
    return $cache;
}

/** Always the database's clock — see utils/db_time.php for why. */
function guardNow(PDO $pdo): string
{
    return dbNow($pdo);
}

/** Is this phone on the audited allowlist (and not expired)? */
function guardIsAllowlisted(PDO $pdo, string $phone): bool
{
    try {
        $stmt = $pdo->prepare(
            "SELECT id FROM order_guard_list
             WHERE list_type = 'allowlist' AND phone = ?
               AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1"
        );
        $stmt->execute([$phone]);
        return (bool) $stmt->fetch();
    } catch (PDOException $e) {
        return false;
    }
}

/** Is this phone on the confirmed blacklist (and not expired)? */
function guardIsBlacklisted(PDO $pdo, string $phone): bool
{
    try {
        $stmt = $pdo->prepare(
            "SELECT id FROM order_guard_list
             WHERE list_type = 'blacklist' AND phone = ?
               AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1"
        );
        $stmt->execute([$phone]);
        return (bool) $stmt->fetch();
    } catch (PDOException $e) {
        return false;
    }
}

/**
 * Record one failed/blocked attempt and return the row's current state.
 * Counters are per (scope, value, reason) so a phone typo does not consume the
 * blacklist budget, and vice versa.
 */
function guardRecordAttempt(PDO $pdo, string $scope, string $scopeValue, string $reason, ?string $ip = null): array
{
    $scopeValue = substr(trim($scopeValue), 0, 128);
    if ($scopeValue === '') {
        return ['attempt_count' => 0, 'blocked_until' => null];
    }

    $now = guardNow($pdo);
    try {
        $stmt = $pdo->prepare(
            "INSERT INTO order_guard_attempts
                (scope, scope_value, reason_code, attempt_count, first_attempt_at, last_attempt_at, last_ip)
             VALUES (?, ?, ?, 1, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                attempt_count = attempt_count + 1,
                last_attempt_at = VALUES(last_attempt_at),
                last_ip = VALUES(last_ip)"
        );
        $stmt->execute([$scope, $scopeValue, $reason, $now, $now, $ip !== null ? substr($ip, 0, 45) : null]);

        $read = $pdo->prepare(
            "SELECT attempt_count, first_attempt_at, last_attempt_at, blocked_until
             FROM order_guard_attempts WHERE scope = ? AND scope_value = ? AND reason_code = ?"
        );
        $read->execute([$scope, $scopeValue, $reason]);
        $row = $read->fetch();
        return $row ?: ['attempt_count' => 1, 'blocked_until' => null];
    } catch (PDOException $e) {
        serverLog('Guard attempt record failed: ' . $e->getMessage(), 'WARN');
        return ['attempt_count' => 0, 'blocked_until' => null];
    }
}

/** Reset the sliding window when the previous one has fully elapsed. */
function guardRollWindow(PDO $pdo, string $scope, string $scopeValue, string $reason, int $windowSeconds): void
{
    // NOTE: `INTERVAL ? SECOND` binds as a string and MySQL evaluates it as
    // INTERVAL 0 under native prepared statements, which silently reset the
    // window on every attempt. The bound value is always our own integer
    // config, so cast it hard and interpolate.
    $seconds = max(1, (int) $windowSeconds);
    try {
        $stmt = $pdo->prepare(
            "UPDATE order_guard_attempts
                SET attempt_count = 1, first_attempt_at = last_attempt_at
              WHERE scope = ? AND scope_value = ? AND reason_code = ?
                AND (blocked_until IS NULL OR blocked_until <= NOW())
                AND first_attempt_at < (NOW() - INTERVAL $seconds SECOND)"
        );
        $stmt->execute([$scope, $scopeValue, $reason]);
    } catch (PDOException $e) {
        /* non-fatal */
    }
}

/** Apply a temporary, proportionate cooldown. */
function guardApplyCooldown(PDO $pdo, string $scope, string $scopeValue, string $reason, int $seconds): void
{
    $safeSeconds = max(1, (int) $seconds);   // see guardRollWindow() on INTERVAL
    try {
        $stmt = $pdo->prepare(
            "UPDATE order_guard_attempts
                SET blocked_until = (NOW() + INTERVAL $safeSeconds SECOND)
              WHERE scope = ? AND scope_value = ? AND reason_code = ?"
        );
        $stmt->execute([$scope, $scopeValue, $reason]);
    } catch (PDOException $e) {
        /* non-fatal */
    }
}

/** Seconds remaining on an active cooldown for this scope, or 0. */
function guardActiveCooldown(PDO $pdo, string $scope, string $scopeValue): int
{
    $scopeValue = substr(trim($scopeValue), 0, 128);
    if ($scopeValue === '') {
        return 0;
    }
    try {
        $stmt = $pdo->prepare(
            "SELECT MAX(TIMESTAMPDIFF(SECOND, NOW(), blocked_until)) AS remaining
               FROM order_guard_attempts
              WHERE scope = ? AND scope_value = ? AND blocked_until > NOW()"
        );
        $stmt->execute([$scope, $scopeValue]);
        $row = $stmt->fetch();
        return max(0, (int) ($row['remaining'] ?? 0));
    } catch (PDOException $e) {
        return 0;
    }
}

/**
 * Decide what to do with a submission.
 *
 * @param array $input  ['phone' => raw, 'sessionId' => string|null, 'behaviourReview' => bool]
 * @return array{decision:string, message:string, phone:string, msisdn:string,
 *               reason:string, field:string, retryAfter:int}
 */
function guardEvaluateOrder(PDO $pdo, array $input): array
{
    $config = guardConfig($pdo);
    $ip = trustedClientIpLabel();
    $sessionId = substr(trim((string) ($input['sessionId'] ?? '')), 0, 64);

    $result = [
        'decision'   => GUARD_DECISION_ACCEPT,
        'message'    => '',
        'phone'      => '',
        'msisdn'     => '',
        'reason'     => '',
        'field'      => '',
        'retryAfter' => 0,
    ];

    if (empty($config['enabled'])) {
        // Even with the gate disabled, structural validation is not optional.
        $canonical = bdPhoneCanonicalize((string) ($input['phone'] ?? ''));
        if (!$canonical['ok']) {
            return array_merge($result, [
                'decision' => GUARD_DECISION_INVALID,
                'message'  => bdPhoneFormatMessage(),
                'reason'   => $canonical['reason'],
                'field'    => 'phone',
            ]);
        }
        return array_merge($result, ['phone' => $canonical['local'], 'msisdn' => $canonical['msisdn']]);
    }

    // ── 1. Structural validation ──────────────────────────────────────────
    $canonical = bdPhoneCanonicalize((string) ($input['phone'] ?? ''));
    if (!$canonical['ok']) {
        // Count against the session/IP, never against a phone we could not parse.
        if ($sessionId !== '') {
            guardRollWindow($pdo, 'session', $sessionId, 'invalid_phone', (int) $config['phone_window_seconds']);
            $state = guardRecordAttempt($pdo, 'session', $sessionId, 'invalid_phone', $ip);
            if ((int) $state['attempt_count'] >= (int) $config['phone_attempt_limit']) {
                guardApplyCooldown($pdo, 'session', $sessionId, 'invalid_phone', (int) $config['cooldown_seconds']);
            }
        }
        if ($ip !== '') {
            guardRollWindow($pdo, 'ip', $ip, 'invalid_phone', (int) $config['ip_window_seconds']);
            $ipState = guardRecordAttempt($pdo, 'ip', $ip, 'invalid_phone', $ip);
            if ((int) $ipState['attempt_count'] >= (int) $config['ip_attempt_limit']) {
                guardApplyCooldown($pdo, 'ip', $ip, 'invalid_phone', (int) $config['ip_cooldown_seconds']);
            }
        }
        return array_merge($result, [
            'decision' => GUARD_DECISION_INVALID,
            'message'  => bdPhoneFormatMessage(),
            'reason'   => $canonical['reason'],
            'field'    => 'phone',
        ]);
    }

    $phone = $canonical['local'];
    $result['phone'] = $phone;
    $result['msisdn'] = $canonical['msisdn'];

    // ── 2. Active cooldown from earlier abuse ─────────────────────────────
    foreach ([['phone', $phone], ['session', $sessionId], ['ip', $ip]] as [$scope, $value]) {
        if ($value === '') {
            continue;
        }
        $remaining = guardActiveCooldown($pdo, $scope, $value);
        if ($remaining > 0) {
            return array_merge($result, [
                'decision'   => GUARD_DECISION_COOLDOWN,
                'message'    => 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন অথবা সহায়তার জন্য যোগাযোগ করুন।',
                'reason'     => 'cooldown_' . $scope,
                'field'      => 'phone',
                'retryAfter' => $remaining,
            ]);
        }
    }

    // ── 3. Confirmed blacklist ────────────────────────────────────────────
    if (guardIsBlacklisted($pdo, $phone)) {
        guardRecordAttempt($pdo, 'phone', $phone, 'blacklisted', $ip);
        return array_merge($result, [
            'decision' => GUARD_DECISION_BLACKLIST,
            // Deliberately the same wording as the pattern case: the public
            // response must not reveal blacklist membership or its reason.
            'message'  => bdPhoneSuspiciousMessage(),
            'reason'   => 'blacklisted',
            'field'    => 'phone',
        ]);
    }

    // ── 4. Format-valid but structurally suspicious ───────────────────────
    // An audited allowlist entry lets a genuine pattern-matching number through,
    // and never bypasses steps 1-3 or any pricing/stock/payment check.
    if (!guardIsAllowlisted($pdo, $phone)) {
        $pattern = bdPhoneSuspiciousPattern($phone, $config);
        if ($pattern !== '') {
            guardRollWindow($pdo, 'phone', $phone, 'suspicious_pattern', (int) $config['phone_window_seconds']);
            $state = guardRecordAttempt($pdo, 'phone', $phone, 'suspicious_pattern', $ip);
            if ((int) $state['attempt_count'] >= (int) $config['phone_attempt_limit']) {
                guardApplyCooldown($pdo, 'phone', $phone, 'suspicious_pattern', (int) $config['cooldown_seconds']);
            }
            return array_merge($result, [
                'decision' => GUARD_DECISION_SUSPICIOUS,
                'message'  => bdPhoneSuspiciousMessage(),
                'reason'   => $pattern,
                'field'    => 'phone',
            ]);
        }
    }

    // ── 5. Behavioural suspicion after the phone itself checked out ───────
    if (!empty($input['behaviourReview'])) {
        return array_merge($result, [
            'decision' => GUARD_DECISION_REVIEW,
            'message'  => 'আপনার অনুরোধটি যাচাইয়ের জন্য রাখা হয়েছে। আমরা শীঘ্রই যোগাযোগ করবো।',
            'reason'   => (string) ($input['behaviourReason'] ?? 'behaviour'),
            'field'    => '',
        ]);
    }

    return $result;
}

/** Audit an admin guard action. */
function guardAudit(PDO $pdo, ?int $adminId, string $action, string $target, string $details = ''): void
{
    try {
        $stmt = $pdo->prepare(
            "INSERT INTO order_guard_audit (admin_id, action, target, details) VALUES (?, ?, ?, ?)"
        );
        $stmt->execute([$adminId, substr($action, 0, 40), substr($target, 0, 128), substr($details, 0, 500)]);
    } catch (PDOException $e) {
        serverLog('Guard audit write failed: ' . $e->getMessage(), 'WARN');
    }
}

/** Delete attempt/IP rows past the configured retention window. */
function guardPurgeOldAttempts(PDO $pdo): int
{
    $config = guardConfig($pdo);
    $days = max(1, (int) $config['attempt_retention_days']);
    try {
        // Same INTERVAL caveat as guardRollWindow(): a bound parameter here
        // would evaluate as INTERVAL 0 DAY and purge every row regardless of age.
        $stmt = $pdo->prepare(
            "DELETE FROM order_guard_attempts
              WHERE last_attempt_at < (NOW() - INTERVAL $days DAY)
                AND (blocked_until IS NULL OR blocked_until <= NOW())"
        );
        $stmt->execute();
        return $stmt->rowCount();
    } catch (PDOException $e) {
        return 0;
    }
}
