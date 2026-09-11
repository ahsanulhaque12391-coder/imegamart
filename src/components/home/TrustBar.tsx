import { lazy, Suspense, createElement, type FC } from 'react';
import { useTrustBar } from '@/hooks/useSettings';
import { Star, Truck, Shield, Clock, Heart, Award, Gift, Zap, Package, ShieldCheck, BadgeCheck, Headphones, CreditCard, RefreshCw, ThumbsUp, CheckCircle, Lock, Banknote } from 'lucide-react';
import type { LucideProps } from 'lucide-react';

// Static map of commonly used trust bar icons — avoids importing entire icon library
const ICON_MAP: Record<string, FC<LucideProps>> = {
  Star, Truck, Shield, Clock, Heart, Award, Gift, Zap, Package, ShieldCheck,
  BadgeCheck, Headphones, CreditCard, RefreshCw, ThumbsUp, CheckCircle, Lock, Banknote,
};

export default function TrustBar() {
  const { data: items = [] } = useTrustBar();

  if (items.length === 0) return null;

  return (
    <section className="bg-foreground">
      <div className="container py-5 md:py-6">
        <div className="grid grid-cols-2 gap-4 md:flex md:items-center md:justify-center md:gap-20">
          {items.map((item, i) => {
            const IconComp = ICON_MAP[item.icon] || Star;
            return (
              <div key={i} className="flex items-center gap-3.5 group">
                <div className="w-9 h-9 md:w-10 md:h-10 rounded-full bg-background/8 flex items-center justify-center shrink-0 group-hover:bg-background/12 transition-colors duration-500">
                  <IconComp className="w-4 h-4 md:w-[18px] md:h-[18px] text-accent" />
                </div>
                <span className="text-[11px] md:text-[13px] font-medium text-background/70 leading-tight">{item.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
