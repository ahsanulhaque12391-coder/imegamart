import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useShareImage } from '@/lib/shareImage';

export default function ShippingPolicy() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>শিপিং পলিসি | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর শিপিং পলিসি। ডেলিভারি সময়, চার্জ ও প্রক্রিয়া জানুন।" />
        <link rel="canonical" href="https://imegamartbd.com/shipping-policy" />
        <meta property="og:title" content="শিপিং পলিসি | I Mega Mart" />
        <meta property="og:url" content="https://imegamartbd.com/shipping-policy" />
        <meta property="og:description" content="I Mega Mart এর শিপিং পলিসি। ডেলিভারি সময়, চার্জ ও প্রক্রিয়া জানুন।" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <main className="container py-6 md:py-10 max-w-3xl">
        <nav className="flex items-center gap-1 text-xs text-muted-foreground mb-4">
          <Link to="/" className="hover:text-primary">হোম</Link><ChevronRight className="w-3 h-3" /><span className="text-foreground font-medium">শিপিং পলিসি</span>
        </nav>
        <h1 className="text-2xl font-heading font-bold mb-6">শিপিং পলিসি</h1>
        <div className="prose prose-sm max-w-none space-y-4 text-foreground/80">
          <h2 className="text-lg font-heading font-bold text-foreground">ডেলিভারি সময়</h2>
          <ul className="list-disc pl-5 space-y-1"><li>ঢাকার ভিতরে: ২-৩ কর্মদিবস</li><li>ঢাকার বাইরে: ৩-৫ কর্মদিবস</li></ul>
          <h2 className="text-lg font-heading font-bold text-foreground">ডেলিভারি চার্জ</h2>
          <ul className="list-disc pl-5 space-y-1"><li>ঢাকার ভিতরে: ৳৬০</li><li>ঢাকার বাইরে: ৳১২০</li><li>৳২,০০০+ অর্ডারে ফ্রি ডেলিভারি</li></ul>
          <h2 className="text-lg font-heading font-bold text-foreground">ডেলিভারি প্রক্রিয়া</h2>
          <p>অর্ডার কনফার্ম হওয়ার পর আমরা আপনাকে ফোনে যোগাযোগ করবো। প্রোডাক্ট শিপমেন্ট হলে ট্র্যাকিং নম্বর পাঠানো হবে।</p>
        </div>
      </main>
    </>
  );
}
