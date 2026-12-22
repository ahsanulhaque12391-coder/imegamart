/**
 * The photo box of a product page: the sized copies it offers, and how wide it is
 * on each screen (container and grid of ProductPage.tsx). With the exact width a
 * phone takes the 720px copy instead of the 960px one. boot.php writes the same
 * two into the first HTML, so the browser downloads one file for both.
 */
export const PHOTO_WIDTHS = [480, 720, 960];
export const PHOTO_SIZES = '(min-width: 1280px) 640px, (min-width: 1024px) 400px, (min-width: 768px) 340px, (min-width: 640px) 592px, calc(100vw - 32px)';
