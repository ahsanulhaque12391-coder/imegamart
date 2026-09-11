import { useState, useEffect, useCallback } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Button } from '@/components/ui/button';
import { Check, Palette, RotateCcw, Save, Eye, Type, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { THEME_PRESETS, applyTheme, storeThemeId, getStoredThemeId, createCustomTheme, type ThemeConfig, type ThemeColors } from '@/lib/themeEngine';
import { saveSetting } from '@/services/api';

const COLOR_LABELS: { key: keyof ThemeColors; label: string }[] = [
  { key: 'primary', label: 'Primary (মূল রঙ)' },
  { key: 'primaryForeground', label: 'Primary Text' },
  { key: 'background', label: 'Background' },
  { key: 'foreground', label: 'Text Color' },
  { key: 'card', label: 'Card Background' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'accent', label: 'Accent' },
  { key: 'border', label: 'Border' },
  { key: 'muted', label: 'Muted' },
  { key: 'mutedForeground', label: 'Muted Text' },
];

const FONT_OPTIONS = [
  "'Plus Jakarta Sans', sans-serif",
  "'Inter', sans-serif",
  "'DM Sans', sans-serif",
  "'Playfair Display', serif",
  "'Poppins', sans-serif",
  "'Nunito', sans-serif",
  "'Roboto', sans-serif",
];

// Convert HSL string "H S% L%" to hex for color picker
function hslToHex(hsl: string): string {
  const parts = hsl.trim().split(/\s+/);
  if (parts.length < 3) return '#666666';
  const h = parseFloat(parts[0]) || 0;
  const s = (parseFloat(parts[1]) || 0) / 100;
  const l = (parseFloat(parts[2]) || 0) / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Convert hex to HSL string
function hexToHsl(hex: string): string {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return '0 0% 50%';
  const r = parseInt(result[1], 16) / 255;
  const g = parseInt(result[2], 16) / 255;
  const b = parseInt(result[3], 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export default function AdminThemes() {
  const [activeId, setActiveId] = useState(getStoredThemeId());
  const [customColors, setCustomColors] = useState<Partial<ThemeColors>>({});
  const [customFontHeading, setCustomFontHeading] = useState('');
  const [customFontBody, setCustomFontBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const { toast } = useToast();

  // Load saved custom overrides
  useEffect(() => {
    try {
      const saved = localStorage.getItem('immbd_theme_custom');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.colors) setCustomColors(parsed.colors);
        if (parsed.fontHeading) setCustomFontHeading(parsed.fontHeading);
        if (parsed.fontBody) setCustomFontBody(parsed.fontBody);
      }
    } catch (e) { if (import.meta.env.DEV) console.error('[Theme] Error:', e); }
  }, []);

  const handlePreview = useCallback((themeId: string) => {
    setPreviewId(themeId);
    const theme = THEME_PRESETS[themeId];
    if (theme) applyTheme(theme);
  }, []);

  const handleStopPreview = useCallback(() => {
    setPreviewId(null);
    // Restore active theme
    const current = THEME_PRESETS[activeId];
    if (current) {
      const merged = Object.keys(customColors).length > 0
        ? createCustomTheme(activeId, { colors: customColors as ThemeColors, fontHeading: customFontHeading || undefined, fontBody: customFontBody || undefined })
        : current;
      applyTheme(merged);
    }
  }, [activeId, customColors, customFontHeading, customFontBody]);

  const handleApply = useCallback(async (themeId: string) => {
    setSaving(true);
    try {
      const theme = THEME_PRESETS[themeId];
      if (!theme) throw new Error('Theme not found');

      // Apply with custom overrides
      const merged = Object.keys(customColors).length > 0
        ? createCustomTheme(themeId, { colors: customColors as ThemeColors, fontHeading: customFontHeading || undefined, fontBody: customFontBody || undefined })
        : theme;

      applyTheme(merged);
      storeThemeId(themeId);
      setActiveId(themeId);
      setPreviewId(null);

      // Persist custom overrides
      const customData = { colors: customColors, fontHeading: customFontHeading, fontBody: customFontBody };
      localStorage.setItem('immbd_theme_custom', JSON.stringify(customData));

      // Save to backend
      try {
        await saveSetting('active_theme', { themeId, custom: customData });
      } catch (e) { if (import.meta.env.DEV) console.error('[Theme] Error:', e); }

      toast({ title: '✅ থিম প্রয়োগ হয়েছে', description: `${theme.nameBn} থিম সফলভাবে প্রয়োগ হয়েছে।` });
    } catch (err) {
      toast({ title: 'থিম প্রয়োগ ব্যর্থ', description: getErrorMessage(err), variant: 'destructive' });
    }
    setSaving(false);
  }, [customColors, customFontHeading, customFontBody, toast]);

  const handleColorChange = (key: keyof ThemeColors, hex: string) => {
    const hsl = hexToHsl(hex);
    setCustomColors(prev => ({ ...prev, [key]: hsl }));
  };

  const handleResetCustom = () => {
    setCustomColors({});
    setCustomFontHeading('');
    setCustomFontBody('');
    localStorage.removeItem('immbd_theme_custom');
    const theme = THEME_PRESETS[activeId];
    if (theme) applyTheme(theme);
    toast({ title: 'কাস্টম পরিবর্তন রিসেট হয়েছে' });
  };

  const getEffectiveColor = (key: keyof ThemeColors, themeId: string): string => {
    if (customColors[key]) return customColors[key]!;
    return THEME_PRESETS[themeId]?.colors[key] || THEME_PRESETS.modern_minimal.colors[key];
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-2">
        <Palette className="w-5 h-5 text-primary" />
        <h2 className="text-xl font-heading font-bold">ওয়েবসাইট থিম / ডিজাইন</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        একটি থিম সিলেক্ট করুন এবং Apply করুন। রঙ, ফন্ট কাস্টমাইজ করতে নিচে দেখুন।
      </p>

      {/* ─── Theme Presets ─── */}
      <div className="grid gap-4 md:grid-cols-3">
        {Object.values(THEME_PRESETS).map(theme => {
          const isActive = activeId === theme.id && !previewId;
          const isPreviewing = previewId === theme.id;

          return (
            <div
              key={theme.id}
              className={`relative border-2 rounded-xl overflow-hidden transition-all duration-200 ${
                isActive ? 'border-primary shadow-lg' : isPreviewing ? 'border-accent shadow-md' : 'border-border hover:border-primary/30'
              }`}
            >
              {isActive && (
                <div className="absolute top-2 right-2 z-10 bg-primary text-primary-foreground rounded-full p-1">
                  <Check className="w-3 h-3" />
                </div>
              )}

              {/* Mini preview swatch */}
              <div className="h-28 relative overflow-hidden" style={{ background: `hsl(${theme.colors.background})` }}>
                <div className="absolute inset-x-0 top-0 h-10 flex items-center px-3 gap-2" style={{ background: `hsl(${theme.colors.card})`, borderBottom: `1px solid hsl(${theme.colors.border})` }}>
                  <div className="w-5 h-5 rounded" style={{ background: `hsl(${theme.colors.primary})` }} />
                  <div className="h-2 w-12 rounded" style={{ background: `hsl(${theme.colors.foreground})`, opacity: 0.4 }} />
                  <div className="h-2 w-8 rounded ml-auto" style={{ background: `hsl(${theme.colors.mutedForeground})`, opacity: 0.3 }} />
                </div>
                <div className="absolute bottom-2 left-3 right-3 flex gap-2">
                  <div className="flex-1 h-14 rounded-lg" style={{ background: `hsl(${theme.colors.card})`, border: `1px solid hsl(${theme.colors.border})` }}>
                    <div className="h-7 rounded-t-lg" style={{ background: `hsl(${theme.colors.secondary})` }} />
                    <div className="px-2 pt-1">
                      <div className="h-1.5 w-10 rounded" style={{ background: `hsl(${theme.colors.foreground})`, opacity: 0.5 }} />
                      <div className="h-1.5 w-6 rounded mt-1" style={{ background: `hsl(${theme.colors.primary})` }} />
                    </div>
                  </div>
                  <div className="flex-1 h-14 rounded-lg" style={{ background: `hsl(${theme.colors.card})`, border: `1px solid hsl(${theme.colors.border})` }}>
                    <div className="h-7 rounded-t-lg" style={{ background: `hsl(${theme.colors.muted})` }} />
                    <div className="px-2 pt-1">
                      <div className="h-1.5 w-10 rounded" style={{ background: `hsl(${theme.colors.foreground})`, opacity: 0.5 }} />
                      <div className="h-1.5 w-6 rounded mt-1" style={{ background: `hsl(${theme.colors.accent})` }} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3 space-y-2">
                <h3 className="font-heading font-bold text-sm">{theme.nameBn}</h3>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{theme.descriptionBn}</p>
                <div className="flex gap-1.5 pt-1">
                  {!isActive && (
                    <Button size="sm" variant="outline" className="flex-1 text-xs h-8" onClick={() => isPreviewing ? handleStopPreview() : handlePreview(theme.id)}>
                      <Eye className="w-3 h-3 mr-1" />
                      {isPreviewing ? 'প্রিভিউ বন্ধ' : 'প্রিভিউ'}
                    </Button>
                  )}
                  <Button size="sm" className="flex-1 text-xs h-8" disabled={saving || isActive} onClick={() => handleApply(theme.id)}>
                    {saving ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Check className="w-3 h-3 mr-1" />}
                    {isActive ? 'সক্রিয়' : 'প্রয়োগ করুন'}
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ─── Custom Color Overrides ─── */}
      <div className="border rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-primary" />
            <h3 className="font-heading font-bold text-sm">কাস্টম রঙ পরিবর্তন</h3>
          </div>
          <Button variant="ghost" size="sm" onClick={handleResetCustom} className="text-xs h-7">
            <RotateCcw className="w-3 h-3 mr-1" /> রিসেট
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">যেকোনো থিমের উপর নিজের পছন্দের রঙ দিন। পরিবর্তন করার পর "প্রয়োগ করুন" চাপুন।</p>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          {COLOR_LABELS.map(({ key, label }) => (
            <div key={key} className="space-y-1">
              <label className="text-[10px] font-medium text-muted-foreground block">{label}</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={hslToHex(getEffectiveColor(key, activeId))}
                  onChange={e => handleColorChange(key, e.target.value)}
                  className="w-8 h-8 rounded border cursor-pointer p-0.5"
                />
                <span className="text-[9px] text-muted-foreground font-mono truncate">{hslToHex(getEffectiveColor(key, activeId))}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ─── Font Customization ─── */}
      <div className="border rounded-xl p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Type className="w-4 h-4 text-primary" />
          <h3 className="font-heading font-bold text-sm">ফন্ট কাস্টমাইজ</h3>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-medium mb-1 block">Heading Font</label>
            <select
              value={customFontHeading || THEME_PRESETS[activeId]?.fontHeading || ''}
              onChange={e => setCustomFontHeading(e.target.value)}
              className="w-full px-3 py-2 text-sm border rounded-lg bg-background"
            >
              {FONT_OPTIONS.map(f => (
                <option key={f} value={f} style={{ fontFamily: f }}>{f.split("'")[1] || f}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium mb-1 block">Body Font</label>
            <select
              value={customFontBody || THEME_PRESETS[activeId]?.fontBody || ''}
              onChange={e => setCustomFontBody(e.target.value)}
              className="w-full px-3 py-2 text-sm border rounded-lg bg-background"
            >
              {FONT_OPTIONS.map(f => (
                <option key={f} value={f} style={{ fontFamily: f }}>{f.split("'")[1] || f}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* ─── Apply Custom Changes ─── */}
      {Object.keys(customColors).length > 0 || customFontHeading || customFontBody ? (
        <Button disabled={saving} onClick={() => handleApply(activeId)} className="w-full">
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          কাস্টম পরিবর্তন সেভ ও প্রয়োগ করুন
        </Button>
      ) : null}
    </div>
  );
}
