<?php
/**
 * Simple Server Logger
 * Writes log entries to private/logs/server.log (outside the web root)
 */

require_once __DIR__ . '/private_paths.php';

function serverLog(string $message, string $level = 'INFO'): void {
    migrateLegacyPrivateFiles();
    $logDir = privateLogsDir();

    $logFile = "$logDir/server.log";
    $timestamp = date('Y-m-d H:i:s');
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'CLI';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'N/A';
    $uri = $_SERVER['REQUEST_URI'] ?? 'N/A';

    // One entry per line: a newline in user-derived text (email, URI) must
    // not forge extra log lines.
    $message = str_replace(["\r", "\n"], ' ', $message);
    $uri = str_replace(["\r", "\n"], ' ', (string) $uri);
    $entry = "[$timestamp] [$level] [$ip] [$method $uri] $message" . PHP_EOL;
    
    // Rotate log if > 5MB
    if (file_exists($logFile) && filesize($logFile) > 5 * 1024 * 1024) {
        @rename($logFile, "$logDir/server." . date('Y-m-d-His') . '.log');
        // Keep the newest 5 rotated logs; unbounded rotation filled disks.
        $rotated = glob("$logDir/server.*.log") ?: [];
        sort($rotated);
        foreach (array_slice($rotated, 0, max(0, count($rotated) - 5)) as $old) { @unlink($old); }
    }

    @file_put_contents($logFile, $entry, FILE_APPEND | LOCK_EX);
}

/**
 * Log and return JSON error response
 */
function logAndError(string $message, int $code = 400, string $logLevel = 'WARNING'): void {
    serverLog($message, $logLevel);
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}
