import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ChevronDown } from 'lucide-react';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useDeliveryCharges, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { ALL_PAYMENT_METHODS, walletLabel } from '@/lib/paymentMethods';
import { useSiteSettings } from '@/lib/siteSettings';
import { formatPrice } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function FAQPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const shareImage = useShareImage();
  const { data: delivery } = useDeliveryCharges();
  const { t } = useI18n();
  const { data: gateways, isSuccess } = usePaymentGateways();
  const siteSettings = useSiteSettings();

  // Answers that depend on settings are generated from the same values checkout uses.
  const methodNames = (isSuccess ? availablePaymentMethods(gateways, siteSettings.payment) : ALL_PAYMENT_METHODS)
    .map((m) => (m === 'cod' ? 'Cash on delivery (COD)' : walletLabel(m)));
  const deliveryAnswer = delivery
    ? `${formatPrice(delivery.insideDhaka, 'en')} in Dhaka city, ${formatPrice(delivery.suburbDhaka, 'en')} in the Dhaka sub-area (${t('zone.sub_dhaka.places')}) and ${formatPrice(delivery.outsideDhaka, 'en')} in all other districts.${delivery.freeDeliveryMinAmount ? ` Free delivery on orders of ${formatPrice(delivery.freeDeliveryMinAmount, 'en')} or more.` : ''}`
    : 'The delivery charge is shown at checkout once you choose your district.';

  const faqs = [
    { q: 'How do I order?', a: 'Choose a product and tap "Buy now" or "Add to cart". Then enter your name, mobile number, district and address to place the order.' },
    { q: 'How long does delivery take?', a: '2-3 working days in Dhaka city and 3-5 working days in the Dhaka sub-area and all other districts.' },
    { q: 'How can I pay?', a: `${methodNames.join(', ')}: you can use any method shown at checkout.` },
    { q: 'Can I return a product?', a: 'Yes, within 7 days of receiving it. The product must be unused. See the return policy for details.' },
    { q: 'How much is delivery?', a: deliveryAnswer },
    { q: 'How do I track my order?', a: 'On the "Track order" page, enter the mobile number you ordered with to see the status. Once shipped, the tracking number appears there too.' },
  ];

  return (
    <>
      <Helmet>
        <title>FAQ | I Mega Mart</title>
        <meta name="description" content="I Mega Mart FAQ: ordering, delivery, payment and returns." />
        <link rel="canonical" href={`${SITE_ORIGIN}/faq`} />
        <meta property="og:title" content="FAQ | I Mega Mart" />
        <meta property="og:description" content="FAQ: ordering, delivery, returns" />
        <meta property="og:url" content={`${SITE_ORIGIN}/faq`} />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org', '@type': 'FAQPage',
          mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
        })}</script>
      </Helmet>
      <PolicyLayout title="FAQ">
        <div className="divide-y divide-border rounded-card border border-border">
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
                    className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left font-semibold text-foreground hover:bg-secondary"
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
