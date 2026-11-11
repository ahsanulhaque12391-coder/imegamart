# immbd.com audit #2 — 2026-11-09 (security, API exposure, meta tags, layout)

Scope: the live site behind Cloudflare (bundle `index-DlGa9hYS.js`, commit 4ed915a deployed today). Methods: 60+ HTTP probes with curl (sensitive files, headers, CORS, methods, every public API endpoint, XSS payloads), a static scan of `public/api/*.php`, rendered-DOM meta extraction and full-page screenshots of 12 routes at 390 px and 1440 px (Playwright), the repo's own `e2e/scripts/site-audit.mjs` (14 routes × 5 viewports), and Chrome at 1920 px. Read-only: nothing was changed on the server. Earlier today: `docs/audit/AUDIT-2026-11-09.md` (GA4/GSC/performance).

## Verdict

No critical or high finding. Secrets, dotfiles, directory listings, setup and debug endpoints are all closed; every write endpoint needs auth, the payment webhook checks its signature, CORS is an allow-list, cookies are Secure/HttpOnly/Strict, inputs are escaped and parameterised. The real gaps are **privacy and SEO plumbing**: order lookup by phone number alone, the product API handing out exact inventory and the "sold" padding, and every URL's first HTML still carrying the home page's title/description/canonical with a 200 for unknown pages. Layout is clean on all 70 page/viewport combinations tested.

## Findings, ranked

### 1. MEDIUM — Anyone who knows a customer's phone number can read their orders
`GET /api/track-order.php?phone=01XXXXXXXXX` (order ID optional) returns every order placed with that number: customer name, email, full address, district, totals, payment method, payment phone and transaction ID, tracking number and courier (`public/api/track-order.php:17-24, 87`). The 20/min rate limit stops bulk enumeration, but a targeted lookup needs only a phone number. Fix: require the order ID together with the phone (IDs like `IM1A00FFB76004` are unguessable), or send an SMS OTP before showing details, or mask address/email/transaction id in the phone-only view.

### 2. MEDIUM — First HTML of every URL is the home page (soft 404 + wrong canonical), still open from audit #1
Before JavaScript runs — which is what Googlebot, Bingbot and every link checker see first — `/shop`, `/product/*`, `/cart`, `/this-page-does-not-exist` and `/product/no-such-product` all return **200** with the home title, the home description and `<link rel="canonical" href="https://immbd.com">`. The rendered DOM is correct (unique title/description/canonical per page, verified in Playwright), so Google usually sorts it out after rendering, but it is why `/shop` sat in "Crawled – not indexed" and two legacy URLs are "Soft 404" in Search Console. `/cart`, `/checkout`, `/login`, the 404 page and "Product not found" render `robots: index, follow` with no `noindex`; they are only kept out by `robots.txt Disallow`, which prevents crawling but not indexing of the URL. The 404 and not-found pages are also HTTP 200.
Fix: route Googlebot/Bingbot through `prerender.php` as the social bots already are (its output for a product is correct: real title, Bengali description, `og:image`, Product/Offer/BreadcrumbList JSON-LD); have `prerender.php`/`boot.php` send **404** for unknown routes and unknown product slugs; add `<meta name="robots" content="noindex">` on cart, checkout, login, profile, 404 and not-found, and drop their `Disallow` lines so the noindex can be seen.

### 3. LOW/MEDIUM — Public product API exposes inventory and the "sold" padding
`/api/products.php` returns for every product `stock` (exact units, e.g. 50), `sold_base` (the manually set base the shop adds to real sales — the public already receives the summed `sold_count`), `sku`, `category_id`, `created_at`. A competitor can watch exact inventory; a customer who opens DevTools sees that "100 sold" comes from `sold_base`. `cost_price` is correctly **not** exposed. Fix in `public/api/products.php` (serve-time loop around line 312): unset `sold_base` after summing; send `stock` as a tri-state (`in_stock` / `low` / `out`) unless `show_stock_badge` is on for that product.

### 4. LOW — CSP permits `'unsafe-inline'` and `'unsafe-eval'` for scripts
Needed today by GTM and the inline boot script, but it means the CSP would not stop an injected `<script>`. Everything else in the policy is tight (default-src 'self', allow-listed third parties, framing blocked by X-Frame-Options DENY). Fix later with a per-request nonce on the boot script and GTM's nonce support; low priority while there is no reflected-input path (none found).

### 5. LOW — Include-only PHP files and helper entry points answer 200 when called directly
`/api/utils/env.php`, `/api/utils/db_config.php` (and the other utils/middleware files) execute and return an empty 200; `/prerender.php?path=…` and `/boot.php` are reachable directly. Nothing leaks (verified: empty bodies, escaped output), but they should not be web-callable. Fix: `Require all denied` for `api/utils/` and `api/middleware/` in `.htaccess`, or a `defined('IMM_APP') || exit;` guard line.

### 6. LOW — `/api/bkash/transactions.php` sends `Access-Control-Allow-Origin: *`
Harmless now (the endpoint answers 401 without the admin cookie, and `*` cannot carry credentials), but it bypasses the origin allow-list in `public/api/config.php:36-49`. Remove the header at `transactions.php:11`.

### 7. LOW — API JSON can be indexed
`robots.txt` must allow `products.php`, `categories.php`, `settings.php`, `reviews.php` so Google can render pages, but the responses carry no `X-Robots-Tag`, so the JSON itself is indexable (GSC already shows `http://www.immbd.com/api/products.php` crawled). Fix: `Header set X-Robots-Tag "noindex"` for `/api/` in `.htaccess`.

### 8. LOW — Meta-tag gaps on secondary pages
- `/checkout` renders with title "Cart | I Mega Mart" and h1 "Cart" when the cart is empty (same as `/cart`) — give the route its own title.
- No meta description on `/login`, `/cart`, the 404 page and "Product not found"; no Open Graph tags on login/cart/track/404 (fine once they are `noindex`).
- `<html lang="en">` and `og:locale en_US` while product descriptions and the product meta description are Bengali (`টেবিল বল হ্যাপি উইনার…`). Add `lang="bn"` on Bengali blocks (or bilingual descriptions) so screen readers and Google pick the right language.
- `twitter:card` is `summary` on home/shop although `og:image` is a 1200×630 brand image — `summary_large_image` renders better.
- The sitemap still lists the two mixed-case slugs `/product/Step-First-Walker-style` and `/product/Music-bouncer` (audit #1, finding 7).

### 9. INFO — Small things seen along the way
- Every unknown URL makes the app request `/api/admin-entry.php`, which answers 404 → one console error per 404 page (5 of 5 viewports in the site audit) and a visible hint of the hidden-admin mechanism in the Network tab. Move the probe behind a user action or accept the noise.
- Discount badges ("20% off") render at 11.5 px on phones — the repo's site audit flags 300 of them as tiny text (its threshold is 12 px). Bump to 12 px.
- Footer prints `info@immbd.com` and both phone numbers as plain text (scraper-friendly). Business choice.
- No `/.well-known/security.txt` (serves the SPA). Optional.
- Cloudflare: requests with `curl`/`python-requests`/HeadlessChrome user agents from one IP are challenged after a few hits (Bot Fight Mode) — expected; anyone testing the site with scripts will see 403 challenge pages.

### 10. INFO — Layout and positioning
No defect found. Observations, cosmetic only:
- Desktop (1440/1920): "All Products" shows 6 items in a 5-column grid, so one card sits alone on a second row; "New Arrivals" shows 2 cards and leaves 60 % of the row empty. Content-count driven — a 6-column grid at ≥1280 px, or hiding the second row until there are 10 products, would look tidier.
- "Help & policies" (the block before the footer) is lazily rendered: it appears only when scrolled near, so a fast scroll shows a short blank band (in full-page captures it is a 230–470 px gap). Give the lazy wrapper a smaller `min-height` or render it eagerly — it is small.
- Empty states (cart, checkout, product not found) keep `main` at `min-height: 100vh`, leaving ~650 px of blank page before the footer on desktop. Cosmetic.
- Mobile bottom nav (fixed, 66 px) never covers the footer's last line (the copyright ends 20–66 px above it on home/product/shop at 390 px); the WhatsApp FAB and the cart FAB stay clear of card buttons.

## Checked and fine

**Exposure.** `/.env`, `/private/.env` → 406 (blocked at the edge/WAF); `/.git/HEAD`, `/.git/config`, `/.htaccess` → 403; `/api/`, `/api/utils/`, `/api/admin/`, `/uploads/`, `/uploads/products/`, `/logs/`, `/logs/server.log`, `/assets/` → 403 (no directory listing); `/api/setup.php` → 503 "Setup is disabled: SETUP_KEY is not configured"; `/api/dev-login.php`, `/api/config.local.php`, `/api/bkash/debug.php` → 404; no `phpinfo`, no source maps, no `X-Powered-By`, origin server header hidden behind Cloudflare; `TRACE` → 405.

**Headers (origin and edge identical).** `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`, `Content-Security-Policy` (default-src 'self', allow-listed GTM/GA/Meta/TikTok/bKash/fonts), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/mic/geo/payment/usb… all off), `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `X-XSS-Protection: 0` (correct modern value). Cloudflare adds HTTP/3, Early Hints and speculation rules.

**CORS.** Allow-list = the site's own origin only (`public/api/config.php:36-49`); a preflight with `Origin: https://evil.example` on `orders.php` gets methods/headers but **no** `Access-Control-Allow-Origin`, so browsers refuse. Credentials are allowed only for allow-listed origins.

**Auth on the API (live, no cookie).** `orders.php` → 401; `courier/payment.php` → 401; `bkash/transactions.php` → 401; `upload.php` requires `requireAdmin(['admin','moderator'])` and rejects GET (405); `customer-auth.php`, `product-presence.php`, `track/identity.php` → 405 on GET; every file in `api/admin/` calls `requireAdmin`/`requireAdminUser` (static check, all files) and the live paths answer 404 unless the hidden admin entry is used; `health.php` returns only `{"status":"ok"}` without the admin role.

**Payments.** The PayPulse webhook verifies the HMAC signature over the raw body and the event id before touching an order (`api/paypulse/webhook.php:76-110`), answers 401 on a bad signature and 405 on GET. The bKash callback executes/queries the payment server-side and applies it only if bKash confirms (`api/bkash/callback.php`).

**Input handling.** Prerender output is escaped: `/product/<script>…` → 404 with nothing reflected, `/shop?q=<img onerror>` → 200 with nothing reflected, `?x="><script>` → 406 from the WAF. No superglobal is echoed anywhere in `public/api`; no `eval`/`system`/`unserialize`; the 20 non-prepared SQL statements use integer-clamped limits (`sms.php:88`), fixed table/column lists (`backup.php`, `products.php:156`, `payment.php:421`) or admin-only maintenance — every user-supplied value goes through prepared statements.

**Abuse limits.** Rate limits on order tracking (20/min), review submission (5/5 min, moderated: pending → approved, email never shown), customer auth, admin login/forgot/reset/MFA/verify, coupons, checkout drafts, SMS/Telegram/test-email admin tools; keyed on the real client IP behind Cloudflare since this morning. Cloudflare Bot Fight Mode + today's WAF rule (Managed Challenge for non-Bangladesh page visitors; verified bots and `/api/` exempt — Googlebot live test passed).

**Cookies & CSRF.** `setcookie(... secure, httponly, samesite=Strict)` for every auth cookie (`api/utils/cookies.php:42-47`); CSRF token middleware for state-changing requests (`api/middleware/auth.php`, `api/auth.php`).

**Uploads.** MIME allow-list via `finfo` (jpeg/png/webp/gif, mp4/webm/mov), server size limits, admin-only, unique date+hash file names (`api/upload.php:110-115`).

**TLS/transport.** Cloudflare Full (strict) to a valid origin certificate, min TLS 1.2, `http://` → 301 `https://`, `www.` → 301 root (verified this morning).

**What the frontend calls.** `products.php`, `categories.php`, `settings.php`, `tracking-config.php`, `reviews.php`, `product-presence.php`, `courier/payment.php?public=1` and, on unknown routes, `admin-entry.php`. All are intentionally public reads; none returns a secret (`tracking-config.php` exposes the GTM/GA4/Meta/TikTok IDs, which are public by nature; `settings.php` exposes contact info, delivery charges, banners). The only over-sharing is finding 3.

**Meta tags, rendered DOM (Playwright).** Unique title + description + self-canonical + `robots index,follow,max-image-preview:large` on `/`, `/shop`, `/product/*`, `/contact`, `/faq`, `/privacy-policy`, `/track-order`; Open Graph (`og:title/description/type/url/image/site_name/locale`) and Twitter card on home/shop/product/contact/faq/privacy; JSON-LD `WebSite` + `Organization` (home), `Product` + `BreadcrumbList` (product, price 1080 BDT, InStock), `FAQPage` (faq) — all parse; one `h1` per page; `viewport`, `theme-color #D71A28`, SVG + 32/48 PNG favicons, `apple-touch-icon`, preconnects for fonts. `robots.txt` sane (allows the four API reads the SPA needs, blocks cart/checkout/login/profile/bkash), sitemap 18 URLs, submitted. The Facebook/WhatsApp crawler gets correct server-rendered product tags via `prerender.php`. Search Console live test of a product URL today: "URL is available to Google", Product snippets / Merchant listings / Breadcrumbs valid.

**Layout, measured.** 12 routes (`/`, `/shop`, product, `/cart`, `/checkout`, `/track-order`, `/contact`, `/faq`, `/login`, `/privacy-policy`, 404, product-not-found) at 390 px and 1440 px: `scrollWidth == viewport` everywhere (no horizontal scroll), 0 elements wider than the viewport, 0 broken images, 0 console errors except the `admin-entry.php` 404 on unknown routes, 0 failed requests. `e2e/scripts/site-audit.mjs` on the live site, 70 page/viewport combinations (360/390/768/1280/1440): no overflow, no broken images, no tap target under 44 px, no failed requests — only the 11.5 px discount badges (finding 9) and the same 404-page console error. Chrome at 1920 px: header, category bar, hero, product grid and footer aligned to the 1248 px container.

## Fix log — 2026-11-11

Correction to finding 1: the deployed code already splits the lookup in two (phone → summary without name/address/payment; phone + order ID → full detail). The gap was that the summary printed the full order ID, which is all the detail call needs, so a phone number alone still unlocked everything.

| # | Fix | Where |
|---|---|---|
| 1 | Summary rows carry **no order id** — only date, status, total and item count (a masked id was tried first and dropped: the id has six random characters, and a mask that shows five leaves 31 guesses). Full details need the id from the customer's SMS. Tracking and profile rows no longer link to a detail view and say so. | `api/track-order.php`, `src/pages/TrackOrderPage.tsx`, `src/pages/CustomerProfilePage.tsx`, `src/lib/i18n.ts` |
| 2 | Every SPA route is served by `boot.php`: unknown paths and unknown product slugs get HTTP **404**, every known page gets its own `canonical` + `og:url` in the first HTML. A product slug that cannot be checked (database down) is served as a page, never as a 404. Social bots keep `prerender.php`; Googlebot keeps the rendered DOM (already correct) — it is not sent to the thin prerender page. Cart/checkout/login/profile/404 already carried `noindex` from the app; the static `index, follow` tag sits beside it and Google applies the stricter one. The hidden admin path also answers 404 with a working shell, on purpose: a 200 only there would give the path away. Missing files under `/assets/`, `/brand/` and root-level images bypass `boot.php` and get the server's own uncached 404 — the shell's 404 would have gone out with those paths' long cache lifetime. Covered by `tests/php/test_boot_routes.php`. | `public/boot.php`, `public/.htaccess` |
| 3 | `sold_base` is dropped from the public payload (admin keeps it). `stock` (product and variants) is capped at **100** unless the product shows its stock badge. Partial by necessity: the storefront uses `stock` as the cart's quantity limit and the server allows 100 per line, so a lower cap would be a purchase limit — the shop's decision. Exact stock of 100 or less is therefore still readable. Admin screens now always fetch their own product list (`getProducts({ fresh: true })`), so the capped public copy can never fill the product form and be saved back. | `api/products.php`, `src/services/api.ts`, `src/pages/admin/*` |
| 4 | CSP nonces — **not done**: needs GTM nonce plumbing and would risk the tracking stack. Left as is. | — |
| 5 | `api/utils/*` and `api/middleware/*` answer 403 directly. `prerender.php`/`boot.php` stay reachable (they are the route handlers). | `.htaccess` |
| 6 | Wildcard CORS header removed; `config.php`'s allow-list applies. | `api/bkash/transactions.php` |
| 7 | `X-Robots-Tag: noindex` on every `/api/` response. | `.htaccess` |
| 8 | `twitter:card` → `summary_large_image` on home/shop/contact/FAQ/policies and the static shell; product descriptions get `lang="bn"` when they contain Bengali; product slugs are lower-cased in the API, sitemap, prerender and boot canonical (lookups are case-insensitive, so old links still resolve). Checkout title was already correct (empty cart shows the cart). Descriptions on noindex pages: skipped. | `src/pages/*`, `index.html`, `src/pages/ProductPage.tsx`, `api/products.php`, `api/sitemap.php`, `prerender.php` |
| 9 | Discount badges 11.5 → 12 px. The `admin-entry.php` probe on unknown routes is by design; left. | `src/components/product/ProductCard.tsx` |
| 10 | Lazy sections now render 600 px ahead of the viewport instead of 200 px, so a fast scroll no longer meets the blank band. Grid column counts and empty-state heights are design choices; left. | `src/components/ui/lazy-section.tsx` |
| — | Found while testing fix 2, not in the audit: `boot.php` had stopped putting the hero `<img>` into the first HTML when the shell was restyled (it searched for the old inline style). The preload still worked, so only the "parser-discovered LCP image" part was lost. It now matches the box by id. | `public/boot.php` |

## Not checked

- Logged-in flows (customer profile, admin panel), order placement, bKash/PayPulse live payments — would create real data.
- Brute-force resistance of the hidden admin entry path beyond observing that wrong guesses return a 404 JSON body.
- Server-side files not in the repo (only paths derivable from the repo were probed).
- Performance/Lighthouse (audit #1 covers it; today's image work changed the product page LCP input — re-measure after a day of cache warm-up).

## Suggested order of work

1. Order lookup: require order ID + phone, or OTP (finding 1) — 30 min.
2. Googlebot through `prerender.php`, real 404s, `noindex` on cart/checkout/login/404, drop the matching `Disallow` lines (finding 2) — 1–2 h; then request indexing for `/shop`.
3. Strip `sold_base` / exact `stock` from the public product payload (finding 3) — 15 min.
4. `.htaccess`: deny `api/utils/` + `api/middleware/`, `X-Robots-Tag: noindex` on `/api/` (findings 5, 7) — 10 min.
5. Checkout title, `lang="bn"` on Bengali blocks, `summary_large_image`, 12 px badges, lowercase the two slugs (findings 8, 9) — 30 min.
