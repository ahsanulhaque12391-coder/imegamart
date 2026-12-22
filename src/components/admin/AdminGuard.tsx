import { useEffect, useState } from 'react';
import { isAdminLoggedIn, adminLogout, getAdminSession, refreshAdminSession, ADMIN_SESSION_EVENT } from '@/lib/adminAuth';

const TOKEN_CHECK_INTERVAL = 60_000; // check every minute

/**
 * The secret entry path IS the login page: signed out, the guard renders the
 * login form in place at that exact URL (no /login suffix); signed in, the
 * dashboard. Login/logout fire ADMIN_SESSION_EVENT so the same URL flips
 * between the two without a redirect loop.
 */
export default function AdminGuard({ children, loginFallback }: { children: React.ReactNode; loginFallback: React.ReactNode }) {
  const [loggedIn, setLoggedIn] = useState(() => isAdminLoggedIn());

  // Verify once on entry to sync with the server expiry. The session lasts
  // at most 5 hours continuous from login, then auto-logout (no renewal).
  useEffect(() => { void refreshAdminSession(); }, []);

  useEffect(() => {
    const sync = () => setLoggedIn(isAdminLoggedIn());
    window.addEventListener(ADMIN_SESSION_EVENT, sync);
    return () => window.removeEventListener(ADMIN_SESSION_EVENT, sync);
  }, []);

  // Periodic token expiry check + auto-logout
  useEffect(() => {
    const check = () => {
      const session = getAdminSession();
      if (!session) {
        setLoggedIn(false);
        return;
      }
      if (Date.now() > session.expiresAt) {
        if (import.meta.env.DEV) console.warn('[AdminGuard] Session expired, auto-logging out');
        void adminLogout();
        setLoggedIn(false);
      }
    };

    check();
    const interval = setInterval(check, TOKEN_CHECK_INTERVAL);
    return () => clearInterval(interval);
  }, []);

  if (!loggedIn) {
    return <>{loginFallback}</>;
  }
  return <>{children}</>;
}
