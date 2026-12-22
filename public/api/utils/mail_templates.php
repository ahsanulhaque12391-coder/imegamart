<?php
/**
 * Restrained, branded, mobile-readable Bangla transactional templates.
 *
 * Every value that came from a customer is escaped. Every template returns a
 * plain-text alternative alongside the HTML. Nothing here contains internal
 * fraud notes, IP addresses, staff comments or an admin URL.
 */
require_once __DIR__ . '/mail_profiles.php';

/** Escape for HTML output. */
function mailEsc(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Money, formatted once, for both HTML and text. */
function mailMoney(float $amount): string
{
    return '৳' . number_format($amount, 2, '.', ',');
}

/**
 * Shared shell. Inline CSS only — email clients strip <style> unpredictably,
 * and a single-column 600px table is what actually renders on a phone.
 * Clean white, edge to edge: no coloured backdrop, no card, no side gaps.
 * $orderRef, when given, sits at the top right like a Shopify order email.
 */
function mailLayout(string $heading, string $innerHtml, string $footerNote = '', string $preheader = '', string $orderRef = ''): string
{
    $year = date('Y');
    $site = mailSiteHost() !== '' ? ' · ' . mailEsc(mailSiteHost()) : '';
    $heading = mailEsc($heading);
    $footer = $footerNote !== '' ? '<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">' . mailEsc($footerNote) . '</p>' : '';
    $pre = $preheader !== ''
        ? '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">' . mailEsc($preheader) . '</div>' : '';
    $font = "'Hind Siliguri','Noto Sans Bengali',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
    $ref = $orderRef !== ''
        ? '<td align="right" nowrap style="font-family:' . $font . ';color:#6b7280;font-size:13px;letter-spacing:.04em;white-space:nowrap;padding-left:16px;">অর্ডার <span style="color:#111827;font-weight:700;">#' . mailEsc($orderRef) . '</span></td>'
        : '<td align="right" nowrap style="font-family:' . $font . ';color:#9ca3af;font-size:11px;white-space:nowrap;padding-left:16px;">সোনামণির জন্য পছন্দের সবকিছু</td>';

    return <<<HTML
<!doctype html>
<html lang="bn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>{$heading}</title>
<style>
@media only screen and (max-width:620px){
  .pad{padding-left:22px!important;padding-right:22px!important;}
  .logo-img{width:138px!important;height:auto!important;}
  .stack{display:block!important;width:100%!important;padding-left:0!important;}
}
</style></head>
<body style="margin:0;padding:0;background:#ffffff;">
{$pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;padding:0;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;table-layout:fixed;">
  <tr><td class="pad" style="padding:30px 36px 6px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-family:{$font};">
        <a href="https://immbd.com" style="text-decoration:none;"><img class="logo-img" src="https://immbd.com/brand/imm-logo-horizontal@2x.png" width="168" height="28" alt="I Mega Mart" style="display:block;width:168px;max-width:100%;height:auto;border:0;"></a>
      </td>
      {$ref}
    </tr></table>
  </td></tr>
  <tr><td class="pad" style="padding:14px 36px 38px;word-wrap:break-word;font-family:{$font};color:#1c2434;font-size:15px;line-height:1.75;">
    {$innerHtml}
    {$footer}
  </td></tr>
  <tr><td class="pad" style="padding:24px 36px 32px;border-top:1px solid #ececec;font-family:{$font};font-size:12.5px;color:#9ca3af;line-height:1.8;">
    <span style="color:#111827;font-weight:700;">I Mega Mart</span> · সোনামণির জন্য পছন্দের সবকিছু<br>
    Uttara Sector 14, Dhaka · হটলাইন: <a href="tel:+8801775242690" style="color:#6b7280;text-decoration:none;">01775-242690</a>
    · WhatsApp: <a href="https://wa.me/8801318736644" style="color:#6b7280;text-decoration:none;">01318-736644</a><br>
    আপনি immbd.com-এ অর্ডার/অ্যাকাউন্ট করেছেন বলে এই বার্তাটি পাচ্ছেন। এটি স্বয়ংক্রিয় বার্তা।<br>
    &copy; {$year} I Mega Mart{$site}
  </td></tr>
</table>
</td></tr></table>
</body></html>
HTML;
}

/** Absolute, email-safe product image URL, or '' when there is none we trust. */
function mailItemImageUrl(string $image, string $appUrl): string
{
    $image = trim($image);
    if ($image === '' || preg_match('/[\s"\'<>]/', $image)) {
        return '';
    }
    if (preg_match('#^https?://#i', $image)) {
        return $image;
    }
    if ($image[0] !== '/' || str_contains($image, '..')) {
        return '';
    }
    $path = (string) strtok($image, '?');
    // Prefer the light 320px derivative over a full-size original in an inbox.
    if (str_starts_with($path, '/uploads/') && preg_match('/\.(jpe?g|png|webp)$/i', $path)) {
        $stem = preg_replace('/\.(ll|w\d{2,4})$/', '', pathinfo($path, PATHINFO_FILENAME));
        $derivative = dirname($path) . '/' . $stem . '.w320.webp';
        if (is_file(dirname(__DIR__, 2) . $derivative)) {
            $path = $derivative;
        }
    }
    return rtrim($appUrl, '/') . $path;
}

/**
 * Order received / confirmed.
 *
 * $order must come from authoritative DB records, never from the request body.
 * COD is never labelled paid: "আজ পরিশোধ" stays ৳0 and the cash due on
 * delivery is its own line.
 *
 * @param array $order  ['order_id','customer_name','total','subtotal','delivery',
 *                       'discount','payment','district','address','phone',
 *                       'items'=>[['name','variant','qty','price','line_total','image']]]
 */
function mailOrderTemplate(array $order, string $event, string $trackUrl = ''): array
{
    $isConfirmed = $event === 'order_confirmed';
    $orderId = mailEsc((string) $order['order_id']);
    $name = mailEsc((string) ($order['customer_name'] ?? ''));

    // Subject and body must match the real state: "received" is not "confirmed".
    $subject = $isConfirmed
        ? "সুখবর! আপনার অর্ডারটি কনফার্ম হয়েছে — অর্ডার #{$order['order_id']} | I Mega Mart"
        : "ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়েছি — অর্ডার #{$order['order_id']} | I Mega Mart";
    $heading = $isConfirmed
        ? 'ধন্যবাদ! আপনার অর্ডারটি কনফার্ম হয়েছে'
        : 'ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়েছি';
    $district = trim((string) ($order['district'] ?? ''));
    $zone = ($order['delivery_zone'] ?? '')
        ?: (stripos($district, 'dhaka') !== false || str_contains($district, 'ঢাকা') ? 'inside_dhaka' : 'outside_dhaka');
    $estimate = ['inside_dhaka' => 'ঢাকা সিটিতে ২৪–৪৮ ঘণ্টা', 'sub_dhaka' => 'ঢাকা সাব এরিয়ায় ২–৪ দিন'][$zone] ?? 'ঢাকার বাইরে ২–৪ দিন';
    $lead = $isConfirmed
        ? 'আপনার অর্ডারটি যাচাই করে কনফার্ম করা হয়েছে। এখন ডেলিভারির প্রস্তুতি চলছে — পণ্য পাঠানো হলে আমরা জানিয়ে দেব। আনুমানিক ডেলিভারি: ' . $estimate . '।'
        : 'আপনার অর্ডারটি সফলভাবে আমাদের কাছে পৌঁছেছে। আমাদের টিম শীঘ্রই ফোনে যোগাযোগ করে অর্ডারটি কনফার্ম করে ডেলিভারির ব্যবস্থা করবে।';
    $appUrl = rtrim((string) envGet('APP_URL', 'https://immbd.com'), '/');
    if ($appUrl === '') {
        $appUrl = 'https://immbd.com';
    }
    $waUrl = 'https://wa.me/8801318736644?text=' . rawurlencode('আসসালামু আলাইকুম, আমার অর্ডার #' . $order['order_id'] . ' সম্পর্কে জানতে চাই।');

    $payment = strtolower((string) ($order['payment'] ?? 'cod'));
    $paidToday = 0.0;
    // An unpaid COD order must never be described as paid.
    $paymentLabel = $payment === 'cod'
        ? 'ক্যাশ অন ডেলিভারি — পণ্য হাতে পেয়ে টাকা দিন'
        : strtoupper($payment) . ' — পেমেন্ট যাচাই বাকি';
    if ($payment !== 'cod' && !empty($order['payment_verified'])) {
        $paymentLabel = strtoupper($payment) . ' — পেমেন্ট পেয়েছি';
        $paidToday = (float) ($order['total'] ?? 0);
    }

    $rowsHtml = '';
    $rowsText = '';
    foreach (($order['items'] ?? []) as $item) {
        $itemName = mailEsc((string) ($item['name'] ?? ''));
        $variant = trim((string) ($item['variant'] ?? ''));
        $variantHtml = $variant !== '' ? '<div style="color:#9ca3af;font-size:13px;line-height:1.5;margin-top:2px;">' . mailEsc($variant) . '</div>' : '';
        $qty = (int) ($item['qty'] ?? 1);
        $lineTotal = (float) ($item['line_total'] ?? 0);
        $imageUrl = mailItemImageUrl((string) ($item['image'] ?? ''), $appUrl);
        if ($imageUrl === '') {
            $imageUrl = $appUrl . '/brand/icon-512.png';
        }
        $rowsHtml .= '<tr>'
            . '<td width="84" valign="top" style="padding:16px 12px 16px 0;border-bottom:1px solid #ececec;">'
            . '<img src="' . mailEsc($imageUrl) . '" width="72" height="72" alt="' . $itemName . '" style="display:block;width:72px;height:72px;object-fit:cover;border:1px solid #ececec;border-radius:12px;background:#fafafa;">'
            . '</td>'
            . '<td valign="top" style="padding:16px 8px 16px 0;border-bottom:1px solid #ececec;">'
            . '<div style="font-weight:700;color:#111827;font-size:15px;line-height:1.55;">' . $itemName . ' <span style="font-weight:600;color:#6b7280;white-space:nowrap;">× ' . $qty . '</span></div>'
            . $variantHtml
            . '</td>'
            . '<td valign="top" align="right" style="padding:16px 0;border-bottom:1px solid #ececec;text-align:right;white-space:nowrap;font-weight:700;color:#111827;font-size:15px;">' . mailMoney($lineTotal) . '</td>'
            . '</tr>';
        $rowsText .= "- {$item['name']}" . ($variant !== '' ? " ({$variant})" : '') . " x{$qty} = " . mailMoney($lineTotal) . "\n";
    }

    $subtotal = (float) ($order['subtotal'] ?? 0);
    $delivery = (float) ($order['delivery'] ?? 0);
    $discount = (float) ($order['discount'] ?? 0);
    $total = (float) ($order['total'] ?? 0);
    $dueOnDelivery = max(0.0, $total - $paidToday);

    $totalRow = static function (string $label, string $value, string $labelStyle = '', string $valueStyle = ''): string {
        return '<tr>'
            . '<td colspan="2" style="padding:6px 0;color:#6b7280;font-size:14.5px;' . $labelStyle . '">' . $label . '</td>'
            . '<td align="right" style="padding:6px 0;text-align:right;white-space:nowrap;font-weight:700;color:#111827;font-size:14.5px;' . $valueStyle . '">' . $value . '</td>'
            . '</tr>';
    };

    $totalsHtml = '<tr><td colspan="3" style="padding:10px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr>'
        . $totalRow('সাবটোটাল', mailMoney($subtotal));
    if ($discount > 0) {
        $totalsHtml .= $totalRow('ছাড়', '−' . mailMoney($discount), 'color:#16a34a;', 'color:#16a34a;');
    }
    $totalsHtml .= $totalRow('ডেলিভারি চার্জ', mailMoney($delivery))
        . '<tr>'
        . '<td colspan="2" style="padding:16px 0 4px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:15px;">সর্বমোট</td>'
        . '<td align="right" style="padding:16px 0 4px;border-top:1px solid #e5e7eb;text-align:right;white-space:nowrap;font-weight:800;color:#111827;font-size:23px;">' . mailMoney($total) . ' <span style="font-size:13px;font-weight:700;color:#9ca3af;">BDT</span></td>'
        . '</tr>'
        . $totalRow('আজ পরিশোধ', mailMoney($paidToday) . ' <span style="font-size:12px;color:#9ca3af;">BDT</span>')
        . ($dueOnDelivery > 0
            ? $totalRow('ডেলিভারির সময় পরিশোধ', mailMoney($dueOnDelivery) . ' <span style="font-size:12px;color:#9ca3af;">BDT</span>', 'color:#111827;font-weight:700;', 'color:#d71a28;')
            : '');

    // Primary action, Shopify-style: one solid button, one plain link beside it.
    $primaryUrl = $trackUrl !== '' ? $trackUrl : $appUrl;
    $primaryLabel = $trackUrl !== '' ? 'অর্ডার ট্র্যাক করুন' : 'ওয়েবসাইট দেখুন';
    $secondaryUrl = $trackUrl !== '' ? $appUrl : $waUrl;
    $secondaryLabel = $trackUrl !== '' ? 'ওয়েবসাইট দেখুন' : 'WhatsApp করুন';
    $trackText = $trackUrl !== '' ? "\nঅর্ডার ট্র্যাক করুন: {$trackUrl}\n" : '';

    $address = trim((string) ($order['address'] ?? ''));
    $phone = trim((string) ($order['phone'] ?? ''));
    $addressLines = array_filter([
        $name !== '' ? '<strong style="color:#111827;">' . $name . '</strong>' : '',
        $address !== '' ? mailEsc($address) : '',
        $district !== '' ? mailEsc($district) : '',
        $phone !== '' ? mailEsc($phone) : '',
    ]);
    $infoHtml = '';
    if ($addressLines !== []) {
        $infoHtml = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:30px;border-top:1px solid #ececec;"><tr>'
            . '<td class="stack" valign="top" width="50%" style="padding:22px 16px 0 0;">'
            . '<div style="font-weight:800;color:#111827;font-size:14px;margin-bottom:6px;">ডেলিভারির ঠিকানা</div>'
            . '<div style="color:#5f6b7a;font-size:14px;line-height:1.75;">' . implode('<br>', $addressLines) . '</div>'
            . '</td>'
            . '<td class="stack" valign="top" width="50%" style="padding:22px 0 0 16px;">'
            . '<div style="font-weight:800;color:#111827;font-size:14px;margin-bottom:6px;">পেমেন্ট ও ডেলিভারি</div>'
            . '<div style="color:#5f6b7a;font-size:14px;line-height:1.75;">' . mailEsc($paymentLabel) . '<br>আনুমানিক ডেলিভারি: ' . mailEsc($estimate) . '</div>'
            . '</td>'
            . '</tr></table>';
    }

    $inner = '<h1 style="margin:16px 0 10px;font-size:28px;line-height:1.4;font-weight:800;color:#111827;">' . mailEsc($heading) . '</h1>'
        . '<p style="margin:0;color:#5f6b7a;font-size:15px;line-height:1.8;">'
        . ($name !== '' ? 'প্রিয় <strong style="color:#111827;">' . $name . '</strong>, ' : '')
        . mailEsc($lead) . '</p>'
        . '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 6px;"><tr>'
        . '<td><a href="' . mailEsc($primaryUrl) . '" style="display:inline-block;background:#121826;color:#ffffff;text-decoration:none;padding:15px 28px;border-radius:12px;font-weight:700;font-size:15px;white-space:nowrap;">' . $primaryLabel . '</a></td>'
        . '<td style="padding-left:16px;color:#6b7280;font-size:14.5px;white-space:nowrap;">অথবা <a href="' . mailEsc($secondaryUrl) . '" style="color:#d71a28;font-weight:700;text-decoration:underline;">' . $secondaryLabel . '</a></td>'
        . '</tr></table>'
        . '<h2 style="margin:36px 0 2px;font-size:20px;line-height:1.5;font-weight:800;color:#111827;">অর্ডারের বিবরণ</h2>'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">'
        . $rowsHtml . $totalsHtml . '</table>'
        . $infoHtml
        . '<p style="margin:30px 0 0;font-size:13.5px;color:#6b7280;">সাহায্য লাগলে <a href="' . mailEsc($waUrl) . '" style="color:#d71a28;font-weight:700;text-decoration:none;">WhatsApp করুন</a>'
        . ' অথবা কল করুন: <a href="tel:+8801775242690" style="color:#111827;font-weight:700;text-decoration:none;">01775-242690</a> · সকাল ৯টা–রাত ১০টা</p>';

    $text = ($name !== '' ? "{$order['customer_name']},\n" : '') . $lead . "\n\n"
        . "অর্ডার নম্বর: {$order['order_id']}\n"
        . "পেমেন্ট: {$paymentLabel}\nআনুমানিক ডেলিভারি: {$estimate}\n\n"
        . $rowsText . "\n"
        . 'সাবটোটাল: ' . mailMoney($subtotal) . "\n"
        . ($discount > 0 ? 'ছাড়: -' . mailMoney($discount) . "\n" : '')
        . 'ডেলিভারি চার্জ: ' . mailMoney($delivery) . "\n"
        . 'সর্বমোট: ' . mailMoney($total) . " BDT\n"
        . 'আজ পরিশোধ: ' . mailMoney($paidToday) . " BDT\n"
        . ($dueOnDelivery > 0 ? 'ডেলিভারির সময় পরিশোধ: ' . mailMoney($dueOnDelivery) . " BDT\n" : '')
        . $trackText
        . "\n— I Mega Mart";

    return [
        'subject' => $subject,
        'html' => mailLayout($heading, $inner, '', $lead . ' অর্ডার #' . $order['order_id'], (string) $order['order_id']),
        'text' => $text,
    ];
}

/** Customer email verification. */
function mailCustomerVerifyTemplate(string $name, string $verifyUrl, int $minutes): array
{
    $safeUrl = mailEsc($verifyUrl);
    $inner = '<h1 style="margin:0 0 16px;font-size:22px;text-align:center;color:#121826;">Verify your email</h1>'
        . '<p style="margin:0 0 14px;text-align:center;">' . (trim($name) !== '' ? mailEsc($name) . ', ' : '') . 'Tap the button below to activate your I Mega Mart account.</p>'
        . '<p style="margin:0 0 18px;"><a href="' . $safeUrl . '" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">Verify email</a></p>'
        . '<p style="margin:0;font-size:13px;color:#71717a;">The link expires in ' . $minutes . ' minutes.</p>';

    return [
        'subject' => 'Verify your email — I Mega Mart',
        'html' => mailLayout('Verify your email', $inner, 'If you did not create an account, ignore this message.'),
        'text' => (trim($name) !== '' ? "$name,\n" : '')
            . "Open this link to activate your I Mega Mart account:\n{$verifyUrl}\n\n"
            . "The link expires in {$minutes} minutes.\nIf you did not create an account, ignore this message.\n\n— I Mega Mart",
    ];
}

/** Password reset — used for both the customer and the admin profile. */
function mailPasswordResetTemplate(string $name, string $resetUrl, int $minutes, bool $isAdmin = false): array
{
    $safeUrl = mailEsc($resetUrl);
    $who = $isAdmin ? 'your admin account' : 'your account';
    $inner = '<h1 style="margin:0 0 16px;font-size:22px;text-align:center;color:#121826;">Password reset</h1>'
        . '<p style="margin:0 0 14px;text-align:center;">' . (trim($name) !== '' ? mailEsc($name) . ', ' : '') . 'We received a request to reset the password for ' . mailEsc($who) . '.</p>'
        . '<p style="margin:0 0 18px;"><a href="' . $safeUrl . '" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">Set a new password</a></p>'
        . '<p style="margin:0;font-size:13px;color:#71717a;">The link expires in ' . $minutes . ' minutes and can be used once.</p>';

    return [
        'subject' => ($isAdmin ? 'Admin password reset' : 'Password reset') . ' — I Mega Mart',
        'html' => mailLayout('Password reset', $inner,
            'If you did not make this request, you do not need to do anything — your password stays the same.'),
        'text' => (trim($name) !== '' ? "$name,\n" : '')
            . "We received a request to reset the password for {$who}.\n\n{$resetUrl}\n\n"
            . "The link expires in {$minutes} minutes and can be used once.\n"
            . "If you did not make this request, you do not need to do anything.\n\n— I Mega Mart",
    ];
}

/** Security notice after a completed password change. Contains no token. */
function mailSecurityNoticeTemplate(string $name, string $whatHappened, string $whenLocal): array
{
    $inner = '<h1 style="margin:0 0 16px;font-size:22px;text-align:center;color:#121826;">Security notice</h1>'
        . '<p style="margin:0 0 14px;">' . (trim($name) !== '' ? mailEsc($name) . ', ' : '') . mailEsc($whatHappened) . '</p>'
        . '<p style="margin:0 0 14px;"><strong>Time:</strong> ' . mailEsc($whenLocal) . ' (Dhaka)</p>'
        . '<p style="margin:0;font-size:14px;">If this was not you, contact us for help right away.</p>';

    return [
        'subject' => 'Security notice — I Mega Mart',
        'html' => mailLayout('Security notice', $inner),
        'text' => (trim($name) !== '' ? "$name,\n" : '') . "$whatHappened\n\nTime: $whenLocal (Dhaka)\n"
            . "If this was not you, contact us for help right away.\n\n— I Mega Mart",
    ];
}
