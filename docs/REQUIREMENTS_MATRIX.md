# Requirements matrix

Every requirement is marked **Implemented + tested**, **Implemented, not externally
verified**, **Not implemented**, or **Blocked** with the exact missing dependency.

"Tested" means one of three things:
- a test in `tests/php/`, `src/test/` or `e2e/` exercises it;
- it was verified over HTTP against the running local site;
- it was driven in a real browser.

It never means the code merely compiles. **Nothing here was tested on the live
production site** (see "Production status" at the end).

## Test totals — release `rahammega100`, 2026-09-15, local

| Suite | Result |
|---|---|
| PHP (`php -d extension=gd tests/php/run.php`) | **1,354 passed, 0 failed** (74 new: schema health, repair and the masked browser, in a throwaway DB and over HTTP). Without GD the image suite reports SKIPPED; everything else runs |
| Vitest | **129 passed**, 9 files |
| Playwright e2e, chrome-desktop, `rahammega100` build | **51 passed, 2 skipped** (per-project layout skips). The four-project row below is from `deploymega01` |
| Playwright e2e, full suite on the final build | **195 passed, 15 skipped, 2 failed**. Both failures were the new scroll-position test: it read the scroll position while the site's smooth scroll was still animating (a test defect, not an app one). After fixing the test, `quick-checkout-payments.spec.ts` was rerun on all four projects. chrome-desktop, chrome-mobile-390 and webkit-iphone passed 5/5 each. firefox-desktop failed once in a run straddling a Windows standby (17:18–20:43; 90 s page-load timeouts), then passed; its method-switching test failed once right after resume and then passed 3/3 on repeat |
| TypeScript | clean |
| ESLint | 0 errors, 23 warnings (style warnings) |
| Mobile audit 320/360/390/430/768/1366 | Before: 4 findings. After: 0 (Chromium emulation) |
| Control audit, storefront | 32 page views, 1,199 controls: 0 unnamed, 0 bad href, 0 covered, 0 page errors, 0 dead links (only the skip link is "small", as intended) |
| Control audit, admin | Not rerun this release. Last result: 34 page views, 1,209 controls, all 0. No admin page structure changed except the Leads capture field in the API |
| Checkout regression | As-received copy: 6 vulnerable. Patched copy: 0 vulnerable. `deploy/checkout-security/verify-*.txt` |

The PHP total needs the local MySQL (3306) and site (http://localhost:8090)
running. Without them, the DB and HTTP suites print `SKIPPED` and the run still
reports 0 failed, at roughly 194 passes. Check the count, not just the exit code.

The two audit runs exclude the skip link. It is 1 px only until it receives
keyboard focus, which is intended.

### The 15 skipped e2e tests

Each is a deliberate per-project `test.skip`: the test covers a layout that the
skipped project does not have. None is a skip for flakiness.

| Test | Runs on | Skipped on | Count |
|---|---|---|---|
| Storefront width sweep (360/390/430/768/desktop) | chrome-desktop only. It resizes through every width itself, so the other projects would repeat it | chrome-mobile-390, firefox-desktop, webkit-iphone | 3 |
| Keyboard Tab order | desktop projects | chrome-mobile-390, webkit-iphone. No hardware keyboard, and iOS Safari does not Tab to links by default | 2 |
| Language switch in the phone menu | mobile projects | the 2 desktop projects, where that menu does not exist | 2 |
| Language switch in the desktop header | desktop projects | the 2 mobile projects, where the header control is hidden | 2 |
| Shop filters in the desktop sidebar (URL-held, survive Back) | desktop projects | the 2 mobile projects, which use the filter sheet instead | 2 |
| Mobile filter sheet (dialog, Escape) | mobile projects | the 2 desktop projects, which have no sheet | 2 |
| Product-video overflow sweep | desktop projects | the 2 mobile projects. The sweep resizes to the mobile widths itself | 2 |

---

## Product video (YouTube)

| Requirement | Status | Evidence |
|---|---|---|
| Trace admin → DB → storefront, find the root cause | Implemented + tested | **Root cause:** `products.php` sent `Cache-Control: max-age=60`, and the storefront's in-memory product query was never invalidated after an admin save. A just-saved video therefore disappeared on re-opening the product and on reload, until the cached copy expired. Now it sends `no-cache` + ETag (304 when unchanged), and admin save/delete invalidates the storefront query. `test_http_product_media.php` asserts revalidation. Before and after screenshots taken |
| URL parser with an allowlist | Implemented + tested | `productMediaParseUrl()` (PHP) and `parseYouTubeUrl()` (TS) accept only youtube.com / m. / music. / youtube-nocookie.com / youtu.be. Rejected: http, credentials, lookalike hosts, bad IDs. Covered by `test_product_media.php` and `youtube.test.ts` |
| Store a canonical value, generate the embed URL | Implemented + tested | Stored as `{type, videoId, format, url}`. The embed URL is built from the ID, never from the saved string. Old records are sanitised on read |
| Validation messages in Bangla, max 10 items, no duplicates | Implemented + tested | 422 with `field: media`. The admin gets an inline message and cannot add a duplicate |
| "পণ্যের ভিডিও" tab, photos first | Implemented + tested | `ProductMediaGallery.tsx`. e2e `media-and-payments.spec.ts` |
| 16:9 with a 200 px minimum; Shorts in 9:16 | Implemented + tested | `aspect-video min-h-[200px]`. e2e measures the box at every project width |
| No layout shift | Implemented + tested | The facade and the player occupy the same box. e2e compares its size before and after play |
| Playback only when the user starts it; inline on mobile; no autoplay with sound | Implemented + tested | Click-to-load facade. `playsinline=1`. Nothing loads until the click |
| Real playback | Implemented + tested | Real YouTube reported `playing` in Chrome, Firefox and WebKit, and in Chrome at 390 px (`playback.cjs`) |
| Fullscreen | **Chrome + WebKit: Implemented + tested. Firefox: not verified** | 2026-09-15 (`fullscreen.cjs`): a real click on YouTube's own fullscreen button (found by its accessible name, "'ফুল স্ক্রিন' মোডে দেখুন") made the player the page's fullscreen element in **Chrome** and **WebKit**, and it exited cleanly. The earlier "cannot be automated" note was wrong: the old script looked for the class `.ytp-fullscreen-button`, which YouTube's current player no longer uses. **Firefox (headless):** the site blocks nothing. The iframe has `allowfullscreen`, `document.fullscreenEnabled` is `true` inside it, and no `fullscreenerror` fires. Headless Firefox can enter fullscreen, both from a plain cross-origin iframe and from a plain YouTube embed. But on the product page, YouTube's button never requests fullscreen, and a pointer click can land on Firefox's own picture-in-picture toggle instead. Root cause not isolated: YouTube's player could not be driven in API mode on a bare page. **Needs one manual check in desktop Firefox** |
| Stops when the viewer switches away | Implemented + tested | The player is destroyed when the viewer leaves the tab or the page (0 iframes remain afterwards). Covered by e2e and the real-playback run |
| Errors in Bangla, plus a "YouTube-এ দেখুন" link | Implemented + tested | Mapped per IFrame API code: 2 (invalid ID), 100 (removed/private), 101/150 (embedding not allowed) and 153 (missing referrer), plus a load failure; any other code gets a generic message. The link appears wherever the video may still play on YouTube itself (101/150, 153, load failure, other codes). It is deliberately absent for 2 and 100, where there is nothing to watch. A real removed video returned 150 and showed the message and link |
| CSP, Permissions-Policy, referrer | Implemented + tested | `script-src` adds `https://www.youtube.com` for the IFrame API. `frame-src` allows youtube-nocookie/youtube/vimeo. Permissions-Policy delegates autoplay/encrypted-media/fullscreen/picture-in-picture to those players only. `Referrer-Policy: strict-origin-when-cross-origin` keeps the origin YouTube requires |
| Consent | Implemented + tested | The privacy-enhanced host `youtube-nocookie.com`. The thumbnail is fetched from YouTube only after consent is accepted; before that, a neutral placeholder is shown |
| No API secret in the frontend | Implemented + tested | The IFrame Player API needs no key; no key exists in the code or the bundle |

## Payment logos

| Requirement | Status | Evidence |
|---|---|---|
| Authentic files, stored locally, source recorded | Implemented + tested | `src/assets/payment/` — bKash, Nagad, Rocket and upay. Sources, dates and SHA-256 in `docs/PAYMENT_LOGO_SOURCES.md` |
| No redraw, recolouring, filters or emoji | Implemented + tested | Files used as downloaded. The white bKash mark sits on bKash's own `#E2136E`, as the brand guide shows it. The emoji in the admin payment tab were removed |
| One shared component everywhere, with labels and alt text | Implemented + tested | `PaymentLogo` / `PaymentMethodName` used in checkout, quick checkout, footer, confirmation, tracking, product page, admin orders and admin payment settings. Each file is fitted into one slot without cropping (e2e checks the rendered ratio and that all four load from this site) |
| All four wallets shown; availability is real | Implemented + tested | `paymentOptions()` (client) and `utils/payment_availability.php` (server) apply one rule: switched on + own number (bKash merchant: gateway). Unavailable cards stay visible and disabled; `orders.php` refuses them with `payment_unavailable`. Vitest `paymentOptions.test.ts`, PHP `test_payment_availability.php` / `test_http_payment_methods.php`, e2e `quick-checkout-payments.spec.ts`. Why only Rocket showed before: `PAYMENT_LOGO_SOURCES.md` |
| One install's cached settings never reach another | Implemented + tested | `middleware/cache.php` namespaces keys and its temp directory per installation (API path + database), so a staging copy on the same host cannot swap in its payment numbers. `test_cache_namespace.php` |
| No implied unimplemented gateways | Implemented + tested | Nagad, Rocket and upay are labelled manual Send Money; upay has no gateway integration. bKash shows "gateway" only when the merchant gateway is enabled. A TxnID never marks an order paid |
| Quick Checkout redesign | Implemented + tested | One page: summary → delivery → payment cards (Send Money details inline) → totals → one method-worded action. Two columns from `md`, bottom sheet on phones with a safe-area footer and keyboard-aware height; flex centring (no transform) and scrollbar compensation stop the shake. Method, wallet inputs and delivery details survive switching and reopening. Inputs are 16px at every width (the base form rule is now a `:where()` default, so `.field-control` wins). Wallet availability follows the shop settings reactively, so a first visit never shows empty numbers |

## Checkout security

| Requirement | Status | Evidence |
|---|---|---|
| Authoritative catalogue data on every path | Implemented + tested | `utils/order_lines.php`. Name, price, variant and stock come from the catalogue under `FOR UPDATE`. Quantity must be a whole number from 1 to 100, with at most 50 lines and stock counted across lines. The delivery charge and total are computed on the server |
| Rejected requests leave nothing behind | Implemented + tested | `test_http_checkout_lines.php`: for each forged shape, no order, no stock change, no outbox row and no purchase event |
| Gateway amount equals the order | Implemented + tested | Order-first bKash (`utils/bkash_binding.php`): the order exists first, bKash is charged exactly its total, and it becomes paid only on an exact paisa match. Mismatch, reused payment, wrong invoice and cancel are covered by `test_http_bkash_gateway.php` against a local bKash test double. Cancel restores stock |
| `bkash/token.php` include-time defect | Implemented + tested on the branch | It ran its endpoint code on every `require`, so as received the merchant checkout could never open or complete. Now guarded to run only when requested directly |
| `courier/payment.php` could confirm any order with a ৳1 payment | Implemented + tested | Bound to the order and its exact total |
| Minimal production package | Prepared, **not deployed** | `deploy/checkout-security/`: 5 files, no dependencies, no migration, with a patch, verify script, regression output and rollback |

## §2 Server-only credentials

| Requirement | Status | Evidence |
|---|---|---|
| MIM credentials only in a private `.env` outside the doc root | Implemented + tested | `utils/env.php`. `test_security.php` asserts no export to `getenv`/`$_ENV`/`$_SERVER` |
| Explicit `.env` path resolution for web + CLI | Implemented + tested | `IMEGAMART_ENV_FILE` is exclusive: no silent fallback |
| `.env` out of Git; only a placeholder `.env.example` | Implemented + tested | `git check-ignore` verified |
| Not fetchable over HTTP | Implemented + tested | `test_http_gate.php` probes 5 paths, including traversal |
| Absent from build artefacts | Implemented + tested | `grep` over `dist/` after a real build |
| Admin sees indicators only, never the key | Implemented + tested | `envPresence()` returns booleans |
| All MIM requests from PHP over verified HTTPS | Implemented + tested | `CURLOPT_SSL_VERIFYPEER`; an `http://` override falls back |
| Redacted diagnostics | Implemented + tested | `MimSmsProvider::redact()` |

## §3 MIM contract

| Requirement | Status | Evidence |
|---|---|---|
| Verify the real contract | Implemented + tested | MiMSMS API v2.1 Postman collection; `ORDER_GUARD_SMS.md` |
| Non-masking sender configuration | Implemented + tested | `senderName` is required even for numeric senders |
| Error-code table | **Blocked** | MIM publishes only the success shape. Failures are classified by HTTP status |
| Idempotency support | **Blocked** | The API has none. Duplicate suppression is ours (`sms_outbox` unique key) |
| Live sending works | **Blocked** | Needs IP/domain whitelisting and an activated API key. No live SMS was ever sent |

## §4 Authoritative order gate

| Requirement | Status | Evidence |
|---|---|---|
| Enforced before order/payment/stock/notification | Implemented + tested | `test_http_gate.php` |
| Bengali digits, separators, country codes normalised | Implemented + tested | `test_phone.php`, `phone.test.ts` |
| No silent truncation | Implemented + tested | Over-long numbers are rejected, not repaired |
| Invalid → Bangla correction, no order/SMS | Implemented + tested | HTTP 422 verified |
| Blacklist blocks, no SMS | Implemented + tested | `test_guard_db.php` |
| Suspicious pattern blocks + records attempt only | Implemented + tested | No order, review row or outbox row |
| Behavioural suspicion → Needs Review | Implemented + tested | HTTP 202; no stock/SMS/analytics effect |
| Repeated abuse → temporary restriction | Implemented + tested | 5 attempts in 10 min → 30 min cooldown |
| Direct API cannot bypass | Implemented + tested | Forged POSTs |
| Inline field behaviour; server rejection stays inline | Implemented + tested | e2e |
| Every order line is a catalogue product at the catalogue price and name | Implemented + tested | Was a live defect (a ৳1 "iPhone 15 Pro Max"; a stored "FORGED iPhone 15"). See Checkout security |

## §5 Attempts, review, reversible blocking

| Requirement | Status | Evidence |
|---|---|---|
| Blocked attempts stored separately from orders | Implemented + tested | `order_guard_attempts`, `order_review_queue` |
| Trusted IP only; forged headers ignored | Implemented + tested | `test_security.php` + HTTP |
| Temporary, proportionate restrictions; shared IPs not punished | Implemented + tested | `test_guard_db.php` |
| Admin views: Review / Blocked / Blacklist / Allowlist / Audit | Implemented + tested | `AdminOrderGuard.tsx` |
| Approval revalidates stock, totals and restrictions, race-safe | Implemented + tested | Approval now uses the same `orderNormalizeLines`/`orderPriceLines` as checkout |
| Rejection sends no SMS | Implemented + tested | Asserted |

## §6–8 SMS

| Requirement | Status | Evidence |
|---|---|---|
| `order_received` after durable commit, exact Bangla template, server totals | Implemented + tested | `test_guard_db.php` |
| Gate runs before the payment session | Implemented + tested | `bkash/create.php` and `courier/payment.php` |
| Outbox, unique key, leases, cron worker; `unknown` never blind-retried | Implemented + tested | `sms_outbox`, `bin/sms_worker.php` |
| Eligibility re-checked at dispatch; SMS failure never undoes an order | Implemented + tested | Asserted |
| A bKash gateway order sends no SMS until it is paid | Implemented + tested | `test_http_bkash_gateway.php` |
| Daily caps, admin controls, Test SMS | Implemented, not externally verified | Live send needs credentials |

## §10 Transactional email

| Requirement | Status | Evidence |
|---|---|---|
| Three sender profiles, separate `.env` groups, never guess SMTP | Implemented + tested | `test_mail.php` |
| Verified TLS, header-injection defence, escaped Bangla HTML + text | Implemented + tested | `test_mail.php`, `test_mail_db.php` |
| Optional checkout email; blank never blocks | Implemented + tested | HTTP-tested |
| Email failure never deletes an order | Implemented + tested | Unconfigured SMTP parks the row |
| **Live inbox delivery** | **Blocked** | SMTP host/port/username/password for `immbd.com` never supplied |
| **SPF/DKIM/DMARC** | **Blocked** | Needs the real mail provider |

## §11 Account recovery

| Requirement | Status | Evidence |
|---|---|---|
| Codes/tokens stored as verifiers; single-use; scoped to account + purpose | Implemented + tested | `test_reset_db.php` |
| Public settings leak closed | Implemented + tested | Was serving every pending reset code; now an allowlist |
| Attempt limits, consistent existence message, no timing oracle | Implemented + tested | HTTP-tested |
| Bounded lifetime; links from `APP_URL`, not `Host`; sessions revoked; MFA kept | Implemented + tested | Asserted |

## §12 Admin entry + access protection

| Requirement | Status | Evidence |
|---|---|---|
| Random path in `.env`, absent from bundle; old paths 404 | Implemented + tested | `grep` over `dist/`; HTTP-tested |
| Path never disclosed, only confirmed; rate-limited | Implemented + tested | The lockout is checked first, and only a miss counts, so correct entries are never throttled. Verified over HTTP on 2026-09-15: 25 correct loads → 25 × 200; 20 wrong guesses → 404; the 21st → 429; the correct path while locked out → 429 as well. Clearing the limiter restores 200 |
| `noindex` / `no-store`; auth on every admin endpoint | Implemented + tested | 401/403 HTTP-tested, including export |
| Login throttling, TOTP MFA (RFC 6238 vectors), recovery codes, audit | Implemented + tested | `test_mfa.php` |

## §13–14 Tracking and purchase eligibility

| Requirement | Status | Evidence |
|---|---|---|
| Duplicate-purchase defect demonstrated | Implemented + tested | Order `IMD3A132F32156`: server and browser minted different event IDs |
| Single backend eligibility rule; one stable event ID; claim-once dispatch | Implemented + tested | `test_purchase_db.php` |
| Unverified online payment is not a purchase | Implemented + tested | A bKash gateway order becomes eligible only when paid. The browser fires Purchase with the server's `eventId` on the callback page |
| `purchase_events.eligibility` too narrow for its values | Implemented + tested | Strict mode refused the longer reasons. Widened to 40 with an in-place migration |
| Public IDs vs private credentials | Implemented + tested | Server tokens stripped from public settings |
| **Ingestion/dedup inside Meta/TikTok/GA4** | **Not externally verified** | No dashboard access |

## §15 Order management

| Requirement | Status | Evidence |
|---|---|---|
| **Admin Orders page on the canonical backend; newest-50 limit removed** | Implemented + tested | `AdminOrders.tsx` uses only `orders-manage.php`: server pagination (25/50/100), filters held in the URL. In Chrome: 146 orders on 6 pages, the oldest reachable, 146 unique across pages. `test_http_orders_manage.php` |
| Consistent filters across rows, count, summaries and export | Implemented + tested | One shared `orderListFilter()`. CSV rows 139 = on-screen count 139 for the same filter |
| Summaries over the full matching dataset | Implemented + tested | Computed server-side across all pages |
| Status tabs vs status filter | Implemented + tested | Tabs ignore only the status filter; everything else applies to them. Documented in `docs/ORDERS_AND_EXPORT.md` |
| Asia/Dhaka date filters, date basis, inclusive custom range | Implemented + tested | 7 bases. Month/leap-year/year boundaries asserted |
| Stable sort | Implemented + tested | Ties broken by id |
| Fulfilment / payment / settlement separated; timeline | Implemented + tested | Detail panel. A transition appears on the timeline with actor and time |
| Permissions; concurrency | Implemented + tested | Role matrix enforced by the server. `row_version` conflict → reload |
| Safe bulk actions | Implemented + tested | Per-order results. Illegal jumps are refused with a reason for each order |
| No fabricated courier tracking IDs | Implemented + tested | A courier reply without an ID is reported as a failure |
| 390 px layout | Implemented + tested | No horizontal overflow, no page errors |
| Partial fulfilment / partial refunds | **Not implemented** | Deliberately omitted: no quantity-level accounting |
| Packing slips / invoices | **Not implemented** | — |

## Exports

| Requirement | Status | Evidence |
|---|---|---|
| Formula-injection defence | Implemented + tested | `csvSafeCell()` + `csv.ts`, 13 trigger shapes |
| Explicit 20,000-row limit, never silent truncation | Implemented + tested | 413 with a message. Audited |
| Excel phone-number behaviour documented; no `="017…"` formulas | Implemented + tested | `docs/ORDERS_AND_EXPORT.md` gives the Excel / Google Sheets / LibreOffice import steps. The file writes phones as plain full text |
| Native Excel (`.xlsx`) export | **Not implemented** | CSV remains the supported format |

## §16–17 Website audit and regression

| Requirement | Status | Evidence |
|---|---|---|
| Every interactive control, storefront and admin | Implemented + tested | Scripted audit of every route at 390 and 1280 px, covering the storefront and all admin pages. It checks for an accessible name, a valid href, a target of at least 24 px, not being covered, implicit submits and page errors. All counts are now 0. 47 unnamed admin controls and all undersized targets fixed |
| Admin defects demonstrated and fixed | Implemented + tested | Admin routes resolved before the path was known (now resolved at use). The video remove button was hidden. Double-submit on product save. The fraud filter only applied to the visible page. Courier booking invented tracking IDs |
| Cross-browser at 360/390/430/768/desktop | Implemented + tested | 4 e2e projects plus the width sweep |
| Regression matrix | Implemented | This document |

## Checkout leads + Telegram (multiple bots and destinations)

No earlier Telegram or lead feature existed in the code, so this was built new on the existing outbox and worker patterns. Guide: `docs/TELEGRAM_LEADS_BN.md`.

| Requirement | Status | Evidence |
|---|---|---|
| Automatic capture — no checkbox, popup or approval step in any checkout (changed 2026-09-15) | Implemented + tested | `CheckoutAssistConsent` and its Bangla/English texts removed from the cart checkout and Buy Now; the client sends `mode: 'automatic'`, never a consent value. e2e `checkout-lead.spec.ts`: no checkbox or old text anywhere, one save after completion, Buy Now saves as `buy_now`, a failing draft save never affects the order |
| No fabricated consent; history kept as recorded | Implemented + tested | New rows record `capture_mode = 'automatic'` + `captured_at` (additive nullable columns, `telegram_schema.php`); `consent_*` stay NULL. Rows saved under the old checkbox keep their consent values (admin API shows them as `opt_in`). DB + HTTP tests assert both |
| A legacy client's consent flag never gates capture; the obsolete "consent withdrawn" discard deletes nothing | Implemented + tested | `leadSaveDraft` ignores `consent` (true/false/missing); `leadDiscardOwned` ignores `consent_withdrawn`, while `cart_cleared` / `customer_discarded` still close the draft |
| Details replaced by invalid ones are forgotten; no alert with stale details | Implemented + tested (defect found and fixed) | Before: the client stopped saving and the server kept the last valid name/number, so an alert could go out with them. Now `clear_contact` wipes them and cancels unsent lead jobs; the idle scan skips such drafts until corrected |
| Order confirmation independent of lead capture | Implemented + tested | An order confirmed with no draft at all still creates its event and deliveries (DB test `IMTEST0004`) |
| Privacy policy accurate about drafts, retention and Telegram | Implemented | New `/privacy-policy` page (footer link, sitemap) — informational only, no approval step |
| Minimum data; no address, email, payment data, IP or location | Implemented + tested | Only name, normalized phone, product/option/quantity, references, timing and capture mode/time are stored. Asserted in e2e (request keys), the DB test and the HTTP test |
| Existing phone normalisation and fake-number guard | Implemented + tested | `bdPhoneCanonicalize` plus **read-only** blacklist, allowlist, pattern and cooldown checks, so drafts never count as order attempts. Suspicious and blacklisted numbers never become leads, and a number blacklisted after capture is suppressed at dispatch |
| Save on blur/cart change with debounce; stale requests aborted; no keystroke capture | Implemented + tested | `checkoutLead.ts`: debounce, `AbortController`, monotonic `clientSeq`; the server refuses older writes. Vitest `checkoutLead.test.ts` (9); e2e: exactly one save, none for partial input typed key by key |
| Opaque server ID bound to a protected session; ID or phone alone grants nothing | Implemented + tested | An httpOnly SameSite=Strict cookie secret; only its hash is stored; one open draft per session (unique key). A forged ID gets a separate draft (DB and HTTP tests). JSON-only, same-Origin and Sec-Fetch-Site checks |
| One lead after the idle window (default 15 min, configurable), none before | Implemented + tested | `leadScanIdle` uses the DB clock and meaningful changes only (a refresh does not reset it); the event key is unique per attempt. Tested with an injected clock |
| Accepted checkout suppresses the lead; review hold, awaiting payment and awaiting confirmation kept separate | Implemented + tested | Hooks in `orders.php` (201 and 202) run after commit; states `awaiting_confirmation` / `awaiting_payment` / `checkout_submitted` |
| Confirmation only from the backend confirmation transition; COD never shown as paid | Implemented + tested | Hooks after commit in orders-manage (update and bulk), bKash finalize, the legacy courier payment paths and the legacy PUT; idempotent event. The message says "ডেলিভারির সময় সংগ্রহ করা হবে" for COD |
| Converted edit through the original bot; leads-only teams get only the edit | Implemented + tested | `telegramProcessEdits` matches the verified bot id. The DB test checks that each edit used its own sender and that SALES got no confirmation |
| Catalogue-resolved items, estimated subtotal, pending shipping/discount, unavailable marked | Implemented + tested | `leadCatalogueItems`; the confirmation uses the order snapshot and final total |
| No stock reservation, invoice, courier, Purchase, SMS or email from drafts | Implemented + tested | The DB test asserts unchanged stock and an empty outbox |
| Env registry of bot profiles and destinations; 4th profile without code change | Implemented + tested | `telegram_registry.php`: strict aliases, keys built only from validated aliases, no fallback between bots, chat IDs kept as strings |
| Admin selects only registered destinations; fresh ones inactive; no browser token entry | Implemented + tested | `admin/telegram.php` + Telegram tab; HTTP test: an unregistered alias is refused, and no token appears in any response |
| getMe identity binding; duplicate aliases; rotation vs a different bot | Implemented + tested | Same-bot rotation keeps its identity; a different bot is held as `identity_mismatch` until explicitly accepted, and old deliveries keep their original bot id |
| Per-destination deliveries, unique per recipient, snapshot identity, no rerouting | Implemented + tested | `telegram_deliveries` UNIQUE(event, bot_id, chat, topic); a changed address cancels the queued job, never reroutes it |
| Leases, fairness, 429, isolation, ambiguous timeout = Unknown | Implemented + tested | Two workers get disjoint claims; 429 honours retry_after; a timeout is never auto-resent; a revoked token disables only its profile |
| Disable/re-enable, Telegram off, test-send dedupe, no replay | Implemented + tested | DB test |
| Same-chat overlap between different bots needs explicit approval | Implemented + tested | `telegramSaveDestination` refuses without `allowOverlap` on both |
| Admin Leads area: search, pagination, Dhaka ranges, follow-up, notes, discard, delete | Implemented + tested | `admin/leads.php` + `AdminLeads.tsx`. HTTP test found and fixed a default-page-size defect (LIMIT 0 without `perPage`) |
| Setup helper that never prints tokens or full updates; refuses if a webhook is set | Implemented | `bin/telegram_setup.php find-chats` (no offset, no allowed_updates, so nothing is cleared or changed). Not run against real Telegram |
| Retention (30 days default), expiry cancels jobs, deletion noted | Implemented + tested | `leadExpire`; admin delete optionally tries `deleteMessage` through the original bot |
| **Real Telegram delivery** | **Blocked** | No replacement token or chat ID has been supplied (the shared token must be revoked first). All tests use a mock transport |

## Website and mobile audit (2026-09-15)

Chromium emulation only — no physical phone was available, and Playwright WebKit is not a real iPhone Safari.

| Requirement | Status | Evidence |
|---|---|---|
| Product → checkout journey at 320/360/390/430/768/1366 px | Implemented + tested | `e2e/scripts/mobile-audit.mjs`: home, shop, product, a 2-item cart, checkout and Quick Checkout with a long Bangla name and address and every available payment method selected in turn. It checks overflow, controls under 24 px, floating widgets over primary actions, inputs under 16 px, the sticky footer covering the focused field, scroll lock and console/page errors. **Before: 4 findings. After: none** |
| Shop sort `<select>` rendered at 15 px on phones (iOS zooms on focus) | Fixed | Explicit `text-[15px]` removed; it now uses the 16 px field style |
| Header search 15 px from `md` up (tablets zoom too) | Fixed | `md:text-[15px]` removed |
| Name and phone inputs 14 px on desktop, while textarea/select were 16 px | Fixed | The base form rule's `:not()` chain outranked `.field-control` on inputs only. It is now a `:where()` default, so admin keeps its compact size and storefront fields are 16 px everywhere |
| "রিটার্ন পলিসি পড়ুন" link only 19 px tall | Fixed | `inline-flex min-h-6` |
| Every storefront page logged a 401 console error | Fixed | The guest session check answered 401 when no session existed. Now: no cookie → 200 `{valid:false}`; a present but invalid or expired token is still 401 |
| Every page logged Permissions-Policy warnings | Fixed | Two features Chrome no longer recognises removed from the header |
| Quick Checkout could show every wallet as unavailable on a first visit | Fixed | It read a one-time settings snapshot; it now uses the reactive store, like the cart checkout |
| One install's cached settings could reach another on the same host | Fixed | Found when the staging copy's settings appeared on the local site. The file/Redis/Memcached cache is now namespaced per installation (`test_cache_namespace.php`, 7) |
| Uploads were centre-cropped to 4:5 and re-encoded lossily (q92) | Fixed | The original is kept uncropped; lossless variants are added (see the images section) |
| Controls, links and page errors (storefront, 390 + 1280 px) | Implemented + tested | `audit.cjs`: 32 page views, 1,199 controls. 0 unnamed, 0 bad href, 0 covered, 0 implicit submits, 0 page errors, 0 dead links. The only "small" target is the skip link (1 px until focused), excluded as before |
| Physical-device checks (keyboard, safe area, orientation on a real phone) | **Not done** | No real device available. Emulated only; check once on a real Android phone and an iPhone |

## Lossless WebP and responsive images

Details and byte counts: `docs/IMAGES_AND_SPEED_BN.md`.

| Requirement | Status | Evidence |
|---|---|---|
| Lossless only, pixel-verified, never a renamed extension | Implemented + tested | `utils/image_variants.php` uses `IMG_WEBP_LOSSLESS` and keeps a full-size file only if it decodes pixel-identical to the source. `test_image_variants.php` (23, run with `php -d extension=gd`) |
| Orientation, transparency, colour profiles, animation handled deliberately | Implemented + tested | EXIF orientation is applied (tested with a rotated JPEG). Alpha is preserved. Animated GIF, non-sRGB ICC, oversized images and already-WebP files are left untouched and reported. SVG, favicon, `logo.png` and the official payment logos are out of scope |
| Delivery never regresses bytes; derivatives only where smaller; nothing upscaled | Implemented + tested | The full-size lossless WebP is served only when smaller than the original. 480/960 px derivatives are kept only when smaller than the file served; unhelpful ones are deleted. Photos mostly keep their JPEG (lossless is 2–5× larger), and this is reported |
| Self-describing URLs; srcset/sizes; width/height; legacy URLs keep working | Implemented + tested | `?iw=&ih=&v=` → `srcset` in `OptimizedImage` (Vitest `optimizedImage.test.ts`). `sizes` are set per layout (cards, gallery, hero, thumbnails). In the browser, cards load `*.w480.webp` at 390 and 1366 px |
| Existing images: manifest, backup outside the web root, resumable, publish before switching references | Implemented + tested | `bin/convert_images.php`. Release `public_html/images`: 14/14 converted. Local catalogue: 23/24 converted (1 skipped: non-sRGB profile). 8 DB references switched after the files existed. A second run skips everything unchanged; a backup inside the web root is refused |
| Future uploads converted at upload time; no Node/Redis dependency; missing encoder reported | Implemented + tested | `upload.php` keeps the original (no 4:5 crop, no lossy q92) and adds lossless variants when GD/WebP exists. HTTP test `test_http_upload.php` (7) on the local Apache, which has no GD: the upload works and reports `encoder_unavailable`; the extension follows the content |
| Favicon | Changed | 1920×1920 PNG (102,896 B, downloaded twice per page) → 192×192 PNG (5,562 B, once). It stays PNG, the platform format |

## Mobile speed (lab measurement)

`e2e/scripts/perf.mjs`: production build on the local Apache/PHP, 390×844 @2x, 4× CPU, 9 Mbps / 150 ms, cold cache, median of 3. Details: `docs/IMAGES_AND_SPEED_BN.md`.

| Requirement | Status | Evidence |
|---|---|---|
| Comparable before/after | Measured | The morning baseline (LCP 2.5–2.8 s) is **not comparable** with later runs: the same old build measured about 6 s in the afternoon. The machine was busier (many browsers open, 4.5 GB RAM free). Valid comparison: back-to-back A/B, B-A-B-A, on the same server and data |
| A/B result | Measured | Current vs baseline, averages: home LCP 6,132 vs 6,366 ms, product 5,488 vs 5,748, shop 5,900 vs 6,054. Slowest checkout interaction 412 vs 452 ms. About 1 request fewer per page, 6–9 KB fewer image bytes. **Within this machine's noise, so no speed-up is claimed** |
| LCP ≤ 2.5 s, INP ≤ 200 ms (field, p75), CLS ≤ 0.1 | **Not met in this lab setting** (LCP, INP proxy); CLS met | The page is now render-bound: 1.5–2 s of long tasks under 4× CPU. The hero image downloads at about 0.7 s (it started at about 3.7 s before). Field INP and real Bangladesh mobile networks were not measured. Next step (not in this release): less JavaScript before the first render, then measure on cPanel with PageSpeed |
| Measured bottlenecks fixed | Implemented + tested | Since December 2026 every page's first screen, its large picture included, is in the HTML itself (`boot.php`, `first_page.php`); the app and what it asks for load after that has been painted (`boot-preload.spec.ts`, `test_boot_routes.php`; scores in `IMAGES_AND_SPEED_BN.md`, part 5). Product and reviews prefetched with the product photo preloaded. Favicon 101 KB × 2 → 5.6 KB × 1. Footer payment logos lazy. `/assets/*` now immutable-cached (the old `.htaccess` pattern never matched Vite names) |
| Product-page layout shift from the late rating row | Fixed (probe-verified) | CLS 0.0148 appeared after the product began rendering before reviews. The rating row's height is now reserved while reviews load, and reviews are prefetched with the product |
| Modal close restored scroll with a visible smooth scroll from the top | Fixed | `scroll-behavior: smooth` animated the scroll-lock restore. It is now restored instantly (e2e: position identical right after Escape) |

## cPanel release package (`deploymega01.zip`, supersedes `immbd02.zip`)

| Requirement | Status | Evidence |
|---|---|---|
| Final candidate packaged, not an older zip with the same name | Implemented + tested | `build_release.php --name=deploymega01` refuses a `dist/` older than any source file. The archive name, size and SHA-256 are in the final report |
| New tools and documents shipped | Implemented + tested | `bin/convert_images.php`, `docs/IMAGES_AND_SPEED_BN.md`, `docs/REQUIREMENTS_MATRIX.md`, `docs/PAYMENT_LOGO_SOURCES.md`, `docs/TELEGRAM_LEADS_BN.md`. `verify_release.php` requires them |
| The verifier checks what the package really contains | Implemented + tested | Required, vetted files (e.g. the DDL-only `database/rollback_telegram_leads.sql`) no longer trip the generic `.sql` dump rule. The logo check covers all four wallets, including the inlined upay PNG |
| Blank private `.env` + matching `.env.example`, only keys the code reads | Implemented + tested | `deploy/release/env.template` (35 keys, all empty). `verify_release.php` checks that every key is read by the packaged code, that every key the code reads is listed, and that every value is blank |
| DB credentials outside the web root | Implemented + tested | New `utils/db_config.php`: `DB_*` and `SETUP_KEY` come from `private/.env`, and `SITE_DOMAIN` is derived from `APP_URL`. The legacy `api/config.local.php` is still honoured as a fallback. PHP suite 1042/0 after the change |
| Missing mandatory config → safe error, no bypass, no stack trace | Implemented + tested | Blank `.env` on staging, 20/20 checks: every API answers 503 "Setup incomplete"; no order, no login, no admin entry (404); installer disabled; CLI tools exit 1 with a plain message; no PHP error text in any response |
| Runnable site: build, PHP API, assets, `.htaccess`, runtime dirs, cron scripts, migrations | Implemented + tested | Extracted to a clean directory and served on a vhost with the cPanel layout (`public_html` + `private/` beside it), 19/19 checks: installer → `database/migrate.php` (7 modules, re-run is a no-op) → catalogue → COD order → admin sign-in → admin order list → SMS worker → `SETUP_KEY` emptied → installer disabled |
| Excludes secrets, logs, dev tools, tests, VCS, `node_modules` | Implemented + tested | `config.local.php`, `dev-login.php`, `bkash/debug.php` and `logs/server.log` were excluded from `dist/`. A secret-value scan found 0 matches (values reported as counts only). The manifest's SHA-256s match after extraction. `php -l` passes on all 83 PHP files. All 13 verifier checks pass |
| Bangla deployment guide | Implemented | `DEPLOYMENT_BN.md` in the archive |
| Live payments, e-mail/SMS delivery, tracking ingestion on production | **Not verified** | No credentials were supplied, and nothing was deployed to production |

## Database health and repair (Admin → Database, 2026-09-15)

| Requirement | Status | Evidence |
|---|---|---|
| One expected schema for the installer, migrations and the admin panel | Implemented + tested | `utils/schema_manifest.php`, generated by `bin/schema_manifest.php` from a fresh install (35 tables). The installer's core tables moved to `utils/install_schema.php`, shared by `setup.php` and the repair |
| Health: missing tables, columns and indexes; engine and charset; sizes; row counts; ping; clocks | Implemented + tested | `schemaHealth()`. `test_schema_health.php`, `test_http_database.php` |
| Missing items are added automatically, and only added | Implemented + tested | `schemaRepair()` runs the code's own DDL, then fills what the manifest still lacks. It never drops or modifies. Unknown tables and columns are kept. A unique index blocked by duplicate rows is explained and no row is touched. It runs when Admin → Database opens, once per admin sign-in, in `setup.php` and in `migrate.php` |
| Install with one link, no Terminal | Implemented + tested | Fresh DB on the cPanel-layout staging copy: setup created 35 tables with nothing missing; a second run added 0; `migrate.php --status` reports nothing missing |
| Reviews on a fresh install | **Fixed** | The installer created `reviews` without `email`/`status`, which `reviews.php` reads, so public reviews were empty. Both columns are now created (an old `is_approved` value carries into `status`). Verified: the approved review is shown, the pending one is not |
| Browse any table; search every table | Implemented + tested | Read-only. Password, hash, token, key and credential columns, secret JSON fields and session/reset rows in `site_settings` are never shown and never searched, so a search cannot probe them. `%` and `_` are literal. Unknown table names are refused. 8-second statement limit |
| Admin only, audited | Implemented; 401 tested | No session: 401 (tested). Moderators and viewers: 403 by role check, and the menu entry is hidden. Repair, auto-heal and table checks are written to the audit table |
| `setup.php?reset=true` cannot wipe a live shop | Implemented + tested | Refused with 409 once any order exists (verified on staging; the order stayed) |

---

## Summary of what is NOT done

1. **Checkout security package is not deployed.** Deployment needs the owner's
   approval; steps are in `deploy/checkout-security/README.md`.
2. Fullscreen video: verified in Chrome and WebKit. In headless Firefox,
   YouTube's own button did not engage fullscreen on the product page; the site
   blocks nothing, but the cause is not isolated. Check once by hand in desktop
   Firefox, and once on a real phone.
3. Partial fulfilment / partial refunds, packing slips / invoices and native
   `.xlsx` export — not built.
4. Live email delivery and SPF/DKIM/DMARC — SMTP details supplied on 2026-09-15
   and all three mailbox logins accepted (login only); no email has been sent, and
   SPF/DKIM/DMARC for immbd.com are unchecked.
5. Live SMS — MIM username, API key and Sender ID supplied on 2026-09-15; the
   server IP whitelisting and key activation are unverified and no SMS has been sent.
8. Telegram alerts — the bot token is valid (@imega_mart_bot), but the bot has
   never received a message, so no chat ID exists and no alert can be delivered yet.
6. Live bKash — never contacted; tested only against a local test double.
7. Tracking ingestion in Meta/TikTok/GA4 dashboards — no access.

## Production status

**Nothing was tested on, deployed to, or run against the live production
site.** Every result above comes from this machine: the local XAMPP copy on
http://localhost:8090 and the two regression copies on 8091 (as received) and
8092 (patched). The as-received code contains the checkout vulnerabilities.
Whether production still runs that code is **unverified**, because there is no
access to its files or database, and no exploit order was placed there.
