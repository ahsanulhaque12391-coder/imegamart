import { Helmet } from 'react-helmet-async';
import { useState } from 'react';
import { friendlyErrorMessage } from '@/lib/friendlyError';
import { getErrorMessage } from '@/lib/errors';
import { useI18n } from '@/lib/i18n';
import { useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { toast } from 'sonner';
import { Loader2, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/checkout/CheckoutFields';

type View = 'login' | 'signup' | 'forgot' | 'forgot_code' | 'forgot_newpass' | 'forgot_done';

const API = '/api/customer-auth.php';

function PasswordField({ id, label, value, onChange, autoComplete, minLength }: {
  id: string; label: string; value: string; onChange: (v: string) => void; autoComplete: string; minLength?: number;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} required minLength={minLength} autoComplete={autoComplete}
          value={value} onChange={(e) => onChange(e.target.value)} className="field-control pr-12" />
        <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show}
          aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
          {show ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

/** Authentication flows and endpoints are unchanged (httpOnly cookie session). */
export default function CustomerLoginPage() {
  const { t } = useI18n();
  const [view, setView] = useState<View>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, signup } = useCustomerAuth();
  const navigate = useNavigate();

  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [forgotMessage, setForgotMessage] = useState('');
  const [forgotError, setForgotError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      if (view === 'signup') {
        await signup(name, email, password, phone || undefined);
        toast.success('Account created');
      } else {
        await login(email, password);
        toast.success('Logged in');
      }
      navigate('/');
    } catch (err) {
      toast.error(friendlyErrorMessage(err, t));
    }
    setLoading(false);
  };

  const post = async (body: Record<string, string>) => {
    const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    return { res, json };
  };

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(''); setLoading(true);
    try {
      const { res, json } = await post({ action: 'send_reset_code', email: forgotEmail });
      if (!res.ok) throw new Error(json.error || 'Could not send the code');
      setForgotMessage(json.message || 'Reset code sent');
      setView('forgot_code');
    } catch (err) { setForgotError(getErrorMessage(err)); }
    setLoading(false);
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(''); setLoading(true);
    try {
      const { res, json } = await post({ action: 'verify_reset_code', email: forgotEmail, code: resetCode });
      if (!res.ok) throw new Error(json.error || 'The code is not correct');
      if (json.resetToken) { setResetToken(json.resetToken); setView('forgot_newpass'); }
      else setForgotError('Could not verify the code');
    } catch (err) { setForgotError(getErrorMessage(err)); }
    setLoading(false);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) { setForgotError('The two passwords do not match'); return; }
    if (newPassword.length < 6) { setForgotError('Password must be at least 6 characters'); return; }
    setForgotError(''); setLoading(true);
    try {
      const { res, json } = await post({ action: 'reset_password', resetToken, newPassword });
      if (!res.ok) throw new Error(json.error || 'Could not reset the password');
      setView('forgot_done');
    } catch (err) { setForgotError(getErrorMessage(err)); }
    setLoading(false);
  };

  const resetForgotState = () => {
    setForgotEmail(''); setResetCode(''); setResetToken('');
    setNewPassword(''); setConfirmPassword('');
    setForgotMessage(''); setForgotError('');
    setView('login');
  };

  const card = (title: string, subtitle: string, children: React.ReactNode) => (
    <div className="container flex min-h-[70vh] items-start justify-center py-8 md:items-center md:py-12">
      <div className="surface w-full max-w-md p-5 md:p-8">
        <Helmet><title>{title} | I Mega Mart</title><meta name="robots" content="noindex, nofollow" /></Helmet>
        <h1 className="text-2xl">{title}</h1>
        <p className="mb-6 mt-1 text-[15px] text-muted-foreground">{subtitle}</p>
        {children}
      </div>
    </div>
  );

  const submitBtn = (label: string, disabled = false) => (
    <Button type="submit" size="lg" className="w-full" disabled={loading || disabled}>
      {loading && <Loader2 className="animate-spin" aria-hidden="true" />}{label}
    </Button>
  );

  const backToLogin = (
    <button type="button" onClick={resetForgotState} className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-foreground underline-offset-4 hover:underline">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to login
    </button>
  );

  if (view === 'forgot') {
    return card('Reset password', 'Enter your email and we will send a reset code.', (
      <form onSubmit={handleSendCode} className="space-y-4">
        <div>
          <label htmlFor="fp-email" className="field-label">Email</label>
          <input id="fp-email" type="email" inputMode="email" autoComplete="email" required value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} className="field-control" />
        </div>
        <div aria-live="polite"><FieldError id="fp-error" message={forgotError} /></div>
        {submitBtn('Send code')}
        {backToLogin}
      </form>
    ));
  }

  if (view === 'forgot_code') {
    return card('Verify code', `Enter the 6-digit code sent to ${forgotEmail}. Check your spam folder too.`, (
      <form onSubmit={handleVerifyCode} className="space-y-4">
        {forgotMessage && <p role="status" className="rounded-lg bg-secondary p-3 text-[15px]">{forgotMessage}</p>}
        <div>
          <label htmlFor="fp-code" className="field-label">Reset code</label>
          <input id="fp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
            value={resetCode} onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="field-control text-center font-mono text-xl tracking-[0.4em]" />
        </div>
        <div aria-live="polite"><FieldError id="fp-code-error" message={forgotError} /></div>
        {submitBtn('Verify code', resetCode.length !== 6)}
        <button type="button" onClick={() => { setView('forgot'); setForgotError(''); setResetCode(''); }} className="inline-flex min-h-11 items-center text-[15px] font-medium underline-offset-4 hover:underline">
          Didn't get a code? Send again
        </button>
      </form>
    ));
  }

  if (view === 'forgot_newpass') {
    return card('New password', 'Enter a new password of at least 6 characters.', (
      <form onSubmit={handleResetPassword} className="space-y-4">
        <PasswordField id="fp-new" label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" minLength={6} />
        <PasswordField id="fp-confirm" label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" minLength={6} />
        <div aria-live="polite"><FieldError id="fp-new-error" message={forgotError} /></div>
        {submitBtn('Reset password')}
      </form>
    ));
  }

  if (view === 'forgot_done') {
    return card('Password reset', 'You can now log in with your new password.', (
      <Button size="lg" className="w-full" onClick={resetForgotState}>Go to login</Button>
    ));
  }

  const isSignup = view === 'signup';
  return card(isSignup ? 'Create account' : 'Log in', isSignup ? 'Keep your orders and address in one place.' : 'Sign in to your account.', (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        {isSignup && (
          <>
            <div>
              <label htmlFor="ac-name" className="field-label">Name</label>
              <input id="ac-name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="field-control" />
            </div>
            <div>
              <label htmlFor="ac-phone" className="field-label">Mobile number <span className="font-normal text-muted-foreground">(optional)</span></label>
              <input id="ac-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" className="field-control tabular-nums" />
            </div>
          </>
        )}
        <div>
          <label htmlFor="ac-email" className="field-label">Email</label>
          <input id="ac-email" type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="field-control" />
        </div>
        <PasswordField id="ac-password" label={isSignup ? 'Password (at least 6 characters)' : 'Password'} value={password} onChange={setPassword} autoComplete={isSignup ? 'new-password' : 'current-password'} minLength={6} />
        {!isSignup && (
          <div className="text-right">
            <button type="button" onClick={() => setView('forgot')} className="inline-flex min-h-11 items-center text-[15px] font-medium underline-offset-4 hover:underline">Forgot password?</button>
          </div>
        )}
        {submitBtn(isSignup ? 'Sign up' : 'Log in')}
      </form>
      <p className="mt-6 border-t border-border pt-4 text-center text-[15px] text-muted-foreground">
        {isSignup ? 'Already have an account?' : 'New customer?'}{' '}
        <button type="button" onClick={() => setView(isSignup ? 'login' : 'signup')} className="inline-flex min-h-11 items-center font-semibold text-foreground underline underline-offset-4">
          {isSignup ? 'Log in' : 'Create account'}
        </button>
      </p>
    </>
  ));
}
