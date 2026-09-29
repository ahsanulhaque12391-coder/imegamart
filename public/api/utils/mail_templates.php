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
 */
function mailLayout(string $heading, string $innerHtml, string $footerNote = ''): string
{
    $year = date('Y');
    $site = mailSiteHost() !== '' ? ' · ' . mailEsc(mailSiteHost()) : '';
    $heading = mailEsc($heading);
    $footer = $footerNote !== '' ? '<p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">' . mailEsc($footerNote) . '</p>' : '';

    return <<<HTML
<!doctype html>
<html lang="bn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{$heading}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7;">
  <tr><td style="background:#dc2626;padding:20px 24px;">
    <span style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.3px;">I Mega Mart</span>
  </td></tr>
  <tr><td style="padding:24px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans Bengali',sans-serif;color:#18181b;font-size:15px;line-height:1.75;">
    <h1 style="margin:0 0 14px;font-size:19px;line-height:1.5;color:#18181b;">{$heading}</h1>
    {$innerHtml}
    {$footer}
  </td></tr>
  <tr><td style="padding:16px 24px;background:#fafafa;border-top:1px solid #e4e4e7;font-family:system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans Bengali',sans-serif;font-size:12px;color:#71717a;line-height:1.6;">
    এটি একটি স্বয়ংক্রিয় বার্তা — এর উত্তর দেওয়ার প্রয়োজন নেই।<br>
    &copy; {$year} I Mega Mart{$site}
  </td></tr>
</table>
</td></tr></table>
</body></html>
HTML;
}

/**
 * Order received / confirmed.
 *
 * $order must come from authoritative DB records, never from the request body.
 * COD is never labelled paid.
 *
 * @param array $order  ['order_id','customer_name','total','subtotal','delivery',
 *                       'discount','payment','status','items'=>[['name','variant','qty','price','line_total']]]
 */
function mailOrderTemplate(array $order, string $event, string $trackUrl = ''): array
{
    $isConfirmed = $event === 'order_confirmed';
    $orderId = mailEsc((string) $order['order_id']);
    $name = mailEsc((string) ($order['customer_name'] ?? ''));

    // Subject and body must match the real state: "received" is not "confirmed".
    $subject = $isConfirmed
        ? "অর্ডার নিশ্চিত হয়েছে #{$order['order_id']} — I Mega Mart"
        : "অর্ডার পেয়েছি #{$order['order_id']} — I Mega Mart";
    $heading = $isConfirmed ? 'আপনার অর্ডার নিশ্চিত হয়েছে' : 'আপনার অর্ডার পেয়েছি';
    $lead = $isConfirmed
        ? 'আপনার অর্ডারটি যাচাই করে নিশ্চিত করা হয়েছে। শীঘ্রই ডেলিভারির ব্যবস্থা করা হবে।'
        : 'আপনার অর্ডারটি আমরা পেয়েছি। যাচাই শেষে ডেলিভারির ব্যবস্থা করা হবে।';

    $payment = strtolower((string) ($order['payment'] ?? 'cod'));
    // An unpaid COD order must never be described as paid.
    $paymentLabel = $payment === 'cod'
        ? 'ক্যাশ অন ডেলিভারি — পণ্য হাতে পেয়ে পরিশোধ করবেন'
        : strtoupper($payment) . ' — পেমেন্ট যাচাইয়ের অপেক্ষায়';
    if ($payment !== 'cod' && !empty($order['payment_verified'])) {
        $paymentLabel = strtoupper($payment) . ' — পেমেন্ট গৃহীত হয়েছে';
    }

    $rowsHtml = '';
    $rowsText = '';
    foreach (($order['items'] ?? []) as $item) {
        $itemName = mailEsc((string) ($item['name'] ?? ''));
        $variant = trim((string) ($item['variant'] ?? ''));
        $variantHtml = $variant !== '' ? '<br><span style="color:#71717a;font-size:13px;">' . mailEsc($variant) . '</span>' : '';
        $qty = (int) ($item['qty'] ?? 1);
        $lineTotal = (float) ($item['line_total'] ?? 0);
        $rowsHtml .= '<tr>'
            . '<td style="padding:10px 0;border-bottom:1px solid #f4f4f5;">' . $itemName . $variantHtml . '</td>'
            . '<td style="padding:10px 0;border-bottom:1px solid #f4f4f5;text-align:center;white-space:nowrap;">' . $qty . '</td>'
            . '<td style="padding:10px 0;border-bottom:1px solid #f4f4f5;text-align:right;white-space:nowrap;">' . mailMoney($lineTotal) . '</td>'
            . '</tr>';
        $rowsText .= "- {$item['name']}" . ($variant !== '' ? " ({$variant})" : '') . " x{$qty} = " . mailMoney($lineTotal) . "\n";
    }

    $subtotal = (float) ($order['subtotal'] ?? 0);
    $delivery = (float) ($order['delivery'] ?? 0);
    $discount = (float) ($order['discount'] ?? 0);
    $total = (float) ($order['total'] ?? 0);

    $totalsHtml = '<tr><td colspan="2" style="padding:8px 0;">পণ্যের মোট</td><td style="padding:8px 0;text-align:right;">' . mailMoney($subtotal) . '</td></tr>';
    if ($discount > 0) {
        $totalsHtml .= '<tr><td colspan="2" style="padding:4px 0;color:#16a34a;">ছাড়</td><td style="padding:4px 0;text-align:right;color:#16a34a;">−' . mailMoney($discount) . '</td></tr>';
    }
    $totalsHtml .= '<tr><td colspan="2" style="padding:4px 0;">ডেলিভারি চার্জ</td><td style="padding:4px 0;text-align:right;">' . mailMoney($delivery) . '</td></tr>'
        . '<tr><td colspan="2" style="padding:10px 0 0;font-weight:700;border-top:1px solid #e4e4e7;">সর্বমোট</td>'
        . '<td style="padding:10px 0 0;text-align:right;font-weight:700;border-top:1px solid #e4e4e7;">' . mailMoney($total) . '</td></tr>';

    // Only the existing authorised tracking flow — never a guessable order-detail URL.
    $trackHtml = '';
    $trackText = '';
    if ($trackUrl !== '') {
        $safeUrl = mailEsc($trackUrl);
        $trackHtml = '<p style="margin:20px 0 0;"><a href="' . $safeUrl . '" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">অর্ডার ট্র্যাক করুন</a></p>';
        $trackText = "\nঅর্ডার ট্র্যাক করুন: {$trackUrl}\n";
    }

    $inner = '<p style="margin:0 0 14px;">' . ($name !== '' ? $name . ', ' : '') . mailEsc($lead) . '</p>'
        . '<p style="margin:0 0 6px;"><strong>অর্ডার নম্বর:</strong> ' . $orderId . '</p>'
        . '<p style="margin:0 0 16px;"><strong>পেমেন্ট:</strong> ' . mailEsc($paymentLabel) . '</p>'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-collapse:collapse;">'
        . '<tr><th align="left" style="padding:0 0 8px;font-size:12px;text-transform:uppercase;color:#71717a;">পণ্য</th>'
        . '<th style="padding:0 0 8px;font-size:12px;text-transform:uppercase;color:#71717a;">পরিমাণ</th>'
        . '<th align="right" style="padding:0 0 8px;font-size:12px;text-transform:uppercase;color:#71717a;">মূল্য</th></tr>'
        . $rowsHtml . $totalsHtml . '</table>' . $trackHtml;

    $text = ($name !== '' ? "{$name},\n" : '') . $lead . "\n\n"
        . "অর্ডার নম্বর: {$order['order_id']}\n"
        . "পেমেন্ট: {$paymentLabel}\n\n"
        . $rowsText . "\n"
        . 'পণ্যের মোট: ' . mailMoney($subtotal) . "\n"
        . ($discount > 0 ? 'ছাড়: -' . mailMoney($discount) . "\n" : '')
        . 'ডেলিভারি চার্জ: ' . mailMoney($delivery) . "\n"
        . 'সর্বমোট: ' . mailMoney($total) . "\n"
        . $trackText
        . "\n— I Mega Mart";

    return ['subject' => $subject, 'html' => mailLayout($heading, $inner), 'text' => $text];
}

/** Customer email verification. */
function mailCustomerVerifyTemplate(string $name, string $verifyUrl, int $minutes): array
{
    $safeUrl = mailEsc($verifyUrl);
    $inner = '<p style="margin:0 0 14px;">' . (trim($name) !== '' ? mailEsc($name) . ', ' : '') . 'আপনার I Mega Mart অ্যাকাউন্ট চালু করতে নিচের বোতামে চাপ দিন।</p>'
        . '<p style="margin:0 0 18px;"><a href="' . $safeUrl . '" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">ইমেইল যাচাই করুন</a></p>'
        . '<p style="margin:0;font-size:13px;color:#71717a;">লিংকটি ' . $minutes . ' মিনিট পর মেয়াদোত্তীর্ণ হবে।</p>';

    return [
        'subject' => 'ইমেইল যাচাই করুন — I Mega Mart',
        'html' => mailLayout('ইমেইল যাচাই করুন', $inner, 'আপনি যদি অ্যাকাউন্ট খোলেননি, এই বার্তাটি উপেক্ষা করুন।'),
        'text' => (trim($name) !== '' ? "$name,\n" : '')
            . "আপনার I Mega Mart অ্যাকাউন্ট চালু করতে এই লিংকে যান:\n{$verifyUrl}\n\n"
            . "লিংকটি {$minutes} মিনিট পর মেয়াদোত্তীর্ণ হবে।\nআপনি যদি অ্যাকাউন্ট খোলেননি, এই বার্তাটি উপেক্ষা করুন।\n\n— I Mega Mart",
    ];
}

/** Password reset — used for both the customer and the admin profile. */
function mailPasswordResetTemplate(string $name, string $resetUrl, int $minutes, bool $isAdmin = false): array
{
    $safeUrl = mailEsc($resetUrl);
    $who = $isAdmin ? 'আপনার অ্যাডমিন অ্যাকাউন্টের' : 'আপনার অ্যাকাউন্টের';
    $inner = '<p style="margin:0 0 14px;">' . (trim($name) !== '' ? mailEsc($name) . ', ' : '') . mailEsc($who) . ' পাসওয়ার্ড রিসেট করার অনুরোধ পাওয়া গেছে।</p>'
        . '<p style="margin:0 0 18px;"><a href="' . $safeUrl . '" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;">নতুন পাসওয়ার্ড দিন</a></p>'
        . '<p style="margin:0;font-size:13px;color:#71717a;">লিংকটি ' . $minutes . ' মিনিট পর মেয়াদোত্তীর্ণ হবে এবং একবারই ব্যবহার করা যাবে।</p>';

    return [
        'subject' => ($isAdmin ? 'অ্যাডমিন পাসওয়ার্ড রিসেট' : 'পাসওয়ার্ড রিসেট') . ' — I Mega Mart',
        'html' => mailLayout('পাসওয়ার্ড রিসেট', $inner,
            'আপনি এই অনুরোধ না করে থাকলে কিছু করার দরকার নেই — আপনার পাসওয়ার্ড অপরিবর্তিত থাকবে।'),
        'text' => (trim($name) !== '' ? "$name,\n" : '')
            . "{$who} পাসওয়ার্ড রিসেট করার অনুরোধ পাওয়া গেছে।\n\n{$resetUrl}\n\n"
            . "লিংকটি {$minutes} মিনিট পর মেয়াদোত্তীর্ণ হবে এবং একবারই ব্যবহার করা যাবে।\n"
            . "আপনি এই অনুরোধ না করে থাকলে কিছু করার দরকার নেই।\n\n— I Mega Mart",
    ];
}

/** Security notice after a completed password change. Contains no token. */
function mailSecurityNoticeTemplate(string $name, string $whatHappened, string $whenLocal): array
{
    $inner = '<p style="margin:0 0 14px;">' . (trim($name) !== '' ? mailEsc($name) . ', ' : '') . mailEsc($whatHappened) . '</p>'
        . '<p style="margin:0 0 14px;"><strong>সময়:</strong> ' . mailEsc($whenLocal) . ' (ঢাকা)</p>'
        . '<p style="margin:0;font-size:14px;">এটি আপনি না করে থাকলে এখনই সহায়তার জন্য যোগাযোগ করুন।</p>';

    return [
        'subject' => 'নিরাপত্তা বিজ্ঞপ্তি — I Mega Mart',
        'html' => mailLayout('নিরাপত্তা বিজ্ঞপ্তি', $inner),
        'text' => (trim($name) !== '' ? "$name,\n" : '') . "$whatHappened\n\nসময়: $whenLocal (ঢাকা)\n"
            . "এটি আপনি না করে থাকলে এখনই সহায়তার জন্য যোগাযোগ করুন।\n\n— I Mega Mart",
    ];
}
