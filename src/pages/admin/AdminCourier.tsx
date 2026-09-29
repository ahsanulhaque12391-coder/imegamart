import { useState, useEffect } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Button } from '@/components/ui/button';
import { Save, Truck, Package, CheckCircle2, AlertTriangle, Wifi, RefreshCw, CreditCard, Loader2, Plus, Zap } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { invalidateCourierCache } from '@/lib/courierConfig';
import { authFetch } from '@/lib/apiFetch';

const API_BASE = '/api';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function courierApi(body: Record<string, unknown>) {
  const res = await authFetch(`${API_BASE}/courier/courier.php`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  return res.json();
}

async function paymentApi(body: Record<string, unknown>) {
  try {
    const res = await authFetch(`${API_BASE}/courier/payment.php`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
    const text = await res.text();
    if (!text || text.trim() === '') {
      return { success: false, error: 'সার্ভার থেকে খালি রেসপন্স। payment_settings টেবিল আছে কিনা চেক করুন (setup.php রান করুন)।' };
    }
    try {
      return JSON.parse(text);
    } catch {
      if (import.meta.env.DEV) console.error('Payment API non-JSON response:', text.substring(0, 300));
      return { success: false, error: 'সার্ভার থেকে ভুল রেসপন্স এসেছে। সার্ভার লগ চেক করুন।' };
    }
  } catch (err) {
    return { success: false, error: getErrorMessage(err) || 'নেটওয়ার্ক ত্রুটি' };
  }
}

type Tab = 'pathao' | 'steadfast' | 'redx' | 'bkash' | 'delivery';

interface RedXCreds {
  api_token: string; store_id: string; base_url: string;
}

interface CourierCreds {
  client_id: string; client_secret: string; username: string; password: string; base_url: string; store_id: string;
}
interface SteadfastCreds {
  api_key: string; secret_key: string; base_url: string;
}
interface BkashCreds {
  app_key: string; app_secret: string; username: string; password: string; base_url: string;
}

export default function AdminCourier() {
  const [activeTab, setActiveTab] = useState<Tab>('pathao');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState('');
  const { toast } = useToast();

  // Pathao
  const [pathaoEnabled, setPathaoEnabled] = useState(false);
  const [pathaoDefault, setPathaoDefault] = useState(false);
  const [pathaoCreds, setPathaoCreds] = useState<CourierCreds>({ client_id: '', client_secret: '', username: '', password: '', base_url: 'https://api-hermes.pathao.com/aladdin/api/v1', store_id: '' });

  // Steadfast
  const [steadfastEnabled, setSteadfastEnabled] = useState(false);
  const [steadfastDefault, setSteadfastDefault] = useState(false);
  const [steadfastCreds, setSteadfastCreds] = useState<SteadfastCreds>({ api_key: '', secret_key: '', base_url: 'https://portal.packzy.com/api/v1' });

  // RedX
  const [redxEnabled, setRedxEnabled] = useState(false);
  const [redxDefault, setRedxDefault] = useState(false);
  const [redxCreds, setRedxCreds] = useState<RedXCreds>({ api_token: '', store_id: '', base_url: 'https://openapi.redx.com.bd/v1.0.0-beta' });

  // bKash
  const [bkashEnabled, setBkashEnabled] = useState(false);
  const [bkashMode, setBkashMode] = useState<'live' | 'sandbox'>('live');
  const [bkashPaymentType, setBkashPaymentType] = useState<'merchant' | 'number'>('number');
  const [bkashCreds, setBkashCreds] = useState<BkashCreds>({ app_key: '', app_secret: '', username: '', password: '', base_url: 'https://tokenized.pay.bka.sh/v1.2.0-beta' });

  // Delivery charges
  const [deliveryCharges, setDeliveryCharges] = useState({ insideDhaka: 60, outsideDhaka: 120, suburbDhaka: 80, freeDeliveryMinAmount: 2000 });

  useEffect(() => { loadSettings(); }, []);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const safeFetch = async (url: string) => {
        try {
          const r = await authFetch(url);
          const text = await r.text();
          if (!text || text.trim() === '') return { success: false, data: {} };
          try { return JSON.parse(text); } catch { return { success: false, data: {} }; }
        } catch { return { success: false, data: {} }; }
      };
      const [courierRes, paymentRes] = await Promise.all([
        safeFetch(`${API_BASE}/courier/courier.php`),
        safeFetch(`${API_BASE}/courier/payment.php`),
      ]);

      if (courierRes?.data?.pathao) {
        const p = courierRes.data.pathao;
        setPathaoEnabled(p.enabled);
        setPathaoDefault(p.is_default);
        setPathaoCreds(prev => ({ ...prev, ...p.credentials }));
      }
      if (courierRes?.data?.steadfast) {
        const s = courierRes.data.steadfast;
        setSteadfastEnabled(s.enabled);
        setSteadfastDefault(s.is_default);
        setSteadfastCreds(prev => ({ ...prev, ...s.credentials }));
      }
      if (courierRes?.data?.redx) {
        const r = courierRes.data.redx;
        setRedxEnabled(r.enabled);
        setRedxDefault(r.is_default);
        setRedxCreds(prev => ({ ...prev, ...r.credentials }));
      }
      if (paymentRes?.data?.bkash) {
        const b = paymentRes.data.bkash;
        setBkashEnabled(b.enabled);
        setBkashMode((b.mode as 'live' | 'sandbox') || 'live');
        setBkashPaymentType(b.payment_type || 'number');
        setBkashCreds(prev => ({ ...prev, ...b.credentials }));
      }
    } catch { /* first time — no settings yet */ }
    setLoading(false);
  };

  const saveCourierSettings = async (name: string, credentials: object, enabled: boolean, isDefault: boolean) => {
    setSaving(true);
    const res = await courierApi({ action: 'save_settings', courier_name: name, credentials, enabled, is_default: isDefault });
    setSaving(false);
    if (res.success) {
      invalidateCourierCache();
      toast({ title: '✅ সেভ হয়েছে', description: `${name} সেটিংস আপডেট হয়েছে।` });
    } else {
      toast({ title: '❌ ত্রুটি', description: res.error, variant: 'destructive' });
    }
  };

  const savePaymentSettings = async (name: string, credentials: object, enabled: boolean, mode: string, paymentType?: string) => {
    setSaving(true);
    const res = await paymentApi({ action: 'save_settings', gateway_name: name, credentials, enabled, mode, payment_type: paymentType });
    setSaving(false);
    if (res.success) {
      await loadSettings();
      toast({ title: '✅ সেভ হয়েছে', description: `${name} পেমেন্ট সেটিংস আপডেট হয়েছে।` });
    } else {
      toast({ title: '❌ ত্রুটি', description: res.error, variant: 'destructive' });
    }
  };

  const testConnection = async (name: string) => {
    setTesting(name);
    const res = await courierApi({ action: 'test_connection', courier_name: name });
    setTesting('');
    if (res.success) {
      toast({ title: `✅ ${name} সংযুক্ত!`, description: res.message || 'Connection successful' });
    } else {
      toast({ title: `❌ ${name} সংযোগ ব্যর্থ`, description: res.error, variant: 'destructive' });
    }
  };

  const tabs = [
    { key: 'pathao' as const, label: 'Pathao', icon: Truck },
    { key: 'steadfast' as const, label: 'Steadfast', icon: Package },
    { key: 'redx' as const, label: 'RedX', icon: Zap },
    { key: 'bkash' as const, label: 'bKash', icon: CreditCard },
    { key: 'delivery' as const, label: 'Delivery Charges', icon: CheckCircle2 },
  ];

  const InputField = ({ label, value, onChange, type = 'text', placeholder = '', mono = false, hint = '' }: {
    label: string;
    value: string | number;
    onChange: (value: string) => void;
    type?: string;
    placeholder?: string;
    mono?: boolean;
    hint?: string;
  }) => {
    const inputId = `courier-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return (
      <div>
        <label htmlFor={inputId} className="text-sm font-medium mb-1 block">{label}</label>
        <input id={inputId} type={type} value={value} onChange={e => onChange(e.target.value)}
          className={`w-full px-3 py-2 text-sm border rounded-lg bg-background ${mono ? 'font-mono text-xs' : ''}`} placeholder={placeholder} />
        {hint && <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>}
      </div>
    );
  };

  /** A switch. `ariaLabel` names it when there is no visible label beside it. */
  const Toggle = ({ checked, onChange, label, ariaLabel }: { checked: boolean; onChange: (v: boolean) => void; label: string; ariaLabel?: string }) => (
    <label className="flex items-center gap-2 cursor-pointer">
      <div className="relative inline-flex items-center">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} aria-label={label ? undefined : ariaLabel} className="sr-only peer" />
        <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
      </div>
      <span className="text-sm font-medium">{label}</span>
    </label>
  );

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-heading font-bold !mb-0">Courier & Payment Integration</h2>
      </div>

      <div className="flex gap-1 overflow-x-auto scrollbar-hide border-b">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors shrink-0 ${activeTab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {/* ─── Pathao ─── */}
      {activeTab === 'pathao' && (
        <div className="space-y-4">
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-primary" />
                <h3 className="text-sm font-heading font-bold">Pathao Courier</h3>
              </div>
              <Toggle checked={pathaoEnabled} onChange={setPathaoEnabled} label="" ariaLabel="Pathao চালু" />
            </div>
            <p className="text-xs text-muted-foreground">OAuth2 Password Grant — সার্ভার-সাইড টোকেন ম্যানেজমেন্ট ও অটো রিফ্রেশ।</p>

            <div className="space-y-2.5">
              <InputField label="Client ID" value={pathaoCreds.client_id} onChange={(v: string) => setPathaoCreds(p => ({ ...p, client_id: v }))} placeholder="Pathao Merchant Panel থেকে পাবেন" mono />
              <InputField label="Client Secret" value={pathaoCreds.client_secret} onChange={(v: string) => setPathaoCreds(p => ({ ...p, client_secret: v }))} type="password" placeholder="••••••••" mono />
              <InputField label="Username (Email)" value={pathaoCreds.username} onChange={(v: string) => setPathaoCreds(p => ({ ...p, username: v }))} placeholder="merchant@example.com" />
              <InputField label="Password" value={pathaoCreds.password} onChange={(v: string) => setPathaoCreds(p => ({ ...p, password: v }))} type="password" />
              <InputField label="Store ID" value={pathaoCreds.store_id} onChange={(v: string) => setPathaoCreds(p => ({ ...p, store_id: v }))} placeholder="Pathao Store ID (Test Connection করলে পাবেন)" mono
                hint="Pathao Merchant Panel → Stores থেকে Store ID কপি করুন। Test Connection করলেও Store ID দেখাবে।" />
              <InputField label="API Base URL" value={pathaoCreds.base_url} onChange={(v: string) => setPathaoCreds(p => ({ ...p, base_url: v }))} mono
                hint="Production: https://api-hermes.pathao.com/aladdin/api/v1" />
              <Toggle checked={pathaoDefault} onChange={v => { setPathaoDefault(v); if (v) { setSteadfastDefault(false); setRedxDefault(false); } }} label="ডিফল্ট কুরিয়ার" />
            </div>

            <div className="flex gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => testConnection('pathao')} disabled={testing === 'pathao' || !pathaoCreds.client_id}>
                {testing === 'pathao' ? <RefreshCw className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Wifi className="w-3.5 h-3.5 mr-1" />}
                {testing === 'pathao' ? 'টেস্ট হচ্ছে...' : 'কানেকশন টেস্ট'}
              </Button>
              <Button size="sm" onClick={() => saveCourierSettings('pathao', pathaoCreds, pathaoEnabled, pathaoDefault)} disabled={saving}>
                <Save className="w-3.5 h-3.5 mr-1" /> সেভ
              </Button>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="text-xs text-amber-800 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span><strong>Credentials কোথায় পাবেন:</strong> <a href="https://merchant.pathao.com" target="_blank" rel="noopener noreferrer" className="underline font-medium">Pathao Merchant Panel</a> → Developer API → Merchant API Credentials</span>
            </p>
          </div>
        </div>
      )}

      {/* ─── Steadfast ─── */}
      {activeTab === 'steadfast' && (
        <div className="space-y-4">
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-primary" />
                <h3 className="text-sm font-heading font-bold">Steadfast Courier</h3>
              </div>
              <Toggle checked={steadfastEnabled} onChange={setSteadfastEnabled} label="" ariaLabel="Steadfast চালু" />
            </div>
            <p className="text-xs text-muted-foreground">API Key + Secret Key হেডার authentication — সার্ভার-সাইড প্রক্সি।</p>

            <div className="space-y-2.5">
              <InputField label="API Key" value={steadfastCreds.api_key} onChange={(v: string) => setSteadfastCreds(p => ({ ...p, api_key: v }))} placeholder="Steadfast Portal থেকে পাবেন" mono />
              <InputField label="Secret Key" value={steadfastCreds.secret_key} onChange={(v: string) => setSteadfastCreds(p => ({ ...p, secret_key: v }))} type="password" mono />
              <InputField label="API Base URL" value={steadfastCreds.base_url} onChange={(v: string) => setSteadfastCreds(p => ({ ...p, base_url: v }))} mono
                hint="Default: https://portal.packzy.com/api/v1" />
              <Toggle checked={steadfastDefault} onChange={v => { setSteadfastDefault(v); if (v) { setPathaoDefault(false); setRedxDefault(false); } }} label="ডিফল্ট কুরিয়ার" />
            </div>

            <div className="flex gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => testConnection('steadfast')} disabled={testing === 'steadfast' || !steadfastCreds.api_key}>
                {testing === 'steadfast' ? <RefreshCw className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Wifi className="w-3.5 h-3.5 mr-1" />}
                {testing === 'steadfast' ? 'টেস্ট হচ্ছে...' : 'কানেকশন টেস্ট'}
              </Button>
              <Button size="sm" onClick={() => saveCourierSettings('steadfast', steadfastCreds, steadfastEnabled, steadfastDefault)} disabled={saving}>
                <Save className="w-3.5 h-3.5 mr-1" /> সেভ
              </Button>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="text-xs text-amber-800 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span><strong>Credentials কোথায় পাবেন:</strong> <a href="https://portal.packzy.com" target="_blank" rel="noopener noreferrer" className="underline font-medium">Steadfast Portal</a> → Settings → API</span>
            </p>
          </div>
        </div>
      )}

      {/* ─── RedX ─── */}
      {activeTab === 'redx' && (
        <div className="space-y-4">
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-primary" />
                <h3 className="text-sm font-heading font-bold">RedX Courier</h3>
              </div>
              <Toggle checked={redxEnabled} onChange={setRedxEnabled} label="" ariaLabel="Redx চালু" />
            </div>
            <p className="text-xs text-muted-foreground">API Access Token authentication — সার্ভার-সাইড প্রক্সি।</p>

            <div className="space-y-2.5">
              <InputField label="API Access Token" value={redxCreds.api_token} onChange={(v: string) => setRedxCreds(p => ({ ...p, api_token: v }))} type="password" placeholder="RedX Merchant Panel থেকে পাবেন" mono />
              <InputField label="Store ID (Optional)" value={redxCreds.store_id} onChange={(v: string) => setRedxCreds(p => ({ ...p, store_id: v }))} placeholder="Pickup Store ID" mono />
              <InputField label="API Base URL" value={redxCreds.base_url} onChange={(v: string) => setRedxCreds(p => ({ ...p, base_url: v }))} mono
                hint="Default: https://openapi.redx.com.bd/v1.0.0-beta" />
              <Toggle checked={redxDefault} onChange={v => { setRedxDefault(v); if (v) { setPathaoDefault(false); setSteadfastDefault(false); } }} label="ডিফল্ট কুরিয়ার" />
            </div>

            <div className="flex gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => testConnection('redx')} disabled={testing === 'redx' || !redxCreds.api_token}>
                {testing === 'redx' ? <RefreshCw className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Wifi className="w-3.5 h-3.5 mr-1" />}
                {testing === 'redx' ? 'টেস্ট হচ্ছে...' : 'কানেকশন টেস্ট'}
              </Button>
              <Button size="sm" onClick={() => saveCourierSettings('redx', redxCreds, redxEnabled, redxDefault)} disabled={saving}>
                <Save className="w-3.5 h-3.5 mr-1" /> সেভ
              </Button>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="text-xs text-amber-800 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span><strong>Credentials কোথায় পাবেন:</strong> <a href="https://redx.com.bd" target="_blank" rel="noopener noreferrer" className="underline font-medium">RedX Merchant Panel</a> → API Settings → Access Token</span>
            </p>
          </div>
        </div>
      )}

      {/* ─── bKash ─── */}
      {activeTab === 'bkash' && (
        <div className="space-y-4">
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-primary" />
                <h3 className="text-sm font-heading font-bold">bKash Payment</h3>
              </div>
              <Toggle checked={bkashEnabled} onChange={setBkashEnabled} label="" />
            </div>

            {/* Payment Type Selection */}
            <div>
              <label className="text-sm font-medium mb-2 block">পেমেন্ট টাইপ</label>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setBkashPaymentType('number')}
                  className={`p-3 border rounded-lg text-left transition-colors ${bkashPaymentType === 'number' ? 'border-primary bg-primary/5' : 'hover:border-foreground/20'}`}>
                  <p className="text-sm font-medium">📱 নম্বর পেমেন্ট</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Send Money নম্বর (Nagad এর মতো)</p>
                </button>
                <button onClick={() => setBkashPaymentType('merchant')}
                  className={`p-3 border rounded-lg text-left transition-colors ${bkashPaymentType === 'merchant' ? 'border-primary bg-primary/5' : 'hover:border-foreground/20'}`}>
                  <p className="text-sm font-medium">🏪 Merchant API</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Tokenized Checkout (API)</p>
                </button>
              </div>
            </div>

            {bkashPaymentType === 'merchant' && (
              <div className="space-y-2.5">
                <p className="text-xs text-muted-foreground">bKash Tokenized Checkout — সার্ভার-সাইড payment verification সহ।</p>
                <div>
                  <label htmlFor="bkash-mode" className="text-sm font-medium mb-1 block">Mode</label>
                  <select id="bkash-mode" value={bkashMode} onChange={e => setBkashMode(e.target.value as 'live' | 'sandbox')}
                    className="w-full px-3 py-2 text-sm border rounded-lg bg-background">
                    <option value="live">🟢 Live (Production)</option>
                    <option value="sandbox">🟡 Sandbox (Testing)</option>
                  </select>
                </div>
                <InputField label="App Key" value={bkashCreds.app_key} onChange={(v: string) => setBkashCreds(p => ({ ...p, app_key: v }))} mono placeholder="bKash Merchant থেকে পাবেন" />
                <InputField label="App Secret" value={bkashCreds.app_secret} onChange={(v: string) => setBkashCreds(p => ({ ...p, app_secret: v }))} type="password" mono />
                <InputField label="Username" value={bkashCreds.username} onChange={(v: string) => setBkashCreds(p => ({ ...p, username: v }))} placeholder="bKash API Username" />
                <InputField label="Password" value={bkashCreds.password} onChange={(v: string) => setBkashCreds(p => ({ ...p, password: v }))} type="password" />
              </div>
            )}

            {bkashPaymentType === 'number' && (
              <div className="space-y-2.5">
                <p className="text-xs text-muted-foreground">কাস্টমার আপনার bKash নম্বরে Send Money করবে, তারপর ট্রানজেকশন আইডি দিবে — Nagad এর মতোই।</p>
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3">
                  <p className="text-xs text-muted-foreground">💡 bKash নম্বর Settings → Payment ট্যাব থেকে সেট করুন (পেমেন্ট নম্বর ফিল্ড)। bKash ও Nagad দুটোর জন্য একই নম্বর ব্যবহার হবে।</p>
                </div>
              </div>
            )}

            <Button size="sm" onClick={() => savePaymentSettings('bkash', bkashPaymentType === 'merchant' ? bkashCreds : {}, bkashEnabled, bkashMode, bkashPaymentType)} disabled={saving}>
              <Save className="w-3.5 h-3.5 mr-1" /> সেভ
            </Button>
          </div>

          {bkashPaymentType === 'merchant' && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-1">
              <p className="text-xs text-blue-800 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span><strong>bKash Merchant Account প্রয়োজন:</strong> <a href="https://developer.bka.sh" target="_blank" rel="noopener noreferrer" className="underline font-medium">bKash Developer Portal</a> থেকে API credentials পাবেন।</span>
              </p>
            </div>
          )}
        </div>
      )}

      {/* ─── Delivery Charges ─── */}
      {activeTab === 'delivery' && (
        <div className="space-y-4">
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">ডেলিভারি চার্জ সেটিংস</h3>
            <p className="text-xs text-muted-foreground">অ্যাডমিন ম্যানুয়ালি ডেলিভারি চার্জ সেট করতে পারবেন। কুরিয়ার API চার্জের উপর এটি priority পাবে।</p>

            <div className="grid grid-cols-2 gap-3">
              <InputField label="ঢাকা সিটি (৳)" value={deliveryCharges.insideDhaka} onChange={(v: string) => setDeliveryCharges(p => ({ ...p, insideDhaka: Number(v) }))} type="number" />
              <InputField label="ঢাকা সাবার্ব (৳)" value={deliveryCharges.suburbDhaka} onChange={(v: string) => setDeliveryCharges(p => ({ ...p, suburbDhaka: Number(v) }))} type="number" />
              <InputField label="ঢাকার বাইরে (৳)" value={deliveryCharges.outsideDhaka} onChange={(v: string) => setDeliveryCharges(p => ({ ...p, outsideDhaka: Number(v) }))} type="number" />
              <InputField label="ফ্রি ডেলিভারি মিনিমাম (৳)" value={deliveryCharges.freeDeliveryMinAmount} onChange={(v: string) => setDeliveryCharges(p => ({ ...p, freeDeliveryMinAmount: Number(v) }))} type="number" />
            </div>

            <Button size="sm" onClick={async () => {
              setSaving(true);
              try {
                await authFetch(`${API_BASE}/settings.php`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ key: 'delivery_charges', value: deliveryCharges }) });
                toast({ title: '✅ সেভ হয়েছে', description: 'ডেলিভারি চার্জ আপডেট হয়েছে।' });
              } catch { toast({ title: '❌ ত্রুটি', variant: 'destructive' }); }
              setSaving(false);
            }} disabled={saving}>
              <Save className="w-3.5 h-3.5 mr-1" /> সেভ
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
