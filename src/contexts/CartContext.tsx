import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { CartItem, Product, Coupon, DeliveryCharges } from '@/types';
import { getDeliveryCharges } from '@/services/api';
import { isDhakaDistrict } from '@/lib/districts';
import { trackRemoveFromCart } from '@/lib/pixelEvents';

interface CartContextType {
  items: CartItem[];
  addToCart: (product: Product, quantity?: number, variant?: { size?: string; color?: string }) => void;
  removeFromCart: (productId: string, variant?: { size?: string; color?: string }) => void;
  updateQuantity: (productId: string, quantity: number, variant?: { size?: string; color?: string }) => void;
  clearCart: () => void;
  applyCoupon: (code: string) => Promise<string | null>;
  removeCoupon: () => void;
  appliedCoupon: Coupon | null;
  couponDiscount: number;
  subtotal: number;
  getDeliveryCharge: (district: string) => number;
  total: (district: string) => number;
  itemCount: number;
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
    (variant.color ? v.color === variant.color : true)
  );

  return Math.max(0, Number(matchedVariant?.stock ?? product.stock ?? 0));
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try { const saved = localStorage.getItem(CART_KEY); return saved ? JSON.parse(saved) : []; } catch { return []; }
  });
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [deliveryChargesData, setDeliveryChargesData] = useState<DeliveryCharges>({ insideDhaka: 60, outsideDhaka: 120, freeDeliveryMinAmount: 2000 });

  // Load delivery charges from API
  useEffect(() => {
    getDeliveryCharges().then(setDeliveryChargesData).catch(() => {});
  }, []);

  useEffect(() => {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch (e) { console.error('[App] Error:', e); }
  }, [items]);

  const addToCart = useCallback((product: Product, quantity = 1, variant?: { size?: string; color?: string }) => {
    setItems(prev => {
      const availableStock = getAvailableStock(product, variant);
      if (availableStock <= 0) return prev;

      const existing = prev.find(i => matchItem(i, product.id, variant));
      if (existing) {
        const newQty = existing.quantity + quantity;
        // Enforce stock limit on add
        if (newQty > availableStock) return prev;
        return prev.map(i => i === existing ? { ...i, quantity: newQty } : i);
      }
      if (quantity > availableStock) return prev;
      return [...prev, { product, quantity, selectedVariant: variant }];
    });
  }, []);

  const removeFromCart = useCallback((productId: string, variant?: { size?: string; color?: string }) => {
    setItems(prev => {
      const item = prev.find(i => matchItem(i, productId, variant));
      if (item) { trackRemoveFromCart({ id: item.product.id, name: item.product.name, price: item.product.price, category: item.product.category }, item.quantity); }
      return prev.filter(i => !matchItem(i, productId, variant));
    });
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number, variant?: { size?: string; color?: string }) => {
    if (quantity <= 0) { removeFromCart(productId, variant); return; }
    setItems(prev => prev.map(i => {
      if (!matchItem(i, productId, variant)) return i;
      // Enforce stock limit on update
      const maxStock = getAvailableStock(i.product, variant);
      return { ...i, quantity: Math.min(quantity, maxStock) };
    }));
  }, [removeFromCart]);

  const clearCart = useCallback(() => { setItems([]); setAppliedCoupon(null); }, []);

  const subtotal = items.reduce((sum, i) => sum + i.product.price * i.quantity, 0);

  const applyCoupon = useCallback(async (code: string): Promise<string | null> => {
    try {
      const res = await fetch(`/api/coupons.php?code=${encodeURIComponent(code)}`);
      const data = await res.json();
      if (!data.valid) return data.error || 'কুপন কোড সঠিক নয়';
      const coupon = data.coupon;
      if (coupon.minOrderAmount && subtotal < coupon.minOrderAmount) {
        return `সর্বনিম্ন ৳${coupon.minOrderAmount} অর্ডার করতে হবে`;
      }
      setAppliedCoupon({
        id: '', code: coupon.code, type: coupon.type, value: coupon.value,
        minOrderAmount: coupon.minOrderAmount, maxDiscount: coupon.maxDiscount,
        usageLimit: 0, usedCount: 0, validFrom: '', validTo: '', isActive: true,
      });
      return null;
    } catch {
      return 'কুপন যাচাই করতে সমস্যা হয়েছে';
    }
  }, [subtotal]);

  const removeCoupon = useCallback(() => setAppliedCoupon(null), []);

  const couponDiscount = appliedCoupon
    ? appliedCoupon.type === 'percentage'
      ? Math.min(subtotal * appliedCoupon.value / 100, appliedCoupon.maxDiscount || Infinity)
      : Math.min(appliedCoupon.value, subtotal)
    : 0;

  const getDeliveryCharge = useCallback((district: string) => {
    if (deliveryChargesData.freeDeliveryMinAmount && subtotal >= deliveryChargesData.freeDeliveryMinAmount) return 0;
    return isDhakaDistrict(district) ? deliveryChargesData.insideDhaka : deliveryChargesData.outsideDhaka;
  }, [subtotal, deliveryChargesData]);

  const total = useCallback((district: string) => Math.max(0, subtotal - couponDiscount + getDeliveryCharge(district)), [subtotal, couponDiscount, getDeliveryCharge]);

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <CartContext.Provider value={{ items, addToCart, removeFromCart, updateQuantity, clearCart, applyCoupon, removeCoupon, appliedCoupon, couponDiscount, subtotal, getDeliveryCharge, total, itemCount }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be inside CartProvider');
  return ctx;
};
