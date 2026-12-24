import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ChevronDown } from 'lucide-react';
import { delivery as words, faq } from '../../public/api/utils/page_text.json';
import { useDeliveryCharges, usePaymentGateways, availablePaymentMethods } from '@/hooks/useSettings';
import { ALL_PAYMENT_METHODS, walletLabel } from '@/lib/paymentMethods';
import { useSiteSettings } from '@/lib/siteSettings';
import { formatPrice } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import PageHead from '@/components/seo/PageHead';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function FAQPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const { data: delivery } = useDeliveryCharges();
  const { t } = useI18n();
  const { data: gateways, isSuccess } = usePaymentGateways();
  const siteSettings = useSiteSettings();

  // Answers that depend on settings are generated from the same values checkout uses.
  const methodNames = (isSuccess ? availablePaymentMethods(gateways, siteSettings.payment) : ALL_PAYMENT_METHODS)
    .map((m) => (m === 'cod' ? 'Cash on delivery (COD)' : walletLabel(m)));
  const price = (amount: number) => formatPrice(amount, 'en');
  const deliveryAnswer = delivery
    ? words.answer.replace('{{inside}}', price(delivery.insideDhaka)).replace('{{suburb}}', price(delivery.suburbDhaka))
      .replace('{{places}}', t('zone.sub_dhaka.places')).replace('{{outside}}', price(delivery.outsideDhaka))
      + (delivery.freeDeliveryMinAmount ? ` ${words.free.replace('{{amount}}', price(delivery.freeDeliveryMinAmount))}.` : '')
    : words.unknown;

  const faqs = faq.map(([q, a]) => ({ q, a: a.replace('{{methods}}', methodNames.join(', ')).replace('{{delivery}}', deliveryAnswer) }));

  return (
    <>
      <PageHead path="/faq" />
      <Helmet>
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
