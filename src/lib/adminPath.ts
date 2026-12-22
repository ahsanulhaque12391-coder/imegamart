/**
 * The admin entry path is configured as ADMIN_LOGIN_PATH in the private backend
 * .env and is deliberately NOT a literal in this bundle.
 *
 * Previously a fixed slug was hardcoded here, which shipped the admin URL
 * inside the main JS chunk that every storefront visitor downloads. Now the app
 * asks the server whether the URL it is *already on* is the admin entry; the
 * server answers yes/no and never discloses the path. A visitor who never
 * guesses the path never receives it.
 *
 * A secret URL is defence against casual discovery only. Every admin API
 * enforces authentication and role checks on its own.
 */

/** Resolved at runtime for this page load only; '' until confirmed. */
let resolvedAdminBase = '';

export function setResolvedAdminBase(base: string): void {
  resolvedAdminBase = base;
}

export function getAdminPath(): string {
  return resolvedAdminBase;
}

/**
 * Ask the backend whether the current location is the admin entry. Returns the
 * base path on a match, '' otherwise (a normal 404 for any other URL).
 */
export async function resolveAdminBase(pathname: string): Promise<string> {
  try {
    const res = await fetch('/api/admin-entry.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname }),
    });
    if (!res.ok) return '';
    const body = await res.json();
    if (body?.match && typeof body.base === 'string') {
      resolvedAdminBase = body.base;
      return body.base;
    }
  } catch {
    // Network failure: behave as though this is not an admin URL.
  }
  return '';
}

// Kept for callers that need a constant. Empty until the entry is resolved, so
// no admin path literal exists in the shipped bundle.
export const ADMIN_PATH = '';

export function getAdminRoutes(basePath?: string) {
  const base = basePath || getAdminPath();
  return {
    // The entry path itself is the login page (owner: admin login URL is
    // just the secret path, no /login suffix). Signed out it shows the
    // login form; signed in, the dashboard — same URL.
    login: base,
    forgotPassword: `${base}/forgot-password`,
    resetPassword: `${base}/reset-password`,
    dashboard: base,
    products: `${base}/products`,
    orders: `${base}/orders`,
    categories: `${base}/categories`,
    coupons: `${base}/coupons`,
    courier: `${base}/courier`,
    payments: `${base}/payments`,
    money: `${base}/money`,
    content: `${base}/content`,
    fraud: `${base}/fraud`,
    orderGuard: `${base}/order-guard`,
    leads: `${base}/leads`,
    tracking: `${base}/tracking`,
    settings: `${base}/settings`,
    systemMonitor: `${base}/system-monitor`,
    backups: `${base}/backups`,
    systemLogs: `${base}/system-logs`,
    themes: `${base}/themes`,
    reviews: `${base}/reviews`,
    subscribers: `${base}/subscribers`,
    database: `${base}/database`,
  };
}

type AdminRoutes = ReturnType<typeof getAdminRoutes>;

/**
 * Admin routes, read at the moment they are used. This used to be computed
 * once at module load — before the entry path had been resolved — so every
 * link built from it pointed at the storefront ("/orders", "/products") and
 * landed on the 404 page. Until the entry is resolved the base is still ''.
 */
export const adminRoutes: AdminRoutes = new Proxy({} as AdminRoutes, {
  get: (_target, key) => getAdminRoutes()[key as keyof AdminRoutes],
});
