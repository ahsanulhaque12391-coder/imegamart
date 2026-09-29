import { Plus, X, HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ProductFaq } from '@/types';

/**
 * Per-product questions and answers.
 *
 * Rows with a blank question or answer are dropped on save (here, in
 * products.php and again in the API mapper), so a half-filled row never
 * reaches the storefront — a product with no complete FAQ renders no FAQ
 * section at all rather than an empty heading.
 */
export default function FaqEditor({ faqs, onChange }: { faqs: ProductFaq[]; onChange: (f: ProductFaq[]) => void }) {
  const add = () => onChange([...faqs, { question: '', answer: '' }]);
  const update = (idx: number, field: keyof ProductFaq, value: string) =>
    onChange(faqs.map((f, i) => (i === idx ? { ...f, [field]: value } : f)));
  const remove = (idx: number) => onChange(faqs.filter((_, i) => i !== idx));

  return (
    <div className="space-y-3 rounded-xl border bg-secondary/20 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">FAQ (প্রশ্ন ও উত্তর)</span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={add} className="h-7 gap-1 text-xs">
          <Plus className="h-3 w-3" /> Add FAQ
        </Button>
      </div>

      {faqs.length === 0 && (
        <p className="text-xs text-muted-foreground">
          কোনো প্রশ্ন যোগ না করলে প্রোডাক্ট পেজে FAQ সেকশনটি দেখানো হবে না।
        </p>
      )}

      {faqs.map((f, i) => (
        <div key={i} className="space-y-2 rounded-lg border bg-background p-2.5">
          <div className="flex items-start gap-2">
            <input
              value={f.question}
              onChange={(e) => update(i, 'question', e.target.value)}
              placeholder="প্রশ্ন — যেমন: ডেলিভারিতে কত দিন লাগে?"
              maxLength={300}
              className="flex-1 rounded-lg border px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              onClick={() => remove(i)}
              aria-label={`প্রশ্ন ${i + 1} মুছুন`}
              className="shrink-0 rounded-lg p-1.5 text-destructive transition-colors hover:bg-destructive/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            value={f.answer}
            onChange={(e) => update(i, 'answer', e.target.value)}
            placeholder="উত্তর"
            rows={3}
            maxLength={2000}
            className="w-full resize-y rounded-lg border px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      ))}
    </div>
  );
}
