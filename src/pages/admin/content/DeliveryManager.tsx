import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getDeliveryCharges, invalidateSettingsCache, saveSetting } from '@/services/api';
import type { DeliveryCharges } from '@/types';

const FIELDS: { key: keyof DeliveryCharges; label: string; hint?: string }[] = [
  { key: 'insideDhaka', label: 'Dhaka city (৳)' },
  { key: 'suburbDhaka', label: 'Dhaka sub-area (৳)', hint: 'Savar, Ashulia, Keraniganj, Dhamrai, Dohar, Nawabganj' },
  { key: 'outsideDhaka', label: 'Outside Dhaka (৳)' },
  { key: 'freeDeliveryMinAmount', label: 'Free delivery from (৳)', hint: 'Leave empty for no free delivery' },
];

/** The form appears only with the saved rates in it, so Save can never overwrite them with made-up ones. */
export default function DeliveryManager() {
  const [charges, setCharges] = useState<DeliveryCharges | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    invalidateSettingsCache();
    getDeliveryCharges().then(setCharges).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await saveSetting('delivery_charges', JSON.stringify(charges));
      invalidateSettingsCache();
      toast.success('Delivery charges saved');
    } catch {
      toast.error('Could not save. Check your connection or sign in again.');
    }
    setSaving(false);
  };

  if (failed) {
    return (
      <div className="space-y-3">
        <p className="text-sm" role="alert">Could not load the delivery charges.</p>
        <Button size="sm" variant="outline" onClick={load}>Try again</Button>
      </div>
    );
  }
  if (!charges) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading delivery charges" />;

  return (
    <div className="space-y-3">
      {FIELDS.map(({ key, label, hint }) => (
        <div key={key}>
          <label htmlFor={`delivery-${key}`} className="mb-1 block text-sm font-medium">{label}</label>
          <input
            id={`delivery-${key}`} type="number" min={0} className="w-full rounded-lg border px-3 py-2 text-sm"
            value={charges[key] ?? ''}
            onChange={(e) => setCharges({ ...charges, [key]: parseInt(e.target.value) || (key === 'freeDeliveryMinAmount' ? undefined : 0) })}
          />
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
      ))}
      <Button size="sm" onClick={save} disabled={saving}>
        {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />} Save
      </Button>
    </div>
  );
}
