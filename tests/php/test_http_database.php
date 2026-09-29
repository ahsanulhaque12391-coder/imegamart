<?php
/**
 * Admin → Database over HTTP on the local site: admin only, repair leaves
 * nothing missing, bad input is refused, and no session token or password
 * hash ever leaves the server. Local only (signs in through dev-login.php).
 */

$dbhBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');

/** @return array{code:int, body:mixed, raw:string, headers:string} */
$dbhReq = static function (string $method, string $url, string $cookie = '', ?array $json = null): array {
    $ch = curl_init($url);
    $headers = $cookie !== '' ? ["Cookie: $cookie"] : [];
    if ($json !== null) {
        $headers[] = 'Content-Type: application/json';
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 60, CURLOPT_HTTPHEADER => $headers,
    ]);
    if ($json !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    }
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $size = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $body = substr($raw, $size);
    return ['code' => $code, 'body' => json_decode($body, true), 'raw' => $body, 'headers' => substr($raw, 0, $size)];
};

$dbhLogin = $dbhReq('POST', "$dbhBase/api/dev-login.php", '', []);
$dbhCookie = preg_match('/^Set-Cookie:\s*(im_admin_token=[^;]+)/mi', $dbhLogin['headers'], $m) ? $m[1] : '';
if ($dbhLogin['code'] !== 200 || $dbhCookie === '') {
    T::group('http/database: SKIPPED (no local site with dev-login)');
    return;
}
$dbhToken = substr($dbhCookie, strlen('im_admin_token='));
$dbhUrl = "$dbhBase/api/admin/database.php";

T::group('http/database: admin session required');
T::same(401, $dbhReq('GET', "$dbhUrl?action=health")['code'], 'no session: 401');
T::same(401, $dbhReq('POST', $dbhUrl, '', ['action' => 'repair'])['code'], 'no session cannot repair');

T::group('http/database: repair leaves nothing missing, and is safe to repeat');
$dbhRepair = $dbhReq('POST', $dbhUrl, $dbhCookie, ['action' => 'repair']);
T::same(200, $dbhRepair['code'], 'repair answers 200');
T::same([], $dbhRepair['body']['data']['errors'] ?? ['no body'], 'with no errors');
$dbhHealth = $dbhReq('GET', "$dbhUrl?action=health", $dbhCookie);
T::same(false, $dbhHealth['body']['data']['needsRepair'] ?? null, 'health then reports nothing missing');
T::ok(($dbhHealth['body']['data']['summary']['expectedTables'] ?? 0) >= 30, 'against the full manifest');
$dbhAuto = $dbhReq('POST', $dbhUrl, $dbhCookie, ['action' => 'autoheal']);
T::same(false, $dbhAuto['body']['data']['repaired'] ?? null, 'the sign-in auto-heal does nothing on a healthy database');
$dbhCheck = $dbhReq('POST', $dbhUrl, $dbhCookie, ['action' => 'check']);
T::same(0, $dbhCheck['body']['data']['problems'] ?? -1, 'CHECK TABLE reports no problem');

T::group('http/database: no token or password hash leaves the server');
$dbhSettings = $dbhReq('GET', "$dbhUrl?" . http_build_query(['action' => 'rows', 'table' => 'site_settings', 'perPage' => 100]), $dbhCookie);
T::same(200, $dbhSettings['code'], 'site_settings can be browsed');
T::ok(strpos($dbhSettings['raw'], $dbhToken) === false, 'but the live session token is not in it');
$dbhProbe = $dbhReq('GET', "$dbhUrl?" . http_build_query(['action' => 'search', 'q' => substr($dbhToken, 0, 16)]), $dbhCookie);
T::same(false, in_array('site_settings', array_column($dbhProbe['body']['data']['results'] ?? [], 'table'), true), 'searching a token prefix does not find its session row');
T::ok(strpos($dbhProbe['raw'], $dbhToken) === false, 'nor echo it');
$dbhAdmins = $dbhReq('GET', "$dbhUrl?" . http_build_query(['action' => 'rows', 'table' => 'admin_users']), $dbhCookie);
$dbhHashes = array_unique(array_column($dbhAdmins['body']['data']['rows'] ?? [], 'password_hash'));
T::same(['•••• hidden'], array_values($dbhHashes), 'every admin password hash is hidden');

T::group('http/database: bad input is refused');
T::same(400, $dbhReq('GET', "$dbhUrl?" . http_build_query(['action' => 'rows', 'table' => 'orders`; DROP TABLE x']), $dbhCookie)['code'], 'an unknown table: 400');
T::same(400, $dbhReq('GET', "$dbhUrl?action=search&q=a", $dbhCookie)['code'], 'a one-letter search: 400');
T::same(400, $dbhReq('GET', "$dbhUrl?action=drop", $dbhCookie)['code'], 'an unknown action: 400');
T::same(400, $dbhReq('GET', "$dbhUrl?action=repair", $dbhCookie)['code'], 'repair over GET: 400');
