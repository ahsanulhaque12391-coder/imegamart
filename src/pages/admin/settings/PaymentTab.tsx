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

export default function PaymentTab({ branding, setBranding, saving, onSave }: Props) {
  return (
    <>
          <div className="bg-background border rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-heading font-bold">পেমেন্ট নম্বর</h3>
            </div>
            <p className="text-xs text-muted-foreground">bKash/Nagad Send Money এর জন্য যে নম্বরটি কাস্টমারদের দেখানো হবে।</p>
            <div>
              <label htmlFor="payment-number" className="text-sm font-medium mb-1 block">পেমেন্ট নম্বর</label>
              <input
                id="payment-number"
                value={branding.payment.paymentNumber}
                onChange={e => setBranding({ ...branding, payment: { ...branding.payment, paymentNumber: e.target.value } })}
                className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background"
                placeholder="01XXXXXXXXX"
              />
            </div>
          </div>

          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">📱 bKash চার্জ</h3>
            <div>
              <label htmlFor="bkash-charge" className="text-sm font-medium mb-1 block">চার্জ (%)</label>
              <input
                id="bkash-charge"
                type="number" step="0.01"
                value={branding.payment.bkashChargePercent}
                onChange={e => setBranding({ ...branding, payment: { ...branding.payment, bkashChargePercent: parseFloat(e.target.value) || 0 } })}
                className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background"
                placeholder="1.49"
              />
            </div>
          </div>

          <div className="bg-background border rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-heading font-bold">📱 Nagad চার্জ</h3>
            <div>
              <label htmlFor="nagad-charge" className="text-sm font-medium mb-1 block">চার্জ (৳)</label>
              <input
                id="nagad-charge"
                type="number" step="0.01"
                value={branding.payment.nagadChargeFlat}
                onChange={e => setBranding({ ...branding, payment: { ...branding.payment, nagadChargeFlat: parseFloat(e.target.value) || 0 } })}
                className="w-full px-3 py-2 text-sm border rounded-lg font-mono bg-background"
                placeholder="11.49"
              />
            </div>
          </div>

          <Button onClick={onSave} className="w-full sm:w-auto" disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />} Save Payment Settings
          </Button>
    </>
  );
}
