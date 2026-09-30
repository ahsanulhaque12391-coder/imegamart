import { useState, useEffect } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { authFetch } from '@/lib/apiFetch';
import { Helmet } from 'react-helmet-async';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, FileText, AlertTriangle, Info, AlertCircle, Search, Download, ChevronDown, ChevronUp, Wrench } from 'lucide-react';

interface LogEntry {
  timestamp: string;
  level: string;
  ip: string;
  method: string;
  uri: string;
  message: string;
}

function parseLogLine(line: string): LogEntry | null {
  const match = line.match(/\[(.+?)\]\s*\[(.+?)\]\s*\[(.+?)\]\s*\[(.+?)\s+(.+?)\]\s*(.*)/);
  if (!match) return null;
  return { timestamp: match[1], level: match[2], ip: match[3], method: match[4], uri: match[5], message: match[6] };
}

/** Generate AI-style fix suggestions for common errors */
function getSuggestedFix(log: LogEntry): { cause: string; fix: string; code?: string } | null {
  const msg = log.message.toLowerCase();
  const uri = log.uri.toLowerCase();

  if (msg.includes('database connection failed') || msg.includes('could not find driver') || msg.includes('pdo')) {
    return {
      cause: 'Database সংযোগ ব্যর্থ হয়েছে — সম্ভবত private/.env এ ভুল credentials আছে বা MySQL সার্ভিস বন্ধ।',
      fix: 'private/.env এ DB_HOST, DB_NAME, DB_USER, DB_PASS চেক করুন। MySQL সার্ভিস চালু আছে কিনা নিশ্চিত করুন।',
      code: `# private/.env — web root এর বাইরে রাখুন\nDB_HOST=localhost\nDB_NAME=your_db\nDB_USER=your_user\nDB_PASS=your_pass`,
    };
  }
  if (msg.includes('table') && (msg.includes("doesn't exist") || msg.includes('not found'))) {
    const tableMatch = msg.match(/table\s+'?(\w+)'?/i);
    return {
      cause: `Database এ "${tableMatch?.[1] || 'unknown'}" টেবিল পাওয়া যায়নি।`,
      fix: '/api/setup.php রান করুন যাতে সব টেবিল তৈরি হয়।',
      code: `// Browser এ visit করুন:\n// https://yourdomain.com/api/setup.php?key=YOUR_SETUP_KEY`,
    };
  }
  if (msg.includes('smtp') || msg.includes('mail') || msg.includes('email') && msg.includes('fail')) {
    return {
      cause: 'Email পাঠাতে ব্যর্থ — SMTP credentials ভুল বা সার্ভার unreachable।',
      fix: 'private/.env এ ORDER_MAIL_HOST, ORDER_MAIL_PORT, ORDER_MAIL_USER, ORDER_MAIL_PASS চেক করুন।',
      code: `# private/.env (CUSTOMER_MAIL_ / ADMIN_MAIL_ prefix-ও একইভাবে কাজ করে)\nORDER_MAIL_HOST=mail.yourdomain.com\nORDER_MAIL_PORT=465\nORDER_MAIL_USER=you@domain.com\nORDER_MAIL_PASS=your_password`,
    };
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return {
      cause: 'Rate limit hit — অনেকগুলো request এসেছে একই IP বা endpoint থেকে।',
      fix: '/tmp/rate_limits/ ফোল্ডারটি clear করুন অথবা rate limit threshold বাড়ান।',
      code: `// SSH দিয়ে clear করুন:\nrm -rf /tmp/rate_limits/*`,
    };
  }
  if (msg.includes('unauthorized') || msg.includes('invalid token') || msg.includes('auth')) {
    return {
      cause: 'Authentication ব্যর্থ — expired বা invalid token।',
      fix: 'আবার login করুন। সমস্যা থাকলে site_settings টেবিল থেকে auth_token_ entries clear করুন।',
    };
  }
  if (msg.includes('file_put_contents') || msg.includes('permission denied') || msg.includes('mkdir')) {
    return {
      cause: 'File/Directory permission সমস্যা — PHP write করতে পারছে না।',
      fix: 'uploads, logs, tmp ফোল্ডারে 755/777 permission দিন।',
      code: `chmod -R 755 /path/to/uploads\nchmod -R 755 /path/to/logs`,
    };
  }
  if (msg.includes('cors') || msg.includes('access-control')) {
    return {
      cause: 'CORS error — ফ্রন্টএন্ড ও ব্যাকএন্ড ডোমেইন মিসম্যাচ।',
      fix: 'private/.env এ SITE_DOMAIN সেট করুন আপনার ফ্রন্টএন্ড URL দিয়ে।',
      code: `# private/.env\nSITE_DOMAIN=https://yourdomain.com`,
    };
  }
  if (msg.includes('json') && (msg.includes('parse') || msg.includes('decode') || msg.includes('syntax'))) {
    return {
      cause: 'API response parse হচ্ছে না — সম্ভবত PHP error output JSON ভেঙে দিচ্ছে।',
      fix: 'php.ini এ display_errors = Off করুন এবং error_log চেক করুন।',
    };
  }
  if (log.level === 'ERROR' || log.level === 'CRITICAL') {
    return {
      cause: 'সার্ভারে একটি ত্রুটি ঘটেছে।',
      fix: 'উপরের error message এবং URI দেখে সংশ্লিষ্ট PHP ফাইলটি চেক করুন।',
    };
  }
  return null;
}

export default function AdminSystemLogs() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  const fetchLogs = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/logs.php');
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) throw new Error('Backend not available');
      const data = await res.json();
      if (data.success && data.logs) {
        const parsed = data.logs
          .split('\n')
          .filter((l: string) => l.trim())
          .map(parseLogLine)
          .filter(Boolean)
          .reverse() as LogEntry[];
        setLogs(parsed);
      } else {
        setError(data.error || 'Failed to load logs');
      }
    } catch (err) {
      setError(getErrorMessage(err) || 'Failed to fetch logs');
    }
    setLoading(false);
  };

  useEffect(() => { fetchLogs(); }, []);

  const filteredLogs = logs.filter(log => {
    if (filter !== 'all' && log.level !== filter) return false;
    if (search && !log.message.toLowerCase().includes(search.toLowerCase()) && !log.uri.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const errorLogs = filteredLogs.filter(l => l.level === 'ERROR' || l.level === 'CRITICAL' || l.level === 'WARNING');

  const handleDownload = () => {
    const content = filteredLogs.map(l =>
      `[${l.timestamp}] [${l.level}] [${l.ip}] [${l.method} ${l.uri}] ${l.message}`
    ).join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `server-logs-${new Date().toISOString().slice(0, 10)}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadErrors = () => {
    const lines: string[] = [];
    errorLogs.forEach(l => {
      lines.push(`=== [${l.level}] ${l.timestamp} ===`);
      lines.push(`URI: ${l.method} ${l.uri}`);
      lines.push(`IP: ${l.ip}`);
      lines.push(`Message: ${l.message}`);
      const fix = getSuggestedFix(l);
      if (fix) {
        lines.push(`Cause: ${fix.cause}`);
        lines.push(`Fix: ${fix.fix}`);
        if (fix.code) lines.push(`Code:\n${fix.code}`);
      }
      lines.push('');
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `error-report-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const levelIcon = (level: string) => {
    switch (level) {
      case 'ERROR':
      case 'CRITICAL': return <AlertCircle className="w-3.5 h-3.5 text-destructive" />;
      case 'WARNING': return <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />;
      default: return <Info className="w-3.5 h-3.5 text-blue-500" />;
    }
  };

  const levelColor = (level: string) => {
    switch (level) {
      case 'ERROR':
      case 'CRITICAL': return 'bg-destructive/10 text-destructive border-destructive/20';
      case 'WARNING': return 'bg-amber-500/10 text-amber-600 border-amber-500/20';
      default: return 'bg-blue-500/10 text-blue-600 border-blue-500/20';
    }
  };

  return (
    <>
      <Helmet><title>System Logs | Admin</title><meta name="robots" content="noindex, nofollow" /></Helmet>
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-lg font-heading font-bold flex items-center gap-2"><FileText className="w-5 h-5 text-primary" /> System Logs</h1>
            <p className="text-xs text-muted-foreground">{filteredLogs.length} entries shown • {errorLogs.length} errors/warnings</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleDownload} disabled={filteredLogs.length === 0}>
              <Download className="w-3.5 h-3.5 mr-1" /> All Logs
            </Button>
            <Button size="sm" variant="outline" onClick={handleDownloadErrors} disabled={errorLogs.length === 0} className="text-destructive border-destructive/30 hover:bg-destructive/5">
              <Download className="w-3.5 h-3.5 mr-1" /> Errors Only
            </Button>
            <Button size="sm" onClick={fetchLogs} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <label htmlFor="log-search" className="sr-only">Search logs</label>
            <input id="log-search" value={search} onChange={e => setSearch(e.target.value)}
              aria-label="লগ খুঁজুন"
              className="w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary bg-background"
              placeholder="Search logs..." />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {['all', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'].map(level => (
              <Button key={level} size="sm" variant={filter === level ? 'default' : 'outline'}
                onClick={() => setFilter(level)} className="text-xs capitalize">
                {level.toLowerCase()}
              </Button>
            ))}
          </div>
        </div>

        {error && (
          <Card className="border-destructive/50">
            <CardContent className="p-4 text-sm text-destructive">⚠️ {error}</CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-0">
            {filteredLogs.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground text-sm">
                {loading ? 'Loading...' : 'No log entries found'}
              </div>
            ) : (
              <div className="divide-y max-h-[70vh] overflow-y-auto">
                {filteredLogs.slice(0, 200).map((log, i) => {
                  const fix = (log.level === 'ERROR' || log.level === 'CRITICAL' || log.level === 'WARNING') ? getSuggestedFix(log) : null;
                  const isExpanded = expandedIdx === i;
                  return (
                    <div key={i} className={`px-4 py-2.5 transition-colors ${fix ? 'cursor-pointer hover:bg-secondary/30' : 'hover:bg-secondary/30'}`}
                      onClick={() => fix && setExpandedIdx(isExpanded ? null : i)}>
                      <div className="flex items-start gap-2">
                        {levelIcon(log.level)}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className={`text-[10px] py-0 ${levelColor(log.level)}`}>{log.level}</Badge>
                            <span className="text-[10px] text-muted-foreground font-mono">{log.timestamp}</span>
                            <span className="text-[10px] text-muted-foreground">{log.ip}</span>
                            <span className="text-[10px] text-muted-foreground font-mono">{log.method} {log.uri}</span>
                          </div>
                          <p className="text-xs mt-0.5 break-all">{log.message}</p>

                          {fix && (
                            <div className="flex items-center gap-1 mt-1">
                              <Wrench className="w-3 h-3 text-primary" />
                              <span className="text-[10px] text-primary font-medium">Fix suggestion available</span>
                              {isExpanded ? <ChevronUp className="w-3 h-3 text-muted-foreground" /> : <ChevronDown className="w-3 h-3 text-muted-foreground" />}
                            </div>
                          )}

                          {fix && isExpanded && (
                            <div className="mt-2 p-3 bg-primary/5 border border-primary/20 rounded-lg space-y-2" onClick={e => e.stopPropagation()}>
                              <div>
                                <p className="text-[11px] font-medium text-destructive">🔍 সম্ভাব্য কারণ:</p>
                                <p className="text-xs text-muted-foreground">{fix.cause}</p>
                              </div>
                              <div>
                                <p className="text-[11px] font-medium text-primary">🔧 সমাধান:</p>
                                <p className="text-xs text-muted-foreground">{fix.fix}</p>
                              </div>
                              {fix.code && (
                                <pre className="text-[11px] bg-foreground/5 p-2 rounded overflow-x-auto font-mono text-foreground/80">{fix.code}</pre>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
