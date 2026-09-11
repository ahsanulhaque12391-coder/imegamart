import { useSiteSettingsStore } from '@/lib/siteSettings';

// Default admin path — can be overridden from API settings
const DEFAULT_ADMIN_PATH = '/loginto@dmin';

export function getAdminPath(): string {
  try {
    const settings = useSiteSettingsStore.getState().settings;
    const customPath = settings.adminPath;
    if (customPath && typeof customPath === 'string' && customPath.startsWith('/')) {
      return customPath;
    }
  } catch {
    // Store not ready yet
  }
  return DEFAULT_ADMIN_PATH;
}

// For static imports that need a constant (used in route definitions)
// This will be the initial value; the app re-renders when settings load
export const ADMIN_PATH = DEFAULT_ADMIN_PATH;

export function getAdminRoutes(basePath?: string) {
  const base = basePath || getAdminPath();
  return {
    login: `${base}/login`,
    forgotPassword: `${base}/forgot-password`,
    resetPassword: `${base}/reset-password`,
    dashboard: base,
    products: `${base}/products`,
    orders: `${base}/orders`,
    categories: `${base}/categories`,
    coupons: `${base}/coupons`,
    courier: `${base}/courier`,
    payments: `${base}/payments`,
    content: `${base}/content`,
    fraud: `${base}/fraud`,
    tracking: `${base}/tracking`,
    settings: `${base}/settings`,
    systemMonitor: `${base}/system-monitor`,
    backups: `${base}/backups`,
    systemLogs: `${base}/system-logs`,
    themes: `${base}/themes`,
    reviews: `${base}/reviews`,
    subscribers: `${base}/subscribers`,
  };
}

export const adminRoutes = getAdminRoutes(DEFAULT_ADMIN_PATH);
