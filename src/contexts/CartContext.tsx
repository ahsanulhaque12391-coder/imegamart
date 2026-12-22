import { fetchWithTimeout } from '@/lib/apiFetch';
import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { CartItem, Product, Coupon } from '@/types';
import { useDeliveryCharges } from '@/hooks/useSettings';
import type { DeliveryZone } from '@/lib/districts';
import { zoneRate } from '@/lib/deliveryCharge';
import { trackRemoveFromCart } from '@/lib/pixelEvents';
import { useI18n } from '@/lib/i18n';
import { formatPrice } from '@/lib/format';

interface CartContextType {
  items: CartItem[];
  /** Returns false when nothing was added (out of stock or stock limit reached). */
  addToCart: (product: Product, quantity?: number, variant?: { size?: string; color?: string }) => boolean;
  removeFromCart: (productId: string, variant?: { size?: string; color?: string }) => void;
  updateQuantity: (productId: string, quantity: number, variant?: { size?: string; color?: string }) => void;
  clearCart: () => void;
  applyCoupon: (code: string) => Promise<string | null>;
  removeCoupon: () => void;
  appliedCoupon: Coupon | null;
  couponDiscount: number;
  subtotal: number;
  /** True once delivery charges are known from settings (same values orders.php applies). */
  deliveryKnown: boolean;
  /** Delivery for a district, or null while charges are unknown. The server recalculates on order. */
  getDeliveryCharge: (zone: DeliveryZone | '') => number | null;
  /** subtotal − discount + known delivery. Display only; orders.php is the authority. */
  total: (zone: DeliveryZone | '') => number;
  itemCount: number;
  maxQuantity: (item: CartItem) => number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);
const CART_KEY = 'imegamart_cart';

function matchItem(item: CartItem, productId: string, variant?: { size?: string; color?: string }): boolean {
  if (item.product.id !== productId) return false;
  if (!variant) return true;
  return item.selectedVariant?.size === variant.size && item.selectedVariant?.color === variant.color;
}

/** How many of this option combination the catalogue says exist right now. */
function stockOnHand(product: Product, variant?: { size?: string; color?: string }): number {
  if (!variant || !product.variants?.length) return Math.max(0, Number(product.stock || 0));
  const matchedVariant = product.variants.find(v =>
    (variant.size ? v.size === variant.size : true) &&
    (variant.color ? v.color === variant.color : true),
  );
  return Math.max(0, Number(matchedVariant?.stock ?? product.stock ?? 0));
}

/** A pre-order is capped so one order cannot commit the shop to an unbounded backlog. */
const PREORDER_MAX_QTY = 10;

/**
 * How many can be put in the cart — also used by the Buy Now checkout.
 *
 * For a product the shop has opened for pre-order, "out of stock" is not a
 * blocker: that is the entire feature. order_lines.php applies the same
 * exemption, so the browser and the server agree on what is orderable.
 */
export function getAvailableStock(product: Product, variant?: { size?: string; color?: string }): number {
  const onHand = stockOnHand(product, variant);
  if (onHand <= 0 && product.allowPreorder) return PREORDER_MAX_QTY;
  return onHand;
}

/**
 * Mirrors validateCouponServer() in orders.php (which remains the authority).
 * Exported because Buy Now prices one line rather than the cart, so it has to
 * discount its own subtotal with exactly these rules.
 */
/** The part of an order a coupon may discount: everything, or only its listed products. */
export function couponEligibleSubtotal(coupon: Coupon | null, items: CartItem[]): number {
  if (!coupon) return 0;
  const ids = coupon.productIds ?? [];
  return items.reduce((sum, i) => (ids.length === 0 || ids.includes(String(i.product.id)) ? sum + i.product.price * i.quantity : sum), 0);
}

export function computeCouponDiscount(coupon: Coupon | null, subtotal: number): number {
  if (!coupon || (coupon.minOrderAmount && subtotal < coupon.minOrderAmount)) return 0;
  return coupon.type === 'percentage'
    ? Math.round(Math.min(subtotal * coupon.value / 100, coupon.maxDiscount || Infinity) * 100) / 100
    : Math.min(coupon.value, subtotal);
}

/**
 * The saved cart, dropping anything that is not a usable line. A malformed
 * entry (an old shape, a manual edit) used to crash every page at the root.
 */
function readStoredCart(): CartItem[] {
  try {
    const saved = localStorage.getItem(CART_KEY);
    const parsed: unknown = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((i): i is CartItem => {
      const line = i as Partial<CartItem> | null;
      const p = line?.product as Partial<Product> | undefined;
      return Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.price === 'number'
        && Array.isArray(p.images) && Number.isFinite(line?.quantity) && (line?.quantity ?? 0) > 0);
    });
  } catch {
    return [];
  }
}

function couponMessage(error: unknown): string {
  const t = useI18n.getState().t;
  const msg = typeof error === 'string' ? error : '';
  if (/usage limit/i.test(msg)) return t('coupon.limit');
  if (/invalid|expired/i.test(msg) || !msg) return t('coupon.invalid');
  return msg;
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(readStoredCart);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const { data: deliveryCharges } = useDeliveryCharges();

  useEffect(() => {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch (e) { console.error('[App] Error:', e); }
  }, [items]);

  const addToCart = useCallback((product: Product, quantity = 1, variant?: { size?: string; color?: string }) => {
    const availableStock = getAvailableStock(product, variant);
    const existing = itemsRef.current.find(i => matchItem(i, product.id, variant));
    const nextQty = (existing?.quantity ?? 0) + quantity;
    if (availableStock <= 0 || nextQty > availableStock) return false;

    setItems(prev => {
      const current = prev.find(i => matchItem(i, product.id, variant));
      const next = prev.map(i => (i === current ? { ...i, product, quantity: i.quantity + quantity } : i));
      return current ? next : [...prev, { product, quantity, selectedVariant: variant }];
    });
    return true;
  }, []);

  const removeFromCart = useCallback((productId: string, variant?: { size?: string; color?: string }) => {
    setItems(prev => {
      const item = prev.find(i => matchItem(i, productId, variant));
      // Single place that reports remove_from_cart (pages must not track it again).
      if (item) trackRemoveFromCart({ id: item.product.id, name: item.product.name, price: item.product.price, category: item.product.category }, item.quantity);
      return prev.filter(i => !matchItem(i, productId, variant));
    });
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number, variant?: { size?: string; color?: string }) => {
    if (quantity <= 0) { removeFromCart(productId, variant); return; }
    setItems(prev => prev.map(i => {
      if (!matchItem(i, productId, variant)) return i;
      return { ...i, quantity: Math.min(quantity, getAvailableStock(i.product, variant)) };
    }));
  }, [removeFromCart]);

  const clearCart = useCallback(() => { setItems([]); setAppliedCoupon(null); }, []);

  const subtotal = items.reduce((sum, i) => sum + i.product.price * i.quantity, 0);

  const applyCoupon = useCallback(async (code: string): Promise<string | null> => {
    const t = useI18n.getState().t;
    try {
      const res = await fetchWithTimeout(`/api/coupons.php?code=${encodeURIComponent(code.trim())}`);
      const data = await res.json();
      if (!data.valid) return couponMessage(data.error);
      const coupon = data.coupon;
      const productIds: string[] = Array.isArray(coupon.productIds) ? coupon.productIds.map(String) : [];
      // Buy Now has no cart lines here; its page checks eligibility against its own line.
      const lines = itemsRef.current;
      const eligible = lines.length ? couponEligibleSubtotal({ ...coupon, productIds } as Coupon, lines) : subtotal;
      if (productIds.length && lines.length && eligible <= 0) {
        return t('coupon.notForItems');
      }
      if (coupon.minOrderAmount && eligible < coupon.minOrderAmount) {
        return t('coupon.minOrder', { amount: formatPrice(coupon.minOrderAmount) });
      }
      setAppliedCoupon({
        id: '', code: coupon.code, type: coupon.type, value: coupon.value,
        minOrderAmount: coupon.minOrderAmount, maxDiscount: coupon.maxDiscount,
        usageLimit: 0, usedCount: 0, validFrom: '', validTo: '', isActive: true, productIds,
      });
      return null;
    } catch {
      return t('coupon.error');
    }
  }, [subtotal]);

  const removeCoupon = useCallback(() => setAppliedCoupon(null), []);

  const couponDiscount = computeCouponDiscount(appliedCoupon, couponEligibleSubtotal(appliedCoupon, items));

  /**
   * Priced by delivery zone, which the thana decides (src/lib/areas.ts).
   * order_pricing.php resolves the same zone from the same generated table, so
   * this preview and the charged amount never disagree.
   */
  const getDeliveryCharge = useCallback((zone: DeliveryZone | ''): number | null => {
    if (!deliveryCharges || !zone) return null;
    if (deliveryCharges.freeDeliveryMinAmount && subtotal >= deliveryCharges.freeDeliveryMinAmount) return 0;
    return zoneRate(deliveryCharges, zone);
  }, [subtotal, deliveryCharges]);

  const total = useCallback(
    (zone: DeliveryZone | '') => Math.max(0, subtotal - couponDiscount + (getDeliveryCharge(zone) ?? 0)),
    [subtotal, couponDiscount, getDeliveryCharge],
  );

  const maxQuantity = useCallback((item: CartItem) => getAvailableStock(item.product, item.selectedVariant), []);

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <CartContext.Provider value={{
      items, addToCart, removeFromCart, updateQuantity, clearCart, applyCoupon, removeCoupon, appliedCoupon,
      couponDiscount, subtotal, deliveryKnown: Boolean(deliveryCharges), getDeliveryCharge, total, itemCount, maxQuantity,
    }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be inside CartProvider');
  return ctx;
};
