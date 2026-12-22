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
  variant?: 'text' | 'boxes';
}

/** Plain inline text with tabular numbers ("Offer ends in 1d 23h 51m") and a small red dot (FIX-01 §3.7). */
export default function Countdown({ endDate, label, className, variant = 'text' }: CountdownProps) {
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
  if (variant === 'boxes') {
    const boxes = [
      ...(left.days > 0 ? [{ v: left.days, l: t('time.d') }] : []),
      { v: left.hours, l: t('time.h') },
      { v: left.minutes, l: t('time.m') },
      { v: left.seconds ?? 0, l: t('time.s') },
    ];
    return (
      <span className={cn('flex shrink-0 items-center gap-1 tabular-nums sm:gap-2', className)} role="timer" aria-live="off" aria-label={label}>
        {boxes.map((b, i) => (
          <span key={i} className="min-w-[40px] rounded-lg border border-white/15 bg-black/15 px-1.5 py-1.5 sm:min-w-[56px] sm:px-3 text-center backdrop-blur-sm sm:min-w-[56px] sm:px-3">
            <span className="block text-sm font-black leading-none sm:text-base">{fmt.number(b.v)}</span>
            <span className="mt-1 block text-[9px] font-medium leading-none text-white/85 sm:text-[10px]">{b.l}</span>
          </span>
        ))}
      </span>
    );
  }

  return (
    <span className={cn('inline-flex items-center gap-2 text-sm text-foreground', className)} role="timer" aria-live="off">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
      <span>{label} <span className="font-semibold tabular-nums">{parts.join(' ')}</span></span>
    </span>
  );
}
