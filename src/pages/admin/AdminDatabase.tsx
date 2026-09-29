import { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { Database, RefreshCw, Wrench, ShieldCheck, Search, Loader2, ChevronLeft, ChevronRight, Table2 } from 'lucide-react';
import { authFetch } from '@/lib/apiFetch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type TableStatus = 'ok' | 'missing' | 'missing_columns' | 'missing_indexes' | 'extra';
interface TableHealth {
  name: string; expected: boolean; status: TableStatus; rows: number | null; rowsApprox: boolean;
  dataBytes: number; indexBytes: number; engine: string | null; missingColumns: string[]; missingIndexes: string[];
}
interface Health {
  needsRepair: boolean;
  summary: {
    expectedTables: number; presentTables: number; extraTables: number; missingTables: string[];
    missingColumns: string[]; missingIndexes: string[]; totalBytes: number; manifestGenerated: string;
  };
  server: { version: string; database: string; charset: string; collation: string; dbTime: string; phpTime: string; pingMs: number };
  warnings: string[];
  tables: TableHealth[];
}
interface RepairResult { added: string[]; errors: { item: string; error: string }[]; manual: string[]; health: Health }
interface CheckResult { tables: { table: string; ok: boolean; message: string }[]; problems: number }
interface Column { name: string; type: string; masked: boolean; searchable: boolean }
type Row = Record<string, string | number | null>;
interface RowsPage { table: string; columns: Column[]; rows: Row[]; total: number; page: number; perPage: number; totalPages: number; mask: string }
interface SearchResult { term: string; results: { table: string; columns: Column[]; rows: Row[]; more: boolean }[]; skipped: string[]; mask: string }

const API = '/api/admin/database.php';

async function unwrap<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new Error(body?.error || `Request failed (${res.status})`);
  return body.data as T;
}
async function dbGet<T>(params: Record<string, string | number>): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  return unwrap<T>(await authFetch(`${API}?${qs}`));
}
async function dbPost<T>(action: string): Promise<T> {
  return unwrap<T>(await authFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }));
}
const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const STATUS: Record<TableStatus, { label: string; cls: string }> = {
  ok: { label: 'OK', cls: 'bg-emerald-500/10 text-emerald-700 border-emerald-200' },
  missing: { label: 'Missing', cls: 'bg-destructive/10 text-destructive border-destructive/30' },
  missing_columns: { label: 'Missing columns', cls: 'bg-destructive/10 text-destructive border-destructive/30' },
  missing_indexes: { label: 'Missing indexes', cls: 'bg-amber-500/10 text-amber-700 border-amber-200' },
  extra: { label: 'Not in schema', cls: 'bg-secondary text-muted-foreground' },
};

function Cell({ value, mask }: { value: Row[string] | undefined; mask: string }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground/70">NULL</span>;
  if (value === mask) return <span className="italic text-muted-foreground">{mask}</span>;
  const text = String(value);
  return <span className="block max-w-[28rem] truncate" title={text.length > 60 ? text : undefined}>{text}</span>;
}

function RowsTable({ columns, rows, mask, caption }: { columns: Column[]; rows: Row[]; mask: string; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-secondary/60">
          <tr>
            {columns.map((c) => (
              <th key={c.name} scope="col" className="whitespace-nowrap px-2 py-1.5 text-left font-semibold">
                {c.name}{c.masked && <span className="ml-1 font-normal text-muted-foreground">(hidden)</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t align-top">
              {columns.map((c) => <td key={c.name} className="px-2 py-1.5 font-mono"><Cell value={r[c.name]} mask={mask} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const fieldCls = 'h-9 rounded-md border bg-background px-2.5 text-sm';

export default function AdminDatabase() {
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'repair' | 'check'>('');
  const [lastRepair, setLastRepair] = useState<RepairResult | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const autoRepairTried = useRef(false);

  const [table, setTable] = useState('');
  const [tableQuery, setTableQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [rows, setRows] = useState<RowsPage | null>(null);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowsError, setRowsError] = useState('');
  const browserRef = useRef<HTMLDivElement>(null);

  const [term, setTerm] = useState('');
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const h = await dbGet<Health>({ action: 'health' });
      setHealth(h);
      setError('');
      return h;
    } catch (e) {
      setError(message(e, 'Could not load the database health report'));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const repair = useCallback(async (automatic: boolean) => {
    setBusy('repair');
    try {
      const r = await dbPost<RepairResult>('repair');
      setLastRepair(r);
      setHealth(r.health);
      if (r.added.length) toast.success(`${automatic ? 'Automatically added' : 'Added'} ${r.added.length} missing item(s)`);
      else if (!automatic) toast.success('Nothing was missing');
      if (r.errors.length || r.manual.length) toast.error(`${r.errors.length + r.manual.length} item(s) could not be added — details below`);
    } catch (e) {
      toast.error(message(e, 'Repair failed'));
    } finally {
      setBusy('');
    }
  }, []);

  useEffect(() => {
    void loadHealth().then((h) => {
      // Anything missing is added as soon as the page opens; the button stays for a manual rerun.
      if (h?.needsRepair && !autoRepairTried.current) {
        autoRepairTried.current = true;
        void repair(true);
      }
    });
  }, [loadHealth, repair]);

  const runCheck = async () => {
    setBusy('check');
    try {
      const c = await dbPost<CheckResult>('check');
      setCheck(c);
      if (c.problems) toast.error(`${c.problems} table(s) reported a problem`);
      else toast.success(`All ${c.tables.length} tables checked OK`);
    } catch (e) {
      toast.error(message(e, 'Table check failed'));
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    if (!table) return;
    let cancelled = false;
    setRowsLoading(true);
    dbGet<RowsPage>({ action: 'rows', table, q: appliedQuery, page, perPage })
      .then((r) => { if (!cancelled) { setRows(r); setRowsError(''); } })
      .catch((e) => { if (!cancelled) { setRows(null); setRowsError(message(e, 'Could not load rows')); } })
      .finally(() => { if (!cancelled) setRowsLoading(false); });
    return () => { cancelled = true; };
  }, [table, appliedQuery, page, perPage]);

  const openTable = (name: string, query = '') => {
    setTable(name);
    setTableQuery(query);
    setAppliedQuery(query);
    setPage(1);
    requestAnimationFrame(() => browserRef.current?.scrollIntoView({ block: 'start' }));
  };

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (term.trim().length < 2) {
      toast.error('Type at least 2 characters');
      return;
    }
    setSearching(true);
    try {
      setSearch(await dbGet<SearchResult>({ action: 'search', q: term.trim() }));
    } catch (err) {
      toast.error(message(err, 'Search failed'));
    } finally {
      setSearching(false);
    }
  };

  const s = health?.summary;
  const missingCount = s ? s.missingTables.length + s.missingColumns.length + s.missingIndexes.length : 0;
  const browsable = (health?.tables ?? []).filter((t) => t.status !== 'missing');

  return (
    <>
      <Helmet><title>Database | Admin</title><meta name="robots" content="noindex, nofollow" /></Helmet>
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 font-heading text-lg font-bold"><Database className="h-5 w-5 text-primary" /> Database</h1>
            <p className="text-xs text-muted-foreground">Schema health, automatic repair of anything missing, and a read-only view of every table. Passwords, tokens and keys are always hidden.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadHealth()} disabled={loading || busy !== ''}>
              <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => void runCheck()} disabled={busy !== ''}>
              {busy === 'check' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="mr-1 h-3.5 w-3.5" />} Check tables
            </Button>
            <Button size="sm" onClick={() => void repair(false)} disabled={busy !== ''}>
              {busy === 'repair' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Wrench className="mr-1 h-3.5 w-3.5" />} Repair now
            </Button>
          </div>
        </div>

        {error && <Card className="border-destructive/50"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>}

        {health && s && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm">Schema</CardTitle></CardHeader>
              <CardContent className="space-y-1 p-4 pt-0 text-sm">
                <Badge className={health.needsRepair ? STATUS.missing.cls : STATUS.ok.cls}>{health.needsRepair ? `${missingCount} item(s) missing` : 'Healthy'}</Badge>
                <p className="text-xs text-muted-foreground">{s.presentTables} of {s.expectedTables} expected tables present{s.extraTables ? `, ${s.extraTables} other` : ''}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm">Connection</CardTitle></CardHeader>
              <CardContent className="space-y-1 p-4 pt-0 text-xs">
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">Ping</span><span className="font-mono">{health.server.pingMs} ms</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">Server</span><span className="truncate font-mono">{health.server.version}</span></div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm">Storage</CardTitle></CardHeader>
              <CardContent className="space-y-1 p-4 pt-0 text-xs">
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">Size</span><span className="font-mono">{formatBytes(s.totalBytes)}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">Charset</span><span className="font-mono">{health.server.charset}</span></div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm">Clocks</CardTitle></CardHeader>
              <CardContent className="space-y-1 p-4 pt-0 text-xs">
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">MySQL</span><span className="font-mono">{health.server.dbTime}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted-foreground">PHP</span><span className="font-mono">{health.server.phpTime}</span></div>
              </CardContent>
            </Card>
          </div>
        )}

        {health && (health.warnings.length > 0 || (lastRepair && (lastRepair.errors.length > 0 || lastRepair.manual.length > 0))) && (
          <Card className="border-amber-300">
            <CardContent className="space-y-1 p-4 text-sm">
              {health.warnings.map((w) => <p key={w}>⚠ {w}</p>)}
              {lastRepair?.errors.map((e) => <p key={e.item} className="text-destructive"><span className="font-medium">{e.item}:</span> {e.error}</p>)}
              {lastRepair?.manual.map((m) => <p key={m} className="text-destructive">{m}: cannot be added automatically (primary key column).</p>)}
            </CardContent>
          </Card>
        )}
        {lastRepair && lastRepair.added.length > 0 && (
          <Card><CardContent className="p-4 text-sm"><span className="font-medium">Added:</span> {lastRepair.added.join(', ')}</CardContent></Card>
        )}

        {health && (
          <Card>
            <CardHeader className="p-4 pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Table2 className="h-4 w-4" /> Tables ({health.tables.length})</CardTitle></CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">Every table with its health status</caption>
                  <thead><tr className="text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-1.5 pr-3">Table</th><th scope="col" className="py-1.5 pr-3">Status</th>
                    <th scope="col" className="py-1.5 pr-3 text-right">Rows</th><th scope="col" className="py-1.5 pr-3 text-right">Size</th><th scope="col" className="py-1.5">Details</th>
                  </tr></thead>
                  <tbody>
                    {health.tables.map((t) => (
                      <tr key={t.name} className="border-t">
                        <td className="py-1.5 pr-3">
                          {t.status === 'missing'
                            ? <span className="font-mono text-xs">{t.name}</span>
                            : <button type="button" className="min-h-6 font-mono text-xs text-primary underline-offset-2 hover:underline" onClick={() => openTable(t.name)}>{t.name}</button>}
                        </td>
                        <td className="py-1.5 pr-3"><Badge variant="outline" className={STATUS[t.status].cls}>{STATUS[t.status].label}</Badge></td>
                        <td className="py-1.5 pr-3 text-right font-mono text-xs">{t.rows === null ? '—' : `${t.rowsApprox ? '~' : ''}${t.rows.toLocaleString()}`}</td>
                        <td className="py-1.5 pr-3 text-right font-mono text-xs">{t.status === 'missing' ? '—' : formatBytes(t.dataBytes + t.indexBytes)}</td>
                        <td className="py-1.5 text-xs text-muted-foreground">
                          {t.missingColumns.length > 0 && <span>columns: {t.missingColumns.join(', ')} </span>}
                          {t.missingIndexes.length > 0 && <span>indexes: {t.missingIndexes.join(', ')} </span>}
                          {check?.tables.find((c) => c.table === t.name && !c.ok)?.message}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="p-4 pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Search className="h-4 w-4" /> Search every table</CardTitle></CardHeader>
          <CardContent className="space-y-3 p-4 pt-0">
            <form onSubmit={(e) => void runSearch(e)} className="flex flex-wrap gap-2">
              <label htmlFor="db-search-all" className="sr-only">Search term</label>
              <input id="db-search-all" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Name, phone, order ID, email…" className={`${fieldCls} min-w-0 flex-1`} maxLength={100} />
              <Button type="submit" size="sm" disabled={searching}>{searching ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Search className="mr-1 h-3.5 w-3.5" />} Search</Button>
            </form>
            {search && (
              search.results.length === 0
                ? <p className="text-sm text-muted-foreground">No match for “{search.term}”.</p>
                : search.results.map((r) => (
                  <div key={r.table} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-xs font-semibold">{r.table}{r.more ? ' (more matches)' : ''}</p>
                      <Button variant="outline" size="sm" onClick={() => openTable(r.table, search.term)}>Open all matches</Button>
                    </div>
                    <RowsTable columns={r.columns} rows={r.rows} mask={search.mask} caption={`Matches in ${r.table}`} />
                  </div>
                ))
            )}
            {search && search.skipped.length > 0 && <p className="text-xs text-muted-foreground">Very large tables were not searched: {search.skipped.join(', ')}. Open them below to search one at a time.</p>}
          </CardContent>
        </Card>

        <div ref={browserRef}>
          <Card>
            <CardHeader className="p-4 pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Table2 className="h-4 w-4" /> Browse a table</CardTitle></CardHeader>
            <CardContent className="space-y-3 p-4 pt-0">
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => { e.preventDefault(); setAppliedQuery(tableQuery.trim()); setPage(1); }}
              >
                <label htmlFor="db-table" className="sr-only">Table</label>
                <select id="db-table" value={table} onChange={(e) => openTable(e.target.value)} className={fieldCls}>
                  <option value="">Choose a table…</option>
                  {browsable.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
                </select>
                <label htmlFor="db-table-search" className="sr-only">Search in this table</label>
                <input id="db-table-search" value={tableQuery} onChange={(e) => setTableQuery(e.target.value)} placeholder="Search in this table" className={`${fieldCls} min-w-0 flex-1`} maxLength={100} disabled={!table} />
                <Button type="submit" size="sm" variant="outline" disabled={!table}>Filter</Button>
                <label htmlFor="db-per-page" className="sr-only">Rows per page</label>
                <select id="db-per-page" value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }} className={fieldCls}>
                  {[25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
                </select>
              </form>
              {rowsError && <p className="text-sm text-destructive">{rowsError}</p>}
              {rowsLoading && <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}
              {!rowsLoading && rows && table && (
                <>
                  <p className="text-xs text-muted-foreground">{rows.total.toLocaleString()} row(s){appliedQuery ? ` matching “${appliedQuery}”` : ''} · newest first · read-only</p>
                  {rows.rows.length > 0 && <RowsTable columns={rows.columns} rows={rows.rows} mask={rows.mask} caption={`Rows of ${rows.table}`} />}
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="outline" size="sm" aria-label="Previous page" disabled={rows.page <= 1} onClick={() => setPage(rows.page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                    <span className="text-xs">Page {rows.page} of {rows.totalPages}</span>
                    <Button variant="outline" size="sm" aria-label="Next page" disabled={rows.page >= rows.totalPages} onClick={() => setPage(rows.page + 1)}><ChevronRight className="h-4 w-4" /></Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {!health && !error && loading && <div className="flex justify-center py-20"><RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
      </div>
    </>
  );
}
