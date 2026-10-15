import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getAdminRoutes } from '@/lib/adminPath';
import { getErrorMessage } from '@/lib/errors';
import { listOrders, RANGE_PRESETS, DATE_BASES, type OrderList } from './orders/ordersApi';

const taka = (n: number) => `৳${Number(n || 0).toLocaleString('en-IN')}`;

/** Filters this page understands; the same names as the orders page, so a link carries them across. */
const FILTER_KEYS = ['range', 'from', 'to', 'dateBasis', 'paymentMethod'] as const;

/**
 * The shop's money in one place: what was ordered, what was actually paid,
 * what COD is still out with couriers, what reached the shop, and the gross
 * profit on the goods. Every figure is computed by orders-manage.php over the
 * whole filtered set — the same numbers the orders page and its CSV use.
 */
export default function AdminMoney() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<OrderList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const range = params.get('range') || 'this_month';
  const basis = params.get('dateBasis') || 'placed';

  const setFilter = (patch: Record<string, string | null>) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      return next;
    }, { replace: true });
  };

  const query = useMemo(() => {
    const q = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = params.get(key);
      if (value) q.set(key, value);
    }
    if (!q.has('range')) q.set('range', range);
    if (q.get('range') === 'all') q.delete('range');
    // Only the totals are wanted; one row keeps the response small.
    q.set('perPage', '1');
    return q;
  }, [params, range]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    listOrders(query)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(getErrorMessage(err) || 'হিসাব লোড করা যায়নি।'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, reload]);

  const ordersLink = useMemo(() => {
    const q = new URLSearchParams(query);
    q.delete('perPage');
    const s = q.toString();
    return `${getAdminRoutes().orders}${s ? `?${s}` : ''}`;
  }, [query]);

  const s = data?.summary;
  const profit = data?.profit;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-heading font-bold">টাকার হিসাব</h2>
        <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)} disabled={loading}>
          <RefreshCw className={`mr-1 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> রিফ্রেশ
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <select aria-label="সময়সীমা" value={range}
          onChange={(e) => setFilter({ range: e.target.value, ...(e.target.value !== 'custom' ? { from: null, to: null } : {}) })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          {RANGE_PRESETS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        <select aria-label="কোন তারিখ ধরে" value={basis} onChange={(e) => setFilter({ dateBasis: e.target.value === 'placed' ? null : e.target.value })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          {DATE_BASES.map((b) => <option key={b.value} value={b.value}>তারিখ: {b.label}</option>)}
        </select>
        <select aria-label="পেমেন্ট পদ্ধতি" value={params.get('paymentMethod') ?? ''} onChange={(e) => setFilter({ paymentMethod: e.target.value || null })}
          className="rounded-lg border bg-background px-3 py-2 text-sm">
          <option value="">সব পেমেন্ট পদ্ধতি</option>
          <option value="cod">ক্যাশ অন ডেলিভারি</option>
          <option value="bkash">bKash</option>
          <option value="nagad">Nagad</option>
          <option value="rocket">Rocket</option>
          <option value="upay">upay</option>
        </select>
        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
            <label className="text-sm" htmlFor="money-from">থেকে</label>
            <input id="money-from" type="date" value={params.get('from') ?? ''} onChange={(e) => setFilter({ from: e.target.value || null })}
              className="rounded-lg border bg-background px-3 py-2 text-sm" />
            <label className="text-sm" htmlFor="money-to">পর্যন্ত (সহ)</label>
            <input id="money-to" type="date" value={params.get('to') ?? ''} onChange={(e) => setFilter({ to: e.target.value || null })}
              className="rounded-lg border bg-background px-3 py-2 text-sm" />
          </div>
        )}
      </div>

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {error} <Button size="sm" variant="outline" className="ml-2" onClick={() => setReload((n) => n + 1)}>আবার চেষ্টা করুন</Button>
        </div>
      ) : !data ? (
        <div className="py-12 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" aria-label="লোড হচ্ছে" /></div>
      ) : (
        <div className={`space-y-4 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          <p className="text-xs text-muted-foreground">
            {data.range.label} · {s!.orderCount}টি অর্ডার · সময়: Asia/Dhaka ·{' '}
            <Link to={ordersLink} className="font-medium text-primary hover:underline">এই অর্ডারগুলো দেখুন</Link>
          </p>

          <section aria-labelledby="money-flow" className="rounded-xl border bg-card p-3">
            <h3 id="money-flow" className="mb-2 text-sm font-semibold">টাকা কোথায়</h3>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {[
                ['মোট অর্ডার মূল্য', taka(s!.placedValue), 'সব অর্ডারের মোট, বাতিলসহ'],
                ['পরিশোধিত', taka(s!.paidValue), 'যে অর্ডারের টাকা পাওয়া গেছে'],
                ['বাকি COD (আয় নয়)', taka(s!.pendingCod), 'কুরিয়ারের হাতে বা এখনও তোলা হয়নি'],
                ['দোকানে জমা (COD)', taka(s!.settledToMerchant), 'কুরিয়ার থেকে আসলেই এসেছে'],
                ['ফেরত দেওয়া', taka(s!.refundedValue), 'রিফান্ড করা অর্ডার'],
              ].map(([label, value, hint]) => (
                <div key={label}>
                  <dt className="text-[11px] text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-bold tabular-nums">{value}</dd>
                  <dd className="text-[11px] leading-snug text-muted-foreground">{hint}</dd>
                </div>
              ))}
            </dl>
          </section>

          {profit?.available ? (
            <section aria-labelledby="money-profit" className="rounded-xl border bg-card p-3">
              <h3 id="money-profit" className="mb-2 text-sm font-semibold">লাভ</h3>
              <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {[
                  ['পণ্যের বিক্রি (ছাড় বাদে)', taka(profit.goodsRevenue)],
                  ['পণ্যের ক্রয়মূল্য', taka(profit.goodsCost)],
                  ['মোট লাভ', taka(profit.grossProfit)],
                ].map(([label, value], i) => (
                  <div key={label}>
                    <dt className="text-[11px] text-muted-foreground">{label}</dt>
                    <dd className={`text-lg font-bold tabular-nums ${i === 2 ? (profit.grossProfit >= 0 ? 'text-success' : 'text-destructive') : ''}`}>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
                {profit.ordersCosted}টি অর্ডারের হিসাব। ডেলিভারি চার্জ ধরা হয়নি — কুরিয়ার কত নেয় তা
                সাইটে রাখা হয় না, তাই ধরলে লাভটা বানানো হতো। বাতিল ও ফেরত অর্ডার বাদ।
              </p>
              {profit.ordersMissingCost > 0 && (
                <p className="mt-1.5 flex items-start gap-1.5 text-[11px] font-medium leading-snug text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {profit.ordersMissingCost}টি অর্ডার এই হিসাবের বাইরে — ওগুলোর কোনো পণ্যের ক্রয়মূল্য বসানো নেই।
                  Products-এ ক্রয়মূল্য দিলে পরের অর্ডারগুলো হিসাবে আসবে।
                </p>
              )}
            </section>
          ) : (
            <p className="rounded-lg border bg-secondary/20 p-3 text-xs text-muted-foreground">
              লাভের হিসাব এখনও পাওয়া যাচ্ছে না — Database পেজ থেকে ডেটাবেস আপডেট করলে চালু হবে।
            </p>
          )}
        </div>
      )}
    </div>
  );
}
