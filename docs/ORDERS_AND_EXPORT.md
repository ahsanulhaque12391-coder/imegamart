# Admin orders and CSV export

The admin Orders page (`src/pages/admin/AdminOrders.tsx`) reads and changes
orders only through `public/api/admin/orders-manage.php`. There is one order
system. The legacy `orders.php` admin list, which returned only the newest 50
orders and was never paged, is no longer used by the admin.

## What the numbers on the page mean

| Element | Filters applied | Scope |
|---|---|---|
| Rows and page count | **All** filters, including the status tab | The current page (25 / 50 / 100 per page) |
| Heading count, “মোট অর্ডার মূল্য”, paid, pending COD, settled, refunded | **All** filters, including the status tab | The **whole** matching result, every page |
| Status tab counts | All filters **except** the status tab itself | The whole matching result |
| CSV export | **All** filters, including the status tab | The whole matching result (never just the page) |

So with the “নিশ্চিত” tab selected, the tabs still show how many orders every
status *would* list, while the heading, the money totals and the export describe
exactly the confirmed orders. The three are computed on the server from one
shared filter (`orderListFilter()` in `utils/order_workflow.php`), so they cannot
disagree.

- **Pending COD is not revenue.** “বাকি COD (আয় নয়)” is cash still to be
  collected. “দোকানে জমা (COD)” counts only money marked settled to the shop,
  never dispatch or delivery.
- **Time zone:** every date filter and every displayed time is Asia/Dhaka.
  Custom ranges include the whole last day (implemented as “before midnight of
  the following day”).
- **Date basis:** a range can be measured against the placed, confirmed, paid,
  dispatched, delivered, closed or settled time.
- **Sorting is stable.** Ties are broken by order id, so paging never shows an
  order twice or skips one. Verified by walking every page of 146 orders:
  146 rows, 146 unique.
- Every filter lives in the URL, so reload, back/forward and a shared link keep it.
- The courier-history risk badge is shown per row but is **not** a filter. The
  server cannot filter on it, and a filter that only applied to the visible page
  would have contradicted the totals and the export.

## Changing an order

Fulfilment, payment and COD settlement are three independent dimensions:

- **Fulfilment** moves only along legal steps: received → confirmed → processing
  → ready to ship → dispatched → delivered, with cancelled or returned where
  allowed. The detail panel offers only the next legal steps.
- **Payment status** is set separately. Refund states need the refund
  permission.
- **COD settlement** appears for COD orders only.
- Each change is recorded in the order's timeline with who, when, from → to
  and the reason.
- Two staff editing the same order: the second save is refused (`row_version`),
  and the panel reloads the current state instead of overwriting it.
- **Bulk actions** apply each order separately and report every refusal with
  its reason. For example, “'received' থেকে 'processing' এ যাওয়া যায় না।”
- **Permissions:** viewers can only look; moderators can confirm and dispatch;
  refunds, settlement and export are admin-only. The server enforces all of
  this; the page only hides what the server would refuse anyway.
- **Courier booking** never invents a tracking number. If the courier returns
  none, the booking is reported as failed.

## CSV export

- Server-built (`orders-manage.php?action=export`), admin only, audited with
  the row count and whether a search was used — never the search term.
- **At most 20,000 rows.** A larger result is **refused** with a message asking
  for a narrower filter. It is never silently cut short.
- UTF-8 with a byte-order mark, so Bangla opens correctly in Excel.
  Timestamps are Asia/Dhaka.
- **Formula-injection defence:** a cell a customer controls that begins with
  `=`, `+`, `-`, `@`, a tab or a carriage return (including full-width forms,
  and after leading spaces) is prefixed with an apostrophe, so a spreadsheet
  shows it as text instead of running it. Stored HTML entities are decoded
  *before* this check.

### Phone numbers in Excel

Opening the CSV by double-clicking it makes Excel guess column types. It treats
`01712345678` as a number and **drops the leading 0** (`1712345678`). The file
itself is correct: every phone number is written in full.

To keep the zeros:

- **Excel:** Data → From Text/CSV → choose the file → Transform Data (or the
  column-type step) → set the *Phone* column to **Text** → Load.
- **Google Sheets:** File → Import → Upload → untick “Convert text to numbers,
  dates and formulas”.
- **LibreOffice Calc:** in the import dialog, set the *Phone* column type to
  **Text**.

The export deliberately does **not** write phones as `="01712345678"`. That is
a formula: it would contradict the formula-injection defence above, and some
tools show it literally. A native `.xlsx` export, where phones are stored as
true text cells, is not implemented. The CSV above remains the supported export.
