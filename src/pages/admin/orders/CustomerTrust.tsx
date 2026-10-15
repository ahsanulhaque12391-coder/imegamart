import { checkAllCourierFraud, type CourierFraudResult } from '@/lib/courierFraudCheck';

/** Pathao's merchant-panel label → short Bangla text and a tone. */
const PATHAO: Record<string, { label: string; tone: Tone }> = {
  fraud_customer: { label: 'প্রতারক', tone: 'bad' },
  risky_customer: { label: 'ঝুঁকিপূর্ণ', tone: 'bad' },
  moderate_customer: { label: 'মোটামুটি', tone: 'mid' },
  good_customer: { label: 'ভালো', tone: 'good' },
  excellent_customer: { label: 'চমৎকার', tone: 'good' },
  new_customer: { label: 'নতুন', tone: 'none' },
};

type Tone = 'good' | 'mid' | 'bad' | 'none';
const TONE: Record<Tone, string> = {
  good: 'bg-emerald-100 text-emerald-800',
  mid: 'bg-yellow-100 text-yellow-800',
  bad: 'bg-destructive/10 text-destructive',
  none: 'bg-secondary text-muted-foreground',
};

export interface Trust {
  /** Steadfast delivered / total parcels, as a percentage; null with no history. */
  rate: number | null;
  delivered: number;
  total: number;
  pathao?: string;
  flagged: boolean;
}

/** Folds the courier answers into one trust reading; null when no courier could answer. */
export function summariseTrust(results: CourierFraudResult[]): Trust | null {
  const sf = results.find((r) => r.source === 'steadfast' && r.available);
  const pathao = results.find((r) => r.source === 'pathao' && r.available);
  if (!sf && !pathao) return null;
  return {
    rate: sf && sf.totalParcels > 0 ? Math.round((sf.totalDelivered / sf.totalParcels) * 100) : null,
    delivered: sf?.totalDelivered ?? 0,
    total: sf?.totalParcels ?? 0,
    pathao: pathao?.rating,
    flagged: results.some((r) => r.available && r.flagged),
  };
}

export function trustTone(t: Trust): Tone {
  if (t.flagged) return 'bad';
  if (t.rate === null) return PATHAO[t.pathao ?? '']?.tone ?? 'none';
  return t.rate >= 80 ? 'good' : t.rate >= 50 ? 'mid' : 'bad';
}

// Page-lifetime memo; the server also caches each phone for hours.
const memo = new Map<string, Promise<Trust | null>>();

export function loadTrust(phone: string): Promise<Trust | null> {
  let p = memo.get(phone);
  if (!p) {
    p = checkAllCourierFraud(phone).then(summariseTrust).catch(() => null);
    memo.set(phone, p);
  }
  return p;
}

/** The line under the customer's phone in the orders list. */
export function TrustBadge({ trust }: { trust: Trust | null | undefined }) {
  if (trust === undefined) return <span className="mt-1 block text-[11px] text-muted-foreground">ট্রাস্ট যাচাই…</span>;
  if (trust === null) return <span className="mt-1 block text-[11px] text-muted-foreground">ট্রাস্ট: কুরিয়ার API নেই</span>;
  const pathao = trust.pathao ? PATHAO[trust.pathao]?.label ?? trust.pathao : '';
  const main = trust.rate !== null ? `${trust.rate}%` : trust.total === 0 && !pathao ? 'নতুন' : '';
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
      <span className={`rounded-full px-2 py-0.5 font-medium ${TONE[trustTone(trust)]}`}
        title={`Steadfast: ${trust.total}টি পার্সেলের ${trust.delivered}টি ডেলিভারি${pathao ? ` · Pathao: ${pathao}` : ''}`}>
        ট্রাস্ট {main}{main && pathao ? ' · ' : ''}{pathao}
      </span>
      {trust.total > 0 && <span className="tabular-nums text-muted-foreground">{trust.delivered}/{trust.total}</span>}
    </span>
  );
}
