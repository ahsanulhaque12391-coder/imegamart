<?php
/**
 * Public Tracking Config endpoint
 * Returns ONLY public pixel/tag IDs — NEVER tokens
 */
require_once __DIR__ . '/config.php';

$pdo = getDB();

// Read tracking_config from settings
$stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
$stmt->execute();
$row = $stmt->fetch();

$config = [];
if ($row) {
    $parsed = json_decode($row['setting_value'], true);
    if (is_array($parsed)) {
        // Only expose public fields — NO tokens
        $config = [
            'fbPixelId'           => $parsed['fbPixelId'] ?? '',
            'fbPixelEnabled'      => !empty($parsed['fbPixelEnabled']),
            'fbDomainVerification'=> $parsed['fbDomainVerification'] ?? '',
            'fbTestEventCode'     => $parsed['fbTestEventCode'] ?? '',
            'gtmId'               => $parsed['gtmId'] ?? '',
            'gtmEnabled'          => !empty($parsed['gtmEnabled']),
            'gtmServerUrl'        => $parsed['gtmServerUrl'] ?? '',
            'ga4Id'               => $parsed['ga4Id'] ?? '',
            'ga4Enabled'          => !empty($parsed['ga4Enabled']),
            'tiktokPixelId'       => $parsed['tiktokPixelId'] ?? '',
            'tiktokPixelEnabled'  => !empty($parsed['tiktokPixelEnabled']),
            'clarityId'           => $parsed['clarityId'] ?? '',
            'clarityEnabled'      => !empty($parsed['clarityEnabled']),
        ];
    }
}

header('Cache-Control: public, max-age=300');
jsonResponse($config);
