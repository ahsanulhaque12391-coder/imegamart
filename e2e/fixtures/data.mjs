/**
 * TEST FIXTURE DATA — staging QA only. Never deployed, never shown to customers.
 *
 * Shapes mirror the PHP API responses (public/api/*.php) so the storefront can be
 * exercised end-to-end without MySQL. Values are deliberately distinctive so tests
 * can prove which source the UI reads from:
 *   - product 101 keeps a stale admin `rating`/`review_count` (4.8 / 125) while only
 *     2 approved reviews exist → the UI must show 2, never 125.
 *   - product 108 has original_price < price → no discount may be shown.
 *   - product 109 has no photo → neutral "no image" state, never a stock photo.
 *   - "grocery" and "beauty-health" categories contain 0 products → hidden on home.
 *   - Nagad is explicitly disabled in payment settings → must not be offered.
 *   - Rocket is enabled and has a receiving number → must be offered and payable.
 * Photos in ./images were checked by eye to depict the named product
 * (source: Unsplash, test use only).
 */

const DAY = 86_400_000;
const inTwoDays = new Date(Date.now() + 2 * DAY).toISOString();

const img = (name) => `/fixture-images/${name}`;

export const categories = [
  { id: 1, name: 'ইলেকট্রনিক্স', slug: 'electronics', icon: 'Smartphone', image_url: null, is_active: 1, sort_order: 1 },
  { id: 2, name: 'ফ্যাশন', slug: 'fashion', icon: 'Shirt', image_url: null, is_active: 1, sort_order: 2 },
  { id: 3, name: 'হোম ও লাইফস্টাইল', slug: 'home-lifestyle', icon: 'Home', image_url: null, is_active: 1, sort_order: 3 },
  { id: 4, name: 'বিউটি ও হেলথ', slug: 'beauty-health', icon: 'Sparkles', image_url: null, is_active: 1, sort_order: 4 },
  { id: 5, name: 'গ্রোসারি', slug: 'grocery', icon: 'ShoppingBasket', image_url: null, is_active: 1, sort_order: 5 },
];

const base = {
  short_description: null, media: [], sku: null, weight: null, brand: null,
  is_featured: 0, is_trending: 0, is_best_seller: 0, is_new_arrival: 0, is_flash_sale: 0,
  flash_sale_end_date: null, rating: 0, review_count: 0, tags: [], variants: null,
  attributes: [], specifications: null,
  // Phase 2 columns: absent by default, so most fixtures exercise the
  // "nothing saved → render no section" path.
  faqs: [], box_contents: [], allow_preorder: 0,
};

export const products = [
  {
    ...base, id: 101, slug: 'premium-wireless-earbuds', name: 'ওয়্যারলেস ইয়ারবাডস (চার্জিং কেসসহ)',
    description: 'চার্জিং কেসসহ এক জোড়া ওয়্যারলেস ইয়ারবাডস।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 1450, original_price: 1800, images: [img('earbuds.jpg')],
    category: 'ইলেকট্রনিক্স', category_slug: 'electronics', stock: 25, sku: 'IM-EB-101',
    is_featured: 1, is_flash_sale: 1, flash_sale_end_date: inTwoDays,
    rating: 4.8, review_count: 125, tags: ['earbuds', 'bluetooth'],
    specifications: [
      { key: 'কানেক্টিভিটি', value: 'Bluetooth' },
      { key: 'চার্জিং পোর্ট', value: 'USB Type-C (কেস)' },
      { key: 'রং', value: 'কালো' },
    ],
    created_at: '2026-08-20 10:00:00',
  },
  {
    ...base, id: 102, slug: 'led-desk-lamp', name: 'মেটাল আর্ম ডেস্ক ল্যাম্প',
    description: 'অ্যাডজাস্টেবল আর্মসহ মেটাল ডেস্ক ল্যাম্প।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 1150, original_price: null, images: [img('desk-lamp.jpg')],
    category: 'হোম ও লাইফস্টাইল', category_slug: 'home-lifestyle', stock: 3, sku: 'IM-DL-102',
    is_new_arrival: 1,
    // Canonical form, exactly as products.php now stores and serves it. The ID
    // is the sample video from the YouTube IFrame API documentation.
    media: [{ type: 'youtube', videoId: 'M7lc1UVf-VE', format: 'video', url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE' }],
    attributes: [{ name: 'উপাদান', value: 'মেটাল' }, { name: 'বাল্ব সকেট', value: 'E27' }],
    // Phase 2 PDP content. Only this product has them, so the same fixtures
    // also cover the "no FAQ, no box contents → no section" case.
    box_contents: ['১ × ডেস্ক ল্যাম্প', '১ × ইউএসবি চার্জিং ক্যাবল', '১ × ইউজার ম্যানুয়াল'],
    faqs: [
      { question: 'ডেলিভারিতে কত দিন লাগে?', answer: 'ঢাকার ভিতরে ২৪–৪৮ ঘণ্টা, ঢাকার বাইরে ২–৪ দিন।' },
      { question: 'ওয়ারেন্টি আছে কি?', answer: '৭ দিনের রিপ্লেসমেন্ট ওয়ারেন্টি রয়েছে।' },
    ],
    created_at: '2026-09-01 10:00:00',
  },
  {
    ...base, id: 110, slug: 'preorder-gadget', name: 'প্রি-অর্ডার গ্যাজেট',
    description: 'স্টকে নেই — প্রি-অর্ডারের জন্য।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 990, original_price: null, images: [img('preorder.jpg')],
    category: 'ইলেকট্রনিক্স', category_slug: 'electronics', stock: 0, sku: 'IM-PO-110',
    // Out of stock AND open for pre-order: the only combination that turns the
    // CTA into "Pre-Order Now". Every other fixture has stock, so the same
    // suite also proves an ordinary product is unaffected.
    allow_preorder: 1,
    created_at: '2026-09-02 10:00:00',
  },
  {
    ...base, id: 103, slug: 'smart-watch-fitness', name: 'স্মার্ট ওয়াচ (সাদা স্ট্র্যাপ)',
    description: 'সাদা সিলিকন স্ট্র্যাপসহ স্মার্ট ওয়াচ।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 2490, original_price: 2990, images: [img('smart-watch.jpg')],
    category: 'ইলেকট্রনিক্স', category_slug: 'electronics', stock: 12,
    is_featured: 1, is_best_seller: 1, rating: 4.5, review_count: 89,
    created_at: '2026-08-10 10:00:00',
  },
  {
    ...base, id: 104, slug: 'cotton-casual-tshirt', name: 'কটন ক্রু-নেক টি-শার্ট',
    description: 'ক্রু-নেক হাফ-হাতা টি-শার্ট।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 450, original_price: 550, images: [img('tshirt.jpg')],
    category: 'ফ্যাশন', category_slug: 'fashion', stock: 16,
    is_new_arrival: 1, is_trending: 1,
    variants: [
      { id: 'v1', size: 'M', color: 'সাদা', colorHex: '#ffffff', stock: 10 },
      { id: 'v2', size: 'L', color: 'সাদা', colorHex: '#ffffff', stock: 0 },
      { id: 'v3', size: 'XL', color: 'সাদা', colorHex: '#ffffff', stock: 6 },
    ],
    created_at: '2026-09-05 10:00:00',
  },
  {
    ...base, id: 105, slug: 'portable-bluetooth-speaker', name: 'পোর্টেবল ব্লুটুথ স্পিকার',
    description: 'বহনযোগ্য ব্লুটুথ স্পিকার।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 6900, original_price: 7500, images: [img('speaker.jpg')], brand: 'JBL',
    category: 'ইলেকট্রনিক্স', category_slug: 'electronics', stock: 8,
    is_featured: 1, is_trending: 1, is_flash_sale: 1, flash_sale_end_date: inTwoDays,
    created_at: '2026-08-25 10:00:00',
  },
  {
    ...base, id: 106, slug: 'backpack-laptop-bag', name: 'ল্যাপটপ ব্যাকপ্যাক (নেভি)',
    description: 'ল্যাপটপ রাখার আলাদা পকেটসহ ব্যাকপ্যাক।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 1650, original_price: null, images: [img('backpack.jpg')],
    category: 'ফ্যাশন', category_slug: 'fashion', stock: 0, is_best_seller: 1,
    created_at: '2026-07-30 10:00:00',
  },
  {
    ...base, id: 107, slug: 'running-shoes-ultralight', name: 'রানিং শু (লাল)',
    description: 'হালকা ওজনের রানিং শু।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 5200, original_price: 5200, images: [img('running-shoes.jpg')], brand: 'Nike',
    category: 'ফ্যাশন', category_slug: 'fashion', stock: 15, is_featured: 1,
    variants: [
      { id: 's40', size: '40', stock: 4 }, { id: 's41', size: '41', stock: 5 },
      { id: 's42', size: '42', stock: 6 }, { id: 's43', size: '43', stock: 0 },
    ],
    created_at: '2026-08-15 10:00:00',
  },
  {
    ...base, id: 108, slug: 'stainless-steel-water-bottle', name: 'স্টেইনলেস স্টিল পানির বোতল ৫০০ মি.লি.',
    description: 'স্টেইনলেস স্টিলের পানির বোতল।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 399, original_price: 350, images: [img('steel-bottle.jpg')],
    category: 'হোম ও লাইফস্টাইল', category_slug: 'home-lifestyle', stock: 60,
    is_trending: 1, is_new_arrival: 1,
    created_at: '2026-09-08 10:00:00',
  },
  {
    ...base, id: 109, slug: 'fabric-storage-box-set', name: 'ফ্যাব্রিক স্টোরেজ বক্স (৩ পিস)',
    description: 'ভাঁজ করা যায় এমন তিনটি স্টোরেজ বক্স। ছবি এখনো যোগ করা হয়নি।\n(টেস্ট ফিক্সচার — প্রকৃত পণ্যের তথ্য নয়)',
    price: 890, original_price: null, images: [],
    category: 'হোম ও লাইফস্টাইল', category_slug: 'home-lifestyle', stock: 20, is_new_arrival: 1,
    created_at: '2026-09-09 10:00:00',
  },
];

export const reviews = [
  { id: 1, product_id: '101', customer_name: 'তানভীর', rating: 5, comment: 'সাউন্ড পরিষ্কার, কেস ছোট ও হালকা। (টেস্ট রিভিউ)', is_verified: 1, created_at: '2026-09-02 12:00:00' },
  { id: 2, product_id: '101', customer_name: 'নুসরাত', rating: 4, comment: 'ব্যাটারি ভালো, তবে কানে একটু বড় লাগে। (টেস্ট রিভিউ)', is_verified: 0, created_at: '2026-09-04 12:00:00' },
  { id: 3, product_id: '103', customer_name: 'রাশেদ', rating: 4, comment: 'স্ট্র্যাপ আরামদায়ক। (টেস্ট রিভিউ)', is_verified: 1, created_at: '2026-09-06 12:00:00' },
];

const homeSections = [
  { id: 'featured', title: '⭐ ফিচার্ড প্রোডাক্ট', icon: 'Star', filter: 'featured', visible: true, scrollable: true, sortOrder: 1 },
  { id: 'trending', title: '🔥 ট্রেন্ডিং', icon: 'TrendingUp', filter: 'trending', visible: true, scrollable: true, sortOrder: 2 },
  { id: 'bestSeller', title: '🏆 বেস্ট সেলার', icon: 'Award', filter: 'bestSeller', visible: true, scrollable: true, sortOrder: 3 },
  { id: 'newArrival', title: '🆕 নতুন পণ্য', icon: 'Sparkles', filter: 'newArrival', visible: true, scrollable: true, sortOrder: 4 },
];

export const settings = {
  site_branding: {
    siteName: 'I Mega Mart',
    siteTagline: 'I Mega Mart Administration',
    logoUrl: '/logo.png',
    faviconUrl: '/favicon.png',
    categoryImages: {},
    payment: {
      paymentNumber: '', bkashNumber: '01000000000', nagadNumber: '', rocketNumber: '01900000000', upayNumber: '01800000000',
      bkashChargePercent: 1.49, nagadChargeFlat: 11.49, rocketChargePercent: 1.8, upayChargePercent: 0,
    },
    // The placeholder number that shipped as the code default — the storefront must not use it.
    whatsappUrl: 'https://wa.me/8801700000000',
    whatsappEnabled: true,
    heroOverlay: { enabled: true, blurLevel: 'sm', bgOpacity: 20 },
    homeSections,
    livePurchaseNotification: true,
    paginationStyle: 'numbered',
    headerLogo: { heightMobile: 44, heightDesktop: 48, paddingY: 0, maxWidthMobile: 180, maxWidthDesktop: 220 },
    socialLinks: [{ platform: 'facebook', url: '', enabled: false }],
  },
  hero_slides: [
    {
      id: 'h1', image: img('hero-speaker.jpg'), isActive: true,
      title: 'পোর্টেবল স্পিকার ও অডিও', subtitle: 'ইয়ারবাডস, স্পিকার ও স্মার্ট ওয়াচ এক জায়গায়।',
      ctaText: 'ইলেকট্রনিক্স দেখুন', ctaLink: '/shop?cat=electronics',
    },
    {
      id: 'h2', image: img('hero-shoes.jpg'), isActive: true,
      title: 'রানিং শু ও ব্যাকপ্যাক', subtitle: 'প্রতিদিনের ব্যবহারের ফ্যাশন পণ্য।',
      ctaText: 'ফ্যাশন দেখুন', ctaLink: '/shop?cat=fashion',
    },
  ],
  delivery_charges: { insideDhaka: 70, suburbDhaka: 100, outsideDhaka: 130, freeDeliveryMinAmount: 3000 },
  // Test-only contact details (valid Bangladesh mobile format so the WhatsApp resolver accepts them).
  contact_info: { phone: '+880 1555-000000', email: 'support@example.com', address: 'ঢাকা, বাংলাদেশ', whatsapp: '8801555000000' },
  flash_sale: { title: '⚡ সাপ্তাহিক অফার', endDate: inTwoDays, isActive: true },
};

export const paymentGateways = {
  cod: { enabled: true, payment_type: 'number' },
  bkash: { enabled: true, payment_type: 'number' },
  nagad: { enabled: false, payment_type: 'number' },
  rocket: { enabled: true, payment_type: 'number' },
  upay: { enabled: true, payment_type: 'number' },
};

export const coupons = {
  SAVE10: { code: 'SAVE10', type: 'percentage', value: 10, minOrderAmount: 1000, maxDiscount: 200 },
  FLAT100: { code: 'FLAT100', type: 'fixed', value: 100, minOrderAmount: 0, maxDiscount: null },
};
