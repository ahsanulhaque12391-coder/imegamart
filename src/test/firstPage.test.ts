import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HERO_SIZES, HERO_WIDTHS } from '@/lib/heroPhoto';
import { PHOTO_SIZES, PHOTO_WIDTHS } from '@/lib/productPhoto';
import { OFFERS_PATH, categoryPath, isListPage, storeLink } from '@/lib/storeLinks';
import { translationsEn } from '@/lib/translationsEn';
import { PUBLIC_PAGES } from '@/publicPages';
import heads from '../../public/api/utils/page_head.json';
import texts from '../../public/api/utils/page_text.json';

// boot.php writes each page's first screen into the HTML (public/api/utils/first_page.php), and
// the app draws the same page over it. These hold the two together.
const read = (file: string) => readFileSync(file, 'utf8');
const boot = read('public/boot.php');
const firstPage = read('public/api/utils/first_page.php');
const php = (name: string) => new RegExp(`const ${name} = (?:'([^']+)'|(\\d+))`).exec(firstPage)!.slice(1).find(Boolean);

describe("a page's first HTML and the app's page", () => {
  it('use the same words', () => {
    for (const [key, words] of Object.entries(texts.say)) expect([key, words]).toEqual([key, translationsEn[key]]);
  });

  it('know the same addresses', () => {
    const fixed = PUBLIC_PAGES.map((page) => page.path).filter((path) => !path.includes(':'));
    const served = [...boot.match(/\$known = in_array\(\$route, \[([^\]]+)\]/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(served.sort()).toEqual([...fixed].sort());
    expect(Object.keys(heads.head).sort()).toEqual(fixed.filter((path) => path !== '/').sort());
    expect(Object.keys(texts.docs).every((path) => fixed.includes(path))).toBe(true);
  });

  it('download one file for a picture they both show', () => {
    expect(firstPage).toContain(`const FP_HERO_SIZES = ['${HERO_SIZES.alone}', '${HERO_SIZES.besideTiles}'];`);
    expect(php('FP_HERO_MAX')).toBe(String(Math.max(...HERO_WIDTHS)));
    expect(php('FP_PHOTO_SIZES')).toBe(PHOTO_SIZES);
    expect(php('FP_PHOTO_MAX')).toBe(String(Math.max(...PHOTO_WIDTHS)));
    expect(read('src/components/product/ProductCard.tsx')).toContain(`const IMG_SIZES = '${php('FP_CARD_SIZES')}';`);
  });

  it('meet in index.html, where boot.php looks for them', () => {
    const page = read('index.html');
    for (const mark of ['<!--boot-->', '<!--/boot-->', '<!--page-->', '<!--/page-->', '<img data-logo', '/*app*/']) expect(page.split(mark)).toHaveLength(2);
    for (const tag of ['<title>', '<link rel="canonical" data-rh="true" href="', '<meta name="robots"', '<meta property="og:url" data-rh="true" content="']) expect(page.split(tag)).toHaveLength(2);
    expect(existsSync('public/prerender.php')).toBe(false); // everyone gets this one page, link previews too
  });
});

describe('the address of a category and of the offers', () => {
  it('is its own', () => {
    expect(categoryPath('Combo Offer')).toBe('/collections/Combo%20Offer');
    expect(OFFERS_PATH).toBe('/offers');
  });

  it('is a page that lists products, for the reports and the cart button', () => {
    for (const path of ['/shop', '/Shop/', '/offers', '/collections/baby-item-toys']) expect([path, isListPage(path)]).toEqual([path, true]);
    for (const path of ['/', '/product/shop', '/collections/', '/shop/x', '/cart']) expect([path, isListPage(path)]).toEqual([path, false]);
  });

  it('takes the place of an old one saved in the admin', () => {
    expect(storeLink('/shop?cat=baby-item-toys')).toBe('/collections/baby-item-toys');
    expect(storeLink('/shop?cat=baby-item-toys&sort=price_asc')).toBe('/collections/baby-item-toys?sort=price_asc');
    expect(storeLink('/shop?offer=1')).toBe('/offers');
    for (const link of ['/shop', '/shop?sort=price_asc', '/product/x', 'https://example.com/shop?cat=x', '']) expect(storeLink(link)).toBe(link);
  });
});
