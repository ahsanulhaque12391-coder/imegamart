import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ChevronRight, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useShareImage } from '@/lib/shareImage';

const faqs = [
  { q: 'কিভাবে অর্ডার করবো?', a: 'পণ্য নির্বাচন করে "কার্টে যোগ করুন" বা "এখনই কিনুন" বাটনে ক্লিক করুন। এরপর আপনার তথ্য দিয়ে অর্ডার কনফার্ম করুন।' },
  { q: 'ডেলিভারি কত দিনে পাবো?', a: 'ঢাকার ভিতরে ২-৩ কর্মদিবস এবং ঢাকার বাইরে ৩-৫ কর্মদিবসের মধ্যে ডেলিভারি করা হয়।' },
  { q: 'পেমেন্ট কিভাবে করবো?', a: 'ক্যাশ অন ডেলিভারি (COD), bKash, এবং Nagad এ পেমেন্ট করতে পারবেন।' },
  { q: 'রিটার্ন কি সম্ভব?', a: 'হ্যাঁ, পণ্য প্রাপ্তির ৭ দিনের মধ্যে রিটার্ন করতে পারবেন। পণ্য অবশ্যই অব্যবহৃত হতে হবে।' },
  { q: 'ডেলিভারি চার্জ কত?', a: 'ঢাকায় ৳৬০ এবং ঢাকার বাইরে ৳১২০। ৳২,০০০+ অর্ডারে ফ্রি ডেলিভারি।' },
  { q: 'অর্ডার ট্র্যাক করবো কিভাবে?', a: 'অর্ডার শিপমেন্ট হলে আপনার ফোনে ট্র্যাকিং নম্বর পাঠানো হবে।' },
];

export default function FAQPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const shareImage = useShareImage();

  return (
    <>
      <Helmet>
        <title>সচরাচর জিজ্ঞাসা (FAQ) | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর সচরাচর জিজ্ঞাসা। অর্ডার, ডেলিভারি, পেমেন্ট, রিটার্ন সম্পর্কে জানুন।" />
        <link rel="canonical" href="https://imegamartbd.com/faq" />
        <meta property="og:title" content="FAQ | I Mega Mart" />
        <meta property="og:description" content="সচরাচর জিজ্ঞাসা — অর্ডার, ডেলিভারি, রিটার্ন" />
        <meta property="og:url" content="https://imegamartbd.com/faq" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
        <script type="application/ld+json">{JSON.stringify({
          "@context": "https://schema.org", "@type": "FAQPage",
          mainEntity: faqs.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } }))
        })}</script>
      </Helmet>
      <main className="container py-6 md:py-10 max-w-3xl">
        <nav className="flex items-center gap-1 text-xs text-muted-foreground mb-4">
          <Link to="/" className="hover:text-primary">হোম</Link><ChevronRight className="w-3 h-3" /><span className="text-foreground font-medium">FAQ</span>
        </nav>
        <h1 className="text-2xl font-heading font-bold mb-6">সচরাচর জিজ্ঞাসা</h1>
        <div className="space-y-2">
          {faqs.map((faq, i) => (
            <div key={i} className="border rounded-lg overflow-hidden">
              <button onClick={() => setOpenIdx(openIdx === i ? null : i)} className="w-full flex items-center justify-between p-4 text-left hover:bg-secondary/50 transition-colors">
                <span className="text-sm font-medium pr-4">{faq.q}</span>
                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${openIdx === i ? 'rotate-180' : ''}`} />
              </button>
              {openIdx === i && (
                <div className="px-4 pb-4"><p className="text-sm text-muted-foreground">{faq.a}</p></div>
              )}
            </div>
          ))}
        </div>
      </main>
    </>
  );
}
