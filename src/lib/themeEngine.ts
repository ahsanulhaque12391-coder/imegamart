/**
 * Theme Engine — Dynamic CSS variable-based theming
 * Supports 3 presets + full admin customization
 */

export interface ThemeColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  border: string;
  ring: string;
  radius: string;
}

export interface ThemeConfig {
  id: string;
  name: string;
  nameBn: string;
  description: string;
  descriptionBn: string;
  colors: ThemeColors;
  fontHeading: string;
  fontBody: string;
  cardStyle: 'rounded' | 'sharp' | 'soft';
  buttonStyle: 'rounded' | 'pill' | 'square';
  headerStyle: 'standard' | 'compact' | 'large';
  productCardStyle: 'default' | 'minimal' | 'overlay';
}

// ─── 3 Professional Presets ───

export const THEME_PRESETS: Record<string, ThemeConfig> = {
  modern_minimal: {
    id: 'modern_minimal',
    name: 'Modern Minimal',
    nameBn: 'মডার্ন মিনিমাল',
    description: 'Clean whites, soft colors, spacious layout focused on product imagery',
    descriptionBn: 'পরিষ্কার সাদা, নরম রঙ, পণ্যের ছবিতে ফোকাস',
    colors: {
      background: '0 0% 100%',
      foreground: '220 15% 13%',
      card: '0 0% 100%',
      cardForeground: '220 15% 13%',
      primary: '0 82% 48%',
      primaryForeground: '0 0% 100%',
      secondary: '220 14% 96%',
      secondaryForeground: '220 15% 13%',
      muted: '220 14% 96%',
      mutedForeground: '220 8% 46%',
      accent: '45 100% 51%',
      accentForeground: '220 15% 13%',
      border: '220 13% 91%',
      ring: '0 82% 48%',
      radius: '0.5rem',
    },
    fontHeading: "'Plus Jakarta Sans', sans-serif",
    fontBody: "'Inter', sans-serif",
    cardStyle: 'rounded',
    buttonStyle: 'rounded',
    headerStyle: 'standard',
    productCardStyle: 'default',
  },

  classy_premium: {
    id: 'classy_premium',
    name: 'Classy Premium',
    nameBn: 'ক্লাসি প্রিমিয়াম',
    description: 'Dark luxury feel with elegant fonts, smooth animations, premium product showcase',
    descriptionBn: 'ডার্ক লাক্সারি ফিল, এলিগ্যান্ট ফন্ট, প্রিমিয়াম প্রোডাক্ট শোকেস',
    colors: {
      background: '220 20% 4%',
      foreground: '40 10% 92%',
      card: '220 18% 8%',
      cardForeground: '40 10% 92%',
      primary: '38 92% 50%',
      primaryForeground: '220 20% 4%',
      secondary: '220 15% 12%',
      secondaryForeground: '40 10% 85%',
      muted: '220 15% 12%',
      mutedForeground: '220 8% 55%',
      accent: '38 92% 50%',
      accentForeground: '220 20% 4%',
      border: '220 15% 16%',
      ring: '38 92% 50%',
      radius: '0.75rem',
    },
    fontHeading: "'Playfair Display', serif",
    fontBody: "'DM Sans', sans-serif",
    cardStyle: 'soft',
    buttonStyle: 'pill',
    headerStyle: 'large',
    productCardStyle: 'overlay',
  },

  mobile_compact: {
    id: 'mobile_compact',
    name: 'Mobile-First Compact',
    nameBn: 'মোবাইল-ফার্স্ট কম্প্যাক্ট',
    description: 'Fully mobile-optimized, fast navigation, thumb-friendly UI, sticky cart',
    descriptionBn: 'সম্পূর্ণ মোবাইল অপ্টিমাইজড, দ্রুত নেভিগেশন, থাম্ব-ফ্রেন্ডলি',
    colors: {
      background: '0 0% 99%',
      foreground: '222 20% 12%',
      card: '0 0% 100%',
      cardForeground: '222 20% 12%',
      primary: '214 100% 50%',
      primaryForeground: '0 0% 100%',
      secondary: '214 20% 95%',
      secondaryForeground: '222 20% 12%',
      muted: '214 15% 95%',
      mutedForeground: '222 10% 45%',
      accent: '142 76% 36%',
      accentForeground: '0 0% 100%',
      border: '214 15% 90%',
      ring: '214 100% 50%',
      radius: '0.625rem',
    },
    fontHeading: "'Inter', sans-serif",
    fontBody: "'Inter', sans-serif",
    cardStyle: 'rounded',
    buttonStyle: 'rounded',
    headerStyle: 'compact',
    productCardStyle: 'minimal',
  },
};

// ─── CSS Variable Mapping ───

const COLOR_MAP: Record<keyof ThemeColors, string> = {
  background: '--background',
  foreground: '--foreground',
  card: '--card',
  cardForeground: '--card-foreground',
  primary: '--primary',
  primaryForeground: '--primary-foreground',
  secondary: '--secondary',
  secondaryForeground: '--secondary-foreground',
  muted: '--muted',
  mutedForeground: '--muted-foreground',
  accent: '--accent',
  accentForeground: '--accent-foreground',
  border: '--border',
  ring: '--ring',
  radius: '--radius',
};

// ─── Apply theme to DOM ───

export function applyTheme(theme: ThemeConfig): void {
  const root = document.documentElement;

  // Apply color variables
  for (const [key, cssVar] of Object.entries(COLOR_MAP)) {
    const value = theme.colors[key as keyof ThemeColors];
    if (value) root.style.setProperty(cssVar, value);
  }

  // Derived variables that mirror primary
  root.style.setProperty('--popover', theme.colors.background);
  root.style.setProperty('--popover-foreground', theme.colors.foreground);
  root.style.setProperty('--input', theme.colors.border);
  root.style.setProperty('--destructive', '0 85% 50%');
  root.style.setProperty('--destructive-foreground', '0 0% 100%');
  root.style.setProperty('--success', '142 76% 36%');
  root.style.setProperty('--success-foreground', '0 0% 100%');

  // Sidebar variables
  root.style.setProperty('--sidebar-background', theme.colors.secondary);
  root.style.setProperty('--sidebar-foreground', theme.colors.foreground);
  root.style.setProperty('--sidebar-primary', theme.colors.primary);
  root.style.setProperty('--sidebar-primary-foreground', theme.colors.primaryForeground);
  root.style.setProperty('--sidebar-accent', theme.colors.muted);
  root.style.setProperty('--sidebar-accent-foreground', theme.colors.foreground);
  root.style.setProperty('--sidebar-border', theme.colors.border);
  root.style.setProperty('--sidebar-ring', theme.colors.ring);

  // Fonts
  root.style.setProperty('--font-heading', theme.fontHeading);
  root.style.setProperty('--font-body', theme.fontBody);

  // Add theme data attribute for component-level styling
  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-card-style', theme.cardStyle);
  root.setAttribute('data-button-style', theme.buttonStyle);
  root.setAttribute('data-header-style', theme.headerStyle);
  root.setAttribute('data-product-style', theme.productCardStyle);
}

// ─── Storage ───

const THEME_STORAGE_KEY = 'immbd_active_theme';

export function getStoredThemeId(): string {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) || 'modern_minimal';
  } catch {
    return 'modern_minimal';
  }
}

export function storeThemeId(id: string): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch (e) { console.error('[App] Error:', e); }
}

export function getActiveTheme(): ThemeConfig {
  const id = getStoredThemeId();
  return THEME_PRESETS[id] || THEME_PRESETS.modern_minimal;
}

// ─── Custom theme merge ───

export function createCustomTheme(baseId: string, overrides: Partial<ThemeConfig>): ThemeConfig {
  const base = THEME_PRESETS[baseId] || THEME_PRESETS.modern_minimal;
  return {
    ...base,
    ...overrides,
    id: 'custom',
    colors: { ...base.colors, ...(overrides.colors || {}) },
  };
}

// ─── Initialize on load ───

export function initTheme(): void {
  const theme = getActiveTheme();
  applyTheme(theme);
}
