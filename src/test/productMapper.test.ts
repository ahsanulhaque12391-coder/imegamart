import { describe, expect, it } from 'vitest';
import { mapApiProduct } from '@/services/api';

/**
 * The admin product form is seeded from exactly what mapApiProduct returns and
 * saves exactly those values back. Every field the form edits must therefore
 * survive the API row → Product mapping, or a plain "open and save" wipes it
 * (which is what happened to cost price, original price, category and the
 * flags before this test existed).
 */
describe('mapApiProduct keeps every admin-editable field', () => {
  const row = {
    id: 10, name: 'Bouncer', slug: 'bouncer', short_description: 'short', description: 'long',
    seo_title: 'Musical Baby Bouncer', seo_description: 'Snippet',
    price: '2230.00', original_price: '2950.00', cost_price: '1130.00', stock: '97', sku: 'B-1',
    weight: '2 kg', brand: 'Happy', category: 'Toys', category_slug: 'toys',
    is_featured: 1, is_trending: 0, is_best_seller: 1, is_new_arrival: 0, is_flash_sale: 1,
    flash_sale_end_date: '2026-12-31', sold_base: 25, show_stock_badge: 1, inline_checkout: 1,
    images: ['/uploads/products/a.webp?iw=1200&ih=1500&v=480,960'],
  };

  it('maps prices, cost, category and flags from the snake_case row', () => {
    const p = mapApiProduct(row);
    expect(p.price).toBe(2230);
    expect(p.originalPrice).toBe(2950);
    expect(p.costPrice).toBe(1130);
    expect(p.shortDescription).toBe('short');
    expect(p.seoTitle).toBe('Musical Baby Bouncer');
    expect(p.seoDescription).toBe('Snippet');
    expect(p.categorySlug).toBe('toys');
    expect(p.stock).toBe(97);
    expect(p.sku).toBe('B-1');
    expect(p.isFeatured).toBe(true);
    expect(p.isBestSeller).toBe(true);
    expect(p.isFlashSale).toBe(true);
    expect(p.isTrending).toBe(false);
    expect(p.flashSaleEndDate).toBe('2026-12-31');
    expect(p.soldBase).toBe(25);
    expect(p.showStockBadge).toBe(true);
    expect(p.inlineCheckout).toBe(true);
  });

  it('keeps "no cost recorded" distinct from a cost of zero', () => {
    expect(mapApiProduct({ ...row, cost_price: null }).costPrice).toBeUndefined();
    expect(mapApiProduct({ ...row, cost_price: '0' }).costPrice).toBe(0);
    expect(mapApiProduct({ ...row, cost_price: undefined, costPrice: 50 }).costPrice).toBe(50);
  });
});
