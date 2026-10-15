import { useState, useEffect, useMemo } from 'react';
import { Helmet } from 'react-helmet-async';
import { CreditCard, Search, RefreshCw, CheckCircle, XCircle, Clock, AlertTriangle, Loader2, Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { authFetch } from '@/lib/apiFetch';

interface Transaction {
  id: number;
  order_id: string;
  payment_method: string;
  payment_id: string;
  trx_id: string;
  amount: number;
  payer_reference: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface Summary {
  [status: string]: { count: number; total: number };
}

const STATUS_CONFIG: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; icon: typeof CheckCircle }> = {
  completed: { label: 'Completed', variant: 'default', icon: CheckCircle },
  initiated: { label: 'Initiated', variant: 'secondary', icon: Clock },
  failed: { label: 'Failed', variant: 'destructive', icon: XCircle },
  cancelled: { label: 'Cancelled', variant: 'outline', icon: Ban },
  amount_mismatch: { label: 'Amount Mismatch', variant: 'destructive', icon: AlertTriangle },
};

export default function AdminPayments() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<Summary>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      params.set('page', String(page));
      params.set('limit', '50');

      const res = await authFetch(`/api/bkash/transactions.php?${params}`);
      const data = await res.json();
      if (data.success) {
        setTransactions(data.data || []);
        setTotal(data.total || 0);
        setSummary(data.summary || {});
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchTransactions(); }, [statusFilter, page]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchTransactions();
  };

  const totalPages = Math.ceil(total / 50);

  const summaryCards = useMemo(() => {
    const allCount = Object.values(summary).reduce((a, b) => a + b.count, 0);
    const allTotal = Object.values(summary).reduce((a, b) => a + b.total, 0);
    return [
      { label: 'All', count: allCount, total: allTotal, status: 'all', color: 'bg-primary/10 text-primary' },
      { label: 'Completed', count: summary.completed?.count || 0, total: summary.completed?.total || 0, status: 'completed', color: 'bg-success/10 text-success' },
      { label: 'Initiated', count: summary.initiated?.count || 0, total: summary.initiated?.total || 0, status: 'initiated', color: 'bg-warning/10 text-warning' },
      { label: 'Failed', count: summary.failed?.count || 0, total: summary.failed?.total || 0, status: 'failed', color: 'bg-destructive/10 text-destructive' },
    ];
  }, [summary]);

  const formatDate = (d: string) => {
    try {
      return new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return d; }
  };

  return (
    <>
      <Helmet><title>Payment Transactions — Admin</title></Helmet>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-heading font-bold">Payment Transactions</h2>
          </div>
          <Button variant="outline" size="sm" onClick={fetchTransactions} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {summaryCards.map(c => (
            <button key={c.status} onClick={() => { setStatusFilter(c.status); setPage(1); }}
              className={`rounded-xl border p-3 text-left transition-all ${statusFilter === c.status ? 'ring-2 ring-primary border-primary' : 'hover:border-primary/30'}`}>
              <p className="text-xs text-muted-foreground">{c.label}</p>
              <p className="text-xl font-heading font-bold">{c.count}</p>
              <p className="text-xs text-muted-foreground">৳{c.total.toLocaleString()}</p>
            </button>
          ))}
        </div>

        {/* Search */}
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              aria-label="Search transactions"
              className="w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary"
              placeholder="Search by Order ID, Payment ID, or TrxID..." />
          </div>
          <Button type="submit" size="sm">Search</Button>
        </form>

        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : transactions.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <CreditCard className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">No transactions found</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block border rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-secondary/50">
                  <tr>
                    <th className="text-left p-3 font-medium">Order ID</th>
                    <th className="text-left p-3 font-medium">Payment ID</th>
                    <th className="text-left p-3 font-medium">TrxID</th>
                    <th className="text-right p-3 font-medium">Amount</th>
                    <th className="text-center p-3 font-medium">Status</th>
                    <th className="text-left p-3 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {transactions.map(t => {
                    const sc = STATUS_CONFIG[t.status] || STATUS_CONFIG.failed;
                    const Icon = sc.icon;
                    return (
                      <tr key={t.id} className="hover:bg-secondary/20">
                        <td className="p-3 font-mono text-xs">{t.order_id}</td>
                        <td className="p-3 font-mono text-xs max-w-[140px] truncate">{t.payment_id || '—'}</td>
                        <td className="p-3 font-mono text-xs">{t.trx_id || '—'}</td>
                        <td className="p-3 text-right font-bold">৳{Number(t.amount).toLocaleString()}</td>
                        <td className="p-3 text-center">
                          <Badge variant={sc.variant} className="gap-1 text-[10px]">
                            <Icon className="w-3 h-3" /> {sc.label}
                          </Badge>
                        </td>
                        <td className="p-3 text-xs text-muted-foreground">{formatDate(t.created_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-2">
              {transactions.map(t => {
                const sc = STATUS_CONFIG[t.status] || STATUS_CONFIG.failed;
                const Icon = sc.icon;
                return (
                  <div key={t.id} className="border rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold">{t.order_id}</span>
                      <Badge variant={sc.variant} className="gap-1 text-[10px]">
                        <Icon className="w-3 h-3" /> {sc.label}
                      </Badge>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Amount</span>
                      <span className="font-bold">৳{Number(t.amount).toLocaleString()}</span>
                    </div>
                    {t.trx_id && (
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">TrxID</span>
                        <span className="font-mono">{t.trx_id}</span>
                      </div>
                    )}
                    <div className="text-[10px] text-muted-foreground">{formatDate(t.created_at)}</div>
                  </div>
                );
              })}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">Page {page} of {totalPages} ({total} transactions)</p>
                <div className="flex gap-1.5">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Prev</Button>
                  <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
