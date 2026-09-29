# Order gate + MIM SMS notifications

Backend-only order-abuse protection and transactional SMS for imegamartbd.com.
Everything here is additive: checkout, bKash/COD, pricing, coupons, stock,
courier booking and analytics behave exactly as before for an accepted order.

---

## 1. What was added

| Area | File |
|---|---|
| Private env loader (server-only) | `public/api/utils/env.php` |
| Canonical phone rules (authoritative) | `public/api/utils/phone.php` |
| Trusted-proxy source IP | `public/api/utils/client_ip.php` |
| One clock for DB comparisons | `public/api/utils/db_time.php` |
| The order gate | `public/api/utils/order_guard.php` |
| Additive schema | `public/api/utils/guard_schema.php` |
| Shared pricing helpers (extracted from orders.php) | `public/api/utils/order_pricing.php` |
| Provider contract + MiMSMS adapter + mock | `public/api/sms/SmsProvider.php` |
| Outbox + guarded dispatcher | `public/api/sms/SmsDispatcher.php` |
| Public preflight (usability only) | `public/api/phone-check.php` |
| Admin: review/blocked/blacklist/allowlist | `public/api/admin/order-guard.php` |
| Admin: SMS status, settings, logs, test send | `public/api/admin/sms.php` |
| Cron worker | `bin/sms_worker.php` |
| Migration runner | `bin/migrate_guard_sms.php` |
| Browser phone rules (usability aid) | `src/lib/phone.ts` |
| Placeholder env | `private/.env.example` |

Modified: `public/api/orders.php` (gate + idempotency + enqueue), `public/api/config.php`
(CLI-safe headers, payment-method constants), `public/api/setup.php` (applies the new
schema), `src/pages/CheckoutPage.tsx`, `src/components/checkout/*`, `src/services/api.ts`
(`ApiError` carries `code`/`field`), `src/lib/checkoutDraft.ts` (delegates to `phone.ts`).

---

## 2. The verified MIM contract

Confirmed on **2026-09-14** against the official published collection
**“MiMSMS API v2.1”** (https://apidoc.mimsms.com/ → Postman collection
`14759893/2sBXwpNBna`). We use the transactional path only.

**Send** — `POST https://api.mimsms.com/api/V2/SMS`, `Content-Type: application/json`

```json
{ "apiKey": "…", "userName": "…", "senderName": "…",
  "transactionType": "T", "mobileNumber": "8801XXXXXXXXX", "message": "…" }
```

* `transactionType: "T"` = transactional (OTP/alerts, delivered regardless of DND,
  **maximum one recipient** — exactly our per-order case).
* `senderName` is **required even for a non-masking numeric sender**, and must be a
  Sender ID registered on the account (`sms.mimsms.com → Utility → Sender ID`).
  An unregistered value makes the request fail.
* Phone format: `8801XXXXXXXXX` (no `+`).
* Bangla is supported and reported by the provider as `lang_Type: "Unicode"`.

Success body: `statusCode: "200"`, `status: "Success"`, `trxnId`, `responseResult`,
`numberQty`, `success_Data[].trackingId`, `error_Data[]`.

**Delivery report** — `POST /api/V2/DlrApi` with `{apiKey, userName, mobileNumber, trackingId}`
→ `dlrCode`, `operatorStatus` (`DELIVERED`, `Absent subscriber`, …). Available ~5 minutes
after sending.

**Balance** — `POST /api/V2/BalanceCheck` with `{userName, apiKey}`.

### Unverified / operational caveats

1. **The non-200 error code table is not published.** The documentation only tabulates
   the 200 success shape. The adapter therefore classifies failures by HTTP transport
   semantics (429/5xx → retryable, everything else → final) rather than inventing a code
   map. If MIM supplies the error table, tighten `MimSmsProvider::send()`.
2. **No request-level idempotency key exists.** Duplicate suppression is entirely ours
   (the `sms_outbox` unique key on `order_id + event + channel`). A timeout that leaves
   acceptance uncertain is recorded as `unknown` and is **never** auto-retried.
3. **IP/domain whitelisting is mandatory.** `sms.mimsms.com → Utility → Developer`.
   Add the cPanel server IP and the domain before live sending, and activate the API key.
   A dynamic local IP will not work reliably.

---

## 3. Private credentials

Secrets live **only** in a `.env` outside the document root. They are never in React,
`VITE_*`, the bundle, HTML, browser storage, public APIs, source maps, Git, MySQL, admin
settings, fixtures or logs. The admin panel shows only presence booleans.

```
MIM_SMS_USERNAME   MIM_SMS_API_KEY   MIM_SMS_SENDER
MIM_SMS_BASE_URL (optional, https only)   MIM_SMS_TIMEOUT   TRUSTED_PROXIES
```

The loader (`utils/env.php`) holds values in a static array and deliberately does **not**
call `putenv()` or populate `$_ENV`/`$_SERVER`, so the key cannot surface through
`phpinfo()`, a `$_SERVER` dump or a spawned subprocess.

### Path resolution (web and cron agree)

1. `IMEGAMART_ENV_FILE` — absolute path
2. `IMEGAMART_ENV_DIR` + `/.env`
3. `<repo>/private/.env` — local Windows development
4. `<document_root>/../private/.env` — cPanel

### Windows local development

```
C:\…\imegamart\private\.env          ← copy from private\.env.example
```
`private/` sits beside `public/`, so it is never inside the served directory. It is
git-ignored (`private/.env`), while `private/.env.example` is committed.

### cPanel

```bash
mkdir -p ~/private
cp ~/public_html/../private/.env.example ~/private/.env   # or upload it
nano ~/private/.env                                        # fill in real values
chmod 600 ~/private/.env
chown YOURUSER:YOURUSER ~/private/.env
```

`~/private` is a sibling of `public_html`, so Apache never serves it. A defensive
`private/.htaccess` denies all requests in case the folder is ever copied inside a
document root.

**Verify** (all must fail or omit the value):

```bash
curl -i https://imegamartbd.com/private/.env
curl -i https://imegamartbd.com/.env
grep -r "MIM_SMS" dist/ | wc -l      # must be 0
```

---

## 4. Migration and rollback

```bash
php bin/migrate_guard_sms.php            # apply (CREATE TABLE IF NOT EXISTS)
php bin/migrate_guard_sms.php --status   # which tables exist
php bin/migrate_guard_sms.php --rollback --force   # drop ONLY the new tables
```

Tables added: `order_guard_attempts`, `order_guard_list`, `order_review_queue`,
`order_guard_audit`, `order_idempotency`, `sms_outbox`, `sms_daily_usage`.

Rollback is safe because **no existing table is altered or dropped**. `orders`,
`products`, `customers`, `coupons` and `site_settings` are untouched by the migration.
Dropping the new tables plus reverting the code restores the previous behaviour exactly.

`public/api/setup.php` also applies the schema, so an existing deploy flow picks it up.

---

## 5. Cron

```
*/5 * * * * IMEGAMART_ENV_FILE=/home/USER/private/.env /usr/local/bin/php \
  /home/USER/bin/sms_worker.php --reconcile >> /home/USER/logs/sms_worker.log 2>&1

7 3 * * * IMEGAMART_ENV_FILE=/home/USER/private/.env /usr/local/bin/php \
  /home/USER/bin/sms_worker.php --purge >> /home/USER/logs/sms_worker.log 2>&1
```

Set `IMEGAMART_API_DIR` too if the site is not at `<parent-of-bin>/public_html`.
The worker prints a JSON counter line and never prints message bodies or secrets.
There is no public HTTP entry point for it.

---

## 6. Decision rules

| Situation | Result | SMS | Order |
|---|---|---|---|
| Malformed number | 422, `সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।` | no | no |
| Confirmed blacklist | 422, generic blocked message | no | no |
| Suspicious pattern (repeated/sequential/configured) | 422, generic blocked message | no | no |
| Repeated abuse | 429 + `Retry-After`, temporary cooldown | no | no |
| Behavioural suspicion | 202 `needs_review`, honest Bangla status | no | not yet |
| Acceptable | normal workflow | one `order_received` | yes |

Blacklist and pattern share **one** public message and expose no reason code, so the
response cannot be used to probe list membership.

Defaults (admin-editable, `site_settings.order_guard`): 5 failed submissions per
phone/session within 10 minutes → 30-minute cooldown; IP velocity has its own looser
threshold (20 / 10 min → 15 min). A pattern match records a *temporary* blocked attempt
and **never** a permanent blacklist — anyone can type someone else's number.

An audited allowlist entry frees a genuine pattern-matching number, and never bypasses
structural validation, payment verification or amount checks.

---

## 7. SMS behaviour

Template (`site_settings.sms_settings.template_order_received`):

```
I Mega Mart: আপনার অর্ডার #{order_id} পেয়েছি। মোট ৳{total}। যাচাই শেষে ডেলিভারির ব্যবস্থা করা হবে।
```

`{order_id}` and `{total}` come from the server's own values; a client-supplied total is
never used. It says *received*, not *confirmed*. The `I Mega Mart` prefix is re-applied
even if an admin edits the template, because the sender is non-masking.

Outbox states: `queued → processing → provider_accepted → delivered`, plus `failed`,
`suppressed`, `unknown`. **Provider acceptance is not proof of delivery.** Only a DLR of
`DELIVERED` sets `delivered`.

* Eligibility is re-checked immediately before sending, so a cancelled or blocked order
  never receives a stale queued message.
* Retryable failures back off (60s, 5m, 15m, 1h) up to `max_attempts`.
* `unknown` is never auto-retried and the admin Retry button refuses it; resolve it with
  the DLR lookup or mark it manually.
* Missing credentials park the row as `queued` with an explanatory `last_error` —
  checkout is unaffected.
* An SMS failure never undoes an accepted order.

---

## 8. Release steps (deliberately not done)

1. Fill `~/private/.env` on the server; `chmod 600`.
2. Whitelist the server IP and domain, and activate the API key, in the MIM panel.
3. `php bin/migrate_guard_sms.php`
4. Add the cron entries.
5. Admin → SMS → **Test SMS** to your own number (rate-limited, admin-only).
6. Only then set `sms_settings.enabled = true`.

Live sending is **off** by default and no live SMS was sent during development or testing.

---

## 9. Bugs found and fixed while building this

Four defects were found by the tests, not by reading the code:

1. **`INTERVAL ?` binds as zero.** `NOW() - INTERVAL ? SECOND` with a bound parameter
   evaluates as `INTERVAL 0` under `PDO::ATTR_EMULATE_PREPARES => false`. The abuse
   window reset on every attempt, so the cooldown could never fire, and the retention
   purge would have deleted every attempt row regardless of age. Fixed by casting to int
   and interpolating (the value is always our own config, never user input).
2. **Two clocks.** PHP rendered timestamps in `date.timezone` while MySQL compared them
   against `NOW()` in its own `time_zone` — four hours apart on this machine. Every
   "written by PHP, compared against NOW()" window was broken. Fixed by measuring the
   offset once per request (`utils/db_time.php`) and writing every stored timestamp in
   the database's frame.
3. **The bKash gate was unreachable.** `bkash/token.php` executes at include time and
   exits when bKash is unconfigured, so requiring it above the gate made the gate dead
   code. Only an end-to-end HTTP test caught it; the source read correctly.
4. **`$` inside a double-quoted GSM charset** made PHP interpolate part of the string as
   a variable, emitting a warning on every segment estimate.

## 10. Known pre-existing issue (not changed here)

`public/api/setup.php`'s `columnExists()`/`indexExists()` use `SHOW COLUMNS … LIKE ?` and
`SHOW INDEX … WHERE Key_name = ?`. `SHOW` does not accept bound parameters under native
prepared statements (`PDO::ATTR_EMULATE_PREPARES => false`), so these always report
"missing" and the follow-up `ALTER` silently fails inside its `try/catch`. It is harmless
today because the columns already exist, but the same pattern caused two real bugs in this
work and is worth fixing separately. `bin/migrate_guard_sms.php` uses `information_schema`
instead.
