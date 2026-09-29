# Deploying `immbd07.zip` — I Mega Mart

> ⚠️ **Superseded — do not use this process.** Zipping the contents of `dist/`
> also picks up `public/api/config.local.php` (real credentials), `api/dev-login.php`
> and `logs/server.log`. Build releases with `php deploy/release/build_release.php`
> and follow `DEPLOYMENT_BN.md` inside the archive.

`immbd07.zip` is the production build (contents of `dist/`): the compiled SPA + the
PHP API under `api/**` + `.htaccess`. Extract it **into your web root** (e.g.
`public_html/`) so that `index.html` and the `api/` folder sit at the site root.

> ⚠️ **Deploy to STAGING first.** The C1 auth change (httpOnly cookies replacing
> localStorage tokens) has been type-checked and built but **not runtime-tested**
> (no PHP/MySQL in the build environment). Verify on staging before production.

## 1. Extract
- cPanel File Manager: upload `immbd07.zip` into the web root → **Extract**.
- SSH: `unzip immbd07.zip -d /path/to/public_html`
- Confirm `index.html` and `api/` are at the web root (not nested in a `dist/` folder).

## 2. Backend config (`api/config.local.php`)
This file carries DB credentials + `SITE_DOMAIN`. It is included in the zip — **verify
its values match this server** (DB host/name/user/pass, and `SITE_DOMAIN` = your real
HTTPS origin, e.g. `https://imegamartbd.com`). Cookie auth requires HTTPS in production.

If this is a fresh DB, run `/api/setup.php` once, then remove it.

## 3. Smoke test the API
- `https://<domain>/api/health.php` → returns JSON (PHP is executing).
- If you see raw PHP source instead of JSON, PHP isn't running for `/api` — fix hosting
  before continuing (the frontend shows a "PHP API execute হচ্ছে না" error in that case).

## 4. Staging QA — C1 cookie auth (REQUIRED before trusting prod)
Open DevTools → Application → Cookies + Network tab. Full checklist lives in
`docs/security-cookie-migration.md`. Short version:

**Admin**
1. Log in → an `im_admin_token` cookie appears with **HttpOnly ✓, Secure ✓,
   SameSite=Strict**, plus a readable `im_csrf` cookie.
2. `localStorage` has **no** `admin_token`.
3. Reload → stays logged in. Create/update a product, save courier/payment settings,
   moderate a review, create+download+delete a backup, view payments/logs/subscribers,
   upload an image → all succeed. Log out → cookies cleared, redirects to login.

**Customer**
4. Sign up / log in → `im_customer_token` cookie (HttpOnly ✓); no `customer_token` in
   `localStorage`. Reload stays logged in; update profile works; logout clears it.
5. Place a COD order and a bKash order end-to-end → unaffected.

If anything fails, capture the failing request/response and stop — do **not** enable
CSRF enforcement (step 5) until the above is green.

## 5. Turn on CSRF enforcement (ONLY after step 4 passes)
The build ships with CSRF enforcement **off** (dual-mode, non-breaking). Once the cookie
flow is verified, add this one line to `api/config.local.php`:

```php
// C1 stage 3: enforce double-submit CSRF on cookie-authenticated admin mutations.
if (!defined('CSRF_ENFORCE')) define('CSRF_ENFORCE', true);
```

Then re-verify:
- Admin mutation from the panel still works (CSRF header present + matches).
- Resend an admin POST with the `X-CSRF-Token` header removed → expect **403 CSRF
  validation failed**.
- Backup cron (`curl -H "Authorization: Bearer …" -X POST …`) still succeeds
  (header/Bearer clients are exempt by design).

To roll back instantly, set the value to `false`.

## Rebuilding
```bash
npm ci
npm run build          # outputs dist/
# then zip the CONTENTS of dist/ (forward-slash paths) as immbd07.zip
```
Validation gates that should stay green: `npm run typecheck`, `npm run build`,
`npm test`, `npx eslint .` (0 errors).

## Notes
- Client-side login lockout/rate-limit are UX only; the authoritative limits live in
  `api/middleware/rate_limit.php`.
- Customer endpoints rely on `SameSite=Strict` for CSRF (no per-request token) — by design.
- `pathaoApi`/`redxApi` Bearer tokens are **external courier** credentials, unrelated to
  site auth.
