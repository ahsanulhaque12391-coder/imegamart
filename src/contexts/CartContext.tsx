import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { CartItem, Product, Coupon } from '@/types';
import { useDeliveryCharges } from '@/hooks/useSettings';
import { isDhakaDistrict } from '@/lib/districts';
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
  getDeliveryCharge: (district: string) => number | null;
  /** subtotal − discount + known delivery. Display only; orders.php is the authority. */
  total: (district: string) => number;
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

function getAvailableStock(product: Product, variant?: { size?: string; color?: string }): number {
  if (!variant || !product.variants?.length) return Math.max(0, Number(product.stock || 0));
  const matchedVariant = product.variants.find(v =>
    (variant.size ? v.size === variant.size : true) &&
    (variant.color ? v.color === variant.color : true),
  );
  return Math.max(0, Number(matchedVariant?.stock ?? product.stock ?? 0));
}

function couponMessage(error: unknown): string {
  const t = useI18n.getState().t;
  const msg = typeof error === 'string' ? error : '';
  if (/usage limit/i.test(msg)) return t('coupon.limit');
  if (/invalid|expired/i.test(msg) || !msg) return t('coupon.invalid');
  return msg;
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try { const saved = localStorage.getItem(CART_KEY); return saved ? JSON.parse(saved) : []; } catch { return []; }
  });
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
      const res = await fetch(`/api/coupons.php?code=${encodeURIComponent(code.trim())}`);
      const data = await res.json();
      if (!data.valid) return couponMessage(data.error);
      const coupon = data.coupon;
      if (coupon.minOrderAmount && subtotal < coupon.minOrderAmount) {
        return t('coupon.minOrder', { amount: formatPrice(coupon.minOrderAmount) });
      }
      setAppliedCoupon({
        id: '', code: coupon.code, type: coupon.type, value: coupon.value,
        minOrderAmount: coupon.minOrderAmount, maxDiscount: coupon.maxDiscount,
        usageLimit: 0, usedCount: 0, validFrom: '', validTo: '', isActive: true,
      });
      return null;
    } catch {
      return t('coupon.error');
    }
  }, [subtotal]);

  const removeCoupon = useCallback(() => setAppliedCoupon(null), []);

  // Mirrors validateCouponServer() in orders.php (which remains the authority).
  const couponDiscount = !appliedCoupon || (appliedCoupon.minOrderAmount && subtotal < appliedCoupon.minOrderAmount)
    ? 0
    : appliedCoupon.type === 'percentage'
      ? Math.round(Math.min(subtotal * appliedCoupon.value / 100, appliedCoupon.maxDiscount || Infinity) * 100) / 100
      : Math.min(appliedCoupon.value, subtotal);

  const getDeliveryCharge = useCallback((district: string): number | null => {
    if (!deliveryCharges) return null;
    if (deliveryCharges.freeDeliveryMinAmount && subtotal >= deliveryCharges.freeDeliveryMinAmount) return 0;
    return isDhakaDistrict(district) ? deliveryCharges.insideDhaka : deliveryCharges.outsideDhaka;
  }, [subtotal, deliveryCharges]);

  const total = useCallback(
    (district: string) => Math.max(0, subtotal - couponDiscount + (district ? getDeliveryCharge(district) ?? 0 : 0)),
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
