import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ChevronDown } from 'lucide-react';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useDeliveryCharges, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { ALL_PAYMENT_METHODS, walletLabel } from '@/lib/paymentMethods';
import { useSiteSettings } from '@/lib/siteSettings';
import { formatPrice } from '@/lib/format';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function FAQPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const shareImage = useShareImage();
  const { data: delivery } = useDeliveryCharges();
  const { data: gateways, isSuccess } = usePaymentGateways();
  const siteSettings = useSiteSettings();

  // Answers that depend on settings are generated from the same values checkout uses.
  const methodNames = (isSuccess ? availablePaymentMethods(gateways, siteSettings.payment) : ALL_PAYMENT_METHODS)
    .map((m) => (m === 'cod' ? 'ক্যাশ অন ডেলিভারি (COD)' : walletLabel(m)));
  const deliveryAnswer = delivery
    ? `ঢাকা জেলায় ${formatPrice(delivery.insideDhaka, 'bn')} এবং ঢাকার বাইরে ${formatPrice(delivery.outsideDhaka, 'bn')}।${delivery.freeDeliveryMinAmount ? ` ${formatPrice(delivery.freeDeliveryMinAmount, 'bn')} বা বেশি অর্ডারে ডেলিভারি ফ্রি।` : ''}`
    : 'চেকআউটে জেলা নির্বাচন করলে ডেলিভারি চার্জ দেখানো হয়।';

  const faqs = [
    { q: 'কিভাবে অর্ডার করবো?', a: 'পণ্য নির্বাচন করে "এখনই কিনুন" বা "কার্টে যোগ করুন" বাটনে চাপুন। এরপর নাম, মোবাইল নম্বর, জেলা ও ঠিকানা দিয়ে অর্ডার নিশ্চিত করুন।' },
    { q: 'ডেলিভারি কত দিনে পাবো?', a: 'ঢাকার ভিতরে ২-৩ কর্মদিবস এবং ঢাকার বাইরে ৩-৫ কর্মদিবসের মধ্যে ডেলিভারি করা হয়।' },
    { q: 'পেমেন্ট কিভাবে করবো?', a: `${methodNames.join(', ')} — চেকআউটে যেগুলো দেখানো হয় সেগুলোর যেকোনোটি ব্যবহার করতে পারবেন।` },
    { q: 'রিটার্ন কি সম্ভব?', a: 'হ্যাঁ, পণ্য প্রাপ্তির ৭ দিনের মধ্যে রিটার্ন করতে পারবেন। পণ্য অবশ্যই অব্যবহৃত হতে হবে। বিস্তারিত রিটার্ন পলিসিতে দেখুন।' },
    { q: 'ডেলিভারি চার্জ কত?', a: deliveryAnswer },
    { q: 'অর্ডার ট্র্যাক করবো কিভাবে?', a: '"অর্ডার ট্র্যাক" পেজে অর্ডারের সময় দেওয়া মোবাইল নম্বর দিয়ে অবস্থা দেখতে পারবেন। শিপমেন্ট হলে ট্র্যাকিং নম্বরও সেখানে দেখা যাবে।' },
  ];

  return (
    <>
      <Helmet>
        <title>সচরাচর জিজ্ঞাসা (FAQ) | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর সচরাচর জিজ্ঞাসা। অর্ডার, ডেলিভারি, পেমেন্ট, রিটার্ন সম্পর্কে জানুন।" />
        <link rel="canonical" href={`${SITE_ORIGIN}/faq`} />
        <meta property="og:title" content="FAQ | I Mega Mart" />
        <meta property="og:description" content="সচরাচর জিজ্ঞাসা — অর্ডার, ডেলিভারি, রিটার্ন" />
        <meta property="og:url" content={`${SITE_ORIGIN}/faq`} />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org', '@type': 'FAQPage',
          mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
        })}</script>
      </Helmet>
      <PolicyLayout title="সচরাচর জিজ্ঞাসা">
        <div className="divide-y divide-border rounded-xl border border-border">
          {faqs.map((faq, i) => {
            const open = openIdx === i;
            return (
              <div key={faq.q}>
                <h2 className="!mb-0 !text-base">
                  <button
                    type="button"
                    id={`faq-q-${i}`}
                    aria-expanded={open}
                    aria-controls={`faq-a-${i}`}
                    onClick={() => setOpenIdx(open ? null : i)}
                    className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left font-semibold text-foreground hover:bg-secondary/60"
                  >
                    {faq.q}
                    <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                </h2>
                <div id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} hidden={!open} className="px-4 pb-4 text-[15px] text-foreground/85">
                  {faq.a}
                </div>
              </div>
            );
          })}
        </div>
      </PolicyLayout>
    </>
  );
}
