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
    // Storefront default — mirrors the tokens in src/index.css.
    colors: {
      background: '0 0% 100%',
      foreground: '222 24% 12%',
      card: '0 0% 100%',
      cardForeground: '222 24% 12%',
      primary: '0 82% 48%',
      primaryForeground: '0 0% 100%',
      secondary: '220 16% 96%',
      secondaryForeground: '222 24% 12%',
      muted: '220 16% 96%',
      mutedForeground: '220 9% 38%',
      accent: '40 96% 50%',
      accentForeground: '222 24% 12%',
      border: '220 13% 89%',
      ring: '0 82% 48%',
      radius: '0.625rem',
    },
    fontHeading: "'Inter', 'Noto Sans Bengali', system-ui, sans-serif",
    fontBody: "'Inter', 'Noto Sans Bengali', system-ui, sans-serif",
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

// ─── Fonts ───

/** Every stack gets Noto Sans Bengali before its generic family so Bangla never falls back to a system font. */
function withBangla(stack: string): string {
  if (stack.includes('Noto Sans Bengali')) return stack;
  const generic = /,\s*(sans-serif|serif|system-ui)\s*$/;
  return generic.test(stack)
    ? stack.replace(generic, ", 'Noto Sans Bengali', $1")
    : `${stack}, 'Noto Sans Bengali', sans-serif`;
}

/** Fonts not loaded by index.html are fetched only when a preset that uses them is applied. */
const PRESET_FONT_CSS: Record<string, string> = {
  'Playfair Display': 'family=Playfair+Display:wght@700',
  'DM Sans': 'family=DM+Sans:wght@400;500;600',
  'Plus Jakarta Sans': 'family=Plus+Jakarta+Sans:wght@600;700',
};

function ensureFontsLoaded(stacks: string[]): void {
  const needed = Object.entries(PRESET_FONT_CSS)
    .filter(([name]) => stacks.some((s) => s.includes(name)))
    .map(([, q]) => q);
  if (needed.length === 0) return;
  const href = `https://fonts.googleapis.com/css2?${needed.join('&')}&display=swap`;
  if (document.querySelector(`link[data-theme-fonts="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-theme-fonts', href);
  document.head.appendChild(link);
}

/** Form-control borders need more contrast than decorative dividers. */
const INPUT_BORDER: Record<string, string> = {
  modern_minimal: '220 9% 62%',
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
  root.style.setProperty('--input', INPUT_BORDER[theme.id] ?? theme.colors.border);
  root.style.setProperty('--destructive', '0 74% 44%');
  root.style.setProperty('--destructive-foreground', '0 0% 100%');
  root.style.setProperty('--success', '152 62% 30%');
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
  ensureFontsLoaded([theme.fontHeading, theme.fontBody]);
  root.style.setProperty('--font-heading', withBangla(theme.fontHeading));
  root.style.setProperty('--font-body', withBangla(theme.fontBody));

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
