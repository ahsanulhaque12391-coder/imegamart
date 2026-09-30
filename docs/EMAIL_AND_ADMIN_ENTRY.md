# Transactional email + protected admin entry

Companion to `docs/ORDER_GUARD_SMS.md`. Covers spec sections 10 and 12.
Everything is additive; checkout, payments, stock and analytics are unchanged.

---

## 1. Three sender profiles

| Purpose | FROM | .env group |
|---|---|---|
| Customer signup verification, customer password reset | `noreply@immbd.com` | `CUSTOMER_MAIL_*` |
| Admin password reset, security notices | `noreply.admin@immbd.com` | `ADMIN_MAIL_*` |
| Optional order receipt / enabled order updates | `order@immbd.com` | `ORDER_MAIL_*` |

The domain is **immbd.com** exactly as supplied, and it is now the storefront
domain as well. These addresses predate that move — they were supplied while the
shop was on imegamartbd.com — so they are used verbatim, never derived from the
site origin.
Each group has `HOST`, `PORT`, `USERNAME`, `PASSWORD`, `ENCRYPTION`,
`FROM_ADDRESS`, `FROM_NAME`.

**These are FROM identities, not destinations.** Signup and reset mail goes only
to the account's own registered address. Order mail goes only to the optional
email entered on that accepted order.

### Blocked: SMTP details were never supplied

Host, port, username and password for immbd.com have **not** been provided, so
all three profiles are unconfigured. This is deliberate — nothing is guessed,
and the MIM API key is never reused as an SMTP password. An unconfigured profile:

* reports itself unhealthy in the admin panel, naming the exact missing keys
* parks queued mail as `queued` with the reason recorded
* **never** falls back to PHP `mail()` from an unauthorised envelope
* **never** fails a saved order

Fill the groups in `~/private/.env` and email starts flowing with no code change.

---

## 2. What the email layer does

* Reuses the existing outbox (`sms_outbox`) on `channel='email'`, so SMS and
  email retries are fully independent. Unique key stays `(order_id, event, channel)`.
* Security mail (`priority=1`) is dispatched ahead of routine notices (`priority=5`).
* States: `queued → processing → provider_accepted`, plus `failed`, `suppressed`,
  `unknown`. **`provider_accepted` means the SMTP server took the handoff — it is
  not proof of inbox delivery**, and nothing in the UI claims otherwise.
* A lost connection after `DATA` becomes `unknown` and is **never** auto-retried.
* Verified TLS with peer verification; a failed STARTTLS upgrade aborts rather
  than continuing in the clear.
* Header injection is blocked at two layers: address validation rejects CR/LF/tab,
  and every header value is sanitised.
* All customer content is HTML-escaped; templates are Bangla, mobile-readable,
  and ship a plain-text alternative.
* COD is never labelled paid. "Received" and "confirmed" are distinct subjects.
* Order mail is suppressed if the order is cancelled before dispatch. Account
  mail (`acct:*`) is not tied to any order and is never suppressed by one.

### Optional checkout email

Blank is valid: a phone/COD order proceeds normally and no account is created.
A malformed address returns `422` with `code: invalid_email`, `field: email` and
a Bangla correction message, so the UI can show it inline. It is validated and
length-bounded server-side, and stored on the order row (`orders.customer_email`).

---

## 3. Admin entry path

**The problem found:** `/loginto@dmin` was hardcoded in `src/lib/adminPath.ts`,
so the admin URL shipped inside `index-*.js` — the main chunk every storefront
visitor downloads. The admin-settings field also stored it in the database,
which published it through the settings API.

**Now:** the path lives only in `ADMIN_LOGIN_PATH` in the private `.env`.

```bash
php bin/generate_admin_path.php     # prints one line to paste into .env
```

The browser asks `POST /api/admin-entry.php {path: location.pathname}` — "is the
URL I am already on the admin entry?" The server answers yes/no. It never
answers "what is the path?", so the endpoint cannot be used to read the secret,
only to confirm a full guess. Probes are rate-limited (20 / 5 min).

Verified: the generated path appears nowhere in `dist/`; old paths
(`/loginto@dmin`, `/admin`, `/admin-login`, `/wp-admin`) return a normal 404 and
are **not** redirected; traversal and over-length input are refused; `GET`
discloses nothing; `X-Robots-Tag: noindex` and `Cache-Control: no-store` are sent.

A secret URL is defence against casual discovery only. Every admin API enforces
authentication and role checks independently — the spec says this and the code
does it.

### Rotating the path

Re-run the generator, replace the line in `.env`, reload. No build, no deploy.
Old bookmarks stop working immediately, which is the point.

---

## 4. `.htaccess` bug fixed

```apache
# before — deleted the header PHP had set
<If "%{REQUEST_URI} =~ m#^/api/#">
  Header unset Cache-Control
</If>
```

The comment said "let PHP control caching", but `Header unset` **removes** the
header, so every `/api/` response — including admin and auth endpoints that send
`no-store` — went out with no cache directive at all. Now `Header setifempty`,
which only supplies a default when PHP sent nothing. Confirmed over HTTP.

---

## 5. Release steps

1. Fill the three mail groups and `APP_URL` in `~/private/.env`.
2. `php bin/generate_admin_path.php`, put the value in `.env`, keep it private.
3. `php bin/migrate_guard_sms.php` (adds the email columns and `orders.customer_email`).
4. Admin → Order Guard & SMS → check each profile reports configured.
5. Set `mail_settings.enabled = true` only after a successful health check.

### SPF / DKIM / DMARC for immbd.com — not done, and deliberately so

These require the real mail provider, which has not been named. Do **not** invent
a DKIM selector or key. Once the provider is chosen:

* **SPF** — add that provider's `include:` to the existing `immbd.com` TXT record.
  Preserve any existing mechanisms; do not replace the record.
* **DKIM** — the provider issues the selector and public key; publish exactly
  what they give you.
* **DMARC** — start at `p=none` with `rua=` reporting, and only tighten after the
  reports show aligned traffic.

Verify with `dig TXT immbd.com`, `dig TXT <selector>._domainkey.immbd.com`,
`dig TXT _dmarc.immbd.com`. **Configuration complete is not the same as inbox
delivery tested** — that needs a real send to a real mailbox after SMTP is supplied.
