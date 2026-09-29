<?php
/**
 * Generate a cryptographically random admin entry path.
 *
 *   php bin/generate_admin_path.php
 *
 * Prints a single ADMIN_LOGIN_PATH=... line to paste into the private .env.
 * The value is never written to the repo, a log, MySQL or the storefront — the
 * operator moves it by hand, which is the only way it stays private.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

// 18 bytes of randomness -> 24 url-safe characters. Guessing it is not feasible,
// and it carries no date, brand or version that would make it predictable.
$slug = rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');

// A neutral prefix keeps the URL readable without hinting at what it is.
$path = '/s-' . strtolower($slug);

echo PHP_EOL;
echo "Add this line to your private .env (never to Git or the storefront):" . PHP_EOL . PHP_EOL;
echo "ADMIN_LOGIN_PATH=$path" . PHP_EOL . PHP_EOL;
echo "Then open:  https://YOUR-DOMAIN$path" . PHP_EOL;
echo "Old paths such as /loginto@dmin will return a normal 404." . PHP_EOL . PHP_EOL;
