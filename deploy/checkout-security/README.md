# Checkout security patch — for production review

**Status: prepared and verified locally. NOT deployed.** Deploying to
production is a separate approval step. Nothing in this package has been run
against the live site; no test order was placed on production.

## What it fixes

Every finding below was demonstrated on this machine against an unmodified
copy of the code as received (`original/`, byte-identical to
`staging/storefront/` and git commit `22e9c42`, apart from line endings), then
shown closed on the patched copy. Same attacks, same database, and a local
bKash test double. The real gateway was never contacted.

| # | Finding | As received | Patched |
|---|---|---|---|
| 1 | An order line with no catalogue product is charged the **client's own price** | VULNERABLE: HTTP 201, order total ৳71 for "iPhone 15 Pro Max" | SAFE: HTTP 422, no order |
| 2 | The stored product name is **whatever the client sent** | VULNERABLE: stored "FORGED iPhone 15" at the real price | SAFE: catalogue name |
| 3 | Quantities are coerced (`intval`): 2.5 → 2, −3 → 1 | VULNERABLE: HTTP 201 | SAFE: HTTP 422 |
| 4 | A **৳1 bKash payment confirms any existing order** it names (`courier/payment.php` `execute_payment`, public, no amount check) | VULNERABLE: someone else's ৳1,220 COD order became `bkash` / `confirmed` with the attacker's TxnID | SAFE: order stays `cod` / `pending` |
| 5 | An **underpaid** bKash order (pay ৳1, then submit the order with that TxnID) looks paid to staff | VULNERABLE: no warning | SAFE: order note reads “সতর্কতা: bKash-এ ৳1.00 পরিশোধ হয়েছে, কিন্তু অর্ডারের মোট ৳469.00 — মেলেনি। যাচাই না করে পাঠাবেন না।” |

Full output: `verify-asreceived.txt` and `verify-patched.txt` (run on 2026-09-15).
The as-received copy scored 6 vulnerable, 0 safe; the patched copy 0 vulnerable, 6 safe.
(Findings 4 and 5 each count one case; finding 3 counts two: 2.5 and −3.)

## Production exposure

- **Code:** the as-received code contains all five. If production still runs
  it, the site is exposed.
- **Live site: unverified.** There is no access to the production server, its
  files or its database, and no exploit was attempted there. Whether production
  matches the as-received files cannot be confirmed from here.
- **Finding 4 needs bKash gateway credentials** to be enabled in
  admin → Courier & Payment. Findings 1–3 and 5 need nothing enabled.

## Files (5) — `patched/` replaces the same paths under `public_html/api/`

| File | Change | Reachable in production today? |
|---|---|---|
| `orders.php` | Lines must be catalogue products: whole-number quantity 1–100, max 50 lines, a real option where the product has options, per-product stock across lines; name and price from the catalogue. A claimed bKash TxnID is checked against completed gateway payments for exactly the server total, and the verdict is written to `orders.notes`. Line problems answer 422 with a Bangla message. | Yes |
| `courier/payment.php` | `execute_payment` and `callback` confirm only a pending bKash order whose server total equals the collected amount, to the paisa. | Yes, when bKash is enabled |
| `bkash/execute.php`, `bkash/callback.php` | Same guard. The server-side Purchase event fires only for an order the payment actually confirmed. | No — see “Pre-existing defect” |
| `bkash/create.php` | Only this site's own `/api/bkash/callback.php` is accepted as the callback URL. | No — see “Pre-existing defect” |

Reviewable diff: `checkout-security.patch` (`diff -ru original patched`).

## Dependencies, migration, compatibility

- **No new files, libraries or PHP extensions.** Each patched file stays
  self-contained. It does **not** depend on any of the other work on this branch.
- **No database migration.** Uses existing columns only: `orders.notes`,
  `payment_transactions.trx_id` / `status` / `amount`, `products.variants`.
- PHP 7.4-compatible syntax (checked with `php -l`).
- **Works with the frontend currently in production.** That frontend already
  sends catalogue product IDs, whole-number quantities and the same option
  labels. No frontend deploy is needed.
- Behaviour a customer can notice: an invalid line now gets a clear Bangla 422
  instead of being silently "repaired". Staff now see a verification note on
  bKash orders.

## Pre-existing defect found, deliberately NOT changed here

`bkash/token.php` runs its endpoint code on every `require`. When `create.php`
or `execute.php` include it on a POST, they return the token and exit; when
`callback.php` includes it on bKash's GET redirect, it returns 405. **The
`/api/bkash/` merchant checkout therefore cannot open or complete a payment at
all in the as-received code.** Fixing that would switch on a payment flow that
has never run in production, so it is not bundled into a security patch. It is
fixed on the development branch, together with an order-first bKash flow. The
guards above are included so the flow stays safe if it is ever enabled.

## Known limits of this minimal patch

- In the as-received flow the payment happens *before* the order exists. This
  patch can therefore only **flag** a mismatched bKash order for staff; it
  cannot refuse it, because refusing would lose a customer's real payment. The
  branch fixes this properly: the order is created first, bKash is charged
  exactly its total, and the order becomes paid only on an exact match.
- Per-variant prices are still not charged (`products.price` only), as before.
  That is a pending business decision.
- Server-side Purchase tracking in `orders.php` is unchanged: it still fires
  for every order, including unverified bKash orders.

## Deploy (after approval)

1. Take a backup of the five files currently on the server, then **compare
   them with `original/`**. If they differ, stop: production is not the code
   this patch was written against.
2. Deploy to a staging copy first and run
   `php verify.php --base=<staging> --dsn=... --user=... --pass=... --mock-bkash-dir=... --mock-bkash-url=...`
   against a **staging database**. Expect `0 vulnerable`. Never point it at
   production.
3. Upload the five files from `patched/public/api/`.
4. Smoke test: one COD order from the real storefront; confirm it appears in
   admin with the catalogue names and prices.
5. Watch `api/logs/server.log` for `Checkout: unverified bKash claim` and
   `bKash execute: … did not match` for the first days.

## Rollback

Upload the five files from `original/public/api/`, or from the backup taken in
step 1. No data migration needs undoing. Order notes written while the patch
was live stay (they are plain text).
