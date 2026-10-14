import { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Save, Search, Shield, ShieldAlert, ShieldCheck, ShieldX, Plus, X, Trash2, StickyNote, Truck, Loader2, Package, PackageX, PackageCheck, AlertTriangle } from 'lucide-react';
import {
  getFraudData, saveFraudData, checkPhone, blacklistPhone, unblacklistPhone, addNote,
  getRiskLevel, type FraudData, type FraudSettings, type FraudRecord,
} from '@/lib/fraudChecker';
import { checkAllCourierFraud, type CourierFraudResult } from '@/lib/courierFraudCheck';
import { useToast } from '@/hooks/use-toast';

// Pathao merchant-panel labels; anything unlisted is shown as Pathao sent it.
const PATHAO_RATING_LABELS: Record<string, string> = {
  fraud_customer: 'প্রতারক গ্রাহক',
  risky_customer: 'ঝুঁকিপূর্ণ গ্রাহক',
  new_customer: 'নতুন গ্রাহক',
  moderate_customer: 'মোটামুটি গ্রাহক',
  good_customer: 'ভালো গ্রাহক',
  excellent_customer: 'চমৎকার গ্রাহক',
};

export default function AdminFraudChecker() {
  const [data, setData] = useState<FraudData>(getFraudData);
  const [activeTab, setActiveTab] = useState<'check' | 'blacklist' | 'settings'>('check');
  const [searchPhone, setSearchPhone] = useState('');
  const [checkedRecord, setCheckedRecord] = useState<FraudRecord | null>(null);
  const [courierResults, setCourierResults] = useState<CourierFraudResult[]>([]);
  const [courierLoading, setCourierLoading] = useState(false);
  const [newBlacklistPhone, setNewBlacklistPhone] = useState('');
  const [newBlacklistReason, setNewBlacklistReason] = useState('');
  const [newNote, setNewNote] = useState('');
  const { toast } = useToast();

  const blacklistedRecords = useMemo(() =>
    Object.values(data.records).filter(r => r.isBlacklisted),
    [data.records]
  );

  const allRecords = useMemo(() =>
    Object.values(data.records).sort((a, b) => b.riskScore - a.riskScore),
    [data.records]
  );

  const handleCheck = async () => {
    if (!searchPhone.trim()) return;
    const record = checkPhone(searchPhone);
    setCheckedRecord(record);

    // Also check courier APIs
    setCourierLoading(true);
    setCourierResults([]);
    try {
      const results = await checkAllCourierFraud(searchPhone);
      setCourierResults(results);
    } catch (err) {
      if (import.meta.env.DEV) console.error('Courier fraud check error:', err);
    } finally {
      setCourierLoading(false);
    }
  };

  const handleBlacklist = (phone: string, reason: string) => {
    blacklistPhone(phone, reason);
    setData(getFraudData());
    const record = checkPhone(phone);
    setCheckedRecord(record);
    toast({ title: 'ফোন ব্ল্যাকলিস্ট করা হয়েছে', description: phone });
  };

  const handleUnblacklist = (phone: string) => {
    unblacklistPhone(phone);
    setData(getFraudData());
    if (checkedRecord?.phone === phone) {
      setCheckedRecord(checkPhone(phone));
    }
    toast({ title: 'ব্ল্যাকলিস্ট থেকে সরানো হয়েছে' });
  };

  const handleAddNote = (phone: string) => {
    if (!newNote.trim()) return;
    addNote(phone, newNote);
    setNewNote('');
    setData(getFraudData());
    setCheckedRecord(checkPhone(phone));
    toast({ title: 'নোট যোগ করা হয়েছে' });
  };

  const handleAddToBlacklist = () => {
    if (!newBlacklistPhone.trim()) return;
    handleBlacklist(newBlacklistPhone, newBlacklistReason || 'Manually blacklisted');
    setNewBlacklistPhone('');
    setNewBlacklistReason('');
  };

  const handleSaveSettings = () => {
    saveFraudData(data);
    toast({ title: 'সেটিংস সেভ করা হয়েছে' });
  };

  const updateSettings = (updates: Partial<FraudSettings>) => {
    setData(prev => ({ ...prev, settings: { ...prev.settings, ...updates } }));
  };

  const riskBadge = (score: number) => {
    const level = getRiskLevel(score);
    if (level === 'high') return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-destructive/10 text-destructive">High Risk ({score})</span>;
    if (level === 'medium') return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">Medium ({score})</span>;
    return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">Low ({score})</span>;
  };

  const tabs = [
    { key: 'check' as const, label: 'ফোন চেক', icon: Search },
    { key: 'blacklist' as const, label: 'ব্ল্যাকলিস্ট', icon: ShieldX },
    { key: 'settings' as const, label: 'সেটিংস', icon: Shield },
  ];

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-2">
        <ShieldAlert className="w-6 h-6 text-primary" />
        <h2 className="text-xl font-heading font-bold">ফ্রড চেকার</h2>
      </div>

      <div className="flex gap-1 overflow-x-auto scrollbar-hide border-b">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors shrink-0 ${activeTab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'check' && (
        <>
          {/* Phone Search */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">কাস্টমার ফোন চেক করুন</h3>
            <div className="flex gap-2">
              <input value={searchPhone} onChange={e => setSearchPhone(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCheck()}
                className="flex-1 px-3 py-2 text-sm border rounded-lg bg-background" placeholder="01XXXXXXXXX" aria-label="যাচাই করার মোবাইল নম্বর" />
              <Button size="sm" onClick={handleCheck} disabled={courierLoading}>
                {courierLoading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Search className="w-4 h-4 mr-1" />}
                চেক করুন
              </Button>
            </div>
          </div>

          {/* Result */}
          {checkedRecord && (
            <div className="bg-background border rounded-lg p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-heading font-bold">{checkedRecord.phone}</h3>
                  <div className="mt-1">{riskBadge(checkedRecord.riskScore)}</div>
                </div>
                {checkedRecord.isBlacklisted ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-destructive font-bold flex items-center gap-1"><ShieldX className="w-3.5 h-3.5" /> ব্ল্যাকলিস্টেড</span>
                    <Button size="sm" variant="outline" onClick={() => handleUnblacklist(checkedRecord.phone)}>সরান</Button>
                  </div>
                ) : (
                  <Button size="sm" variant="destructive" onClick={() => handleBlacklist(checkedRecord.phone, 'Manually blacklisted')}>
                    <ShieldX className="w-3.5 h-3.5 mr-1" /> ব্ল্যাকলিস্ট
                  </Button>
                )}
              </div>

              {checkedRecord.blacklistReason && (
                <p className="text-xs text-destructive bg-destructive/5 px-3 py-1.5 rounded">কারণ: {checkedRecord.blacklistReason}</p>
              )}

              {/* Local Order Stats */}
              <div>
                <h4 className="text-xs font-bold text-muted-foreground mb-2 flex items-center gap-1">
                  <Package className="w-3 h-3" /> লোকাল অর্ডার হিস্ট্রি
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="border rounded-lg p-3 text-center">
                    <p className="text-lg font-bold">{checkedRecord.totalOrders}</p>
                    <p className="text-[10px] text-muted-foreground">মোট অর্ডার</p>
                  </div>
                  <div className="border rounded-lg p-3 text-center">
                    <p className="text-lg font-bold text-green-600">{checkedRecord.completedOrders}</p>
                    <p className="text-[10px] text-muted-foreground">সম্পন্ন</p>
                  </div>
                  <div className="border rounded-lg p-3 text-center">
                    <p className="text-lg font-bold text-amber-600">{checkedRecord.cancelledOrders}</p>
                    <p className="text-[10px] text-muted-foreground">বাতিল</p>
                  </div>
                  <div className="border rounded-lg p-3 text-center">
                    <p className="text-lg font-bold text-destructive">{checkedRecord.returnedOrders}</p>
                    <p className="text-[10px] text-muted-foreground">রিটার্ন</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">মোট খরচ:</span> <strong>৳{checkedRecord.totalSpent.toLocaleString()}</strong></div>
                <div><span className="text-muted-foreground">শেষ অর্ডার:</span> <strong>{checkedRecord.lastOrderDate || 'নেই'}</strong></div>
              </div>

              {/* ─── Courier Fraud Check Results ─── */}
              <div className="border-t pt-4 space-y-3">
                <h4 className="text-xs font-bold flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-primary" /> কুরিয়ার ডেলিভারি হিস্ট্রি
                </h4>

                {courierLoading && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground py-3">
                    <Loader2 className="w-4 h-4 animate-spin" /> কুরিয়ার API চেক হচ্ছে...
                  </div>
                )}

                {!courierLoading && courierResults.length === 0 && (
                  <p className="text-xs text-muted-foreground py-2">
                    কোনো কুরিয়ার API কনফিগার করা নেই। Courier সেটিংসে API Key সেট করুন।
                  </p>
                )}

                {courierResults.map((cr) => (
                  <div key={cr.source} className="border rounded-lg p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold capitalize">{cr.source}</span>
                        {cr.flagged && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-destructive/10 text-destructive flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> ফ্রড ফ্ল্যাগড
                          </span>
                        )}
                      </div>
                      {cr.available && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                          ডাটা পাওয়া গেছে
                        </span>
                      )}
                    </div>

                    {cr.error && !cr.available && (
                      <p className="text-xs text-muted-foreground">{cr.error}</p>
                    )}

                    {cr.available && cr.rating && (
                      <p className="text-sm">
                        Pathao রেটিং:{' '}
                        <span className={`font-bold ${cr.flagged ? 'text-destructive' : 'text-foreground'}`}>
                          {PATHAO_RATING_LABELS[cr.rating] ?? cr.rating.replace(/_/g, ' ')}
                        </span>
                      </p>
                    )}

                    {cr.available && !cr.rating && (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="bg-green-50 dark:bg-green-950/30 rounded-lg p-2.5 text-center">
                            <PackageCheck className="w-4 h-4 mx-auto text-green-600 mb-1" />
                            <p className="text-lg font-bold text-green-600">{cr.totalDelivered}</p>
                            <p className="text-[10px] text-muted-foreground">ডেলিভারি</p>
                          </div>
                          <div className="bg-destructive/5 rounded-lg p-2.5 text-center">
                            <PackageX className="w-4 h-4 mx-auto text-destructive mb-1" />
                            <p className="text-lg font-bold text-destructive">{cr.totalReturned}</p>
                            <p className="text-[10px] text-muted-foreground">রিটার্ন</p>
                          </div>
                          <div className="bg-amber-50 dark:bg-amber-950/30 rounded-lg p-2.5 text-center">
                            <Package className="w-4 h-4 mx-auto text-amber-600 mb-1" />
                            <p className="text-lg font-bold text-amber-600">{cr.totalCancelled}</p>
                            <p className="text-[10px] text-muted-foreground">বাতিল</p>
                          </div>
                          <div className="bg-secondary rounded-lg p-2.5 text-center">
                            <Truck className="w-4 h-4 mx-auto text-foreground mb-1" />
                            <p className="text-lg font-bold">{cr.totalParcels}</p>
                            <p className="text-[10px] text-muted-foreground">মোট পার্সেল</p>
                          </div>
                        </div>

                        {/* Rate bars */}
                        <div className="space-y-2">
                          <div>
                            <div className="flex justify-between text-[10px] mb-1">
                              <span className="text-muted-foreground">ডেলিভারি রেট</span>
                              <span className="font-bold text-green-600">{cr.deliveryRate}%</span>
                            </div>
                            <div className="h-2 bg-secondary rounded-full overflow-hidden">
                              <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${cr.deliveryRate}%` }} />
                            </div>
                          </div>
                          <div>
                            <div className="flex justify-between text-[10px] mb-1">
                              <span className="text-muted-foreground">রিটার্ন রেট</span>
                              <span className={`font-bold ${cr.returnRate > 30 ? 'text-destructive' : cr.returnRate > 15 ? 'text-amber-600' : 'text-green-600'}`}>{cr.returnRate}%</span>
                            </div>
                            <div className="h-2 bg-secondary rounded-full overflow-hidden">
                              <div className={`h-full rounded-full transition-all ${cr.returnRate > 30 ? 'bg-destructive' : cr.returnRate > 15 ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${cr.returnRate}%` }} />
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>

              {/* Notes */}
              <div className="border-t pt-3 space-y-2">
                <h4 className="text-xs font-bold flex items-center gap-1"><StickyNote className="w-3 h-3" /> নোটস</h4>
                {checkedRecord.notes.length > 0 ? (
                  <ul className="space-y-1">
                    {checkedRecord.notes.map((n, i) => <li key={i} className="text-xs text-muted-foreground bg-secondary/50 px-2 py-1 rounded">{n}</li>)}
                  </ul>
                ) : <p className="text-xs text-muted-foreground">কোনো নোট নেই।</p>}
                <div className="flex gap-2">
                  <input value={newNote} onChange={e => setNewNote(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleAddNote(checkedRecord.phone)}
                    className="flex-1 px-2.5 py-1.5 text-xs border rounded-md bg-background" placeholder="নোট যোগ করুন..." />
                  <Button size="sm" variant="outline" onClick={() => handleAddNote(checkedRecord.phone)}>যোগ করুন</Button>
                </div>
              </div>
            </div>
          )}

          {/* All Records */}
          {allRecords.length > 0 && (
            <div className="bg-background border rounded-lg p-4">
              <h3 className="text-sm font-heading font-bold mb-3">সকল রেকর্ড ({allRecords.length})</h3>
              <div className="space-y-1 max-h-64 overflow-y-auto">
                {allRecords.map(r => (
                  <button key={r.phone} onClick={() => { setSearchPhone(r.phone); setCheckedRecord(checkPhone(r.phone)); setCourierResults([]); }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-md hover:bg-secondary/50 text-left transition-colors">
                    <div className="flex items-center gap-2">
                      {r.isBlacklisted ? <ShieldX className="w-3.5 h-3.5 text-destructive" /> : <ShieldCheck className="w-3.5 h-3.5 text-green-600" />}
                      <span className="text-sm font-mono">{r.phone}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-muted-foreground">{r.totalOrders} অর্ডার</span>
                      {riskBadge(r.riskScore)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {activeTab === 'blacklist' && (
        <>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">ব্ল্যাকলিস্টে যোগ করুন</h3>
            <div className="grid sm:grid-cols-2 gap-2">
              <input value={newBlacklistPhone} onChange={e => setNewBlacklistPhone(e.target.value)}
                className="px-3 py-2 text-sm border rounded-lg bg-background" placeholder="ফোন নম্বর" />
              <input value={newBlacklistReason} onChange={e => setNewBlacklistReason(e.target.value)}
                className="px-3 py-2 text-sm border rounded-lg bg-background" placeholder="কারণ (ঐচ্ছিক)" />
            </div>
            <Button size="sm" onClick={handleAddToBlacklist} disabled={!newBlacklistPhone.trim()}>
              <Plus className="w-4 h-4 mr-1" /> ব্ল্যাকলিস্টে যোগ করুন
            </Button>
          </div>

          <div className="bg-background border rounded-lg p-4">
            <h3 className="text-sm font-heading font-bold mb-3">ব্ল্যাকলিস্টেড নম্বর ({blacklistedRecords.length})</h3>
            {blacklistedRecords.length === 0 ? (
              <p className="text-sm text-muted-foreground">কোনো ব্ল্যাকলিস্টেড নম্বর নেই।</p>
            ) : (
              <div className="space-y-2">
                {blacklistedRecords.map(r => (
                  <div key={r.phone} className="flex items-center justify-between px-3 py-2.5 border rounded-lg">
                    <div>
                      <p className="text-sm font-mono font-medium">{r.phone}</p>
                      <p className="text-[10px] text-muted-foreground">{r.blacklistReason} • {r.cancelledOrders} বাতিল, {r.returnedOrders} রিটার্ন</p>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => handleUnblacklist(r.phone)}>
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'settings' && (
        <>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-heading font-bold">ফ্রড চেকার</h3>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={data.settings.enabled}
                  onChange={e => updateSettings({ enabled: e.target.checked })}
                  className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium mb-1 block">অটো-ব্লক (বাতিলের পর)</label>
                <input type="number" value={data.settings.autoblockAfterCancels}
                  onChange={e => updateSettings({ autoblockAfterCancels: +e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg bg-background" min={1} />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">অটো-ব্লক (রিটার্নের পর)</label>
                <input type="number" value={data.settings.autoblockAfterReturns}
                  onChange={e => updateSettings({ autoblockAfterReturns: +e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg bg-background" min={1} />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">High risk থ্রেশহোল্ড (0-100)</label>
                <input type="number" value={data.settings.highRiskThreshold}
                  onChange={e => updateSettings({ highRiskThreshold: +e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg bg-background" min={0} max={100} />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Medium risk থ্রেশহোল্ড (0-100)</label>
                <input type="number" value={data.settings.mediumRiskThreshold}
                  onChange={e => updateSettings({ mediumRiskThreshold: +e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg bg-background" min={0} max={100} />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={data.settings.codBlockForHighRisk}
                onChange={e => updateSettings({ codBlockForHighRisk: e.target.checked })}
                className="rounded" />
              High-risk কাস্টমারদের জন্য COD ব্লক করুন
            </label>
          </div>

          <Button onClick={handleSaveSettings} className="w-full sm:w-auto">
            <Save className="w-4 h-4 mr-1" /> সেটিংস সেভ করুন
          </Button>
        </>
      )}
    </div>
  );
}
