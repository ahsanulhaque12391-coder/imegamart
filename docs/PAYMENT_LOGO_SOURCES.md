# Payment provider logos — where each file came from

Retrieved **2026-09-14** directly from each provider's own website. Every logo
the site shows comes from `src/components/payment/PaymentLogo.tsx`, which reads
only these files.

## Sources

| Provider | File in this project | Official source | Page it appears on | Format | SHA-256 |
|---|---|---|---|---|---|
| bKash | `src/assets/payment/bkash-logo-white.svg` | Inline SVG `<title>bKash Logo</title>` inside the header `a.navbar-brand` | https://www.bkash.com/ | SVG vector, `viewBox="0 0 122 54"` | project file `c48a8b465b14bf8a26af3706fb162e23cbe289bde011ad0def0178d10b2e5973`; source as served `55402fdc83972a69eeaf4c9bea31c1d3abdc121d161dd45f76c5db485f7da9cc` |
| Nagad | `src/assets/payment/nagad-logo.png` | https://nagad.com.bd/_nuxt/img/new-logo.14fe8a5.png | https://nagad.com.bd/ (site header) and https://nagad.com.bd/bn/media-center | PNG 2400×1086, transparent | `37ac50dff6838644b8b58133161479c8757ed1fe590b492d7d81f8791b41674a` (byte-identical to the source) |
| Rocket (Dutch-Bangla Bank) | `src/assets/payment/rocket-logo.png` | https://www.dutchbanglabank.com/img/mlogo.png | https://www.dutchbanglabank.com/rocket/rocket.html and https://www.dutchbanglabank.com/rocket/about.html | PNG 278×86, transparent | `0392d6a1cd1a48422dc0c337b7f0d9fde6e622dce7bf4bdeeb38e76909593fa9` (byte-identical to the source) |
| upay | `src/assets/payment/upay-logo.png` | https://www.upaybd.com/images/Upay-logo-revised-new.png (retrieved 2026-09-15) | https://www.upaybd.com/ — the desktop site-header logo (`alt="Upay"`) | PNG 94×94 | `d656d618a3957f9f36a3f6ad99d607572d4f3b21023a83f3436c60c7d83b7dd2` (byte-identical to the source) |

The official spelling used in all text is **upay** (lower case), as the
provider writes it; `alt="Upay"` on upaybd.com is only the image's alt text.

## The one change, and why

bKash serves its site logo with `fill="currentColor"`. bkash.com renders it
white (`.navbar-dark .navbar-brand{color:#fff}` in
`https://www.bkash.com/css/website.1c1f249257d8d776ece3f3bc71d38758.css`) on its
brand pink (`.bg-primary`, `--bkash-primary-rgb: 226,19,110` = `#E2136E`, the
same file). The project file replaces the colour token `currentColor` with
`#FFFFFF` — nothing else; the paths, viewBox and proportions are untouched
(verified with `diff`). The component shows it on `#E2136E`, as bkash.com does.

The Nagad, Rocket and upay files are unmodified.

The site serves Rocket from `rocket-logo.webp`: the source PNG scaled proportionally to 152×47
(twice the 76px slot) and saved as lossless WebP, 9.6 KB instead of 32 KB
(SHA-256 `45f9cce06e37479de5dcdf1d68e3009ec456bc137624a2fad7ad40996f64b677`). The source PNG stays in the project.

Nagad is served from `nagad-logo.webp` in the same way: scaled proportionally to 160×72 and saved as
WebP with 128 colours, 2.8 KB instead of 12 KB (SHA-256
`d1c87e2069df8629b1d9865a99d2a94ece6cb58f7337a052d63552f6d3931d1c`).

## How they are displayed

- Proportional scaling only: each file is fitted inside the same slot
  (60×24 small, 76×32 medium) with `min(slotW/w, slotH/h)`, so a square mark
  (upay) and a wide lockup (Rocket) read at a similar weight. No cropping,
  stretching, recolouring, CSS filters or tinting.
- Clear space: the bKash tile's padding; the others keep their own margins.
- Each logo has alternative text (“upay লোগো”) and sits next to the readable
  provider name.
- The bKash SVG is inlined by Vite as a `data:image/svg+xml` URI; the PNGs are
  bundled files under `/assets/`. Both load from this site only (e2e asserts it).

## Which methods a customer can choose

Checkouts show all four wallets. A wallet is selectable only when it is
switched on and has its own Send Money number saved (bKash in merchant mode is
the gateway and needs no number). Otherwise its card stays visible, logo
unfiltered, marked “এই মুহূর্তে চালু নেই”, and cannot be chosen. The same rule
runs on the server (`public/api/utils/payment_availability.php`), so
`orders.php` refuses an unavailable method with `payment_unavailable` (422)
instead of routing it anywhere else. A submitted transaction ID leaves the
order pending until staff verify it.

| Method | Flow | Switched on/off in | Needs |
|---|---|---|---|
| COD | Cash on delivery | Settings → Payment | — |
| bKash | Send Money, or the bKash merchant gateway | Courier & Payment → bKash (holds the gateway credentials) | a bKash number (Send Money) or merchant credentials in the private backend |
| Nagad | Send Money (manual) | Settings → Payment | a Nagad number |
| Rocket | Send Money (manual) | Settings → Payment | a Rocket number |
| upay | Send Money (manual) — no upay gateway integration exists | Settings → Payment | a upay number; the charge is 0 until the shop sets it |

### Why only Rocket appeared before (2026-09-15)

- **bKash** — its Courier & Payment switch was off (`payment_settings.bkash.is_enabled = 0`),
  which hid bKash entirely, Send Money included, although a bKash number was
  saved in Settings → Payment. The two screens were not connected.
- **Nagad** — a stale `payment_settings.nagad` row with `is_enabled = 0`, and no
  admin screen could switch it back on.
- **upay** — never implemented: no method id, server allow-list, settings,
  admin fields or logo.
- **Rocket** — its row was on and its number saved, so it was the only one shown.
- Also: `orders.php` did not check availability, so a hidden method could still
  be submitted through the API. It now does.
- Also: Quick Checkout read the shop's settings once (`getSiteSettings()`), so a
  first-time visitor who opened it before the settings arrived saw no wallet
  numbers — every wallet hidden (now: marked unavailable) until something
  re-rendered. It now uses the reactive `useSiteSettings()`, like the cart checkout.
- Also: the API's 5-minute response cache (`middleware/cache.php`) used one
  shared temp directory and un-namespaced keys (`settings:all`). Two installs on
  one machine — here the local site and the staging copy; on hosting, staging +
  live in one account or a server without per-user `/tmp` — served each other's
  settings, so a shop could show another install's payment numbers, or none
  (every wallet unavailable). Keys and the cache directory are now per
  installation (`test_cache_namespace.php`).

## Gaps — please confirm with the providers

- None of the four sites publishes a brand-asset download or logo usage
  guideline that could be found (homepages, Nagad's media centre, DBBL's
  Rocket pages and upaybd.com were checked). Third-party logo sites (seeklogo,
  Brandfetch, logo.dev and similar) were deliberately **not** used.
- No SVG is published for Nagad, Rocket or upay. Rocket's official file is
  278×86 and upay's 94×94 — sharp at the sizes used here (24–32 px tall, up to
  about 3× density), but larger official files would be needed for print or
  hero use. upaybd.com's mobile header uses a second file
  (`upay-logo-2024.png`, 95×95); the desktop header file was chosen.
- Merchant agreements may carry their own logo rules; check them before any
  marketing use beyond identifying the payment method.

## Replaced files

`src/assets/bkash.webp` (64×34) and `src/assets/nagad.webp` (64×64) arrived with
the project and had no traceable source. They are no longer used. Rocket
previously had no logo at all (a generic wallet icon).
