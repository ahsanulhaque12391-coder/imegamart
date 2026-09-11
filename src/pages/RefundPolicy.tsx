import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useShareImage } from '@/lib/shareImage';

export default function RefundPolicy() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>রিফান্ড পলিসি | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর রিফান্ড পলিসি। রিফান্ড সময়সীমা ও পদ্ধতি জানুন।" />
        <link rel="canonical" href="https://imegamartbd.com/refund-policy" />
        <meta property="og:title" content="রিফান্ড পলিসি | I Mega Mart" />
        <meta property="og:url" content="https://imegamartbd.com/refund-policy" />
        <meta property="og:description" content="I Mega Mart এর রিফান্ড পলিসি। রিফান্ড সময়সীমা ও পদ্ধতি জানুন।" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <main className="container py-6 md:py-10 max-w-3xl">
        <nav className="flex items-center gap-1 text-xs text-muted-foreground mb-4">
          <Link to="/" className="hover:text-primary">হোম</Link><ChevronRight className="w-3 h-3" /><span className="text-foreground font-medium">রিফান্ড পলিসি</span>
        </nav>
        <h1 className="text-2xl font-heading font-bold mb-6">রিফান্ড পলিসি</h1>
        <div className="space-y-4 text-sm text-foreground/80">
          <p>রিটার্ন অনুমোদিত পণ্যের জন্য আমরা দ্রুত রিফান্ড প্রক্রিয়া করি।</p>
          <h2 className="text-lg font-heading font-bold text-foreground">রিফান্ড সময়সীমা</h2>
          <ul className="list-disc pl-5 space-y-1"><li>bKash/Nagad: ৩-৫ কর্মদিবস</li><li>ব্যাংক ট্রান্সফার: ৫-৭ কর্মদিবস</li></ul>
          <h2 className="text-lg font-heading font-bold text-foreground">রিফান্ড পদ্ধতি</h2>
          <p>যে পদ্ধতিতে পেমেন্ট করেছেন সেই পদ্ধতিতে রিফান্ড করা হবে। COD অর্ডারের ক্ষেত্রে bKash/Nagad এ রিফান্ড করা হবে।</p>
        </div>
      </main>
    </>
  );
}
