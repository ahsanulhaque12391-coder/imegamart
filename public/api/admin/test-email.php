<?php
/**
 * SMTP & Email Diagnostic Endpoint
 * GET: /api/admin/test-email.php?key=SETUP_KEY&to=your@email.com
 * Tests SMTP connectivity and sends a test email
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/mailer.php';

$providedKey = $_GET['key'] ?? '';
$requiredKey = defined('SETUP_KEY') ? SETUP_KEY : '';

if (!$requiredKey || $providedKey !== $requiredKey) {
    jsonResponse(['error' => 'Invalid setup key'], 403);
}

$to = $_GET['to'] ?? '';
if (!$to || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
    jsonResponse(['error' => 'Provide ?to=your@email.com'], 400);
}

// Gather config info (without exposing passwords)
$config = [
    'smtp_host' => defined('SMTP_HOST') ? SMTP_HOST : 'NOT SET',
    'smtp_port' => defined('SMTP_PORT') ? SMTP_PORT : 'NOT SET',
    'smtp_user' => defined('SMTP_USER') ? SMTP_USER : 'NOT SET',
    'smtp_pass' => defined('SMTP_PASS') ? (strlen(SMTP_PASS) > 0 ? '***SET***' : 'EMPTY') : 'NOT SET',
    'smtp_encryption' => defined('SMTP_ENCRYPTION') ? SMTP_ENCRYPTION : 'NOT SET',
    'smtp_from_email' => defined('SMTP_FROM_EMAIL') ? SMTP_FROM_EMAIL : 'NOT SET',
    'smtp_from_name' => defined('SMTP_FROM_NAME') ? SMTP_FROM_NAME : 'NOT SET',
    'site_domain' => defined('SITE_DOMAIN') ? SITE_DOMAIN : 'NOT SET',
    'php_version' => phpversion(),
    'openssl_loaded' => extension_loaded('openssl') ? 'YES' : 'NO',
    'allow_url_fopen' => ini_get('allow_url_fopen') ? 'YES' : 'NO',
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
    'message' => $sent ? "Test email sent to {$to}. Check inbox/spam." : "SMTP send failed. Check server logs at /logs/server.log",
    'config' => $config,
]);
