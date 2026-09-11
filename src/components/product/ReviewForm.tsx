import { useState } from 'react';
import { Star, Send, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { submitReview } from '@/services/api';

interface ReviewFormProps {
  productId: string;
  onSubmitted?: () => void;
}

export default function ReviewForm({ productId, onSubmitted }: ReviewFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || rating === 0 || !comment.trim()) {
      toast.error('সব ফিল্ড পূরণ করুন এবং রেটিং দিন');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('সঠিক ইমেইল দিন');
      return;
    }
    setSubmitting(true);
    try {
      await submitReview({ productId, customerName: name, email, rating, comment });
      toast.success('আপনার রিভিউ সাবমিট হয়েছে! অ্যাডমিন অনুমোদনের পর দেখা যাবে।');
      setName(''); setEmail(''); setRating(0); setComment('');
      onSubmitted?.();
    } catch {
      toast.error('রিভিউ সাবমিট করতে সমস্যা হয়েছে');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="border rounded-xl p-4 md:p-5 bg-card space-y-4 mt-4">
      <h3 className="text-sm font-heading font-bold">✍️ আপনার রিভিউ দিন</h3>
      
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-1.5">রেটিং দিন *</p>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map(star => (
            <button key={star} type="button"
              onMouseEnter={() => setHoverRating(star)}
              onMouseLeave={() => setHoverRating(0)}
              onClick={() => setRating(star)}
              className="transition-transform hover:scale-110">
              <Star className={`w-6 h-6 ${star <= (hoverRating || rating) ? 'fill-accent text-accent' : 'text-border'}`} />
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1 block">আপনার নাম *</label>
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="নাম লিখুন" required />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-1 block">ইমেইল *</label>
          <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="email@example.com" required />
        </div>
      </div>

      <div>
        <label className="text-xs font-medium text-muted-foreground mb-1 block">আপনার মতামত *</label>
        <Textarea value={comment} onChange={e => setComment(e.target.value)} placeholder="পণ্যটি সম্পর্কে আপনার অভিজ্ঞতা লিখুন..." rows={3} required />
      </div>

      <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
        {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
        রিভিউ সাবমিট করুন
      </Button>
    </form>
  );
}
