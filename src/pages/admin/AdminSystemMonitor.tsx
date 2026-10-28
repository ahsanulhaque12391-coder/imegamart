import { useState, useEffect, useCallback } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { authFetch } from '@/lib/apiFetch';
import { Helmet } from 'react-helmet-async';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RefreshCw, Database, Server, HardDrive, ShieldCheck, Activity, TrendingUp, Clock } from 'lucide-react';

interface HealthData {
  status: string;
  timestamp: string;
  database?: { status: string; ping_ms?: number; tables?: Record<string, number | string> };
  cache?: { driver: string; ping_ms?: number; stats?: Record<string, unknown> };
  php?: Record<string, string>;
  storage?: { product_images: number; total_size: string };
  disk?: { free: string; total: string; used_percent: number };
  server?: { software: string; is_litespeed: boolean; server_time: string };
  orders_today?: { count: number; revenue: number };
  security?: Record<string, boolean>;
}

export default function AdminSystemMonitor() {
  const [data, setData] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const [autoRefresh, setAutoRefresh] = useState(true);

  const fetchHealth = useCallback(async () => {
    try {
      setLoading(true);
      const res = await authFetch('/api/health.php');
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) throw new Error('Backend not available');
      const json = await res.json();
      setData(json);
      setError('');
      setLastRefresh(new Date());
    } catch (err) {
      setError(getErrorMessage(err) || 'Failed to fetch health data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchHealth(); }, [fetchHealth]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchHealth, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchHealth]);

  const StatusBadge = ({ ok }: { ok: boolean }) => (
    <Badge variant={ok ? 'default' : 'destructive'} className={ok ? 'bg-emerald-500/10 text-emerald-600 border-emerald-200' : ''}>
      {ok ? '✓ OK' : '✗ Error'}
    </Badge>
  );

  return (
    <>
      <Helmet><title>System Monitor | Admin</title><meta name="robots" content="noindex, nofollow" /></Helmet>
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-lg font-heading font-bold flex items-center gap-2"><Activity className="w-5 h-5 text-primary" /> System Monitor</h1>
            <p className="text-xs text-muted-foreground">Last: {lastRefresh.toLocaleTimeString()} • Auto: {autoRefresh ? 'ON (30s)' : 'OFF'}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setAutoRefresh(!autoRefresh)}><Clock className="w-3.5 h-3.5 mr-1" /> {autoRefresh ? 'Stop' : 'Start'}</Button>
            <Button size="sm" onClick={fetchHealth} disabled={loading}><RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh</Button>
          </div>
        </div>

        {error && <Card className="border-destructive/50"><CardContent className="p-4 text-sm text-destructive">⚠️ {error}</CardContent></Card>}

        {data && (
          <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm flex items-center gap-2"><Server className="w-4 h-4" /> Server</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Status</span><StatusBadge ok={data.status === 'ok'} /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Software</span><span className="text-xs font-mono truncate max-w-[150px]">{data.server?.software?.substring(0, 30) || 'N/A'}</span></div>
                {data.server?.is_litespeed && <div className="flex justify-between"><span className="text-muted-foreground">LiteSpeed</span><Badge className="bg-blue-500/10 text-blue-600 border-blue-200">Active</Badge></div>}
                <div className="flex justify-between"><span className="text-muted-foreground">Time</span><span className="text-xs">{data.server?.server_time || 'N/A'}</span></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm">🐘 PHP</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Version</span><span className="font-mono text-xs">{data.php?.version || 'N/A'}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Memory</span><span>{data.php?.memory_usage} / {data.php?.memory_limit}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">OPcache</span><StatusBadge ok={data.php?.opcache === 'enabled'} /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">WebP</span><StatusBadge ok={data.php?.webp_support === 'yes'} /></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm flex items-center gap-2"><Database className="w-4 h-4" /> Database</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Connection</span><StatusBadge ok={data.database?.status === 'connected'} /></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Ping</span><span className="font-mono text-xs">{data.database?.ping_ms ?? 'N/A'} ms</span></div>
                {data.database?.tables && Object.entries(data.database.tables).map(([t, c]) => (
                  <div key={t} className="flex justify-between"><span className="text-muted-foreground capitalize">{t}</span><span>{c}</span></div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm">⚡ Cache</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Driver</span><Badge variant="outline" className="capitalize">{data.cache?.driver || 'none'}</Badge></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Ping</span><span className="font-mono text-xs">{data.cache?.ping_ms ?? 'N/A'} ms</span></div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm flex items-center gap-2"><HardDrive className="w-4 h-4" /> Storage</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Images</span><span>{data.storage?.product_images ?? 0} ({data.storage?.total_size ?? '0 MB'})</span></div>
                {data.disk && (
                  <>
                    <div className="flex justify-between"><span className="text-muted-foreground">Disk</span><span>{data.disk.free} free / {data.disk.total}</span></div>
                    <div className="w-full bg-secondary rounded-full h-2">
                      <div className={`h-2 rounded-full ${data.disk.used_percent > 90 ? 'bg-destructive' : data.disk.used_percent > 70 ? 'bg-warning' : 'bg-primary'}`}
                        style={{ width: `${Math.min(data.disk.used_percent, 100)}%` }} />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm flex items-center gap-2"><TrendingUp className="w-4 h-4" /> Today</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Orders</span><span className="font-bold text-lg">{data.orders_today?.count ?? 0}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Revenue</span><span className="font-bold text-primary">৳{(data.orders_today?.revenue ?? 0).toLocaleString()}</span></div>
              </CardContent>
            </Card>

            <Card className="sm:col-span-2 lg:col-span-3">
              <CardHeader className="p-4 pb-2"><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="w-4 h-4" /> Security</CardTitle></CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {data.security && Object.entries(data.security).map(([key, value]) => (
                    <div key={key} className="flex items-center gap-2 text-xs">
                      <span className={value ? 'text-emerald-500' : 'text-destructive'}>{value ? '✓' : '✗'}</span>
                      <span className="text-muted-foreground capitalize">{key.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {!data && !error && loading && (
          <div className="flex items-center justify-center py-20"><RefreshCw className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        )}
      </div>
    </>
  );
}