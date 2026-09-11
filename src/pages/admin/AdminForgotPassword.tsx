import { useState } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { Helmet } from 'react-helmet-async';
import { Button } from '@/components/ui/button';
import { KeyRound, Mail, ShieldCheck, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { adminRoutes } from '@/lib/adminPath';
import { sendResetCode, verifyResetCode, resetPassword } from '@/services/api';

type Step = 'email' | 'code' | 'newpass' | 'done';

export default function AdminForgotPassword() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const data = await sendResetCode(email);
      if (data.success) {
        setMessage(data.message || 'Reset code sent to your email!');
        setStep('code');
      } else {
        setError(data.error || 'Failed to send code');
      }
    } catch (err) {
      setError(getErrorMessage(err) || 'Failed to send code');
    }
    setLoading(false);
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const data = await verifyResetCode(email, code);
      if (data.success && data.resetToken) {
        setResetToken(String(data.resetToken));
        setStep('newpass');
      } else {
        setError(data.error || 'Invalid code');
      }
    } catch (err) {
      setError(getErrorMessage(err) || 'Invalid code');
    }
    setLoading(false);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match'); return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters'); return;
    }
    setError(''); setLoading(true);
    try {
      const data = await resetPassword(resetToken, newPassword);
      if (data.success) {
        setStep('done');
      } else {
        setError(data.error || 'Failed to reset password');
      }
    } catch (err) {
      setError(getErrorMessage(err) || 'Failed to reset password');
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
            <h1 className="font-heading font-bold text-lg">Reset Password</h1>
            <p className="text-xs text-muted-foreground mt-1">
              {step === 'email' && 'Enter an active admin email to receive a reset code'}
              {step === 'code' && 'Enter the 6-digit code sent to your email'}
              {step === 'newpass' && 'Set your new password (minimum 8 characters)'}
              {step === 'done' && 'Password reset successful!'}
            </p>
          </div>

          {step === 'email' && (
            <form onSubmit={handleSendCode} className="space-y-3">
              <div>
                <label htmlFor="forgot-email" className="text-sm font-medium mb-1 block">Admin Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input id="forgot-email" type="email" value={email} onChange={e => setEmail(e.target.value)}
                    className="w-full pl-10 pr-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                    placeholder="your@email.com" required />
                </div>
              </div>
              {error && <p className="text-xs text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Sending...' : 'Send Reset Code'}
              </Button>
            </form>
          )}

          {step === 'code' && (
            <form onSubmit={handleVerifyCode} className="space-y-3">
              {message && <p className="text-xs text-primary bg-primary/10 p-2 rounded">{message}</p>}
              <p className="text-xs text-muted-foreground">
                A reset link and 6-digit code has been sent to <strong>{email}</strong>. Check your email (and spam folder).
              </p>
              <div>
                <label htmlFor="reset-code" className="text-sm font-medium mb-1 block">6-Digit Code</label>
                <div className="relative">
                  <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input id="reset-code" type="text" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full pl-10 pr-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 tracking-[0.3em] text-center font-mono text-lg"
                    placeholder="000000" maxLength={6} required />
                </div>
              </div>
              {error && <p className="text-xs text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || code.length !== 6}>
                {loading ? 'Verifying...' : 'Verify Code'}
              </Button>
              <button type="button" onClick={() => { setStep('email'); setError(''); setCode(''); }}
                className="text-xs text-muted-foreground hover:text-foreground w-full text-center mt-2">
                Didn't receive code? Try again
              </button>
            </form>
          )}

          {step === 'newpass' && (
            <form onSubmit={handleResetPassword} className="space-y-3">
              <div>
                <label htmlFor="forgot-new-pass" className="text-sm font-medium mb-1 block">New Password</label>
                <div className="relative">
                  <input id="forgot-new-pass" type={showPassword ? 'text' : 'password'} value={newPassword} onChange={e => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 pr-10"
                    placeholder="Minimum 8 characters" minLength={8} required />
                  <button type="button" onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" tabIndex={-1}>
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="forgot-confirm-pass" className="text-sm font-medium mb-1 block">Confirm Password</label>
                <div className="relative">
                  <input id="forgot-confirm-pass" type={showConfirmPassword ? 'text' : 'password'} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 pr-10"
                    placeholder="Re-enter password" minLength={8} required />
                  <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" tabIndex={-1}>
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {error && <p className="text-xs text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Resetting...' : 'Reset Password'}
              </Button>
            </form>
          )}

          {step === 'done' && (
            <div className="text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-8 h-8 text-primary" />
              </div>
              <p className="text-sm text-muted-foreground">Your password has been reset. You can now login with your new password.</p>
              <Link to={adminRoutes.login}>
                <Button className="w-full">Go to Login</Button>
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
