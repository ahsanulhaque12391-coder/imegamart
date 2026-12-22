<?php
/**
 * Admin Logs API
 * GET: Read recent server logs (Admin only)
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../utils/private_paths.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    jsonResponse(['error' => 'Method not allowed'], 405);
}

requireAdmin(['admin']);

migrateLegacyPrivateFiles();
$logFile = privateLogsDir() . '/server.log';

if (!file_exists($logFile)) {
    jsonResponse(['success' => true, 'logs' => '']);
}

// Read last 500 lines efficiently
$lines = [];
$fp = fopen($logFile, 'r');
if ($fp) {
    // Seek to end and read backwards
    $buffer = '';
    $lineCount = 0;
    $maxLines = 500;
    
    fseek($fp, 0, SEEK_END);
    $pos = ftell($fp);
    
    while ($pos > 0 && $lineCount < $maxLines) {
        $pos--;
        fseek($fp, $pos);
        $char = fgetc($fp);
        
        if ($char === "\n" && $buffer !== '') {
            $lines[] = $buffer;
            $buffer = '';
            $lineCount++;
        } else {
            $buffer = $char . $buffer;
        }
    }
    
    if ($buffer !== '') {
        $lines[] = $buffer;
    }
    
    fclose($fp);
    $lines = array_reverse($lines);
}

jsonResponse([
    'success' => true,
    'logs' => implode("\n", $lines),
    'total_lines' => count($lines),
]);