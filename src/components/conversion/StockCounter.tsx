import { Flame } from 'lucide-react';

interface StockCounterProps {
  stock: number;
  threshold?: number;
  className?: string;
  compact?: boolean;
}

/** Shows "Only X left!" urgency badge when stock is below threshold */
export default function StockCounter({ stock, threshold = 10, className = '', compact = false }: StockCounterProps) {
  if (stock <= 0 || stock > threshold) return null;

  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold text-destructive bg-destructive/8 rounded-full animate-pulse ${compact ? 'text-[10px] px-2.5 py-1' : 'text-xs px-3 py-1.5'} ${className}`}>
      <Flame className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      মাত্র {stock}টি বাকি!
    </span>
  );
}
