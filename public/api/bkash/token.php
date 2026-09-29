<?php
/**
 * bKash Token Grant API
 * POST: Generates id_token using bKash grant token API
 * Uses cached token from DB when available
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/config.php';

// Act as an endpoint only when this file is the script that was requested.
// create.php, execute.php and callback.php include it for grantBkashToken()
// and bkashCurlPost(); this block used to run on every include, answering a
// POST with the token and a GET (the bKash callback redirect) with 405 — so
// no payment could ever be created or completed through /api/bkash/.
if (realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        bkashJsonResponse(array('success' => false, 'error' => 'Method not allowed'), 405);
    }

    $credentials = getBkashCredentials();
    if (!$credentials) {
        bkashJsonResponse(array('success' => false, 'error' => 'bKash কনফিগার করা হয়নি। অ্যাডমিন প্যানেলে bKash credentials সেট করুন।'), 400);
    }

    try {
        $token = grantBkashToken($credentials);
        bkashJsonResponse(array('success' => true, 'id_token' => $token));
    } catch (Exception $e) {
        if (function_exists('serverLog')) {
            serverLog('bKash token grant failed: ' . $e->getMessage(), 'ERROR');
        }
        bkashJsonResponse(array('success' => false, 'error' => $e->getMessage()), 500);
    }
}

/**
 * Grant or refresh bKash token with DB caching
 */
function grantBkashToken($credentials) {
    $pdo = getDB();

    // Check cached token
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'bkash_token'");
        $stmt->execute();
        $cached = $stmt->fetchColumn();
        if ($cached) {
            $tokenData = json_decode($cached, true);
            if ($tokenData && isset($tokenData['expires_at']) && $tokenData['expires_at'] > time() + 30) {
                return $tokenData['id_token'];
            }
            // Try refresh
            if (!empty($tokenData['refresh_token'])) {
                try {
                    return refreshBkashToken($credentials, $tokenData['refresh_token']);
                } catch (Exception $e) {
                    // Fall through to new grant
                }
            }
        }
    } catch (PDOException $e) {
        // Fall through
    }

    // Clear any stale cached token before new grant
    try {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = 'bkash_token'")->execute();
    } catch (PDOException $e) {
        // Non-critical
    }

    // Sanitize credentials — trim whitespace, BOM, invisible chars
    $appKey = preg_replace('/[^\x20-\x7E]/', '', trim($credentials['app_key']));
    $appSecret = preg_replace('/[^\x20-\x7E]/', '', trim($credentials['app_secret']));
    $username = preg_replace('/[^\x20-\x7E]/', '', trim($credentials['username']));
    $password = preg_replace('/[^\x20-\x7E]/', '', trim($credentials['password']));

    $baseUrl = rtrim($credentials['base_url'], '/');

    // Validate base URL matches mode
    $mode = isset($credentials['mode']) ? $credentials['mode'] : 'live';
    if ($mode === 'sandbox' && strpos($baseUrl, 'sandbox') === false) {
        $baseUrl = 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
    } elseif ($mode === 'live' && strpos($baseUrl, 'sandbox') !== false) {
        $baseUrl = 'https://tokenized.pay.bka.sh/v1.2.0-beta';
    }

    $url = $baseUrl . '/tokenized/checkout/token/grant';

    if (function_exists('serverLog')) {
        serverLog('bKash token grant: mode=' . $mode
            . ' | url=' . $url
            . ' | app_key_len=' . strlen($appKey)
            . ' | app_key_prefix=' . substr($appKey, 0, 6)
            . ' | app_secret_len=' . strlen($appSecret)
            . ' | username=' . $username
            . ' | password_len=' . strlen($password), 'INFO');
    }

    $body = json_encode(array(
        'app_key' => $appKey,
        'app_secret' => $appSecret,
    ));

    $headers = array(
        'Content-Type: application/json',
        'Accept: application/json',
        'username: ' . $username,
        'password: ' . $password,
    );

    $response = bkashCurlPost($url, $body, $headers);

    if (function_exists('serverLog')) {
        serverLog('bKash token response: ' . json_encode($response), 'INFO');
    }

    if (!empty($response['statusCode']) && $response['statusCode'] !== '0000') {
        $errMsg = isset($response['statusMessage']) ? $response['statusMessage'] : 'Unknown error';
        throw new Exception('bKash Error (' . $response['statusCode'] . '): ' . $errMsg);
    }

    if (empty($response['id_token'])) {
        throw new Exception('bKash Token grant failed — no id_token in response: ' . json_encode($response));
    }

    storeBkashToken($pdo, $response);
    return $response['id_token'];
}

function refreshBkashToken($credentials, $refreshToken) {
    $url = rtrim($credentials['base_url'], '/') . '/tokenized/checkout/token/refresh';
    $body = json_encode(array(
        'app_key' => preg_replace('/[^\x20-\x7E]/', '', trim($credentials['app_key'])),
        'app_secret' => preg_replace('/[^\x20-\x7E]/', '', trim($credentials['app_secret'])),
        'refresh_token' => $refreshToken,
    ));

    $headers = array(
        'Content-Type: application/json',
        'Accept: application/json',
    );

    $response = bkashCurlPost($url, $body, $headers);

    if (empty($response['id_token'])) {
        throw new Exception('bKash Token refresh failed');
    }

    storeBkashToken(getDB(), $response);
    return $response['id_token'];
}

function storeBkashToken($pdo, $response) {
    $tokenData = json_encode(array(
        'id_token' => $response['id_token'],
        'refresh_token' => isset($response['refresh_token']) ? $response['refresh_token'] : '',
        'expires_at' => time() + (isset($response['expires_in']) ? intval($response['expires_in']) : 3600),
    ));

    try {
        $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('bkash_token', ?)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
            ->execute(array($tokenData));
    } catch (PDOException $e) {
        // Non-critical
    }
}

/**
 * cURL POST helper with SSL and error handling
 */
function bkashCurlPost($url, $body, $headers) {
    if (!function_exists('curl_init')) {
        throw new Exception('সার্ভারে cURL এক্সটেনশন নেই। হোস্টিং প্রোভাইডারকে cURL enable করতে বলুন।');
    }

    $ch = curl_init($url);
    curl_setopt_array($ch, array(
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_FOLLOWLOCATION => true,
    ));

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    $errno = curl_errno($ch);
    curl_close($ch);

    if (function_exists('serverLog')) {
        serverLog("bKash API: $url | HTTP $httpCode | errno: $errno | response_len: " . strlen($response), $error ? 'ERROR' : 'INFO');
        if ($error) {
            serverLog("bKash cURL Error: $error", 'ERROR');
        }
    }

    if ($error) {
        if ($errno === 60 || $errno === 77) {
            throw new Exception("bKash SSL Error: সার্ভারে SSL certificate সমস্যা। ($error)");
        }
        throw new Exception("bKash HTTP Error: $error");
    }

    $data = json_decode($response, true);
    if ($data === null && $httpCode >= 400) {
        throw new Exception('bKash API Error (' . $httpCode . '): ' . substr($response, 0, 500));
    }

    return is_array($data) ? $data : array();
}
