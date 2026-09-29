import { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { HardDrive, Download, Trash2, Plus, RefreshCw, FileArchive, Upload } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/apiFetch';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

interface Backup {
  filename: string;
  size: number;
  sizeFormatted: string;
  created: string;
  type: string;
}

export default function AdminBackups() {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  const fetchBackups = useCallback(async () => {
    try {
      setLoading(true);
      const res = await authFetch('/api/admin/backup.php');
      const data = await res.json();
      if (data.success) setBackups(data.backups || []);
    } catch {
      toast({ title: 'Error', description: 'Failed to load backups', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchBackups(); }, [fetchBackups]);

  const createBackup = async () => {
    setCreating(true);
    try {
      const res = await authFetch('/api/admin/backup.php', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ action: 'create', format: 'json' }) });
      const data = await res.json();
      if (data.success) {
        toast({ title: '✅ Backup Created', description: `${data.filename} (${data.size})` });
        fetchBackups();
      } else {
        toast({ title: 'Error', description: data.error, variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Error', description: 'Backup failed', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const restoreBackup = async () => {
    if (!restoreFile) return;
    if (!confirm(`Restore from ${restoreFile.name}? Current data will be replaced.`)) return;

    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append('backup', restoreFile);
      formData.append('action', 'restore');
      const res = await authFetch('/api/admin/backup.php', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: '✅ Backup Restored', description: `${data.rows || 0} rows restored` });
        setRestoreFile(null);
        fetchBackups();
      } else {
        toast({ title: 'Error', description: data.error || 'Restore failed', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Error', description: 'Restore failed', variant: 'destructive' });
    } finally {
      setRestoring(false);
    }
  };

  const deleteBackup = async (filename: string) => {
    if (!confirm(`Delete ${filename}?`)) return;
    setDeleting(filename);
    try {
      const res = await authFetch(`/api/admin/backup.php?file=${filename}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        toast({ title: '🗑️ Deleted', description: filename });
        setBackups(prev => prev.filter(b => b.filename !== filename));
      }
    } catch {
      toast({ title: 'Error', description: 'Delete failed', variant: 'destructive' });
    } finally {
      setDeleting(null);
    }
  };

  const downloadBackup = (filename: string) => {
    window.open(`/api/admin/backup.php?download=${filename}`, '_blank');
  };

  return (
    <>
      <Helmet><title>Backups | Admin</title></Helmet>

      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="!text-xl font-heading font-bold flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-primary" /> Database Backups
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              Backups are auto-deleted after 14 days. Store important ones externally.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={fetchBackups} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button size="sm" onClick={createBackup} disabled={creating}>
              <Plus className="w-4 h-4 mr-1" />
              {creating ? 'Creating...' : 'Create JSON Backup'}
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Restore JSON Backup</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
              aria-label="রিস্টোর করার ব্যাকআপ ফাইল"
              className="block w-full text-sm"
            />
            <p className="text-xs text-muted-foreground">JSON backup upload করলে products, orders, categories, coupons, settings, admin users/roles আবার restore হবে।</p>
            <Button onClick={restoreBackup} disabled={!restoreFile || restoring}>
              <Upload className="w-4 h-4 mr-1" />
              {restoring ? 'Restoring...' : 'Restore Backup'}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Available Backups ({backups.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="text-center py-8 text-muted-foreground text-sm">Loading...</div>
            ) : backups.length === 0 ? (
              <div className="text-center py-8">
                <FileArchive className="w-10 h-10 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">No backups yet. Create your first backup.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {backups.map(b => (
                  <div key={b.filename} className="flex items-center justify-between p-3 rounded-lg border bg-secondary/20 hover:bg-secondary/40 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileArchive className="w-5 h-5 text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{b.filename}</p>
                        <p className="text-xs text-muted-foreground">
                          {b.sizeFormatted} • {new Date(b.created).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <Badge variant="outline" className="text-[10px]">{b.type.toUpperCase()}</Badge>
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => downloadBackup(b.filename)} aria-label={`${b.filename} ডাউনলোড`}>
                        <Download className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={`${b.filename} মুছুন`} className="h-8 w-8 text-destructive hover:text-destructive"
                        onClick={() => deleteBackup(b.filename)} disabled={deleting === b.filename}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">📋 Cron Job Setup (Auto Daily Backup)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground mb-3">
              Add this cron job in cPanel → Cron Jobs → set to run daily at 3:00 AM:
            </p>
            <code className="block bg-secondary rounded-lg p-3 text-xs font-mono break-all select-all">
              0 3 * * * curl -s -H "Authorization: Bearer YOUR_ADMIN_TOKEN" -X POST https://yourdomain.com/api/admin/backup.php &gt; /dev/null 2&gt;&amp;1
            </code>
            <p className="text-[10px] text-muted-foreground mt-2">
              Replace YOUR_ADMIN_TOKEN with a valid admin token. Backups older than 14 days are auto-deleted.
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
