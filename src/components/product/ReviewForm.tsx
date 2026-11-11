import { useState } from 'react';
import { Star, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { submitReview } from '@/services/api';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FieldError } from '@/components/checkout/CheckoutFields';

interface ReviewFormProps {
  productId: string;
  onSubmitted?: () => void;
}

/** Reviews are stored as "pending" by reviews.php and only appear after admin approval. */
export default function ReviewForm({ productId, onSubmitted }: ReviewFormProps) {
  const { t } = useI18n();
  const fmt = useFormat();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'sending') return;
    if (!name.trim() || rating === 0 || !comment.trim()) { setError(t('review.missing')); return; }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError(t('review.emailInvalid')); return; }
    setError('');
    setStatus('sending');
    try {
      await submitReview({ productId, customerName: name.trim(), email: email.trim(), rating, comment: comment.trim() });
      setStatus('done');
      setName(''); setEmail(''); setRating(0); setComment('');
      onSubmitted?.();
    } catch {
      setStatus('error');
      setError(t('review.error'));
    }
  };

  if (status === 'done') {
    return <p role="status" className="mt-4 rounded-card border border-success/40 bg-success/5 p-4 text-[15px] font-medium text-success">{t('review.success')}</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 space-y-4 rounded-card border border-border p-4 md:p-5" noValidate>
      <div>
        <h3 className="text-base font-semibold">{t('review.formTitle')}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('review.moderation')}</p>
      </div>

      <fieldset>
        <legend className="field-label">{t('review.rating')}</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="relative inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg hover:bg-secondary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
              <input type="radio" name={`rating-${productId}`} value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" />
              <Star className={cn('h-6 w-6', n <= rating ? 'fill-accent text-accent' : 'text-muted-foreground')} aria-hidden="true" />
              <span className="sr-only">{t('review.star', { n: fmt.number(n) })}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`rv-name-${productId}`} className="field-label">{t('review.name')}</label>
          <input id={`rv-name-${productId}`} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="field-control" maxLength={100} />
        </div>
        <div>
          <label htmlFor={`rv-email-${productId}`} className="field-label">{t('review.email')}</label>
          <input id={`rv-email-${productId}`} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field-control" />
        </div>
      </div>

      <div>
        <label htmlFor={`rv-comment-${productId}`} className="field-label">{t('review.comment')}</label>
        <textarea id={`rv-comment-${productId}`} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} className="field-control resize-y" maxLength={1000} />
      </div>

      <div aria-live="polite"><FieldError id={`rv-error-${productId}`} message={error} /></div>

      <Button type="submit" disabled={status === 'sending'} className="w-full sm:w-auto">
        {status === 'sending' && <Loader2 className="animate-spin" aria-hidden="true" />}
        {t('review.submit')}
      </Button>
    </form>
  );
}
