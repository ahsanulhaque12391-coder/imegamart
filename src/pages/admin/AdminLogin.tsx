import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { adminLogin, isLockedOut, getRemainingLockout } from '@/lib/adminAuth';
import { adminRoutes } from '@/lib/adminPath';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff } from 'lucide-react';
import { getSiteSettings } from '@/lib/siteSettings';
// Brand tile mark (public/brand) replaces the old bundled admin-logo.png.
const adminLogo = '/brand/imm-app-icon.svg';

export default function AdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await adminLogin(email, password);
    setLoading(false);
    if (result.success) {
      navigate(adminRoutes.dashboard, { replace: true });
    } else {
      setError(result.error || 'Login failed');
    }
  };

  const locked = isLockedOut();
  const settings = getSiteSettings();

  return (
    <>
      <Helmet>
        <title>Admin Login | {settings.siteName}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="min-h-screen flex items-center justify-center bg-secondary/30 p-4">
        <div className="w-full max-w-sm bg-background border rounded-xl p-6">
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
                className="w-full px-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="Enter your admin email" required disabled={locked} />
            </div>
            <div>
              <label htmlFor="admin-password" className="text-sm font-medium mb-1 block">Password</label>
              <div className="relative">
                <input id="admin-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 pr-10"
                  placeholder="••••••••" required disabled={locked} />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  tabIndex={-1}>
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading || locked}>
              {loading ? 'Logging in...' : 'Login'}
            </Button>
            <Link to={adminRoutes.forgotPassword} className="text-xs text-primary hover:underline text-center block mt-2">
              Forgot Password?
            </Link>
          </form>

          <p className="text-[10px] text-muted-foreground text-center mt-4">Secure admin access only</p>
        </div>
      </div>
    </>
  );
}
