import { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, CheckCircle2, Download, FileArchive, HardDrive, Plus, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { authFetch } from '@/lib/apiFetch';
import { adminLogout } from '@/lib/adminAuth';
import ConfirmDialog, { type ConfirmRequest } from '@/components/admin/ConfirmDialog';

const API = '/api/admin/backup.php';
/** Making or restoring a backup may take far longer than an ordinary request. */
const LONG_MS = 10 * 60_000;

interface Backup {
  filename: string;
  size: number;
  created: string;
  kind: 'manual' | 'auto' | 'before-restore';
  /** Null for the older JSON files, which do not say what is inside. */
  orders: number | null;
  products: number | null;
}

interface DailyState {
  lastAuto: string | null;
  lastError: { at: string; error: string } | null;
}

const KIND_LABEL: Record<Backup['kind'], string> = { auto: 'Daily', manual: 'Manual', 'before-restore': 'Before a restore' };

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fileSize = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const isRestorable = (filename: string) => /\.(jsonl\.gz|json)$/.test(filename);
/** A day plus two hours, so a slow night does not raise a false alarm. */
const isRecent = (iso: string) => Date.now() - new Date(iso).getTime() < 26 * 3600_000;

/** Send a request and return its data; the server's own reason becomes the error. */
async function send<T>(init?: RequestInit, query = ''): Promise<T> {
  const res = await authFetch(API + query, init, init?.method === 'POST' ? LONG_MS : undefined);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) throw new Error(data?.error || 'The server did not answer. Please try again.');
  return data as T;
}
const post = <T,>(body: object) => send<T>({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function DailyStatus({ daily }: { daily: DailyState }) {
  const ok = daily.lastAuto !== null && isRecent(daily.lastAuto) && !daily.lastError;
  const Icon = ok ? CheckCircle2 : AlertTriangle;
  return (
    <div role="status" className={`flex gap-3 rounded-lg border p-4 text-sm ${ok ? 'border-success/40 bg-success/5' : 'border-destructive/40 bg-destructive/5'}`}>
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${ok ? 'text-success' : 'text-destructive'}`} aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold">
          {ok ? 'The daily backup is running' : daily.lastAuto ? 'The daily backup has stopped' : 'The daily backup is not running yet'}
        </p>
        <p className="text-muted-foreground">
          {daily.lastAuto ? `Last one: ${when(daily.lastAuto)}. ` : ''}It runs every night at 3 AM and each file is kept for 14 days.
        </p>
        {daily.lastError && <p className="text-destructive">Last try failed on {when(daily.lastError.at)}: {daily.lastError.error}</p>}
      </div>
    </div>
  );
}

export default function AdminBackups() {
  const [backups, setBackups] = useState<Backup[]>([]);
  const [daily, setDaily] = useState<DailyState | null>(null);
  const [loading, setLoading] = useState(true);
  /** What is running right now: 'create', 'restore' or the file being deleted. */
  const [busy, setBusy] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await send<{ backups: Backup[]; daily: DailyState }>();
      setBackups(data.backups);
      setDaily(data.daily);
    } catch (e) {
      toast({ title: 'Backups could not be loaded', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (name: string, failed: string, action: () => Promise<void>) => {
    setBusy(name);
    try {
      await action();
    } catch (e) {
      toast({ title: failed, description: (e as Error).message, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const create = () => run('create', 'The backup failed', async () => {
    const made = await post<{ bytes: number; rows: number }>({ action: 'create' });
    toast({ title: 'Backup made', description: `${made.rows.toLocaleString('en-IN')} rows, ${fileSize(made.bytes)}` });
    await load();
  });

  const restore = (source: Backup | File) => setConfirmReq({
    title: `Replace all shop data with ${source instanceof File ? source.name : `the backup of ${when(source.created)}`}?`,
    body: 'Orders placed after that backup disappear from the shop. A safety copy of the current data is saved first, so you can go back. Everyone, including you, has to sign in again.',
    confirmLabel: 'Restore', destructive: true,
    onConfirm: () => void run('restore', 'The restore did not happen', async () => {
      let done: { rows: number; untouched: string[] };
      if (source instanceof File) {
        const body = new FormData();
        body.append('action', 'restore');
        body.append('backup', source);
        done = await send({ method: 'POST', body });
      } else {
        done = await post({ action: 'restore', file: source.filename });
      }
      toast({
        title: 'Backup restored. Please sign in again.',
        description: `${done.rows.toLocaleString('en-IN')} rows are back.${done.untouched.length ? ` Not in this older file, so left as they were: ${done.untouched.join(', ')}.` : ''}`,
      });
      await adminLogout(); // the restore ended every session; this shows the sign-in form
    }),
  });

  const remove = (b: Backup) => setConfirmReq({
    title: `Delete the backup of ${when(b.created)}?`, body: 'This cannot be undone.', confirmLabel: 'Delete', destructive: true,
    onConfirm: () => void run(b.filename, 'The backup was not deleted', async () => {
      await send({ method: 'DELETE' }, `?file=${encodeURIComponent(b.filename)}`);
      await load();
    }),
  });

  return (
    <>
      <Helmet><title>Backups | Admin</title></Helmet>
      <ConfirmDialog request={confirmReq} onClose={() => setConfirmReq(null)} />

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-2 !text-xl font-heading font-bold">
            <HardDrive className="h-5 w-5 text-primary" aria-hidden="true" /> Backups
          </h1>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`mr-1 h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
            </Button>
            <Button size="sm" onClick={() => void create()} disabled={busy !== null}>
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" /> {busy === 'create' ? 'Backing up…' : 'Back up now'}
            </Button>
          </div>
        </div>

        {daily && <DailyStatus daily={daily} />}

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Saved backups ({backups.length})</CardTitle>
            <p className="text-xs text-muted-foreground">
              A backup holds every order, product, customer and setting. Product photos are not in it. These files are on the
              shop's own server, so download one from time to time and keep it somewhere safe: it contains customer details.
            </p>
          </CardHeader>
          <CardContent>
            {backups.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {loading ? 'Loading…' : <><FileArchive className="mx-auto mb-2 h-10 w-10 text-muted-foreground/30" aria-hidden="true" />No backups yet.</>}
              </div>
            ) : (
              <ul className="space-y-2">
                {backups.map((b) => (
                  <li key={b.filename} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-secondary/20 p-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {when(b.created)} <Badge variant="outline" className="text-[10px]">{KIND_LABEL[b.kind]}</Badge>
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {b.orders !== null && `${b.orders.toLocaleString('en-IN')} orders · ${(b.products ?? 0).toLocaleString('en-IN')} products · `}{fileSize(b.size)}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button variant="outline" size="sm" asChild>
                        <a href={`${API}?download=${encodeURIComponent(b.filename)}`} download><Download className="mr-1 h-4 w-4" aria-hidden="true" />Download</a>
                      </Button>
                      {isRestorable(b.filename) && (
                        <Button variant="outline" size="sm" onClick={() => restore(b)} disabled={busy !== null}>
                          <RotateCcw className="mr-1 h-4 w-4" aria-hidden="true" />Restore
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-9 w-9 text-destructive hover:text-destructive" onClick={() => remove(b)}
                        disabled={busy !== null} aria-label={`Delete the backup of ${when(b.created)}`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Restore from a downloaded file</CardTitle>
            <p className="text-xs text-muted-foreground">The file is checked first. If anything is wrong with it, nothing in the shop changes.</p>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <input type="file" accept=".gz,.json" aria-label="Backup file to restore" className="block text-sm"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)} />
            <Button variant="outline" onClick={() => uploadFile && restore(uploadFile)} disabled={!uploadFile || busy !== null}>
              <Upload className="mr-1 h-4 w-4" aria-hidden="true" /> {busy === 'restore' ? 'Restoring…' : 'Restore this file'}
            </Button>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
