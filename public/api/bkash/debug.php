<?php
/**
 * bKash Debug — shows credential status (masked) for troubleshooting
 * DELETE THIS FILE after fixing the issue
 */
require_once __DIR__ . '/config.php';

header('Content-Type: application/json');

$credentials = getBkashCredentials();

// Also check raw DB data
$rawInfo = array('db_check' => 'skipped');
try {
    $pdo = getDB();
    $stmt = $pdo->prepare("SELECT id, gateway_name, credentials, is_enabled, mode, payment_type, 
        LENGTH(credentials) as cred_length FROM payment_settings WHERE gateway_name = 'bkash' ORDER BY id DESC LIMIT 1");
    $stmt->execute();
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($row) {
        $rawInfo = array(
            'db_check' => 'found',
            'id' => $row['id'],
            'is_enabled' => $row['is_enabled'],
            'mode' => $row['mode'],
            'payment_type' => $row['payment_type'],
            'cred_length' => $row['cred_length'],
            'cred_first_20' => substr($row['credentials'], 0, 20) . '...',
            'cred_is_json' => (json_decode($row['credentials'], true) !== null) ? 'YES_PLAIN_JSON' : 'NO_ENCRYPTED_OR_INVALID',
        );

        // Try decrypt manually
        $decrypted = decryptCredentials($row['credentials']);
        $rawInfo['decrypt_result'] = $decrypted ? 'SUCCESS' : 'FAILED';
        if ($decrypted) {
            $rawInfo['decrypted_keys'] = array_keys($decrypted);
            $rawInfo['decrypted_app_key_len'] = strlen(isset($decrypted['app_key']) ? $decrypted['app_key'] : '');
            $rawInfo['decrypted_app_key_first8'] = substr(isset($decrypted['app_key']) ? $decrypted['app_key'] : '', 0, 8);
        }
    } else {
        $rawInfo = array('db_check' => 'NOT_FOUND', 'message' => 'No bkash row in payment_settings');
    }
} catch (Exception $e) {
    $rawInfo = array('db_check' => 'ERROR', 'message' => $e->getMessage());
}

if (!$credentials) {
    echo json_encode(array(
        'status' => 'NO_CREDENTIALS',
        'message' => 'getBkashCredentials() returned null',
        'raw_db' => $rawInfo,
    ), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}

echo json_encode(array(
    'status' => 'OK',
    'app_key' => substr($credentials['app_key'], 0, 8) . '...',
    'app_key_length' => strlen($credentials['app_key']),
    'app_key_has_spaces' => ($credentials['app_key'] !== trim($credentials['app_key'])) ? 'YES_PROBLEM' : 'NO_CLEAN',
    'app_secret_length' => strlen($credentials['app_secret']),
    'username' => $credentials['username'],
    'password_length' => strlen($credentials['password']),
    'base_url' => $credentials['base_url'],
    'mode' => $credentials['mode'],
    'payment_type' => $credentials['payment_type'],
    'raw_db' => $rawInfo,
), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
