import { useEffect, useState } from 'react';
import { Loader2, Save, ShieldCheck, AlertTriangle, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { getAdminSetting, saveSetting } from '@/services/api';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';

/**
 * MFS payment verification mode.
 *
 * This switch decides HOW a new MFS payment is verified — never WHETHER MFS is
 * available. Switched off, bKash/Nagad/Rocket/upay all still work; they simply
 * go back to the manual transaction-id flow. That makes this an emergency kill
 * switch: if the automatic service has an outage, turn it off and new orders
 * immediately take the manual path, with no deploy and no rebuild.
 *
 * SECURITY: no key, webhook secret or device token appears here or in any
 * response this panel reads. Those live only in the server's private .env.
 */

interface PayPulseSettings {
  autoVerification?: boolean;
  environment?: 'test' | 'live';
}

export default function PayPulsePanel() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [auto, setAuto] = useState(false);
  const [environment, setEnvironment] = useState<'test' | 'live'>('test');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await getAdminSetting<PayPulseSettings>('paypulse_settings');
        if (cancelled) return;
        setAuto(saved?.autoVerification === true);
        setEnvironment(saved?.environment === 'live' ? 'live' : 'test');
      } catch (err) {
        if (!cancelled) setLoadError(getErrorMessage(err) || 'সেটিংস লোড করা যায়নি।');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await saveSetting('paypulse_settings', { autoVerification: auto, environment });
      toast({
        title: auto ? 'স্বয়ংক্রিয় যাচাই চালু হয়েছে' : 'ম্যানুয়াল যাচাই চালু হয়েছে',
        description: auto
          ? 'নতুন MFS অর্ডার PayPulse দিয়ে যাচাই হবে।'
          : 'নতুন MFS অর্ডার ট্রানজেকশন আইডি দিয়ে ম্যানুয়ালি যাচাই হবে।',
      });
    } catch (err) {
      toast({ title: 'সেভ করা যায়নি', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> লোড হচ্ছে…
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
    <section className="space-y-4 rounded-xl border p-4">
      <div className="flex items-center gap-2">
        <Zap className="h-4 w-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-semibold">MFS পেমেন্ট যাচাই</h3>
      </div>

      {/* The current mode, stated plainly — this is the first thing to check
          during an outage. */}
      <p
        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${
          auto ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        {auto ? 'স্বয়ংক্রিয় যাচাই (PayPulse) চালু আছে' : 'ম্যানুয়াল যাচাই চালু আছে'}
      </p>

      <div className="flex items-start justify-between gap-4 rounded-xl border p-3.5">
        <div className="min-w-0">
          <label htmlFor="paypulse-auto" className="block text-sm font-medium">PayPulse স্বয়ংক্রিয় যাচাই</label>
          <p className="mt-1 text-xs text-muted-foreground">
            চালু থাকলে নতুন MFS পেমেন্ট PayPulse স্বয়ংক্রিয়ভাবে যাচাই করবে। বন্ধ থাকলে নতুন MFS পেমেন্ট ট্রানজেকশন আইডি দিয়ে ম্যানুয়ালি যাচাই হবে।
          </p>
        </div>
        <Switch id="paypulse-auto" checked={auto} onCheckedChange={setAuto} />
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border p-3.5">
        <div className="min-w-0">
          <label htmlFor="paypulse-env" className="block text-sm font-medium">এনভায়রনমেন্ট</label>
          <p className="mt-1 text-xs text-muted-foreground">
            সার্ভারের কী-এর সাথে মিলতে হবে। টেস্ট কী দিয়ে লাইভ অর্ডার নিশ্চিত করা যাবে না।
          </p>
        </div>
        <select
          id="paypulse-env"
          value={environment}
          onChange={(e) => setEnvironment(e.target.value === 'live' ? 'live' : 'test')}
          className="rounded-lg border px-2.5 py-2 text-sm"
        >
          <option value="test">Test</option>
          <option value="live">Live</option>
        </select>
      </div>

      <p className="flex items-start gap-2 rounded-lg bg-secondary/30 p-3 text-xs text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          বন্ধ করলে MFS পেমেন্ট বন্ধ হয় না — শুধু যাচাইয়ের পদ্ধতি বদলায়। যে অর্ডারগুলো ইতিমধ্যে PayPulse দিয়ে শুরু হয়েছে,
          সেগুলো বন্ধ করার পরেও PayPulse দিয়েই নিশ্চিত হবে। API কী ও ওয়েবহুক সিক্রেট শুধু সার্ভারে থাকে, এখানে দেখানো হয় না।
        </span>
      </p>

      <Button onClick={save} disabled={saving}>
        {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
        সেভ করুন
      </Button>
    </section>
  );
}
