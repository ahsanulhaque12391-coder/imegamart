import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useShareImage } from '@/lib/shareImage';

export default function ReturnPolicy() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>রিটার্ন পলিসি | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর রিটার্ন পলিসি। ৭ দিনে রিটার্ন, শর্তাবলী ও প্রক্রিয়া জানুন।" />
        <link rel="canonical" href="https://imegamartbd.com/return-policy" />
        <meta property="og:title" content="রিটার্ন পলিসি | I Mega Mart" />
        <meta property="og:url" content="https://imegamartbd.com/return-policy" />
        <meta property="og:description" content="I Mega Mart এর রিটার্ন পলিসি। ৭ দিনে রিটার্ন, শর্তাবলী ও প্রক্রিয়া জানুন।" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <main className="container py-6 md:py-10 max-w-3xl">
        <nav className="flex items-center gap-1 text-xs text-muted-foreground mb-4">
          <Link to="/" className="hover:text-primary">হোম</Link><ChevronRight className="w-3 h-3" /><span className="text-foreground font-medium">রিটার্ন পলিসি</span>
        </nav>
        <h1 className="text-2xl font-heading font-bold mb-6">রিটার্ন পলিসি</h1>
        <div className="space-y-4 text-sm text-foreground/80">
          <p>আমরা ৭ দিনের রিটার্ন পলিসি অফার করি। পণ্য গ্রহণের ৭ দিনের মধ্যে রিটার্ন করতে পারবেন।</p>
          <h2 className="text-lg font-heading font-bold text-foreground">রিটার্ন শর্তাবলী</h2>
          <ul className="list-disc pl-5 space-y-1"><li>পণ্য অবশ্যই অব্যবহৃত ও মূল প্যাকেজিংসহ হতে হবে</li><li>ভুল বা ক্ষতিগ্রস্ত পণ্যে সম্পূর্ণ রিফান্ড</li><li>মন পরিবর্তনে রিটার্ন শিপিং চার্জ গ্রাহক বহন করবেন</li></ul>
          <h2 className="text-lg font-heading font-bold text-foreground">রিটার্ন প্রক্রিয়া</h2>
          <ol className="list-decimal pl-5 space-y-1"><li>আমাদের সাথে যোগাযোগ করুন</li><li>রিটার্ন অনুমোদন পান</li><li>পণ্য পাঠান</li><li>পণ্য গ্রহণের ৩-৫ দিনের মধ্যে রিফান্ড</li></ol>
        </div>
      </main>
    </>
  );
}
