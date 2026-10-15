import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface QuantityStepperProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  label: string;
  size?: 'md' | 'sm';
  className?: string;
}

/** 44px (md) / 40px (sm) touch targets; announces the new value politely. */
export default function QuantityStepper({ value, onChange, min = 1, max, label, size = 'md', className }: QuantityStepperProps) {
  const fmt = useFormat();
  const { t } = useI18n();
  const btn = size === 'md' ? 'h-11 w-11' : 'h-10 w-10';
  const atMax = max !== undefined && value >= max;

  return (
    <div role="group" aria-label={label} className={cn('inline-flex items-center rounded-full border border-input bg-background', className)}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label={t('product.decrease')}
        className={cn(btn, 'inline-flex items-center justify-center rounded-full text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:text-muted-foreground/50')}
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <output aria-live="polite" className="min-w-10 px-1 text-center text-base font-semibold tabular-nums">
        {fmt.number(value)}
      </output>
      <button
        type="button"
        onClick={() => onChange(max !== undefined ? Math.min(max, value + 1) : value + 1)}
        disabled={atMax}
        aria-label={t('product.increase')}
        className={cn(btn, 'inline-flex items-center justify-center rounded-full text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:text-muted-foreground/50')}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
