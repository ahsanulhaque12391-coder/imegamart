import { useEffect, useState } from 'react';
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

/** Plain inline text with tabular numbers ("Offer ends in 1d 23h 51m") and a small red dot (FIX-01 §3.7). */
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
  const parts = [
    ...(left.days > 0 ? [`${fmt.number(left.days)}${t('time.d')}`] : []),
    `${fmt.number(left.hours)}${t('time.h')}`,
    `${fmt.number(left.minutes)}${t('time.m')}`,
  ];

  return (
    <span className={cn('inline-flex items-center gap-2 text-sm text-foreground', className)} role="timer" aria-live="off">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
      <span>{label} <span className="font-semibold tabular-nums">{parts.join(' ')}</span></span>
    </span>
  );
}
