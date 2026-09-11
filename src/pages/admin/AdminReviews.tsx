import { useState, useEffect } from 'react';
import { Star, CheckCircle, XCircle, Trash2, Clock, Loader2, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { authFetch } from '@/lib/apiFetch';

const API_BASE = '/api';

interface ReviewItem {
  id: number;
  product_id: string;
  customer_name: string;
  email: string;
  rating: number;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  is_verified: boolean;
  created_at: string;
}

export default function AdminReviews() {
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [actionLoading, setActionLoading] = useState<number | null>(null);

  const fetchReviews = async () => {
    try {
      const res = await authFetch(`${API_BASE}/reviews.php`);
      const data = await res.json();
      setReviews(Array.isArray(data) ? data : []);
    } catch {
      toast.error('রিভিউ লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchReviews(); }, []);

  const updateStatus = async (id: number, status: 'approved' | 'rejected') => {
    setActionLoading(id);
    try {
      await authFetch(`${API_BASE}/reviews.php`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      });
      setReviews(prev => prev.map(r => r.id === id ? { ...r, status } : r));
      toast.success(status === 'approved' ? 'রিভিউ অনুমোদিত হয়েছে' : 'রিভিউ প্রত্যাখ্যান হয়েছে');
    } catch {
      toast.error('আপডেট করতে সমস্যা হয়েছে');
    } finally {
      setActionLoading(null);
    }
  };

  const deleteReview = async (id: number) => {
    if (!confirm('এই রিভিউটি মুছে ফেলতে চান?')) return;
    setActionLoading(id);
    try {
      await authFetch(`${API_BASE}/reviews.php?id=${id}`, {
        method: 'DELETE',
      });
      setReviews(prev => prev.filter(r => r.id !== id));
      toast.success('রিভিউ মুছে ফেলা হয়েছে');
    } catch {
      toast.error('মুছতে সমস্যা হয়েছে');
    } finally {
      setActionLoading(null);
    }
  };

  const filtered = filter === 'all' ? reviews : reviews.filter(r => r.status === filter);
  const pendingCount = reviews.filter(r => r.status === 'pending').length;
  const approvedCount = reviews.filter(r => r.status === 'approved').length;
  const rejectedCount = reviews.filter(r => r.status === 'rejected').length;

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      pending: 'bg-amber-100 text-amber-700',
      approved: 'bg-emerald-100 text-emerald-700',
      rejected: 'bg-red-100 text-red-700',
    };
    const labels: Record<string, string> = { pending: 'পেন্ডিং', approved: 'অনুমোদিত', rejected: 'প্রত্যাখ্যাত' };
    return <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${map[status] || ''}`}>{labels[status] || status}</span>;
  };

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="!text-xl !mb-1 font-heading font-bold flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-primary" /> রিভিউ ম্যানেজমেন্ট
          </h1>
          <p className="text-sm text-muted-foreground">কাস্টমার রিভিউ অনুমোদন ও পরিচালনা</p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'মোট রিভিউ', count: reviews.length, color: 'bg-primary/10 text-primary' },
          { label: 'পেন্ডিং', count: pendingCount, color: 'bg-amber-100 text-amber-700' },
          { label: 'অনুমোদিত', count: approvedCount, color: 'bg-emerald-100 text-emerald-700' },
          { label: 'প্রত্যাখ্যাত', count: rejectedCount, color: 'bg-red-100 text-red-700' },
        ].map(s => (
          <div key={s.label} className="bg-card border rounded-xl p-3.5 text-center">
            <p className="text-2xl font-heading font-bold">{s.count}</p>
            <p className={`text-xs font-medium mt-1 inline-block px-2 py-0.5 rounded-full ${s.color}`}>{s.label}</p>
          </div>
        ))}
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 overflow-x-auto">
        {(['all', 'pending', 'approved', 'rejected'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all ${filter === f ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-secondary border-border'}`}>
            {f === 'all' ? `সব (${reviews.length})` : f === 'pending' ? `পেন্ডিং (${pendingCount})` : f === 'approved' ? `অনুমোদিত (${approvedCount})` : `প্রত্যাখ্যাত (${rejectedCount})`}
          </button>
        ))}
      </div>

      {/* Reviews list */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">কোনো রিভিউ নেই</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(r => (
            <div key={r.id} className="bg-card border rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <span className="text-sm font-bold text-primary">{r.customer_name?.charAt(0)?.toUpperCase()}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{r.customer_name}</p>
                    <p className="text-xs text-muted-foreground truncate">{r.email}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {statusBadge(r.status)}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map(i => (
                    <Star key={i} className={`w-3.5 h-3.5 ${i <= r.rating ? 'fill-accent text-accent' : 'text-border'}`} />
                  ))}
                </div>
                <span className="text-xs text-muted-foreground">
                  {new Date(r.created_at).toLocaleDateString('bn-BD')}
                </span>
                {r.is_verified && <span className="text-[10px] text-emerald-600 flex items-center gap-0.5"><CheckCircle className="w-3 h-3" /> ভেরিফাইড</span>}
              </div>

              <p className="text-sm text-foreground/80 leading-relaxed">{r.comment}</p>

              <div className="flex items-center gap-2 pt-1">
                {r.status === 'pending' && (
                  <>
                    <Button size="sm" variant="default" className="h-8 text-xs gap-1.5"
                      disabled={actionLoading === r.id} onClick={() => updateStatus(r.id, 'approved')}>
                      {actionLoading === r.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />} অনুমোদন
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10"
                      disabled={actionLoading === r.id} onClick={() => updateStatus(r.id, 'rejected')}>
                      <XCircle className="w-3.5 h-3.5" /> প্রত্যাখ্যান
                    </Button>
                  </>
                )}
                {r.status === 'approved' && (
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5"
                    disabled={actionLoading === r.id} onClick={() => updateStatus(r.id, 'rejected')}>
                    <XCircle className="w-3.5 h-3.5" /> প্রত্যাখ্যান করুন
                  </Button>
                )}
                {r.status === 'rejected' && (
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5"
                    disabled={actionLoading === r.id} onClick={() => updateStatus(r.id, 'approved')}>
                    <CheckCircle className="w-3.5 h-3.5" /> অনুমোদন করুন
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-8 text-xs gap-1.5 text-destructive hover:text-destructive ml-auto"
                  disabled={actionLoading === r.id} onClick={() => deleteReview(r.id)}>
                  <Trash2 className="w-3.5 h-3.5" /> মুছুন
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
