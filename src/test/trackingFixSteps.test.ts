import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { customerEmail, isShopEmail, isShopPhone } from '@/lib/shopIdentity';
import { buildUserData, dlPurchase, dlViewItem, pushDataLayerEvent } from '@/lib/dataLayer';
import { trackBeginCheckoutClick } from '@/lib/funnelTracking';

type Entry = Record<string, unknown>;
const dl = () => (window as unknown as { dataLayer: Entry[] }).dataLayer;

describe('shop identity gating (duplicate em/ph audit 2026-12-22)', () => {
  it('shop phone/email are never customer match keys', () => {
    expect(isShopPhone('01775242690')).toBe(true);
    expect(isShopPhone('+8801318736644')).toBe(true);
    expect(isShopPhone('01712345678')).toBe(false);
    expect(isShopEmail('hello@immbd.com')).toBe(true);
    expect(isShopEmail('anything@immbd.com')).toBe(true);
    expect(customerEmail('hello@immbd.com')).toBeUndefined();
    expect(customerEmail('not-an-email')).toBeUndefined();
    expect(customerEmail(' Rahim@Example.com ')).toBe('rahim@example.com');
  });

  it('buildUserData drops shop em/ph, keeps real customer', () => {
    expect(buildUserData({ name: 'Test Order', phone: '01318736644', email: 'owner@example.com' })).toBeUndefined();
    const real = buildUserData({ name: 'Rahim Uddin', phone: '01712345678', email: 'rahim@example.com' });
    expect(real?.email).toBe('rahim@example.com');
    expect(real?.phone_number).toBe('+8801712345678');
  });
});

describe('dataLayer page context + user_data clearing', () => {
  beforeEach(() => { (window as unknown as { dataLayer: Entry[] }).dataLayer = []; document.title = 'Home | I Mega Mart'; });

  it('view_item carries the product title, not the previous page title', () => {
    dlViewItem({ item_id: '20', item_name: 'Moon Light Walker', price: 2550, quantity: 1 });
    const ev = dl().find((e) => e.event === 'view_item');
    expect(ev?.page_title).toBe('Moon Light Walker | I Mega Mart');
  });

  it('events without user_data clear the persisted GTM user_data', () => {
    pushDataLayerEvent('begin_checkout', { ecommerce: { value: 410 }, user_data: { email: 'a@b.com' } });
    pushDataLayerEvent('page_view', { page_title: 'Home | I Mega Mart' });
    const entries = dl();
    const clearIdx = entries.findIndex((e) => e.user_data === null);
    const pvIdx = entries.findIndex((e) => e.event === 'page_view');
    expect(clearIdx).toBeGreaterThan(-1);
    expect(clearIdx).toBeLessThan(pvIdx);
  });

  it('purchase value is the order total incl. delivery', () => {
    dlPurchase('26401', [{ item_id: '5', item_name: 'Book', price: 350, quantity: 1 }], 410, 60);
    const ev = dl().find((e) => e.event === 'purchase') as { ecommerce: { value: number; shipping: number } };
    expect(ev.ecommerce.value).toBe(410);
    expect(ev.ecommerce.shipping).toBe(60);
  });
});

describe('begin_checkout_click dedupe', () => {
  beforeEach(() => { (window as unknown as { dataLayer: Entry[] }).dataLayer = []; vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  it('fires once per checkout entry, again after the window', () => {
    trackBeginCheckoutClick('cart_page', 2550, 1);
    trackBeginCheckoutClick('cart_page', 2550, 1);
    expect(dl().filter((e) => e.event === 'begin_checkout_click')).toHaveLength(1);
    vi.setSystemTime(1_000_000 + 4000);
    trackBeginCheckoutClick('cart_page', 2550, 1);
    expect(dl().filter((e) => e.event === 'begin_checkout_click')).toHaveLength(2);
    vi.useRealTimers();
  });
});

describe('what the security rule lets through', () => {
  const rule = (name: string) => new RegExp(`^ {4}${name} ([^;]+);`, 'm').exec(readFileSync('public/.htaccess', 'utf8'))![1].split(' ');

  it('the hidden form Meta posts its long events with', () => {
    // Without it the browser dropped 16 of a visit's 19 Meta events: ViewContent, AddToCart, most PageViews.
    expect(rule('form-action')).toContain('https://www.facebook.com');
    expect(rule('frame-src')).toContain('https://www.facebook.com');
  });
});

describe('the products of a list seen earlier', () => {
  it('do not stay on a later event that has none', () => {
    (window as unknown as { dataLayer: Entry[] }).dataLayer = [];
    pushDataLayerEvent('view_item_list', { ecommerce: { items: [{ item_id: '101' }] } });
    pushDataLayerEvent('contact_whatsapp');
    expect(dl().slice(-3)).toEqual([{ ecommerce: null }, { user_data: null }, expect.objectContaining({ event: 'contact_whatsapp' })]);
  });
});
