import { CalendarClock, Eye, Loader2, Package, Phone, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { TrustBadge, type Trust } from './CustomerTrust';
import {
  FULFILMENT_LABELS, PAYMENT_STATUS_LABELS, SETTLEMENT_LABELS,
  type Fulfilment, type OrderRow, type SameTxnOrder,
} from './ordersApi';

export const taka = (n: number) => `৳${Number(n || 0).toLocaleString('en-IN')}`;

export const fulfilmentTone: Record<Fulfilment, string> = {
  received: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  processing: 'bg-purple-100 text-purple-800',
  ready_to_ship: 'bg-cyan-100 text-cyan-800',
  dispatched: 'bg-indigo-100 text-indigo-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-800',
  returned: 'bg-gray-100 text-gray-800',
};

export type Risk = 'safe' | 'medium' | 'high';

export function RiskBadge({ risk }: { risk?: Risk }) {
  if (risk === 'high') return <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">High risk</span>;
  if (risk === 'medium') return <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-[11px] font-medium text-yellow-800">Medium risk</span>;
  if (risk === 'safe') return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">Safe</span>;
  return null;
}

/** Steps worth a one-tap button on the card; the rest live in the detail panel. */
const QUICK: Partial<Record<Fulfilment, string>> = {
  confirmed: 'Confirm',
  processing: 'Processing',
  ready_to_ship: 'Ready to ship',
  delivered: 'Delivered',
  cancelled: 'Cancel',
};

interface Props {
  order: OrderRow;
  date?: string;
  trust: Trust | null | undefined;
  risk?: Risk;
  selectable: boolean;
  selected: boolean;
  busyStep?: string;
  onSelect: (checked: boolean) => void;
  onStep: (to: Fulfilment) => void;
  onOpen: () => void;
}

/** One payment pays for one order, so a TxnID that another order has too is shown before anyone confirms. */
export function SameTxnWarning({ orders }: { orders?: SameTxnOrder[] }) {
  if (!orders?.length) return null;
  return (
    <p className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs font-medium text-destructive">
      Same TxnID as order {orders.map((o) => `${o.orderId} (${FULFILMENT_LABELS[o.fulfilment]})`).join(', ')}. Check the payment before you confirm.
    </p>
  );
}

/** One order as its own card: who, what, how much, how paid, and the next step. */
export default function OrderCard({ order, date, trust, risk, selectable, selected, busyStep, onSelect, onStep, onOpen }: Props) {
  const items = order.items ?? [];
  const steps = (order.nextFulfilment ?? []).filter((s) => QUICK[s]);
  return (
    <article className={`flex flex-col rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md ${selected ? 'border-primary ring-1 ring-primary' : ''}`}>
      <header className="flex items-start justify-between gap-2 border-b px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {selectable && (
            <input type="checkbox" aria-label={`Select ${order.orderId}`} checked={selected} onChange={(e) => onSelect(e.target.checked)} className="h-4 w-4" />
          )}
          <div className="min-w-0">
            <button type="button" onClick={onOpen} className="font-mono text-sm font-bold hover:underline">{order.orderId}</button>
            {date && <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><CalendarClock className="h-3 w-3" aria-hidden="true" />{date}</p>}
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${fulfilmentTone[order.fulfilment]}`}>{FULFILMENT_LABELS[order.fulfilment]}</span>
      </header>

      <div className="flex flex-1 flex-col gap-2.5 px-3 py-2.5 text-sm">
        <div>
          <p className="font-medium leading-tight">{order.customerName}</p>
          <a href={`tel:${order.customerPhone}`} className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground hover:text-foreground">
            <Phone className="h-3 w-3" aria-hidden="true" />{order.customerPhone}
          </a>
          {order.district && <span className="text-xs text-muted-foreground"> · {order.district}</span>}
          <div className="flex flex-wrap items-center gap-1">
            {/^01[3-9]\d{8}$/.test(order.customerPhone) && <TrustBadge trust={trust} />}
            {risk && <span className="mt-1"><RiskBadge risk={risk} /></span>}
          </div>
        </div>

        {items.length > 0 && (
          <ul className="space-y-0.5 rounded-lg bg-secondary/40 px-2.5 py-2 text-xs">
            {items.slice(0, 3).map((it, i) => (
              <li key={i} className="flex gap-1.5">
                <Package className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{it.name}{it.variant ? ` (${it.variant})` : ''}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">×{it.quantity}</span>
              </li>
            ))}
            {items.length > 3 && <li className="text-muted-foreground">+{items.length - 3} more</li>}
          </ul>
        )}

        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Total</dt>
          <dd className="text-right text-sm font-bold tabular-nums">{taka(order.total)}</dd>
          <dt className="text-muted-foreground">Payment</dt>
          <dd className="text-right"><PaymentMethodName method={order.payment} codLabel="COD" className="text-xs font-medium" /> · {PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}</dd>
          {order.payment === 'cod' && (
            <>
              <dt className="text-muted-foreground">COD money</dt>
              <dd className="text-right">{SETTLEMENT_LABELS[order.settlement] ?? order.settlement}</dd>
            </>
          )}
          {order.tracking && (
            <>
              <dt className="text-muted-foreground"><Truck className="inline h-3 w-3" aria-hidden="true" /> {order.courier}</dt>
              <dd className="truncate text-right font-mono">{order.tracking}</dd>
            </>
          )}
        </dl>
        <SameTxnWarning orders={order.sameTxn} />
      </div>

      <footer className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
        {steps.map((to) => (
          <Button key={to} size="sm" variant={to === 'cancelled' ? 'outline' : 'default'}
            className={`h-8 px-2.5 text-xs ${to === 'cancelled' ? 'text-destructive hover:text-destructive' : ''}`}
            disabled={Boolean(busyStep)} onClick={() => onStep(to)}>
            {busyStep === to && <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />}{QUICK[to]}
          </Button>
        ))}
        <Button size="sm" variant="ghost" className="ml-auto h-8 px-2.5 text-xs" onClick={onOpen}>
          <Eye className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Details
        </Button>
      </footer>
    </article>
  );
}
