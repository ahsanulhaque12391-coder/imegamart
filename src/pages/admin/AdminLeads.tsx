import { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { authFetch } from '@/lib/apiFetch';
import { Button } from '@/components/ui/button';

const API = '/api/admin/leads.php';

interface LeadItem { name: string; variant: string; quantity: number; price: number | null; note: string }
interface LeadRow {
  leadRef: string; name: string; phone: string; state: string; followUp: string; source: string;
  items: LeadItem[]; estSubtotal: number; lastActivity: string; createdAt: string;
  orderId: string | null; orderStatus: { status: string; payment: string } | null; possibleOrderId: string | null;
  note: string; closedReason: string;
  notification: { total: number; sent: number; pending: number; failed: number; unknown: number; cancelled: number; edited: number } | null;
}
interface LeadList {
  rows: LeadRow[]; total: number; page: number; perPage: number;
  stateCounts: Record<string, number>; permissions: { edit: boolean; delete: boolean };
  settings: { idleMinutes: number; retentionDays: number };
}

const STATE_LABELS: Record<string, string> = {
  active: 'সক্রিয় ড্রাফট', lead_eligible: 'লিড (অর্ডার হয়নি)', checkout_submitted: 'যাচাইয়ে জমা',
  awaiting_confirmation: 'নিশ্চিতকরণের অপেক্ষায়', awaiting_payment: 'পেমেন্টের অপেক্ষায়',
  converted: 'রূপান্তরিত', discarded: 'বাতিল', expired: 'মেয়াদোত্তীর্ণ',
};
const FOLLOW_UP_LABELS: Record<string, string> = { new: 'নতুন', contacted: 'যোগাযোগ করা হয়েছে', not_interested: 'আগ্রহী নয়' };
const RANGES: { value: string; label: string }[] = [
  { value: '', label: 'সব সময়' }, { value: 'today', label: 'আজ' }, { value: 'yesterday', label: 'গতকাল' },
  { value: 'last7', label: 'শেষ ৭ দিন' }, { value: 'last30', label: 'শেষ ৩০ দিন' }, { value: 'this_month', label: 'এই মাস' },
];

function notificationLabel(n: LeadRow['notification']): string {
  if (!n || n.total === 0) return 'পাঠানো হয়নি';
  const parts = [`${n.sent}/${n.total} পাঠানো`];
  if (n.pending) parts.push(`${n.pending} অপেক্ষমাণ`);
  if (n.failed) parts.push(`${n.failed} ব্যর্থ`);
  if (n.unknown) parts.push(`${n.unknown} অনিশ্চিত`);
  if (n.cancelled) parts.push(`${n.cancelled} বাতিল`);
  if (n.edited) parts.push(`${n.edited} আপডেট`);
  return parts.join(', ');
}

export default function AdminLeads() {
  const [list, setList] = useState<LeadList | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [range, setRange] = useState('');
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), perPage: '25', q, state, followUp, range });
      const res = await authFetch(`${API}?${params}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'লোড করা যায়নি');
      setList(json.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'লোড করা যায়নি');
    } finally {
      setLoading(false);
    }
  }, [page, q, state, followUp, range]);

  useEffect(() => { void load(); }, [load]);

  const post = async (body: Record<string, unknown>, okText: string) => {
    const res = await authFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (json.success) { toast.success(okText); void load(); } else toast.error(json.error || 'ব্যর্থ হয়েছে');
  };

  const totalPages = list ? Math.max(1, Math.ceil(list.total / list.perPage)) : 1;

  return (
    <>
      <Helmet><title>Leads | Admin</title></Helmet>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold">চেকআউট লিড</h1>
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()} disabled={loading} aria-label="রিফ্রেশ">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          শুধু যে গ্রাহকরা চেকআউটে সাহায্যের অনুমতি দিয়েছেন তাদের ড্রাফট। {list ? `${list.settings.idleMinutes} মিনিট` : '১৫ মিনিট'} নিষ্ক্রিয় থাকলে লিড হয় —
          এটি একটি পরিচালনাগত সীমা, গ্রাহক আর ফিরবেন না তার প্রমাণ নয়। এখান থেকে কোনো অর্ডার নিশ্চিত বা পেমেন্ট চিহ্নিত করা যায় না।
        </p>

        <div className="flex flex-wrap gap-2">
          {['', ...Object.keys(STATE_LABELS)].map((s) => (
            <button key={s || 'all'} type="button" onClick={() => { setState(s); setPage(1); }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${state === s ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}>
              {s ? STATE_LABELS[s] : 'সব'}{s && list ? ` (${list.stateCounts[s] ?? 0})` : ''}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="লিড, নাম, মোবাইল বা অর্ডার খুঁজুন"
            aria-label="লিড খুঁজুন" className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" />
          <select value={followUp} onChange={(e) => { setFollowUp(e.target.value); setPage(1); }} aria-label="ফলো-আপ" className="rounded-lg border px-3 py-2 text-sm">
            <option value="">সব ফলো-আপ</option>
            {Object.entries(FOLLOW_UP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={range} onChange={(e) => { setRange(e.target.value); setPage(1); }} aria-label="তারিখ (ঢাকা সময়)" className="rounded-lg border px-3 py-2 text-sm">
            {RANGES.map((r) => <option key={r.value || 'all'} value={r.value}>{r.label}</option>)}
          </select>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-secondary/60 text-left">
              <tr>
                <th className="p-2">লিড</th><th className="p-2">গ্রাহক</th><th className="p-2">পণ্য</th><th className="p-2">অবস্থা</th>
                <th className="p-2">সর্বশেষ কার্যক্রম (ঢাকা)</th><th className="p-2">Telegram</th><th className="p-2">অর্ডার</th><th className="p-2">ফলো-আপ ও নোট</th>
              </tr>
            </thead>
            <tbody>
              {list?.rows.map((r) => (
                <tr key={r.leadRef} className="border-t align-top">
                  <td className="p-2 font-mono text-xs">{r.leadRef}<div className="text-muted-foreground">{r.source === 'buy_now' ? 'Buy Now' : 'কার্ট'}</div></td>
                  <td className="p-2">{r.name || '—'}<div className="tabular-nums text-muted-foreground">{r.phone || '—'}</div></td>
                  <td className="p-2">
                    <ul className="space-y-0.5">
                      {r.items.map((i, idx) => (
                        <li key={idx}>{i.name}{i.variant ? ` (${i.variant})` : ''} × {i.quantity}{i.note ? <span className="text-destructive"> — {i.note}</span> : null}</li>
                      ))}
                    </ul>
                    <div className="mt-1 text-muted-foreground">আনুমানিক: ৳{r.estSubtotal.toLocaleString('en-US')} (ডেলিভারি/ছাড় বাদে)</div>
                  </td>
                  <td className="p-2">{STATE_LABELS[r.state] ?? r.state}{r.closedReason ? <div className="text-xs text-muted-foreground">{r.closedReason}</div> : null}</td>
                  <td className="p-2 tabular-nums">{r.lastActivity || '—'}</td>
                  <td className="p-2">{notificationLabel(r.notification)}</td>
                  <td className="p-2">
                    {r.orderId ? <span className="font-mono text-xs">{r.orderId}{r.orderStatus ? ` — ${r.orderStatus.status}` : ''}</span> : '—'}
                    {r.possibleOrderId && !r.orderId ? <div className="text-xs text-warning">একই নম্বরে অর্ডার {r.possibleOrderId}? যাচাই করুন</div> : null}
                  </td>
                  <td className="space-y-1.5 p-2">
                    <select value={r.followUp} disabled={!list.permissions.edit} aria-label={`${r.leadRef} ফলো-আপ`}
                      onChange={(e) => void post({ action: 'follow_up', leadRef: r.leadRef, followUp: e.target.value }, 'ফলো-আপ আপডেট হয়েছে')}
                      className="w-full rounded border px-2 py-1">
                      {Object.entries(FOLLOW_UP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    {list.permissions.edit && (
                      <div className="flex gap-1">
                        <input value={notes[r.leadRef] ?? r.note} onChange={(e) => setNotes((n) => ({ ...n, [r.leadRef]: e.target.value }))}
                          aria-label={`${r.leadRef} নোট`} placeholder="নোট" maxLength={1000} className="min-w-0 flex-1 rounded border px-2 py-1" />
                        <Button size="sm" variant="outline" onClick={() => void post({ action: 'note', leadRef: r.leadRef, note: notes[r.leadRef] ?? r.note }, 'নোট সংরক্ষিত')}>সেভ</Button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {list.permissions.edit && ['active', 'lead_eligible'].includes(r.state) && (
                        <Button size="sm" variant="outline" onClick={() => void post({ action: 'discard', leadRef: r.leadRef }, 'লিড বাতিল হয়েছে')}>বাতিল</Button>
                      )}
                      {list.permissions.delete && (confirmDelete === r.leadRef ? (
                        <>
                          <Button size="sm" variant="destructive" onClick={() => { setConfirmDelete(''); void post({ action: 'delete', leadRef: r.leadRef, deleteTelegram: true }, 'লিড মুছে ফেলা হয়েছে'); }}>নিশ্চিত — মুছুন</Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmDelete('')}>না</Button>
                        </>
                      ) : (
                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(r.leadRef)}>মুছুন</Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
              {list && list.rows.length === 0 && <tr><td className="p-4 text-center text-muted-foreground" colSpan={8}>কোনো লিড নেই।</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          মুছলে স্থানীয় রেকর্ড মুছে যায় এবং অপেক্ষমাণ Telegram বার্তা বাতিল হয়; ইতিমধ্যে পাঠানো বার্তা মূল বট দিয়ে মোছার চেষ্টা করা হয়, তবে Telegram সবসময় তা অনুমতি দেয় না।
        </p>

        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">মোট {list?.total ?? 0}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>আগের</Button>
            <span className="self-center text-sm">{page} / {totalPages}</span>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>পরের</Button>
          </div>
        </div>
      </div>
    </>
  );
}
