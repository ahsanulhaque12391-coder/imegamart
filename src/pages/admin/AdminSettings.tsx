import { useState, useEffect } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Button } from '@/components/ui/button';
import { Save, Eye, EyeOff, BarChart3, Globe, Palette, Image, CreditCard, MessageCircle, RefreshCw, Loader2, Shield, UserPlus, Pencil, Trash2, Sheet, Copy, Check, ExternalLink, ShoppingBag, Facebook, Instagram, Youtube, Share2, Bell } from 'lucide-react';
import { getTrackingConfig, saveTrackingConfig, persistTrackingConfig, loadTrackingConfigForAdmin, adminDefaults, type TrackingConfigAdmin } from '@/lib/trackingConfig';
import { getSiteSettings, saveSiteSettings, persistSiteSettings, loadSiteSettingsFromApi, applyFavicon, type SiteSettings } from '@/lib/siteSettings';
import { useToast } from '@/hooks/use-toast';
import ImageUpload from '@/components/ui/image-upload';
import { getAdminSession, hasAdminRole } from '@/lib/adminAuth';
import { createAdminUser, getAdminUsers, updateAdminUser, deleteAdminUser, type AdminUser, type AdminRole, changePassword } from '@/services/api';
import BrandingTab from "./settings/BrandingTab";
import PaymentTab from "./settings/PaymentTab";
import TrackingTab from "./settings/TrackingTab";
import AlertsTab from "./settings/AlertsTab";

export default function AdminSettings() {
  const [showPassword, setShowPassword] = useState(false);
  const [activeTab, setActiveTab] = useState<'general' | 'branding' | 'payment' | 'tracking' | 'alerts' | 'sync'>('general');
  const [tracking, setTracking] = useState<TrackingConfigAdmin>(adminDefaults);
  const [branding, setBranding] = useState<SiteSettings>(getSiteSettings);
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [editingAdminId, setEditingAdminId] = useState<number | null>(null);
  const [adminForm, setAdminForm] = useState({ name: '', email: '', role: 'viewer' as AdminRole, password: '', isActive: true });
  const { toast } = useToast();
  const session = getAdminSession();
  const isMainAdmin = hasAdminRole('admin');

  const loadAdminUsers = async () => {
    if (!isMainAdmin) return;
    setLoadingAdmins(true);
    try {
      setAdminUsers(await getAdminUsers());
    } catch (err) {
      toast({ title: 'Admin users load failed', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setLoadingAdmins(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'general' && isMainAdmin) {
      void loadAdminUsers();
    }
  }, [activeTab, isMainAdmin]);

  const [saving, setSaving] = useState(false);

  // Load from API on mount
  useEffect(() => {
    loadSiteSettingsFromApi().then(setBranding).catch(() => {});
    loadTrackingConfigForAdmin().then(setTracking).catch(() => {});
  }, []);

  const handleSaveTracking = async () => {
    setSaving(true);
    try {
      await persistTrackingConfig(tracking);
      toast({ title: 'Tracking settings saved', description: 'Reload the site for changes to take effect.' });
    } catch (err) {
      saveTrackingConfig(tracking); // fallback local
      toast({ title: 'Saved locally', description: getErrorMessage(err), variant: 'destructive' });
    }
    setSaving(false);
  };

  /**
   * Merge the branding tab's current form state with the LATEST store state
   * (which may include newer edits done from the home page section editor,
   * theme engine, etc.) so saving Branding never clobbers homeSections /
   * paginationStyle / headerLogo / heroOverlay etc.
   */
  const mergedBrandingForSave = (): SiteSettings => {
    const latest = getSiteSettings();
    return {
      ...latest,
      ...branding,
      homeSections: latest.homeSections,
      paginationStyle: latest.paginationStyle,
    };
  };

  const handleSaveBranding = async () => {
    setSaving(true);
    try {
      const merged = mergedBrandingForSave();
      await persistSiteSettings(merged);
      applyFavicon(merged.faviconUrl);
      toast({ title: 'Branding settings saved', description: 'Changes saved to server.' });
    } catch (err) {
      const merged = mergedBrandingForSave();
      saveSiteSettings(merged);
      applyFavicon(merged.faviconUrl);
      toast({ title: 'Saved locally only', description: getErrorMessage(err), variant: 'destructive' });
    }
    setSaving(false);
  };

  const handleSavePayment = async () => {
    setSaving(true);
    try {
      const merged = mergedBrandingForSave();
      await persistSiteSettings(merged);
      toast({ title: 'Payment settings saved', description: 'Changes will apply to new orders immediately.' });
    } catch (err) {
      const merged = mergedBrandingForSave();
      saveSiteSettings(merged);
      toast({ title: 'Saved locally only', description: getErrorMessage(err), variant: 'destructive' });
    }
    setSaving(false);
  };

  const [copiedScript, setCopiedScript] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);

  const tabs = [
    { key: 'general' as const, label: 'General', icon: Globe },
    { key: 'branding' as const, label: 'Branding', icon: Palette },
    { key: 'payment' as const, label: 'Payment', icon: CreditCard },
    { key: 'tracking' as const, label: 'Tracking', icon: BarChart3 },
    { key: 'alerts' as const, label: 'Alerts', icon: Bell },
    { key: 'sync' as const, label: 'Google Sheets', icon: Sheet },
  ];

  return (
    <div className="space-y-6 max-w-2xl">
      <h2 className="text-xl font-heading font-bold">Settings</h2>

      <div className="flex gap-1 overflow-x-auto scrollbar-hide border-b">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors shrink-0 ${activeTab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'general' && (
        <>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">Change Password</h3>
            <div>
              <label htmlFor="settings-current-pass" className="text-sm font-medium mb-1 block">Current Password</label>
              <div className="relative">
                <input id="settings-current-pass" type={showPassword ? 'text' : 'password'} value={currentPass} onChange={e => setCurrentPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border rounded-lg pr-10 bg-background" />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center text-muted-foreground">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="settings-new-pass" className="text-sm font-medium mb-1 block">New Password</label>
              <input id="settings-new-pass" type="password" value={newPass} onChange={e => setNewPass(e.target.value)}
                className="w-full px-3 py-2 text-sm border rounded-lg bg-background" />
            </div>
            <div>
              <label htmlFor="settings-confirm-pass" className="text-sm font-medium mb-1 block">Confirm New Password</label>
              <input id="settings-confirm-pass" type="password" value={confirmPass} onChange={e => setConfirmPass(e.target.value)}
                className="w-full px-3 py-2 text-sm border rounded-lg bg-background" />
            </div>
            <Button size="sm" disabled={changingPass} onClick={async () => {
              if (!currentPass || !newPass) { toast({ title: 'Fill in every field', variant: 'destructive' }); return; }
              if (newPass !== confirmPass) { toast({ title: 'Passwords do not match', variant: 'destructive' }); return; }
              if (newPass.length < 8) { toast({ title: 'Password must be at least 8 characters', variant: 'destructive' }); return; }
              if (!/[A-Za-z]/.test(newPass) || !/[0-9]/.test(newPass)) { toast({ title: 'Password must contain both letters and numbers', variant: 'destructive' }); return; }
              setChangingPass(true);
              try {
                await changePassword(currentPass, newPass);
                toast({ title: '✅ Password updated' });
                setCurrentPass(''); setNewPass(''); setConfirmPass('');
              } catch (err) {
                toast({ title: 'Password change failed', description: getErrorMessage(err), variant: 'destructive' });
              }
              setChangingPass(false);
            }}>
              {changingPass && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
              <Save className="w-4 h-4 mr-1" /> Update Password
            </Button>
          </div>

          {isMainAdmin && (
            <div className="bg-background border rounded-lg p-4 space-y-4">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-heading font-bold">Admin / Moderator / Viewer Access</h3>
              </div>
              <p className="text-xs text-muted-foreground">Whoever you add here by email can log in and use forgot password with that email.</p>

              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium mb-1 block">Name</label>
                  <input aria-label="Admin name" value={adminForm.name} onChange={e => setAdminForm(prev => ({ ...prev, name: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg bg-background" placeholder="e.g. Hridoy" />
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">Email</label>
                  <input type="email" aria-label="Admin email" value={adminForm.email} onChange={e => setAdminForm(prev => ({ ...prev, email: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg bg-background" placeholder="user@domain.com" />
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">Role</label>
                  <select aria-label="Admin role" value={adminForm.role} onChange={e => setAdminForm(prev => ({ ...prev, role: e.target.value as AdminRole }))} className="w-full px-3 py-2 text-sm border rounded-lg bg-background">
                    <option value="admin">Admin</option>
                    <option value="moderator">Moderator</option>
                    <option value="viewer">Viewer</option>
                  </select>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">Password {editingAdminId ? '(optional)' : '(optional)'}</label>
                  <input type="text" aria-label="Admin password" value={adminForm.password} onChange={e => setAdminForm(prev => ({ ...prev, password: e.target.value }))} className="w-full px-3 py-2 text-sm border rounded-lg bg-background" placeholder="Leave blank to generate a temporary password" />
                </div>
              </div>

              {editingAdminId !== null && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={adminForm.isActive} onChange={e => setAdminForm(prev => ({ ...prev, isActive: e.target.checked }))} /> Active account
                </label>
              )}

              <div className="flex gap-2 flex-wrap">
                <Button disabled={savingAdmin} onClick={async () => {
                  if (!adminForm.name.trim() || !adminForm.email.trim()) {
                    toast({ title: 'Enter a name and email', variant: 'destructive' });
                    return;
                  }
                  setSavingAdmin(true);
                  try {
                    if (editingAdminId !== null) {
                      await updateAdminUser({ id: editingAdminId, name: adminForm.name.trim(), email: adminForm.email.trim(), role: adminForm.role, isActive: adminForm.isActive, password: adminForm.password || undefined });
                      toast({ title: '✅ Admin user updated' });
                    } else {
                      const res = await createAdminUser({ name: adminForm.name.trim(), email: adminForm.email.trim(), role: adminForm.role, password: adminForm.password || undefined });
                      toast({ title: 'It can also be reset with Forgot password.', description: res.temporaryPassword ? `Temp password: ${res.temporaryPassword}` : 'It can also be reset with Forgot password.' });
                    }
                    setAdminForm({ name: '', email: '', role: 'viewer', password: '', isActive: true });
                    setEditingAdminId(null);
                    await loadAdminUsers();
                  } catch (err) {
                    toast({ title: 'Save failed', description: getErrorMessage(err), variant: 'destructive' });
                  }
                  setSavingAdmin(false);
                }}>
                  <UserPlus className="w-4 h-4 mr-1" /> {editingAdminId !== null ? 'Update Access' : 'Add Access'}
                </Button>
                {editingAdminId !== null && (
                  <Button variant="outline" onClick={() => { setEditingAdminId(null); setAdminForm({ name: '', email: '', role: 'viewer', password: '', isActive: true }); }}>
                    Reset Form
                  </Button>
                )}
              </div>

              <div className="space-y-2">
                {loadingAdmins ? (
                  <p className="text-sm text-muted-foreground">Loading admins...</p>
                ) : adminUsers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No extra admin users yet.</p>
                ) : adminUsers.map(user => (
                  <div key={user.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border rounded-lg p-3">
                    <div>
                      <p className="text-sm font-medium">{user.name} {session?.id === user.id ? '(You)' : ''}</p>
                      <p className="text-xs text-muted-foreground">{user.email}</p>
                      <p className="text-[11px] uppercase tracking-[0.15em] text-primary mt-1">{user.role} • {Number(user.is_active) === 1 ? 'active' : 'inactive'}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => {
                        setEditingAdminId(user.id);
                        setAdminForm({ name: user.name, email: user.email, role: user.role, password: '', isActive: Number(user.is_active) === 1 });
                      }}>
                        <Pencil className="w-4 h-4 mr-1" /> Edit
                      </Button>
                      {session?.id !== user.id && (
                        <Button variant="outline" size="sm" className="text-destructive border-destructive/30 hover:bg-destructive/5" onClick={async () => {
                          if (!confirm(`"${user.name}" (${user.email})? This cannot be undone.`)) return;
                          try {
                            await deleteAdminUser(user.id);
                            toast({ title: '✅ Admin user deleted' });
                            await loadAdminUsers();
                          } catch (err) {
                            toast({ title: 'Delete failed', description: getErrorMessage(err), variant: 'destructive' });
                          }
                        }}>
                          <Trash2 className="w-4 h-4 mr-1" /> Delete
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">Site Settings</h3>
            <div>
              <label htmlFor="site-title" className="text-sm font-medium mb-1 block">Site Title</label>
              <input id="site-title" value={branding.siteName} onChange={e => setBranding({ ...branding, siteName: e.target.value })}
                className="w-full px-3 py-2 text-sm border rounded-lg bg-background" placeholder="I Mega Mart" />
            </div>
            <div>
              <label htmlFor="site-meta" className="text-sm font-medium mb-1 block">Meta Description / Tagline</label>
              <textarea id="site-meta" value={branding.siteTagline} onChange={e => setBranding({ ...branding, siteTagline: e.target.value })}
                rows={2} className="w-full px-3 py-2 text-sm border rounded-lg resize-none bg-background" placeholder="Trusted online shop in Bangladesh" />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Site Logo</label>
              <ImageUpload
                value={branding.logoUrl}
                onUpload={({ url }) => setBranding({ ...branding, logoUrl: url })}
                onClear={() => setBranding({ ...branding, logoUrl: '' })}
                optimizeOptions={{ maxWidth: 640, maxHeight: 160, maxSizeMB: 0.12, quality: 0.95, fitMode: 'contain' }}
                label="Upload / change logo"
                compact
              />
            </div>
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
              <p className="text-sm font-medium">Admin Login URL Path</p>
              {/* Deliberately not editable here. Storing the path in the database
                  published it through the public settings API and baked it into
                  the storefront bundle. It now lives only in the private .env. */}
              <p className="text-[12px] text-muted-foreground mt-1 leading-relaxed">
                The admin login path is now kept in the server's private <code className="font-mono">.env</code> file
                <code className="font-mono"> ADMIN_LOGIN_PATH</code> — not in the database.
                So the path no longer appears in the public settings API or the storefront bundle.
              </p>
              <p className="text-[12px] text-muted-foreground mt-2 leading-relaxed">
                To make a new path, run on the server:
                <code className="font-mono block mt-1">php bin/generate_admin_path.php</code>
              </p>
            </div>
            <Button size="sm" onClick={handleSaveBranding} disabled={saving}>
              {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />} Save
            </Button>
          </div>

          <div className="border border-destructive/20 rounded-lg p-4">
            <h3 className="text-sm font-heading font-bold text-destructive mb-2">Danger Zone</h3>
            <p className="text-xs text-muted-foreground mb-3">These actions are irreversible. Proceed with caution.</p>
            <Button variant="outline" size="sm" className="text-destructive border-destructive/30 hover:bg-destructive/5">Clear All Orders</Button>
          </div>
        </>
      )}


      {activeTab === 'branding' && <BrandingTab branding={branding} setBranding={setBranding} saving={saving} onSave={handleSaveBranding} />}
      {activeTab === 'payment' && <PaymentTab branding={branding} setBranding={setBranding} saving={saving} onSave={handleSavePayment} />}
      {activeTab === 'tracking' && <TrackingTab tracking={tracking} setTracking={setTracking} saving={saving} onSave={handleSaveTracking} />}
      {activeTab === 'alerts' && <AlertsTab />}

      {/* ─── Google Sheets Sync ─── */}
      {activeTab === 'sync' && (
        <>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sheet className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Google Sheets Sync</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Sync order data to Google Sheets automatically. Follow the steps below.
            </p>

            <div>
              <label htmlFor="sheet-webhook" className="text-sm font-medium mb-1 block">Google Apps Script Webhook URL</label>
              <input
                id="sheet-webhook"
                value={branding.googleSheetWebhookUrl || ''}
                onChange={e => setBranding({ ...branding, googleSheetWebhookUrl: e.target.value })}
                className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background"
                placeholder="https://script.google.com/macros/s/XXXXXX/exec"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Follow the guide below to create the URL.</p>
            </div>

            <div className="flex gap-2">
              <Button size="sm" onClick={async () => {
                setSaving(true);
                try {
                  await persistSiteSettings(branding);
                  toast({ title: '✅ Saved', description: 'Google Sheets webhook URL saved.' });
                } catch (err) {
                  saveSiteSettings(branding);
                  toast({ title: 'Saved locally', description: getErrorMessage(err), variant: 'destructive' });
                }
                setSaving(false);
              }} disabled={saving}>
                <Save className="w-3.5 h-3.5 mr-1" /> Save URL
              </Button>

              <Button size="sm" variant="outline" onClick={async () => {
                const webhookUrl = branding.googleSheetWebhookUrl?.trim();
                if (!webhookUrl) {
                  toast({ title: '❌ Error', description: 'Set the webhook URL first.', variant: 'destructive' });
                  return;
                }
                setSyncingSheets(true);
                try {
                  const { getOrders } = await import('@/services/api');
                  const orders = await getOrders();
                  const payload = orders.map((o) => ({
                    order_id: o.order_id,
                    customer_name: o.customer_name,
                    customer_phone: o.customer_phone,
                    district: o.district,
                    address: o.address,
                    products: o.items?.map((i) => `${i.product_name} (x${i.quantity})`).join(', ') || '',
                    subtotal: o.subtotal,
                    delivery: o.delivery,
                    discount: o.discount || 0,
                    total: o.total,
                    payment: o.payment,
                    payment_phone: o.payment_phone || '',
                    payment_txn_id: o.payment_txn_id || '',
                    status: o.status,
                    courier_name: o.courier_name || '',
                    tracking_number: o.tracking_number || '',
                    date: o.created_at,
                  }));
                  await fetch(webhookUrl, {
                    method: 'POST',
                    mode: 'no-cors',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ orders: payload }),
                  });
                  toast({ title: '✅ Synced!', description: `${orders.length} orders sent to Google Sheets. Check the sheet.` });
                } catch (err) {
                  toast({ title: '❌ Sync failed', description: getErrorMessage(err), variant: 'destructive' });
                }
                setSyncingSheets(false);
              }} disabled={syncingSheets || !branding.googleSheetWebhookUrl?.trim()}>
                {syncingSheets ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 mr-1" />}
                {syncingSheets ? 'Syncing...' : 'Sync now'}
              </Button>
            </div>
          </div>

          {/* Step-by-step Guide */}
          <div className="bg-background border rounded-lg p-4 space-y-4">
            <h3 className="text-sm font-heading font-bold flex items-center gap-2">
              📋 Step-by-step guide — create a Google Sheets webhook
            </h3>

            <div className="space-y-3">
              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">1</span>
                <div>
                  <p className="text-sm font-medium">Create a Google Sheet</p>
                  <p className="text-xs text-muted-foreground">
                    <a href="https://sheets.google.com" target="_blank" rel="noopener noreferrer" className="text-primary underline">sheets.google.com</a> — create a new spreadsheet there. Name it "Orders Data"।
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">2</span>
                <div>
                  <p className="text-sm font-medium">Open Apps Script</p>
                  <p className="text-xs text-muted-foreground">
                    In the sheet, from the menu choose <strong>Extensions → Apps Script</strong> .
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">3</span>
                <div>
                  <p className="text-sm font-medium">Paste the code below</p>
                  <p className="text-xs text-muted-foreground mb-2">
                    In the Apps Script editor, delete all code and paste this:
                  </p>
                  <div className="relative">
                    <pre className="bg-secondary/50 border rounded-lg p-3 text-[11px] font-mono overflow-x-auto whitespace-pre leading-relaxed max-h-64 overflow-y-auto">
{`function doPost(e) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var data = JSON.parse(e.postData.contents);
  var orders = data.orders;

  // Clear old data and set headers
  sheet.clear();
  var headers = [
    "Order ID", "Customer", "Phone", "District",
    "Address", "Products", "Subtotal", "Delivery",
    "Discount", "Total", "Payment", "Payment Phone",
    "TxnID", "Status", "Courier", "Tracking", "Date"
  ];
  sheet.getRange(1, 1, 1, headers.length)
    .setValues([headers])
    .setFontWeight("bold")
    .setBackground("#4285f4")
    .setFontColor("white");

  // Add order data
  if (orders && orders.length > 0) {
    var rows = orders.map(function(o) {
      return [
        o.order_id, o.customer_name, o.customer_phone,
        o.district, o.address, o.products,
        o.subtotal, o.delivery, o.discount, o.total,
        o.payment, o.payment_phone, o.payment_txn_id,
        o.status, o.courier_name, o.tracking_number,
        o.date
      ];
    });
    sheet.getRange(2, 1, rows.length, headers.length)
      .setValues(rows);
  }

  // Auto-resize columns
  for (var i = 1; i <= headers.length; i++) {
    sheet.autoResizeColumn(i);
  }

  return ContentService
    .createTextOutput(JSON.stringify({
      success: true,
      count: orders ? orders.length : 0
    }))
    .setMimeType(ContentService.MimeType.JSON);
}`}
                    </pre>
                    <button
                      onClick={() => {
                        const code = `function doPost(e) {\n  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();\n  var data = JSON.parse(e.postData.contents);\n  var orders = data.orders;\n\n  sheet.clear();\n  var headers = [\n    "Order ID", "Customer", "Phone", "District",\n    "Address", "Products", "Subtotal", "Delivery",\n    "Discount", "Total", "Payment", "Payment Phone",\n    "TxnID", "Status", "Courier", "Tracking", "Date"\n  ];\n  sheet.getRange(1, 1, 1, headers.length)\n    .setValues([headers])\n    .setFontWeight("bold")\n    .setBackground("#4285f4")\n    .setFontColor("white");\n\n  if (orders && orders.length > 0) {\n    var rows = orders.map(function(o) {\n      return [\n        o.order_id, o.customer_name, o.customer_phone,\n        o.district, o.address, o.products,\n        o.subtotal, o.delivery, o.discount, o.total,\n        o.payment, o.payment_phone, o.payment_txn_id,\n        o.status, o.courier_name, o.tracking_number,\n        o.date\n      ];\n    });\n    sheet.getRange(2, 1, rows.length, headers.length)\n      .setValues(rows);\n  }\n\n  for (var i = 1; i <= headers.length; i++) {\n    sheet.autoResizeColumn(i);\n  }\n\n  return ContentService\n    .createTextOutput(JSON.stringify({\n      success: true,\n      count: orders ? orders.length : 0\n    }))\n    .setMimeType(ContentService.MimeType.JSON);\n}`;
                        navigator.clipboard.writeText(code);
                        setCopiedScript(true);
                        setTimeout(() => setCopiedScript(false), 2000);
                      }}
                      className="absolute top-2 right-2 p-1.5 rounded-md bg-background border hover:bg-secondary transition-colors"
                      title="Copy code"
                    >
                      {copiedScript ? <Check className="w-3.5 h-3.5 text-primary" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">4</span>
                <div>
                  <p className="text-sm font-medium">Deploy</p>
                  <p className="text-xs text-muted-foreground">
                    In Apps Script choose <strong>Deploy → New deployment</strong> .<br />
                    Type: <strong>"Web app"</strong> .<br />
                    Execute as: <strong>"Me"</strong> .<br />
                    Who has access: <strong>"Anyone"</strong> .<br />
                    <strong>Deploy</strong> .
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">5</span>
                <div>
                  <p className="text-sm font-medium">Copy the URL</p>
                  <p className="text-xs text-muted-foreground">
                    After deploying you get a URL (e.g. <code className="bg-secondary px-1 rounded text-[10px]">https://script.google.com/macros/s/XXXXXX/exec</code>)।<br />
                    Copy it into the <strong>"Webhook URL"</strong> field above and save.
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center">6</span>
                <div>
                  <p className="text-sm font-medium">Test the sync</p>
                  <p className="text-xs text-muted-foreground">
                    <strong>"Sync now"</strong> . Open the Google Sheet to check the order data arrived.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-warning/10 border border-warning/30 rounded-lg p-3">
            <p className="text-xs text-foreground/80 flex items-start gap-1.5">
              <Shield className="w-3.5 h-3.5 shrink-0 mt-0.5 text-warning" />
              <span><strong>Note:</strong> A sync replaces the sheet's old data. Every sync sends all orders fresh.</span>
            </p>
          </div>
        </>
      )}
    </div>
  );
}
