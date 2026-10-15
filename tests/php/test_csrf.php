<?php
require_once __DIR__ . '/../../public/api/utils/cookies.php';

T::group('csrf: cookie sessions must echo the token on writes');
$token = str_repeat('a', 64);
$saved = [$_COOKIE, $_SERVER];

$_COOKIE[IM_ADMIN_COOKIE] = $token;
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['HTTP_X_CSRF_TOKEN'] = csrfForToken($token);
T::same(true, verifyCsrfForToken($token), 'the derived token is accepted');

$_SERVER['HTTP_X_CSRF_TOKEN'] = csrfForToken(str_repeat('b', 64));
T::same(false, verifyCsrfForToken($token), "another session's token is refused");

unset($_SERVER['HTTP_X_CSRF_TOKEN']);
T::same(false, verifyCsrfForToken($token), 'a write without the header is refused');

$_SERVER['REQUEST_METHOD'] = 'GET';
T::same(true, verifyCsrfForToken($token), 'reads need no token');

$_SERVER['REQUEST_METHOD'] = 'POST';
unset($_COOKIE[IM_ADMIN_COOKIE]);
T::same(true, verifyCsrfForToken($token), 'Bearer clients without the cookie are not CSRF-exposed');

T::same(64, strlen(csrfForToken($token)), 'token is a 64-char hex HMAC');
[$_COOKIE, $_SERVER] = $saved;
