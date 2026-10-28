import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { timeRemaining as remaining } from '@/lib/offers';

interface CountdownProps {
  /** Admin-configured expiry. Anything missing, invalid or past renders nothing. */
  endDate?: string | null;
  label: string;
  className?: string;
}

export default function Countdown({ endDate, label, className }: CountdownProps) {
  const fmt = useFormat();
  const { t } = useI18n();
  const [left, setLeft] = useState(() => (endDate ? remaining(endDate) : null));

  useEffect(() => {
    if (!endDate) return;
    setLeft(remaining(endDate));
    const id = window.setInterval(() => {
      const next = remaining(endDate);
      setLeft(next);
      if (!next) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [endDate]);

  if (!left) return null;
  const pad = (n: number) => fmt.number(n).padStart(2, fmt.number(0));
  const units = [
    ...(left.days > 0 ? [{ v: fmt.number(left.days), l: t('time.days') }] : []),
    { v: pad(left.hours), l: t('time.hours') },
    { v: pad(left.minutes), l: t('time.minutes') },
    { v: pad(left.seconds), l: t('time.seconds') },
  ];

  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', className)} role="timer" aria-live="off">
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
        <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {label}
      </span>
      <span className="flex items-center gap-1.5">
        {units.map((u) => (
          <span key={u.l} className="inline-flex items-baseline gap-1 rounded-chip bg-foreground px-2 py-1 text-sm font-semibold tabular-nums text-background">
            {u.v}
            <span className="text-xs font-normal opacity-80">{u.l}</span>
          </span>
        ))}
      </span>
    </div>
  );
}
