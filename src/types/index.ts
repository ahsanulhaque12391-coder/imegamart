export interface ProductMedia {
  type: 'image' | 'youtube' | 'vimeo' | 'mp4';
  url: string;
  /** YouTube only: the validated 11-character ID the server stored. Embeds are built from this. */
  videoId?: string;
  /** YouTube only: Shorts are portrait. */
  format?: 'video' | 'short';
  thumbnail?: string;
  alt?: string;
}

export interface ProductAttribute {
  name: string;    // e.g. "Brand", "Material", "Weight"
  value: string;   // e.g. "Samsung", "Cotton", "250g"
}

export interface ProductVariant {
  id: string;
  size?: string;
  color?: string;
  colorHex?: string;
  stock: number;
  price?: number;
  sku?: string;
  image?: string;
  images?: string[];
}

export interface ProductFaq {
  question: string;
  answer: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  shortDescription?: string;
  /** Search-result title and snippet; empty falls back to the name and short description. */
  seoTitle?: string;
  seoDescription?: string;
  price: number;
  /** What the shop pays for it. undefined = never recorded, which is not zero. */
  costPrice?: number;
  originalPrice?: number;
  images: string[];
  media?: ProductMedia[];
  category: string;
  categorySlug: string;
  variants?: ProductVariant[];
  attributes?: ProductAttribute[];
  stock: number;
  sku?: string;
  weight?: string;
  brand?: string;
  isFeatured: boolean;
  isTrending: boolean;
  isBestSeller: boolean;
  isNewArrival: boolean;
  isFlashSale: boolean;
  flashSaleEndDate?: string;
  rating: number;
  reviewCount: number;
  tags: string[];
  specifications?: { key: string; value: string }[];
  /** Per-product Q&A. Absent or empty means the PDP renders no FAQ section. */
  faqs?: ProductFaq[];
  /** "What's in the box" lines, shown above the specification table. */
  boxContents?: string[];
  /** Offer pre-order instead of hiding the CTA when stock runs out. */
  allowPreorder?: boolean;
  /** Units sold: real confirmed orders + the admin's 'sold before this shop' base. */
  soldCount?: number;
  /** Admin-entered sales made outside this shop, added to the real count. */
  soldBase?: number;
  /** Show 'In stock: N pcs' on cards. */
  showStockBadge?: boolean;
  /** Embed the checkout form at the bottom of the product page. */
  inlineCheckout?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedVariant?: {
    size?: string;
    color?: string;
  };
}

export interface Order {
  id: string;
  orderNumber: string;
  items: CartItem[];
  customer: CustomerInfo;
  paymentMethod: 'cod' | 'bkash' | 'nagad';
  paymentStatus: 'pending' | 'paid' | 'failed';
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  couponCode?: string;
  total: number;
  status: 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned';
  trackingNumber?: string;
  courierName?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerInfo {
  name: string;
  phone: string;
  email?: string;
  district: string;
  area: string;
  address: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon: string;
  image?: string;
  description?: string;
  productCount: number;
  isActive: boolean;
  sortOrder: number;
  /** Set on a subcategory: the id of its top-level parent (one level deep). */
  parentId?: string;
  /** Google Merchant taxonomy. */
  googleCategory?: string;
  google_category?: string;
}

export interface Coupon {
  id: string;
  code: string;
  type: 'percentage' | 'fixed';
  value: number;
  minOrderAmount?: number;
  maxDiscount?: number;
  usageLimit?: number;
  usedCount: number;
  validFrom: string;
  validTo: string;
  isActive: boolean;
  /** Restrict to these product ids; empty/absent = every product. */
  productIds?: string[];
}

export interface Review {
  id: string;
  productId: string;
  customerName: string;
  rating: number;
  comment: string;
  isVerified: boolean;
  createdAt: string;
}

export interface SiteContent {
  heroSlides: HeroSlide[];
  trustBarItems: { icon: string; text: string }[];
  promoBanner?: { image: string; link?: string; isActive: boolean };
  promoBanners?: PromoBanner[];
  contactInfo: ContactInfo;
  deliveryCharges: DeliveryCharges;
  flashSale?: { title: string; endDate: string; isActive: boolean };
}

export interface HeroSlide {
  id: string;
  image: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
  ctaLink?: string;
  isActive: boolean;
}

/** The square promo box beside the hero slider (admin: Content -> Hero). */
export interface HeroSideBanner {
  image: string;
  link?: string;
  alt?: string;
  isActive: boolean;
}

export interface PromoBanner {
  id: string;
  image: string;
  alt: string;
  eyebrow?: string;
  title: string;
  subtitle: string;
  ctaText: string;
  ctaLink: string;
  isActive: boolean;
}

export interface ContactInfo {
  phone: string;
  email: string;
  address: string;
  whatsapp: string;
  facebook?: string;
  instagram?: string;
  youtube?: string;
  /** Business identity shown on the About page; each one only when filled in. */
  tradeLicense?: string;
  dbid?: string;
  bin?: string;
  complaintContact?: string;
}

export interface DeliveryCharges {
  insideDhaka: number;
  /** Savar, Ashulia, Keraniganj, Dhamrai, Dohar and Nawabganj. */
  suburbDhaka: number;
  outsideDhaka: number;
  freeDeliveryMinAmount?: number;
}
