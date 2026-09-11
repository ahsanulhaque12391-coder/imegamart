import { useState, useEffect } from 'react';
import { Zap } from 'lucide-react';
import { useFlashSaleProducts } from '@/hooks/useProducts';
import { useFlashSaleConfig } from '@/hooks/useSettings';
import ProductCard from '@/components/product/ProductCard';

function useCountdown(endDate: string) {
  const [time, setTime] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  useEffect(() => {
    const calc = () => {
      const diff = Math.max(0, new Date(endDate).getTime() - Date.now());
      setTime({ days: Math.floor(diff / 86400000), hours: Math.floor((diff % 86400000) / 3600000), minutes: Math.floor((diff % 3600000) / 60000), seconds: Math.floor((diff % 60000) / 1000) });
    };
    calc();
    const timer = setInterval(calc, 1000);
    return () => clearInterval(timer);
  }, [endDate]);
  return time;
}

export default function FlashSale() {
  const { data: flash } = useFlashSaleConfig();
  const { data: flashProducts = [] } = useFlashSaleProducts();
  const countdown = useCountdown(flash?.endDate || '');

  if (!flash?.isActive || flashProducts.length === 0) return null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const timeUnits = [
    { v: countdown.days, l: 'দিন' }, { v: countdown.hours, l: 'ঘণ্টা' },
    { v: countdown.minutes, l: 'মিনিট' }, { v: countdown.seconds, l: 'সেকেন্ড' },
  ];

  return (
    <section className="py-6 md:py-16">
      <div className="container">
        {/* Flash sale header */}
        <div className="bg-gradient-to-r from-primary via-primary/90 to-primary/75 rounded-xl md:rounded-3xl px-3 py-2.5 md:p-8 mb-5 md:mb-10 relative overflow-hidden">
          {/* Decorative */}
          <div className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-primary-foreground/5 blur-2xl" />
          <div className="absolute -bottom-8 -left-8 w-32 h-32 rounded-full bg-primary-foreground/5 blur-2xl" />

          <div className="relative flex items-center justify-between gap-2 md:gap-4">
            <div className="flex items-center gap-2 md:gap-4 min-w-0">
              <div className="w-8 h-8 md:w-14 md:h-14 rounded-full bg-primary-foreground/10 flex items-center justify-center shrink-0 backdrop-blur-sm">
                <Zap className="w-3.5 h-3.5 md:w-6 md:h-6 text-primary-foreground" />
              </div>
              <div className="min-w-0">
                <h2 className="!text-xs md:!text-2xl !text-primary-foreground !mb-0 font-extrabold tracking-tight truncate leading-tight">{flash.title}</h2>
                <p className="hidden md:block text-[9px] md:text-xs text-primary-foreground/60 mt-0.5 md:mt-1 font-medium tracking-wide uppercase">সীমিত সময়ের অফার</p>
              </div>
            </div>
            <div className="flex items-center gap-1 md:gap-3 shrink-0">
              {timeUnits.map((t, i) => (
                <div key={i} className="flex items-center gap-1 md:gap-2.5">
                  {i > 0 && <span className="text-primary-foreground/30 text-[9px] md:text-xs font-light">:</span>}
                  <div className="flex flex-col items-center">
                    <span className="bg-primary-foreground/10 backdrop-blur-sm text-primary-foreground px-1.5 md:px-4 py-0.5 md:py-2.5 rounded md:rounded-xl text-[10px] md:text-sm font-mono font-bold min-w-[24px] md:min-w-[48px] text-center leading-tight">
                      {pad(t.v)}
                    </span>
                    <span className="text-[7px] md:text-[10px] text-primary-foreground/50 mt-0.5 md:mt-2 font-medium uppercase tracking-wider">{t.l}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Products */}
        <div className="flex gap-4 md:gap-6 overflow-x-auto scrollbar-hide pb-2 snap-x snap-mandatory -mx-4 px-4 md:mx-0 md:px-0">
          {flashProducts.map(p => (
            <div key={p.id} className="shrink-0 w-[170px] md:w-[260px] snap-start">
              <ProductCard product={p} compact />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
