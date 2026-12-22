import { Helmet } from 'react-helmet-async';
import { useEffect, useState } from 'react';
import { getErrorMessage } from '@/lib/errors';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { toast } from 'sonner';
import { Loader2, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/checkout/CheckoutFields';
import { normalizeBdPhone, BD_MOBILE_RE } from '@/lib/checkoutDraft';

/** Mobile number + SMS code. The first login creates the account (httpOnly cookie session). */
export default function CustomerLoginPage() {
  const { sendOtp, verifyOtp } = useCustomerAuth();
  const navigate = useNavigate();
  /** The page that sent the customer here, and the number they had typed there. */
  const cameFrom = useLocation().state as { from?: string; phone?: string } | null;
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState(cameFrom?.phone ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const clean = normalizeBdPhone(phone);

  const requestCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (loading) return;
    if (!BD_MOBILE_RE.test(clean)) { setError('Enter a valid mobile number (01XXXXXXXXX)'); return; }
    setError(''); setLoading(true);
    try {
      setResendIn(await sendOtp(clean));
      setCode('');
      setStep('code');
    } catch (err) { setError(getErrorMessage(err)); }
    setLoading(false);
  };

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(''); setLoading(true);
    try {
      const isNew = await verifyOtp(clean, code);
      toast.success('Logged in');
      // Otherwise home — except a first login, which has no name yet: the profile page asks for it.
      if (cameFrom?.from) navigate(cameFrom.from, { replace: true, state: { phone: clean } });
      else navigate(isNew ? '/profile' : '/');
      return;
    } catch (err) { setError(getErrorMessage(err)); setCode(''); }
    setLoading(false);
  };

  const card = (title: string, subtitle: string, children: React.ReactNode) => (
    <div data-clarity-mask="True" className="container flex min-h-[70vh] items-start justify-center py-8 md:items-center md:py-12">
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

  if (step === 'code') {
    return card('Enter code', `We sent a 6-digit code by SMS to ${clean}.`, (
      <form onSubmit={submitCode} className="space-y-4">
        <div>
          <label htmlFor="otp-code" className="field-label">SMS code</label>
          <input id="otp-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            aria-describedby="otp-error" aria-invalid={error ? true : undefined}
            className="field-control text-center font-mono text-xl tracking-[0.4em]" />
        </div>
        <div aria-live="polite"><FieldError id="otp-error" message={error} /></div>
        {submitBtn('Log in', code.length !== 6)}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => { setStep('phone'); setError(''); }} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium underline-offset-4 hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />Change number
          </button>
          <button type="button" onClick={() => requestCode()} disabled={loading || resendIn > 0} className="inline-flex min-h-11 items-center text-[15px] font-medium underline-offset-4 hover:underline disabled:text-muted-foreground disabled:no-underline">
            {resendIn > 0 ? `Send again in ${resendIn}s` : 'Send code again'}
          </button>
        </div>
      </form>
    ));
  }

  return card('Log in', 'Log in with your mobile number. We will send you a code by SMS. New here? Your account is created automatically.', (
    <form onSubmit={requestCode} className="space-y-4">
      <div>
        <label htmlFor="otp-phone" className="field-label">Mobile number</label>
        <input id="otp-phone" type="tel" inputMode="tel" autoComplete="tel" required value={phone}
          onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX"
          aria-describedby="otp-phone-error" aria-invalid={error ? true : undefined}
          className="field-control tabular-nums" />
      </div>
      <div aria-live="polite"><FieldError id="otp-phone-error" message={error} /></div>
      {submitBtn('Send code')}
    </form>
  ));
}
