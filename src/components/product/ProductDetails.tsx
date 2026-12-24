import { Check } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { useI18n } from '@/lib/i18n';
import type { Product } from '@/types';

/** What is in the box, the specifications, the description and the questions of a product. */
export default function ProductDetails({ product }: { product: Product }) {
  const { t } = useI18n();
  const faqs = product.faqs ?? [];
  const boxContents = product.boxContents ?? [];
  const specRows = [
    ...(product.specifications ?? []).map((s) => ({ k: s.key, v: s.value })),
    ...(product.attributes ?? []).map((a) => ({ k: a.name, v: a.value })),
    ...(product.weight ? [{ k: 'Weight', v: product.weight }] : []),
  ].filter((r, i, arr) => r.k && r.v && arr.findIndex((x) => x.k === r.k) === i);

  return (
    <div className="min-w-0 space-y-10">
      {boxContents.length > 0 && (
        <section aria-labelledby="pdp-box">
          <h2 id="pdp-box" className="mb-3 text-xl font-bold">{t('product.boxContents')}</h2>
          <ul className="space-y-2 rounded-card border border-border p-4 text-[15px]">
            {boxContents.map((line, i) => (
              <li key={i} className="flex gap-2.5">
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                <span className="min-w-0 text-foreground/90">{line}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {specRows.length > 0 && (
        <section aria-labelledby="pdp-specs">
          <h2 id="pdp-specs" className="mb-3 text-xl font-bold">{t('product.specifications')}</h2>
          <dl className="divide-y divide-border rounded-card border border-border">
            {specRows.map((r) => (
              <div key={r.k} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-3 text-[15px]">
                <dt className="text-muted-foreground">{r.k}</dt>
                <dd className="font-medium text-foreground">{r.v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {product.description && (
        <section aria-labelledby="pdp-desc">
          <h2 id="pdp-desc" className="mb-3 text-xl font-bold">{t('product.description')}</h2>
          <p lang={/[ঀ-৿]/.test(product.description) ? 'bn' : undefined} className="max-w-prose whitespace-pre-line text-base leading-[1.8] text-foreground/90">{product.description}</p>
        </section>
      )}

      {/* No FAQs saved → no heading, no empty accordion, no FAQPage markup. */}
      {faqs.length > 0 && (
        <section aria-labelledby="pdp-faq">
          <h2 id="pdp-faq" className="mb-3 text-xl font-bold">{t('product.faqTitle')}</h2>
          <Accordion type="single" collapsible className="rounded-card border border-border px-4">
            {faqs.map((faq, i) => (
              <AccordionItem key={i} value={`faq-${i}`} className="last:border-b-0">
                <AccordionTrigger className="text-left text-[15px] font-semibold">{faq.question}</AccordionTrigger>
                <AccordionContent className="whitespace-pre-line text-[15px] leading-[1.8] text-foreground/85">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      )}
    </div>
  );
}
