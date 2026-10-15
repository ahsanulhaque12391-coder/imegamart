import { useState } from 'react';
import { ChevronRight, Eye, Loader2, MapPin, Package } from 'lucide-react';
import { PaymentMethodName } from '@/components/payment/PaymentLogo';
import { TrustBadge, type Trust } from './CustomerTrust';
import {
  FULFILMENT_LABELS, PAYMENT_STATUS_LABELS, SETTLEMENT_LABELS,
  type Fulfilment, type OrderRow,
} from './ordersApi';

const taka = (n: number) => `৳${Number(n || 0).toLocaleString('en-IN')}`;

const fulfilmentTone: Record<Fulfilment, string> = {
  received: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  processing: 'bg-purple-100 text-purple-800',
  ready_to_ship: 'bg-cyan-100 text-cyan-800',
  dispatched: 'bg-indigo-100 text-indigo-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-100 text-red-800',
  returned: 'bg-gray-100 text-gray-800',
};

/** The button label for moving an order one step forward. */
const NEXT_LABEL: Partial<Record<Fulfilment, string>> = {
  confirmed: 'নিশ্চিত করুন',
  processing: 'প্রসেসিং শুরু',
  ready_to_ship: 'প্যাক হয়েছে',
  delivered: 'ডেলিভারি হয়েছে',
};

export type Risk = 'safe' | 'medium' | 'high';

const RISK: Record<Risk, { label: string; tone: string }> = {
  high: { label: 'ঝুঁকি: উচ্চ', tone: 'bg-destructive/10 text-destructive' },
  medium: { label: 'ঝুঁকি: মাঝারি', tone: 'bg-yellow-100 text-yellow-800' },
  safe: { label: 'ঝুঁকি: নিরাপদ', tone: 'bg-emerald-100 text-emerald-800' },
};

interface Props {
  order: OrderRow;
  /** Label and value of the date the list is filtered by. */
  dateLabel: string;
  dateValue: string;
  trust: Trust | null | undefined;
  risk: Risk | undefined;
  selectable: boolean;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  canConfirm: boolean;
  canDispatch: boolean;
  onOpen: () => void;
  /** Moves the order to `to`; resolves when the list has been told to reload. */
  onAdvance: (to: Fulfilment) => Promise<void>;
}

/**
 * One order in the admin list: who, what, how much, where it stands, and the
 * one obvious next step. Cancelling and returning stay inside the detail panel
 * — a card is tapped too quickly for anything that cannot be undone.
 */
export default function OrderCard({
  order, dateLabel, dateValue, trust, risk, selectable, selected, onSelect,
  canConfirm, canDispatch, onOpen, onAdvance,
}: Props) {
  const [busy, setBusy] = useState(false);
  const validPhone = /^01[3-9]\d{8}$/.test(order.customerPhone);
  const items = order.items ?? [];
  const shownItems = items.slice(0, 3);

  // Dispatch needs a courier booking and a tracking number, so it goes
  // through the detail panel instead of a one-tap button.
  const next = (order.nextFulfilment ?? []).find((s) => s !== 'cancelled' && s !== 'returned');
  const nextAction = next === 'dispatched'
    ? (canDispatch ? { kind: 'open' as const, label: 'কুরিয়ারে পাঠান' } : null)
    : next && NEXT_LABEL[next] && canConfirm ? { kind: 'advance' as const, label: NEXT_LABEL[next]!, to: next } : null;

  const advance = async (to: Fulfilment) => {
    setBusy(true);
    try {
      await onAdvance(to);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`flex flex-col rounded-xl border bg-card p-3 text-sm transition-colors ${selected ? 'border-primary/50 bg-primary/5' : ''}`}>
      <header className="flex items-start gap-2">
        {selectable && (
          <input type="checkbox" className="mt-1" aria-label={`${order.orderId} নির্বাচন`} checked={selected}
            onChange={(e) => onSelect(e.target.checked)} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold">{order.orderId}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${fulfilmentTone[order.fulfilment]}`}>
              {FULFILMENT_LABELS[order.fulfilment]}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">{dateLabel}: {dateValue || '—'}</p>
        </div>
        <p className="shrink-0 text-base font-bold tabular-nums">{taka(order.total)}</p>
      </header>

      <div className="mt-2.5">
        <p className="font-medium leading-tight">{order.customerName}</p>
        <p className="text-xs tabular-nums text-muted-foreground">
          {validPhone ? <a href={`tel:${order.customerPhone}`} className="hover:underline">{order.customerPhone}</a> : order.customerPhone}
          {order.district && <span className="ml-2 inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" aria-hidden="true" />{order.district}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          {validPhone && <TrustBadge trust={trust} />}
          {risk && <span className={`mt-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${RISK[risk].tone}`}>{RISK[risk].label}</span>}
        </div>
      </div>

      {items.length > 0 && (
        <ul className="mt-2.5 space-y-0.5 rounded-lg bg-secondary/30 px-2.5 py-2 text-xs">
          {shownItems.map((item, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <Package className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate" title={item.variant ? `${item.name} — ${item.variant}` : item.name}>
                {item.name}{item.variant && <span className="text-muted-foreground"> · {item.variant}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground">×{item.quantity}</span>
            </li>
          ))}
          {items.length > shownItems.length && (
            <li className="pl-[18px] text-muted-foreground">আরও {items.length - shownItems.length}টি পণ্য</li>
          )}
        </ul>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1">
          <PaymentMethodName method={order.payment} codLabel="COD" className="font-medium" />
          <span className="text-muted-foreground">· {PAYMENT_STATUS_LABELS[order.paymentStatus] ?? order.paymentStatus}</span>
        </span>
        {order.payment === 'cod' && (
          <span className="text-muted-foreground">{SETTLEMENT_LABELS[order.settlement] ?? order.settlement}</span>
        )}
        {order.tracking && <span className="text-muted-foreground">{order.courier}: <span className="font-mono">{order.tracking}</span></span>}
      </div>

      <footer className="mt-auto flex items-center gap-2 pt-3">
        <button type="button" onClick={onOpen}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs font-medium hover:bg-secondary">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> বিস্তারিত
        </button>
        {nextAction && (
          <button type="button" disabled={busy}
            onClick={() => (nextAction.kind === 'open' ? onOpen() : advance(nextAction.to))}
            className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            {nextAction.label}
            {!busy && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
        )}
      </footer>
    </article>
  );
}
