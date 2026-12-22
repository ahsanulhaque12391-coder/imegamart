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
  customer: 'Customer (sign-up verification and password reset)',
  admin: 'Admin (password reset and security notices)',
  order: 'Orders (receipts and order updates)',
};

const GUARD_API = '/api/admin/order-guard.php';
const SMS_API = '/api/admin/sms.php';

const REASON_LABELS: Record<string, string> = {
  suspicious_pattern: 'Suspicious pattern',
  repeated_digits: 'Repeated digits',
  sequential_digits: 'Sequential digits',
  configured_number: 'Configured number',
  invalid_phone: 'Wrong format',
  blacklisted: 'Blacklist',
  behaviour: 'Behaviour check',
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
      throw new Error(body?.error || `Request failed (${res.status})`);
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
      toast({ title: 'Could not load', description: getErrorMessage(err), variant: 'destructive' });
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
      toast({ title: 'Could not do that', description: getErrorMessage(err), variant: 'destructive' });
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
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()} disabled={loading} aria-label="Refresh">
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
            These are not orders yet. Approving re-checks stock and totals before creating the order; rejecting sends no SMS.
          </p>
          {reviews.length === 0 && <p className="text-sm">No pending requests.</p>}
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
                  <Button size="sm" onClick={() => void post(GUARD_API, { action: 'approve_review', reviewRef: row.reviewRef }, 'Order created')}>
                    <Check className="mr-1 h-4 w-4" />Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void post(GUARD_API, { action: 'reject_review', reviewRef: row.reviewRef }, 'Rejected')}>
                    <X className="mr-1 h-4 w-4" />Cancelled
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
            These are temporary blocks, not a permanent blacklist. Anyone can type someone else's number, so nobody is blocked for good because of a pattern.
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
                        onClick={() => void post(GUARD_API, { action: 'unblock', scope: row.scope, value: row.value }, 'Block removed')}>
                        <Unlock className="mr-1 h-4 w-4" />Unblock
                      </Button>
                    </td>
                  </tr>
                ))}
                {attempts.length === 0 && <tr><td className="p-2" colSpan={6}>Nothing here.</td></tr>}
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
              ? 'Only blacklist when fraud is proven. A typo, one return or a shared IP is not proof.'
              : 'Add a real customer’s number here if a pattern blocks it. The allowlist never skips format, payment or price checks.'}
          </p>
          {isAdmin && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="og-phone">Mobile number</label>
                <input id="og-phone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="01XXXXXXXXX" className="rounded-lg border px-3 py-2 font-mono text-sm" />
              </div>
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium" htmlFor="og-reason">Reason</label>
                <input id="og-reason" value={newReason} onChange={(e) => setNewReason(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <Button onClick={() => { void post(GUARD_API, { action: 'list_add', listType: tab, phone: newPhone, reason: newReason }, 'Added'); setNewPhone(''); setNewReason(''); }}>
                Add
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
                    <td className="p-2">{row.expires_at || 'Never'}</td>
                    <td className="p-2">
                      {isAdmin && (
                        <Button size="sm" variant="outline"
                          onClick={() => void post(GUARD_API, { action: 'list_remove', listType: tab, phone: row.phone }, 'Removed')}>
                          Remove
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {(tab === 'blacklist' ? blacklist : allowlist).length === 0 && <tr><td className="p-2" colSpan={5}>Nothing here.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── SMS ── */}
      {tab === 'sms' && smsStatus && (
        <div className="space-y-4">
          <div className="rounded-lg border p-3 text-sm">
            <h2 className="mb-2 font-semibold">Configuration</h2>
            {/* Presence indicators only — the username and API key are never sent here. */}
            <ul className="grid gap-1 sm:grid-cols-2">
              <li>Live sending: <strong>{smsStatus.status.liveSending ? 'On' : 'Off'}</strong></li>
              <li>.env file: <strong>{smsStatus.status.envFileLoaded ? 'Found' : 'Not found'}</strong></li>
              <li>MIM username: <strong>{smsStatus.status.credentials.username ? 'Set' : 'None'}</strong></li>
              <li>MIM API key: <strong>{smsStatus.status.credentials.apiKey ? 'Set' : 'None'}</strong></li>
              <li>Sender ID: <strong>{smsStatus.status.credentials.sender ? 'Set' : 'None'}</strong></li>
              <li>Sent today: <strong>{smsStatus.usage.sent}</strong> / {smsStatus.settings.daily_send_cap}</li>
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              The username and API key live only in the server's private .env file — they are never shown or entered here.
            </p>
            {smsStatus.status.permissionWarning && (
              <p className="mt-2 flex items-center gap-2 text-xs text-amber-700">
                <AlertTriangle className="h-4 w-4" />{smsStatus.status.permissionWarning}
              </p>
            )}
          </div>

          <div className="rounded-lg border p-3 text-sm">
            <h2 className="mb-2 font-semibold">Email profiles (3 separate senders)</h2>
            <p className="mb-2 text-xs text-muted-foreground">
              Order email needs BOTH switches: the SMTP values in the server's private
              <code className="font-mono"> .env</code> (Brevo: ORDER_MAIL_HOST / USERNAME / PASSWORD)
              and “Email sending” ON below. Until both are set, order emails wait safely in the outbox.
            </p>
            {isAdmin && smsStatus.mail && (
              <div className="mb-3 space-y-2 rounded-2xl bg-[#f8f9fa] p-3">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" className="h-4 w-4 rounded accent-[#d71a28]"
                    checked={Boolean(smsStatus.mail.enabled)}
                    onChange={(e) => void post(SMS_API, { action: 'save_mail_settings', settings: { enabled: e.target.checked } }, e.target.checked ? 'Email sending ON' : 'Email sending OFF')} />
                  Email sending {smsStatus.mail.enabled ? 'ON' : 'OFF'}
                </label>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px]">
                  {([['order_received', 'Order received email'], ['order_confirmed', 'Order confirmed email']] as const).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2">
                      <input type="checkbox" className="h-4 w-4 rounded accent-[#d71a28]"
                        checked={Boolean(smsStatus.mail.events?.[key])}
                        onChange={(e) => void post(SMS_API, { action: 'save_mail_settings', settings: { events: { ...smsStatus.mail.events, [key]: e.target.checked } } }, 'Email events saved')} />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-2">
              {Object.entries(smsStatus.mail?.profiles || {}).map(([key, p]) => (
                <div key={key} className="rounded border border-border p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{MAIL_PROFILE_LABELS[key] || key}</span>
                    <span className={`rounded px-2 py-0.5 text-xs ${p.configured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                      {p.configured ? 'Configured' : 'Incomplete'}
                    </span>
                    <span className="ml-auto font-mono text-xs text-muted-foreground">{p.from_address}</span>
                  </div>
                  {!p.configured && p.missing?.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Missing: <code className="font-mono">{p.missing.join(', ')}</code>
                    </p>
                  )}
                  {isAdmin && p.configured && (
                    <Button size="sm" variant="outline" className="mt-2"
                      onClick={() => void post(SMS_API, { action: 'mail_health', profile: key }, 'SMTP connection verified')}>
                      Test connection
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border p-3 text-sm">
            <h2 className="mb-2 font-semibold">Message preview</h2>
            <p className="rounded bg-secondary p-2 font-mono text-xs">{smsStatus.templatePreview.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {smsStatus.templatePreview.length} characters · {smsStatus.templatePreview.segments} segments · {smsStatus.templatePreview.encoding}
            </p>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="og-test">Test SMS (your own number)</label>
                <input id="og-test" value={testPhone} onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="01XXXXXXXXX" className="rounded-lg border px-3 py-2 font-mono text-sm" />
              </div>
              <Button onClick={() => void post(SMS_API, { action: 'test_send', phone: testPhone }, 'Test message sent')}>
                <Send className="mr-1 h-4 w-4" />Send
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
                        <Button size="sm" variant="outline" onClick={() => void post(SMS_API, { action: 'retry', id: row.id }, 'Will retry')}>
                          Retry
                        </Button>
                      )}
                      {row.status === 'unknown' && (
                        // Deliberately no Retry: resending could double-message a customer.
                        <Button size="sm" variant="outline" onClick={() => void post(SMS_API, { action: 'reconcile', id: row.id }, 'Delivery report checked')}>
                          Check DLR
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {outbox.length === 0 && <tr><td className="p-2" colSpan={7}>No messages.</td></tr>}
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
              {audit.length === 0 && <tr><td className="p-2" colSpan={5}>Nothing here.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
