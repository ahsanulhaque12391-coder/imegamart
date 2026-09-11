<?php
/**
 * Simple Server Logger
 * Writes log entries to /logs/server.log
 */

function serverLog(string $message, string $level = 'INFO'): void {
    $logDir = __DIR__ . '/../../logs';
    if (!is_dir($logDir)) {
        @mkdir($logDir, 0755, true);
        // Create .htaccess to prevent web access to logs
        @file_put_contents("$logDir/.htaccess", "Order allow,deny\nDeny from all\n");
    }

    $logFile = "$logDir/server.log";
    $timestamp = date('Y-m-d H:i:s');
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'CLI';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'N/A';
    $uri = $_SERVER['REQUEST_URI'] ?? 'N/A';

    $entry = "[$timestamp] [$level] [$ip] [$method $uri] $message" . PHP_EOL;
    
    // Rotate log if > 5MB
    if (file_exists($logFile) && filesize($logFile) > 5 * 1024 * 1024) {
        @rename($logFile, "$logDir/server." . date('Y-m-d-His') . '.log');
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
