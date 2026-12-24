<?php
/**
 * The first screen of every shop page as plain HTML: its heading, first text and first pictures,
 * and for a crawler that runs no scripts the names, prices and links. boot.php puts it into
 * index.html, so a phone shows the page itself about a second after the tap, while the app is
 * still on its way; the app then draws the same page in the same places (src/pages).
 *
 * Google calls a page ready when its largest text or picture was painted, and a later copy counts
 * again only if it is larger. So nothing here is smaller than the app's own copy: text of several
 * lines is justified (its lines reach the edge) and a little tighter (it never takes a line more and
 * pushes the rest off the screen), pictures are 1px larger on each side, and --bf/--bh (index.html)
 * make the phone's own letters as wide as those of the web fonts, which come later (--bb: the Bangla ones).
 *
 * The words are in page_text.json: the app imports its long texts from there, and
 * src/test/firstPage.test.ts keeps the short ones equal to src/lib/translationsEn.ts.
 */
require_once __DIR__ . '/page_head.php';
require_once __DIR__ . '/product_list.php';

const FP_CSS = [
    'base' => '.b,.b *{box-sizing:border-box}.b{--bl:var(--bf,1);--bt:var(--bh,1);font-size:B16;line-height:1.6;font-family:Taka,system-ui,sans-serif;color:#121826}.b a{color:inherit;text-decoration:none}.b img{display:block}.b h1,.b h2,.b h3{font-family:inherit;font-weight:700}'
        . '.b h1{margin:0;font-size:H28;line-height:33.6px;letter-spacing:-.02em}@media(min-width:768px){.b h1{font-size:H36;line-height:43.2px}}'
        . '.b h2{margin:0;font-size:H20;line-height:28px;letter-spacing:-.02em}.b p{margin:0}.b-m{color:#4C5361}'
        . '.b-n{display:flex;align-items:center;gap:6px;margin-bottom:12px;font-size:B14;line-height:20px;color:#4C5361;white-space:nowrap}'
        . '.b-n i{flex:none;width:5px;height:5px;margin:0 7px 0 4px;border:solid;border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}.b-n span{overflow:hidden;text-overflow:ellipsis}.b-n span:last-child{color:#121826}'
        . '.b-btn{display:flex;align-items:center;justify-content:center;height:48px;padding:0 24px;border-radius:10px;background:#D71A28;font-size:B16;line-height:24px;font-weight:600}.b a.b-btn{color:#fff}'
        . '.b-z{border-radius:10px;background:#EEF0F3}',
    'cards' => '.b-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}'
        . '.b-k{display:flex;flex-direction:column;min-width:0;padding:10px;border:1px solid rgba(229,231,235,.8);border-radius:16px;background:#fff;text-align:center;box-shadow:0 2px 10px rgba(15,23,42,.04)}'
        . '.b-p{position:relative;display:block;aspect-ratio:1;overflow:hidden;border-radius:12px;background:#FBFBFC;box-shadow:inset 0 0 0 1px rgba(0,0,0,.04)}'
        . '.b-p img{position:absolute;inset:0;width:100%;height:100%;padding:9px;object-fit:contain}'
        . '.b-p em{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:8px;background:#D71A28;color:#fff;font-size:B11;line-height:16px;font-style:normal;font-weight:700}.b-p em.b-no{background:#0f172a}'
        . '.b-k h2,.b-k h3{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:33.75px;margin:10px 2px 0;font-size:B12.5;line-height:16.875px;font-weight:600;letter-spacing:-.025em;color:#111827}'
        . '.b-k p{margin:4px 0 12px;font-size:B14;line-height:22.4px;font-weight:800}.b s{margin-left:6px;font-size:B13;font-weight:400;color:#4C5361}.b-k small{margin:-4px 0 8px;font-size:B11;line-height:17.6px;color:#4C5361}'
        . '.b-w{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;margin-top:auto}.b-w i{height:34px;border-radius:10px;background:#D71A28;color:#fff;font-size:B12;line-height:34px;font-style:normal;font-weight:700;white-space:nowrap;overflow:hidden}.b-w i:first-child{background:#121826}.b-w i.b-no{background:#F8F9FA;color:#4C5361}'
        . '@media(min-width:640px){.b-g{gap:16px}.b-k{padding:12px}.b-k h2,.b-k h3{min-height:36.45px;font-size:B13.5;line-height:18.225px}.b-k p{font-size:B15.5;line-height:24.8px}.b-w i{height:36px;line-height:36px}}'
        . '@media(min-width:768px){.b-g{grid-template-columns:repeat(3,minmax(0,1fr))}.b-k p{line-height:28px}}',
    'shop' => '.b-sum{margin:4px 0 16px!important;font-size:B15;line-height:24px}'
        . '.b-cats{display:flex;gap:10px;margin:0 -16px 16px;padding:0 16px 4px;overflow:hidden}.b-cats h2{display:none}'
        . '.b-cats a{flex:none;height:44px;padding:0 16px;border:1px solid #E5E7EB;border-radius:6px;background:#fff;font-size:B14;line-height:42px;font-weight:500}.b-cats small{margin-left:6px;font-size:B12;opacity:.75}'
        . '.b-cats a[aria-current]{border-color:#121826;background:#121826;color:#F8F9FA}'
        . '.b-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px}.b-bar i{height:44px;padding:0 20px;border:1px solid #8C929E;border-radius:10px;background:#fff;font-size:B14;line-height:42px;font-style:normal;font-weight:600;white-space:nowrap}.b-bar i+i{width:199px;padding:0 14px;font-size:B16;font-weight:400}'
        . '@media(min-width:1024px){.b-l{display:grid;grid-template-columns:240px minmax(0,1fr);gap:0 32px;align-items:start}.b-bar{display:none}.b-cats{display:block;margin:0;padding:0}.b-cats h2{display:block;margin-bottom:8px;font-size:B16;line-height:24px;font-weight:600;letter-spacing:0}'
        . '.b-cats a{display:flex;justify-content:space-between;height:40px;padding:0 10px;border:0;background:none;font-size:B15;line-height:40px;font-weight:400}.b-cats a[aria-current]{background:#F8F9FA;color:#121826;font-weight:600}.b-cats small{font-size:B14;color:#4C5361;opacity:1}}'
        . '@media(min-width:1280px){.b-g{grid-template-columns:repeat(4,minmax(0,1fr))}}',
    'doc' => '.b-d ul{list-style:disc}.b-d ol{list-style:decimal}.b-d{padding-top:24px}@media(min-width:768px){.b-d{max-width:768px;padding-top:40px}}'
        . '.b-d h1{margin-bottom:24px}.b-d section{margin-bottom:24px}.b-d h2{margin-bottom:8px;font-size:H18;font-weight:600}'
        . '.b-d p,.b-d li{font-size:B16}.b-d p,.b-d ul,.b-d ol,.b-d dl{margin:0;line-height:28.8px;letter-spacing:-.16px;text-align:justify;color:rgba(18,24,38,.9)}.b-d ul,.b-d ol{padding-left:24px}.b-d li{margin-bottom:4px}.b-d li:last-child{margin:0}'
        . '.b-d section a{color:#121826;font-weight:500;text-decoration:underline;text-underline-offset:4px}.b-d p.b-m{font-size:B15;line-height:27px;color:#4C5361}.b-d dt{font-weight:500}.b-d dd{margin:0 0 8px}',
    'faq' => '.b-q{border:1px solid #E5E7EB;border-radius:12px}.b-q details+details{border-top:1px solid #E5E7EB}.b-q summary{display:flex;align-items:center;min-height:56px;padding:12px 16px;font-size:H16;line-height:24px;font-weight:600;letter-spacing:-.02em;list-style:none}'
        . '.b-q summary::-webkit-details-marker{display:none}.b-d .b-q p{padding:0 16px 16px;font-size:B15;line-height:27px;color:rgba(18,24,38,.85)}',
    'form' => '.b-f{padding:16px;border:1px solid #E5E7EB;border-radius:12px;background:#fff}@media(min-width:768px){.b-f{padding:24px}}'
        . '.b .b-f p{margin-bottom:16px;font-size:B15;line-height:27px;text-align:justify}.b-f label{display:block;font-size:B14;line-height:20px;font-weight:500}.b-f label i{display:block;height:48px;margin:6px 0 16px;border:1px solid #8C929E;border-radius:10px;background:#fff}'
        . '@media(min-width:640px){.b-2{display:grid;grid-template-columns:1fr 1fr;gap:0 16px}}',
    'contact' => '.b-d .b-x{display:grid;gap:12px;margin-bottom:24px;padding:0;list-style:none}@media(min-width:640px){.b-x{grid-template-columns:1fr 1fr}}.b-d .b-x li{display:flex;align-items:center;gap:12px;min-height:81px;margin:0;padding:16px;border:1px solid #E5E7EB;border-radius:12px;background:#fff;text-align:left}'
        . '.b-x svg{flex:none;color:#4C5361}.b-x span,.b-x a{display:block;color:#121826;font-size:B15;line-height:27px;font-weight:500;word-break:break-word}.b-x small{display:block;font-size:B14;line-height:20px;font-weight:400;color:#4C5361}',
    'login' => '.b-in{display:flex;align-items:flex-start;justify-content:center;min-height:70vh;padding-top:32px;padding-bottom:32px}.b-in .b-f{width:100%;max-width:448px;padding:20px}.b .b-in h1{margin-bottom:4px;font-size:H24;line-height:32px}.b .b-in p{margin-bottom:24px;line-height:24px}.b-in label i{margin-bottom:32px}'
        . '@media(min-width:768px){.b-in{align-items:center;padding-top:48px;padding-bottom:48px}.b-in .b-f{padding:32px}}',
    'empty' => '.b-e{max-width:448px;margin:0 auto;padding:48px 16px;text-align:center}@media(min-width:768px){.b-e{padding:64px 16px}}.b-e img{height:40px;width:auto;margin:0 auto 16px;opacity:.4}.b-e strong{display:block;font-size:B18;line-height:28px;font-weight:600}'
        . '.b-e span{display:block;margin-top:6px;line-height:24px;color:#4C5361}.b-e .b-btn{width:max-content;margin:24px auto 0}',
    'cart' => '.b .b-t{margin-bottom:15px}@media(min-width:768px){.b .b-t{margin-bottom:20px;padding-top:8px}}.b-t small{font-size:B18;font-weight:500;letter-spacing:0;color:#4C5361}.b-r{display:flex;gap:12px;min-height:169px;padding:16px 0;border-top:1px solid #E5E7EB}.b-r img,.b-r i{flex:none;width:80px;height:80px;border-radius:8px;background:#EEF0F3;object-fit:cover}'
        . '.b-r b{display:block;font-size:B15;line-height:20.6px;font-weight:400}.b-r span{display:block;margin-top:4px;font-size:B14;line-height:20px;color:#4C5361}',
    'product' => '.b-o{display:grid;gap:24px;align-items:start}.b-o>div{min-width:0}.b-ph{aspect-ratio:1;overflow:hidden;border-radius:12px;background:#EDEFF2}.b-ph img{width:100%;height:100%;object-fit:cover}'
        . '.b .b-o h1{font-size:H24;line-height:30px}.b-o p{margin-top:8px;font-size:B15;line-height:24px}.b-pr{margin-top:20px!important}.b-pr b{font-size:B30!important;line-height:37.5px;font-weight:600}.b-pr s,.b-pr em{margin-left:8px;font-size:B16;font-style:normal}.b-pr s{color:#4C5361}.b-pr em{font-weight:600;color:#B3141F}'
        . '.b-o p.b-txt{font-size:B16;line-height:25.6px;color:rgba(18,24,38,.85)}.b-ok{font-weight:500;color:#1D7C52}.b-o .b-z{height:48px;margin-top:20px}'
        . '@media(min-width:768px){.b-o{grid-template-columns:1fr 1fr;gap:40px}.b .b-o h1{font-size:H30;line-height:37.5px}.b-pr b{font-size:B34!important;line-height:42.5px}}@media(min-width:1024px){.b-o{grid-template-columns:minmax(0,1fr) minmax(0,520px)}}@media(min-width:1280px){.b-o{gap:56px}}'
        . '.b-th{display:flex;gap:8px;height:80px;padding-top:12px}.b-th i{width:64px;height:64px;border-radius:8px;background:#EDEFF2}.b-more{margin-top:40px;max-width:720px;content-visibility:auto;contain-intrinsic-size:auto 900px}.b-more ul{margin:0;padding-left:24px;list-style:disc}.b-more h2{margin:40px 0 12px}.b-more p,.b-more li{white-space:pre-line;line-height:28.8px;color:rgba(18,24,38,.9)}',
    'home' => '.b-hr{position:relative;aspect-ratio:1718/916;overflow:hidden;border-radius:12px;background:#EEF0F3}.b-hr img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}.b-hs{padding:16px 12px 14px}@media(min-width:640px){.b-hs{padding:20px 24px 14px}}'
        . '.b-hs a{border-radius:12px;background:#121826;color:#fff}.b-hs a img{width:100%;height:100%;border-radius:12px;object-fit:cover}@media(max-width:1023px){.b-hs>a{display:none}}@media(min-width:1024px){.b-hs{display:grid;grid-template-columns:2.05fr 1fr;grid-template-rows:1fr 1fr;gap:14px;padding:20px 32px 14px}.b-hs .b-hr{grid-row:span 2}.b-hs.b-one{display:block}.b-hs>a{min-height:0;overflow:hidden}.b-hs>a:nth-child(2):last-child{grid-row:span 2}}'
        . '.b-tr{display:none}@media(min-width:768px){.b-tr{display:block;height:61px;margin:0 24px;border:1px solid #E5E7EB;border-radius:12px;background:#fff}}@media(min-width:1024px){.b-tr{margin:0 32px}}'
        . '.b-sec{padding:32px 16px 24px}.b-sec+.b-sec{padding-top:24px}.b-sec>h2{display:flex;justify-content:space-between;align-items:center;height:32px;margin-bottom:20px;font-size:H20;font-weight:800;letter-spacing:.01em;color:#111827}.b-sec>h2 a{padding:0 14px;border-radius:10px;background:#FBE8EA;font-family:Taka,system-ui,sans-serif;font-size:B12;line-height:32px;font-weight:700}'
        . '@media(min-width:640px){.b-sec{padding:40px 24px 32px}.b-sec+.b-sec{padding-top:32px}.b-sec>h2{margin-bottom:24px;font-size:H24}}@media(min-width:1024px){.b-sec{padding-left:32px;padding-right:32px}}'
        . '.b-ct{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.b-ct a{min-height:110px;padding:10px;border:1px solid #F3F4F6;border-radius:12px;background:#fff;font-size:B11;line-height:15.1px;font-weight:600;text-align:center;box-shadow:0 1px 4px rgba(15,23,42,.04)}.b-ct img,.b-ct i{display:block;width:48px;height:48px;margin:0 auto 10px;object-fit:cover}.b-ct i{background:#EEF0F3}.b-ct .b-wh{padding:10%;object-fit:contain}'
        . '@media(min-width:640px){.b-ct{gap:14px}.b-ct a{min-height:134px;padding:14px;font-size:B12;line-height:16.5px}.b-ct img,.b-ct i{width:64px;height:64px}.b-gh{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(min-width:768px){.b-ct{grid-template-columns:repeat(6,minmax(0,1fr))}.b-gh{grid-template-columns:repeat(4,minmax(0,1fr))}}@media(min-width:1024px){.b-ct{grid-template-columns:repeat(8,minmax(0,1fr))}.b-gh{grid-template-columns:repeat(5,minmax(0,1fr));gap:20px}}',
];

// The banner's width on each screen, beside the two tiles and without them (src/lib/heroPhoto.ts).
// A phone's screen is denser than an eye can tell: twice its width is enough.
const FP_HERO_SIZES = ['(min-width: 1280px) 1216px, (min-width: 1024px) 95vw, (min-resolution: 2.1dppx) 78vw, 100vw', '(min-width: 1280px) 808px, (min-width: 1024px) 65vw, (min-resolution: 2.1dppx) 78vw, 100vw'];
const FP_HERO_MAX = 1920;
// Cards (ProductCard.tsx) and the photo of a product page (src/lib/productPhoto.ts).
const FP_CARD_SIZES = '(max-width: 640px) calc((100vw - 44px) / 2), (max-width: 1024px) 33vw, 252px';
const FP_CARD_MAX = 320;
const FP_PHOTO_SIZES = '(min-width: 1280px) 640px, (min-width: 1024px) 400px, (min-width: 768px) 340px, (min-width: 640px) 592px, calc(100vw - 32px)';
const FP_PHOTO_MAX = 960;

// Beside the two measurements in index.html, on the pages that show Bangla: 4228 is the sample's width in Hind Siliguri at 100px.
const FP_BANGLA = '<script>try{var bx=document.createElement("canvas").getContext("2d");bx.font="100px system-ui,sans-serif";document.documentElement.style.setProperty("--bb",Math.min(1.3,Math.max(.75,1.02*4228/bx.measureText("নরম কুশন ও দুই পাশের মজবুত হাতল, শিশুর জন্য আরামদায়ক। অর্ডার করলে আপনার নাম ও নম্বর আমরা রাখি।").width)).toFixed(4))}catch(e){}</script>';

// The app's page behind each of these (src/pages), whose files boot.php names so that they load with the app.
const FP_APP = ['/' => 'Index', '/shop' => 'ShopPage', '/offers' => 'ShopPage', 'category' => 'ShopPage', 'product' => 'ProductPage', '/cart' => 'CartPage', '/checkout' => 'CheckoutPage',
    '/contact' => 'ContactPage', '/faq' => 'FAQPage', '/track-order' => 'TrackOrderPage', '/login' => 'CustomerLoginPage', '/profile' => 'CustomerProfilePage', '/wishlist' => 'WishlistPage', '/compare' => 'ComparePage',
    '/order-confirmed' => 'OrderConfirmation', '/bkash/callback' => 'BkashCallback'];

function fpTexts(): array
{
    static $texts = null;
    return $texts ??= json_decode((string) file_get_contents(__DIR__ . '/page_text.json'), true);
}

function fpEsc(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/** Replaces {{name}}; with {{count}} at 1 the singular is taken, as the app does. */
function fpFill(string $text, array $vars): string
{
    return strtr($text, array_combine(array_map(fn ($k) => '{{' . $k . '}}', array_keys($vars)), array_map('strval', $vars)));
}

/** One of the app's own short texts, ready for HTML. */
function fpSay(string $key, array $vars = []): string
{
    $say = fpTexts()['say'];
    return fpEsc(fpFill((string) ((($vars['count'] ?? null) === 1 ? $say[$key . '_one'] ?? null : null) ?? $say[$key]), $vars));
}

/**
 * For a text with Bangla in it: letters of a size between the fitted Latin and the fitted Bangla one, by its
 * share of each (a Bangla letter takes 45 where any other sign takes 39). $kind: "f" for texts, "h" for headings.
 */
function fpBangla(string $text, string $kind = 'f'): string
{
    $bangla = preg_match_all('/[\x{0980}-\x{09F1}]/u', $text); // up to the taka sign, which has a font of its own
    if (!$bangla) {
        return '';
    }
    $share = round(45 * $bangla / (45 * $bangla + 39 * (mb_strlen($text) - $bangla)), 2);
    return " style=\"--b$kind:calc(var(--bb,1)*$share + var(--b" . ($kind === 'f' ? 'l' : 't') . ')*' . (1 - $share) . ')"';
}

/** 125000.5 → "1,25,000.5", as src/lib/format.ts writes it. */
function fpNumber(float $n): string
{
    [$whole, $rest] = explode('.', sprintf('%.2F', round($n, 2)));
    if (strlen($whole) > 3) {
        $whole = preg_replace('/\B(?=(\d\d)+$)/', ',', substr($whole, 0, -3)) . ',' . substr($whole, -3);
    }
    $rest = rtrim($rest, '0');
    return $whole . ($rest !== '' ? ".$rest" : '');
}

function fpPrice(float $n): string
{
    return '৳' . fpNumber($n);
}

function fpDiscount(array $p): int
{
    $price = (float) $p['price'];
    $was = (float) ($p['original_price'] ?? 0);
    return $price > 0 && $was > $price ? (int) round(($was - $price) / $was * 100) : 0;
}

/** The first photo, as the app addresses it. '' when there is none. */
function fpPhoto(array $p): string
{
    $url = trim((string) ($p['images'][0] ?? ''));
    if ($url === '' || str_starts_with($url, 'data:') || strtok($url, '?') === '/placeholder.svg') {
        return '';
    }
    return preg_match('#^(https?://|/)#', $url) ? $url : "/$url";
}

/**
 * The srcset the app builds for this picture (src/components/ui/optimized-image.tsx),
 * so the browser downloads one file for both.
 *
 * @return string '' for a picture without sized copies
 */
function bootSrcset(string $url, int $maxWidth): string
{
    $path = (string) strtok($url, '?');
    parse_str((string) parse_url($url, PHP_URL_QUERY), $about);
    $full = (int) ($about['iw'] ?? 0);
    $widths = array_filter(array_map('intval', explode(',', (string) ($about['v'] ?? ''))), fn ($w) => $w > 0 && $w < $full);
    if (!$widths || !preg_match('#^(/(?:[^/?\#]+/)*)([^/?\#]+?)(?:\.ll)?\.(?:jpe?g|png|gif|webp)$#i', $path, $m)) {
        return '';
    }
    sort($widths);
    $set = [];
    foreach ($widths as $w) {
        $set[$w] = "$m[1]$m[2].w$w.webp {$w}w";
    }
    $set[$full] = "$path {$full}w";
    return implode(', ', array_filter($set, fn ($w) => $w <= $maxWidth, ARRAY_FILTER_USE_KEY) ?: array_slice($set, 0, 1));
}

/** <img> with the same file choice, and the same recorded size, as the app's. */
function fpImg(string $url, string $sizes, int $maxWidth, string $alt = '', string $attrs = ''): string
{
    $set = bootSrcset($url, $maxWidth);
    parse_str((string) parse_url($url, PHP_URL_QUERY), $about);
    return '<img src="' . fpEsc($url) . '"' . ($set !== '' ? ' srcset="' . fpEsc($set) . '" sizes="' . $sizes . '"' : '')
        . ((int) ($about['iw'] ?? 0) > 0 ? ' width="' . (int) $about['iw'] . '" height="' . (int) ($about['ih'] ?? 0) . '"' : '')
        . ' alt="' . fpEsc($alt) . '"' . ($attrs !== '' ? " $attrs" : '') . '>';
}

/** @param list<array{0:string, 1?:string}> $steps [words as HTML, address] */
function fpCrumbs(array $steps): string
{
    return '<nav class="b-n" aria-label="Breadcrumb">' . implode('<i></i>', array_map(
        fn ($s) => isset($s[1]) ? '<a href="' . fpEsc($s[1]) . '">' . $s[0] . '</a>' : '<span aria-current="page">' . $s[0] . '</span>', $steps)) . '</nav>';
}

/** Mirrors ProductCard.tsx. The buttons need the app, so until it is here the whole card opens the product. */
function fpCard(array $p, int $i, string $heading): string
{
    $photo = fpPhoto($p);
    $gone = (int) $p['stock'] <= 0;
    $off = fpDiscount($p);
    $options = array_filter(is_array($p['variants'] ?? null) ? $p['variants'] : [], fn ($v) => is_array($v) && (!empty($v['size']) || !empty($v['color'])));
    $badge = $gone ? '<em class="b-no">' . fpSay('card.outOfStock') . '</em>' : ($off > 0 ? '<em>' . fpSay('price.off', ['pct' => fpNumber($off)]) . '</em>' : '');
    $buttons = $gone ? '<i class="b-no">' . fpSay('card.outOfStock') . '</i>' : ($options ? '<i>' . fpSay('card.chooseOptions') . '</i>'
        : '<i>' . fpSay('product.addToCartShort') . '</i><i>' . fpSay('product.buyNowShort') . '</i>');
    // Two columns on a phone: the first four are on its screen, the others wait until they come near.
    $load = $i < 2 ? 'fetchpriority="high"' . ($i === 0 ? ' data-first' : '') : ($i < 4 ? '' : 'loading="lazy"');
    return '<a class="b-k" href="/product/' . rawurlencode((string) $p['slug']) . '"><span class="b-p">'
        . ($photo !== '' ? fpImg($photo, FP_CARD_SIZES, FP_CARD_MAX, (string) $p['name'], $load) : '') . $badge . '</span>'
        . "<$heading" . fpBangla((string) $p['name']) . '>' . fpEsc((string) $p['name']) . "</$heading><p>" . fpPrice((float) $p['price']) . ($off > 0 ? '<s>' . fpPrice((float) $p['original_price']) . '</s>' : '') . '</p>'
        . ((int) ($p['sold_count'] ?? 0) > 0 ? '<small>' . fpSay('product.soldCount', ['count' => (int) $p['sold_count']]) . '</small>' : '')
        . "<span class=\"b-w\">$buttons</span></a>";
}

/**
 * Active categories that have products, in the shop's order, with their subcategories
 * (src/lib/categoryTree.ts).
 *
 * @return list<array{id:int, name:string, slug:string, image:string, count:int, children:list<array>}>
 */
function fpCategoryTree(array $categories, array $products): array
{
    $counts = array_count_values(array_map(fn ($p) => (string) ($p['category_slug'] ?? ''), $products));
    $active = [];
    foreach ($categories as $c) {
        if ((int) $c['is_active'] === 1) {
            $active[(int) $c['id']] = ['id' => (int) $c['id'], 'name' => html_entity_decode((string) $c['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8'), 'slug' => (string) $c['slug'],
                'image' => (string) ($c['image_url'] ?? ''), 'parent' => (int) ($c['parent_id'] ?? 0), 'count' => $counts[$c['slug']] ?? 0, 'children' => []];
        }
    }
    foreach ($active as $id => $c) {
        if (isset($active[$c['parent']]) && $c['count'] > 0) {
            $active[$c['parent']]['children'][] = $c;
        }
    }
    $top = array_map(fn ($c) => ['count' => $c['count'] + array_sum(array_column($c['children'], 'count'))] + $c,
        array_filter($active, fn ($c) => !isset($active[$c['parent']])));
    return array_values(array_filter($top, fn ($c) => $c['count'] > 0));
}

/** A category's own products and those of its subcategories. */
function fpInCategory(array $products, array $categories, string $slug): array
{
    $id = 0;
    foreach ($categories as $c) {
        $id = $c['slug'] === $slug ? (int) $c['id'] : $id;
    }
    $slugs = [$slug, ...array_column(array_filter($categories, fn ($c) => $id > 0 && (int) ($c['parent_id'] ?? 0) === $id), 'slug')];
    return array_values(array_filter($products, fn ($p) => in_array($p['category_slug'] ?? '', $slugs, true)));
}

/** Mirrors hotOfferProducts() in src/lib/offers.ts. */
function fpOffers(array $products, array $flash): array
{
    $ahead = fn ($date) => ($t = strtotime((string) $date)) !== false && $t > time();
    $live = array_values(array_filter($products, fn ($p) => (int) ($p['is_flash_sale'] ?? 0) === 1 && (empty($p['flash_sale_end_date']) || $ahead($p['flash_sale_end_date']))));
    if ($live && !empty($flash['isActive']) && $ahead($flash['endDate'] ?? '')) {
        return $live;
    }
    return array_values(array_filter($products, fn ($p) => (float) ($p['original_price'] ?? 0) > (float) $p['price'])) ?: $live;
}

/**
 * /shop, /offers and a category: ShopPage.tsx.
 *
 * @param ?array  $list null: a filter or search the app applies itself
 * @param ?string $open slug of the open category, '' for all products, null on the offers
 */
function fpShop(string $heading, array $crumbs, ?array $list, array $tree, int $all, ?string $open): array
{
    $cats = '';
    foreach ($tree as $c) {
        $cats .= '<a href="' . categoryPath($c['slug']) . '"' . ($c['slug'] === $open || in_array($open, array_column($c['children'], 'slug'), true) ? ' aria-current="true"' : '') . '>' . fpEsc($c['name']) . '<small>' . $c['count'] . '</small></a>';
    }
    if ($cats !== '') {
        $cats = '<nav class="b-cats"><h2>' . fpSay('nav.categories') . '</h2><a href="/shop"' . ($open === '' ? ' aria-current="true"' : '') . '>' . fpSay('shop.all') . "<small>$all</small></a>$cats</nav>";
    }
    $cards = $list === null ? str_repeat('<div class="b-k"><span class="b-p b-z"></span></div>', 8)
        : implode('', array_map(fn ($p, $i) => fpCard($p, $i, 'h2'), array_slice($list, 0, 12), array_keys(array_slice($list, 0, 12))));
    return ['css' => ['cards', 'shop'], 'html' => '<div class="b b-c">' . fpCrumbs($crumbs) . '<h1>' . fpEsc($heading) . '</h1><p class="b-sum b-m">'
        . ($list === null ? '&nbsp;' : fpSay('shop.results', ['count' => count($list)])) . '</p><div class="b-l">' . $cats . '<div><div class="b-bar"><i>' . fpSay('shop.filter') . '</i><i>' . fpSay('shop.sortDefault') . '</i></div>'
        . '<div class="b-g">' . $cards . '</div></div></div></div>'];
}

/** ProductPage.tsx. $related: other products of its category, for crawlers. */
function fpProduct(array $p, ?string $category, array $rating, array $related): array
{
    $photo = fpPhoto($p);
    $off = fpDiscount($p);
    $stock = (int) $p['stock'];
    $crumbs = [[fpSay('nav.home'), '/'], [fpSay('nav.shop'), '/shop']];
    if (($p['category'] ?? '') !== '') {
        $crumbs[] = [fpEsc((string) $p['category']), $category ?? '/shop'];
    }
    $about = [];
    foreach (['brand', 'sku'] as $key) {
        if (trim((string) ($p[$key] ?? '')) !== '') {
            $about[] = fpSay("product.$key") . ': ' . fpEsc((string) $p[$key]);
        }
    }
    $state = $stock > 5 ? fpSay('product.inStock') : ($stock > 0 ? fpSay('product.onlyLeft', ['count' => $stock]) : fpSay(!empty($p['allowPreorder']) ? 'product.preorderAvailable' : 'product.outOfStock'));
    $more = '';
    if ($p['boxContents'] ?? []) {
        $more .= '<h2>' . fpSay('product.boxContents') . '</h2><ul>' . implode('', array_map(fn ($line) => '<li>' . fpEsc((string) $line) . '</li>', $p['boxContents'])) . '</ul>';
    }
    $specs = array_filter(is_array($p['specifications'] ?? null) ? $p['specifications'] : [], fn ($s) => is_array($s) && !empty($s['key']) && !empty($s['value']));
    if ($specs) {
        $more .= '<h2>' . fpSay('product.specifications') . '</h2><ul>' . implode('', array_map(fn ($s) => '<li>' . fpEsc("$s[key]: $s[value]") . '</li>', $specs)) . '</ul>';
    }
    if (trim((string) ($p['description'] ?? '')) !== '') {
        $more .= '<h2>' . fpSay('product.description') . '</h2><p>' . fpEsc(trim((string) $p['description'])) . '</p>';
    }
    if ($p['faqs'] ?? []) {
        $more .= '<h2>' . fpSay('product.faqTitle') . '</h2>' . implode('', array_map(fn ($f) => '<p><b>' . fpEsc((string) ($f['question'] ?? '')) . "</b>\n" . fpEsc((string) ($f['answer'] ?? '')) . '</p>', $p['faqs']));
    }
    if ($related) {
        $more .= '<h2>' . fpSay('product.related') . '</h2><ul>' . implode('', array_map(fn ($r) => '<li><a href="/product/' . rawurlencode((string) $r['slug']) . '">' . fpEsc((string) $r['name']) . ' — ' . fpPrice((float) $r['price']) . '</a></li>', array_slice($related, 0, 8))) . '</ul>';
    }
    $shots = count($p['images'] ?? []) + count($p['media'] ?? []);
    return ['css' => ['product'], 'html' => '<div class="b b-c">' . str_replace('class="b-n"', 'class="b-n" style="height:24px;margin-bottom:16px"', fpCrumbs($crumbs)) . '<div class="b-o"><div><div class="b-ph">'
        . ($photo !== '' ? fpImg($photo, FP_PHOTO_SIZES, FP_PHOTO_MAX, '', 'fetchpriority="high" data-first') : '') . '</div>' . ($shots > 1 ? '<div class="b-th">' . str_repeat('<i></i>', min($shots, 5)) . '</div>' : '') . '</div><div><h1' . fpBangla((string) $p['name'], 'h') . '>' . fpEsc((string) $p['name']) . '</h1>'
        . ($about ? '<p class="b-m">' . implode(' · ', $about) . '</p>' : '') . ($rating ? '<p class="b-m" style="line-height:44px">★ ' . $rating['average'] . ' (' . $rating['count'] . ')</p>' : '')
        . '<p class="b-pr"><b>' . fpPrice((float) $p['price']) . '</b>' . ($off > 0 ? '<s>' . fpPrice((float) $p['original_price']) . '</s><em>' . fpSay('price.off', ['pct' => fpNumber($off)]) . '</em>' : '') . '</p>'
        . '<p class="' . ($stock > 5 ? 'b-ok' : 'b-m') . "\">$state</p>"
        . (trim((string) ($p['short_description'] ?? '')) !== '' ? '<p class="b-txt"' . fpBangla((string) $p['short_description']) . '>' . fpEsc((string) $p['short_description']) . '</p>' : '')
        . str_repeat('<div class="b-z"></div>', 3) . '</div></div>' . ($more !== '' ? "<div class=\"b-more\">$more</div>" : '') . '</div>'];
}

/** [words](address) → a link; everything else as it is written. */
function fpInline(string $text): string
{
    return preg_replace('/\[([^\]]+)\]\(([^)\s]+)\)/', '<a href="$2">$1</a>', fpEsc($text));
}

/** @return list<string> the lines about the delivery charge, as on the Shipping Policy page */
function fpDeliveryLines(array $delivery): array
{
    $t = fpTexts()['delivery'];
    $lines = [
        fpFill($t['inside'], ['amount' => fpPrice($delivery['insideDhaka'])]),
        fpFill($t['suburb'], ['places' => fpTexts()['say']['zone.sub_dhaka.places'], 'amount' => fpPrice($delivery['suburbDhaka'])]),
        fpFill($t['outside'], ['amount' => fpPrice($delivery['outsideDhaka'])]),
    ];
    if ($delivery['free'] > 0) {
        $lines[] = fpFill($t['free'], ['amount' => fpPrice($delivery['free'])]);
    }
    return $lines;
}

/** The policies and About us: DocPage.tsx draws the same sections from the same file. */
function fpDoc(array $doc, array $shop): array
{
    $html = '';
    foreach ($doc['sections'] as $s) {
        $body = '';
        foreach ($s['b'] as [$kind, $value]) {
            if ($value === 'delivery') {
                [$kind, $value] = ['ul', fpDeliveryLines($shop['delivery'])];
            } elseif ($value === 'business') {
                $rows = array_filter(['Address' => $shop['contact']['address'] ?? '', 'Phone' => $shop['contact']['phone'] ?? '', 'Email' => $shop['contact']['email'] ?? '', 'Trade licence no.' => $shop['contact']['tradeLicense'] ?? '',
                    'DBID' => $shop['contact']['dbid'] ?? '', 'BIN' => $shop['contact']['bin'] ?? '', 'Complaints' => $shop['contact']['complaintContact'] ?? ''], fn ($v) => trim((string) $v) !== '');
                $body .= $rows ? '<dl>' . implode('', array_map(fn ($k, $v) => "<dt>$k</dt><dd>" . fpEsc(trim((string) $v)) . '</dd>', array_keys($rows), $rows)) . '</dl>' : '';
                continue;
            }
            $body .= is_array($value) ? "<$kind>" . implode('', array_map(fn ($line) => '<li' . fpBangla($line) . '>' . fpInline($line) . '</li>', $value)) . "</$kind>"
                : '<p' . ($kind === 'note' ? ' class="b-m"' : '') . fpBangla($value) . '>' . fpInline($value) . '</p>';
        }
        $html .= $body !== '' ? '<section>' . (isset($s['h']) ? '<h2>' . fpEsc($s['h']) . '</h2>' : '') . $body . '</section>' : '';
    }
    return ['css' => ['doc'], 'html' => fpReading($doc['title'], $html)];
}

/** PolicyLayout.tsx: way back, heading, a narrow column. */
function fpReading(string $title, string $body): string
{
    return '<div class="b b-c b-d">' . fpCrumbs([[fpSay('nav.home'), '/'], [fpEsc($title)]]) . '<h1>' . fpEsc($title) . "</h1>$body</div>";
}

function fpFaq(array $shop): array
{
    $t = fpTexts();
    $d = $shop['delivery'];
    $vars = ['methods' => implode(', ', $shop['methods']), 'delivery' => fpFill($t['delivery']['answer'], ['inside' => fpPrice($d['insideDhaka']), 'suburb' => fpPrice($d['suburbDhaka']),
        'outside' => fpPrice($d['outsideDhaka']), 'places' => $t['say']['zone.sub_dhaka.places']]) . ($d['free'] > 0 ? ' ' . fpFill($t['delivery']['free'], ['amount' => fpPrice($d['free'])]) . '.' : '')];
    $rows = '';
    foreach ($t['faq'] as $i => [$q, $a]) {
        $rows .= '<details' . ($i === 0 ? ' open' : '') . '><summary>' . fpEsc($q) . '</summary><p>' . fpEsc(fpFill($a, $vars)) . '</p></details>';
    }
    return ['css' => ['doc', 'faq'], 'html' => fpReading('FAQ', "<div class=\"b-q\">$rows</div>")];
}

function fpContact(array $shop): array
{
    $t = fpTexts()['contact'];
    $c = $shop['contact'];
    $wa = $shop['whatsapp'];
    $icon = ['phone' => '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
        'whatsapp' => '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>', 'email' => '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
        'address' => '<path d="M20 10c0 5-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>'];
    $ways = array_filter([
        'phone' => ($c['phone'] ?? '') !== '' ? [$c['phone'], 'tel:' . preg_replace('/[^\d+]/', '', $c['phone'])] : null,
        'whatsapp' => $wa !== '' ? ['+880 ' . substr($wa, 3, 4) . '-' . substr($wa, 7), "https://wa.me/$wa"] : null,
        'email' => ($c['email'] ?? '') !== '' ? [$c['email'], "mailto:$c[email]"] : null,
        'address' => ($c['address'] ?? '') !== '' ? [$c['address'], null] : null,
    ]);
    $list = '';
    foreach ($ways as $kind => [$value, $href]) {
        $list .= '<li><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' . $icon[$kind] . '</svg><span><small>' . $t[$kind] . '</small>'
            . ($href !== null ? '<a href="' . fpEsc($href) . '">' . fpEsc($value) . '</a>' : fpEsc($value)) . '</span></li>';
    }
    $form = $wa !== '' || ($c['email'] ?? '') !== '' ? '<div class="b-f"><h2>' . $t['write'] . '</h2><p class="b-m">' . $t[$wa !== '' ? 'viaWhatsapp' : 'viaEmail'] . '</p><label>Your name<i></i></label></div>' : '';
    return ['css' => ['doc', 'form', 'contact'], 'html' => fpReading($t['title'], ($list !== '' ? "<ul class=\"b-x\">$list</ul>" : '') . $form)];
}

function fpTrack(): array
{
    return ['css' => ['doc', 'form'], 'html' => fpReading(html_entity_decode(fpSay('track.title')), '<div class="b-f"><p class="b-m">' . fpSay('track.subtitle') . '</p><div class="b-2"><label>' . fpSay('track.phone') . '<i></i></label><label>'
        . fpSay('track.orderId') . ' (' . fpSay('track.optional') . ')<i></i></label></div><div style="padding-top:16px"><span class="b-btn" style="color:#fff">' . fpSay('track.trackBtn') . '</span></div></div>')];
}

function fpLogin(): array
{
    $t = fpTexts()['login'];
    return ['css' => ['form', 'login'], 'html' => '<div class="b b-c b-in"><div class="b-f"><h1>' . $t['title'] . '</h1><p class="b-m">' . fpEsc($t['text']) . '</p><label>' . $t['phone'] . '<i></i></label><span class="b-btn" style="color:#fff">' . $t['send'] . '</span></div></div>'];
}

/** The logo, one sentence, the way on: StatusNotice.tsx. One block of text, so that it is never smaller than the app's two. */
function fpNotice(string $title, string $text, string $button = ''): string
{
    return '<div class="b-e"><img src="/brand/imm-logo-stacked.svg" alt="" width="96" height="40"><strong>' . $title . '</strong><span>' . $text . '</span>' . $button . '</div>';
}

/** Cart, wishlist and comparison live in this browser, so a line of script says whether they are empty. */
function fpListPage(string $list, string $title, string $empty): array
{
    return ['css' => ['empty', 'cards'], 'html' => '<div class="b b-c"><h1 style="margin-bottom:20px">' . $title . '</h1><div id="boot-list">' . $empty . '</div></div>'
        . '<script>try{if(JSON.parse(localStorage.getItem("imegamart_' . $list . '")||"[]").length)document.getElementById("boot-list").innerHTML=\'<div class="b-g">\'+\'<div class="b-k"><span class="b-p b-z"></span></div>\'.repeat(4)+"</div>"}catch(e){}</script>'];
}

function fpCart(): array
{
    // Names come from this browser's storage, so they are written as text, never as HTML.
    $script = <<<'JS'
(function(){try{var a=JSON.parse(localStorage.getItem("imegamart_cart")||"[]"),n=0,box=document.getElementById("boot-list"),el=function(t,s,p){var e=document.createElement(t);if(s!=null)e.textContent=s;if(p)p.appendChild(e);return e};if(!a.length)return;box.textContent="";box.className="b-c";box.removeAttribute("style");
var h=el("h1",SAY.title+" ",box);h.className="b-t";a.forEach(function(i){n+=i.quantity});el("small","("+(n===1?SAY.one:SAY.many.replace("{{count}}",n))+")",h);
a.slice(0,4).forEach(function(i){var r=el("div",null,box),u=String((i.product.images||[])[0]||""),m;r.className="b-r";if(/^(\/|https:)/.test(u)){m=el("img",null,r);m.alt="";m.src=u.replace(/^([^?]+)\.\w+\?.*[?&]v=(\d+)(?:,.*)?$/,"$1.w$2.webp")}else el("i",null,r);var d=el("div",null,r);el("b",i.product.name,d);el("span","৳"+Number(i.product.price).toLocaleString("en-IN")+" "+SAY.each,d)})}catch(e){}})()
JS;
    $t = fpTexts()['say'];
    $words = json_encode(['title' => $t['cart.title'], 'one' => str_replace('{{count}}', '1', $t['cart.items_one']), 'many' => $t['cart.items'], 'each' => $t['cart.each']], JSON_UNESCAPED_UNICODE | JSON_HEX_TAG);
    return ['css' => ['empty', 'cart'], 'html' => '<div class="b"><div id="boot-list" class="b-c" style="padding-top:0"><h1 class="boot-sr">' . fpSay('cart.title') . '</h1>' . fpNotice(fpSay('cart.empty'), fpSay('cart.emptyDesc'), '<a class="b-btn" href="/shop">' . fpSay('cart.startShopping') . '</a>')
        . "</div></div><script>var SAY=$words;$script</script>"];
}

/**
 * The checkout has its own header and edges (CheckoutHeader.tsx, .checkout-width in index.css); the
 * summary is a bar on phones and the grey side from 1024px. Buy Now or a filled cart: the form.
 */
function fpCheckout(string $logo): array
{
    $css = '.b-co{box-sizing:border-box;margin:0 auto;max-width:612px;padding:0 16px}.b-co i{display:block;height:50px;margin-bottom:10px;border-radius:12px;background:#EEF0F3}.b-co b{display:block;padding:24px 0 12px;font-size:B20;line-height:28px;font-weight:600}.b-co b~b{padding-top:60px}'
        . '.b-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(max(157px,calc(50% - 6px)),1fr));gap:0 10px}.b-sm{background:#F5F5F6;border-bottom:1px solid #E5E7EB;font-size:B15;line-height:60px}'
        . '@media(min-width:1024px){.b-co{max-width:980px;padding:0}.b-co i,.b-two{max-width:500px}.b-co b:first-child{padding-top:40px}.b-sm{display:none}.b-side{background:linear-gradient(90deg,#fff calc(50% + 50px),#F5F5F6 0)}}'
        . '.b-0{padding-top:48px;text-align:center}.b-0 strong{display:block;font-size:B18;line-height:28.8px;font-weight:600}.b-0 span{display:block;font-size:B14;line-height:28px;color:#4C5361}';
    $form = '<div class="b-sm"><div class="b-co">' . fpSay('checkout.summary') . '</div></div><div class="b-side" style="min-height:130vh"><div class="b-co"><b>' . fpSay('checkout.contactTitle') . '</b><i></i><i></i><b>' . fpSay('checkout.deliveryTitle')
        . '</b><i></i><div class="b-two"><i></i><i></i></div><i></i><div class="b-two"><i></i><i></i></div></div></div>';
    return ['css' => [], 'more' => $css, 'whole' => '<div class="b" style="min-height:150vh;background:#fff"><header style="border-bottom:1px solid #E5E7EB"><div class="b-co" style="display:flex;align-items:center;height:64px">' . $logo . '</div></header>'
        . '<main id="main-content"><h1 class="boot-sr">' . fpSay('checkout.title') . '</h1><div id="boot-co"><div class="b-co b-0"><strong>' . fpSay('cart.empty') . '</strong><span>' . fpSay('cart.emptyDesc') . '</span></div></div></main></div>'
        . '<script>(function(){var f=/[?&]mode=buynow(?:&|$)/.test(location.search);try{f=f||JSON.parse(localStorage.getItem("imegamart_cart")||"[]").length>0}catch(e){}if(f)document.getElementById("boot-co").innerHTML=' . json_encode($form, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) . '})()</script>'];
}

/** Hero banner, categories and the first products: Index.tsx. Pictures from the settings are addressed as settings.php sends them. */
function fpHome(array $shop, array $tree, array $products, array $categories): array
{
    ['hero' => $hero, 'tiles' => $tiles, 'categoryImages' => $categoryImages] = $shop;
    $photoOf = function (array $c) use ($products, $categories): string {
        $own = array_filter(fpInCategory($products, $categories, $c['slug']), fn ($p) => fpPhoto($p) !== '');
        $inStock = array_filter($own, fn ($p) => (int) $p['stock'] > 0);
        return ($first = reset($inStock) ?: reset($own)) ? fpPhoto($first) : '';
    };
    $cats = '';
    foreach ($tree as $c) {
        $img = $c['image'] !== '' ? $c['image'] : (string) ($categoryImages[$c['slug']] ?? '');
        $img = $img !== '' ? $img : $photoOf($c);
        // As CategorySlider.tsx: a picture of its own that is not square is shown whole.
        parse_str((string) parse_url($img, PHP_URL_QUERY), $size);
        $whole = $img === $c['image'] && !empty($size['iw']) && !empty($size['ih']) && abs($size['iw'] / $size['ih'] - 1) > 0.1;
        $cats .= '<a href="' . categoryPath($c['slug']) . '">' . ($img !== '' ? fpImg($img, '(max-width: 639px) 48px, 64px', 368, '', $whole ? 'class="b-wh"' : '') : '<i></i>') . fpEsc($c['name']) . '</a>';
    }
    $top = array_slice(array_values(array_filter($products, fn ($p) => (int) ($p['is_trending'] ?? 0) === 1)), 0, 10);
    $title = function (string $key): string {
        [$first, $rest] = explode(' ', fpSay($key), 2) + [1 => ''];
        return "<h2><span>$first <span style=\"color:#E0303D\">$rest</span></span><a href=\"/shop\">" . fpSay('common.viewAll') . '</a></h2>';
    };
    $side = implode('', array_map(fn ($t) => '<a href="' . fpEsc($t['link'] ?: '/shop') . '">' . (($t['image'] ?? '') !== '' ? fpImg((string) $t['image'], '(min-width: 1280px) 394px, 339px', 1200, trim((string) ($t['title'] ?? '')) ?: 'I Mega Mart offer', 'loading="lazy"') : fpEsc((string) $t['title'])) . '</a>', $tiles));
    return ['css' => ['cards', 'home'], 'html' => '<div class="b" style="max-width:1280px;margin:0 auto"><h1 class="boot-sr">' . fpSay('home.title') . '</h1>'
        . ($hero !== null ? '<div class="b-hs' . ($tiles ? '' : ' b-one') . '"><div class="b-hr" id="boot-hero">' . fpImg($hero, FP_HERO_SIZES[$tiles ? 1 : 0], FP_HERO_MAX, '', 'fetchpriority="high" decoding="async" data-first') . "</div>$side</div>" : '<div style="height:14px"></div>')
        . '<div class="b-tr"></div>' . ($cats !== '' ? '<div class="b-sec">' . $title('home.featuredCategories') . "<div class=\"b-ct\">$cats</div></div>" : '')
        . ($top ? '<div class="b-sec">' . $title('home.trendingTitle') . '<div class="b-g b-gh">' . implode('', array_map(fn ($p, $i) => fpCard($p, $i + 2, 'h3'), $top, array_keys($top))) . '</div></div>' : '') . '</div>'];
}

/** A page whose content depends on the visitor (an order, a payment, the profile), or no page at all: only its quiet outline. */
function fpOutline(): array
{
    return ['css' => [], 'html' => '<div class="b b-c" aria-hidden="true"><div class="b-z" style="height:34px;width:60%;margin-bottom:24px"></div>' . str_repeat('<div class="b-z" style="height:88px;margin-bottom:12px"></div>', 3) . '</div>'];
}

/** The CSS of the parts used, with the letter sizes made to fit (see the top of this file). */
function fpStyle(array $page): string
{
    $css = FP_CSS['base'] . implode('', array_map(fn ($part) => FP_CSS[$part], $page['css'])) . ($page['more'] ?? '');
    return preg_replace_callback('/font-size:([BH])([\d.]+)/', fn ($m) => "font-size:calc($m[2]px*var(--" . ($m[1] === 'B' ? 'bf' : 'bh') . ',1))', $css);
}

/**
 * What the pages say about the shop itself, from the admin's settings. Cached like settings.php,
 * and forgotten with it when the admin saves.
 *
 * @param callable(): PDO $db
 */
function fpShopSettings(callable $db): array
{
    $rows = cacheGet('settings:first');
    if (!is_array($rows)) {
        $rows = $db()->query("SELECT setting_key, setting_value FROM site_settings WHERE setting_key IN ('site_branding', 'delivery_charges', 'contact_info', 'hero_slides', 'flash_sale')")->fetchAll(PDO::FETCH_KEY_PAIR);
        cacheSet('settings:first', $rows, 300);
    }
    $read = function (string $key) use ($rows): array {
        $value = json_decode((string) ($rows[$key] ?? ''), true);
        $value = is_string($value) ? json_decode($value, true) : $value;
        return is_array($value) ? $value : [];
    };
    $branding = $read('site_branding');
    $contact = array_map(fn ($v) => is_scalar($v) ? trim((string) $v) : '', $read('contact_info'));
    $charges = $read('delivery_charges');
    // The same number as the contact page: src/lib/whatsapp.ts.
    $whatsapp = function (string $raw): string {
        $digits = preg_replace('/\D/', '', $raw);
        $digits = preg_match('/^01[3-9]\d{8}$/', $digits) ? "88$digits" : $digits;
        return preg_match('/^8801[3-9]\d{8}$/', $digits) && $digits !== '8801700000000' ? $digits : '';
    };
    $slides = array_filter($read('hero_slides'), fn ($s) => is_array($s) && !empty($s['isActive']) && is_string($s['image'] ?? null) && preg_match('#^(/|https://)#', $s['image']));
    // Defaults of an installation that never saved them: src/lib/siteSettings.ts.
    $tiles = $branding['heroTiles'] ?? [['enabled' => true, 'title' => 'Cash on Delivery', 'link' => '/shop'], ['enabled' => true, 'title' => 'Track Your Order', 'link' => '/track-order']];
    return [
        'logo' => trim((string) ($branding['logoUrl'] ?? '')),
        'logoSize' => ($branding['headerLogo'] ?? []) + ['heightMobile' => 44, 'maxWidthMobile' => 180],
        'categoryImages' => is_array($branding['categoryImages'] ?? null) ? $branding['categoryImages'] : [],
        'tiles' => array_values(array_filter(is_array($tiles) ? $tiles : [], fn ($t) => is_array($t) && !empty($t['enabled']) && (trim((string) ($t['title'] ?? '')) !== '' || !empty($t['image'])))),
        'contact' => $contact,
        'whatsapp' => $whatsapp($contact['whatsapp'] ?? '') ?: $whatsapp((string) parse_url((string) ($branding['whatsappUrl'] ?? ''), PHP_URL_PATH)),
        'delivery' => ['insideDhaka' => (float) ($charges['insideDhaka'] ?? 80), 'suburbDhaka' => (float) ($charges['suburbDhaka'] ?? 100), 'outsideDhaka' => (float) ($charges['outsideDhaka'] ?? 130),
            'free' => max(0.0, (float) ($charges['freeDeliveryMinAmount'] ?? 0))],
        'hero' => ($first = reset($slides)) ? $first['image'] : null,
        'flash' => $read('flash_sale'),
    ];
}

/** @param callable(): PDO $db */
function fpCategories(callable $db): array
{
    $rows = cacheGet('categories:first');
    if (!is_array($rows)) {
        $rows = $db()->query('SELECT * FROM categories ORDER BY sort_order ASC')->fetchAll(PDO::FETCH_ASSOC);
        cacheSet('categories:first', $rows, 300);
    }
    return $rows;
}

/** The approved reviews of one product: ['average' => 4.5, 'count' => 2], or [] without any. */
function fpRating(PDO $pdo, string $productId): array
{
    try {
        $stmt = $pdo->prepare("SELECT COUNT(*) AS n, AVG(rating) AS average FROM reviews WHERE product_id = ? AND status = 'approved'");
        $stmt->execute([$productId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row && (int) $row['n'] > 0 ? ['average' => round((float) $row['average'], 1), 'count' => (int) $row['n']] : [];
    } catch (PDOException $e) {
        return []; // no reviews table yet
    }
}

/** The names of the payment methods a customer can use now, as the FAQ lists them. */
function fpPaymentNames(PDO $pdo): array
{
    require_once __DIR__ . '/payment_availability.php';
    $names = ['cod' => 'Cash on delivery (COD)', 'bkash' => 'bKash', 'nagad' => 'Nagad', 'rocket' => 'Rocket', 'upay' => 'Upay'];
    return array_values(array_filter($names, function (string $method) use ($pdo): bool {
        $state = paymentMethodAvailability($pdo, $method);
        return $state['ok'] || $state['reason'] === 'gateway_only';
    }, ARRAY_FILTER_USE_KEY));
}

/** The logo as the header shows it (SiteLogo.tsx); the shop's own picture when one is set. */
function fpLogo(array $shop, int $height): string
{
    $url = $shop['logo'];
    if ($url === '' || in_array(strtok($url, '?'), ['/logo.png', '/logo-mark.png', '/logo-mark.webp', '/brand/imm-logo-horizontal.svg', '/brand/imm-logo-horizontal-on-dark.svg'], true)) {
        return '<img src="/brand/imm-logo-horizontal.svg" alt="I Mega Mart" width="' . round($height * 6.047) . "\" height=\"$height\">";
    }
    return '<img src="' . fpEsc($url) . '" alt="I Mega Mart" style="height:' . min($height + 16, (int) $shop['logoSize']['heightMobile']) . 'px;max-width:' . (int) $shop['logoSize']['maxWidthMobile'] . 'px">';
}

/**
 * @param string          $route   lower case, without a slash at the end
 * @param array|null      $found   what boot.php already looked up: ['category' => …] or ['product' => …, 'rating' => …]
 * @param array           $shop    fpShopSettings()
 * @param callable(): PDO $db
 * @return array{css: list<string>, html?: string, whole?: string, more?: string, app: string}
 */
function firstPage(string $route, array $get, array $found, array $shop, callable $db): array
{
    $kind = isset($found['product']) ? 'product' : (isset($found['category']) ? 'category' : $route);
    $doc = fpTexts()['docs'][$route] ?? null;
    $page = $doc !== null ? fpDoc($doc, $shop) + ['app' => 'DocPage'] : fpPage($kind, $route, $get, $found, $shop, $db) + ['app' => FP_APP[$kind] ?? ''];
    if (str_contains($page['html'] ?? '', 'var(--bb')) {
        $page['html'] = FP_BANGLA . $page['html'];
    }
    return $page;
}

function fpPage(string $kind, string $route, array $get, array $found, array $shop, callable $db): array
{
    switch ($kind) {
        case 'product':
            $p = $found['product'];
            $slug = (string) ($p['category_slug'] ?? '');
            $related = $slug === '' ? [] : array_values(array_filter(productList($db)['data'], fn ($r) => $r['category_slug'] === $slug && $r['slug'] !== $p['slug']));
            return fpProduct($p, $slug !== '' ? categoryPath($slug) : null, $found['rating'] ?? [], $related);
        case '/':
            $products = productList($db)['data'];
            $categories = fpCategories($db);
            return fpHome($shop, fpCategoryTree($categories, $products), $products, $categories);
        case '/shop':
        case '/offers':
        case 'category':
            $products = productList($db)['data'];
            $categories = fpCategories($db);
            $home = [fpSay('nav.home'), '/'];
            $slug = $found['category']['slug'] ?? '';
            if ($slug !== '') {
                $heading = html_entity_decode($found['category']['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
                [$crumbs, $list] = [[$home, [fpSay('nav.shop'), '/shop'], [fpEsc($heading)]], fpInCategory($products, $categories, $slug)];
            } elseif ($route === '/offers') {
                [$heading, $crumbs, $list] = [fpTexts()['say']['nav.offers'], [$home, [fpSay('nav.shop'), '/shop'], [fpSay('nav.offers')]], fpOffers($products, $shop['flash'])];
            } else {
                $q = is_string($get['search'] ?? null) ? mb_substr(trim($get['search']), 0, 100) : '';
                $heading = $q !== '' ? fpFill(fpTexts()['say']['shop.searchResults'], ['q' => $q]) : fpTexts()['say']['shop.allProducts'];
                [$crumbs, $list] = [[$home, [fpSay('nav.shop')]], $products];
            }
            return fpShop($heading, $crumbs, shopIsFiltered($get) ? null : $list, fpCategoryTree($categories, $products), count($products), $kind === '/offers' ? null : $slug);
        case '/faq':
            return fpFaq($shop + ['methods' => fpPaymentNames($db())]);
        case '/contact':
            return fpContact($shop);
        case '/track-order':
            return fpTrack();
        case '/login':
            return fpLogin();
        case '/cart':
            return fpCart();
        case '/checkout':
            return fpCheckout(fpLogo($shop, 28));
        case '/wishlist':
            return fpListPage('wishlist', fpSay('nav.wishlist'), fpNotice(fpSay('wishlist.empty'), fpSay('wishlist.emptyHint'), '<a class="b-btn" href="/shop">' . fpSay('nav.shop') . '</a>'));
        case '/compare':
            return fpListPage('compare', fpSay('compare.title'), fpNotice(fpSay('compare.empty'), fpSay('compare.emptyHint'), '<a class="b-btn" href="/shop">' . fpSay('nav.shop') . '</a>'));
        default:
            return fpOutline();
    }
}
