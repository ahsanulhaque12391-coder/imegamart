import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Button } from '@/components/ui/button';
import { KeyRound, ShieldCheck, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { adminRoutes } from '@/lib/adminPath';
import { toast } from '@/hooks/use-toast';

type Step = 'loading' | 'verify' | 'newpass' | 'done' | 'error';

export default function AdminResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [step, setStep] = useState<Step>('loading');
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState(token);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Auto-verify token from URL
  useEffect(() => {
    if (token) {
      verifyToken(token);
    } else {
      setStep('error');
      setError('No reset token provided. Please use the link from your email or enter the OTP code.');
    }
  }, [token]);

  const verifyToken = async (t: string) => {
    try {
      const res = await fetch('/api/admin/verify-reset.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: t }),
      });
      const data = await res.json();
      if (data.success) {
        setResetToken(data.resetToken);
        setEmail(data.email || '');
        setStep('newpass');
      } else {
        setStep('error');
        setError(data.error || 'Invalid token');
      }
    } catch {
      setStep('error');
      setError('Failed to verify token. Please try again.');
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/reset-password.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetToken, newPassword }),
      });
      const data = await res.json();
      if (data.success) {
        setStep('done');
        toast({ title: '✅ Password Reset', description: 'Your password has been changed successfully.' });
      } else {
        setError(data.error || 'Failed to reset password');
      }
    } catch {
      setError('Network error. Please try again.');
    }
    setLoading(false);
  };

  return (
    <>
      <Helmet>
        <title>Reset Password | Admin</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="min-h-screen flex items-center justify-center bg-secondary/30 p-4">
        <div className="w-full max-w-sm bg-background border rounded-xl p-6">
          <div className="text-center mb-6">
            <div className="w-12 h-12 rounded-xl bg-primary flex items-center justify-center mx-auto mb-3">
              <KeyRound className="w-6 h-6 text-primary-foreground" />
            </div>
            <h1 className="font-heading font-bold text-lg">Set New Password</h1>
            {email && <p className="text-xs text-muted-foreground mt-1">For: {email}</p>}
          </div>

          {step === 'loading' && (
            <div className="text-center py-8">
              <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">Verifying reset token...</p>
            </div>
          )}

          {step === 'newpass' && (
            <form onSubmit={handleReset} className="space-y-3">
              <div>
                <label htmlFor="reset-new-pass" className="text-sm font-medium mb-1 block">New Password</label>
                <div className="relative">
                  <input
                    id="reset-new-pass"
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 pr-10"
                    placeholder="Minimum 8 characters"
                    minLength={8}
                    required
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="reset-confirm-pass" className="text-sm font-medium mb-1 block">Confirm Password</label>
                <input
                  id="reset-confirm-pass"
                  type="password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="Re-enter password"
                  minLength={8}
                  required
                />
              </div>
              {newPassword && newPassword.length < 8 && (
                <p className="text-xs text-warning">Password must be at least 8 characters</p>
              )}
              {error && <p className="text-xs text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || newPassword.length < 8}>
                {loading ? 'Resetting...' : 'Reset Password'}
              </Button>
            </form>
          )}

          {step === 'done' && (
            <div className="text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-8 h-8 text-primary" />
              </div>
              <p className="text-sm text-muted-foreground">Your password has been reset successfully. Login with your new password.</p>
              <Link to={adminRoutes.login}>
                <Button className="w-full">Go to Login</Button>
              </Link>
            </div>
          )}

          {step === 'error' && (
            <div className="text-center space-y-4">
              <p className="text-sm text-destructive">{error}</p>
              <Link to={adminRoutes.forgotPassword}>
                <Button variant="outline" className="w-full">Request New Reset Code</Button>
              </Link>
            </div>
          )}

          {step !== 'done' && (
            <Link to={adminRoutes.login} className="flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground mt-4">
              <ArrowLeft className="w-3 h-3" /> Back to Login
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
