import { useEffect, useState } from 'react';
import { Loader2, Save, AlertTriangle, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { getAdminSetting, saveSetting } from '@/services/api';
import { getAdminRoutes } from '@/lib/adminPath';
import { useSiteSettingsStore } from '@/lib/siteSettings';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';

/**
 * Master on/off switches for customer-facing notifications.
 *
 * SECURITY: bot tokens, chat ids and the SMS API key are deliberately absent.
 * They live only in the private .env, are never returned by any endpoint, and
 * cannot be set from a browser. This panel decides only WHETHER to send.
 *
 * These are kill-switches layered above the per-destination Telegram
 * subscriptions in Order Guard: switching one off here stops that alert type
 * entirely, and switching it back on restores the previous per-destination
 * setup untouched.
 */

interface TelegramAlertSettings {
  leadAlertsEnabled?: boolean;
  orderAlertsEnabled?: boolean;
}
interface LeadCaptureSettings {
  captureEnabled?: boolean;
  idleMinutes?: number;
  retentionDays?: number;
}
interface SmsSettings {
  enabled?: boolean;
  [key: string]: unknown;
}

interface ToggleRowProps {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}

function ToggleRow({ id, label, help, checked, onChange, disabled }: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border p-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-sm font-medium">{label}</label>
        <p className="mt-1 text-xs text-muted-foreground">{help}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-describedby={`${id}-help`} />
    </div>
  );
}

export default function AlertsTab() {
  const { toast } = useToast();
  const adminPath = useSiteSettingsStore((s) => s.settings.adminPath);
  const routes = getAdminRoutes(adminPath);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [leadAlerts, setLeadAlerts] = useState(true);
  const [orderAlerts, setOrderAlerts] = useState(true);
  const [leadCapture, setLeadCapture] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(false);
  // Preserved so saving a toggle cannot drop the other fields of these rows.
  const [smsRest, setSmsRest] = useState<SmsSettings>({});
  const [leadRest, setLeadRest] = useState<LeadCaptureSettings>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [telegram, lead, sms] = await Promise.all([
          getAdminSetting<TelegramAlertSettings>('telegram_alert_settings'),
          getAdminSetting<LeadCaptureSettings>('checkout_lead_settings'),
          getAdminSetting<SmsSettings>('sms_settings'),
        ]);
        if (cancelled) return;
        // Absent means "never configured", and every default here matches what
        // the backend already does, so an untouched install reads correctly.
        setLeadAlerts(telegram?.leadAlertsEnabled !== false);
        setOrderAlerts(telegram?.orderAlertsEnabled !== false);
        setLeadCapture(lead?.captureEnabled !== false);
        setSmsEnabled(sms?.enabled === true);
        const { enabled: _ignored, ...restSms } = sms ?? {};
        setSmsRest(restSms);
        const { captureEnabled: _alsoIgnored, ...restLead } = lead ?? {};
        setLeadRest(restLead);
      } catch (err) {
        if (!cancelled) setLoadError(getErrorMessage(err) || 'Could not load settings.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await Promise.all([
        saveSetting('telegram_alert_settings', { leadAlertsEnabled: leadAlerts, orderAlertsEnabled: orderAlerts }),
        saveSetting('checkout_lead_settings', { ...leadRest, captureEnabled: leadCapture }),
        saveSetting('sms_settings', { ...smsRest, enabled: smsEnabled }),
      ]);
      toast({ title: 'Settings saved' });
    } catch (err) {
      toast({ title: 'Could not save', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="flex gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {loadError}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Telegram alerts</h3>
          <p className="text-xs text-muted-foreground">
            Master switch. When off, that kind of alert is not sent, whatever channels are subscribed in Order Guard.
          </p>
        </div>

        <ToggleRow
          id="alert-lead"
          label="Incomplete checkout alerts"
          help="Sent to Telegram when someone enters a name and number but does not finish the order."
          checked={leadAlerts}
          onChange={setLeadAlerts}
        />
        {/* Named for when it actually fires. The alert is queued by
            telegramOrderConfirmed(), which runs on the move to "confirmed" —
            an admin action — not when the customer places the order. Calling
            it a "new order" alert made it look like a notification you would
            wake up to, which it is not. */}
        <ToggleRow
          id="alert-order"
          label="Order confirmed alerts"
          help="Sent to Telegram when you confirm an order — with products, total and, for MFS, the sender number and transaction ID. Not when the order is placed."
          checked={orderAlerts}
          onChange={setOrderAlerts}
        />
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Lead capture</h3>
          <p className="text-xs text-muted-foreground">
            Sending alerts and storing data are separate: with this off, incomplete checkouts are not stored at all.
          </p>
        </div>
        <ToggleRow
          id="alert-capture"
          label="Store incomplete checkouts"
          help="When off, names and numbers are not stored and the lead list stays empty."
          checked={leadCapture}
          onChange={setLeadCapture}
        />
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">SMS</h3>
          <p className="text-xs text-muted-foreground">
            Customers get an SMS when their order is confirmed (MiMSMS).
          </p>
        </div>
        <ToggleRow
          id="alert-sms"
          label="Order confirmation SMS"
          help="Before turning on live sending, check on the Order Guard page that the MiMSMS details in .env are right."
          checked={smsEnabled}
          onChange={setSmsEnabled}
        />
      </section>

      <p className="flex items-start gap-2 rounded-xl border bg-secondary/20 p-3 text-xs text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Bot tokens, chat IDs and the SMS API key live only in the server's private <code>.env</code> file — they cannot be shown or changed here.
          For adding channels, test messages and delivery status, see the{' '}
          <Link to={routes.orderGuard} className="inline-flex items-center gap-1 font-medium text-foreground underline">
            Order Guard &amp; SMS <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </Link>{' '}
          page.
        </span>
      </p>

      <Button onClick={save} disabled={saving}>
        {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
        Save
      </Button>
    </div>
  );
}
