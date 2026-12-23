import type { CartItem } from '@/types';
import OptimizedImage from '@/components/ui/optimized-image';
import { useI18n } from '@/lib/i18n';
import { useFormat } from '@/lib/format';
import { cn } from '@/lib/utils';

export const variantText = (item: CartItem) => [item.selectedVariant?.size, item.selectedVariant?.color].filter(Boolean).join(' / ');

/** The products of this order: photo with the quantity on it, name, option, line price. */
export function OrderLines({ items }: { items: CartItem[] }) {
  const { t } = useI18n();
  const fmt = useFormat();
  return (
    <ul className="space-y-3.5">
      {items.map((item, i) => (
        <li key={`${item.product.id}-${i}`} className="flex items-center gap-3.5">
          <span className="relative shrink-0">
            <OptimizedImage src={item.product.images[0]} alt="" widths={[128]} sizes="64px" fit="cover" placeholder={false}
              className="aspect-square h-16 w-16 overflow-hidden rounded-xl border border-border bg-photo" />
            <span className="absolute -right-2 -top-2 grid h-[22px] min-w-[22px] place-items-center rounded-[7px] bg-[#121826] px-1 text-xs font-semibold tabular-nums text-white">
              <span className="sr-only">{t('product.quantity')} </span>{fmt.number(item.quantity)}
            </span>
          </span>
          <span className="min-w-0 flex-1 text-[15px] leading-snug">
            <span className="line-clamp-2">{item.product.name}</span>
            {variantText(item) && <span className="block text-[13px] text-muted-foreground">{variantText(item)}</span>}
          </span>
          <span className="shrink-0 text-[15px] tabular-nums">{fmt.price(item.product.price * item.quantity)}</span>
        </li>
      ))}
    </ul>
  );
}

export interface OrderTotalsProps {
  subtotal: number;
  discount?: number;
  /** Applied code, named beside the discount. */
  code?: string;
  /** null until both the rate is chosen and the rates have loaded. */
  delivery: number | null;
  /** Says what the delivery waits for, until then. */
  pending?: string;
}

export const payableAmount = ({ subtotal, discount = 0, delivery }: Pick<OrderTotalsProps, 'subtotal' | 'discount' | 'delivery'>) => Math.max(0, subtotal - discount + (delivery ?? 0));

/** Subtotal − discount + delivery; the total says so while the delivery is still open. */
export function OrderTotals(props: OrderTotalsProps) {
  const { subtotal, discount = 0, code, delivery, pending = '' } = props;
  const { t } = useI18n();
  const fmt = useFormat();
  const row = (label: string, value: string, className?: string) => (
    <div className={cn('flex justify-between gap-4', className)}><dt>{label}</dt><dd className="text-right tabular-nums">{value}</dd></div>
  );
  return (
    <dl className="space-y-1.5 text-[15px]">
      {row(t('checkout.subtotalLabel'), fmt.price(subtotal))}
      {discount > 0 && row(`${t('checkout.discount')}${code ? ` ${code}` : ''}`, `−${fmt.price(discount)}`, 'text-success')}
      {row(t('checkout.shippingLabel'), delivery === null ? pending : delivery === 0 ? t('checkout.free') : fmt.price(delivery))}
      <div className="flex items-baseline justify-between gap-4 pt-2 text-lg font-semibold">
        <dt>{delivery === null ? t('checkout.totalExclDelivery') : t('checkout.totalLabel')}</dt>
        <dd className="tabular-nums"><span className="mr-1.5 text-xs font-normal text-muted-foreground">BDT</span>{fmt.price(payableAmount(props))}</dd>
      </div>
    </dl>
  );
}
