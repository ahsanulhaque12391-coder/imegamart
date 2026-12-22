<?php
// Stand-in for public/.htaccess under PHP's own web server.
$root = $_SERVER['DOCUMENT_ROOT'];
$path = (string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$feeds = ['/sitemap.xml' => 'sitemap', '/product-feed.xml' => 'product-feed', '/google-feed.xml' => 'google-feed'];
if (isset($feeds[$path])) {
    chdir("$root/api");
    require "$root/api/$feeds[$path].php";
    return true;
}
if (preg_match('#^/api/(utils|middleware)/#', $path)) {
    http_response_code(403);
    return true;
}
if ($path !== '/' && is_file($root . $path)) {
    return false;
}
if (preg_match('#^/(api|assets|brand|uploads)/#', $path)) {
    http_response_code(404);
    return true;
}
require "$root/boot.php";
return true;
