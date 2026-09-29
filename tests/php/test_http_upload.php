<?php
/**
 * The admin image upload endpoint over HTTP against the LOCAL site: uploads are
 * kept exactly as sent (never cropped or lossily re-encoded), the extension
 * follows the detected content, and the response states truthfully whether a
 * lossless WebP copy could be made on this server. Synthetic images only; the
 * uploaded files are deleted afterwards.
 */

$upBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
$upRoot = rtrim(getenv('TEST_SITE_ROOT') ?: 'D:/test/sites/imegamart', '/');
if (!preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $upBase) || !is_dir("$upRoot/api")) {
    T::group('http/upload: SKIPPED (local site only)');
    return;
}

/** A small valid PNG (5x3, opaque colours) built without GD. */
$upPng = static function (): string {
    $raw = '';
    for ($y = 0; $y < 3; $y++) {
        $raw .= "\x00";
        for ($x = 0; $x < 5; $x++) {
            $raw .= chr(40 * $x) . chr(60 * $y) . chr(200);
        }
    }
    $chunk = static fn (string $type, string $data): string => pack('N', strlen($data)) . $type . $data . pack('N', crc32($type . $data));
    return "\x89PNG\r\n\x1a\n" . $chunk('IHDR', pack('NN', 5, 3) . "\x08\x02\x00\x00\x00") . $chunk('IDAT', gzcompress($raw)) . $chunk('IEND', '');
};

$upPost = static function (string $name, string $bytes, string $cookie = '') use ($upBase): array {
    $tmp = tempnam(sys_get_temp_dir(), 'upl');
    file_put_contents($tmp, $bytes);
    $ch = curl_init($upBase . '/api/upload.php');
    $opts = [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
        CURLOPT_POSTFIELDS => ['image' => new CURLFile($tmp, 'image/png', $name)]];
    if ($cookie !== '') {
        $opts[CURLOPT_COOKIE] = $cookie;
    }
    curl_setopt_array($ch, $opts);
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    @unlink($tmp);
    return ['code' => $code, 'body' => json_decode($raw, true)];
};

T::group('http/upload: authentication');
T::same(401, $upPost('a.png', $upPng())['code'], 'an upload without an admin session is refused');

$ch = curl_init($upBase . '/api/dev-login.php');
curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_POSTFIELDS => '{}',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_TIMEOUT => 20]);
$loginRaw = (string) curl_exec($ch);
curl_close($ch);
$upCookie = preg_match('/^Set-Cookie:\s*im_admin_token=([^;\r\n]+)/mi', $loginRaw, $m) ? 'im_admin_token=' . $m[1] : '';
if ($upCookie === '') {
    T::group('http/upload: SKIPPED (dev login unavailable on this site)');
    return;
}

T::group('http/upload: kept as sent, extension from content, honest conversion status');
$png = $upPng();
$res = $upPost('photo.png', $png, $upCookie);
$body = $res['body'] ?? [];
$url = (string) ($body['url'] ?? '');
$file = (string) ($body['filename'] ?? '');
T::same([200, true], [$res['code'], $body['success'] ?? null], 'an admin upload succeeds');
T::ok(preg_match('#^/uploads/products/\d{8}_\d{6}_[0-9a-f]{8}\.png(\?|$)#', $url) === 1, 'the file is stored under uploads/products with a random name');
$disk = "$upRoot/uploads/products/$file";
T::same(sha1($png), is_file($disk) ? sha1_file($disk) : 'missing', 'the stored file is byte-identical to the upload (not cropped or re-encoded)');
$dims = is_file($disk) ? getimagesize($disk) : [0, 0];
T::same([5, 3], [$dims[0] ?? 0, $dims[1] ?? 0], 'its dimensions are unchanged (no 4:5 crop)');
if (($body['webpSupport'] ?? false) === true) {
    T::same('converted', $body['conversion']['status'] ?? null, 'with a lossless encoder the copy is made');
    T::ok(strpos($url, '?iw=5&ih=3') !== false && is_file("$upRoot/uploads/products/" . pathinfo($file, PATHINFO_FILENAME) . '.ll.webp'),
        'the URL describes it and the lossless file exists');
} else {
    T::same(['skipped', 'encoder_unavailable', false], [$body['conversion']['status'] ?? null, $body['conversion']['reason'] ?? null, $body['optimized'] ?? null],
        'without an encoder the upload still works and says no conversion happened');
}

$disguised = $upPost('shell.php', $png, $upCookie);
$dFile = (string) ($disguised['body']['filename'] ?? '');
T::ok(($disguised['body']['success'] ?? false) === true && substr($dFile, -4) === '.png', 'a PNG named .php is stored as .png (the extension follows the content)');

// Clean up the synthetic uploads and anything generated next to them.
foreach ([$file, $dFile] as $f) {
    if ($f === '') {
        continue;
    }
    $stem = pathinfo($f, PATHINFO_FILENAME);
    foreach (glob("$upRoot/uploads/products/$stem*") ?: [] as $p) {
        @unlink($p);
    }
}
