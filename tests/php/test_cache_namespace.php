<?php
/**
 * The response cache is per installation. Two copies of the site sharing one
 * temp directory (staging + live, or accounts on a server without per-user
 * /tmp) must never serve each other's cached settings or payment numbers.
 */

require_once __DIR__ . '/../../public/api/middleware/cache.php';

T::group('cache: one namespace per installation');

$cnLive = AppCache::namespaceFor(__DIR__ . '/../../public/api', 'shop_live');
$cnStage = AppCache::namespaceFor(__DIR__ . '/../../public/api', 'shop_stage');
$cnOther = AppCache::namespaceFor(sys_get_temp_dir(), 'shop_live');
T::ok((bool) preg_match('/^[0-9a-f]{12}$/', $cnLive), 'the namespace is a short stable id');
T::same($cnLive, AppCache::namespaceFor(__DIR__ . '/../../public/api', 'shop_live'), 'the same install always gets the same namespace');
T::ok($cnLive !== $cnStage, 'another database on the same code gets its own namespace');
T::ok($cnLive !== $cnOther, 'another install directory gets its own namespace');

$cnCache = cache();
$cnDir = $cnCache->getFileDir();
T::ok(strpos(str_replace('\\', '/', $cnDir), str_replace('\\', '/', sys_get_temp_dir()) . '/app_cache_') === 0, 'file entries live in a per-install directory, not the shared app_cache');

if ($cnCache->getDriver() === 'file') {
    $cnKey = 'settings:all';
    cacheSet($cnKey, ['phone' => 'mine'], 60);
    // Another install's entry for the same key, written where the old code looked.
    @mkdir(sys_get_temp_dir() . '/app_cache', 0700, true);
    file_put_contents(sys_get_temp_dir() . '/app_cache/' . md5('ec_' . $cnKey) . '.cache',
        json_encode(['value' => ['phone' => 'theirs'], 'expires' => time() + 60, 'key' => 'ec_' . $cnKey]));
    T::same(['phone' => 'mine'], cacheGet($cnKey), "a shared-dir entry from another install is never read");
    cacheInvalidate('settings:');
    T::same(null, cacheGet($cnKey), 'invalidating a prefix still clears this install’s entries');
    @unlink(sys_get_temp_dir() . '/app_cache/' . md5('ec_' . $cnKey) . '.cache');
} else {
    T::same(true, true, '(skipped round trip: ' . $cnCache->getDriver() . ' driver)');
}
