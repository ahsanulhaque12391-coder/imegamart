<?php
/**
 * Product videos: the server is the authority on what is stored. Real URL
 * parsing, a host allowlist, validated IDs, canonical server-built values, and
 * legacy rows cleaned when served. Mirrors src/test/youtube.test.ts.
 */

require_once __DIR__ . '/../../public/api/utils/product_media.php';

$ytId = 'M7lc1UVf-VE';

T::group('media: every supported YouTube link shape yields the validated ID');
foreach ([
    "https://www.youtube.com/watch?v=$ytId",
    "https://youtube.com/watch?v=$ytId&t=42s",
    "https://www.youtube.com/watch?si=abc123&v=$ytId",
    "https://m.youtube.com/watch?v=$ytId",
    "https://music.youtube.com/watch?v=$ytId",
    "http://www.youtube.com/watch?v=$ytId",
    "www.youtube.com/watch?v=$ytId",
    "https://youtu.be/$ytId",
    "https://youtu.be/$ytId?si=xyz&t=5",
    "youtu.be/$ytId",
    "https://www.youtube.com/embed/$ytId",
    "https://www.youtube-nocookie.com/embed/$ytId?rel=0",
    "https://www.youtube.com/live/$ytId",
    "https://www.youtube.com/live/$ytId?feature=share",
    "https://www.youtube.com/v/$ytId",
    "  https://www.youtube.com/watch?v=$ytId  ",
] as $url) {
    T::same(['id' => $ytId, 'format' => 'video'], productMediaYouTube($url), "accepted: $url");
}
T::same(['id' => $ytId, 'format' => 'short'], productMediaYouTube("https://www.youtube.com/shorts/$ytId"), 'Shorts are recognised as portrait');

T::group('media: deceptive, malformed and non-YouTube input is rejected');
foreach ([
    "https://evil.example/?youtube.com/watch?v=$ytId",
    "https://youtube.com.evil.example/watch?v=$ytId",
    "https://evilyoutube.com/watch?v=$ytId",
    "https://www.youtube.com@evil.example/watch?v=$ytId",
    "https://evil.example\\@www.youtube.com/watch?v=$ytId",
    "https://www.youtube.com:8443/watch?v=$ytId",
    "javascript:alert(1)//youtube.com/watch?v=$ytId",
    "data:text/html,<iframe src=https://www.youtube.com/embed/$ytId>",
    "<iframe src=\"https://www.youtube.com/embed/$ytId\"></iframe>",
    "ftp://www.youtube.com/watch?v=$ytId",
    'https://www.youtube.com/watch?v=short',
    "https://www.youtube.com/watch?v={$ytId}X",
    'https://www.youtube.com/watch?v=M7lc1UVf-V!',
    "https://www.youtube.com/watch?v[]=$ytId",
    'https://www.youtube.com/watch',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/@channel',
    "https://www.youtube.com/embed/$ytId/extra",
    'https://youtu.be/',
    "https://www.youtube-nocookie.com/watch?v=$ytId",
    "https://xn--yutube-wqf.com/watch?v=$ytId",
    '',
] as $bad) {
    T::same(null, productMediaYouTube($bad), 'rejected: ' . json_encode($bad));
}

T::group('media: a save stores only canonical, server-built values');
$r = productMediaNormalizeInput([[
    'type' => 'youtube', 'url' => "https://youtu.be/$ytId?si=tracking", 'thumbnail' => 'https://evil.example/x.jpg',
]]);
T::same(true, $r['ok'], 'a youtu.be link is accepted');
T::same([['type' => 'youtube', 'videoId' => $ytId, 'format' => 'video', 'url' => "https://www.youtube.com/watch?v=$ytId"]],
    $r['items'], 'tracking parameters and the client thumbnail are dropped; the URL is rebuilt from the ID');
$r = productMediaNormalizeInput([['type' => 'youtube', 'url' => "https://www.youtube.com/shorts/$ytId"]]);
T::same("https://www.youtube.com/shorts/$ytId", $r['items'][0]['url'] ?? null, 'a Short keeps its Shorts URL');
T::same('short', $r['items'][0]['format'] ?? null, 'and its portrait format');
$r = productMediaNormalizeInput([
    ['type' => 'youtube', 'url' => "https://youtu.be/$ytId"],
    ['type' => 'youtube', 'url' => "https://www.youtube.com/watch?v=$ytId"],
]);
T::same(1, count($r['items']), 'the same video pasted twice is stored once');
foreach ([null, [], ''] as $empty) {
    $r = productMediaNormalizeInput($empty);
    T::same(true, $r['ok'] && $r['items'] === [], 'an empty list removes every video: ' . json_encode($empty));
}

T::group('media: one unacceptable item rejects the whole save, with a readable message');
foreach ([
    'deceptive host' => [['type' => 'youtube', 'url' => 'https://evil.example/?youtube.com/watch?v=AAAAAAAAAAA']],
    'script URL' => [['type' => 'mp4', 'url' => 'javascript:alert(1)']],
    'raw iframe HTML' => [['type' => 'html', 'url' => '<iframe src=//evil>']],
    'item without a type' => [['url' => "https://youtu.be/$ytId"]],
    'not a list' => 'not-an-array',
    'an object, not a list' => ['a' => ['type' => 'youtube', 'url' => "https://youtu.be/$ytId"]],
    'too many videos' => array_fill(0, 11, ['type' => 'youtube', 'url' => "https://youtu.be/$ytId"]),
] as $label => $payload) {
    $r = productMediaNormalizeInput($payload);
    T::same(false, $r['ok'], "refused: $label");
    T::same(1, preg_match('/\.$/', $r['error']), "with a full-sentence message: $label");
}

T::group('media: existing Vimeo and uploaded MP4 videos keep working');
T::same('76979871', productMediaVimeoId('https://vimeo.com/76979871'), 'a vimeo.com link');
T::same('76979871', productMediaVimeoId('https://player.vimeo.com/video/76979871'), 'a player.vimeo.com link');
T::same(null, productMediaVimeoId('https://vimeo.com.evil.example/76979871'), 'a deceptive Vimeo host is refused');
T::same('/uploads/videos/a.mp4', productMediaFileUrl('uploads/videos/a.mp4', '/\.(mp4|webm)$/i'), 'an upload path is made site-relative');
T::same('https://cdn.example.com/v.webm', productMediaFileUrl('https://cdn.example.com/v.webm', '/\.(mp4|webm)$/i'), 'an HTTPS file');
foreach (['http://cdn.example.com/v.mp4', '//evil.example/v.mp4', '/uploads/../api/config.local.php', 'javascript:alert(1).mp4', '/uploads/v.php'] as $badFile) {
    T::same(null, productMediaFileUrl($badFile, '/\.(mp4|webm)$/i'), 'refused file: ' . $badFile);
}

T::group('media: legacy and tampered rows are cleaned when served');
$served = productMediaSanitizeStored([
    ['type' => 'youtube', 'url' => "https://www.youtube.com/watch?v=$ytId", 'thumbnail' => 'https://img.youtube.com/vi/x/mqdefault.jpg'],
    ['type' => 'youtube', 'url' => 'https://evil.example/?youtube.com/watch?v=AAAAAAAAAAA'],
    ['type' => 'mp4', 'url' => 'javascript:alert(1)'],
    ['type' => 'html', 'url' => '<iframe src=//evil>'],
]);
T::same([['type' => 'youtube', 'videoId' => $ytId, 'format' => 'video', 'url' => "https://www.youtube.com/watch?v=$ytId"]],
    $served, 'only the legitimate video survives, in canonical form');
T::same([], productMediaSanitizeStored('garbage'), 'an undecodable value serves no media');
T::same([], productMediaSanitizeStored(null), 'a NULL column serves no media');
