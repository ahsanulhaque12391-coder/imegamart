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
  /** Optional brand extras; applyTheme derives them from primary/muted when a preset omits them. */
  primaryHover?: string;
  brandInk?: string;
  photo?: string;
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
    nameBn: 'Modern Minimal',
    description: 'Clean whites, soft colors, spacious layout focused on product imagery',
    descriptionBn: 'Clean white, soft colours, focus on product photos',
    // Storefront default — mirrors the tokens in src/index.css.
    colors: {
      background: '220 18% 97%',
      foreground: '222 36% 11%',
      card: '0 0% 100%',
      cardForeground: '222 36% 11%',
      primary: '356 78% 47%',
      primaryForeground: '0 0% 100%',
      primaryHover: '356 79% 42%',
      brandInk: '356 80% 39%',
      secondary: '220 18% 97%',
      secondaryForeground: '222 36% 11%',
      muted: '220 18% 97%',
      mutedForeground: '220 10% 40%',
      accent: '356 80% 96%',
      accentForeground: '356 80% 39%',
      border: '220 13% 91%',
      ring: '356 80% 39%',
      photo: '216 17% 94%',
      radius: '0.625rem',
    },
    fontHeading: "'Montserrat', 'Montserrat Fallback', 'Hind Siliguri', 'Hind Fallback', 'Noto Sans Bengali', system-ui, sans-serif",
    fontBody: "'Inter', 'Inter Fallback', 'Hind Siliguri', 'Hind Fallback', 'Noto Sans Bengali', system-ui, sans-serif",
    cardStyle: 'rounded',
    buttonStyle: 'rounded',
    headerStyle: 'standard',
    productCardStyle: 'default',
  },

  classy_premium: {
    id: 'classy_premium',
    name: 'Classy Premium',
    nameBn: 'Classy Premium',
    description: 'Dark luxury feel with elegant fonts, smooth animations, premium product showcase',
    descriptionBn: 'Dark luxury feel, elegant fonts, premium product showcase',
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
    nameBn: 'Mobile-First Compact',
    description: 'Fully mobile-optimized, fast navigation, thumb-friendly UI, sticky cart',
    descriptionBn: 'Fully mobile optimised, fast navigation, thumb-friendly',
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
  primaryHover: '--primary-hover',
  brandInk: '--brand-ink',
  photo: '--photo',
};

// ─── Fonts ───

/** Every stack gets Noto Sans Bengali before its generic family so Bangla never falls back to a system font. */
function withBangla(stack: string): string {
  if (stack.includes('Noto Sans Bengali') || stack.includes('Hind Siliguri')) return stack;
  const generic = /,\s*(sans-serif|serif|system-ui)\s*$/;
  return generic.test(stack)
    ? stack.replace(generic, ", 'Hind Siliguri', 'Noto Sans Bengali', $1")
    : `${stack}, 'Hind Siliguri', 'Noto Sans Bengali', sans-serif`;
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
  const href = '/fonts/presets.css'; // self-hosted preset fonts, no Google request
  if (document.querySelector(`link[data-theme-fonts="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-theme-fonts', href);
  document.head.appendChild(link);
}

/** Form-control borders need more contrast than decorative dividers. */
const INPUT_BORDER: Record<string, string> = {
  modern_minimal: '220 8% 58%',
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
  root.style.setProperty('--popover', theme.colors.card);
  root.style.setProperty('--popover-foreground', theme.colors.cardForeground);
  root.style.setProperty('--input', INPUT_BORDER[theme.id] ?? theme.colors.border);
  // Presets without the brand extras fall back to their own primary/muted.
  root.style.setProperty('--primary-hover', theme.colors.primaryHover ?? theme.colors.primary);
  root.style.setProperty('--brand-ink', theme.colors.brandInk ?? theme.colors.primary);
  root.style.setProperty('--photo', theme.colors.photo ?? theme.colors.muted);
  root.style.setProperty('--destructive', theme.id === 'modern_minimal' ? '356 78% 47%' : '0 74% 44%');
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
