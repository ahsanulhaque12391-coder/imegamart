<?php
/**
 * Simple file-based rate limiter for cPanel hosting
 * Uses /tmp or a writable directory for rate tracking
 */

function rateLimitStorageDir(): string {
    $dir = sys_get_temp_dir() . '/rate_limits';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }

    return $dir;
}

require_once __DIR__ . '/../utils/client_ip.php';

function rateLimitKey($action = 'default', ?string $identifier = null): string {
    // Behind Cloudflare REMOTE_ADDR is the edge, so every visitor would share one bucket.
    $ip = trustedClientIp();
    if ($ip === '') {
        $ip = 'unknown';
    }
    $parts = [trim((string) $action), trim($ip)];
    $normalizedIdentifier = $identifier !== null ? strtolower(trim($identifier)) : '';

    if ($normalizedIdentifier !== '') {
        $parts[] = $normalizedIdentifier;
    }

    return md5(implode('|', $parts));
}

function rateLimitFilePath($action = 'default', ?string $identifier = null): string {
    return rateLimitStorageDir() . '/' . rateLimitKey($action, $identifier) . '.json';
}

function clearRateLimit($action = 'default', ?string $identifier = null): void {
    $file = rateLimitFilePath($action, $identifier);
    if (file_exists($file)) {
        @unlink($file);
    }
}

function rateLimit($action = 'default', $maxAttempts = 30, $windowSeconds = 60, ?string $identifier = null, ?callable $onLimit = null) {
    $file = rateLimitFilePath($action, $identifier);
    $data = array('attempts' => array(), 'blocked_until' => 0);

    if (file_exists($file)) {
        $raw = @file_get_contents($file);
        $decoded = $raw ? json_decode($raw, true) : null;
        if (is_array($decoded)) {
            $data = $decoded;
        }
    }

    if (!isset($data['attempts']) || !is_array($data['attempts'])) {
        $data['attempts'] = array();
    }
    if (!isset($data['blocked_until'])) {
        $data['blocked_until'] = 0;
    }

    if ($data['blocked_until'] > time()) {
        $retryAfter = $data['blocked_until'] - time();
        if ($onLimit) $onLimit();
        http_response_code(429);
        header('Retry-After: ' . $retryAfter);
        echo json_encode(array('success' => false, 'error' => 'Too many requests. Try again later.', 'retry_after' => $retryAfter));
        exit;
    }

    $cutoff = time() - (int) $windowSeconds;
    $filtered = array();
    foreach ($data['attempts'] as $attempt) {
        if ($attempt > $cutoff) {
            $filtered[] = $attempt;
        }
    }
    $data['attempts'] = $filtered;

    if (count($data['attempts']) >= (int) $maxAttempts) {
        $data['blocked_until'] = time() + (int) $windowSeconds;
        @file_put_contents($file, json_encode($data));
        if ($onLimit) $onLimit();
        http_response_code(429);
        header('Retry-After: ' . (int) $windowSeconds);
        echo json_encode(array('success' => false, 'error' => 'Rate limit exceeded. Please wait.', 'retry_after' => (int) $windowSeconds));
        exit;
    }

    $data['attempts'][] = time();
    @file_put_contents($file, json_encode($data));
}
