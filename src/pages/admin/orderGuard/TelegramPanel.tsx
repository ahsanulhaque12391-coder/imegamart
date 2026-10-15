import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { authFetch } from '@/lib/apiFetch';
import { Button } from '@/components/ui/button';

const API = '/api/admin/telegram.php';

interface BotView {
  alias: string; registryStatus: string; tokenPresent: boolean; expectedUsername: string;
  verifiedUsername: string; botId: string; status: string; observedUsername: string; note: string;
}
interface DestView {
  alias: string; registryStatus: string; botAlias: string; chat: string; threadId: string; chatType: string;
  chatVerified: boolean; enabled: boolean; subLead: boolean; subOrder: boolean; allowOverlap: boolean; label: string;
  health: Record<string, number>;
}
interface StatusView {
  telegramEnabled: boolean; bots: BotView[]; destinations: DestView[]; overlaps: string[][]; diagnostics: string[];
  settings: { captureEnabled: boolean; idleMinutes: number; retentionDays: number };
  worker: { at: string; counts: Record<string, number> } | null; canEdit: boolean;
}
interface DeliveryView {
  id: number; eventType: string; reference: string; destination: string; bot: string; status: string;
  result: string; attempts: number; editStatus: string; lastError: string; createdAt: string; sentAt: string | null;
}

const EVENT_LABELS: Record<string, string> = { lead: 'Lead', order_confirmed: 'Order confirmed', test: 'Test' };

function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Telegram tab of Order Guard & SMS. The private .env registers bots and
 * destinations; this screen only activates them and chooses events. It never
 * shows or accepts a token, chat id or URL.
 */
export default function TelegramPanel() {
  const [status, setStatus] = useState<StatusView | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryView[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DestView>>({});
  const [busy, setBusy] = useState('');
  const [settings, setSettings] = useState({ captureEnabled: true, idleMinutes: 15, retentionDays: 30 });
  const [tpl, setTpl] = useState({ kind: 'bot', alias: '', botAlias: '', text: '' });
  const testNonces = useRef<Record<string, string>>({});

  const load = useCallback(async () => {
    const [s, d] = await Promise.all([
      authFetch(`${API}?view=status`).then((r) => r.json()),
      authFetch(`${API}?view=deliveries&limit=50`).then((r) => r.json()),
    ]);
    if (s.success) {
      setStatus(s.data);
      setSettings(s.data.settings);
      setDrafts(Object.fromEntries((s.data.destinations as DestView[]).map((dv) => [dv.alias, dv])));
    }
    if (d.success) setDeliveries(d.data);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const post = async (key: string, body: Record<string, unknown>, okText?: string) => {
    setBusy(key);
    try {
      const res = await authFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (json.success) { if (okText) toast.success(okText); } else toast.error(json.error || 'Failed');
      await load();
      return json;
    } finally {
      setBusy('');
    }
  };

  const test = async (alias: string) => {
    // One nonce per click cycle: a double-click becomes the same server event.
    testNonces.current[alias] = testNonces.current[alias] || randomNonce();
    const json = await post(`test-${alias}`, { action: 'test', alias, nonce: testNonces.current[alias] });
    delete testNonces.current[alias];
    if (json?.data) toast[json.data.status === 'sent' ? 'success' : 'error'](`Test: ${json.data.status}${json.data.result ? ` (${json.data.result})` : ''}`);
  };

  if (!status) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const edit = status.canEdit;

  return (
    <div className="space-y-6">
      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="font-semibold">Telegram status</h2>
        <p className="text-sm">
          TELEGRAM_ENABLED: <strong>{status.telegramEnabled ? 'On' : 'Off'}</strong>
          {' · '}Worker last ran: {status.worker?.at ?? 'Has not run yet (check cron)'}
        </p>
        <p className="text-xs text-muted-foreground">
          Bots and destinations are registered only in the server's private .env file (tokens are never shown or entered here). Here you can only switch registered destinations on/off and choose which events they get.
          New destinations start switched off.
        </p>
        {status.diagnostics.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-warning">{status.diagnostics.map((d) => <li key={d}>{d}</li>)}</ul>
        )}
        {status.overlaps.length > 0 && (
          <p className="text-sm text-warning">Several bots in one chat: {status.overlaps.map((o) => o.join(' + ')).join('; ')} — the same event will be sent more than once.</p>
        )}
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Bot profiles</h2>
          {edit && <Button size="sm" variant="outline" className="ml-auto" disabled={busy !== ''} onClick={() => void post('verify-bots', { action: 'verify_bots' }, 'Bot check done')}>
            {busy === 'verify-bots' && <Loader2 className="h-4 w-4 animate-spin" />}Check bot (getMe)
          </Button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-1.5">Alias</th><th className="p-1.5">.env</th><th className="p-1.5">Expected</th><th className="p-1.5">Verified</th><th className="p-1.5">Status</th><th className="p-1.5" /></tr></thead>
            <tbody>
              {status.bots.map((b) => (
                <tr key={b.alias} className="border-t">
                  <td className="p-1.5 font-mono">{b.alias}</td>
                  <td className="p-1.5">{b.tokenPresent ? 'Token set' : 'No token'} · {b.registryStatus}</td>
                  <td className="p-1.5">{b.expectedUsername ? `@${b.expectedUsername}` : '—'}</td>
                  <td className="p-1.5">{b.verifiedUsername ? `@${b.verifiedUsername} (${b.botId})` : '—'}</td>
                  <td className="p-1.5">{b.status}{b.note ? <div className="text-xs text-muted-foreground">{b.note}</div> : null}</td>
                  <td className="p-1.5">
                    {edit && b.status === 'identity_mismatch' && (
                      <Button size="sm" variant="outline" onClick={() => void post(`accept-${b.alias}`, { action: 'accept_identity', alias: b.alias }, 'New bot accepted')}>
                        Accept new bot (@{b.observedUsername})
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {status.bots.length === 0 && <tr><td className="p-2 text-muted-foreground" colSpan={6}>No bots registered. See the guide below.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Destinations and subscriptions</h2>
          {edit && <Button size="sm" variant="outline" className="ml-auto" disabled={busy !== ''} onClick={() => void post('verify-dests', { action: 'verify_destinations' }, 'Chat check done')}>
            {busy === 'verify-dests' && <Loader2 className="h-4 w-4 animate-spin" />}Check chat (getChat)
          </Button>}
        </div>
        {status.destinations.map((dv) => {
          const d = drafts[dv.alias] ?? dv;
          const set = (patch: Partial<DestView>) => setDrafts((cur) => ({ ...cur, [dv.alias]: { ...d, ...patch } }));
          return (
            <div key={dv.alias} className="space-y-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <strong className="font-mono">{dv.alias}</strong>
                <span>Bot: {dv.botAlias || '—'}</span>
                <span>Chat: {dv.chat || '—'}{dv.threadId ? ` · topic ${dv.threadId}` : ''}</span>
                <span>{dv.chatType || 'Unverified'}{dv.chatVerified ? ' ✓' : ''}</span>
                <span className="text-muted-foreground">.env: {dv.registryStatus}</span>
                <span className="text-muted-foreground">In 30 days: {Object.entries(dv.health).map(([k, v]) => `${k} ${v}`).join(', ') || 'Nothing'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <label className="inline-flex min-h-6 items-center gap-1.5"><input type="checkbox" checked={d.enabled} disabled={!edit} onChange={(e) => set({ enabled: e.target.checked })} />On</label>
                <label className="inline-flex min-h-6 items-center gap-1.5"><input type="checkbox" checked={d.subLead} disabled={!edit} onChange={(e) => set({ subLead: e.target.checked })} />Incomplete checkout leads</label>
                <label className="inline-flex min-h-6 items-center gap-1.5"><input type="checkbox" checked={d.subOrder} disabled={!edit} onChange={(e) => set({ subOrder: e.target.checked })} />Order confirmed</label>
                <label className="inline-flex min-h-6 items-center gap-1.5"><input type="checkbox" checked={d.allowOverlap} disabled={!edit} onChange={(e) => set({ allowOverlap: e.target.checked })} />Allow two bots in one chat</label>
                <input value={d.label} disabled={!edit} maxLength={80} onChange={(e) => set({ label: e.target.value })} placeholder="Label (e.g. Owner)" aria-label={`${dv.alias} Label`} className="rounded border px-2 py-1" />
              </div>
              {edit && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy !== ''} onClick={() => void post(`save-${dv.alias}`, {
                    action: 'save_destination', alias: dv.alias, enabled: d.enabled, subLead: d.subLead, subOrder: d.subOrder, allowOverlap: d.allowOverlap, label: d.label,
                  }, 'Saved')}>Save</Button>
                  <Button size="sm" variant="outline" disabled={busy !== ''} onClick={() => void test(dv.alias)}>
                    {busy === `test-${dv.alias}` && <Loader2 className="h-4 w-4 animate-spin" />}Test notification
                  </Button>
                </div>
              )}
            </div>
          );
        })}
        {status.destinations.length === 0 && <p className="text-sm text-muted-foreground">No destinations registered.</p>}
      </section>

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="font-semibold">Lead settings</h2>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="inline-flex min-h-6 items-center gap-1.5"><input type="checkbox" checked={settings.captureEnabled} disabled={!edit} onChange={(e) => setSettings((s) => ({ ...s, captureEnabled: e.target.checked }))} />Save checkout drafts</label>
          <label>Idle limit (minutes, 5–1440)<input type="number" min={5} max={1440} value={settings.idleMinutes} disabled={!edit} onChange={(e) => setSettings((s) => ({ ...s, idleMinutes: Number(e.target.value) }))} className="ml-2 w-24 rounded border px-2 py-1" /></label>
          <label>Keep drafts (days, 1–365)<input type="number" min={1} max={365} value={settings.retentionDays} disabled={!edit} onChange={(e) => setSettings((s) => ({ ...s, retentionDays: Number(e.target.value) }))} className="ml-2 w-24 rounded border px-2 py-1" /></label>
          {edit && <Button size="sm" disabled={busy !== ''} onClick={() => void post('settings', { action: 'save_settings', ...settings }, 'Settings saved')}>Save</Button>}
        </div>
      </section>

      {edit && (
        <section className="space-y-2 rounded-lg border p-4">
          <h2 className="font-semibold">How to add a new bot / destination</h2>
          <p className="text-sm text-muted-foreground">
            Tokens cannot be entered here. Generate the blank lines below, add them to the server's private/.env with File Manager/SSH and fill in the values,
            add the name to TELEGRAM_BOT_ALIASES / TELEGRAM_DESTINATION_ALIASES, then press “Check bot” and “Check chat” above. No rebuild needed.
          </p>
          <div className="flex flex-wrap gap-2 text-sm">
            <select value={tpl.kind} onChange={(e) => setTpl((t) => ({ ...t, kind: e.target.value, text: '' }))} aria-label="Type" className="rounded border px-2 py-1">
              <option value="bot">Bot profiles</option><option value="destination">Destination</option>
            </select>
            <input value={tpl.alias} onChange={(e) => setTpl((t) => ({ ...t, alias: e.target.value.toUpperCase(), text: '' }))} placeholder="Name, e.g. LEADS" aria-label="Name" className="rounded border px-2 py-1" />
            {tpl.kind === 'destination' && (
              <input value={tpl.botAlias} onChange={(e) => setTpl((t) => ({ ...t, botAlias: e.target.value.toUpperCase(), text: '' }))} placeholder="Bot name, e.g. MAIN" aria-label="Bot name" className="rounded border px-2 py-1" />
            )}
            <Button size="sm" variant="outline" onClick={async () => {
              const json = await post('tpl', { action: 'env_template', kind: tpl.kind, alias: tpl.alias, botAlias: tpl.botAlias });
              if (json?.data?.text) setTpl((t) => ({ ...t, text: json.data.text }));
            }}>Generate blank lines</Button>
          </div>
          {tpl.text && <pre className="overflow-x-auto rounded bg-secondary p-3 text-xs">{tpl.text}</pre>}
        </section>
      )}

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="font-semibold">Recent deliveries</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-1.5">Event</th><th className="p-1.5">Reference</th><th className="p-1.5">Destination</th><th className="p-1.5">Status</th><th className="p-1.5">Attempts</th><th className="p-1.5">Edited</th><th className="p-1.5">Error</th><th className="p-1.5" /></tr></thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id} className="border-t">
                  <td className="p-1.5">{EVENT_LABELS[d.eventType] ?? d.eventType}</td>
                  <td className="p-1.5 font-mono text-xs">{d.reference}</td>
                  <td className="p-1.5">{d.destination} ({d.bot})</td>
                  <td className="p-1.5">{d.status}{d.result ? <div className="text-xs text-muted-foreground">{d.result}</div> : null}</td>
                  <td className="p-1.5">{d.attempts}</td>
                  <td className="p-1.5">{d.editStatus || '—'}</td>
                  <td className="max-w-[220px] truncate p-1.5 text-xs" title={d.lastError}>{d.lastError || '—'}</td>
                  <td className="p-1.5">
                    {edit && ['failed', 'unknown', 'held'].includes(d.status) && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={async () => {
                          const json = await post(`retry-${d.id}`, { action: 'retry_delivery', id: d.id });
                          if (json?.needsConfirm && window.confirm(json.error)) {
                            await post(`retry-${d.id}`, { action: 'retry_delivery', id: d.id, confirmDuplicateRisk: true }, 'Queued again');
                          }
                        }}>Retry</Button>
                        <Button size="sm" variant="ghost" onClick={() => void post(`dismiss-${d.id}`, { action: 'dismiss_delivery', id: d.id }, 'Dropped')}>Drop</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {deliveries.length === 0 && <tr><td className="p-2 text-muted-foreground" colSpan={8}>No deliveries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
