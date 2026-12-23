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
import { isCountedForTesting, leaveBrowserOut } from '@/lib/staffBrowser';

interface Props { tracking: TrackingConfigAdmin; setTracking: Dispatch<SetStateAction<TrackingConfigAdmin>>; saving: boolean; onSave: () => void; }

export default function TrackingTab({ tracking, setTracking, saving, onSave }: Props) {
  const [leftOut, setLeftOut] = useState(() => !isCountedForTesting());
  return (
    <>
          {/* The shop's own visits: a cookie in this browser, so there is nothing to save */}
          <div className="bg-background border rounded-lg p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-heading font-bold">Leave this browser out of tracking</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {leftOut
                    ? 'Your own visits and test orders from here do not go to Meta, TikTok, Google or Clarity. Every browser an admin signs in on is left out.'
                    : 'For up to 24 hours this browser is counted like a customer\'s, so you can test the tags: open the shop page again to start. After that it is left out again.'}
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={leftOut} onChange={e => { leaveBrowserOut(e.target.checked); setLeftOut(e.target.checked); }} className="sr-only peer" aria-label="Leave this browser out of tracking" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
          </div>

          {/* Facebook Pixel + CAPI */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-bold">Facebook Pixel + CAPI</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Client-side pixel + server-side Conversion API for maximum event match quality</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={tracking.fbPixelEnabled} onChange={e => setTracking({ ...tracking, fbPixelEnabled: e.target.checked })} className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
            <div>
              <label htmlFor="fb-pixel" className="text-sm font-medium mb-1 block">Pixel ID</label>
              <input id="fb-pixel" value={tracking.fbPixelId} onChange={e => setTracking({ ...tracking, fbPixelId: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. 123456789012345" />
            </div>
            <div>
              <label htmlFor="fb-access-token" className="text-sm font-medium mb-1 block">Conversion API Access Token <span className="text-xs text-muted-foreground">(for server-side events)</span></label>
              <input id="fb-access-token" type="password" value={tracking.fbAccessToken} onChange={e => setTracking({ ...tracking, fbAccessToken: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="EAAxxxxxxxx..." />
              <p className="text-xs text-muted-foreground mt-1">The saved token is hidden for security. Leave empty to keep it.</p>
            </div>
            <div>
              <label htmlFor="fb-domain-verify" className="text-sm font-medium mb-1 block">Domain Verification Code <span className="text-xs text-muted-foreground">(from Facebook Business Manager)</span></label>
              <input id="fb-domain-verify" value={tracking.fbDomainVerification || ''} onChange={e => setTracking({ ...tracking, fbDomainVerification: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. abcdef123456..." />
            </div>
            <div>
              <label htmlFor="fb-test-event" className="text-sm font-medium mb-1 block">Test Event Code <span className="text-xs text-muted-foreground">(code from Events Manager → Test Events)</span></label>
              <input id="fb-test-event" value={tracking.fbTestEventCode || ''} onChange={e => setTracking({ ...tracking, fbTestEventCode: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. TEST12345" />
              <p className="text-[10px] text-muted-foreground mt-1">⚠️ For testing only. Remove it before going live.</p>
            </div>
          </div>

          {/* TikTok Pixel + Events API */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-bold">TikTok Pixel + Events API</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Track TikTok ad conversions with client + server events</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={tracking.tiktokPixelEnabled} onChange={e => setTracking({ ...tracking, tiktokPixelEnabled: e.target.checked })} className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
            <div>
              <label htmlFor="tt-pixel" className="text-sm font-medium mb-1 block">Pixel ID</label>
              <input id="tt-pixel" value={tracking.tiktokPixelId} onChange={e => setTracking({ ...tracking, tiktokPixelId: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. CXXXXXXXXX" />
            </div>
            <div>
              <label htmlFor="tt-access-token" className="text-sm font-medium mb-1 block">Events API Access Token <span className="text-xs text-muted-foreground">(for server-side events)</span></label>
              <input id="tt-access-token" type="password" value={tracking.tiktokAccessToken} onChange={e => setTracking({ ...tracking, tiktokAccessToken: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="Server-side access token" />
            </div>
          </div>

          {/* GTM */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-bold">Google Tag Manager</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Manage all your tracking tags in one place</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={tracking.gtmEnabled} onChange={e => setTracking({ ...tracking, gtmEnabled: e.target.checked })} className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
            <div>
              <label htmlFor="gtm-id" className="text-sm font-medium mb-1 block">Container ID</label>
              <input id="gtm-id" value={tracking.gtmId} onChange={e => setTracking({ ...tracking, gtmId: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. GTM-XXXXXXX" />
            </div>
            <div>
              <label htmlFor="gtm-server" className="text-sm font-medium mb-1 block">Server-Side GTM URL <span className="text-xs text-muted-foreground">(optional — for sGTM container)</span></label>
              <input id="gtm-server" value={tracking.gtmServerUrl || ''} onChange={e => setTracking({ ...tracking, gtmServerUrl: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. https://gtm.yourdomain.com" />
              <p className="text-[10px] text-muted-foreground mt-1">Leave empty to use default Google servers. Set this if you have a server-side GTM container.</p>
            </div>
          </div>

          {/* GA4 */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-bold">Google Analytics 4</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Track user behavior, conversions, and e-commerce events</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={tracking.ga4Enabled} onChange={e => setTracking({ ...tracking, ga4Enabled: e.target.checked })} className="sr-only peer" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
            <div>
              <label htmlFor="ga4-id" className="text-sm font-medium mb-1 block">Measurement ID</label>
              <input id="ga4-id" value={tracking.ga4Id} onChange={e => setTracking({ ...tracking, ga4Id: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. G-XXXXXXXXXX" />
            </div>
            <div>
              <label htmlFor="ga4-api-secret" className="text-sm font-medium mb-1 block">Measurement Protocol API Secret <span className="text-xs text-muted-foreground">(to send purchases for confirmed orders from the server)</span></label>
              <input id="ga4-api-secret" type="password" value={tracking.ga4ApiSecret || ''} onChange={e => setTracking({ ...tracking, ga4ApiSecret: e.target.value })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" />
              <p className="text-xs text-muted-foreground mt-1">GA4 Admin → Data streams → Measurement Protocol API secrets. The saved secret is hidden; leave empty to keep it.</p>
            </div>
          </div>

          {/* Microsoft Clarity */}
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-heading font-bold">Microsoft Clarity</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Session recordings and heatmaps of the shop pages (never the admin panel)</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" checked={!!tracking.clarityEnabled} onChange={e => setTracking({ ...tracking, clarityEnabled: e.target.checked })} className="sr-only peer" aria-label="Enable Microsoft Clarity" />
                <div className="w-9 h-5 bg-secondary rounded-full peer peer-checked:bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-background after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-full" />
              </label>
            </div>
            <div>
              <label htmlFor="clarity-id" className="text-sm font-medium mb-1 block">Project ID</label>
              <input id="clarity-id" value={tracking.clarityId || ''} onChange={e => setTracking({ ...tracking, clarityId: e.target.value.trim() })} className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background" placeholder="e.g. abcd1234ef" />
              <p className="text-xs text-muted-foreground mt-1">Clarity → Settings → Overview → Project ID.</p>
            </div>
          </div>

          <Button onClick={onSave} className="w-full sm:w-auto" disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />} Save Tracking Settings
          </Button>

          <div className="bg-primary/5 border border-primary/20 rounded-lg p-3">
            <p className="text-xs text-foreground/80">
              <strong>Note:</strong> After saving, reload the storefront for tracking scripts to activate. Server-side events (CAPI) require access tokens to be configured.
            </p>
          </div>
    </>
  );
}
