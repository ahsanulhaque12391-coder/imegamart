import { forwardRef } from 'react';
import { Star, CheckCircle, Quote } from 'lucide-react';
import { useReviews } from '@/hooks/useSettings';
import type { Review } from '@/types';

const CustomerReviews = forwardRef<HTMLElement>(function CustomerReviews(_, ref) {
  const { data: reviewsList = [] } = useReviews();
  const topReviews = reviewsList.slice(0, 3);

  if (topReviews.length === 0) return null;

  return (
    <section ref={ref} className="py-12 md:py-20">
      <div className="container">
        <div className="text-center mb-10 md:mb-14">
          <h2 className="!mb-0 text-xl md:text-3xl tracking-tight">কাস্টমার রিভিউ</h2>
          <p className="text-xs md:text-sm text-muted-foreground/60 mt-3 tracking-wide">আমাদের সন্তুষ্ট কাস্টমাররা কি বলছেন</p>
          <div className="w-10 h-0.5 bg-primary/40 rounded-full mt-4 mx-auto" />
        </div>
        <div className="flex gap-5 overflow-x-auto scrollbar-hide snap-x snap-mandatory pb-2 -mx-4 px-4 md:mx-0 md:px-0 md:grid md:grid-cols-3 md:gap-8 md:overflow-visible">
          {topReviews.map((r: Review) => (
            <div key={r.id} className="shrink-0 w-[300px] md:w-auto snap-start bg-card rounded-3xl p-7 md:p-8 relative hover:shadow-[0_16px_50px_-12px_hsl(0_0%_0%/0.08)] transition-all duration-700 group">
              <Quote className="w-10 h-10 text-primary/5 absolute top-6 right-6 group-hover:text-primary/8 transition-colors duration-700" />
              <div className="flex items-center gap-0.5 mb-5">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className={`w-4 h-4 ${i < r.rating ? 'fill-accent text-accent' : 'text-border/40'}`} />
                ))}
              </div>
              <p className="text-sm text-foreground/60 mb-7 leading-[1.7] line-clamp-3">"{r.comment}"</p>
              <div className="flex items-center gap-3.5 pt-5 border-t border-border/20">
                <div className="w-11 h-11 rounded-full bg-primary/6 flex items-center justify-center shrink-0">
                  <span className="text-sm font-bold text-primary">{r.customerName.charAt(0)}</span>
                </div>
                <div>
                  <p className="text-sm font-semibold">{r.customerName}</p>
                  {r.isVerified && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-success/80 font-medium mt-0.5">
                      <CheckCircle className="w-3 h-3" /> ভেরিফাইড
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
});

export default CustomerReviews;
