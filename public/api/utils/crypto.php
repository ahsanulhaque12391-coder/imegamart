<?php
/**
 * AES-256-CBC Encryption Utility for Payment Credentials
 * 
 * Uses a key derived from DB_PASS + DB_NAME via SHA-256.
 * This ensures the encryption key is unique per installation
 * and never stored separately.
 * 
 * PHP 7.4 compatible.
 */

define('CRYPTO_CIPHER', 'aes-256-cbc');
define('CRYPTO_HMAC_ALGO', 'sha256');

/**
 * Derive a 32-byte encryption key from server-specific constants.
 * Uses DB credentials as key material so no separate secret file is needed.
 */
function getEncryptionKey(): string {
    $material = (defined('DB_PASS') ? DB_PASS : 'fallback') . ':' . (defined('DB_NAME') ? DB_NAME : 'db') . ':payment_credentials';
    return hash('sha256', $material, true); // 32 bytes
}

/**
 * Encrypt a plaintext string using AES-256-CBC with HMAC authentication.
 * Returns base64-encoded: iv + hmac + ciphertext
 */
function encryptData(string $plaintext): string {
    $key = getEncryptionKey();
    $ivLength = openssl_cipher_iv_length(CRYPTO_CIPHER);
    $iv = openssl_random_pseudo_bytes($ivLength);

    $ciphertext = openssl_encrypt($plaintext, CRYPTO_CIPHER, $key, OPENSSL_RAW_DATA, $iv);
    if ($ciphertext === false) {
        throw new RuntimeException('Encryption failed');
    }

    // HMAC for authentication (encrypt-then-MAC)
    $hmac = hash_hmac(CRYPTO_HMAC_ALGO, $iv . $ciphertext, $key, true);

    // Format: base64( iv + hmac + ciphertext )
    return base64_encode($iv . $hmac . $ciphertext);
}

/**
 * Decrypt a base64-encoded encrypted string.
 * Verifies HMAC before decryption to prevent tampering.
 * Returns null on failure (invalid data, tampered, wrong key).
 */
function decryptData(string $encoded): ?string {
    $key = getEncryptionKey();
    $data = base64_decode($encoded, true);
    if ($data === false) {
        return null;
    }

    $ivLength = openssl_cipher_iv_length(CRYPTO_CIPHER);
    $hmacLength = 32; // SHA-256 produces 32 bytes

    $minLength = $ivLength + $hmacLength + 1;
    if (strlen($data) < $minLength) {
        return null;
    }

    $iv = substr($data, 0, $ivLength);
    $hmac = substr($data, $ivLength, $hmacLength);
    $ciphertext = substr($data, $ivLength + $hmacLength);

    // Verify HMAC first (constant-time comparison)
    $expectedHmac = hash_hmac(CRYPTO_HMAC_ALGO, $iv . $ciphertext, $key, true);
    if (!hash_equals($expectedHmac, $hmac)) {
        return null; // Tampered or wrong key
    }

    $plaintext = openssl_decrypt($ciphertext, CRYPTO_CIPHER, $key, OPENSSL_RAW_DATA, $iv);
    if ($plaintext === false) {
        return null;
    }

    return $plaintext;
}

/**
 * Encrypt an associative array as JSON, then AES-256.
 */
function encryptCredentials(array $credentials): string {
    $json = json_encode($credentials, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        throw new RuntimeException('JSON encode failed');
    }
    return encryptData($json);
}

/**
 * Decrypt credentials string back to array.
 * Handles both encrypted and legacy plaintext JSON gracefully.
 */
function decryptCredentials(string $stored): ?array {
    // First try decryption (new encrypted format)
    $decrypted = decryptData($stored);
    if ($decrypted !== null) {
        $parsed = json_decode($decrypted, true);
        if (is_array($parsed)) {
            return $parsed;
        }
    }

    // Fallback: try parsing as plain JSON (legacy unencrypted data)
    $parsed = json_decode($stored, true);
    if (is_array($parsed)) {
        return $parsed;
    }

    return null;
}
