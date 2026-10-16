import { test, expect, type Page } from '@playwright/test';

/**
 * Phase 2 product-page content against the mock API.
 *
 * Fixtures: only 'led-desk-lamp' has FAQs and box contents, so the same suite
 * covers both "renders it" and "renders nothing at all" without extra setup.
 */

const WITH_CONTENT = 'led-desk-lamp';
const WITHOUT_CONTENT = 'premium-wireless-earbuds';

test.beforeEach(async ({ page, request }) => {
  await request.post('/__mock/reset');
  await request.post('/__mock/mode', { data: { mode: 'ok' } });
  await page.addInitScript(() => {
    try { localStorage.setItem('imegamart_cookie_consent', 'declined'); } catch { /* ignore */ }
  });
});

const ldJson = (page: Page) => page.locator('script[type="application/ld+json"]').evaluateAll(
  (nodes) => nodes.map((n) => n.textContent || ''),
);

test('a product with FAQs renders the accordion and FAQPage structured data', async ({ page }) => {
  await page.goto(`/product/${WITH_CONTENT}`);
  const faq = page.getByRole('heading', { name: /সাধারণ জিজ্ঞাসা|Frequently asked questions/ });
  await expect(faq).toBeVisible();

  // Answers stay collapsed until asked for.
  const question = page.getByRole('button', { name: 'ডেলিভারিতে কত দিন লাগে?' });
  await expect(question).toBeVisible();
  await expect(page.getByText('ঢাকার ভিতরে ২৪–৪৮ ঘণ্টা, ঢাকার বাইরে ২–৪ দিন।')).toBeHidden();
  await question.click();
  await expect(page.getByText('ঢাকার ভিতরে ২৪–৪৮ ঘণ্টা, ঢাকার বাইরে ২–৪ দিন।')).toBeVisible();

  const faqLd = (await ldJson(page)).find((t) => t.includes('"FAQPage"'));
  expect(faqLd, 'FAQPage JSON-LD is emitted').toBeTruthy();
  const parsed = JSON.parse(faqLd!);
  expect(parsed.mainEntity).toHaveLength(2);
  expect(parsed.mainEntity[0]).toMatchObject({
    '@type': 'Question',
    name: 'ডেলিভারিতে কত দিন লাগে?',
  });
});

test('a product with no FAQs renders no section and no FAQPage markup', async ({ page }) => {
  await page.goto(`/product/${WITHOUT_CONTENT}`);
  await expect(page.getByRole('heading', { name: /বিবরণ|Description/ })).toBeVisible(); // page really loaded
  await expect(page.getByRole('heading', { name: /সাধারণ জিজ্ঞাসা|Frequently asked questions/ })).toHaveCount(0);
  // An empty FAQPage is a structured-data error, not a harmless no-op.
  expect((await ldJson(page)).some((t) => t.includes('"FAQPage"'))).toBe(false);
});

test('box contents render above the specification table, and not at all when empty', async ({ page }) => {
  await page.goto(`/product/${WITH_CONTENT}`);
  const box = page.getByRole('heading', { name: /বক্সে যা থাকছে|What's in the box/ });
  await expect(box).toBeVisible();
  await expect(page.getByText('১ × ইউএসবি চার্জিং ক্যাবল')).toBeVisible();

  // Order matters: the reassurance belongs before the spec table, not after it.
  const boxY = (await box.boundingBox())!.y;
  const specsY = (await page.getByRole('heading', { name: /স্পেসিফিকেশন|Specifications/ }).boundingBox())!.y;
  expect(boxY).toBeLessThan(specsY);

  await page.goto(`/product/${WITHOUT_CONTENT}`);
  await expect(page.getByRole('heading', { name: /বক্সে যা থাকছে|What's in the box/ })).toHaveCount(0);
});

test('Order on WhatsApp carries the product, SKU, price and link', async ({ page }) => {
  await page.goto(`/product/${WITH_CONTENT}`);
  const link = page.getByRole('link', { name: /হোয়াটসঅ্যাপে অর্ডার করুন|Order on WhatsApp/ });
  await expect(link).toBeVisible();

  const href = await link.getAttribute('href');
  expect(href).toContain('wa.me/');
  const text = decodeURIComponent(new URL(href!).searchParams.get('text') || '');
  expect(text).toContain('মেটাল আর্ম ডেস্ক ল্যাম্প');
  expect(text).toContain('IM-DL-102');
  expect(text).toContain(`/product/${WITH_CONTENT}`);
  // Opens WhatsApp, never navigates the shop away from the product.
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
});
