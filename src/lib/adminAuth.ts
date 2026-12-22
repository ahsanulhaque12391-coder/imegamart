import { adminLogin as apiLogin, adminLogout as apiLogout, verifyToken } from './api';
import { ApiError } from '@/services/api';
import { getErrorMessage } from "@/lib/errors";

// ⚠️ The login-attempt lockout below (localStorage) is a UX convenience only, NOT
// a security control — it is per-browser and trivially cleared. The authoritative
// lockout / rate limiting lives in the PHP backend (`public/api/middleware/`), and
// this code already surfaces server "too many requests / account locked" errors.

const ADMIN_SESSION_KEY = 'imegamart_admin';
const SESSION_DURATION = 5 * 60 * 60 * 1000; // max 5 hours continuous from login, then auto-logout (no sliding renewal)
const MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION = 15 * 60 * 1000;
const ATTEMPTS_KEY = 'imegamart_admin_attempts';
/** Fired on login/logout so AdminGuard flips login<->dashboard at the same URL. */
export const ADMIN_SESSION_EVENT = 'imm-admin-session';
function notifySessionChange() { window.dispatchEvent(new Event(ADMIN_SESSION_EVENT)); }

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

export async function adminLogin(email: string, password: string, mfaCode = '', recoveryCode = ''): Promise<{ success: boolean; error?: string; mfaRequired?: boolean }> {
  if (isLockedOut()) {
    const remaining = getRemainingLockout();
    return { success: false, error: `Too many failed attempts. Try again in ${Math.ceil(remaining / 60)} minutes.` };
  }

  try {
    const result = await apiLogin(email, password, mfaCode, recoveryCode);
    if (result.success && result.user) {
      const session: AdminSession = {
        id: Number(result.user?.id || 0),
        email: result.user?.email || email,
        name: result.user?.name,
        role: (result.user?.role || 'admin') as AdminRole,
        expiresAt: result.expiresAt && result.expiresAt > Date.now() ? result.expiresAt : Date.now() + SESSION_DURATION,
      };
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
      localStorage.removeItem('admin_token'); // purge any pre-migration token
      setAttempts({ count: 0 });
      notifySessionChange();
      return { success: true };
    }
    throw new Error('Invalid response');
  } catch (err) {
    // Password was right; the account has 2FA on. Not a failed attempt.
    if (err instanceof ApiError && err.mfaRequired) {
      return { success: false, mfaRequired: true, error: (mfaCode || recoveryCode) ? err.message : undefined };
    }
    const errorMessage = getErrorMessage(err) || 'Incorrect email or password.';

    if (/too many requests|rate limit|account locked/i.test(errorMessage)) {
      return { success: false, error: errorMessage };
    }

    const attempts = getAttempts();
    const newCount = attempts.count + 1;
    if (newCount >= MAX_ATTEMPTS) {
      setAttempts({ count: newCount, lockedUntil: Date.now() + LOCKOUT_DURATION });
      return { success: false, error: `${MAX_ATTEMPTS} failed attempts. Try again in 15 minutes.` };
    }
    setAttempts({ count: newCount });
    return { success: false, error: getErrorMessage(err) || `Incorrect email or password. (${MAX_ATTEMPTS - newCount} attempts left)` };
  }
}

export function getAdminSession(): AdminSession | null {
  try {
    const data = localStorage.getItem(ADMIN_SESSION_KEY);
    if (!data) return null;
    const session: AdminSession = JSON.parse(data);
    // Clamp a legacy (30-day) local session to the 5h cap once; after that
    // the remaining time only counts down, it never pushes back out.
    if (session.expiresAt > Date.now() + SESSION_DURATION) {
      session.expiresAt = Date.now() + SESSION_DURATION;
      localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    }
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
  notifySessionChange();
}

export function getAdminRole(): AdminRole {
  return getAdminSession()?.role || 'admin';
}

export function hasAdminRole(...roles: AdminRole[]): boolean {
  return roles.includes(getAdminRole());
}

/** Sync the local expiry with the server after verify. Never extends it:
 *  the session ends at most 5 hours after login, then auto-logout. */
export async function refreshAdminSession(): Promise<boolean> {
  const session = getAdminSession();
  if (!session) return false;
  const result = await verifyToken();
  if (!result.valid) return false;
  const cap = Date.now() + SESSION_DURATION;
  const expiresAt = Math.min(
    result.expiresAt && result.expiresAt > Date.now() ? result.expiresAt : session.expiresAt,
    session.expiresAt > cap ? cap : session.expiresAt,
    cap,
  );
  localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify({ ...session, expiresAt }));
  return true;
}
