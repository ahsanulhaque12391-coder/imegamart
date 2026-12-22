<?php
/**
 * Product videos over HTTP against the local site: products.php validates what
 * an admin saves, serves canonical values, and makes browsers revalidate
 * instead of reusing a pre-save copy (the root cause of "the video does not
 * stay saved"). Local only.
 */

$pmBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');

/** @return array{code:int, headers:array<string,string>, body:mixed, raw:string} */
$pmRequest = static function (string $method, string $url, ?array $json = null, array $headers = []): array {
    $ch = curl_init($url);
    $h = $headers;
    if ($json !== null) {
        $h[] = 'Content-Type: application/json';
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_HTTPHEADER => $h,
    ]);
    if ($json !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    }
    $response = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $headerSize = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    if ($response === false) {
        return ['code' => 0, 'headers' => [], 'body' => null, 'raw' => ''];
    }
    $parsed = [];
    foreach (explode("\r\n", substr($response, 0, $headerSize)) as $line) {
        if (strpos($line, ':') !== false) {
            [$k, $v] = explode(':', $line, 2);
            $parsed[strtolower(trim($k))][] = trim($v);
        }
    }
    $raw = substr($response, $headerSize);
    return ['code' => $code, 'headers' => $parsed, 'body' => json_decode($raw, true), 'raw' => $raw];
};

$probe = $pmRequest('GET', "$pmBase/api/products.php?slug=led-desk-lamp");
if ($probe['code'] !== 200 || empty($probe['body']['data'][0])) {
    T::group('http/media: SKIPPED (no local site with product led-desk-lamp at ' . $pmBase . ')');
    return;
}
['cookie' => $cookie, 'csrf' => $csrf] = testAdminLogin($pmBase);
if ($cookie === '') {
    T::group('http/media: SKIPPED (no local database to sign in with)');
    return;
}

$productId = (int) $probe['body']['data'][0]['id'];
$original = $probe['body']['data'][0]['media'];
$save = static function (array $media, bool $signedIn = true) use ($pmRequest, $pmBase, $productId, $cookie, $csrf): array {
    return $pmRequest('POST', "$pmBase/api/products.php", ['id' => $productId, '_method' => 'PUT', 'media' => $media],
        $signedIn ? ["Cookie: $cookie", "X-CSRF-Token: $csrf"] : []);
};
$read = static function (array $headers = []) use ($pmRequest, $pmBase): array {
    return $pmRequest('GET', "$pmBase/api/products.php?slug=led-desk-lamp", null, $headers);
};

T::group('http/media: an admin save is stored canonically and served back immediately');
$res = $save([['type' => 'youtube', 'url' => 'https://youtu.be/M7lc1UVf-VE?si=tracking', 'thumbnail' => 'https://evil.example/x.jpg']]);
T::same(200, $res['code'], 'the save succeeds');
$after = $read();
T::same([['type' => 'youtube', 'videoId' => 'M7lc1UVf-VE', 'format' => 'video', 'url' => 'https://www.youtube.com/watch?v=M7lc1UVf-VE']],
    $after['body']['data'][0]['media'] ?? null, 'the very next read returns the canonical video');

T::group('http/media: browsers must revalidate product data instead of reusing a stale copy');
T::same('no-cache', $after['headers']['cache-control'][0] ?? '', 'Cache-Control is no-cache (was public, max-age=60)');
$etag = $after['headers']['etag'][0] ?? '';
T::same(true, $etag !== '', 'an ETag validator is sent');
$conditional = $read(["If-None-Match: $etag"]);
T::same(304, $conditional['code'], 'an unchanged product answers 304 Not Modified');
T::same('', $conditional['raw'], 'with no body');

T::group('http/media: unacceptable media is refused and changes nothing');
$hostile = $save([
    ['type' => 'youtube', 'url' => 'https://evil.example/?youtube.com/watch?v=AAAAAAAAAAA'],
    ['type' => 'html', 'url' => '<iframe src=//evil>'],
]);
T::same(422, $hostile['code'], 'a deceptive link or raw HTML is refused with 422');
T::same('media', $hostile['body']['field'] ?? '', 'naming the media field');
T::same(1, preg_match('/\.$/', (string) ($hostile['body']['error'] ?? '')), 'with a full-sentence message');
T::same('M7lc1UVf-VE', $read()['body']['data'][0]['media'][0]['videoId'] ?? null, 'the stored video is untouched');
$anon = $save([], false);
T::same(true, in_array($anon['code'], [401, 403], true), "an anonymous save is refused (got {$anon['code']})");

T::group('http/media: removing the video removes it, and the validator changes');
T::same(200, $save([])['code'], 'saving an empty list succeeds');
$cleared = $read(["If-None-Match: $etag"]);
T::same(200, $cleared['code'], 'the old validator no longer matches, so fresh data is sent');
T::same([], $cleared['body']['data'][0]['media'] ?? null, 'the product has no video');

T::group('http/catalogue: a new product or category is called what the admin typed');
$signedIn = ["Cookie: $cookie", "X-CSRF-Token: $csrf"];
$typed = "Kids' Games & Puzzles";
foreach (['categories', 'products'] as $kind) {
    $new = $pmRequest('POST', "$pmBase/api/$kind.php", ['name' => $typed, 'slug' => 'names-test', 'price' => 10], $signedIn);
    T::same(201, $new['code'], "$kind: it is created");
    $list = $pmRequest('GET', "$pmBase/api/$kind.php" . ($kind === 'products' ? '?slug=names-test' : ''))['body'];
    $names = array_column($list['data'] ?? $list ?? [], 'name', 'slug');
    T::same($typed, $names['names-test'] ?? null, "$kind: the shop shows the name with its & and apostrophe");
    $gone = $pmRequest('POST', "$pmBase/api/$kind.php?id=" . (int) ($new['body']['id'] ?? 0), ['_method' => 'DELETE'], $signedIn);
    T::same(200, $gone['code'], "$kind: and is removed again");
}

// Leave the product as it was found.
$save(is_array($original) ? $original : []);
