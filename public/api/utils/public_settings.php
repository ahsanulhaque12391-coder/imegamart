<?php
/**
 * What the public may see of a setting. Pure functions (no DB) so they can be
 * unit-tested: `php -r 'require "public_settings.php"; ...'`.
 */

/**
 * Fields that must never leave the server inside a public setting, keyed by
 * setting. Server-side tracking secrets and test codes (tracking_config); the
 * admin entry path and the Google Apps Script URL that can rewrite the order
 * sheet (site_branding). Public Pixel/GTM/GA4 IDs stay — they appear in
 * browser requests anyway.
 */
function settingsSecretFields(): array
{
    return [
        'tracking_config' => ['fbAccessToken', 'tiktokAccessToken', 'ga4ApiSecret', 'metaTestEventCode', 'tiktokTestEventCode'],
        'site_branding' => ['adminPath', 'googleSheetWebhookUrl'],
    ];
}

/** The value of $key as the public may see it: every secret field removed. Used by BOTH GET branches of settings.php. */
function publicSettingValue(string $key, $value)
{
    if (!is_array($value)) return $value;
    foreach (settingsSecretFields()[$key] ?? [] as $field) {
        unset($value[$field]);
    }
    return $value;
}
