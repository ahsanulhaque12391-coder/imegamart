import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { isAdminLoggedIn, adminLogout, getAdminSession } from '@/lib/adminAuth';
import { getAdminRoutes } from '@/lib/adminPath';
import { useSiteSettingsStore } from '@/lib/siteSettings';

const TOKEN_CHECK_INTERVAL = 60_000; // check every minute

export default function AdminGuard({ children }: { children: React.ReactNode }) {
  const adminPath = useSiteSettingsStore((s) => s.settings.adminPath);
  const routes = getAdminRoutes(adminPath);
  const [expired, setExpired] = useState(false);

  // Periodic token expiry check + auto-logout
  useEffect(() => {
    const check = () => {
      const session = getAdminSession();
      if (!session) {
        setExpired(true);
        return;
      }
      if (Date.now() > session.expiresAt) {
        if (import.meta.env.DEV) console.warn('[AdminGuard] Session expired, auto-logging out');
        adminLogout();
        setExpired(true);
      }
    };

    const interval = setInterval(check, TOKEN_CHECK_INTERVAL);
    return () => clearInterval(interval);
  }, []);

  if (expired || !isAdminLoggedIn()) {
    return <Navigate to={routes.login} replace />;
  }
  return <>{children}</>;
}
