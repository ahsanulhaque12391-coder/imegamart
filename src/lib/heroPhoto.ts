/**
 * How wide the home page's banner is on each screen (HeroCarousel.tsx), beside the two tiles and
 * without them. boot.php writes the same into the first HTML (FP_HERO_SIZES in
 * public/api/utils/first_page.php), so the browser downloads one file for both. A phone's
 * screen is denser than an eye can tell: twice the banner's width is enough.
 */
export const HERO_SIZES = {
  alone: '(min-width: 1280px) 1216px, (min-width: 1024px) 95vw, (min-resolution: 2.1dppx) 78vw, 100vw',
  besideTiles: '(min-width: 1280px) 808px, (min-width: 1024px) 65vw, (min-resolution: 2.1dppx) 78vw, 100vw',
};
export const HERO_WIDTHS = [640, 960, 1280, 1920];

/** The banner's frame, width by height. Artwork of (nearly) this shape leaves no band to fill. */
const FRAME = 1718 / 916;
export function fillsFrame(width?: number, height?: number): boolean {
  return Boolean(width && height && Math.abs(width / height / FRAME - 1) < 0.01);
}
