<?php
/** Secret handling, trusted-proxy IP evidence, and SMS message rendering. */

require_once __DIR__ . '/../../public/api/utils/env.php';
require_once __DIR__ . '/../../public/api/utils/client_ip.php';
require_once __DIR__ . '/../../public/api/sms/SmsProvider.php';

T::group('env: the parser reads values without exporting them anywhere');

$tmp = sys_get_temp_dir() . '/imegamart_env_test_' . bin2hex(random_bytes(4)) . '.env';
file_put_contents($tmp, <<<ENV
# a comment
MIM_SMS_USERNAME=test@example.com
MIM_SMS_API_KEY="quoted-secret-value"
MIM_SMS_SENDER='8809600000000'
export MIM_SMS_TIMEOUT=25
EMPTY_VALUE=
not a valid line
ENV);

$parsed = envParseFile($tmp);
T::same('test@example.com', $parsed['MIM_SMS_USERNAME'] ?? null, 'plain value');
T::same('quoted-secret-value', $parsed['MIM_SMS_API_KEY'] ?? null, 'double quotes are stripped');
T::same('8809600000000', $parsed['MIM_SMS_SENDER'] ?? null, 'single quotes are stripped');
T::same('25', $parsed['MIM_SMS_TIMEOUT'] ?? null, '"export " prefix tolerated');
T::same(false, array_key_exists('not a valid line', $parsed), 'malformed lines are ignored');
T::same('', $parsed['EMPTY_VALUE'] ?? null, 'an empty value stays empty');

// The whole point: a parsed secret must not leak into the process environment,
// where phpinfo(), $_SERVER dumps or a subprocess could pick it up.
T::same(false, getenv('MIM_SMS_API_KEY') !== false, 'API key is NOT exported to getenv()');
T::same(false, isset($_ENV['MIM_SMS_API_KEY']), 'API key is NOT placed in $_ENV');
T::same(false, isset($_SERVER['MIM_SMS_API_KEY']), 'API key is NOT placed in $_SERVER');
@unlink($tmp);

T::group('env: presence reporting exposes booleans, never values');
$presence = envPresence(['MIM_SMS_USERNAME', 'MIM_SMS_API_KEY']);
foreach ($presence as $key => $value) {
    T::same(true, is_bool($value), "$key presence is a boolean");
}

T::group('ip: a client cannot forge its own source address');

$_SERVER['REMOTE_ADDR'] = '203.0.113.9';
$_SERVER['HTTP_X_FORWARDED_FOR'] = '1.2.3.4';
// No TRUSTED_PROXIES configured, so the header must be ignored entirely.
T::same('203.0.113.9', trustedClientIp(), 'X-Forwarded-For from an untrusted peer is ignored');

T::group('ip: CIDR matching handles IPv4 and IPv6 correctly');
T::same(true, ipMatchesCidr('192.168.1.55', '192.168.1.0/24'), 'IPv4 inside /24');
T::same(false, ipMatchesCidr('192.168.2.55', '192.168.1.0/24'), 'IPv4 outside /24');
T::same(true, ipMatchesCidr('192.168.1.55', '192.168.1.55'), 'exact IPv4 match');
T::same(true, ipMatchesCidr('10.0.0.1', '10.0.0.0/8'), 'IPv4 inside /8');
T::same(false, ipMatchesCidr('11.0.0.1', '10.0.0.0/8'), 'IPv4 outside /8');
T::same(true, ipMatchesCidr('2400:cb00::1', '2400:cb00::/32'), 'IPv6 inside /32');
T::same(false, ipMatchesCidr('2401:cb00::1', '2400:cb00::/32'), 'IPv6 outside /32');
T::same(false, ipMatchesCidr('192.168.1.55', '2400:cb00::/32'), 'IPv4 never matches an IPv6 range');
T::same(false, ipMatchesCidr('not-an-ip', '192.168.1.0/24'), 'garbage input never matches');
T::same(false, ipMatchesCidr('192.168.1.55', '192.168.1.0/999'), 'an impossible mask never matches');

T::group('sms: segment estimation reflects what the provider bills');

$bangla = smsEstimateSegments('আপনার অর্ডার পেয়েছি');
T::same('UCS2', $bangla['encoding'], 'Bangla text is UCS-2');
T::same(1, $bangla['segments'], 'a short Bangla message is one segment');

$ascii = smsEstimateSegments('Order received');
T::same('GSM7', $ascii['encoding'], 'plain ASCII is GSM-7');

$longAscii = smsEstimateSegments(str_repeat('a', 161));
T::same(2, $longAscii['segments'], '161 GSM-7 characters need two segments');
T::same(1, smsEstimateSegments(str_repeat('a', 160))['segments'], '160 GSM-7 characters fit one segment');
T::same(1, smsEstimateSegments(str_repeat('অ', 70))['segments'], '70 UCS-2 characters fit one segment');
T::same(2, smsEstimateSegments(str_repeat('অ', 71))['segments'], '71 UCS-2 characters need two segments');

T::group('sms: the mock provider never opens a socket and records what it sent');
MockSmsProvider::$sent = [];
$mock = new MockSmsProvider();
$result = $mock->send('8801712345670', 'I Mega Mart: test');
T::same('provider_accepted', $result->status, 'mock accepts');
T::same(1, count(MockSmsProvider::$sent), 'mock recorded one message');
T::same('8801712345670', MockSmsProvider::$sent[0]['msisdn'], 'recipient recorded');

T::same('unknown', (new MockSmsProvider('unknown'))->send('8801712345670', 'x')->status,
    'mock can simulate an uncertain result');
T::same('retryable', (new MockSmsProvider('retryable'))->send('8801712345670', 'x')->status,
    'mock can simulate a transient failure');
T::same('failed', (new MockSmsProvider('fail'))->send('8801712345670', 'x')->status,
    'mock can simulate a permanent failure');

T::group('sms: a non-HTTPS provider base URL is refused');
$provider = new MimSmsProvider('u', 'k', 's', 'http://evil.example.com');
$reflected = new ReflectionClass($provider);
$baseUrl = $reflected->getProperty('baseUrl');
$baseUrl->setAccessible(true);
T::same('https://api.mimsms.com', $baseUrl->getValue($provider),
    'an http:// override falls back to the official HTTPS endpoint');

T::group('sms: credentials are redacted from diagnostics');
$provider2 = new MimSmsProvider('secret@example.com', 'SUPERSECRETKEY', '880960');
$redact = $reflected->getMethod('redact');
$redact->setAccessible(true);
$text = $redact->invoke($provider2, 'failed for secret@example.com using SUPERSECRETKEY');
T::same(false, strpos($text, 'SUPERSECRETKEY') !== false, 'API key is removed from diagnostics');
T::same(false, strpos($text, 'secret@example.com') !== false, 'username is removed from diagnostics');

T::group('safety: the test process can never resolve live credentials');
// If this ever fails, a test run could contact the real SMS provider.
T::same(null, envGet('MIM_SMS_API_KEY'), 'no API key is visible to the test process');
T::same(null, envSourcePath(), 'no .env file was loaded by the test process');
