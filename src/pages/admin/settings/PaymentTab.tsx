import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Save, CreditCard, Loader2, Banknote } from 'lucide-react';
import type { SiteSettings, PaymentSettings } from '@/lib/siteSettings';
import { PaymentLogo } from '@/components/payment/PaymentLogo';
import { authFetch } from '@/lib/apiFetch';
import { adminRoutes } from '@/lib/adminPath';
import { paymentOptions, walletLabel, type GatewayConfig, type PaymentMethodId, type WalletMethodId } from '@/lib/paymentMethods';
import PayPulsePanel from './PayPulsePanel';

interface Props { branding: SiteSettings; setBranding: Dispatch<SetStateAction<SiteSettings>>; saving: boolean; onSave: () => void; }

type NumberKey = 'bkashNumber' | 'nagadNumber' | 'rocketNumber' | 'upayNumber';
type ChargeKey = 'bkashChargePercent' | 'nagadChargeFlat' | 'rocketChargePercent' | 'upayChargePercent';

/** One Send Money number and one transfer charge per wallet. */
const WALLET_FIELDS: { method: WalletMethodId; numberKey: NumberKey; chargeKey: ChargeKey; chargeLabel: string; placeholder: string }[] = [
  { method: 'bkash', numberKey: 'bkashNumber', chargeKey: 'bkashChargePercent', chargeLabel: 'Charge (%)', placeholder: '1.49' },
  { method: 'nagad', numberKey: 'nagadNumber', chargeKey: 'nagadChargeFlat', chargeLabel: 'Charge (৳)', placeholder: '11.49' },
  { method: 'rocket', numberKey: 'rocketNumber', chargeKey: 'rocketChargePercent', chargeLabel: 'Charge (%)', placeholder: '1.8' },
  { method: 'upay', numberKey: 'upayNumber', chargeKey: 'upayChargePercent', chargeLabel: 'Charge (%)', placeholder: '0' },
];

/** Methods whose on/off switch lives here. bKash's lives in Courier & Payment with its gateway credentials. */
const SWITCHABLE: PaymentMethodId[] = ['cod', 'nagad', 'rocket', 'upay'];

const TONE = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warn: 'bg-amber-50 text-amber-900 border-amber-200',
  off: 'bg-secondary text-muted-foreground border-border',
} as const;

export default function PaymentTab({ branding, setBranding, saving, onSave }: Props) {
  const [config, setConfig] = useState<GatewayConfig>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await authFetch('/api/courier/payment.php');
      const json = await res.json();
      if (json?.success) setConfig(json.data || {});
    } catch { /* status stays unknown */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const options = paymentOptions(config, branding.payment);
  const status = (id: PaymentMethodId): { text: string; tone: keyof typeof TONE } => {
    if (config === null) return { text: 'Loading status…', tone: 'off' };
    const o = options.find((x) => x.id === id);
    if (!o) return { text: 'Off — not shown at checkout', tone: 'off' };
    if (o.mode === 'gateway') return { text: 'On — bKash payment gateway', tone: 'ok' };
    if (o.available) return { text: id === 'cod' ? 'On' : 'On — Send Money (you verify it)', tone: 'ok' };
    if (o.reason === 'no_number') return { text: 'No number set — checkout shows “not available”', tone: 'warn' };
    return { text: 'Switched off — checkout shows “not available”', tone: 'off' };
  };

  const toggle = async (id: PaymentMethodId, enabled: boolean) => {
    setBusy(id);
    try {
      // Manual methods carry no credentials; this only flips the existing switch.
      const res = await authFetch('/api/courier/payment.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_settings', gateway_name: id, enabled, mode: 'live', payment_type: 'number', credentials: {} }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.success) toast.success(enabled ? 'Switched on' : 'Switched off');
      else toast.error(json?.error || 'Could not save');
      await load();
    } finally {
      setBusy('');
    }
  };

  const setPayment = (patch: Partial<PaymentSettings>) => setBranding({ ...branding, payment: { ...branding.payment, ...patch } });

  return (
    <>
      <PayPulsePanel />

      <div className="space-y-3 rounded-lg border bg-background p-4">
        <div className="flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="text-sm font-heading font-bold">Payment methods and status</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Showing a logo does not switch a method on. Customers can pick a wallet only when it is on and its Send Money number
          is set; otherwise checkout shows “not available right now” and the server refuses the order. A transaction ID does not make the order
          “paid” — you verify and confirm it.
        </p>
        <ul className="divide-y rounded-md border">
          {(['cod', 'bkash', 'nagad', 'rocket', 'upay'] as PaymentMethodId[]).map((id) => {
            const s = status(id);
            const switchable = SWITCHABLE.includes(id);
            const on = config?.[id]?.enabled !== false;
            return (
              <li key={id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span className="inline-flex h-8 w-[4.25rem] items-center justify-center">
                  {id === 'cod' ? <Banknote className="h-6 w-6 text-foreground/70" aria-hidden="true" /> : <PaymentLogo method={id as WalletMethodId} size="sm" />}
                </span>
                <span className="min-w-[6rem] text-sm font-medium">{id === 'cod' ? 'Cash on delivery' : walletLabel(id as WalletMethodId)}</span>
                <span className={`rounded border px-2 py-0.5 text-xs ${TONE[s.tone]}`}>{s.text}</span>
                <span className="ml-auto">
                  {switchable ? (
                    <label className="inline-flex min-h-6 cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" checked={on} disabled={config === null || busy !== ''}
                        onChange={(e) => void toggle(id, e.target.checked)} className="h-4 w-4 accent-primary" />
                      {busy === id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'On'}
                    </label>
                  ) : (
                    <Link to={adminRoutes.courier} className="inline-flex min-h-6 items-center text-xs text-primary underline underline-offset-2">
                      On/off and gateway under Courier &amp; Payment → bKash
                    </Link>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-3 rounded-lg border bg-background p-4">
        <h3 className="text-sm font-heading font-bold">Send Money numbers and charges</h3>
        <p className="text-xs text-muted-foreground">
          Give each wallet its own number. The charge is added to what the customer sends. Set the upay charge from your upay agreement
          (empty/0 adds no charge). Press Save after changes.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {WALLET_FIELDS.map(({ method, numberKey, chargeKey, chargeLabel, placeholder }) => (
            <div key={method} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-2">
                <PaymentLogo method={method} size="sm" />
                <span className="text-sm font-semibold">{walletLabel(method)}</span>
              </div>
              <div>
                <label htmlFor={`${method}-number`} className="mb-1 block text-xs font-medium">{walletLabel(method)} Number</label>
                <input id={`${method}-number`} value={branding.payment[numberKey]} inputMode="tel" placeholder="01XXXXXXXXX"
                  onChange={(e) => setPayment({ [numberKey]: e.target.value } as Partial<PaymentSettings>)}
                  className="w-full rounded-lg border bg-background px-3 py-2 font-mono text-sm" />
              </div>
              <div>
                <label htmlFor={`${method}-charge`} className="mb-1 block text-xs font-medium">{chargeLabel}</label>
                <input id={`${method}-charge`} type="number" step="0.01" min="0" value={branding.payment[chargeKey]} placeholder={placeholder}
                  onChange={(e) => setPayment({ [chargeKey]: parseFloat(e.target.value) || 0 } as Partial<PaymentSettings>)}
                  className="w-full rounded-lg border bg-background px-3 py-2 font-mono text-sm" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <Button onClick={onSave} className="w-full sm:w-auto" disabled={saving}>
        {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Save Payment Settings
      </Button>
    </>
  );
}
