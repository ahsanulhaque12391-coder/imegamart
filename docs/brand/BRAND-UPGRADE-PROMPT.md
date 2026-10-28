# I Mega Mart — new branding + calm design upgrade

You are upgrading the immbd.com storefront (this repo: React + Vite + Tailwind v3 + shadcn/ui, runtime themes in `src/lib/themeEngine.ts`) to the **new I Mega Mart brand** with the **calm, premium "BizTree" design system**: deep ink on mist and white, ONE red accent used only for actions, hairline borders instead of shadows, generous spacing, real photos carry the design.

## 0. Look first (required)
Open and study these images before you change any code:

| File | What it shows |
| --- | --- |
| `docs/brand/reference-desktop.png` | Target home page at 1440px (header, hero, trust line, category tiles, product grid, ink band, footer) |
| `docs/brand/reference-mobile.png` | Target home page at 390px (compact header, full-width search, stacked hero, 2-up grid, floating bottom dock) |
| `docs/brand/reference-ui-kit.png` | Logo usage, colour tokens, type, buttons, inputs, chips, notices, product card |
| `docs/brand/refs/*.png` | The founder's approved brand screenshots (browser tab favicon, Facebook profile, website header, red shopping bag, delivery label). The website header must look like `refs/website-header.png`. |

The reference images are **layout and style only**. Product names, prices, categories and trust items in them are placeholders. Keep the site's real content, real products, real admin-managed sections and real trust items.

## 1. Ground rules
- **Restyle, don't rebuild.** Keep every route, API call, form field, validation, cart/checkout flow, i18n string, tracking/pixel/dataLayer event (`TrackingScripts.tsx`, `lib/pixelEvents.ts`, `lib/serverTracking.ts`, `lib/dataLayer.ts`), SEO/JSON-LD logic, admin feature and business rule exactly as it is. Change tokens, CSS, class names and small presentational wrappers only.
- One accent: brand red, only for primary buttons, active states, the cart count badge, sale pills, progress and focus. Everything else is ink on mist/white.
- 1px hairline borders, no resting shadows. Only floating things (dropdowns, popovers, toasts, sticky bars, bottom dock, quick-add pill, consent banner) get the one soft shadow.
- No gradients, glows, glassmorphism, emoji icons or decorative blobs. Icons stay lucide, 1.5–1.75 stroke.
- Never invent business facts (claims, reviews, numbers, policies). Don't change copy except where a layout needs a shorter label you already have in `i18n.ts`.
- Do not deploy, do not run anything in `deploy/`, do not push. Work on a new git branch `brand-calm-upgrade` created from the current branch and commit there in small commits.

## 2. Brand assets (already in the repo — use them, never retype or redraw the logo)
`public/brand/`:
- `imm-logo-horizontal.svg`: red tile mark + "I MEGA" ink + "MART" red, for white or light backgrounds. This is the default site logo.
- `imm-logo-horizontal-on-dark.svg`: same lockup, "I MEGA" in white, for the footer, ink bands and dark admin.
- `imm-logo-horizontal-white.svg`: all-white lockup with a white tile, for photos or red backgrounds.
- `imm-logo-stacked.svg` and `imm-logo-stacked-white.svg`: mark above the name, for square spaces such as empty states and the order-confirmation hero.
- `imm-mark.svg`, `imm-mark-white.svg` and `imm-mark-tile.svg`: the "Momentum M" (3 slanted strokes + closing bar).
- `imm-app-icon.svg`, `imm-app-icon-circle.svg`, `favicon.svg`, `favicon-32.png`, `favicon-48.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png` and `icon-maskable-512.png`.
- `og-image.png` (1200×630) for social sharing.
- `*@2x.png`: raster versions for e-mails and admin uploads.

The mark's geometry is 3 strokes 30 wide, 15 gap, slanted 22.8°, plus a closing bar, in a 200×176 tile with radius 24. The wordmark is Montserrat ExtraBold (800) converted to outlines.

## 3. Tokens — install once, use everywhere
This codebase uses `hsl(var(--x))` with bare HSL triplets. Replace the `:root` block in `src/index.css` **and** the `modern_minimal` preset colours in `src/lib/themeEngine.ts` (they must stay in sync; `modern_minimal` is the storefront default). Leave the other presets alone, but make sure they still render.

| Token | Hex | HSL triplet | Use |
| --- | --- | --- | --- |
| `--background` (mist) | #F5F6F8 | `220 18% 97%` | page background, search fill |
| `--foreground` (ink) | #121826 | `222 36% 11%` | text, utility bar, footer, deep buttons |
| `--card` / `--popover` | #FFFFFF | `0 0% 100%` | cards, header, inputs, panels |
| `--primary` (red) | #D71A28 | `356 78% 47%` | THE accent (white text on it is 5.2:1) |
| `--primary-hover` (new) | #BE1622 | `356 79% 42%` | hover / pressed |
| `--brand-ink` (new) | #B3141F | `356 80% 39%` | red TEXT and links on white (6.9:1) |
| `--secondary` / `--muted` | #F5F6F8 | `220 18% 97%` | quiet fills |
| `--muted-foreground` (stone) | #5B6270 | `220 10% 40%` | secondary text (6.1:1 on white) |
| `--accent` | #FDEDEE | `356 80% 96%` | chips, icon tiles, notices (soft red tint) |
| `--accent-foreground` | #B3141F | `356 80% 39%` | text on accent |
| `--border` (line) | #E5E7EB | `220 13% 91%` | every border and divider |
| `--input` | #8C929E | `220 8% 58%` | form control borders (keeps 3:1 non-text contrast) |
| `--ring` | #B3141F | `356 80% 39%` | focus ring |
| `--photo` (new) | #EEF0F3 | `216 17% 94%` | image placeholders and skeletons |
| `--destructive` | keep red family | `356 78% 47%` | only destructive confirms |
| `--success` / `--warning` | keep | — | order status only, never in brand graphics |

- The old amber `--accent` (40 96% 50%) goes away. Grep every `accent`, `amber-`, `yellow-`, `orange-` usage (flash sale, badges, ratings): ratings stars may stay amber as a functional colour, everything else uses the tokens above.
- Radius: `--radius: 0.75rem` (12px buttons and inputs). Add Tailwind `borderRadius.card = '20px'` for cards, panels, banners and photos, and use 8px for chips. Only 8 / 12 / 20 and 999px pills; no other radii.
- Shadows: keep `--shadow-lg` for overlays only. Remove `shadow-*` from resting cards, product cards, sections and the header.
- Replace hard-coded colours (hex, rgb, `bg-red-600`, `text-gray-500`, `bg-white/80`, …) in storefront components with the semantic classes. Run `rg -n "#[0-9a-fA-F]{3,6}|bg-(red|gray|slate|zinc|amber|yellow|orange|rose)-|text-(red|gray|slate|zinc)-" src/components src/pages` and fix what is storefront UI. Payment brand logos keep their own colours.

## 4. Type
- Google Fonts in `index.html`: `Montserrat:wght@700;800`, `Inter:wght@400;500;600;700`, `Hind Siliguri:wght@400;500;600`, all with `display=swap`. Hind Siliguri replaces Noto Sans Bengali; keep Noto Sans Bengali as the last fallback only.
- `--font-heading: 'Montserrat', 'Hind Siliguri', system-ui, sans-serif;` and `--font-body: 'Inter', 'Hind Siliguri', system-ui, sans-serif;`. Montserrat has no Bangla glyphs, so Bangla headings fall back to Hind Siliguri automatically.
- Body is 15–16px at line-height 1.6 (Bangla 1.7). Lead text is 17px in stone. Use at most 3 sizes per section, and get hierarchy from weight and from ink vs stone.
- Headings use Montserrat 700. Hero/page title is 800. Letter-spacing is −0.02em for Latin and **0 for Bangla** (`:lang(bn)` override). Hero is 52–64px desktop and 32–36px mobile; section titles 28px desktop and 22px mobile.
- Prices use Inter 600 with tabular numerals: 17–19px on cards, 30–34px on the product page. The old price is struck through in stone, 13px.
- Eyebrows are 13px 500 in brand-ink, optionally led by a small red slanted square (the "point").

## 5. Components, in this order
1. **Base:** body on mist, cards white, focus ring (2px brand-ink, offset 2), selection tint.
2. **Buttons** (`components/ui/button.tsx`). Height 48 (`lg`) / 44 (default) / 36 (`sm`), radius 12, Inter 600, no shadow, `active:scale-[.98]`.
   - `default` is red fill with white text (hover `--primary-hover`).
   - `outline` is a 1px ink border on transparent; hover fills white.
   - Add a `deep` variant: ink fill with white text, used for "Buy now" next to "Add to cart" where it fits the existing flow.
   - `primaryOutline` becomes a 1px red border with brand-ink text.
   - `ghost`/`link` use stone and brand-ink.
   - Full-width on mobile for hero and section CTAs.
3. **Inputs:** `.field-control`, `.mfield-control`, `components/ui/input.tsx`, `select` and `textarea`. White, 1px `--input` border, radius 12, height 48, 16px text on mobile.
   - Focus: brand-ink border plus a 3px ring at red/12%.
   - Labels are 13–14px 500 above the field.
   - Errors are 13px 500 ink text with a 3px brand-ink left rule (calm, not a red wall), linked with `aria-describedby`. Keep all checkout scroll-margin logic.
4. **Cards and panels:** white, 1px line border, radius 20, padding 20–24, no shadow.
5. **Header** (`components/layout/Header.tsx`, `SiteLogo.tsx`, `MobileMenuDrawer.tsx`). Match `refs/website-header.png` and `reference-desktop.png`.
   - Optional ink utility bar, 32px tall with 12px text. Use only items that already exist (language toggle, track order, help/contact).
   - White main row: logo 32–36px tall, the search bar (mist fill, 1px line border, radius 12, red search button attached on the right), and icon + label actions (13px 500).
   - The cart count badge is red. Keep the `cart-bump` animation.
   - Category row: 44px, 13–14px 500 links. The active link gets brand-ink text and a 2px red underline.
   - 1px line under each row; no header shadow.
   - Mobile: menu icon, logo 28px, account and cart icons, and a full-width search row below.
6. **SiteLogo:** default to `<img src="/brand/imm-logo-horizontal.svg" alt="I Mega Mart" height=…>`, with the on-dark variant via a prop.
   - Treat the old bundled `/logo.png` and `/logo-mark.*` as "not set", so the new lockup shows.
   - A genuinely custom admin-uploaded logo still wins.
   - Keep `fetchpriority`/eager loading and set width/height to avoid layout shift.
   - Also update the admin sidebar logo (`AdminLayout.tsx`, `src/assets/admin-logo.png`) to the tile mark.
7. **Hero** (`HeroCarousel.tsx`). Keep all admin-managed slides and behaviour; restyle the frame.
   - Use the reference split layout: copy in a white panel on the left (eyebrow, display headline, lead, primary + outline buttons) and the photo on the right with radius 20. Slides whose design is image-only keep showing just the image, framed with radius 20.
   - Dots or progress use red on a line-coloured track.
   - Optional brand device: three small red slanted strokes in the photo corner. Use it once, never behind text.
8. **Section headers** (`SectionHeader.tsx`): title on the left (Montserrat 28px) and a "See all" text link on the right (brand-ink, underline offset 4px). No icons or colour blocks behind titles.
9. **Product card** (`ProductCard.tsx`, `ProductGrid.tsx`, `ProductRow.tsx`). Match `reference-ui-kit.png`.
   - White card, 1px line border, radius 20, overflow hidden.
   - Photo is about 1:1.05 on the `--photo` colour; on hover it scales to 1.03 over .4s and the card border turns red.
   - Title is 15px 500 with a 2-line clamp. Then the price, then a 13px stone meta line, using only data that already exists.
   - Discount is a red pill at top left. Existing rating stays inline and small.
   - Quick add becomes a white pill at the bottom right of the photo (cart icon + label, 40–44px tall, 999px radius, soft float shadow). It is visible on hover on desktop and always visible on touch (`@media (hover:none)`).
   - Keep quick view, the Buy Now rules for products with options, fly-to-cart and every tracking call exactly as they are.
10. **Category tiles** (`CategorySlider.tsx`): 4:5 photo tiles, radius 20, label in a white 90% pill at the bottom. 7-up on desktop; horizontal scroll with snap on mobile.
11. **Trust bar** (`TrustBar.tsx`): content stays admin-managed. Restyle as a white strip with 1px line top and bottom borders, each item an icon in a 40px soft-red tile (radius 12) next to a 15px 500 label. 4-up on desktop, 2-up on mobile.
12. **Flash sale / promo banners / countdown:** calm. White or ink panels, radius 20; countdown digits in ink tiles with white tabular numbers; red only on the CTA.
13. **Footer:** ink background with the on-dark logo, 13px 600 column headings at 70% white, 14px links at 75% white, and a 1px rgba(255,255,255,.12) divider above the base row. Payment logos sit on small white tiles.
14. **Mobile bottom nav** (`MobileBottomNav.tsx`) becomes a floating dock, as in `reference-mobile.png`.
    - White pill 16px from the sides and 12px from the bottom, 64–68px tall, radius 20, 1px line border, float shadow, plus `env(safe-area-inset-bottom)`.
    - Icons 22px in stone; the active one is brand-ink. Cart is the raised 56px red centre button with its count.
    - Keep its existing routes and hide rules (checkout etc.), and make sure the WhatsApp button and FloatingCart never overlap it.
15. **Product page** (`ProductPage.tsx`, `ProductMediaGallery.tsx`).
    - Gallery photos radius 20; thumbnails radius 12 with a red ring when active.
    - Title is Montserrat 700, 24–30px; price 30–34px.
    - Add to cart is an outline (or deep) button and Buy now is the primary button, keeping the current order and logic.
    - Specs, FAQ and reviews go in white panels.
    - The existing sticky buy bar is restyled white with a top 1px line, the bar shadow and safe-area padding.
16. **Cart, checkout, order confirmation, track order, login/profile, policy pages, 404:** same tokens, white panels, calm summaries, a prominent primary CTA, no visual noise. Do not touch field order, validation, lead capture, coupon logic, delivery-zone logic or payment selection.
17. **States:** skeletons in `--photo` with matching radii; image placeholders use `--photo` and never a broken icon. Empty states use the stacked logo or mark at 40% opacity, one sentence and one button. Toasts (sonner) are white with the float shadow.
18. **Admin:** light touch only. Apply the tokens and the new logo so it matches, but don't redesign admin layouts.

## 6. Head, icons, SEO
- `index.html`:
  - Replace `/favicon.png?v=5` with `<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml">` and the 32/48 PNG fallbacks.
  - Add `<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">`.
  - `theme-color` becomes `#D71A28`.
  - `og:image` and `twitter:image` become `__SITE_ORIGIN__/brand/og-image.png` (keep the placeholder pattern and update `prerender.php`/`boot.php` too if they inject logos).
  - Keep `public/favicon.png` as a copy of `favicon-48.png` for old links.
- Update the inline pre-render/no-JS fallback styles in `index.html` (the `box.innerHTML` block and any inline colours) to the new tokens.
- JSON-LD `logo` (`components/seo/JsonLd.tsx`) becomes `/brand/icon-512.png`. Update the web manifest icons if a manifest exists.
- `lib/siteSettings.ts`: change the default `logoUrl` to `/brand/imm-logo-horizontal.svg`, and keep backward compatibility for stored values.

## 7. Motion
Subtle and fast:
- 180ms page fade-in.
- Image fade-in .3s.
- Card image hover scale 1.03.
- Button press scale .98.
- Cart bump as existing.

Remove bouncy/elastic animations from storefront UI (`bounce-in`, `pulse-soft` on CTAs). Respect `prefers-reduced-motion`.

## 8. Work plan (commit after each phase)
1. **Tokens and fonts:** `index.css`, `themeEngine.ts`, `tailwind.config.ts`, `index.html` fonts/meta/icons, SiteLogo.
2. **Primitives:** button, input, card, badge, dialog/sheet/dropdown/toast surfaces.
3. **Layout:** header, mobile menu, footer, bottom dock, floating buttons.
4. **Home:** hero, sections, category tiles, trust bar, flash sale, promo banners, product cards.
5. **Shop / product / cart / checkout / order confirmation / track order / account / policies / 404.**
6. **Admin touch-up and the hard-coded colour sweep.**

## 9. Verify before you say done
- Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`; all must pass. Fix any test you broke by changing markup, without weakening what the test checks.
- `npm run build:staging` then `npm run serve:staging` (mock API on port 4180). Take Playwright screenshots at **360, 390, 768 and 1280px** of: home, shop, a product page, cart, checkout, order confirmation, track order, login and a Bangla page (`lang=bn`). Compare them with `docs/brand/reference-*.png` and fix differences in spacing, radius, colour and type.
- Check:
  - no horizontal scroll at any width;
  - sticky bars, dock, WhatsApp and floating cart never cover content or each other;
  - 44px minimum touch targets;
  - visible focus everywhere;
  - AA contrast;
  - the quick-add pill is visible on touch;
  - Bangla has no negative tracking and conjuncts aren't clipped.
- Re-run the hard-coded colour grep and confirm only intentional exceptions are left (payment logos, rating stars, success/warning statuses).
- Confirm nothing in tracking, checkout or API behaviour changed: `git diff --stat` should show style/markup files only. Call out anything else.
- Save the final screenshots to `docs/brand/after/` and reply with a 6–10 line report: what changed, what you kept, anything you skipped and why, and anything the owner must do in Admin (e.g. remove an old uploaded logo in Settings → Branding so the new one shows).
