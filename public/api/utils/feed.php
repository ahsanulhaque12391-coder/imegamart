<?php
/**
 * What the Meta and Google feeds share.
 */

require_once __DIR__ . '/order_lines.php';

/** Catalogue text as plain text: the database keeps names escaped ("&amp;") and descriptions as HTML. */
function feedText(?string $stored): string
{
    return trim(html_entity_decode(strip_tags((string) $stored), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
}

/**
 * One variant as a feed item describes it: named in the title, with its colour
 * and size as their own fields, and its own photos before the product's, in the
 * order the product page shows them.
 *
 * @return array{title: string, color: string, size: string, images: list<string>}
 */
function feedVariant(string $productName, array $productImages, array $variant): array
{
    $label = orderVariantLabel($variant);
    $own = [...(is_array($variant['images'] ?? null) ? $variant['images'] : []), $variant['image'] ?? ''];
    return [
        'title' => $label === '' ? $productName : "$productName — $label",
        'color' => trim((string) ($variant['color'] ?? '')),
        'size' => trim((string) ($variant['size'] ?? '')),
        'images' => array_values(array_unique(array_filter([...$own, ...$productImages], static fn ($url) => is_string($url) && $url !== ''))),
    ];
}
