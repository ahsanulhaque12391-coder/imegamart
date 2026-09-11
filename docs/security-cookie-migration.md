# C1 — Migrate auth tokens from `localStorage` to httpOnly cookies

**Status:**
- **Stage 1 (backend cookies + CSRF helpers):** ✅ implemented (additive/dual-mode, `CSRF_ENFORCE=false`).
- **Stage 2 (frontend cutover):** ✅ implemented — see `src/lib/apiFetch.ts`; tokens no longer stored in `localStorage`. **Pending staging QA** (no local PHP/MySQL to runtime-test).
- **Stage 3 (enforce CSRF + drop JSON token):** ⏳ after staging verification.

## Staging QA checklist (run after deploying stage 1 backend + stage 2 frontend together)

Use browser DevTools → Application → Cookies and the Network tab.

**Admin**
1. Log in → a `im_admin_token` cookie appears with **HttpOnly ✓, Secure ✓, SameSite=Strict**, plus a readable `im_csrf` cookie.
2. `localStorage` has **no** `admin_token` (only the `imegamart_admin` session metadata, which has no `token` field).
3. Reload the admin panel → stays logged in (session hydrates from cookie via `verify`).
4. Create/update a product, save courier/payment settings, moderate a review, create+download+delete a backup, view payments/logs/subscribers → all succeed (cookie auth). Upload an image → succeeds.
5. Log out → both cookies cleared; admin routes redirect to login.

**Customer**
6. Sign up / log in → `im_customer_token` cookie set (HttpOnly ✓); no `customer_token` in `localStorage`.
7. Reload → stays logged in; update profile → succeeds; log out → cookie cleared.
8. Place a COD order and a bKash order end-to-end → unaffected (checkout endpoints are public).

If all pass, proceed to Stage 3 below.

---

**Original plan / reference (below).**

## Problem

Both admin and customer auth tokens are stored in `localStorage`:

- `admin_token` — `src/services/api.ts`, `src/lib/adminAuth.ts`
- `customer_token` — `src/contexts/CustomerAuthContext.tsx`

`localStorage` is readable by any JavaScript on the page, so a single XSS foothold (or a malicious third-party script/tag) can exfiltrate a valid session token. DOMPurify (C2) lowers XSS likelihood but does not remove this exposure. `httpOnly` cookies are not readable from JS, which closes the token-theft path.

Backend today (`public/api/auth.php`): login returns `{ token }` (a 64-char `bin2hex(random_bytes(32))`), stored in `site_settings` + cache; `verify`/`change_password`/`logout` accept the token in the JSON body; other endpoints read `Authorization: Bearer <token>`.

## Target design

1. On successful login, the server sets an `httpOnly`, `Secure`, `SameSite=Strict` cookie holding the token instead of (or in addition to, during rollout) returning it in the body.
2. The browser sends the cookie automatically; the frontend stops reading/writing the token and sends `credentials: 'include'` on API calls.
3. Because cookies are sent automatically, add **CSRF protection** (double-submit token) for state-changing requests.

## Backend changes (PHP — `public/api/`)

### `auth.php` — login
```php
// after generating $token and storing it:
setcookie('im_admin_token', $token, [
    'expires'  => time() + 60 * 60 * 24,   // 24h, match token expiry
    'path'     => '/',
    'secure'   => true,        // HTTPS only
    'httponly' => true,        // not readable by JS
    'samesite' => 'Strict',    // or 'Lax' if admin is linked cross-site
]);
// Issue a CSRF token the SPA CAN read (separate, non-httpOnly cookie or JSON field):
$csrf = bin2hex(random_bytes(16));
cacheSet("csrf:$token", $csrf, 60 * 60 * 24);
setcookie('im_csrf', $csrf, ['expires'=>time()+86400,'path'=>'/','secure'=>true,'httponly'=>false,'samesite'=>'Strict']);
// During rollout you may still return the token in JSON; remove once frontend is migrated.
```

### `middleware/auth.php` — token resolution
Resolve the token from the cookie first, then fall back to the `Authorization` header (keeps a rollout window / API clients working):
```php
$token = $_COOKIE['im_admin_token']
      ?? (preg_match('/Bearer\s+(\S+)/', $_SERVER['HTTP_AUTHORIZATION'] ?? '', $m) ? $m[1] : null);
```

### CSRF check (state-changing methods)
For `POST`/`PUT`/`DELETE`, require the `X-CSRF-Token` header to match the cached CSRF for that session:
```php
if (in_array($_SERVER['REQUEST_METHOD'], ['POST','PUT','DELETE'], true)) {
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!$token || $sent === '' || $sent !== cacheGet("csrf:$token")) {
        jsonResponse(['error' => 'CSRF validation failed'], 403);
    }
}
```

### `logout` — clear the cookies
```php
setcookie('im_admin_token', '', ['expires'=>time()-3600,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict']);
setcookie('im_csrf', '', ['expires'=>time()-3600,'path'=>'/']);
```

Apply the same pattern to `customer-auth.php` with a `im_customer_token` cookie.

## Frontend changes

Once the backend sets cookies, the frontend already has the seams to make this small:

1. **`src/services/api.ts` `apiCall`** — add `credentials: 'include'` to every `fetch`, drop `getAuthHeaders()`/`getStoredAdminToken()`, and attach the CSRF header from the readable `im_csrf` cookie on mutations:
   ```ts
   headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': readCookie('im_csrf') ?? '', ...options?.headers }
   ```
2. **`src/lib/adminAuth.ts`** — stop writing `admin_token`/`imegamart_admin` token; keep only non-sensitive session metadata (name/role/expiry) if the UI needs it, and derive "logged in" from a `verify` call rather than a stored token.
3. **`src/contexts/CustomerAuthContext.tsx`** — remove `getToken`/`setToken`/`clearToken` localStorage usage; rely on the cookie + a `me`/`verify` endpoint to hydrate `customer`.
4. `uploadImage` and the direct `fetch` in `bkashService`/`serverTracking`/courier calls also need `credentials: 'include'`.

## Rollout order (no downtime)

1. Backend: set cookies **and** keep returning the token in JSON; accept token from cookie **or** header. (Both worlds work.)
2. Frontend: switch to `credentials: 'include'` + CSRF header; stop storing the token.
3. Backend: stop returning the token in JSON; require the CSRF header on mutations; remove header fallback once no clients depend on it.

## Notes / caveats

- Requires HTTPS in production (`Secure`) — already the case for `imegamartbd.com`.
- If the API is ever served from a different origin than the SPA, use `SameSite=None; Secure` and configure CORS with `Access-Control-Allow-Credentials: true` and an explicit origin (not `*`).
- The existing client-side lockout/rate-limit remain UX-only; server middleware stays authoritative (see [[imegamart-audit-critical]]).

---

# Stage 3 — ready-to-apply changes

**DO NOT apply until the Stage-2 staging QA checklist (top of this doc) is green.** These are additive-to-final: they turn on CSRF enforcement, stop leaking the token in JSON, and keep non-browser (Bearer) clients working. Prepared as exact before→after blocks; apply, then re-run the QA checklist.

### 1. Enable CSRF enforcement — `public/api/config.local.php`

Add one line (env-controlled; this overrides the `false` default in `utils/cookies.php` because `config.local.php` loads first). **Preferred over editing `cookies.php`** so the switch lives with deployment config:

```php
// C1 stage 3: enforce double-submit CSRF on cookie-authenticated admin mutations.
if (!defined('CSRF_ENFORCE')) define('CSRF_ENFORCE', true);
```

### 2. Exempt Bearer/API clients from CSRF — `public/api/utils/cookies.php`

CSRF only threatens **cookie** auth (the browser auto-sends cookies cross-site; it cannot set an `Authorization` header cross-site). So skip the check when the request is not cookie-authenticated — this keeps the documented backup cron (`curl -H "Authorization: Bearer …" -X POST …`) working after enforcement is on.

```php
// BEFORE
function verifyCsrfForToken(string $token): bool {
    if (!CSRF_ENFORCE) {
        return true;
    }
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
```
```php
// AFTER
function verifyCsrfForToken(string $token): bool {
    if (!CSRF_ENFORCE) {
        return true;
    }
    // Only cookie-carried sessions are CSRF-exposed; header (Bearer) clients such
    // as the backup cron are immune, so don't require a CSRF token from them.
    if (($_COOKIE[IM_ADMIN_COOKIE] ?? '') === '') {
        return true;
    }
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
```

### 3. Stop returning the token in JSON — `public/api/auth.php` (login response)

```php
// BEFORE
    jsonResponse([
        'success' => true,
        'token' => $token,
        'user' => ['id' => (int)$user['id'], 'email' => $user['email'], 'name' => $user['name'], 'role' => $user['role']],
    ]);
```
```php
// AFTER
    jsonResponse([
        'success' => true,
        'user' => ['id' => (int)$user['id'], 'email' => $user['email'], 'name' => $user['name'], 'role' => $user['role']],
    ]);
```
(`$token` is still generated, stored in the DB/cache, and set as the httpOnly cookie above — only the response field is removed.)

### 4. Stop returning the token in JSON — `public/api/customer-auth.php` (signup + login)

Signup response:
```php
// BEFORE
        jsonResponse([
            'success' => true,
            'token' => $token,
            'customer' => ['id' => (int)$customerId, 'name' => $name, 'email' => $email, 'phone' => $phone],
        ], 201);
```
```php
// AFTER
        jsonResponse([
            'success' => true,
            'customer' => ['id' => (int)$customerId, 'name' => $name, 'email' => $email, 'phone' => $phone],
        ], 201);
```
Login response:
```php
// BEFORE
    jsonResponse([
        'success' => true,
        'token' => $token,
        'customer' => [
            'id' => (int)$customer['id'],
```
```php
// AFTER
    jsonResponse([
        'success' => true,
        'customer' => [
            'id' => (int)$customer['id'],
```
> Do **not** touch the `resetToken` returned by `verify_reset_code` — that is a password-reset flow token the frontend still needs, not a session token.

### 5. Frontend type accuracy — `src/services/api.ts`

The token disappears from the login JSON, so make the type honest (nothing reads it anymore — `adminAuth.ts` keys off `result.user`):
```ts
// BEFORE
export async function adminLogin(email: string, password: string): Promise<{ success: boolean; token: string; user: AuthUser }> {
  ...
  return apiCall<{ success: boolean; token: string; user: AuthUser }>('auth.php', { method: 'POST', body: JSON.stringify({ action: 'login', email, password }) });
}
```
```ts
// AFTER
export async function adminLogin(email: string, password: string): Promise<{ success: boolean; token?: string; user: AuthUser }> {
  ...
  return apiCall<{ success: boolean; token?: string; user: AuthUser }>('auth.php', { method: 'POST', body: JSON.stringify({ action: 'login', email, password }) });
}
```

### Not in scope (by design)
- **Customer endpoints stay CSRF-token-free.** `setCustomerAuthCookie` issues no `im_csrf`, and `customer-auth.php` doesn't run the admin middleware. Customer mutations are protected by `SameSite=Strict` alone (the cookie isn't sent cross-site at all). Extending the double-submit token to customers would need a customer CSRF cookie + explicit checks in `customer-auth.php` — a separate, optional hardening.
- **Header (Bearer) fallback is kept**, not removed, so the backup cron keeps working; step 2 makes that safe under CSRF enforcement. Remove it later only if you retire all non-browser clients.

### Post-apply verification
Re-run the Stage-2 QA checklist, plus:
- Admin mutation from the SPA still works (CSRF header present + matches).
- In DevTools, resend an admin POST with the `X-CSRF-Token` header stripped → expect **403 CSRF validation failed**.
- Backup cron (Bearer, no cookie) POST still succeeds.
- Login responses (admin + customer) no longer contain a `token` field.
