# FIX-01: banner, trust line, "human-made" feel, card buttons

The owner reviewed the `brand-calm-upgrade` home page. Four changes are needed.
- **Target images:** `docs/brand/fix-01-desktop.png` (1280px) and `docs/brand/fix-01-mobile.png` (390px).
- **Current state:** `docs/brand/after/home-*.png`.

The same rules as `BRAND-UPGRADE-PROMPT.md` still apply: restyle only, keep every route, API call, cart/checkout logic, tracking call and admin feature, and stay on the `brand-calm-upgrade` branch.

## 1. Hero: full-width banner only, no text panel beside it
File: `src/components/home/HeroCarousel.tsx`.
- Remove the split layout completely: the `CopyPanel`, `Point` and `withCopy` branches. **Every slide renders as one full-width banner**, using the existing `Banner` component (contain + solid edge fill, which the owner already approved) in a 5:2 frame.
  - The slide `title`/`subtitle`/`ctaText` are used only for the image `alt` / `aria-label`.
  - The whole banner links to `ctaLink`, as before.
- Radius: 16px on desktop, 12px on mobile (less bubbly than 20).
- Remove the white pill of controls that sits on top of the image. Put slim indicators **below** the banner (12px gap):
  - 3px-tall dashes, left aligned. The active one is 28px wide in red; the others are 14px wide in `--border` grey.
  - Each dash keeps a 44px invisible tap area.
  - When autoplay is on, add a small "Pause / Play" text button (12px, stone) on the right; the pause control is required for accessibility.
- Arrows appear on desktop hover only: small 36px white circles inside the banner edges with no shadow. Keep swipe on touch.
- With no active slides, render nothing (no fallback copy panel). The loading skeleton stays a 5:2 block.

## 2. Trust strip: one quiet line, much less text
File: `src/components/home/TrustBar.tsx`.
- Remove the white card box and the pink 40px icon tiles. Make it one plain row right under the banner indicators:
  - 1px `--border` line above and below, 12px vertical padding, no background.
  - 13.5px text in ink and 600 weight on the amounts, with small 16–17px inline icons in ink (stroke 1.6) and 22px gaps between items.
- **Max 4 items, shorter labels.** Dhaka and outside-Dhaka sit together under ONE truck icon: `ঢাকা ৳70  ঢাকার বাইরে ৳130`. Then free delivery over the threshold and cash on delivery.
  - Drop "Online order tracking"; it is already in the header.
  - Add new short i18n keys in both languages (keep the old keys) for these labels. Never invent new claims; amounts still come from `useDeliveryCharges`/payment settings exactly as now.
- Mobile: a single line that never wraps, with at most 3 items (Dhaka + outside, COD). Overflow scrolls horizontally with the scrollbar hidden.
- Admin-configured trust items: show the first 4 in the same quiet style.

## 3. Make it feel custom-designed, not like an AI template
The owner says the page "looks AI-made". Fix these specific template tells across the storefront:
1. **Eyebrows:** delete every decorative eyebrow (red slanted square + "I Mega Mart") above headings.
2. **Pastel icon tiles:** remove them everywhere (trust line, cart, checkout, order confirmation, empty states). Icons sit inline in ink or stone.
3. **Radii:** product/category cards 12px, banners 16px, buttons 10px, chips/badges 6px. Stop using 20px on everything.
4. **Product photos are 1:1 and full-bleed** (owner's request, see section 5). Each photo fills its square tile edge to edge, with no white or grey box around it, no padding and no floating `inset-3` thumbnail.
5. **Category section:**
   - Use real pictures: `category.image` if set, otherwise the first in-stock product image from that category.
   - Round 92px thumbnails (72px on mobile) on white with a 1px border, label below in Hind Siliguri 500 14px.
   - **Never generic lucide icons in grey boxes.**
6. **Section headers:**
   - Title on the left in 600 weight (Hind Siliguri for Bangla, Montserrat 700 only for page titles; no 800 except the logo), 26px desktop / 20px mobile.
   - On the right, the "সব দেখুন"/View all link plus the slider's prev/next buttons (34px white circles with a 1px border).
   - **Move the row arrows out of the card area**; they must not overlap cards.
7. **Countdown (weekly offer):** plain inline text with tabular numbers, e.g. "Offer ends in 1d 23h 51m", in ink with a small red dot. No four heavy black blocks.
8. **Discount badge:** a small soft-red tint (`--accent`) with red-ink text, 6px radius, 11.5px 600. Keep solid red only for "Buy now", the cart count badge and the active slide indicator. Overall: much less red.
9. **Spacing rhythm:** 44px between home sections on desktop and 28px on mobile; grid gap 16px desktop and 10px mobile. Keep alignment to the container edges consistent.
10. Floating elements (WhatsApp, the mini cart pill, the bottom dock) must never sit on top of section headers, cards or buttons in a real viewport. Check at 390 and 1280 with an actual viewport, not only full-page captures.

## 4. Product card: "Add to cart" at the bottom, beside "Buy now"
File: `src/components/product/ProductCard.tsx` (and any grid/row wrappers).
- Remove the quick-add pill from the photo, including its hover-reveal / `@media (hover:none)` logic. The desktop quick-view eye button may stay.
- Put a bottom action row in the card body (`mt-auto`, 10px above):
  - **Simple product, in stock:**
    - From `md` up: two equal buttons. On the left, an outline button (1px `#C9CDD4`, white, ink text, cart icon + `t('product.addToCart')`). On the right, a red primary "Buy now". 40px tall, 10px radius, 8px gap.
    - Below `md` (2-up phone grid): `grid-template-columns: 44px 1fr`, with an icon-only outline cart button (aria-label `t('card.addToCartAria', { name })`) and a red "Buy now", both 44px tall.
    - Labels must never wrap or truncate. Use a container query or the card width to switch to the icon-only cart button whenever the card is too narrow.
  - **Product that needs options:** one full-width outline button `t('card.chooseOptions')` linking to the product page, with the existing `handleSelectItem`.
  - **Out of stock:** one disabled full-width button `t('card.outOfStock')`.
- **Wiring stays exactly as now:**
  - Add to cart calls the existing `handleAdd`: `addToCart`, the stock-limit toast, `trackAddToCart`, `flyToCart` from the clicked button, and the success toast with "View cart".
  - Buy now calls the existing `handleBuyNow`.
  - No tracking or cart logic changes.
- Card: white, 1px `--border`, 12px radius, `overflow:hidden`. The photo sits at the top as a full-bleed **1:1** square (see section 5). Title 14.5px 500 with a 2-line clamp, price 17px 600, rating line small.

## 5. All product images are 1:1, full view (owner's latest request)
Reference: the owner's example, `docs/brand/refs/product-photo-1x1.png`. The photo fills a square tile completely, with rounded corners.
- Every product image surface uses `aspect-ratio: 1 / 1` with `object-fit: cover`, `object-position: center` and a `--photo` background while loading:
  - product cards (all grids and rows, shop page, related products, search results);
  - the quick-view modal;
  - the product page main gallery image and its thumbnails;
  - cart and checkout line-item thumbnails;
  - order confirmation / track order item thumbnails;
  - the category thumbnails, as round crops.
- No `object-fit: contain`, no inner padding and no letterbox bands on product images. The hover second image stays and also uses cover.
- Radius: the photo follows the card radius (12px) at the top of cards, 12px for gallery images, 8px for small thumbnails.
- `OptimizedImage`: add or use a `fit="cover"` path for these. Request square `widths`, and keep width/height attributes (equal) so there is no layout shift.
- Admin: in the product image upload hint (admin → products), add a short note: "Use square photos (1:1), at least 1080×1080". Do not change the upload logic.
- Hero banners are NOT product images: they keep the 5:2 banner with the contain + edge fill.

## 6. Check and report
- Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Only the 4 already-known failing tests may fail.
- Run `npm run build:staging` and `npm run serve:staging`. Screenshot home and shop at 360, 390, 768 and 1280px into `docs/brand/after-fix-01/`, compare them with `fix-01-desktop.png` / `fix-01-mobile.png`, and fix the differences.
- Also check:
  - no horizontal scroll;
  - card buttons don't wrap at 360px;
  - floating buttons don't cover content;
  - the hero pause button works;
  - `git diff --stat` shows no tracking, context, service or API files.
- Commit on `brand-calm-upgrade` and reply with a 5-line summary.
