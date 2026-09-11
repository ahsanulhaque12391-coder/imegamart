import { adminLogin as apiLogin, adminLogout as apiLogout, verifyToken } from './api';
import { getErrorMessage } from "@/lib/errors";

// ⚠️ The login-attempt lockout below (localStorage) is a UX convenience only, NOT
// a security control — it is per-browser and trivially cleared. The authoritative
// lockout / rate limiting lives in the PHP backend (`public/api/middleware/`), and
// this code already surfaces server "too many requests / account locked" errors.

const ADMIN_SESSION_KEY = 'imegamart_admin';
const SESSION_DURATION = 24 * 60 * 60 * 1000; // 24 hours — matches backend token expiry
const MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION = 15 * 60 * 1000;
const ATTEMPTS_KEY = 'imegamart_admin_attempts';

export type AdminRole = 'admin' | 'moderator' | 'viewer';

// NOTE: the raw auth token is NOT stored client-side (C1). Auth rides on the
// httpOnly `im_admin_token` cookie; this session object holds only non-sensitive
// metadata used to render the admin UI and gate routes.
interface AdminSession {
  id: number;
  email: string;
  name?: string;
  role: AdminRole;
  expiresAt: number;
}

interface LoginAttempts {
  count: number;
  lockedUntil?: number;
}

function getAttempts(): LoginAttempts {
  try {
    const data = localStorage.getItem(ATTEMPTS_KEY);
    return data ? JSON.parse(data) : { count: 0 };
  } catch (e) { console.error('[AdminAuth] Failed to parse attempts:', e); return { count: 0 }; }
}

function setAttempts(attempts: LoginAttempts) {
  localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(attempts));
}

export function isLockedOut(): boolean {
  const attempts = getAttempts();
  if (attempts.lockedUntil && Date.now() < attempts.lockedUntil) return true;
  if (attempts.lockedUntil && Date.now() >= attempts.lockedUntil) {
    setAttempts({ count: 0 });
    return false;
  }
  return false;
}

export function getRemainingLockout(): number {
  const attempts = getAttempts();
  if (attempts.lockedUntil) return Math.max(0, Math.ceil((attempts.lockedUntil - Date.now()) / 1000));
  return 0;
}

export async function adminLogin(email: string, password: string): Promise<{ success: boolean; error?: string }> {
  if (isLockedOut()) {
    const remaining = getRemainingLockout();
    return { success: false, error: `অনেক বার ভুল চেষ্টা হয়েছে। ${Math.ceil(remaining / 60)} মিনিট পর আবার চেষ্টা করুন।` };
  }

  try {
    const result = await apiLogin(email, password);
    if (result.success && result.user) {
      const session: AdminSession = {
        id: Number(result.user?.id || 0),
        email: result.user?.email || email,
        name: result.user?.name,
        role: (result.user?.role || 'admin') as AdminRole,
        expiresAt: Date.now() + SESSION_DURATION,
      };
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
      localStorage.removeItem('admin_token'); // purge any pre-migration token
      setAttempts({ count: 0 });
      return { success: true };
    }
    throw new Error('Invalid response');
  } catch (err) {
    const errorMessage = getErrorMessage(err) || 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।';

    if (/too many requests|rate limit|account locked/i.test(errorMessage)) {
      return { success: false, error: errorMessage };
    }

    const attempts = getAttempts();
    const newCount = attempts.count + 1;
    if (newCount >= MAX_ATTEMPTS) {
      setAttempts({ count: newCount, lockedUntil: Date.now() + LOCKOUT_DURATION });
      return { success: false, error: `${MAX_ATTEMPTS} বার ভুল চেষ্টা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।` };
    }
    setAttempts({ count: newCount });
    return { success: false, error: getErrorMessage(err) || `ইমেইল বা পাসওয়ার্ড সঠিক নয়। (${MAX_ATTEMPTS - newCount} বার চেষ্টা বাকি)` };
  }
}

export function getAdminSession(): AdminSession | null {
  try {
    const data = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!data) return null;
    const session: AdminSession = JSON.parse(data);
    if (Date.now() > session.expiresAt) {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      localStorage.removeItem('admin_token');
      return null;
    }
    return { ...session, role: session.role || 'admin', id: Number(session.id || 0) };
  } catch (e) { console.error('[AdminAuth] Session parse error:', e); return null; }
}

export function isAdminLoggedIn(): boolean {
  return getAdminSession() !== null;
}

export async function adminLogout() {
  try { await apiLogout(); } catch (e) { console.error('[AdminAuth] Logout API error:', e); }
  localStorage.removeItem(ADMIN_SESSION_KEY);
  localStorage.removeItem('admin_token');
}

export function getAdminRole(): AdminRole {
  return getAdminSession()?.role || 'admin';
}

export function hasAdminRole(...roles: AdminRole[]): boolean {
  return roles.includes(getAdminRole());
}
