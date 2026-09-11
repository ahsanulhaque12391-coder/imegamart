import { useState, forwardRef } from 'react';
import { Button } from '@/components/ui/button';
import { Bell, CheckCircle, Gift, ArrowRight } from 'lucide-react';

const Newsletter = forwardRef<HTMLElement>(function Newsletter(_, ref) {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    try {
      await fetch('/api/subscribers.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    } catch {
      // Silently fail
    }
    setSubmitted(true);
    setEmail('');
  };

  return (
    <section ref={ref} className="py-12 md:py-20">
      <div className="container">
        <div className="bg-secondary/30 rounded-[2rem] p-10 md:p-20 text-center max-w-2xl mx-auto relative overflow-hidden">
          {/* Background decorations */}
          <div className="absolute -top-20 -right-20 w-56 h-56 rounded-full bg-primary/4 blur-3xl" />
          <div className="absolute -bottom-16 -left-16 w-48 h-48 rounded-full bg-accent/4 blur-3xl" />
          
          <div className="relative">
            <div className="w-16 h-16 md:w-18 md:h-18 rounded-full bg-primary/6 flex items-center justify-center mx-auto mb-7">
              <Bell className="w-7 h-7 md:w-8 md:h-8 text-primary" />
            </div>
            
            <h2 className="mb-3 text-xl md:text-3xl tracking-tight">অফার পেতে সাবস্ক্রাইব করুন</h2>
            <p className="text-xs md:text-sm text-muted-foreground/60 mb-8 max-w-md mx-auto leading-relaxed">সেরা ডিল ও এক্সক্লুসিভ অফারের আপডেট সবার আগে পান</p>
            
            <div className="flex flex-wrap justify-center gap-3 mb-10">
              {['এক্সক্লুসিভ ডিল', 'নতুন পণ্যের আপডেট', 'স্পেশাল ছাড়'].map(item => (
                <span key={item} className="inline-flex items-center gap-2 text-[11px] md:text-xs text-muted-foreground/60 bg-background/70 px-4 py-2.5 rounded-full">
                  <Gift className="w-3.5 h-3.5 text-primary/60 shrink-0" /> {item}
                </span>
              ))}
            </div>

            {submitted ? (
              <div className="inline-flex items-center gap-3 py-4 px-8 bg-success/6 rounded-full">
                <CheckCircle className="w-5 h-5 text-success shrink-0" />
                <p className="text-sm text-success font-semibold">সাবস্ক্রাইব সফল হয়েছে!</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto">
                <label htmlFor="newsletter-email" className="sr-only">আপনার ইমেইল</label>
                <input
                  id="newsletter-email"
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="আপনার ইমেইল দিন"
                  className="flex-1 px-6 py-4 text-sm border border-border/20 rounded-full bg-background focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/15 transition-all duration-500"
                  required
                />
                <Button type="submit" className="rounded-full px-8 h-[52px] gap-2 text-sm font-semibold shadow-sm">
                  সাবস্ক্রাইব <ArrowRight className="w-4 h-4" />
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
});

export default Newsletter;
