import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { adminLogin, isLockedOut, getRemainingLockout } from '@/lib/adminAuth';
import { adminRoutes } from '@/lib/adminPath';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff } from 'lucide-react';
import { getSiteSettings } from '@/lib/siteSettings';
import { useAdminPwaManifest } from '@/lib/adminPwa';
// Brand tile mark (public/brand) replaces the old bundled admin-logo.png.
const adminLogo = '/brand/imm-app-icon.svg';

export default function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await adminLogin(email, password, mfaStep && !useRecovery ? mfaCode : '', mfaStep && useRecovery ? recoveryCode : '');
    setLoading(false);
    if (result.success) {
      navigate(adminRoutes.dashboard, { replace: true });
    } else if (result.mfaRequired) {
      setMfaStep(true);
      setError(result.error || '');
    } else {
      setError(result.error || 'Login failed');
    }
  };

  const locked = isLockedOut();
  const settings = getSiteSettings();
  useAdminPwaManifest();

  return (
    <>
      <Helmet>
        <title>Admin Login | {settings.siteName}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="relative flex min-h-[100dvh] items-center justify-center bg-[#f8f9fa] p-4"><div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(215,26,40,0.12),transparent)]" />
        <div className="relative w-full max-w-sm rounded-3xl border border-gray-100 bg-white p-6 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.18)] sm:p-8">
          <div className="text-center mb-6">
            <div className="w-12 h-12 rounded-xl overflow-hidden mx-auto mb-3">
              <img src={adminLogo} alt="Admin" className="w-full h-full object-contain" />
            </div>
            <h1 className="font-heading font-bold text-lg">Admin Login</h1>
            <p className="text-xs text-muted-foreground mt-1">{settings.siteTagline}</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label htmlFor="admin-email" className="text-sm font-medium mb-1 block">Email</label>
              <input id="admin-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                placeholder="Enter your admin email" required disabled={locked} />
            </div>
            <div>
              <label htmlFor="admin-password" className="text-sm font-medium mb-1 block">Password</label>
              <div className="relative">
                <input id="admin-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2.5 pr-10 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                  placeholder="••••••••" required disabled={locked} />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  tabIndex={-1}>
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            {mfaStep && !useRecovery && (
              <div>
                <label htmlFor="admin-mfa" className="text-sm font-medium mb-1 block">Authenticator code</label>
                <input id="admin-mfa" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
                  value={mfaCode} onChange={e => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-center font-mono text-lg tracking-[0.4em] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                  placeholder="000000" required />
                <p className="text-[11px] text-muted-foreground mt-1">Google Authenticator app-এর 6-digit code দাও। Login-এর পর টানা ৫ ঘণ্টা আর লাগবে না, তারপর auto logout।</p>
              </div>
            )}
            {mfaStep && useRecovery && (
              <div>
                <label htmlFor="admin-recovery" className="text-sm font-medium mb-1 block">Recovery code</label>
                <input id="admin-recovery" autoComplete="off" autoFocus
                  value={recoveryCode} onChange={e => setRecoveryCode(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-center font-mono tracking-widest outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                  placeholder="XXXXX-XXXXX" required />
              </div>
            )}
            {error && <p className="text-xs text-destructive">{error}</p>}
            <Button type="submit" className="h-11 w-full rounded-xl bg-gradient-to-r from-[#a8131e] to-primary font-bold shadow-[0_6px_16px_-4px_rgba(215,26,40,.45)] hover:brightness-105" disabled={loading || locked}>
              {loading ? 'Logging in...' : mfaStep ? 'Verify & Login' : 'Login'}
            </Button>
            {mfaStep ? (
              <button type="button" onClick={() => { setUseRecovery(!useRecovery); setError(''); }}
                className="text-xs text-primary hover:underline text-center block mt-2 w-full">
                {useRecovery ? 'Authenticator code ব্যবহার করো' : 'Phone নেই? Recovery code ব্যবহার করো'}
              </button>
            ) : (
              <Link to={adminRoutes.forgotPassword} className="text-xs text-primary hover:underline text-center block mt-2">
                Forgot Password?
              </Link>
            )}
          </form>

          <p className="text-[10px] text-muted-foreground text-center mt-4">Secure admin access only</p>
        </div>
      </div>
    </>
  );
}
