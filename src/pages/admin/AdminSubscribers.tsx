import { useState, useEffect } from 'react';
import { Mail, Trash2, Loader2, Users, UserCheck, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { authFetch } from '@/lib/apiFetch';
import { toCsv, saveBlob } from '@/lib/csv';

const API_BASE = '/api';

interface Subscriber {
  id: number;
  email: string;
  is_active: boolean;
  created_at: string;
}

export default function AdminSubscribers() {
  const [subs, setSubs] = useState<Subscriber[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await authFetch(`${API_BASE}/subscribers.php`);
      const data = await res.json();
      setSubs(Array.isArray(data) ? data : []);
    } catch { toast.error('Could not load subscribers'); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const deleteSub = async (id: number) => {
    if (!confirm('Delete this subscriber?')) return;
    try {
      await authFetch(`${API_BASE}/subscribers.php?id=${id}`, { method: 'DELETE' });
      setSubs(p => p.filter(s => s.id !== id));
      toast.success('Deleted');
    } catch { toast.error('Could not delete'); }
  };

  // Emails arrive from a public signup form, so every cell goes through the
  // formula-safe encoder rather than being joined raw.
  const exportCsv = () => {
    const csv = toCsv(['Email', 'Date'], subs.map(s => [s.email, new Date(s.created_at).toLocaleDateString()]));
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'subscribers.csv');
  };

  if (loading) return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="!text-xl !mb-1 font-heading font-bold flex items-center gap-2"><Mail className="w-5 h-5 text-primary" /> Subscribers</h1>
          <p className="text-sm text-muted-foreground">Newsletter subscribers</p>
        </div>
        {subs.length > 0 && (
          <Button size="sm" variant="outline" onClick={exportCsv} className="gap-1.5"><Download className="w-3.5 h-3.5" /> CSV Export</Button>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="bg-card border rounded-xl p-3.5 text-center">
          <p className="text-2xl font-heading font-bold">{subs.length}</p>
          <p className="text-xs font-medium mt-1 text-muted-foreground flex items-center justify-center gap-1"><Users className="w-3 h-3" /> Total</p>
        </div>
        <div className="bg-card border rounded-xl p-3.5 text-center">
          <p className="text-2xl font-heading font-bold text-emerald-600">{subs.filter(s => s.is_active).length}</p>
          <p className="text-xs font-medium mt-1 text-muted-foreground flex items-center justify-center gap-1"><UserCheck className="w-3 h-3" /> Active</p>
        </div>
        <div className="bg-card border rounded-xl p-3.5 text-center">
          <p className="text-2xl font-heading font-bold text-primary">
            {subs.filter(s => {
              const d = new Date(s.created_at);
              const now = new Date();
              return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
            }).length}
          </p>
          <p className="text-xs font-medium mt-1 text-muted-foreground">This month</p>
        </div>
      </div>

      {subs.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Mail className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">No subscribers yet</p>
        </div>
      ) : (
        <div className="bg-card border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-secondary/30">
                <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">#</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Email</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Date</th>
                <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Actions</th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s, i) => (
                <tr key={s.id} className="border-b last:border-0 hover:bg-secondary/20">
                  <td className="px-4 py-2.5 text-muted-foreground">{i + 1}</td>
                  <td className="px-4 py-2.5 font-medium">{s.email}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{new Date(s.created_at).toLocaleDateString('bn-BD')}</td>
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={() => deleteSub(s.id)} aria-label={`${s.email} Delete`} className="p-1.5 rounded hover:bg-destructive/10 text-destructive"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
