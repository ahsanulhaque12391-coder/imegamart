<?php
/**
 * SMTP & Email Diagnostic Endpoint
 * GET: /api/admin/test-email.php?key=SETUP_KEY&to=your@email.com
 * Tests SMTP connectivity and sends a test email
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/mailer.php';

/**
 * Hardened. This endpoint previously authorised on ?key=SETUP_KEY in the query
 * string — which lands in web-server access logs, browser history and Referer
 * headers — and then echoed the SMTP host, username and sender back in the
 * response. It now requires a real authenticated admin and reports presence
 * only, never configuration values.
 */
requireAdminUser(['admin']);
rateLimit('admin_test_email', 5, 3600);

$to = $_GET['to'] ?? '';
if (!$to || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
    jsonResponse(['error' => 'Provide ?to=your@email.com'], 400);
}

// Gather config info (without exposing passwords)
// Presence booleans only. The host, username and sender are configuration and
// have no business in a diagnostic response.
$config = [
    'smtp_host_set'       => defined('SMTP_HOST') && SMTP_HOST !== '',
    'smtp_user_set'       => defined('SMTP_USER') && SMTP_USER !== '',
    'smtp_pass_set'       => defined('SMTP_PASS') && strlen((string) SMTP_PASS) > 0,
    'smtp_encryption_set' => defined('SMTP_ENCRYPTION') && SMTP_ENCRYPTION !== '',
    'smtp_from_set'       => defined('SMTP_FROM_EMAIL') && SMTP_FROM_EMAIL !== '',
    'php_version'         => phpversion(),
    'openssl_loaded'      => extension_loaded('openssl'),
];

$htmlBody = "<html><body style='font-family: Arial; padding: 20px;'>
    <h2 style='color: #dc2626;'>✅ SMTP Test Successful!</h2>
    <p>If you're reading this, your email configuration is working correctly.</p>
    <p><strong>Sent at:</strong> " . date('Y-m-d H:i:s') . "</p>
    <p><strong>Server:</strong> " . ($config['smtp_host']) . ":" . ($config['smtp_port']) . "</p>
</body></html>";

$fromEmail = defined('SMTP_FROM_EMAIL') ? SMTP_FROM_EMAIL : 'test@localhost';
$fromName = defined('SMTP_FROM_NAME') ? SMTP_FROM_NAME : 'Test';

$sent = sendEmail($to, 'SMTP Test - ' . date('H:i:s'), $htmlBody, $fromEmail, $fromName);

jsonResponse([
    'success' => $sent,
    'message' => $sent ? "Test email sent to {$to}. Check inbox/spam." : "SMTP send failed. Check server logs in private/logs/server.log",
    'config' => $config,
]);
