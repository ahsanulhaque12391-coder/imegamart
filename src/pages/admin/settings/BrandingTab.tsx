import { useState, useEffect } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Button } from '@/components/ui/button';
import { Save, Eye, EyeOff, BarChart3, Globe, Palette, Image, CreditCard, MessageCircle, RefreshCw, Loader2, Shield, UserPlus, Pencil, Trash2, Sheet, Copy, Check, ExternalLink, ShoppingBag, Facebook, Instagram, Youtube, Share2 } from 'lucide-react';
import { getTrackingConfig, saveTrackingConfig, persistTrackingConfig, loadTrackingConfigForAdmin, adminDefaults, type TrackingConfigAdmin } from '@/lib/trackingConfig';
import { getSiteSettings, saveSiteSettings, persistSiteSettings, loadSiteSettingsFromApi, applyFavicon, type SiteSettings } from '@/lib/siteSettings';
import { useToast } from '@/hooks/use-toast';
import ImageUpload from '@/components/ui/image-upload';
import { getAdminSession, hasAdminRole } from '@/lib/adminAuth';
import { createAdminUser, getAdminUsers, updateAdminUser, deleteAdminUser, type AdminUser, type AdminRole, changePassword } from '@/services/api';
import type { Dispatch, SetStateAction } from "react";

interface Props { branding: SiteSettings; setBranding: Dispatch<SetStateAction<SiteSettings>>; saving: boolean; onSave: () => void; }

export default function BrandingTab({ branding, setBranding, saving, onSave }: Props) {
  return (
    <>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">সাইটের নাম ও ট্যাগলাইন</h3>
            <p className="text-xs text-muted-foreground">এই নাম হেডার, অ্যাডমিন প্যানেল ও লগইন পেজে দেখাবে।</p>
            <div>
              <label htmlFor="brand-name" className="text-sm font-medium mb-1 block">সাইটের নাম</label>
              <input id="brand-name" value={branding.siteName} onChange={e => setBranding({ ...branding, siteName: e.target.value })}
                className="w-full px-3 py-2 text-sm border rounded-lg bg-background" placeholder="যেমন: Desi Haat" />
            </div>
            <div>
              <label htmlFor="brand-tagline" className="text-sm font-medium mb-1 block">ট্যাগলাইন / সাবটাইটেল</label>
              <input id="brand-tagline" value={branding.siteTagline} onChange={e => setBranding({ ...branding, siteTagline: e.target.value })}
                className="w-full px-3 py-2 text-sm border rounded-lg bg-background" placeholder="যেমন: Desi Haat Administration" />
            </div>
          </div>

          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Image className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Site Logo</h3>
            </div>
            <p className="text-xs text-muted-foreground">লোগো আপলোড করুন। হেডার ও ফুটারে দেখাবে।</p>
            <ImageUpload
              value={branding.logoUrl}
              onUpload={({ url }) => setBranding({ ...branding, logoUrl: url })}
              onClear={() => setBranding({ ...branding, logoUrl: '' })}
              optimizeOptions={{ maxWidth: 640, maxHeight: 160, maxSizeMB: 0.12, quality: 0.95, fitMode: 'contain' }}
              label="লোগো আপলোড করুন"
            />
          </div>

          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Favicon</h3>
            </div>
            <p className="text-xs text-muted-foreground">ব্রাউজার ট্যাবে ছোট আইকন।</p>
            <ImageUpload
              value={branding.faviconUrl}
              onUpload={({ url }) => setBranding({ ...branding, faviconUrl: url })}
              onClear={() => setBranding({ ...branding, faviconUrl: '' })}
              optimizeOptions={{ maxWidth: 64, maxHeight: 64, maxSizeMB: 0.05, quality: 1, fitMode: 'contain', useWebP: false }}
              label="ফেভিকন আপলোড করুন"
              compact
            />
          </div>

          {/* Header Logo Sizing */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Image className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Header Logo Size & Padding</h3>
            </div>
            <p className="text-xs text-muted-foreground">হেডারে লোগোর height, padding ও max-width নিয়ন্ত্রণ করুন। পরিবর্তন সাথে সাথে দেখা যাবে।</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium mb-1 block">Mobile Height: {branding.headerLogo.heightMobile}px</label>
                <input type="range" min={24} max={80} value={branding.headerLogo.heightMobile}
                  onChange={e => setBranding({ ...branding, headerLogo: { ...branding.headerLogo, heightMobile: Number(e.target.value) } })}
                  className="w-full" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Desktop Height: {branding.headerLogo.heightDesktop}px</label>
                <input type="range" min={24} max={96} value={branding.headerLogo.heightDesktop}
                  onChange={e => setBranding({ ...branding, headerLogo: { ...branding.headerLogo, heightDesktop: Number(e.target.value) } })}
                  className="w-full" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Mobile Max Width: {branding.headerLogo.maxWidthMobile}px</label>
                <input type="range" min={80} max={320} value={branding.headerLogo.maxWidthMobile}
                  onChange={e => setBranding({ ...branding, headerLogo: { ...branding.headerLogo, maxWidthMobile: Number(e.target.value) } })}
                  className="w-full" />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Desktop Max Width: {branding.headerLogo.maxWidthDesktop}px</label>
                <input type="range" min={80} max={400} value={branding.headerLogo.maxWidthDesktop}
                  onChange={e => setBranding({ ...branding, headerLogo: { ...branding.headerLogo, maxWidthDesktop: Number(e.target.value) } })}
                  className="w-full" />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium mb-1 block">Vertical Padding: {branding.headerLogo.paddingY}px</label>
                <input type="range" min={0} max={24} value={branding.headerLogo.paddingY}
                  onChange={e => setBranding({ ...branding, headerLogo: { ...branding.headerLogo, paddingY: Number(e.target.value) } })}
                  className="w-full" />
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => setBranding({ ...branding, headerLogo: { heightMobile: 44, heightDesktop: 48, paddingY: 0, maxWidthMobile: 180, maxWidthDesktop: 220 } })}>
              <RefreshCw className="w-3 h-3 mr-1" /> Reset to defaults
            </Button>
          </div>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-success" />
              <h3 className="text-sm font-heading font-bold">WhatsApp Live Button</h3>
            </div>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-sm font-medium">Floating WhatsApp button দেখান</span>
              <div className="relative inline-flex items-center">
                <input
                  type="checkbox"
                  checked={branding.whatsappEnabled !== false}
                  onChange={e => setBranding({ ...branding, whatsappEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </div>
            </label>
            <div>
              <label htmlFor="whatsapp-url" className="text-sm font-medium mb-1 block">WhatsApp URL</label>
              <input
                id="whatsapp-url"
                value={branding.whatsappUrl}
                onChange={e => setBranding({ ...branding, whatsappUrl: e.target.value })}
                className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background"
                placeholder="https://wa.me/8801XXXXXXXXX"
                disabled={branding.whatsappEnabled === false}
              />
            </div>
          </div>

          {/* Social Media Links */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Share2 className="w-5 h-5 text-primary" />
              <h3 className="text-sm font-heading font-bold">Social Media Links (Footer)</h3>
            </div>
            <p className="text-xs text-muted-foreground">প্রতিটি প্ল্যাটফর্মের জন্য URL দিন। On থাকলে footer-এ আইকন দেখাবে। Delete দিয়ে সম্পূর্ণ মুছে ফেলুন।</p>
            <div className="space-y-2">
              {(branding.socialLinks || []).map((s, idx) => {
                const Icon = s.platform === 'facebook' ? Facebook : s.platform === 'instagram' ? Instagram : Youtube;
                const label = s.platform.charAt(0).toUpperCase() + s.platform.slice(1);
                const placeholder = s.platform === 'facebook'
                  ? 'https://facebook.com/yourpage'
                  : s.platform === 'instagram'
                    ? 'https://instagram.com/yourhandle'
                    : 'https://youtube.com/@yourchannel';
                return (
                  <div key={`${s.platform}-${idx}`} className="flex items-center gap-2 p-2 border rounded-lg bg-secondary/20">
                    <div className="w-9 h-9 rounded-full bg-background flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium mb-1">{label}</div>
                      <input
                        value={s.url}
                        onChange={e => {
                          const next = [...(branding.socialLinks || [])];
                          next[idx] = { ...next[idx], url: e.target.value };
                          setBranding({ ...branding, socialLinks: next });
                        }}
                        className="w-full px-2 py-1 text-xs border rounded font-mono bg-background"
                        placeholder={placeholder}
                      />
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0" title={s.enabled ? 'Enabled' : 'Disabled'}>
                      <input
                        type="checkbox"
                        checked={s.enabled}
                        onChange={e => {
                          const next = [...(branding.socialLinks || [])];
                          next[idx] = { ...next[idx], enabled: e.target.checked };
                          setBranding({ ...branding, socialLinks: next });
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
                    </label>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive shrink-0"
                      onClick={() => {
                        const next = (branding.socialLinks || []).filter((_, i) => i !== idx);
                        setBranding({ ...branding, socialLinks: next });
                      }}
                      title="Delete"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              {(['facebook', 'instagram', 'youtube'] as const).map(platform => {
                const exists = (branding.socialLinks || []).some(s => s.platform === platform);
                if (exists) return null;
                const Icon = platform === 'facebook' ? Facebook : platform === 'instagram' ? Instagram : Youtube;
                return (
                  <Button
                    key={platform}
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const next = [...(branding.socialLinks || []), { platform, url: '', enabled: true }];
                      setBranding({ ...branding, socialLinks: next });
                    }}
                  >
                    <Icon className="w-3 h-3 mr-1" />
                    Add {platform.charAt(0).toUpperCase() + platform.slice(1)}
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Hero Banner Overlay */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Hero Banner Overlay</h3>
            </div>
            <p className="text-xs text-muted-foreground">ব্যানারে টেক্সট ওভারলে এর ব্লার ও অপাসিটি কন্ট্রোল করুন।</p>

            <label className="flex items-center gap-2 cursor-pointer">
              <div className="relative inline-flex items-center">
                <input type="checkbox" checked={branding.heroOverlay?.enabled ?? true}
                  onChange={e => setBranding({ ...branding, heroOverlay: { ...(branding.heroOverlay || { blurLevel: 'sm', bgOpacity: 20 }), enabled: e.target.checked } })}
                  className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </div>
              <span className="text-sm font-medium">টেক্সট ওভারলে চালু</span>
            </label>

            {(branding.heroOverlay?.enabled ?? true) && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="blur-level" className="text-sm font-medium mb-1 block">Blur Level</label>
                  <select id="blur-level" value={branding.heroOverlay?.blurLevel || 'sm'}
                    onChange={e => setBranding({ ...branding, heroOverlay: { ...branding.heroOverlay, enabled: branding.heroOverlay?.enabled ?? true, bgOpacity: branding.heroOverlay?.bgOpacity ?? 20, blurLevel: e.target.value as SiteSettings['heroOverlay']['blurLevel'] } })}
                    className="w-full px-3 py-2 text-sm border rounded-lg bg-background">
                    <option value="none">None — কোন ব্লার নেই</option>
                    <option value="sm">Small — হালকা ব্লার</option>
                    <option value="md">Medium — মাঝারি ব্লার</option>
                    <option value="lg">Large — বেশি ব্লার</option>
                    <option value="xl">Extra Large — সর্বোচ্চ ব্লার</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="bg-opacity" className="text-sm font-medium mb-1 block">
                    Background Opacity: {branding.heroOverlay?.bgOpacity ?? 20}%
                  </label>
                  <input id="bg-opacity" type="range" min={0} max={50} step={5}
                    value={branding.heroOverlay?.bgOpacity ?? 20}
                    onChange={e => setBranding({ ...branding, heroOverlay: { ...branding.heroOverlay, enabled: branding.heroOverlay?.enabled ?? true, blurLevel: branding.heroOverlay?.blurLevel || 'sm', bgOpacity: Number(e.target.value) } })}
                    className="w-full accent-primary" />
                  <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5">
                    <span>স্বচ্ছ</span>
                    <span>গাঢ়</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Pagination Style Selector */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sheet className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Pagination Style</h3>
            </div>
            <p className="text-xs text-muted-foreground">প্রোডাক্ট গ্রিডের নিচে কোন ধরনের pagination দেখাবে সেটি বেছে নিন।</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {([
                { value: 'numbered', label: 'Numbered', desc: '< 1 [2] 3 4 >' },
                { value: 'rounded', label: 'Rounded', desc: 'Prev ① ② Next' },
                { value: 'minimal', label: 'Minimal', desc: '← 2/5 →' },
                { value: 'dots', label: 'Dots', desc: '← ● ● ● →' },
                { value: 'arrow', label: 'Arrow', desc: '▶ Floating' },
                { value: 'loadmore', label: 'Load More', desc: 'আরো দেখুন' },
              ] as const).map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setBranding({ ...branding, paginationStyle: opt.value })}
                  className={`p-3 rounded-lg border text-left transition-all ${
                    (branding.paginationStyle || 'numbered') === opt.value
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/20'
                      : 'border-border/40 hover:border-border'
                  }`}
                >
                  <span className="text-sm font-medium block">{opt.label}</span>
                  <span className="text-[11px] text-muted-foreground">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Live Purchase Notification Toggle */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">Live Purchase Notification</h3>
            </div>
            <p className="text-xs text-muted-foreground">সাইটে "কেউ একটি পণ্য কিনেছেন" নোটিফিকেশন দেখাবে। বন্ধ করলে নোটিফিকেশন আর আসবে না।</p>
            <label className="flex items-center gap-2 cursor-pointer">
              <div className="relative inline-flex items-center">
                <input type="checkbox" checked={branding.livePurchaseNotification !== false}
                  onChange={e => setBranding({ ...branding, livePurchaseNotification: e.target.checked })}
                  className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </div>
              <span className="text-sm font-medium">{branding.livePurchaseNotification !== false ? 'চালু আছে' : 'বন্ধ আছে'}</span>
            </label>
          </div>

          <Button onClick={onSave} className="w-full sm:w-auto" disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />} Save Branding Settings
          </Button>
    </>
  );
}
