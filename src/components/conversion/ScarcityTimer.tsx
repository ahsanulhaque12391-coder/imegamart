import { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

interface ScarcityTimerProps {
  endDate: string; // ISO date string
  label?: string;
  className?: string;
  compact?: boolean;
}

function getTimeLeft(endDate: string) {
  const diff = new Date(endDate).getTime() - Date.now();
  if (diff <= 0) return null;

  const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);

  return { hours, minutes, seconds };
}

export default function ScarcityTimer({ endDate, label = 'অফার শেষ হবে', className = '', compact = false }: ScarcityTimerProps) {
  const [timeLeft, setTimeLeft] = useState(() => getTimeLeft(endDate));

  useEffect(() => {
    const timer = setInterval(() => {
      const tl = getTimeLeft(endDate);
      setTimeLeft(tl);
      if (!tl) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [endDate]);

  if (!timeLeft) return null;

  const pad = (n: number) => String(n).padStart(2, '0');

  if (compact) {
    return (
      <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary bg-primary/8 px-3 py-1.5 rounded-full ${className}`}>
        <Clock className="w-3 h-3" />
        {pad(timeLeft.hours)}:{pad(timeLeft.minutes)}:{pad(timeLeft.seconds)}
      </span>
    );
  }

  return (
    <div className={`flex items-center gap-3 bg-primary/5 border border-primary/10 rounded-2xl px-4 py-3 ${className}`}>
      <Clock className="w-4 h-4 text-primary shrink-0" />
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1.5 ml-auto">
        {[
          { v: pad(timeLeft.hours), l: 'ঘণ্টা' },
          { v: pad(timeLeft.minutes), l: 'মিনিট' },
          { v: pad(timeLeft.seconds), l: 'সেকেন্ড' },
        ].map((t, i) => (
          <div key={i} className="flex flex-col items-center">
            <span className="bg-primary text-primary-foreground text-sm font-bold px-2.5 py-1 rounded-lg min-w-[36px] text-center tabular-nums">
              {t.v}
            </span>
            <span className="text-[8px] text-muted-foreground/50 mt-0.5">{t.l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
