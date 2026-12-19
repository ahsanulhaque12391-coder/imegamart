# FIX-02: security leaks, order safety, 2-second delay, small UI fixes

Read `docs/audit/AUDIT-2026-10-28.md` first. It has the file:line evidence for everything below.

Rules:
- Work on a new branch `fix-02-audit` created from the current branch. Commit after each phase.
- Don't change prices, copy, tracking events or checkout fields beyond what is listed.
- Never print or commit a secret value.
- Don't deploy.

## Phase 1: stop the leaks (do this first)
1. `public/api/bkash/token.php`: remove the standalone endpoint block (lines 15-33). Keep `grantBkashToken()` and the helpers that create/execute/callback include. Confirm with a curl against the dev API that a POST no longer returns any token.
2. `public/api/settings.php`: add `publicSettingValue(string $key, $value)` and use it in **both** the `?key=` branch and the list branch.
   - It must unset: `fbAccessToken`, `tiktokAccessToken`, `ga4ApiSecret`, `metaTestEventCode`, `tiktokTestEventCode` (tracking_config), and `adminPath`, `googleSheetWebhookUrl` (site_branding).
   - Admin forms that need these values must read them through an admin-only request (add `?key=…&admin=1` guarded by `requireAdmin(['admin'])`, or a separate admin endpoint).
   - Clear the settings cache keys after the change.
   - Then search the frontend for the order-sheet export. If the browser posts to `googleSheetWebhookUrl` directly, move that call server-side (PHP) so the URL never reaches the browser.
3. Delete from the repo: `public/api/bkash/debug.php`, and `public/api/dev-login.php` if nothing in production needs it. Delete the unused browser courier clients `src/lib/pathaoApi.ts`, `steadfastApi.ts` and `redxApi.ts`, after confirming they are not imported.
4. `public/api/track-order.php`: the phone-only lookup returns only order number, date, status and total for each order. Name, email, address and payment details are returned only when order ID + phone match. Update `TrackOrderPage.tsx` to match: the list shows a summary, and tapping one asks for or uses its order ID.
5. `public/api/health.php`: the public response is `{"status":"ok"}`; everything else requires admin. `AdminSystemMonitor.tsx:32` uses the authenticated fetch.
6. Writes and secret reads in `settings.php` and `admin/ad-spend.php` use `requireAdmin(['admin'])` (not viewer).
7. `courier/courier.php:32`: also mask `api_token`, `api_key` and `client_id`. `payment.php:86` must not return the bKash app_key or username to non-admins. Stop persisting courier config in localStorage (`src/lib/courierConfig.ts:136,152`).
8. Public endpoints return generic error messages; raw exception text goes to `serverLog` only (`courier/payment.php`, `fraud-check.php`, `track/facebook.php`, `track/tiktok.php`).
9. `public/api/config.php`: allow localhost CORS origins only in development, and never send `*` with credentials.
10. `bin/vite-strip-secrets.mjs`: use the resolved `build.outDir` (via `configResolved`), not `this.environment`. Strip `api/config.local*.php`, `api/dev-login.php`, `api/bkash/debug.php`, `.env*` and `logs/` from every build output. Prove it: run `npm run build:staging` and list `.staging-build/api`.
11. `.gitignore`: add `.env`, `.env.*`, `!.env.example`, `!.env.production`, `public/api/config.local*.php`, `.mcp.json` and `.claude/settings.local.json`. Then run `git rm --cached .claude/settings.local.json` (keep the file locally).
12. `public/api/config.local.php`: do NOT open or print it. Tell the owner to move its values into `private/.env` and delete it (Phase 5).

## Phase 2: no duplicate or lost orders
1. In `CheckoutPage.tsx`, keep an idempotency key in a ref (`crypto.randomUUID()`, with a fallback). Regenerate it only when items, phone, district/area, payment method or coupon change. Send it as `idempotencyKey` in **every** `createOrder` call. The backend already supports it (`orders.php:271-301`).
2. For bKash, keep `serverOrderId` in a ref. A retry after `createBkashPayment` fails re-uses the order and retries only the payment step.
3. Move the post-success side effects (`recordOrder`, `storePendingOrder`, analytics) into their own try/catch so they can never turn a placed order into an error.
4. On network errors or 5xx after submit, show (Bangla + English): "We may have received your order. Please check Track order before ordering again." Include a link.
5. Add the same idempotency handling anywhere else orders are created (inline checkout on the product page).

## Phase 3: speed and resilience
1. `index.html`: on paths other than `/`, resolve the hero-paint gate immediately: `if (location.pathname !== "/") { settle(); return; }`. Product pages currently wait 2 s before rendering (measured 2.4 s → 0.5 s). Keep the home behaviour.
2. `services/api.ts` / `lib/apiFetch.ts`: add a 15 s timeout (`AbortSignal.any([signal, AbortSignal.timeout(15000)])` with a fallback for browsers without `AbortSignal.any`/`timeout`). Map AbortError and TypeError to a friendly network error. Pass React Query's `signal` through the query functions. Boot fetches in `index.html` get an 8 s timeout and fall back to normal requests. `bkashService`, `paypulseService` and `CartContext` use the same helper.
3. Buy Now checkout: show a skeleton while the product is loading, and an error notice + Retry on failure. Resolve the Buy Now product with the single-product (`?slug=`) query instead of waiting for the whole catalogue. Do the same for the inline checkout on the product page.
4. Offline: base skeletons on `isPending`, and show an offline notice when `fetchStatus === 'paused'`. Never show "Product not found" or "No products" for a network problem.
5. Wrap each `LazySection` child in its own `<Suspense>` with a min-height fallback, so the home page never collapses while a section loads.
6. Validate the cart shape when reading `imegamart_cart` (drop bad items). Add a per-route error boundary inside `PublicLayout` keyed by pathname.
7. Fraud check: apply the response only if it matches the current normalized phone.
8. InstantSearch and product reviews: separate loading, error and empty states.
9. One friendly-error mapper for login and checkout (no "Unexpected token '<'", "Failed to fetch" or browser NetworkError text).
10. bKash callback: don't clear the cart for Buy Now orders. "Try again" returns Buy Now buyers to their product.
11. Small fixes:
    - Cap chunk-reload attempts in `main.tsx`.
    - Fix `/bkash-callback` → `/bkash/callback` in the known-paths list in `App.tsx`.
    - Ignore stale viewer-count responses.
    - Profile page skeleton while auth loads.
    - ErrorBoundary: send the error to `/api/` logging if an endpoint exists; otherwise leave a TODO.

## Phase 4: admin and UI polish
1. Admin content managers (Delivery, Contact, FlashSale, TrustBar, Hero, Reviews, PromoBanner) and AdminReviews: toast success **only** after a successful response, an error toast otherwise.
2. AdminCourier Save/Test: try/finally plus an error toast.
3. SectionsManager / SectionEditor / `Index.tsx:65`: await the save and roll back on failure.
4. AdminOrders courier booking: if the booking succeeds but saving the order fails, show the tracking ID in the toast and don't let a retry book a second consignment.
5. Touch targets: keep the visual size but give a 44 px hit area to the hero Pause button, the utility-bar links on tablet, the section row arrows and the checkout checkbox (make the whole label clickable).
6. English plural: "1 item" / "2 items" in the floating cart, cart title, checkout summary and `nav.cartWithCount`. Bangla stays `{{count}}টি পণ্য`.
7. The floating mini-cart and WhatsApp button must not sit on top of product-card buttons or sticky bars. On mobile, either hide WhatsApp while the dock shows (and put it in the menu/footer) or move it clear of card actions.

## Phase 5: verify and report
- `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` must pass. Add tests for:
  - `publicSettingValue` (secrets never present);
  - the checkout idempotency key (same key on retry, new key after a cart change);
  - the API timeout mapping.
- Run `npm run build:staging` + the mock server. Check with curl that:
  - `/api/settings.php?key=tracking_config` has no secret fields;
  - `/api/settings.php` has no `googleSheetWebhookUrl` and no `adminPath`;
  - `POST /api/bkash/token.php` returns no token;
  - `/api/health.php` is minimal.
- Playwright at 360/390/768/1280: home, product, Buy Now checkout, cart, checkout, track order. Also test checkout with the mock in `--mode down`: you should see a friendly error, no duplicate orders and no endless spinner.
- Reply with a short report and a separate **"Owner must do on the server"** list (copy it from the section below and add anything else you find).

## Owner must do on the server (Claude Code cannot do these)
1. Delete from the live server: `api/bkash/debug.php`, `api/dev-login.php`, `api/config.local.php` (after moving its values into `private/.env`), and any old `.staging-build` / zip leftovers.
2. Rotate:
   - bKash: force a new token grant (and change the app secret if bKash allows it);
   - GA4 Measurement Protocol API secret;
   - DB password and both SMTP passwords;
   - Google Apps Script: redeploy so it gets a new web-app URL, then paste the new URL in admin.
3. Check `.claude/settings.local.json` in git history for anything sensitive.
