import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Loader2, Check, X, Unlock, RefreshCw, Send, AlertTriangle } from 'lucide-react';
import { authFetch } from '@/lib/apiFetch';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { getAdminSession } from '@/lib/adminAuth';
import { getErrorMessage } from '@/lib/errors';
import TelegramPanel from './orderGuard/TelegramPanel';

/**
 * Order gate + SMS operations.
 *
 * Nothing on this page can read or set the MIM credentials: the API returns
 * presence booleans only, and the secrets live in the private backend .env.
 */

type Tab = 'review' | 'attempts' | 'blacklist' | 'allowlist' | 'sms' | 'telegram' | 'audit';

interface ReviewRow {
  id: number; reviewRef: string; customerName: string; phone: string;
  reasonCode: string; status: string; ip: string; createdAt: string; orderId: string | null;
}
interface AttemptRow {
  scope: string; value: string; reasonCode: string; attempts: number;
  firstAt: string; lastAt: string; blockedUntil: string | null; lastIp: string | null;
}
interface ListRow { id: number; phone: string; reason: string | null; created_at: string; expires_at: string | null }
interface OutboxRow {
  id: number; orderId: string; event: string; recipient: string; status: string;
  attempts: number; trackingId: string; providerStatus: string; lastError: string;
  segments: number | null; encoding: string; createdAt: string; sentAt: string | null;
}
interface MailProfileStatus {
  profile: string;
  configured: boolean;
  host: boolean; username: boolean; password: boolean;
  port: number; encryption: string;
  from_address: string; from_name: string;
  missing: string[];
}

interface SmsStatus {
  status: {
    enabled: boolean; configured: boolean; liveSending: boolean; envFileLoaded: boolean;
    permissionWarning: string | null;
    credentials: { username: boolean; apiKey: boolean; sender: boolean };
  };
  usage: { sent: number; segments: number };
  settings: { enabled: boolean; template_order_received: string; daily_send_cap: number };
  templatePreview: { text: string; segments: number; encoding: string; length: number };
  mail: { enabled: boolean; events: Record<string, boolean>; profiles: Record<string, MailProfileStatus> };
}


const MAIL_PROFILE_LABELS: Record<string, string> = {
  customer: 'কাস্টমার (সাইনআপ যাচাই ও পাসওয়ার্ড রিসেট)',
  admin: 'অ্যাডমিন (পাসওয়ার্ড রিসেট ও নিরাপত্তা বার্তা)',
  order: 'অর্ডার (রসিদ ও অর্ডার আপডেট)',
};

const GUARD_API = '/api/admin/order-guard.php';
const SMS_API = '/api/admin/sms.php';

const REASON_LABELS: Record<string, string> = {
  suspicious_pattern: 'সন্দেহজনক প্যাটার্ন',
  repeated_digits: 'একই সংখ্যা বারবার',
  sequential_digits: 'ধারাবাহিক সংখ্যা',
  configured_number: 'কনফিগার করা নম্বর',
  invalid_phone: 'ভুল ফরম্যাট',
  blacklisted: 'ব্ল্যাকলিস্ট',
  behaviour: 'আচরণগত যাচাই',
};

function StatusPill({ value }: { value: string }) {
  const tone =
    value === 'delivered' || value === 'provider_accepted' ? 'bg-emerald-100 text-emerald-800'
    : value === 'failed' ? 'bg-red-100 text-red-800'
    : value === 'unknown' ? 'bg-amber-100 text-amber-900'
    : value === 'suppressed' ? 'bg-slate-200 text-slate-700'
    : 'bg-sky-100 text-sky-800';
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${tone}`}>{value}</span>;
}

export default function AdminOrderGuard() {
  const { toast } = useToast();
  const session = getAdminSession();
  const isAdmin = (session?.role || '') === 'admin';

  const [tab, setTab] = useState<Tab>('review');
  const [loading, setLoading] = useState(false);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [blacklist, setBlacklist] = useState<ListRow[]>([]);
  const [allowlist, setAllowlist] = useState<ListRow[]>([]);
  const [audit, setAudit] = useState<Record<string, unknown>[]>([]);
  const [outbox, setOutbox] = useState<OutboxRow[]>([]);
  const [smsStatus, setSmsStatus] = useState<SmsStatus | null>(null);
  const [newPhone, setNewPhone] = useState('');
  const [newReason, setNewReason] = useState('');
  const [testPhone, setTestPhone] = useState('');

  const call = useCallback(async (url: string, init?: RequestInit) => {
    const res = await authFetch(url, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.success === false) {
      throw new Error(body?.error || `অনুরোধ ব্যর্থ (${res.status})`);
    }
    return body;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'review') setReviews((await call(`${GUARD_API}?view=review&status=pending`)).data || []);
      if (tab === 'attempts') setAttempts((await call(`${GUARD_API}?view=attempts`)).data || []);
      if (tab === 'blacklist') setBlacklist((await call(`${GUARD_API}?view=blacklist`)).data || []);
      if (tab === 'allowlist') setAllowlist((await call(`${GUARD_API}?view=allowlist`)).data || []);
      if (tab === 'audit') setAudit((await call(`${GUARD_API}?view=audit`)).data || []);
      if (tab === 'sms') {
        setSmsStatus((await call(`${SMS_API}?view=status`)).data);
        setOutbox((await call(`${SMS_API}?view=outbox&limit=50`)).data || []);
      }
    } catch (err) {
      toast({ title: 'লোড করা যায়নি', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [tab, call, toast]);

  useEffect(() => { void load(); }, [load]);

  const post = async (url: string, payload: Record<string, unknown>, okMessage: string) => {
    try {
      await call(url, { method: 'POST', body: JSON.stringify(payload) });
      toast({ title: okMessage });
      await load();
    } catch (err) {
      toast({ title: 'কাজটি করা যায়নি', description: getErrorMessage(err), variant: 'destructive' });
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'review', label: 'Needs Review' },
    { id: 'attempts', label: 'Blocked Attempts' },
    { id: 'blacklist', label: 'Blacklist' },
    { id: 'allowlist', label: 'Allowlist' },
    { id: 'sms', label: 'SMS' },
    { id: 'telegram', label: 'Telegram' },
    { id: 'audit', label: 'Audit' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <ShieldAlert className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-bold">Order Guard &amp; SMS</h1>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()} disabled={loading} aria-label="রিফ্রেশ">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === item.id ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'telegram' && <TelegramPanel />}

      {/* ── Needs Review ── */}
      {tab === 'review' && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            এগুলো এখনো অর্ডার নয়। অনুমোদন দিলে স্টক ও মোট আবার যাচাই করে তবেই অর্ডার তৈরি হবে; বাতিল করলে কোনো SMS যাবে না।
          </p>
          {reviews.length === 0 && <p className="text-sm">কোনো অপেক্ষমাণ অনুরোধ নেই।</p>}
          {reviews.map((row) => (
            <div key={row.id} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono font-semibold">{row.reviewRef}</span>
                <span>{row.customerName}</span>
                <span className="font-mono">{row.phone}</span>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
                  {REASON_LABELS[row.reasonCode] || row.reasonCode}
                </span>
                <span className="text-muted-foreground">{row.createdAt}</span>
                <div className="ml-auto flex gap-2">
                  <Button size="sm" onClick={() => void post(GUARD_API, { action: 'approve_review', reviewRef: row.reviewRef }, 'অর্ডার তৈরি হয়েছে')}>
                    <Check className="mr-1 h-4 w-4" />অনুমোদন
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void post(GUARD_API, { action: 'reject_review', reviewRef: row.reviewRef }, 'বাতিল করা হয়েছে')}>
                    <X className="mr-1 h-4 w-4" />বাতিল
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Blocked attempts ── */}
      {tab === 'attempts' && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            এগুলো সাময়িক বাধা, স্থায়ী ব্ল্যাকলিস্ট নয়। যে কেউ অন্যের নম্বর লিখতে পারে, তাই প্যাটার্নের কারণে কাউকে স্থায়ীভাবে ব্লক করা হয় না।
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2">Scope</th><th className="p-2">Value</th><th className="p-2">Reason</th>
                  <th className="p-2">Count</th><th className="p-2">Blocked until</th><th className="p-2" /></tr>
              </thead>
              <tbody>
                {attempts.map((row, i) => (
                  <tr key={i} className="border-t">
                    <td className="p-2">{row.scope}</td>
                    <td className="p-2 font-mono">{row.value}</td>
                    <td className="p-2">{REASON_LABELS[row.reasonCode] || row.reasonCode}</td>
                    <td className="p-2 tabular-nums">{row.attempts}</td>
                    <td className="p-2">{row.blockedUntil || '—'}</td>
                    <td className="p-2">
                      <Button size="sm" variant="outline"
                        onClick={() => void post(GUARD_API, { action: 'unblock', scope: row.scope, value: row.value }, 'ব্লক সরানো হয়েছে')}>
                        <Unlock className="mr-1 h-4 w-4" />Unblock
                      </Button>
                    </td>
                  </tr>
                ))}
                {attempts.length === 0 && <tr><td className="p-2" colSpan={6}>কিছু নেই।</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Blacklist / Allowlist ── */}
      {(tab === 'blacklist' || tab === 'allowlist') && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {tab === 'blacklist'
              ? 'নিশ্চিতভাবে প্রমাণিত হলে তবেই ব্ল্যাকলিস্ট করুন। একটি টাইপো, একটি রিটার্ন বা শেয়ার করা IP প্রতারণার প্রমাণ নয়।'
              : 'সত্যিকারের গ্রাহকের নম্বর প্যাটার্নে আটকে গেলে এখানে যোগ করুন। অ্যালাউলিস্ট কখনো ফরম্যাট যাচাই, পেমেন্ট যাচাই বা মূল্য যাচাই বাদ দেয় না।'}
          </p>
          {isAdmin && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="og-phone">মোবাইল নম্বর</label>
                <input id="og-phone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="01XXXXXXXXX" className="rounded-lg border px-3 py-2 font-mono text-sm" />
              </div>
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium" htmlFor="og-reason">কারণ</label>
                <input id="og-reason" value={newReason} onChange={(e) => setNewReason(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <Button onClick={() => { void post(GUARD_API, { action: 'list_add', listType: tab, phone: newPhone, reason: newReason }, 'যোগ করা হয়েছে'); setNewPhone(''); setNewReason(''); }}>
                যোগ করুন
              </Button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2">Phone</th><th className="p-2">Reason</th><th className="p-2">Added</th><th className="p-2">Expires</th><th className="p-2" /></tr>
              </thead>
              <tbody>
                {(tab === 'blacklist' ? blacklist : allowlist).map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="p-2 font-mono">{row.phone}</td>
                    <td className="p-2">{row.reason || '—'}</td>
                    <td className="p-2">{row.created_at}</td>
                    <td className="p-2">{row.expires_at || 'কখনো না'}</td>
                    <td className="p-2">
                      {isAdmin && (
                        <Button size="sm" variant="outline"
                          onClick={() => void post(GUARD_API, { action: 'list_remove', listType: tab, phone: row.phone }, 'সরানো হয়েছে')}>
                          সরান
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {(tab === 'blacklist' ? blacklist : allowlist).length === 0 && <tr><td className="p-2" colSpan={5}>কিছু নেই।</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── SMS ── */}
      {tab === 'sms' && smsStatus && (
        <div className="space-y-4">
          <div className="rounded-lg border p-3 text-sm">
            <h2 className="mb-2 font-semibold">কনফিগারেশন</h2>
            {/* Presence indicators only — the username and API key are never sent here. */}
            <ul className="grid gap-1 sm:grid-cols-2">
              <li>লাইভ পাঠানো: <strong>{smsStatus.status.liveSending ? 'চালু' : 'বন্ধ'}</strong></li>
              <li>.env ফাইল: <strong>{smsStatus.status.envFileLoaded ? 'পাওয়া গেছে' : 'পাওয়া যায়নি'}</strong></li>
              <li>MIM ইউজারনেম: <strong>{smsStatus.status.credentials.username ? 'সেট আছে' : 'নেই'}</strong></li>
              <li>MIM API key: <strong>{smsStatus.status.credentials.apiKey ? 'সেট আছে' : 'নেই'}</strong></li>
              <li>Sender ID: <strong>{smsStatus.status.credentials.sender ? 'সেট আছে' : 'নেই'}</strong></li>
              <li>আজ পাঠানো: <strong>{smsStatus.usage.sent}</strong> / {smsStatus.settings.daily_send_cap}</li>
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              ইউজারনেম ও API key শুধু সার্ভারের প্রাইভেট .env ফাইলে থাকে — এখানে কখনো দেখানো বা লেখা যায় না।
            </p>
            {smsStatus.status.permissionWarning && (
              <p className="mt-2 flex items-center gap-2 text-xs text-amber-700">
                <AlertTriangle className="h-4 w-4" />{smsStatus.status.permissionWarning}
              </p>
            )}
          </div>

          <div className="rounded-lg border p-3 text-sm">
            <h2 className="mb-2 font-semibold">ইমেইল প্রোফাইল (৩টি আলাদা প্রেরক)</h2>
            <p className="mb-2 text-xs text-muted-foreground">
              SMTP হোস্ট, পোর্ট ও পাসওয়ার্ড এখনো দেওয়া হয়নি — তাই ইমেইল পাঠানো বন্ধ।
              মানগুলো শুধু সার্ভারের প্রাইভেট <code className="font-mono">.env</code> ফাইলে বসবে, এখানে নয়।
            </p>
            <div className="grid gap-2">
              {Object.entries(smsStatus.mail?.profiles || {}).map(([key, p]) => (
                <div key={key} className="rounded border border-border p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{MAIL_PROFILE_LABELS[key] || key}</span>
                    <span className={`rounded px-2 py-0.5 text-xs ${p.configured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                      {p.configured ? 'কনফিগার হয়েছে' : 'অসম্পূর্ণ'}
                    </span>
                    <span className="ml-auto font-mono text-xs text-muted-foreground">{p.from_address}</span>
                  </div>
                  {!p.configured && p.missing?.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      বাকি আছে: <code className="font-mono">{p.missing.join(', ')}</code>
                    </p>
                  )}
                  {isAdmin && p.configured && (
                    <Button size="sm" variant="outline" className="mt-2"
                      onClick={() => void post(SMS_API, { action: 'mail_health', profile: key }, 'SMTP সংযোগ যাচাই হয়েছে')}>
                      সংযোগ যাচাই করুন
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border p-3 text-sm">
            <h2 className="mb-2 font-semibold">বার্তার নমুনা</h2>
            <p className="rounded bg-secondary p-2 font-mono text-xs">{smsStatus.templatePreview.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {smsStatus.templatePreview.length} অক্ষর · {smsStatus.templatePreview.segments} সেগমেন্ট · {smsStatus.templatePreview.encoding}
            </p>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="og-test">টেস্ট SMS (আপনার নিজের নম্বর)</label>
                <input id="og-test" value={testPhone} onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="01XXXXXXXXX" className="rounded-lg border px-3 py-2 font-mono text-sm" />
              </div>
              <Button onClick={() => void post(SMS_API, { action: 'test_send', phone: testPhone }, 'টেস্ট বার্তা পাঠানো হয়েছে')}>
                <Send className="mr-1 h-4 w-4" />পাঠান
              </Button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2">Order</th><th className="p-2">To</th><th className="p-2">Status</th>
                  <th className="p-2">Try</th><th className="p-2">Tracking</th><th className="p-2">Error</th><th className="p-2" /></tr>
              </thead>
              <tbody>
                {outbox.map((row) => (
                  <tr key={row.id} className="border-t align-top">
                    <td className="p-2 font-mono">{row.orderId}</td>
                    <td className="p-2 font-mono">{row.recipient}</td>
                    <td className="p-2"><StatusPill value={row.status} /></td>
                    <td className="p-2 tabular-nums">{row.attempts}</td>
                    <td className="p-2 font-mono text-xs">{row.trackingId || '—'}</td>
                    <td className="p-2 text-xs text-muted-foreground">{row.lastError || '—'}</td>
                    <td className="p-2">
                      {row.status === 'failed' && (
                        <Button size="sm" variant="outline" onClick={() => void post(SMS_API, { action: 'retry', id: row.id }, 'আবার চেষ্টা করা হবে')}>
                          Retry
                        </Button>
                      )}
                      {row.status === 'unknown' && (
                        // Deliberately no Retry: resending could double-message a customer.
                        <Button size="sm" variant="outline" onClick={() => void post(SMS_API, { action: 'reconcile', id: row.id }, 'ডেলিভারি রিপোর্ট যাচাই হয়েছে')}>
                          DLR যাচাই
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {outbox.length === 0 && <tr><td className="p-2" colSpan={7}>কোনো বার্তা নেই।</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Audit ── */}
      {tab === 'audit' && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">When</th><th className="p-2">Admin</th><th className="p-2">Action</th><th className="p-2">Target</th><th className="p-2">Details</th></tr>
            </thead>
            <tbody>
              {audit.map((row, i) => (
                <tr key={i} className="border-t">
                  <td className="p-2">{String(row.created_at ?? '')}</td>
                  <td className="p-2">{String(row.admin_id ?? '')}</td>
                  <td className="p-2 font-mono text-xs">{String(row.action ?? '')}</td>
                  <td className="p-2 font-mono text-xs">{String(row.target ?? '')}</td>
                  <td className="p-2 text-xs">{String(row.details ?? '')}</td>
                </tr>
              ))}
              {audit.length === 0 && <tr><td className="p-2" colSpan={5}>কিছু নেই।</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
