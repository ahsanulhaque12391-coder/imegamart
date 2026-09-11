import { create } from 'zustand';

export type Lang = 'bn' | 'en';

interface I18nStore {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const translations: Record<string, Record<Lang, string>> = {
  // ── Nav ──
  'nav.home': { bn: 'হোম', en: 'Home' },
  'nav.shop': { bn: 'শপ', en: 'Shop' },
  'nav.contact': { bn: 'যোগাযোগ', en: 'Contact' },
  'nav.categories': { bn: 'ক্যাটাগরি', en: 'Categories' },
  'nav.cart': { bn: 'কার্ট', en: 'Cart' },
  'nav.menu': { bn: 'মেনু', en: 'Menu' },
  'nav.faq': { bn: 'FAQ', en: 'FAQ' },
  'search.placeholder': { bn: 'পণ্য খুঁজুন...', en: 'Search products...' },
  'search.open': { bn: 'পণ্য খুঁজুন', en: 'Search products' },
  'search.close': { bn: 'সার্চ বন্ধ করুন', en: 'Close search' },
  'menu.open': { bn: 'মেনু খুলুন', en: 'Open menu' },

  // ── Footer ──
  'footer.quickLinks': { bn: 'দ্রুত লিংক', en: 'Quick Links' },
  'footer.policies': { bn: 'পলিসি', en: 'Policies' },
  'footer.contact': { bn: 'যোগাযোগ', en: 'Contact' },
  'footer.payment': { bn: 'পেমেন্ট:', en: 'Payment:' },
  'footer.tagline': { bn: 'বাংলাদেশের বিশ্বস্ত অনলাইন শপ। সেরা দামে সেরা পণ্য, দ্রুত ডেলিভারি।', en: 'Trusted online shop in Bangladesh. Best products at best prices, fast delivery.' },
  'footer.shippingPolicy': { bn: 'শিপিং পলিসি', en: 'Shipping Policy' },
  'footer.returnPolicy': { bn: 'রিটার্ন পলিসি', en: 'Return Policy' },
  'footer.refundPolicy': { bn: 'রিফান্ড পলিসি', en: 'Refund Policy' },

  // ── Product Page ──
  'product.notFound': { bn: 'পণ্য পাওয়া যায়নি', en: 'Product not found' },
  'product.backToShop': { bn: 'শপে ফিরে যান', en: 'Back to Shop' },
  'product.reviews': { bn: 'রিভিউ', en: 'reviews' },
  'product.onlyLeft': { bn: 'মাত্র {{count}}টি বাকি!', en: 'Only {{count}} left!' },
  'product.inStock': { bn: 'স্টকে আছে', en: 'In Stock' },
  'product.inStockCount': { bn: '{{count}}টি আছে', en: '{{count}} in stock' },
  'product.outOfStock': { bn: 'স্টক শেষ', en: 'Out of Stock' },
  'product.discount': { bn: 'ছাড়', en: 'off' },
  'product.sold': { bn: 'বিক্রি', en: 'sold' },
  'product.boughtThisWeek': { bn: 'এই সপ্তাহে {{count}}+ জন কিনেছেন', en: '{{count}}+ bought this week' },
  'product.size': { bn: 'সাইজ', en: 'Size' },
  'product.color': { bn: 'রং', en: 'Color' },
  'product.quantity': { bn: 'পরিমাণ', en: 'Quantity' },
  'product.fastDelivery': { bn: 'দ্রুত ডেলিভারি', en: 'Fast Delivery' },
  'product.safePayment': { bn: 'নিরাপদ পেমেন্ট', en: 'Safe Payment' },
  'product.easyReturn': { bn: 'সহজ রিটার্ন', en: 'Easy Return' },
  'product.buyNow': { bn: 'এখনই কিনুন', en: 'Buy Now' },
  'product.addToCart': { bn: 'কার্টে যোগ করুন', en: 'Add to Cart' },
  'product.addToCartShort': { bn: 'কার্টে', en: 'Cart' },
  'product.buyNowShort': { bn: 'কিনুন', en: 'Buy' },
  'product.goBack': { bn: 'ফিরে যান', en: 'Go Back' },
  'product.dhakaDelivery': { bn: 'ঢাকায় ২-৩ দিনে ডেলিভারি', en: 'Delivery in Dhaka: 2-3 days' },
  'product.outsideDhakaDelivery': { bn: 'ঢাকার বাইরে ৩-৫ দিনে ডেলিভারি', en: 'Outside Dhaka: 3-5 days' },
  'product.description': { bn: 'বিবরণ', en: 'Description' },
  'product.specifications': { bn: 'স্পেসিফিকেশন', en: 'Specifications' },
  'product.noReviews': { bn: 'এখনো কোনো রিভিউ নেই।', en: 'No reviews yet.' },
  'product.related': { bn: 'সম্পর্কিত পণ্য', en: 'Related Products' },
  'product.share': { bn: 'শেয়ার করুন', en: 'Share' },

  // ── Cart Page ──
  'cart.title': { bn: 'কার্ট', en: 'Cart' },
  'cart.empty': { bn: 'আপনার কার্ট খালি', en: 'Your cart is empty' },
  'cart.emptyDesc': { bn: 'পণ্য যোগ করে শপিং শুরু করুন', en: 'Add products to start shopping' },
  'cart.startShopping': { bn: 'শপিং শুরু করুন', en: 'Start Shopping' },
  'cart.items': { bn: '{{count}} টি পণ্য', en: '{{count}} items' },
  'cart.size': { bn: 'সাইজ', en: 'Size' },
  'cart.continueShopping': { bn: '← আরো শপিং করুন', en: '← Continue Shopping' },
  'cart.orderSummary': { bn: 'অর্ডার সারাংশ', en: 'Order Summary' },
  'cart.couponPlaceholder': { bn: 'কুপন কোড', en: 'Coupon code' },
  'cart.applyCoupon': { bn: 'প্রয়োগ', en: 'Apply' },
  'cart.removeCoupon': { bn: 'সরান', en: 'Remove' },
  'cart.subtotal': { bn: 'সাবটোটাল', en: 'Subtotal' },
  'cart.deliveryCharge': { bn: 'ডেলিভারি চার্জ', en: 'Delivery Charge' },
  'cart.atCheckout': { bn: 'চেকআউটে', en: 'At checkout' },
  'cart.discount': { bn: 'ডিসকাউন্ট', en: 'Discount' },
  'cart.total': { bn: 'মোট', en: 'Total' },
  'cart.placeOrder': { bn: 'অর্ডার করুন', en: 'Place Order' },

  // ── Checkout ──
  'checkout.title': { bn: 'অর্ডার করুন', en: 'Place Order' },
  'checkout.buyNowTitle': { bn: '⚡ এখনই কিনুন', en: '⚡ Buy Now' },
  'checkout.name': { bn: 'আপনার নাম *', en: 'Your name *' },
  'checkout.phone': { bn: 'ফোন নম্বর * (01XXXXXXXXX)', en: 'Phone * (01XXXXXXXXX)' },
  'checkout.district': { bn: 'জেলা নির্বাচন করুন *', en: 'Select district *' },
  'checkout.address': { bn: 'সম্পূর্ণ ঠিকানা * (বাসা, রোড, এলাকা)', en: 'Full address * (house, road, area)' },
  'checkout.paymentMethod': { bn: 'পেমেন্ট পদ্ধতি', en: 'Payment Method' },
  'checkout.cod': { bn: '💵 ক্যাশ অন ডেলিভারি', en: '💵 Cash on Delivery' },
  'checkout.codDesc': { bn: 'পণ্য হাতে পেয়ে পেমেন্ট করুন', en: 'Pay when you receive the product' },
  'checkout.bkashDesc': { bn: 'bKash মোবাইল ব্যাংকিং', en: 'bKash Mobile Banking' },
  'checkout.nagadDesc': { bn: 'Nagad মোবাইল ব্যাংকিং', en: 'Nagad Mobile Banking' },
  'checkout.bkashPayment': { bn: '💳 bKash পেমেন্ট:', en: '💳 bKash Payment:' },
  'checkout.bkashPaymentDesc': { bn: 'অর্ডার কনফার্মের পর bKash পেমেন্ট নম্বর পাঠানো হবে।', en: 'bKash payment number will be sent after order confirmation.' },
  'checkout.nagadPayment': { bn: 'Nagad পেমেন্ট:', en: 'Nagad Payment:' },
  'checkout.nagadPaymentDesc': { bn: 'অর্ডার কনফার্মের পর পেমেন্ট নম্বর পাঠানো হবে।', en: 'Payment number will be sent after order confirmation.' },
  'checkout.subtotal': { bn: 'সাবটোটাল', en: 'Subtotal' },
  'checkout.delivery': { bn: 'ডেলিভারি', en: 'Delivery' },
  'checkout.discount': { bn: 'ডিসকাউন্ট', en: 'Discount' },
  'checkout.total': { bn: 'মোট', en: 'Total' },
  'checkout.selectDistrict': { bn: 'জেলা নির্বাচন করুন', en: 'Select district' },
  'checkout.free': { bn: 'ফ্রি!', en: 'Free!' },
  'checkout.confirm': { bn: '✅ অর্ডার নিশ্চিত করুন', en: '✅ Confirm Order' },
  'checkout.processing': { bn: 'অর্ডার হচ্ছে...', en: 'Processing...' },
  'checkout.bkashProcessing': { bn: '🔄 bKash এ যাচ্ছে...', en: '🔄 Redirecting to bKash...' },
  'checkout.bkashPay': { bn: '💳 bKash দিয়ে পে করুন', en: '💳 Pay with bKash' },
  'checkout.nagadPay': { bn: '➡️ Nagad পেমেন্টে যান', en: '➡️ Proceed to Nagad' },
  'checkout.blocked': { bn: '🚫 অর্ডার ব্লক করা আছে', en: '🚫 Order Blocked' },
  'checkout.disabled': { bn: 'বন্ধ', en: 'Disabled' },
  'checkout.close': { bn: 'বন্ধ করুন', en: 'Close' },
  'checkout.success': { bn: 'অর্ডার সফল হয়েছে!', en: 'Order placed successfully!' },
  'checkout.successTitle': { bn: '✅ অর্ডার সফল!', en: '✅ Order Successful!' },
  'checkout.orderId': { bn: 'অর্ডার আইডি', en: 'Order ID' },
  'checkout.successDesc': { bn: 'আমরা শীঘ্রই আপনার সাথে যোগাযোগ করবো', en: 'We will contact you shortly' },
  'checkout.continueShopping': { bn: 'শপিং চালিয়ে যান', en: 'Continue Shopping' },
  'checkout.ok': { bn: 'ঠিক আছে', en: 'OK' },
  'checkout.items': { bn: 'টি পণ্য', en: 'items' },
  'checkout.sendMoney': { bn: 'নিচের {{label}} নম্বরে Send Money করুন', en: 'Send Money to the {{label}} number below' },
  'checkout.orderAmount': { bn: 'অর্ডার মূল্য', en: 'Order Amount' },
  'checkout.charge': { bn: 'চার্জ', en: 'Charge' },
  'checkout.totalSend': { bn: 'মোট পাঠান', en: 'Total to Send' },
  'checkout.senderNumber': { bn: 'যে নম্বর থেকে পাঠিয়েছেন', en: 'Sender Number' },
  'checkout.txnId': { bn: 'ট্রানজেকশন আইডি (TxnID)', en: 'Transaction ID (TxnID)' },
  'checkout.verifying': { bn: 'যাচাই হচ্ছে...', en: 'Verifying...' },
  'checkout.submitPayment': { bn: '✅ পেমেন্ট সাবমিট করুন', en: '✅ Submit Payment' },
  'checkout.numberCopied': { bn: 'নম্বর কপি হয়েছে!', en: 'Number copied!' },

  // ── Fraud / Security ──
  'fraud.blacklisted': { bn: 'এই ফোন নম্বর ব্লকলিস্টে আছে। অর্ডার গ্রহণ করা সম্ভব নয়।', en: 'This phone number is blacklisted. Cannot accept orders.' },
  'fraud.codBlocked': { bn: 'এই নম্বরে ক্যাশ অন ডেলিভারি বন্ধ আছে। অনুগ্রহ করে bKash বা Nagad ব্যবহার করুন।', en: 'Cash on Delivery is blocked for this number. Please use bKash or Nagad.' },
  'fraud.codBlockedShort': { bn: 'ক্যাশ অন ডেলিভারি বন্ধ। bKash/Nagad ব্যবহার করুন।', en: 'COD blocked. Use bKash/Nagad.' },
  'fraud.historyIssue': { bn: 'এই নম্বরের পূর্ববর্তী অর্ডার ইতিহাসে কিছু সমস্যা পাওয়া গেছে।', en: 'Some issues found in previous order history for this number.' },

  // ── Shop Page ──
  'shop.allProducts': { bn: 'সব পণ্য', en: 'All Products' },
  'shop.all': { bn: 'সব', en: 'All' },
  'shop.products': { bn: 'টি পণ্য', en: 'products' },
  'shop.noProducts': { bn: 'কোনো পণ্য পাওয়া যায়নি', en: 'No products found' },
  'shop.noProductsDesc': { bn: 'ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন', en: 'Try changing filters' },
  'shop.clearFilters': { bn: 'সব ফিল্টার মুছুন', en: 'Clear all filters' },
  'shop.sort': { bn: 'সর্ট করুন', en: 'Sort by' },
  'shop.filter': { bn: 'ফিল্টার', en: 'Filter' },
  'shop.sortDefault': { bn: 'ডিফল্ট', en: 'Default' },
  'shop.sortPriceAsc': { bn: 'দাম: কম → বেশি', en: 'Price: Low to High' },
  'shop.sortPriceDesc': { bn: 'দাম: বেশি → কম', en: 'Price: High to Low' },
  'shop.sortNewest': { bn: 'নতুন আগে', en: 'Newest First' },
  'shop.sortPopular': { bn: 'জনপ্রিয়', en: 'Popular' },
  'shop.stock': { bn: 'স্টক', en: 'Stock' },
  'shop.inStockOnly': { bn: 'শুধু স্টকে আছে এমন পণ্য', en: 'In stock only' },
  'shop.priceRange': { bn: 'মূল্য সীমা', en: 'Price Range' },
  'shop.min': { bn: 'সর্বনিম্ন', en: 'Min' },
  'shop.max': { bn: 'সর্বোচ্চ', en: 'Max' },
  'shop.reset': { bn: 'রিসেট', en: 'Reset' },
  'shop.showProducts': { bn: '{{count}} টি পণ্য দেখুন', en: 'Show {{count}} products' },
  'shop.viewAll': { bn: 'সব দেখুন', en: 'View All' },

  // ── Home Page sections ──
  'home.categories': { bn: 'ক্যাটাগরি', en: 'Categories' },
  'home.products': { bn: 'পণ্য', en: 'Products' },
  'home.featured': { bn: '⭐ ফিচার্ড পণ্য', en: '⭐ Featured Products' },
  'home.trending': { bn: '🔥 ট্রেন্ডিং', en: '🔥 Trending' },
  'home.bestSellers': { bn: '🏆 বেস্ট সেলার', en: '🏆 Best Sellers' },
  'home.newArrivals': { bn: '🆕 নতুন এসেছে', en: '🆕 New Arrivals' },

  // ── Product Card ──
  'card.cart': { bn: 'কার্ট', en: 'Cart' },
  'card.buy': { bn: 'কিনুন', en: 'Buy' },
  'card.outOfStock': { bn: 'স্টক শেষ', en: 'Out of Stock' },

  // ── Validation errors ──
  'error.nameRequired': { bn: 'নাম দিন', en: 'Name is required' },
  'error.phoneInvalid': { bn: 'সঠিক ফোন নম্বর দিন (01XXXXXXXXX)', en: 'Enter valid phone (01XXXXXXXXX)' },
  'error.districtRequired': { bn: 'জেলা নির্বাচন করুন', en: 'Select a district' },
  'error.addressRequired': { bn: 'ঠিকানা লিখুন', en: 'Address is required' },
  'error.orderFailed': { bn: 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', en: 'Failed to place order. Please try again.' },
  'error.correctNumber': { bn: 'সঠিক নম্বর দিন', en: 'Enter correct number' },
  'error.txnRequired': { bn: 'ট্রানজেকশন আইডি দিন', en: 'Transaction ID is required' },

  // ── Order Tracking ──
  'track.title': { bn: 'অর্ডার ট্র্যাক করুন', en: 'Track Your Order' },
  'track.metaTitle': { bn: 'অর্ডার ট্র্যাক করুন | I Mega Mart', en: 'Track Your Order | I Mega Mart' },
  'track.metaDesc': { bn: 'আপনার অর্ডারের স্ট্যাটাস ট্র্যাক করুন। অর্ডার আইডি ও ফোন নম্বর দিয়ে খুঁজুন।', en: 'Track your order status. Search by Order ID and phone number.' },
  'track.subtitle': { bn: 'শুধু ফোন নম্বর দিয়েই আপনার সব অর্ডারের অবস্থা জানুন', en: 'Check all your order statuses with just your phone number' },
  'track.phone': { bn: 'ফোন নম্বর', en: 'Phone Number' },
  'track.orderId': { bn: 'অর্ডার আইডি', en: 'Order ID' },
  'track.optional': { bn: 'ঐচ্ছিক', en: 'optional' },
  'track.phonePlaceholder': { bn: '01XXXXXXXXX', en: '01XXXXXXXXX' },
  'track.orderIdPlaceholder': { bn: 'যেমন: IM12345678', en: 'e.g. IM12345678' },
  'track.phoneRequired': { bn: 'ফোন নম্বর দিন', en: 'Please enter your phone number' },
  'track.searching': { bn: 'খোঁজা হচ্ছে...', en: 'Searching...' },
  'track.trackBtn': { bn: 'ট্র্যাক করুন', en: 'Track Order' },
  'track.notFound': { bn: 'অর্ডার খুঁজে পাওয়া যায়নি', en: 'Order not found' },
  'track.serverError': { bn: 'সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।', en: 'Server error. Please try again.' },
  'track.noOrders': { bn: 'কোনো অর্ডার পাওয়া যায়নি', en: 'No orders found' },
  'track.orderHash': { bn: 'অর্ডার #', en: 'Order #' },
  'track.status': { bn: 'স্ট্যাটাস', en: 'Status' },
  'track.deliveryProgress': { bn: 'ডেলিভারি প্রগ্রেস', en: 'Delivery Progress' },
  'track.courier': { bn: 'কুরিয়ার', en: 'Courier' },
  'track.tracking': { bn: 'ট্র্যাকিং', en: 'Tracking' },
  'track.orderedItems': { bn: 'অর্ডারকৃত পণ্য', en: 'Ordered Items' },
  'track.qty': { bn: 'পরিমাণ', en: 'Qty' },
  'track.paymentSummary': { bn: 'পেমেন্ট সারাংশ', en: 'Payment Summary' },
  'track.subtotal': { bn: 'সাবটোটাল', en: 'Subtotal' },
  'track.discount': { bn: 'ডিসকাউন্ট', en: 'Discount' },
  'track.delivery': { bn: 'ডেলিভারি', en: 'Delivery' },
  'track.free': { bn: 'ফ্রি!', en: 'Free!' },
  'track.total': { bn: 'মোট', en: 'Total' },
  'track.cod': { bn: 'ক্যাশ অন ডেলিভারি', en: 'Cash on Delivery' },
  'track.orderDate': { bn: 'অর্ডার তারিখ', en: 'Order Date' },
  'track.ordersFound': { bn: 'আপনার {{count}}টি অর্ডার পাওয়া গেছে — বিস্তারিত দেখতে ক্লিক করুন:', en: '{{count}} orders found — click to view details:' },
  'track.breadcrumb': { bn: 'অর্ডার ট্র্যাক', en: 'Track Order' },
  'track.pending': { bn: 'পেন্ডিং', en: 'Pending' },
  'track.confirmed': { bn: 'কনফার্মড', en: 'Confirmed' },
  'track.processing': { bn: 'প্রসেসিং', en: 'Processing' },
  'track.shipped': { bn: 'শিপড', en: 'Shipped' },
  'track.delivered': { bn: 'ডেলিভার্ড', en: 'Delivered' },
  'track.cancelled': { bn: 'বাতিল', en: 'Cancelled' },
  'track.returned': { bn: 'রিটার্ন', en: 'Returned' },
  'track.stepReceived': { bn: 'অর্ডার গৃহীত', en: 'Order Received' },

  // ── Misc ──
  'lang.switch': { bn: 'EN', en: 'বাং' },
  'misc.loading': { bn: 'লোড হচ্ছে...', en: 'Loading...' },
  'misc.viewCart': { bn: 'কার্ট দেখুন', en: 'View Cart' },
};

export const useI18n = create<I18nStore>((set, get) => ({
  lang: (localStorage.getItem('app_lang') as Lang) || 'bn',
  setLang: (lang: Lang) => {
    localStorage.setItem('app_lang', lang);
    set({ lang });
  },
  t: (key: string, vars?: Record<string, string | number>) => {
    const { lang } = get();
    let text = translations[key]?.[lang] || key;
    if (vars) {
      Object.entries(vars).forEach(([k, v]) => {
        text = text.replace(`{{${k}}}`, String(v));
      });
    }
    return text;
  },
}));
